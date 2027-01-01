import { Router } from 'express';
import { RecruiterController } from '../controllers/recruiter.controller';
import { authenticateJwt } from '../middleware/auth';
import { enforceTenantIsolation } from '../middleware/tenantIsolation';
import { authRateLimiter } from '../middleware/rateLimiter';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

router.post('/opt-out', authRateLimiter, asyncHandler(RecruiterController.optOutWebhook));

router.use(authenticateJwt);
router.use(enforceTenantIsolation);

router.get('/contacts', asyncHandler(RecruiterController.listContacts));
router.post('/discover', asyncHandler(RecruiterController.discoverContacts));
router.get('/messages', asyncHandler(RecruiterController.listMessages));
router.post('/send', asyncHandler(RecruiterController.sendOutreach));
router.post('/follow-up/send', asyncHandler(RecruiterController.sendFollowUp));

export default router;
