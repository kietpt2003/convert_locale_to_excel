import assert from 'node:assert/strict';
import test from 'node:test';
import axios from 'axios';
import { WorkDraft } from '../src/models/WorkDraft.js';
import { AuthorizedUser } from '../src/models/AuthorizedUser.js';
import { createDraft, executeDraftMatch } from '../src/controllers/draft.controller.js';

const html = (id = '47', value = 'Development') => `<label for="issue_custom_field_values_${id}">Epic Type *</label><select id="issue_custom_field_values_${id}"><option value="${value}">${value}</option></select>`;
const response = () => ({ code: 200, body: undefined as any, status(code: number) { this.code = code; return this; }, json(body: any) { this.body = body; return this; } });
const baseDraft = { subject: 'Draft', hours: 0.5, spentOn: '2026-12-07', activityId: 9, trackerId: 5, epicType: 'Development' };

test('Epic Type is required in schema and rejected before database access', async () => {
  assert.equal(WorkDraft.schema.path('epicType').options.required, true);
  for (const epicType of [undefined, '', '  ', 12, {}]) {
    const res = response();
    await createDraft({ body: { ...baseDraft, epicType } }, res as any);
    assert.equal(res.code, 422);
    assert.match(res.body.message, /Epic Type is required/);
  }
});

test('draft creation persists the selected Epic Type', async () => {
  const originalFind = AuthorizedUser.findOne;
  const originalSave = WorkDraft.prototype.save;
  let persisted: any;
  try {
    AuthorizedUser.findOne = (async () => ({ _id: '507f1f77bcf86cd799439011' })) as any;
    WorkDraft.prototype.save = (async function (this: any) { persisted = this.toObject(); return this; }) as any;
    const res = response();
    await createDraft({ user: { email: 'test@example.test' }, body: { ...baseDraft, epicType: ' Development ' } }, res as any);
    assert.equal(res.code, 201);
    assert.equal(persisted.epicType, 'Development');
    assert.equal(res.body.data.epicType, 'Development');
  } finally {
    AuthorizedUser.findOne = originalFind;
    WorkDraft.prototype.save = originalSave;
  }
});

test('execution resolves project field IDs and blocks invalid or legacy drafts before creating an issue', async () => {
  const originalFind = WorkDraft.findById;
  const originalDelete = WorkDraft.findByIdAndDelete;
  const originalPost = axios.post;
  try {
    for (const scenario of [
      { epicType: undefined, form: html(), code: 422 },
      { epicType: 'Unknown', form: html(), code: 422 },
      { epicType: 'Development', form: '<form></form>', code: 422 },
      { epicType: 'Development', form: html('47'), code: 200 },
      { epicType: 'Development', form: html('82'), code: 200 },
    ]) {
      const calls: any[] = [];
      let deleted = false;
      let fetched = '';
      WorkDraft.findById = (async () => ({ ...baseDraft, epicType: scenario.epicType })) as any;
      WorkDraft.findByIdAndDelete = (async () => { deleted = true; }) as any;
      axios.post = (async (url: any, payload: any) => { calls.push({ url, payload }); return { data: { issue: { id: 123 } } }; }) as any;
      const res = Object.assign(response(), { fetchRedmine: async (url: string) => { fetched = url; return { data: scenario.form }; } });
      await executeDraftMatch({ body: { draftId: 'draft', parentTaskId: 20, projectId: 30, trackerId: 99 }, redmineAccount: { redmineUrl: 'https://redmine.example.test', redmineApiKey: 'fake' } }, res);
      assert.equal(res.code, scenario.code);
      if (scenario.code === 422) {
        assert.equal(calls.length, 0);
        assert.equal(deleted, false);
      } else {
        const expectedId = scenario.form.includes('_82') ? '82' : '47';
        assert.deepEqual(calls[0].payload.issue.custom_fields, [{ id: expectedId, value: 'Development' }]);
        assert.equal(calls[0].payload.issue.tracker_id, 5);
        assert.equal(calls[0].payload.issue.parent_issue_id, 20);
        assert.equal(calls[1].payload.time_entry.issue_id, 123);
        assert.equal(calls[1].payload.time_entry.hours, 0.5);
        assert.match(fetched, /projects\/30\/issues\/new/);
        assert.equal(new URL(fetched).searchParams.get('issue[tracker_id]'), '5');
        assert.equal(deleted, true);
        assert.equal(res.body.data.newTaskId, 123);
      }
    }
  } finally {
    WorkDraft.findById = originalFind;
    WorkDraft.findByIdAndDelete = originalDelete;
    axios.post = originalPost;
  }
});
