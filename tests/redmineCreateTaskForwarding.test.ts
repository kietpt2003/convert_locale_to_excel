import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { buildIssueAttributes } from '../src/utils/redmineIssueForm.js';

// Isolate the real handler from the application entrypoint's database startup.
const controller = readFileSync(new URL('../src/controllers/redmine.controller.ts', import.meta.url), 'utf8');
const source = controller.slice(controller.indexOf('export const createTask ='), controller.indexOf('export const getTaskPriorities ='));
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;

test('create-task controller forwards status, priority, description, dates, custom fields and upload tokens to Redmine', async () => {
  const exports: any = {};
  let sent: any;
  const account = { redmineUrl: 'https://redmine.example.test', redmineApiKey: 'test' };
  vm.runInNewContext(code, { exports, console, buildIssueAttributes, REDMINE_TASK_TRACKER_ID: { TASK: { key: 5 } }, getRedmineAccount: async () => account, axios: { post: async (_url: string, body: any) => { sent = body.issue; return { data: { issue: { id: 42 } } }; } } });
  const payload = { project_id: 165, subject: 'Example', tracker_id: 7, status_id: 1, priority_id: 4, description: 'Description', parent_issue_id: 19448, assigned_to_id: '', start_date: '2026-12-11', due_date: '', estimated_hours: '1:30', done_ratio: 0, custom_fields: [{ id: '16', value: 'S' }], uploads: [{ token: 'token', filename: 'example.txt', content_type: 'text/plain', description: '' }] };
  const res: any = { status(code: number) { this.code = code; return this; }, json(value: any) { this.body = value; return this; } };
  await exports.createTask({ user: { email: 'test@example.test' }, body: payload }, res);
  assert.equal(res.code, 201);
  assert.deepEqual(JSON.parse(JSON.stringify(sent)), payload);
});
