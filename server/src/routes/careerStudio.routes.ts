import { Router } from 'express';
import { CareerStudioController } from '../controllers/careerStudio.controller';
import { authenticateJwt } from '../middleware/auth';
import { enforceTenantIsolation } from '../middleware/tenantIsolation';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

router.use(authenticateJwt);
router.use(enforceTenantIsolation);

router.get('/interviews', asyncHandler(CareerStudioController.listInterviewSessions));
router.post('/interviews/start', asyncHandler(CareerStudioController.startInterview));
router.post('/interviews/:sessionId/answer', asyncHandler(CareerStudioController.submitInterviewAnswer));
router.post('/interviews/:sessionId/skip', asyncHandler(CareerStudioController.skipInterviewQuestion));
router.post('/interviews/:sessionId/pause', asyncHandler(CareerStudioController.pauseInterviewSession));
router.post('/interviews/:sessionId/resume', asyncHandler(CareerStudioController.resumeInterviewSession));
router.delete('/interviews/:sessionId', asyncHandler(CareerStudioController.deleteInterviewSession));

router.get('/growth', asyncHandler(CareerStudioController.getCareerGrowth));
router.post('/growth/analyze', asyncHandler(CareerStudioController.analyzeCareerGrowth));
router.patch('/growth/reports/:reportId/classify', asyncHandler(CareerStudioController.classifySkillGapItem));
router.patch('/growth/roadmaps/:roadmapId/task', asyncHandler(CareerStudioController.toggleRoadmapTask));

router.post('/follow-up-draft', asyncHandler(CareerStudioController.createFollowUpDraft));

router.get('/offers', asyncHandler(CareerStudioController.listOfferScenarios));
router.post('/offers', asyncHandler(CareerStudioController.createOfferScenario));
router.delete('/offers/:id', asyncHandler(CareerStudioController.deleteOfferScenario));
router.post('/offers/counteroffer-draft', asyncHandler(CareerStudioController.generateCounterofferDraft));

export default router;
