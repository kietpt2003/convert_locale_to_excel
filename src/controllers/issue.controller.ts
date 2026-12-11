import axios from 'axios';
import { load } from 'cheerio';
import { buildIssueAttributes, extractIssueForm } from '../utils/redmineIssueForm.js';

function taskError(error: any, res: any) {
  if (error.response?.status === 401) return res.status(401).json({ message: 'Redmine authentication failed. Please update your Redmine login.' });
  if (error.message === 'RE_LOGIN_FAILED') return res.status(401).json({ message: 'Your Redmine session has expired. Please log in again.' });
  if (error.message === 'REDMINE_NOT_LINKED') return res.status(403).json({ message: 'Please link your Redmine account.' });
  if (error.response?.status === 409) return res.status(409).json({ message: 'This task was changed by someone else. Reopen it to load the latest values before saving.' });
  const errors = error.response?.data?.errors;
  const message = Array.isArray(errors) ? errors.join(', ') : typeof errors === 'string' ? errors : error.message || 'Unable to update task.';
  return res.status(error.response?.status || 500).json({ success: false, message });
}

export const getIssueEditor = async (req: any, res: any) => {
  try {
    if (!/^\d+$/.test(req.params.id)) return res.status(422).json({ message: 'Invalid task ID.' });
    const account = req.redmineAccount;
    if (!account?.redmineUrl || !account?.redmineApiKey) return res.status(403).json({ message: 'Please link your Redmine account.' });
    const params = new URLSearchParams();
    for (const key of ['project_id', 'tracker_id', 'status_id', 'assigned_to_id', 'parent_issue_id']) {
      if (req.query[key] !== undefined) params.set(`issue[${key}]`, String(req.query[key]));
    }
    const [detail, form] = await Promise.all([
      axios.get(`${account.redmineUrl}/issues/${req.params.id}.json`, {
        params: { include: 'attachments,allowed_statuses' },
        headers: { 'X-Redmine-API-Key': account.redmineApiKey },
      }),
      res.fetchRedmine(`${account.redmineUrl}/issues/${req.params.id}/edit?${params}`),
    ]);
    const $ = load(form.data);
    const fields = extractIssueForm($);
    // A successful issue GET does not imply edit permission.
    if (!fields.length) return res.status(403).json({ message: 'This Redmine task is not editable by your account.' });
    return res.json({ success: true, data: { issue: detail.data.issue, fields, canUpload: $('#issue-form input[type="file"]').length > 0 } });
  } catch (error) { return taskError(error, res); }
};

export const updateIssue = async (req: any, res: any) => {
  try {
    if (!/^\d+$/.test(req.params.id)) return res.status(422).json({ message: 'Invalid task ID.' });
    const issue = buildIssueAttributes(req.body);
    if (!Object.keys(issue).some(key => key !== 'lock_version')) return res.status(422).json({ message: 'Choose at least one task field to update.' });
    if (issue.done_ratio !== undefined && (!Number.isInteger(Number(issue.done_ratio)) || Number(issue.done_ratio) < 0 || Number(issue.done_ratio) > 100)) {
      return res.status(422).json({ message: 'Done % must be an integer from 0 to 100.' });
    }
    const account = req.redmineAccount;
    if (!account?.redmineUrl || !account?.redmineApiKey) return res.status(403).json({ message: 'Please link your Redmine account.' });
    const config = { headers: { 'X-Redmine-API-Key': account.redmineApiKey } };
    await axios.put(`${account.redmineUrl}/issues/${req.params.id}.json`, { issue }, config);
    // Return the confirmed server values, including any workflow changes.
    try {
      const detail = await axios.get(`${account.redmineUrl}/issues/${req.params.id}.json`, config);
      return res.json({ success: true, data: detail.data.issue });
    } catch {
      // The update succeeded; do not invite a retry that duplicates notes/attachments.
      return res.json({ success: true, data: { id: Number(req.params.id) }, refreshRequired: true });
    }
  } catch (error) { return taskError(error, res); }
};

export const uploadIssueFile = async (req: any, res: any) => {
  try {
    if (!req.file) return res.status(422).json({ message: 'Choose a file to upload.' });
    const account = req.redmineAccount;
    if (!account?.redmineUrl || !account?.redmineApiKey) return res.status(403).json({ message: 'Please link your Redmine account.' });
    const response = await axios.post(`${account.redmineUrl}/uploads.json`, req.file.buffer, {
      params: { filename: req.file.originalname },
      headers: { 'X-Redmine-API-Key': account.redmineApiKey, 'Content-Type': 'application/octet-stream' },
    });
    return res.status(201).json({ token: response.data.upload.token, filename: req.file.originalname, content_type: req.file.mimetype });
  } catch (error) { return taskError(error, res); }
};
