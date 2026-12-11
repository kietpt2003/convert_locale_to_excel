import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { load } from 'cheerio';
import axios from 'axios';
import { extractIssueForm, buildIssueAttributes } from '../src/utils/redmineIssueForm.js';
import { getIssueEditor, updateIssue, uploadIssueFile } from '../src/controllers/issue.controller.js';

const fixture = (name: string) => readFileSync(new URL(`./fixtures/redmine-${name}.html`, import.meta.url), 'utf8');
const res = () => ({ code: 200, body: undefined as any, status(code: number) { this.code = code; return this; }, json(body: any) { this.body = body; return this; } });
const account = { redmineUrl: 'https://redmine.example.test', redmineApiKey: 'test' };

test('captured Task form exposes dates, description, required Epic Type, Billable default and Size', () => {
  const fields = extractIssueForm(load(fixture('task')));
  for (const key of ['project_id', 'description', 'priority_id', 'status_id', 'start_date', 'due_date', 'estimated_hours', 'custom:1', 'custom:2', 'custom:3', 'custom:15', 'custom:16']) assert.ok(fields.find(field => field.key === key), key);
  assert.equal(fields.find(field => field.key === 'custom:1')?.required, true);
  assert.equal(fields.find(field => field.key === 'custom:15')?.value, true);
  assert.equal(fields.find(field => field.key === 'tracker_id')?.value, '5');
  assert.equal(fields.filter(field => field.key === 'custom:15').length, 1);
});

test('captured Sub Task form omits Epic fields and retains the native tracker ID and Size', () => {
  const fields = extractIssueForm(load(fixture('subtask')));
  assert.equal(fields.find(field => field.key === 'tracker_id')?.value, '7');
  assert.deepEqual(fields.filter(field => field.key.startsWith('custom:')).map(field => field.key), ['custom:16']);
});

test('captured edit form preserves current values and workflow statuses', () => {
  const fields = extractIssueForm(load(fixture('edit')));
  const status = fields.find(field => field.key === 'status_id')!;
  assert.equal(status.value, '3');
  assert.deepEqual(status.options.map(option => option.name), ['In Progress', 'Resolved', 'Feedback', 'Closed']);
  assert.equal(fields.find(field => field.key === 'done_ratio')?.value, '100');
  assert.ok(fields.some(field => field.key === 'notes'));
  assert.equal(fields.find(field => field.key === 'lock_version')?.value, '1');
});

test('payload forwarding preserves zero, false, empty values and custom fields and excludes arbitrary attributes', () => {
  const input = { project_id: '165', subject: 'Example', status_id: '3', priority_id: '4', done_ratio: 0, description: '', assigned_to_id: '', due_date: '', private_notes: false, evil: true, custom_fields: [{ id: '15', value: '0', extra: true }] };
  const result = buildIssueAttributes(input, true);
  assert.equal(result.status_id, '3'); assert.equal(result.priority_id, '4'); assert.equal(result.done_ratio, 0); assert.equal(result.private_notes, false); assert.equal(result.due_date, '');
  assert.equal(result.evil, undefined);
  assert.deepEqual(result.custom_fields, [{ id: '15', value: '0' }]);
});

test('editor loads the task and actual editable form with tracker/parent parameters', async () => {
  const original = axios.get;
  try {
    axios.get = (async () => ({ data: { issue: { id: 19456, subject: 'Example' } } })) as any;
    let fetched = '';
    const response = Object.assign(res(), { fetchRedmine: async (url: string) => { fetched = url; return { data: fixture('edit') }; } });
    await getIssueEditor({ params: { id: '19456' }, query: { tracker_id: '7', parent_issue_id: '19448' }, redmineAccount: account }, response);
    assert.equal(response.code, 200);
    assert.equal(response.body.data.issue.id, 19456);
    assert.ok(response.body.data.fields.some((field: any) => field.key === 'done_ratio'));
    assert.equal(new URL(fetched).searchParams.get('issue[tracker_id]'), '7');
    assert.equal(new URL(fetched).searchParams.get('issue[parent_issue_id]'), '19448');
    assert.equal(response.body.data.canUpload, true);
  } finally { axios.get = original; }
});

test('status-only and Done %-only updates do not overwrite unrelated fields; workflow errors retain their message', async () => {
  const originalPut = axios.put; const originalGet = axios.get;
  try {
    const sent: any[] = [];
    axios.put = (async (_url: any, body: any) => { sent.push(body.issue); return { status: 204 }; }) as any;
    axios.get = (async () => ({ data: { issue: { id: 19456, done_ratio: 0, status: { id: 4, name: 'Feedback' } } } })) as any;
    for (const payload of [{ status_id: '4' }, { done_ratio: 0 }]) {
      const response = res();
      await updateIssue({ params: { id: '19456' }, body: payload, redmineAccount: account }, response);
      assert.equal(response.code, 200); assert.deepEqual(sent.at(-1), payload);
    }
    for (const done_ratio of [-1, 101, 2.5, 'invalid']) {
      const response = res(); await updateIssue({ params: { id: '19456' }, body: { done_ratio }, redmineAccount: account }, response); assert.equal(response.code, 422);
    }
    axios.put = (async () => { throw { response: { status: 422, data: { errors: ['Status is not allowed'] } } }; }) as any;
    const response = res(); await updateIssue({ params: { id: '19456' }, body: { status_id: '1' }, redmineAccount: account }, response);
    assert.equal(response.code, 422); assert.equal(response.body.message, 'Status is not allowed');
  } finally { axios.put = originalPut; axios.get = originalGet; }
});

test('a successful update followed by a failed read remains successful, preventing duplicate retries', async () => {
  const originalPut = axios.put; const originalGet = axios.get;
  try {
    axios.put = (async () => ({})) as any; axios.get = (async () => { throw new Error('read failed'); }) as any;
    const response = res(); await updateIssue({ params: { id: '19456' }, body: { notes: 'Note' }, redmineAccount: account }, response);
    assert.equal(response.code, 200); assert.equal(response.body.refreshRequired, true);
  } finally { axios.put = originalPut; axios.get = originalGet; }
});

test('file uploads forward raw bytes with filename and return a token for the issue payload', async () => {
  const original = axios.post;
  try {
    axios.post = (async (url: any, bytes: any, config: any) => {
      assert.match(url, /\/uploads.json$/); assert.equal(bytes.toString(), 'example'); assert.equal(config.params.filename, 'test.txt');
      assert.equal(config.headers['Content-Type'], 'application/octet-stream'); return { data: { upload: { token: 'upload-token' } } };
    }) as any;
    const response = res(); await uploadIssueFile({ redmineAccount: account, file: { buffer: Buffer.from('example'), originalname: 'test.txt', mimetype: 'text/plain' } }, response);
    assert.equal(response.code, 201); assert.equal(response.body.token, 'upload-token');
  } finally { axios.post = original; }
});

test('editor refuses a read-only issue page and does not mistake a successful read for edit permission', async () => {
  const original = axios.get;
  try {
    axios.get = (async () => ({ data: { issue: { id: 19456 } } })) as any;
    const response = Object.assign(res(), { fetchRedmine: async () => ({ data: '<main>Read-only issue</main>' }) });
    await getIssueEditor({ params: { id: '19456' }, query: {}, redmineAccount: account }, response);
    assert.equal(response.code, 403);
  } finally { axios.get = original; }
});
