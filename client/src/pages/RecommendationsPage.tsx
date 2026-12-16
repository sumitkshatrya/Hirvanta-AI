import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Check, X, Send, RefreshCw, SlidersHorizontal, Eye, ExternalLink, Globe } from 'lucide-react';
import { ScoreBadge } from '../components/ScoreBadge';
import { ApplicationReviewModal } from '../components/ApplicationReviewModal';
import { api } from '../lib/api';
import { formatJobSourceLabel, getCompanyDirectUrl, getJobPostUrl } from '../lib/companyLinks';

export const RecommendationsPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [matches, setMatches] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [isMatching, setIsMatching] = useState(false);
  const [submittingMatchId, setSubmittingMatchId] = useState<string | null>(null);
  const [reviewContext, setReviewContext] = useState<{ application: any; job: any } | null>(null);
  const [minScore, setMinScore] = useState<number>(searchParams.get('strong') === 'true' ? 85 : 50);
  const [eligibleOnly, setEligibleOnly] = useState<boolean>(searchParams.get('eligible') === 'true');
  const [strongOnly, setStrongOnly] = useState<boolean>(searchParams.get('strong') === 'true');
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setEligibleOnly(searchParams.get('eligible') === 'true');
    const isStrong = searchParams.get('strong') === 'true';
    setStrongOnly(isStrong);
    if (isStrong) setMinScore(85);
  }, [searchParams]);

  const fetchMatches = async (scoreFilter = minScore, onlyEligible = eligibleOnly, onlyStrong = strongOnly) => {
    setLoading(true);
    try {
      const res = await api.get('/matching/recommendations', {
        params: {
          minScore: scoreFilter,
          eligibleOnly: onlyEligible || undefined,
          strongOnly: onlyStrong || undefined,
        },
      });
      setMatches(res.data.matches || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMatches(minScore, eligibleOnly, strongOnly);
  }, [minScore, eligibleOnly, strongOnly]);

  const handleRunEvaluation = async () => {
    setIsMatching(true);
    setNotice(null);
    try {
      const res = await api.post('/matching/evaluate');
      setNotice(res.data.message);
      await fetchMatches(minScore);
    } catch (err: any) {
      setNotice(err.response?.data?.message || 'Error evaluating matches');
    } finally {
      setIsMatching(false);
    }
  };

  const handlePrepareReview = async (match: any) => {
    setSubmittingMatchId(match._id);
    setNotice(null);
    try {
      const genRes = await api.post('/applications/generate', {
        jobId: match.jobId._id,
        submissionMethod:
          match.jobId.applicationMethod && match.jobId.applicationMethod !== 'external_redirect'
            ? match.jobId.applicationMethod
            : 'playwright_browser',
      });
      setReviewContext({
        application: genRes.data.application,
        job: match.jobId,
      });
    } catch (err: any) {
      setNotice(err.response?.data?.message || err.message);
    } finally {
      setSubmittingMatchId(null);
    }
  };

  const handleDismiss = async (jobId: string) => {
    try {
      await api.post(`/matching/dismiss/${jobId}`);
      setMatches((prev) => prev.filter((m) => m.jobId?._id !== jobId));
    } catch {
      // Ignore
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-5 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-adaptive text-white tracking-tight">
            AI Job Recommendations
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Explainable weighted scoring evaluated strictly against your verified candidate profile and preferences.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              const next = !eligibleOnly;
              setEligibleOnly(next);
              const params = new URLSearchParams(searchParams);
              if (next) params.set('eligible', 'true');
              else params.delete('eligible');
              setSearchParams(params);
            }}
            className={`h-9 px-3 rounded-lg border text-xs font-medium transition-colors ${
              eligibleOnly
                ? 'bg-indigo-600/20 border-indigo-500/40 text-indigo-300'
                : 'surface-panel bg-[#0f131d] border-slate-800 text-slate-400 hover:text-white'
            }`}
          >
            Profile Eligible Only
          </button>

          <button
            type="button"
            onClick={() => {
              const next = !strongOnly;
              setStrongOnly(next);
              const params = new URLSearchParams(searchParams);
              if (next) {
                params.set('strong', 'true');
                setMinScore(85);
              } else {
                params.delete('strong');
                setMinScore(50);
              }
              setSearchParams(params);
            }}
            className={`h-9 px-3 rounded-lg border text-xs font-medium transition-colors ${
              strongOnly
                ? 'bg-emerald-600/20 border-emerald-500/40 text-emerald-300'
                : 'surface-panel bg-[#0f131d] border-slate-800 text-slate-400 hover:text-white'
            }`}
          >
            Strong (≥85%)
          </button>

          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg surface-panel bg-[#0f131d] border border-slate-800/80 text-xs">
            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
            <span className="text-slate-400">Min Score:</span>
            <input
              type="range"
              min="30"
              max="95"
              step="5"
              value={minScore}
              onChange={(e) => {
                const nextScore = parseInt(e.target.value, 10);
                setMinScore(nextScore);
                if (nextScore < 85 && strongOnly) {
                  setStrongOnly(false);
                  const params = new URLSearchParams(searchParams);
                  params.delete('strong');
                  setSearchParams(params);
                }
              }}
              className="w-20 accent-blue-500"
            />
            <span className="font-mono font-bold text-blue-400">{minScore}%</span>
          </div>

          <button
            onClick={handleRunEvaluation}
            disabled={isMatching}
            className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isMatching ? 'animate-spin' : ''}`} />
            <span>{isMatching ? 'Evaluating...' : 'Re-Evaluate Matches'}</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="p-3.5 rounded-xl bg-blue-500/10 border border-blue-500/25 text-xs text-blue-300 flex items-center justify-between">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} className="text-slate-400 hover:text-white">
            Dismiss
          </button>
        </div>
      )}

      {loading ? (
        <div className="p-12 text-center text-slate-500 text-xs">Loading explainable recommendations...</div>
      ) : matches.length === 0 ? (
        <div className="p-12 text-center text-slate-500 text-xs rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80">
          No matches found above {minScore}%. Complete your profile and click &quot;Re-Evaluate Matches&quot;.
        </div>
      ) : (
        <div className="space-y-4">
          {matches.map((match) => (
            <div
              key={match._id}
              className="p-5 sm:p-6 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3
                      onClick={() => match.jobId?._id && navigate(`/jobs/${match.jobId._id}`)}
                      className="text-base font-bold text-adaptive text-white hover:text-blue-400 cursor-pointer"
                    >
                      {match.jobId?.title}
                    </h3>
                    <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded bg-slate-800/80 text-slate-300">
                      {match.jobId?.company}
                    </span>
                    <span
                      className={`text-[10px] font-semibold uppercase px-2 py-0.5 rounded border ${
                        match.applicationRecommendation === 'auto_apply'
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25'
                          : match.applicationRecommendation === 'review_first'
                          ? 'bg-amber-500/10 text-amber-400 border-amber-500/25'
                          : 'bg-slate-800 text-slate-400 border-slate-700'
                      }`}
                    >
                      {(match.applicationRecommendation || 'review_first').replace('_', ' ')}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-1 flex flex-wrap items-center gap-2">
                    <span>
                      {match.jobId?.location} • <span className="capitalize">{match.jobId?.workplaceType}</span> •{' '}
                      {formatJobSourceLabel(match.jobId?.source)}
                    </span>
                    {getJobPostUrl(match.jobId) && (
                      <a
                        href={getJobPostUrl(match.jobId)}
                        target="_blank"
                        rel="noreferrer"
                        className="text-blue-400 hover:underline inline-flex items-center gap-1"
                      >
                        Job Post <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    {getCompanyDirectUrl(match.jobId) && (
                      <a
                        href={getCompanyDirectUrl(match.jobId)}
                        target="_blank"
                        rel="noreferrer"
                        className="text-emerald-400 hover:underline inline-flex items-center gap-1"
                      >
                        Company Page <Globe className="w-3 h-3" />
                      </a>
                    )}
                  </p>
                </div>

                <div className="flex items-center gap-2.5">
                  <ScoreBadge score={match.matchScore} size="lg" />
                  <button
                    onClick={() => match.jobId?._id && navigate(`/jobs/${match.jobId._id}`)}
                    className="h-8 px-2.5 rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800 text-xs inline-flex items-center gap-1"
                  >
                    <Eye className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => handlePrepareReview(match)}
                    disabled={submittingMatchId === match._id || !match.eligibility}
                    className="h-8 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{submittingMatchId === match._id ? 'Preparing...' : 'Review & Apply'}</span>
                  </button>
                  <button
                    onClick={() => match.jobId?._id && handleDismiss(match.jobId._id)}
                    className="h-8 w-8 rounded-lg text-slate-500 hover:text-rose-400 flex items-center justify-center"
                    title="Dismiss match"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Explainable Reasoning */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-xl bg-emerald-500/5 border border-emerald-500/20 space-y-1.5">
                  <span className="text-[11px] font-semibold text-emerald-400 block">Reasons for Matching</span>
                  <p className="text-slate-300">{match.reasoning}</p>
                  {match.reasonsForMatching?.length > 0 && (
                    <ul className="list-disc list-inside text-[11px] text-slate-400 space-y-0.5">
                      {match.reasonsForMatching.map((r: string, i: number) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="p-3.5 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80 space-y-1.5">
                  <span className="text-[11px] font-semibold text-amber-400 block">Gaps & Eligibility Notes</span>
                  {match.eligibilityReason && (
                    <p className="text-rose-400 text-[11px] font-medium">{match.eligibilityReason}</p>
                  )}
                  {match.reasonsForRejection?.length > 0 ? (
                    <ul className="list-disc list-inside text-[11px] text-slate-400 space-y-0.5">
                      {match.reasonsForRejection.map((r: string, i: number) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-[11px] text-slate-500">All mandatory eligibility criteria satisfied.</p>
                  )}
                </div>
              </div>

              {/* Breakdown */}
              {match.breakdown && (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-[11px]">
                  {[
                    { label: 'Skills', val: match.breakdown.skillsScore, max: 35, bar: 'bg-blue-500' },
                    { label: 'Experience', val: match.breakdown.experienceScore, max: 25, bar: 'bg-emerald-500' },
                    { label: 'Title', val: match.breakdown.jobTitleScore, max: 15, bar: 'bg-violet-500' },
                    { label: 'Location', val: match.breakdown.locationScore, max: 10, bar: 'bg-amber-500' },
                    { label: 'Seniority', val: match.breakdown.seniorityScore, max: 10, bar: 'bg-indigo-500' },
                    { label: 'Keywords', val: match.breakdown.keywordsScore, max: 5, bar: 'bg-sky-400' },
                  ].map((b) => (
                    <div key={b.label} className="p-2 rounded-lg surface-subpanel bg-slate-950/60 border border-slate-800/80">
                      <span className="text-slate-400">
                        {b.label} ({b.val}/{b.max})
                      </span>
                      <div className="w-full bg-slate-800 h-1.5 rounded-full mt-1.5 overflow-hidden">
                        <div className={`${b.bar} h-full`} style={{ width: `${Math.min(100, (b.val / b.max) * 100)}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Skills Overlap */}
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {match.matchedSkills?.map((skill: string, idx: number) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                  >
                    <Check className="w-3 h-3" />
                    {skill}
                  </span>
                ))}
                {match.missingSkills?.slice(0, 5).map((skill: string, idx: number) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-400"
                  >
                    <X className="w-3 h-3" />
                    {skill}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {reviewContext && (
        <ApplicationReviewModal
          application={reviewContext.application}
          job={reviewContext.job}
          onClose={() => setReviewContext(null)}
          onSubmitted={(_app, msg) => setNotice(msg)}
          onSavedDraft={() =>
            setNotice(`Draft saved for ${reviewContext.job.company}. Inspect or submit from Application Tracker.`)
          }
        />
      )}
    </div>
  );
};
