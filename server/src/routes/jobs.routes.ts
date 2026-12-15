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

router.get('/sources/health', authenticateJwt, asyncHandler(JobsController.getSourceHealth));
router.get('/companies', authenticateJwt, asyncHandler(JobsController.listCompanies));
router.get('/preferences', authenticateJwt, enforceTenantIsolation, asyncHandler(JobsController.getSearchPreferences));
router.post('/preferences', authenticateJwt, enforceTenantIsolation, asyncHandler(JobsController.saveSearchPreference));

router.get('/', authenticateJwt, asyncHandler(JobsController.listJobs));
router.post('/discover', authenticateJwt, discoveryRateLimiter, asyncHandler(JobsController.triggerDiscovery));
router.get('/:id', authenticateJwt, asyncHandler(JobsController.getJobById));
router.post('/:id/verify', authenticateJwt, discoveryRateLimiter, asyncHandler(JobsController.verifyJob));

export default router;
