import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Building,
  MapPin,
  ExternalLink,
  RefreshCw,
  Send,
  CheckCircle2,
  AlertTriangle,
  Briefcase,
} from 'lucide-react';
import { api } from '../lib/api';
import { sanitizeHttpUrl } from '../lib/url';
import { ApplicationReviewModal } from '../components/ApplicationReviewModal';

export const JobDetailsPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [job, setJob] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [applying, setApplying] = useState(false);
  const [reviewApplication, setReviewApplication] = useState<any | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'warn' | 'error'; msg: string } | null>(null);

  const fetchJob = async () => {
    if (!id) return;
    setLoading(true);
    try {
      const res = await api.get(`/jobs/${id}`);
      setJob(res.data.job);
    } catch (err: any) {
      setFeedback({ type: 'error', msg: err.response?.data?.message || 'Failed to load job details' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchJob();
  }, [id]);

  const handleVerifyAvailability = async () => {
    if (!id) return;
    setVerifying(true);
    setFeedback(null);
    try {
      const res = await api.post(`/jobs/${id}/verify`);
      setJob(res.data.job);
      const v = res.data.verification;
      setFeedback({
        type: v.isActive ? 'success' : 'warn',
        msg: v.isActive
          ? `Listing verified active (HTTP ${v.httpStatus || 200}).`
          : `Listing flagged expired: ${v.reason || 'Unavailable'}`,
      });
    } catch (err: any) {
      setFeedback({ type: 'error', msg: err.response?.data?.message || err.message });
    } finally {
      setVerifying(false);
    }
  };

  const handlePrepareReview = async () => {
    if (!id) return;
    setApplying(true);
    setFeedback(null);
    try {
      const genRes = await api.post('/applications/generate', {
        jobId: id,
        submissionMethod:
          job?.applicationMethod && job.applicationMethod !== 'external_redirect'
            ? job.applicationMethod
            : 'playwright_browser',
      });
      setReviewApplication(genRes.data.application);
    } catch (err: any) {
      setFeedback({ type: 'error', msg: err.response?.data?.message || err.message });
    } finally {
      setApplying(false);
    }
  };

  if (loading) {
    return (
      <div className="p-8 text-center text-xs text-slate-500">
        <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-blue-500" />
        Loading verified job metadata...
      </div>
    );
  }

  if (!job) {
    return (
      <div className="p-8 max-w-4xl mx-auto space-y-4">
        <button
          onClick={() => navigate('/jobs')}
          className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Jobs
        </button>
        <div className="p-8 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800 text-center text-xs text-slate-400">
          Job record not found.
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-5xl mx-auto space-y-6">
      <div className="flex items-center justify-between gap-4">
        <button
          onClick={() => navigate('/jobs')}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-blue-400"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Discover Jobs</span>
        </button>

        <div className="flex items-center gap-2">
          <button
            onClick={handleVerifyAvailability}
            disabled={verifying}
            className="h-9 px-3 rounded-lg border border-slate-700/80 text-xs font-medium text-adaptive text-slate-200 hover:bg-slate-800/50 inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${verifying ? 'animate-spin' : ''}`} />
            <span>{verifying ? 'Checking URL...' : 'Verify Availability'}</span>
          </button>

          <button
            onClick={handlePrepareReview}
            disabled={applying || job.isExpired}
            className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{applying ? 'Preparing...' : 'Review & Apply'}</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-4 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : feedback.type === 'warn'
              ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.msg}</span>
          </div>
          <button onClick={() => navigate('/applications')} className="underline font-semibold shrink-0">
            Open Tracker
          </button>
        </div>
      )}

      {/* Main Card */}
      <div className="p-6 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-800/80 pb-5">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-semibold uppercase px-2.5 py-0.5 rounded-full bg-blue-500/10 text-blue-400 border border-blue-500/20">
                {job.source}
              </span>
              <span
                className={`text-[10px] font-semibold uppercase px-2.5 py-0.5 rounded-full border ${
                  job.isExpired
                    ? 'bg-rose-500/10 text-rose-400 border-rose-500/25'
                    : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25'
                }`}
              >
                {job.isExpired ? 'Expired' : job.listingStatus || 'Active'}
              </span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800/80 text-slate-400">
                Method: {job.applicationMethod || 'playwright_browser'}
              </span>
            </div>

            <h1 className="text-xl sm:text-2xl font-bold text-adaptive text-white">{job.title}</h1>
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-200">
                <Building className="w-3.5 h-3.5 text-slate-500" />
                {job.company}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-slate-500" />
                {job.location} ({job.workplaceType})
              </span>
              <span className="inline-flex items-center gap-1.5 capitalize">
                <Briefcase className="w-3.5 h-3.5 text-slate-500" />
                {job.employmentType?.replace('_', ' ')} • {job.experienceLevel}
              </span>
            </div>
          </div>

          {sanitizeHttpUrl(job.applicationUrl) && (
            <a
              href={sanitizeHttpUrl(job.applicationUrl)}
              target="_blank"
              rel="noreferrer"
              className="h-9 px-3.5 rounded-lg border border-slate-700/80 text-xs font-medium text-blue-400 hover:bg-slate-800/50 inline-flex items-center gap-1.5 shrink-0"
            >
              <span>Original Posting</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>

        {/* Metadata Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80">
            <span className="text-[10px] uppercase text-slate-500 block">Salary Disclosed</span>
            <span className="font-semibold text-adaptive text-slate-200 mt-0.5 block">
              {job.salaryMin
                ? `${job.salaryCurrency || 'USD'} ${job.salaryMin.toLocaleString()}${
                    job.salaryMax ? ` - ${job.salaryMax.toLocaleString()}` : ''
                  }`
                : 'Not disclosed'}
            </span>
          </div>
          <div className="p-3 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80">
            <span className="text-[10px] uppercase text-slate-500 block">Experience Requirement</span>
            <span className="font-semibold text-adaptive text-slate-200 mt-0.5 block">
              {job.experienceRequirement || job.experienceLevel || 'Not specified'}
            </span>
          </div>
          <div className="p-3 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80">
            <span className="text-[10px] uppercase text-slate-500 block">First Discovered</span>
            <span className="font-semibold text-adaptive text-slate-200 mt-0.5 block">
              {new Date(job.discoveredAt).toLocaleDateString()}
            </span>
          </div>
          <div className="p-3 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80">
            <span className="text-[10px] uppercase text-slate-500 block">Last Verified</span>
            <span className="font-semibold text-adaptive text-slate-200 mt-0.5 block">
              {job.lastVerifiedAt ? new Date(job.lastVerifiedAt).toLocaleString() : 'At ingestion'}
            </span>
          </div>
        </div>

        {/* Skills */}
        {job.skillsRequired?.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Extracted Skills</h3>
            <div className="flex flex-wrap gap-1.5">
              {job.skillsRequired.map((s: string, i: number) => (
                <span
                  key={i}
                  className="text-xs px-2.5 py-1 rounded-lg surface-subpanel bg-slate-950 border border-slate-800 text-slate-300 font-mono"
                >
                  {s}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Description */}
        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Role Description</h3>
          <div className="p-4 rounded-xl surface-subpanel bg-slate-950/50 border border-slate-800/80 text-xs text-slate-300 leading-relaxed whitespace-pre-wrap">
            {job.description}
          </div>
        </div>
      </div>

      {reviewApplication && (
        <ApplicationReviewModal
          application={reviewApplication}
          job={job}
          onClose={() => setReviewApplication(null)}
          onSubmitted={(app, msg) =>
            setFeedback({
              type: app.status === 'applied' ? 'success' : 'warn',
              msg,
            })
          }
          onSavedDraft={() =>
            setFeedback({
              type: 'success',
              msg: `Draft saved for ${job.company}. Review and submit anytime from Application Tracker.`,
            })
          }
        />
      )}
    </div>
  );
};
