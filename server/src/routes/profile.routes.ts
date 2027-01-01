import { Router } from 'express';
import multer from 'multer';
import { ProfileController } from '../controllers/profile.controller';
import { authenticateJwt } from '../middleware/auth';
import { enforceTenantIsolation } from '../middleware/tenantIsolation';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowedMimes = new Set([
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/msword',
    ]);
    const hasAllowedExt = /\.(pdf|docx|doc)$/i.test(file.originalname || '');
    if (allowedMimes.has(file.mimetype) || (file.mimetype === 'application/octet-stream' && hasAllowedExt)) {
      cb(null, true);
    } else {
      cb(new Error('Only PDF and DOCX files are allowed'));
    }
  },
});

router.use(authenticateJwt);
router.use(enforceTenantIsolation);

router.get('/', asyncHandler(ProfileController.getProfile));
router.post('/', asyncHandler(ProfileController.upsertProfile));
router.post('/onboarding', asyncHandler(ProfileController.upsertProfile));
router.post('/upload-resume', upload.single('resume'), asyncHandler(ProfileController.uploadResume));
router.get('/resumes', asyncHandler(ProfileController.listResumes));
router.get('/resume-versions', asyncHandler(ProfileController.listResumeVersions));
router.get('/resume-versions/compare', asyncHandler(ProfileController.compareResumeVersions));
router.get('/resume-experiments', asyncHandler(ProfileController.listResumeExperiments));
router.post('/resume-experiments', asyncHandler(ProfileController.createResumeExperiment));
router.patch('/resume-experiments/:id/status', asyncHandler(ProfileController.updateResumeExperimentStatus));
router.get('/resume-versions/:id/download', asyncHandler(ProfileController.downloadResumeVersion));
router.get('/resume-versions/:id/export', asyncHandler(ProfileController.downloadResumeVersion));
router.delete('/resume-versions/:id', asyncHandler(ProfileController.deleteResumeVersion));
router.post('/resume-studio/analyze', asyncHandler(ProfileController.analyzeResumeStudio));
router.post('/resume-studio/tailor', asyncHandler(ProfileController.tailorResumeStudio));
router.get('/documents/history', asyncHandler(ProfileController.getDocumentHistory));

// AI Career Twin & Fact Verification routes
router.get('/career-twin', asyncHandler(ProfileController.getCareerTwin));
router.post('/career-twin/sync', asyncHandler(ProfileController.syncCareerTwin));
router.post('/career-twin/memory', asyncHandler(ProfileController.updateCareerMemory));
router.post('/career-twin/memory/notes', asyncHandler(ProfileController.addCareerMemoryNote));
router.patch('/career-twin/memory/notes/:noteId', asyncHandler(ProfileController.updateCareerMemoryNote));
router.delete('/career-twin/memory/notes/:noteId', asyncHandler(ProfileController.deleteCareerMemoryNote));
router.get('/career-twin/coach', asyncHandler(ProfileController.getCareerCoach));
router.post('/career-twin/coach/check-in', asyncHandler(ProfileController.submitCoachCheckIn));
router.patch('/career-twin/coach/actions', asyncHandler(ProfileController.updateCoachActions));
router.post('/facts', asyncHandler(ProfileController.addFact));
router.patch('/facts/:factId', asyncHandler(ProfileController.verifyOrEditFact));
router.get('/export', asyncHandler(ProfileController.exportAccountData));
router.delete('/account', asyncHandler(ProfileController.deleteAccount));

export default router;
