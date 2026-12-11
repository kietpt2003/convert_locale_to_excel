import type { CheerioAPI } from 'cheerio';

export const issueAttributes = new Set([
  'project_id', 'subject', 'description', 'tracker_id', 'status_id', 'priority_id', 'assigned_to_id',
  'parent_issue_id', 'start_date', 'due_date', 'estimated_hours', 'done_ratio',
  'category_id', 'fixed_version_id', 'is_private', 'notes', 'private_notes', 'lock_version',
]);

export function extractIssueForm($: CheerioAPI) {
  const fields: Array<{
    key: string; label: string; type: string; value: string | string[] | boolean;
    required: boolean; disabled: boolean; multiple: boolean;
    options: Array<{ id: string; name: string }>;
  }> = [];
  $('#issue-form input, #issue-form select, #issue-form textarea').each((_index, element) => {
    const el = $(element);
    const name = el.attr('name') || '';
    const attribute = name.match(/^issue\[([^\]]+)\]$/)?.[1];
    const customId = name.match(/^issue\[custom_field_values\]\[(\d+)\](?:\[\])?$/)?.[1];
    if (!customId && (!attribute || !issueAttributes.has(attribute))) return;
    const type = el.is('select') ? 'select' : el.is('textarea') ? 'textarea' : el.attr('type') || 'text';
    if (['submit', 'file'].includes(type) || (type === 'hidden' && attribute !== 'lock_version')) return;
    const key = customId ? `custom:${customId}` : attribute!;
    const id = el.attr('id');
    const label = id ? $(`label[for="${id}"]`).first().text().replace(/\*/g, '').trim() : '';
    const options: Array<{ id: string; name: string }> = [];
    el.find('option').each((_i, option) => {
      const item = { id: $(option).attr('value') || '', name: $(option).text().trim() };
      if (!options.some(existing => existing.id === item.id)) options.push(item);
    });
    const multiple = el.attr('multiple') !== undefined;
    const value = type === 'checkbox' ? el.is(':checked') : el.val() ?? '';
    fields.push({
      key, label: label || (attribute === 'notes' ? 'Notes' : key), type,
      value: Array.isArray(value) ? value.map(String) : typeof value === 'boolean' ? value : String(value),
      required: el.attr('required') !== undefined || el.closest('p').find('label .required').length > 0,
      disabled: el.is(':disabled') || el.attr('readonly') !== undefined,
      multiple, options,
    });
  });
  return fields;
}

export function buildIssueAttributes(body: Record<string, unknown>, creating = false) {
  const issue: Record<string, unknown> = {};
  for (const key of issueAttributes) if (Object.prototype.hasOwnProperty.call(body, key)) issue[key] = body[key];
  if (creating && Object.prototype.hasOwnProperty.call(body, 'project_id')) issue.project_id = body.project_id;
  if (Array.isArray(body.custom_fields)) {
    issue.custom_fields = body.custom_fields.map((field: any) => ({ id: field.id, value: field.value }));
  }
  if (Array.isArray(body.uploads)) issue.uploads = body.uploads.map((file: any) => ({ token: file.token, filename: file.filename, content_type: file.content_type, description: file.description || '' }));
  return issue;
}
