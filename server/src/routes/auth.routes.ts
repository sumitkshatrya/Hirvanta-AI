import { Router } from 'express';
import { AuthController } from '../controllers/auth.controller';
import { authenticateJwt } from '../middleware/auth';
import { authRateLimiter } from '../middleware/rateLimiter';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

router.post('/register', authRateLimiter, asyncHandler(AuthController.register));
router.post('/login', authRateLimiter, asyncHandler(AuthController.login));
router.get('/me', authenticateJwt, asyncHandler(AuthController.getMe));
router.get('/google/url', authenticateJwt, asyncHandler(AuthController.getGoogleAuthUrl));
router.get('/google/callback', asyncHandler(AuthController.handleGoogleCallback));
router.post('/google/revoke', authenticateJwt, asyncHandler(AuthController.revokeGoogle));
router.get('/google/status', authenticateJwt, asyncHandler(AuthController.getGoogleStatus));

export default router;
