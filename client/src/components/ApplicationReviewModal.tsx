import React, { useState, useEffect } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  FileText,
  Send,
  ShieldCheck,
  X,
  AlertTriangle,
} from 'lucide-react';
import { api } from '../lib/api';
import { sanitizeHttpUrl } from '../lib/url';

interface ApplicationReviewModalProps {
  application: any | null;
  job?: any | null;
  onClose: () => void;
  onSubmitted: (updatedApp: any, message: string) => void;
  onSavedDraft?: (updatedApp: any) => void;
}

export const ApplicationReviewModal: React.FC<ApplicationReviewModalProps> = ({
  application,
  job,
  onClose,
  onSubmitted,
  onSavedDraft,
}) => {
  const [coverLetter, setCoverLetter] = useState(application?.coverLetter || '');
  const [answers, setAnswers] = useState<Array<any>>(
    Array.isArray(application?.answers) ? application.answers : []
  );
  const [confirmed, setConfirmed] = useState(false);
  const [showResumePreview, setShowResumePreview] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (application) {
      setCoverLetter(application.coverLetter || '');
      setAnswers(Array.isArray(application.answers) ? application.answers : []);
      setConfirmed(false);
      setError(null);
    }
  }, [application]);

  useEffect(() => {
    if (!application) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [application, onClose]);

  if (!application) return null;

  const targetJob = job || (typeof application.jobId === 'object' ? application.jobId : null);
  const targetRisk = targetJob?.riskAssessment;
  const isHighRiskBlocked = targetRisk?.status === 'high_risk';
  const tailoredVersion =
    typeof application.tailoredResumeId === 'object' ? application.tailoredResumeId : null;

  const handleAnswerChange = (idx: number, val: string) => {
    setAnswers((prev) => prev.map((a, i) => (i === idx ? { ...a, answer: val } : a)));
  };

  const handleSaveForLater = async () => {
    setSavingDraft(true);
    setError(null);
    try {
      const res = await api.patch(`/applications/${application._id}/package`, {
        coverLetter,
        answers,
        approved: false,
      });
      if (onSavedDraft) {
        onSavedDraft(res.data.application);
      }
      onClose();
    } catch (err: any) {
      setError(err.response?.data?.message || err.message);
    } finally {
      setSavingDraft(false);
    }
  };

  const handleApproveAndSubmit = async () => {
    if (!confirmed) {
      setError('Please confirm that you have reviewed the application package before submitting.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await api.patch(`/applications/${application._id}/package`, {
        coverLetter,
        answers,
        approved: true,
      });
      const idempotencyKey = `web-${application._id}-${Date.now()}`;
      const subRes = await api.post(
        `/applications/${application._id}/submit`,
        { approved: true, idempotencyKey },
        { headers: { 'X-Idempotency-Key': idempotencyKey } }
      );
      const updatedApp = subRes.data.application;
      const msg =
        updatedApp.status === 'applied'
          ? `Confirmed submission to ${targetJob?.company || 'employer'} (${updatedApp.submissionResult?.confirmationId}).`
          : updatedApp.status === 'manual_handoff'
          ? `Manual handoff required for ${targetJob?.company || 'employer'}: ${updatedApp.handoffReason}`
          : `Application status: ${updatedApp.status}`;
      onSubmitted(updatedApp, msg);
      onClose();
    } catch (err: any) {
      setError(err.response?.data?.message || err.message);
    } finally {
      setSubmitting(false);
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
      aria-labelledby="review-modal-title"
    >
      <div className="surface-panel bg-[#0f131d] border border-slate-800 rounded-2xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-800 flex items-start justify-between gap-4 shrink-0">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <h3 id="review-modal-title" className="text-base font-bold text-adaptive text-white">
                Review &amp; Approve Application
              </h3>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              {targetJob?.title || 'Role'} • {targetJob?.company || 'Company'} • Adapter:{' '}
              <span className="font-mono text-blue-400">{application.submissionMethod}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
            aria-label="Close review modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {targetRisk && (targetRisk.status === 'high_risk' || targetRisk.status === 'review_required') && (
            <div
              className={`p-3 rounded-xl border flex items-start gap-2 ${
                isHighRiskBlocked
                  ? 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                  : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
              }`}
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-semibold">
                  {isHighRiskBlocked
                    ? 'High-Risk Listing: Automated Submission Blocked'
                    : 'Suspicious Listing Signals Detected'}
                </div>
                <p className="opacity-90">
                  {targetRisk.reasons
                    ?.filter((r: any) => r.severity !== 'info')
                    .map((r: any) => `${r.code}: ${r.summary}`)
                    .join(' | ')}
                </p>
              </div>
            </div>
          )}

          {/* Target Job Summary & Tailored Resume Preview */}
          <div className="p-4 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-blue-400" />
                <span className="font-semibold text-adaptive text-white">
                  Tailored Resume Package
                </span>
                {tailoredVersion?.atsScore !== undefined && (
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                    ATS Fit: {tailoredVersion.atsScore}%
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3">
                {sanitizeHttpUrl(targetJob?.applicationUrl) && (
                  <a
                    href={sanitizeHttpUrl(targetJob.applicationUrl)}
                    target="_blank"
                    rel="noreferrer"
                    className="text-blue-400 hover:underline inline-flex items-center gap-1 text-[11px]"
                  >
                    <span>View Posting</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                {application.tailoredResumeContent && (
                  <button
                    type="button"
                    onClick={() => setShowResumePreview((p) => !p)}
                    className="text-[11px] font-semibold text-slate-300 hover:text-white underline"
                  >
                    {showResumePreview ? 'Hide Resume Markdown' : 'Preview Tailored Resume'}
                  </button>
                )}
              </div>
            </div>

            {showResumePreview && application.tailoredResumeContent && (
              <pre className="p-3 rounded-lg surface-subpanel bg-[#090b10] border border-slate-800 text-[11px] text-adaptive text-slate-300 whitespace-pre-wrap font-mono max-h-48 overflow-y-auto">
                {application.tailoredResumeContent}
              </pre>
            )}
          </div>

          {/* Cover Letter */}
          <div className="space-y-1.5">
            <label
              htmlFor="review-cover-letter"
              className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400"
            >
              Tailored Cover Letter (Editable)
            </label>
            <textarea
              id="review-cover-letter"
              rows={6}
              value={coverLetter}
              onChange={(e) => setCoverLetter(e.target.value)}
              className="w-full p-3 rounded-xl surface-subpanel bg-slate-950 border border-slate-800 text-xs text-adaptive text-slate-200 leading-relaxed focus:outline-none focus:border-blue-500"
            />
          </div>

          {/* Screening Questionnaire Answers */}
          {answers.length > 0 && (
            <div className="space-y-2.5">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Screening Questionnaire Answers ({answers.length})
              </span>
              <div className="space-y-2.5">
                {answers.map((ans, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80 space-y-1.5"
                  >
                    <label className="block font-semibold text-adaptive text-slate-300">
                      {ans.question}
                    </label>
                    <input
                      type="text"
                      value={ans.answer}
                      onChange={(e) => handleAnswerChange(idx, e.target.value)}
                      className="w-full h-8 px-2.5 rounded-lg surface-panel bg-[#090b10] border border-slate-800 text-xs text-adaptive text-slate-200 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Explicit Consent Checkbox */}
          <label className="flex items-start gap-2.5 p-3.5 rounded-xl bg-blue-500/10 border border-blue-500/25 cursor-pointer">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
              className="mt-0.5 rounded border-slate-700 bg-slate-950 text-blue-600"
            />
            <span className="text-slate-200 leading-relaxed">
              I confirm that all details in my tailored resume, cover letter, and screening answers are accurate and authorize Hirvanta AI to submit this application to{' '}
              <strong>{targetJob?.company || 'this employer'}</strong>.
            </span>
          </label>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0 surface-panel bg-[#0d111a]">
          <button
            type="button"
            onClick={handleSaveForLater}
            disabled={savingDraft || submitting}
            className="h-9 px-4 rounded-lg border border-slate-700 hover:bg-slate-800 text-xs font-semibold text-adaptive text-slate-300 disabled:opacity-50"
          >
            {savingDraft ? 'Saving...' : 'Save Draft for Later'}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="h-9 px-3 rounded-lg text-xs text-slate-400 hover:text-white"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleApproveAndSubmit}
              disabled={submitting || !confirmed}
              className="h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {submitting ? (
                <span>Submitting...</span>
              ) : (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Approve &amp; Submit</span>
                  <Send className="w-3 h-3" />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
