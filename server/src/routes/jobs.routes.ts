import { Router } from 'express';
import { JobsController } from '../controllers/jobs.controller';
import { authenticateJwt } from '../middleware/auth';
import { enforceTenantIsolation } from '../middleware/tenantIsolation';
import { discoveryRateLimiter } from '../middleware/rateLimiter';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

router.get('/autopilot/status', authenticateJwt, enforceTenantIsolation, asyncHandler(JobsController.getAutopilotStatus));
router.post('/autopilot/trigger', authenticateJwt, enforceTenantIsolation, asyncHandler(JobsController.triggerAutopilotCycle));
router.post('/autopilot/toggle', authenticateJwt, enforceTenantIsolation, asyncHandler(JobsController.toggleAutopilot));
router.post('/autopilot/stop-all', authenticateJwt, enforceTenantIsolation, asyncHandler(JobsController.stopAllTasks));

router.get('/linkedin-reviews', authenticateJwt, enforceTenantIsolation, asyncHandler(JobsController.linkedinReviews));
router.post('/linkedin-reviews', authenticateJwt, enforceTenantIsolation, asyncHandler(JobsController.linkedinReviews));
router.get('/sources/health', authenticateJwt, asyncHandler(JobsController.getSourceHealth));
router.get('/audit/suspicious-defaults', authenticateJwt, asyncHandler(JobsController.previewSuspiciousDefaults));
router.get('/companies', authenticateJwt, asyncHandler(JobsController.listCompanies));
router.get('/preferences', authenticateJwt, enforceTenantIsolation, asyncHandler(JobsController.getSearchPreferences));
router.post('/preferences', authenticateJwt, enforceTenantIsolation, asyncHandler(JobsController.saveSearchPreference));

router.get('/', authenticateJwt, asyncHandler(JobsController.listJobs));
router.post('/discover', authenticateJwt, discoveryRateLimiter, asyncHandler(JobsController.triggerDiscovery));
router.get('/:id', authenticateJwt, asyncHandler(JobsController.getJobById));
router.post('/:id/verify', authenticateJwt, discoveryRateLimiter, asyncHandler(JobsController.verifyJob));
router.post('/:id/reassess-risk', authenticateJwt, enforceTenantIsolation, asyncHandler(JobsController.reassessJobRisk));
router.post('/:id/risk-report', authenticateJwt, enforceTenantIsolation, asyncHandler(JobsController.reportRiskFalsePositive));

export default router;
