import { Response } from 'express';
import axios from 'axios';
import { load } from 'cheerio';
import { extractTaskCustomFields } from '../utils/redmineTaskOptions.js';

import { WorkDraft } from '../models/WorkDraft.js';
import { RedmineAccount } from '../models/RedmineAccount.js';
import { AuthorizedUser } from '../models/AuthorizedUser.js';
import { REDMINE_TASK_TRACKER_ID, WORK_DRAFT_STATUS } from '../constants/redmine.js';

// Tracker IDs vary by Redmine instance; resolve the saved ID against its catalog.
async function isSubTaskTracker(account: any, trackerId: unknown): Promise<boolean> {
  if (!account?.redmineUrl || !account?.redmineApiKey) return false;
  const response = await axios.get(`${account.redmineUrl}/trackers.json`, {
    headers: { 'X-Redmine-API-Key': account.redmineApiKey },
  });
  const tracker = response.data.trackers?.find((item: any) => String(item.id) === String(trackerId));
  return typeof tracker?.name === 'string' && tracker.name.toLowerCase().replace(/[\s_-]+/g, '') === 'subtask';
}

// 1. LẤY DANH SÁCH BẢN NHÁP (Chưa xử lý)
export const getDrafts = async (req: any, res: Response) => {
  try {
    // Tìm user hiện tại đang login
    const user = await AuthorizedUser.findOne({ email: req.user.email });
    if (!user) {
      return res.status(404).json({ message: "User not found." });
    }

    // Lấy các bản nháp PENDING và xếp ngày mới nhất lên đầu
    const drafts = await WorkDraft.find({ userId: user._id, status: WORK_DRAFT_STATUS.PENDING }).sort({ spentOn: -1 });

    res.json({ success: true, data: drafts });
  } catch (error: any) {
    console.error("Fail to get drafts:", error.message);
    res.status(500).json({ success: false, message: "Fail to get drafts" });
  }
};

// 2. TẠO BẢN NHÁP MỚI
export const createDraft = async (req: any, res: Response) => {
  try {
    const { subject, hours, spentOn, activityId, comments, trackerId, epicType } = req.body;

    // Validate dữ liệu đầu vào
    if (!subject || !hours || !spentOn || !activityId || !trackerId) {
      return res.status(400).json({ success: false, message: "Please fill in the Subject, Hours, Date, Tracker and select activity." });
    }

    if (epicType != null && typeof epicType !== 'string') {
      return res.status(422).json({ success: false, message: "Epic Type is required." });
    }

    const user = await AuthorizedUser.findOne({ email: req.user.email });
    if (!user) {
      return res.status(404).json({ message: "User not found." });
    }

    const savedEpicType = epicType?.trim() || '';
    if (!savedEpicType) {
      const account = await RedmineAccount.findOne({ userId: user._id });
      if (!await isSubTaskTracker(account, trackerId)) {
        return res.status(422).json({ success: false, message: "Epic Type is required." });
      }
    }

    // Lưu vào Database
    const newDraft = new WorkDraft({
      userId: user._id,
      subject,
      hours: Number(hours),
      spentOn,
      activityId: Number(activityId),
      comments: comments || "",
      trackerId: Number(trackerId),
      epicType: savedEpicType,
    });
    await newDraft.save();

    res.status(201).json({ success: true, data: newDraft });
  } catch (error: any) {
    console.error("Fail to create draft:", error.message);
    res.status(500).json({ success: false, message: "Fail to create draft" });
  }
};

// 3. XÓA BẢN NHÁP (Khi user xóa tay hoặc sau khi Auto-log thành công)
export const deleteDraft = async (req: any, res: Response) => {
  try {
    const draftId = req.params.id;
    await WorkDraft.findByIdAndDelete(draftId);

    res.json({ success: true, message: "Delete draft successfully" });
  } catch (error: any) {
    console.error("Fail to delete draft:", error.message);
    res.status(500).json({ success: false, message: "Fail to delete draft" });
  }
};

export const executeDraftMatch = async (req: any, res: any) => {
  try {
    const { draftId, parentTaskId, projectId, activityId, trackerId } = req.body;
    const account = req.redmineAccount; // Lấy từ redmineInterceptor

    if (!account || !account.redmineUrl || !account.redmineApiKey) {
      return res.status(403).json({ success: false, message: "Redmine account not linked yet." });
    }

    // 1. Tìm bản nháp trong Database
    const draft = await WorkDraft.findById(draftId);
    if (!draft) {
      return res.status(404).json({ success: false, message: "Draft not found." });
    }

    const effectiveTrackerId = draft.trackerId || trackerId || REDMINE_TASK_TRACKER_ID.TASK.key;
    const epicType = draft.epicType?.trim();
    const customFields: Array<{ id: string; value: string }> = [];
    if (!epicType) {
      if (!await isSubTaskTracker(account, effectiveTrackerId)) {
        return res.status(422).json({ success: false, message: "Epic Type is required. Please recreate this draft with an Epic Type." });
      }
    } else {
      // Resolve the field ID and allowed values from the destination project/tracker.
      const formParams = new URLSearchParams({
        'issue[tracker_id]': String(effectiveTrackerId),
        'issue[parent_issue_id]': String(parentTaskId),
      });
      const form = await res.fetchRedmine(`${account.redmineUrl}/projects/${encodeURIComponent(String(projectId))}/issues/new?${formParams}`);
      const epicField = extractTaskCustomFields(load(form.data))['Epic Type'];
      if (!epicField || !epicField.options.some(option => option.id === epicType)) {
        return res.status(422).json({ success: false, message: "The draft Epic Type is unavailable for this project and tracker. Please recreate the draft with a valid Epic Type." });
      }
      customFields.push({ id: epicField.id, value: epicType });
    }

    // 2. GỌI API REDMINE: TẠO TASK CON
    const createIssuePayload = {
      issue: {
        project_id: projectId,
        subject: draft.subject,
        parent_issue_id: parentTaskId,
        assigned_to_id: 'me', // Tự động gán cho chính mình
        tracker_id: effectiveTrackerId,
        ...(customFields.length ? { custom_fields: customFields } : {})
      }
    };

    const createRes = await axios.post(
      `${account.redmineUrl}/issues.json`,
      createIssuePayload,
      { headers: { 'X-Redmine-API-Key': account.redmineApiKey, 'Content-Type': 'application/json' } }
    );

    const createdIssue = createRes.data.issue;
    const newTaskId = createRes.data.issue.id;
    console.log(`✅ [Auto-log] Create task success: #${newTaskId}`);

    // 3. GỌI API REDMINE: LOG TIME VÀO TASK VỪA TẠO
    const logTimePayload: any = {
      time_entry: {
        issue_id: newTaskId,
        hours: draft.hours,
        spent_on: draft.spentOn,
        activity_id: draft.activityId,
        comments: draft.comments || ""
      }
    };

    // (Tùy chọn) Truyền activity_id nếu Redmine của bạn bắt buộc phải có
    if (activityId) {
      logTimePayload.time_entry.activity_id = activityId;
    }

    await axios.post(
      `${account.redmineUrl}/time_entries.json`,
      logTimePayload,
      { headers: { 'X-Redmine-API-Key': account.redmineApiKey, 'Content-Type': 'application/json' } }
    );
    console.log(`✅ [Auto-log] Done log ${draft.hours}h for Task #${newTaskId}`);

    // 4. XÓA BẢN NHÁP (Dọn dẹp)
    await WorkDraft.findByIdAndDelete(draftId);

    const newTaskForUI = {
      ...createdIssue,
      spent_hours: draft.hours,
      subtasks: []
    };

    res.json({
      success: true,
      message: "Done create task and log time.",
      data: {
        newTaskId: newTaskId,
        newTask: newTaskForUI
      }
    });

  } catch (error: any) {
    console.error("Lỗi khi thực thi Automation:", error.response?.data || error.message);

    // Bắt lỗi cụ thể từ Redmine để báo cho UI
    const errorMsg = error.response?.data?.errors
      ? error.response.data.errors.join(', ')
      : "System error when connecting to Redmine.";

    res.status(500).json({ success: false, message: errorMsg });
  }
};
