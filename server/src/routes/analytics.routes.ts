import { Router } from 'express';
import { AnalyticsController } from '../controllers/analytics.controller';
import { authenticateJwt } from '../middleware/auth';
import { enforceTenantIsolation } from '../middleware/tenantIsolation';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

router.use(authenticateJwt);
router.use(enforceTenantIsolation);

router.get('/metrics', asyncHandler(AnalyticsController.getMetrics));
router.get('/activity', asyncHandler(AnalyticsController.getActivityFeed));
router.get('/cohort', asyncHandler(AnalyticsController.getCohortAnalytics));
router.get('/cohort/export', asyncHandler(AnalyticsController.exportCohortCsv));

export default router;
