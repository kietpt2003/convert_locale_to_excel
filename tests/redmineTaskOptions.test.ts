import assert from 'node:assert/strict';
import test from 'node:test';
import { load } from 'cheerio';
import { extractTaskCustomFields } from '../src/utils/redmineTaskOptions.js';

test('new task options expose Epic Name text input alongside existing dropdowns', () => {
  const $ = load(`
    <label for="issue_custom_field_values_1"><span>Epic Type</span></label>
    <select id="issue_custom_field_values_1"><option value=""></option><option value="Task Group">Task Group</option></select>
    <label for="issue_custom_field_values_3"><span>Epic Name</span><span>*</span></label>
    <input type="text" id="issue_custom_field_values_3" value="">
    <label for="issue_custom_field_values_9">WBS</label>
    <select id="issue_custom_field_values_9"><option value="Development">Development</option></select>
  `);
  assert.deepEqual(extractTaskCustomFields($), {
    'Epic Type': { id: '1', options: [{ id: 'Task Group', name: 'Task Group' }] },
    'Epic Name': { id: '3', options: [] },
    WBS: { id: '9', options: [{ id: 'Development', name: 'Development' }] },
  });
});

test('field IDs come from each form and unavailable fields are omitted', () => {
  assert.deepEqual(extractTaskCustomFields(load(`
    <label for="issue_custom_field_values_42">Epic Name</label>
    <input type="text" id="issue_custom_field_values_42">
    <input type="hidden" id="issue_custom_field_values_99">
  `)), { 'Epic Name': { id: '42', options: [] } });
  assert.deepEqual(extractTaskCustomFields(load('<form></form>')), {});
});
