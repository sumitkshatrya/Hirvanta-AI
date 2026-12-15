import { Response } from 'express';
import mongoose from 'mongoose';
import { AuthenticatedRequest } from '../middleware/auth';
import { CandidateProfile } from '../models/CandidateProfile';
import { Job } from '../models/Job';
import { JobMatch } from '../models/JobMatch';
import { AutomationSettings } from '../models/AutomationSettings';
import { JobMatchingService } from '../services/JobMatchingService';

const matchingService = new JobMatchingService();

export class MatchingController {
  public static async getRecommendations(req: AuthenticatedRequest, res: Response): Promise<void> {
    const parsedScore = req.query.minScore ? parseInt(String(req.query.minScore), 10) : 50;
    const minScore = Number.isFinite(parsedScore) ? Math.min(100, Math.max(0, parsedScore)) : 50;
    const recommendationType = typeof req.query.recommendation === 'string' ? req.query.recommendation : '';

    const filter: Record<string, any> = {
      userId: req.userId,
      isDismissed: false,
      matchScore: { $gte: minScore },
    };

    if (
      recommendationType &&
      ['strong_match', 'moderate_match', 'weak_match', 'not_recommended'].includes(recommendationType)
    ) {
      filter.recommendation = recommendationType;
    }

    const matches = await JobMatch.find(filter)
      .populate('jobId')
      .sort({ matchScore: -1 })
      .limit(50);

    res.json({
      success: true,
      matches,
    });
  }

  public static async triggerMatching(req: AuthenticatedRequest, res: Response): Promise<void> {
    const profile = await CandidateProfile.findOne({ userId: req.userId });
    if (!profile) {
      res.status(400).json({ success: false, message: 'Please complete your candidate profile before matching.' });
      return;
    }

    const settings = await AutomationSettings.findOne({ userId: req.userId });
    const availableJobs = await Job.find({ isExpired: false }).limit(50);

    let matchCount = 0;
    let strongMatchCount = 0;

    for (const job of availableJobs) {
      const match = await matchingService.evaluateMatch(profile, job, settings);
      matchCount++;
      if (match.recommendation === 'strong_match') {
        strongMatchCount++;
      }
    }

    res.json({
      success: true,
      message: `Evaluated ${matchCount} opportunities. Found ${strongMatchCount} strong matches.`,
      evaluatedJobs: matchCount,
      strongMatches: strongMatchCount,
    });
  }

  public static async dismissMatch(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!mongoose.Types.ObjectId.isValid(req.params.jobId)) {
      res.status(400).json({ success: false, message: 'Invalid job ID' });
      return;
    }

    const match = await JobMatch.findOneAndUpdate(
      { userId: req.userId, jobId: req.params.jobId },
      { isDismissed: true },
      { new: true }
    );

    res.json({ success: true, message: 'Match dismissed', match });
  }
}
