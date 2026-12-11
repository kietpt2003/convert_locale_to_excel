import multer from 'multer';
import { getIssueEditor, updateIssue, uploadIssueFile } from '../controllers/issue.controller.js';
import { Router } from 'express';

import { verifyToken } from '../middleware/validation.js';
import { redmineInterceptor } from '../middleware/redmine.js'; // THÊM IMPORT NÀY
import {
  createSubTask,
  createTask,
  getListProjects,
  getMonthlyHours,
  getRedmineConfig,
  getTaskActivities,
  getTaskParents,
  getTaskPriorities,
  getTasks,
  getTaskStatuses,
  getTaskTrackers,
  getUserInfo,
  logTime,
  getProjectTaskTree,
  getProjectTaskTreeOptimizedV2,
  setupRedmineAccount,
  getUsersFromReportHTML,
  getNewTaskOptions,
  getSpentTimeReport,
  getSpentTimeReportFilters,
  getRemoteFilterOptions,
  generateSpentTimeReport,
  getScrapeFilters,
} from '../controllers/redmine.controller.js';
import { createDraft, deleteDraft, executeDraftMatch, getDrafts } from '../controllers/draft.controller.js';
import { checkPremiumAccess } from '../middleware/authPremium.js';
import { getFavoriteProjects, addFavoriteProjects, updateFavoriteProjects } from '../controllers/projectFavorite.controller.js';

const router = Router();
const issueUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } }).single('file');

router.use(verifyToken, checkPremiumAccess);

router.get('/projects/favorites', getFavoriteProjects);
router.post('/projects/favorites', addFavoriteProjects);
router.patch('/projects/favorites', updateFavoriteProjects);

router.post('/logtime', logTime);
router.get('/projects/:projectId/tasks', getTasks);
router.post('/tasks', createTask);
router.post('/tasks/uploads', redmineInterceptor, (req, res, next) => issueUpload(req, res, error => error ? res.status(422).json({ message: error.message }) : next()), uploadIssueFile);
router.get('/tasks/:id/editor', redmineInterceptor, getIssueEditor);
router.patch('/tasks/:id', redmineInterceptor, updateIssue);
router.get('/priorities', getTaskPriorities);
router.get('/activities', getTaskActivities);
router.get('/statuses', getTaskStatuses);
router.get('/monthly-status', getMonthlyHours);
router.post('/create-subtask', createSubTask);
router.get('/trackers', getTaskTrackers);
router.get('/scan-parents', getTaskParents);
router.get('/projects', getListProjects);
router.get('/user/me', getUserInfo);
router.post('/user/redmine-config', getRedmineConfig);
router.get('/projects/tasks', getProjectTaskTree);
router.get('/v2/projects/tasks', getProjectTaskTreeOptimizedV2);
router.post('/login', setupRedmineAccount);
router.get('/user/all', redmineInterceptor, getUsersFromReportHTML);
router.get('/projects/:project_id/task-options', redmineInterceptor, getNewTaskOptions);
router.get('/report/spent-time', redmineInterceptor, getSpentTimeReport);
router.get('/report-filters', redmineInterceptor, getSpentTimeReportFilters);
router.get('/report-filters/remote/:filter_name', redmineInterceptor, getRemoteFilterOptions);
router.get('/generate-report', redmineInterceptor, generateSpentTimeReport);
router.get('/drafts/options', redmineInterceptor, getNewTaskOptions);
router.get('/drafts', getDrafts);
router.post('/drafts', createDraft);
router.delete('/drafts/:id', deleteDraft);
router.post('/drafts/execute', redmineInterceptor, executeDraftMatch);
router.get('/scrape-filters', redmineInterceptor, getScrapeFilters);

export default router;
