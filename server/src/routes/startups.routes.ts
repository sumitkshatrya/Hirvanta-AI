import { Router } from 'express';
import { StartupsController } from '../controllers/startups.controller';
import { authenticateJwt } from '../middleware/auth';
import { enforceTenantIsolation } from '../middleware/tenantIsolation';
import { discoveryRateLimiter } from '../middleware/rateLimiter';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

router.get('/', authenticateJwt, asyncHandler(StartupsController.listStartups));
router.post('/discover', authenticateJwt, discoveryRateLimiter, asyncHandler(StartupsController.discoverStartups));
router.post('/:slug/enrich', authenticateJwt, discoveryRateLimiter, asyncHandler(StartupsController.enrichStartup));
router.post('/:slug/save-contact', authenticateJwt, enforceTenantIsolation, asyncHandler(StartupsController.saveStartupContact));

export default router;

