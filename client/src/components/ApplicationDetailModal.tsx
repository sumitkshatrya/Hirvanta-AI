import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  CalendarCheck,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  Globe,
  Mail,
  MapPin,
  ShieldCheck,
  Trophy,
  Video,
  X,
  XCircle,
  AlertTriangle,
} from 'lucide-react';
import { StatusPill } from './StatusPill';
import { api } from '../lib/api';
import { formatJobSourceLabel, getCompanyDirectUrl, getJobPostUrl } from '../lib/companyLinks';
import { sanitizeHttpUrl } from '../lib/url';

interface ApplicationDetailModalProps {
  application: any | null;
  onClose: () => void;
  onUpdated?: (updatedApp: any) => void;
}

export const ApplicationDetailModal: React.FC<ApplicationDetailModalProps> = ({
  application,
  onClose,
  onUpdated,
}) => {
  const navigate = useNavigate();
  const [fullApplication, setFullApplication] = useState<any>(application);
  const [loadingFull, setLoadingFull] = useState(false);
  const [handoffConfirmationId, setHandoffConfirmationId] = useState('');
  const [handoffNotes, setHandoffNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setFullApplication(application);
    if (!application?._id) return;
    const needsDetailHydration =
      application.coverLetter === undefined ||
      application.answers === undefined ||
      application.executionLogs === undefined;
    if (!needsDetailHydration) return;

    let cancelled = false;
    setLoadingFull(true);
    api
      .get(`/applications/${application._id}`)
      .then((res) => {
        if (!cancelled && res.data?.application) {
          setFullApplication(res.data.application);
        }
      })
      .catch(() => {
        // Keep lightweight application details already loaded
      })
      .finally(() => {
        if (!cancelled) setLoadingFull(false);
      });
    return () => {
      cancelled = true;
    };
  }, [application]);

  useEffect(() => {
    if (!application) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [application, onClose]);

  if (!application || !fullApplication) return null;

  const activeApp = fullApplication;
  const job = typeof activeApp.jobId === 'object' ? activeApp.jobId : null;
  const jobPostUrl = getJobPostUrl(job);
  const companyDirectUrl = getCompanyDirectUrl(job);
  const offerDetails = activeApp.offerDetails;
  const rejectionDetails = activeApp.rejectionDetails;
  const interviewDetails = activeApp.interviewDetails;

  const handleCompleteHandoff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!handoffConfirmationId.trim()) return;
    setIsSubmitting(true);
    setError(null);
    try {
      const res = await api.post(`/applications/${activeApp._id}/complete-handoff`, {
        confirmationId: handoffConfirmationId.trim(),
        notes: handoffNotes.trim() || undefined,
      });
      setHandoffConfirmationId('');
      setHandoffNotes('');
      setFullApplication(res.data.application);
      if (onUpdated) onUpdated(res.data.application);
    } catch (err: any) {
      setError(err.response?.data?.message || err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
    >
      <div className="surface-panel bg-[#0f131d] border border-slate-800 rounded-2xl max-w-3xl w-full max-h-[88vh] overflow-y-auto p-6 space-y-5 shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill status={activeApp.status} />
              {job?.source && (
                <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded bg-blue-500/10 text-blue-400 border border-blue-500/20">
                  {formatJobSourceLabel(job.source)}
                </span>
              )}
              {job?.employerVerified && (
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 inline-flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3" />
                  Verified Employer ATS
                </span>
              )}
            </div>
            <h3 className="text-lg font-bold text-adaptive text-white">
              {job?.title || 'Application Details'}
            </h3>
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
              <span className="inline-flex items-center gap-1 font-semibold text-slate-200">
                <Building2 className="w-3.5 h-3.5 text-slate-400" />
                {job?.company || offerDetails?.companyName || rejectionDetails?.companyName || 'Company'}
              </span>
              {job?.location && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-slate-500" />
                  {job.location}
                </span>
              )}
              {job?.lastVerifiedAt && (
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                  <Clock className="w-3 h-3" />
                  Verified {new Date(job.lastVerifiedAt).toLocaleDateString()}
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Direct Job Post & Company Posting Links */}
        <div className="flex flex-wrap items-center gap-2.5">
          {jobPostUrl && (
            <a
              href={jobPostUrl}
              target="_blank"
              rel="noreferrer"
              className="h-9 px-3.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Open Original Job Post</span>
            </a>
          )}
          {companyDirectUrl && (
            <a
              href={companyDirectUrl}
              target="_blank"
              rel="noreferrer"
              className="h-9 px-3.5 rounded-lg border border-slate-700 hover:bg-slate-800/60 text-xs font-semibold text-adaptive text-slate-200 inline-flex items-center gap-1.5 transition-colors"
            >
              <Globe className="w-3.5 h-3.5 text-emerald-400" />
              <span>Company Direct Career Page</span>
            </a>
          )}
          {job?._id && (
            <button
              type="button"
              onClick={() => {
                onClose();
                navigate(`/jobs/${job._id}`);
              }}
              className="h-9 px-3.5 rounded-lg border border-slate-700 hover:bg-slate-800/60 text-xs font-medium text-slate-300 inline-flex items-center gap-1.5"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Full Job &amp; Verification Log</span>
            </button>
          )}
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-300">
            {error}
          </div>
        )}

        {/* Offer Received Details */}
        {activeApp.status === 'offer' && (
          <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-emerald-300 flex items-center gap-1.5 text-sm">
                <Trophy className="w-4 h-4" />
                Offer Received — {offerDetails?.companyName || job?.company || 'Employer'}
              </span>
              {offerDetails?.receivedAt && (
                <span className="text-[11px] font-mono text-emerald-300/80">
                  {new Date(offerDetails.receivedAt).toLocaleDateString()}
                </span>
              )}
            </div>
            {offerDetails?.emailSubject && (
              <p className="text-slate-200 font-semibold">Subject: {offerDetails.emailSubject}</p>
            )}
            {offerDetails?.recruiterEmail && (
              <p className="text-slate-300 flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-emerald-400" />
                <span>From: {offerDetails.recruiterEmail}</span>
              </p>
            )}
            {offerDetails?.compensation && (
              <p className="text-emerald-300 font-semibold">Compensation: {offerDetails.compensation}</p>
            )}
            {offerDetails?.summary && (
              <p className="text-adaptive text-slate-300 whitespace-pre-wrap leading-relaxed surface-subpanel bg-slate-950/50 p-3 rounded-lg border border-emerald-500/20">
                {offerDetails.summary}
              </p>
            )}
            {offerDetails?.nextSteps && (
              <p className="text-emerald-700 dark:text-emerald-200/90 text-[11px]">Next Steps: {offerDetails.nextSteps}</p>
            )}
          </div>
        )}

        {/* Rejection Details */}
        {activeApp.status === 'rejected' && (
          <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-rose-300 flex items-center gap-1.5 text-sm">
                <XCircle className="w-4 h-4" />
                Rejection Update — {rejectionDetails?.companyName || job?.company || 'Employer'}
              </span>
              {rejectionDetails?.receivedAt && (
                <span className="text-[11px] font-mono text-rose-300/80">
                  {new Date(rejectionDetails.receivedAt).toLocaleDateString()}
                </span>
              )}
            </div>
            {rejectionDetails?.emailSubject && (
              <p className="text-slate-200 font-semibold">Subject: {rejectionDetails.emailSubject}</p>
            )}
            {rejectionDetails?.recruiterEmail && (
              <p className="text-slate-300 flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-rose-400" />
                <span>From: {rejectionDetails.recruiterEmail}</span>
              </p>
            )}
            {rejectionDetails?.reason && (
              <p className="text-slate-300 leading-relaxed">{rejectionDetails.reason}</p>
            )}
            {rejectionDetails?.feedback && (
              <p className="text-adaptive text-slate-300 whitespace-pre-wrap leading-relaxed surface-subpanel bg-slate-950/50 p-3 rounded-lg border border-rose-500/20">
                {rejectionDetails.feedback}
              </p>
            )}
          </div>
        )}

        {/* Interview Schedule Details */}
        {(activeApp.status === 'interview' || interviewDetails?.interviewDates?.length > 0 || interviewDetails?.meetingLink) && (
          <div className="p-4 rounded-xl bg-violet-500/10 border border-violet-500/30 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-violet-300 flex items-center gap-1.5 text-sm">
                <CalendarCheck className="w-4 h-4" />
                Interview Schedule ({interviewDetails?.interviewType || 'Interview'})
              </span>
              {interviewDetails?.detectedAt && (
                <span className="text-[11px] font-mono text-violet-300/80">
                  Detected {new Date(interviewDetails.detectedAt).toLocaleDateString()}
                </span>
              )}
            </div>
            <p className="text-slate-200">
              {interviewDetails?.interviewDates?.length > 0
                ? `Scheduled Slots: ${interviewDetails.interviewDates.join(', ')}`
                : 'Check recruiter email for proposed interview times.'}
            </p>
            {sanitizeHttpUrl(interviewDetails?.meetingLink) && (
              <a
                href={sanitizeHttpUrl(interviewDetails.meetingLink)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-blue-400 underline font-medium"
              >
                <Video className="w-3.5 h-3.5" />
                <span>Join Interview Conference Link</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
            {interviewDetails?.recruiterEmail && (
              <p className="text-slate-300 flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-violet-400" />
                <span>Recruiter: {interviewDetails.recruiterEmail}</span>
              </p>
            )}
            {interviewDetails?.nextSteps && (
              <p className="text-slate-300 text-[11px] pt-1 border-t border-violet-500/20">
                Next Steps: {interviewDetails.nextSteps}
              </p>
            )}
          </div>
        )}

        {/* Verified Submission Receipt */}
        {activeApp.submissionResult?.confirmationId && (
          <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs space-y-1">
            <span className="font-semibold text-emerald-400 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" />
              Verified Submission Receipt
            </span>
            <p className="text-slate-200 font-mono text-[11px]">
              Confirmation ID: {activeApp.submissionResult.confirmationId}
            </p>
            <p className="text-slate-400 text-[11px]">
              Method: {activeApp.submissionMethod} •{' '}
              {activeApp.submissionResult.submittedAt
                ? new Date(activeApp.submissionResult.submittedAt).toLocaleString()
                : 'Recorded'}
            </p>
            {activeApp.submissionResult.details && (
              <p className="text-slate-400 text-[11px]">{activeApp.submissionResult.details}</p>
            )}
          </div>
        )}

        {/* Manual Handoff Completion Workflow */}
        {(activeApp.status === 'manual_handoff' || activeApp.status === 'failed') && (
          <form
            onSubmit={handleCompleteHandoff}
            className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/25 space-y-3 text-xs"
          >
            <div className="flex items-start gap-2 text-amber-300">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Manual Handoff Required</p>
                <p className="text-amber-200/80 text-[11px] mt-0.5">
                  {activeApp.handoffReason || activeApp.failureReason || 'Protected portal requires manual verification.'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                required
                value={handoffConfirmationId}
                onChange={(e) => setHandoffConfirmationId(e.target.value)}
                placeholder="Employer confirmation ID / email ref"
                className="h-9 px-3 surface-subpanel bg-slate-950 border border-slate-800 rounded-lg text-xs text-adaptive text-white"
              />
              <input
                type="text"
                value={handoffNotes}
                onChange={(e) => setHandoffNotes(e.target.value)}
                placeholder="Optional notes"
                className="h-9 px-3 surface-subpanel bg-slate-950 border border-slate-800 rounded-lg text-xs text-adaptive text-white"
              />
            </div>
            <button
              type="submit"
              disabled={isSubmitting}
              className="h-8 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold disabled:opacity-60"
            >
              {isSubmitting ? 'Saving...' : 'Confirm & Mark Submitted'}
            </button>
          </form>
        )}

        {loadingFull && (
          <p className="text-[11px] text-slate-400 font-mono">Loading full logs, answers, and cover letter...</p>
        )}

        {/* Status Timeline */}
        {activeApp.timeline?.length > 0 && (
          <div className="space-y-2">
            <h4 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Application Timeline</h4>
            <div className="space-y-1.5 max-h-40 overflow-y-auto">
              {[...activeApp.timeline].reverse().map((entry: any, idx: number) => (
                <div
                  key={idx}
                  className="p-2.5 rounded-lg surface-subpanel bg-slate-950/60 border border-slate-800/80 text-xs flex items-start justify-between gap-3"
                >
                  <div>
                    <span className="font-semibold uppercase text-[10px] text-blue-400 mr-2">
                      {String(entry.status || '').replace(/_/g, ' ')}
                    </span>
                    <span className="text-slate-300">{entry.notes}</span>
                  </div>
                  <span className="text-[10px] text-slate-500 shrink-0 font-mono">
                    {entry.changedAt ? new Date(entry.changedAt).toLocaleDateString() : ''}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Execution Logs */}
        {activeApp.executionLogs?.length > 0 && (
          <div className="space-y-2">
            <h4 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Execution Logs</h4>
            <div className="p-3 rounded-xl surface-subpanel bg-slate-950 border border-slate-800/80 font-mono text-[11px] space-y-1 max-h-36 overflow-y-auto">
              {activeApp.executionLogs.map((log: any, idx: number) => (
                <div key={idx} className="text-slate-300">
                  <span className="text-slate-500">[{log.step}]</span> {log.message}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Screening Answers */}
        {activeApp.answers?.length > 0 && (
          <div className="space-y-2">
            <h4 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
              Verified Screening Answers
            </h4>
            <div className="space-y-2">
              {activeApp.answers.map((ans: any, i: number) => (
                <div key={i} className="p-3 rounded-lg surface-subpanel bg-slate-950/60 border border-slate-800/80 text-xs">
                  <p className="font-semibold text-adaptive text-slate-300">{ans.question}</p>
                  <p className="text-slate-400 text-[11px] mt-0.5">{ans.answer}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Cover Letter */}
        {activeApp.coverLetter && (
          <div className="space-y-2">
            <h4 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Cover Letter</h4>
            <div className="p-4 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80 text-xs text-slate-300 whitespace-pre-wrap leading-relaxed max-h-44 overflow-y-auto">
              {activeApp.coverLetter}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
