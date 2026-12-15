import { Router } from 'express';
import { SettingsController } from '../controllers/settings.controller';
import { authenticateJwt } from '../middleware/auth';
import { enforceTenantIsolation } from '../middleware/tenantIsolation';
import { discoveryRateLimiter } from '../middleware/rateLimiter';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

router.use(authenticateJwt);
router.use(enforceTenantIsolation);

router.get('/', asyncHandler(SettingsController.getSettings));
router.put('/', asyncHandler(SettingsController.updateSettings));
router.get('/integrations', asyncHandler(SettingsController.getIntegrationsHealth));
router.post('/integrations/check', discoveryRateLimiter, asyncHandler(SettingsController.checkConnectorsHealth));

export default router;
