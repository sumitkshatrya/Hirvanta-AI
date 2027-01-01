import React, { useState } from 'react';
import { ShieldAlert, ShieldCheck, AlertTriangle, HelpCircle, Flag, RefreshCw } from 'lucide-react';
import type { IListingRiskAssessment } from '@hirvanta/shared';
import { api } from '../lib/api';

interface Listing {
  _id?: string;
  id?: string;
  location?: string;
  country?: string;
  workplaceType?: string;
  employmentType?: string;
  inferredSkills?: string[];
  riskAssessment?: IListingRiskAssessment;
}

const RISK_STYLES: Record<string, { label: string; cls: string }> = {
  high_risk: {
    label: 'High Risk — Automated Submission Blocked',
    cls: 'bg-rose-500/10 border-rose-500/30 text-rose-300',
  },
  review_required: {
    label: 'Review Required — Suspicious Signals Detected',
    cls: 'bg-amber-500/10 border-amber-500/30 text-amber-300',
  },
  insufficient_evidence: {
    label: 'Insufficient Evidence — Verify Employer Details',
    cls: 'bg-slate-800/70 border-slate-700 text-slate-300',
  },
  no_detected_signals: {
    label: 'No Scam Signals Detected (Not a Guarantee)',
    cls: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300',
  },
};

export function ListingEvidence({
  job,
  onRiskUpdated,
}: {
  job: Listing;
  onRiskUpdated?: (risk: IListingRiskAssessment) => void;
}) {
  const [riskOverride, setRiskOverride] = useState<IListingRiskAssessment | null>(null);
  const [reporting, setReporting] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [reportStatus, setReportStatus] = useState<string | null>(null);
  const [reassessing, setReassessing] = useState(false);

  const missing = [job.location, job.country, job.workplaceType, job.employmentType]
    .some((value) => !value || value === 'unknown' || value === 'any');

  const risk = riskOverride || job.riskAssessment;
  const jobId = job._id || job.id;

  const handleReassess = async () => {
    if (!jobId) return;
    setReassessing(true);
    setReportStatus(null);
    try {
      const res = await api.post(`/jobs/${jobId}/reassess-risk`);
      if (res.data?.riskAssessment) {
        setRiskOverride(res.data.riskAssessment);
        onRiskUpdated?.(res.data.riskAssessment);
      }
    } catch (err: any) {
      setReportStatus(err.response?.data?.message || 'Failed to reassess listing.');
    } finally {
      setReassessing(false);
    }
  };

  const handleReportFalsePositive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!jobId || reportReason.trim().length < 3) return;
    try {
      const res = await api.post(`/jobs/${jobId}/risk-report`, {
        reportedReason: reportReason.trim(),
      });
      if (res.data?.riskAssessment) {
        setRiskOverride(res.data.riskAssessment);
        onRiskUpdated?.(res.data.riskAssessment);
      }
      setReportStatus('False-positive report recorded.');
      setReporting(false);
      setReportReason('');
    } catch (err: any) {
      setReportStatus(err.response?.data?.message || 'Failed to submit report.');
    }
  };

  const style = risk ? RISK_STYLES[risk.status] || RISK_STYLES.insufficient_evidence : null;

  return (
    <div className="space-y-2.5">
      {missing && (
        <p className="text-sm text-amber-400">
          Partial listing. Check location and employment terms before applying.
        </p>
      )}
      {!!job.inferredSkills?.length && (
        <p className="text-sm text-slate-400">
          Possible skills from the listing (unconfirmed) / {job.inferredSkills.slice(0, 8).join(', ')}
        </p>
      )}

      {risk && style && (
        <div className={`p-3.5 rounded-xl border text-xs space-y-2 ${style.cls}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold">
              {risk.status === 'high_risk' ? (
                <ShieldAlert className="w-4 h-4 shrink-0" />
              ) : risk.status === 'review_required' ? (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              ) : risk.status === 'no_detected_signals' ? (
                <ShieldCheck className="w-4 h-4 shrink-0" />
              ) : (
                <HelpCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{style.label}</span>
              <span className="text-[10px] font-mono opacity-75">v{risk.version}</span>
            </div>

            {jobId && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleReassess}
                  disabled={reassessing}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-950/40 hover:bg-slate-950/70 text-[11px] font-medium"
                >
                  <RefreshCw className={`w-3 h-3 ${reassessing ? 'animate-spin' : ''}`} />
                  <span>{reassessing ? 'Checking...' : 'Reassess'}</span>
                </button>
                {(risk.status === 'high_risk' || risk.status === 'review_required') && (
                  <button
                    type="button"
                    onClick={() => setReporting((prev) => !prev)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-950/40 hover:bg-slate-950/70 text-[11px] font-medium"
                  >
                    <Flag className="w-3 h-3" />
                    <span>Report False Positive</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {risk.reasons?.length > 0 && (
            <ul className="space-y-1.5 pl-1">
              {risk.reasons.map((r, idx) => (
                <li key={`${r.code}-${idx}`} className="leading-relaxed">
                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-950/50 mr-1.5">
                    {r.code}
                  </span>
                  <span className="font-medium">{r.summary}</span>{' '}
                  {r.evidence && <span className="opacity-80">({r.evidence})</span>}
                  {r.action && <span className="block opacity-85 mt-0.5">Action: {r.action}</span>}
                </li>
              ))}
            </ul>
          )}

          <p className="text-[11px] opacity-80">{risk.disclaimer}</p>

          {typeof risk.falsePositiveReportCount === 'number' && risk.falsePositiveReportCount > 0 && (
            <p className="text-[11px] opacity-80">
              False-positive reports on this revision: {risk.falsePositiveReportCount}
            </p>
          )}

          {reporting && (
            <form onSubmit={handleReportFalsePositive} className="pt-2 space-y-2">
              <input
                type="text"
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                placeholder="Explain why this listing is legitimate (min 3 chars)..."
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950/70 border border-slate-700 text-xs text-slate-100"
                minLength={3}
                maxLength={200}
                required
              />
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold"
                >
                  Submit Report
                </button>
                <button
                  type="button"
                  onClick={() => setReporting(false)}
                  className="px-2.5 py-1 rounded-lg bg-slate-900 text-slate-300 text-[11px]"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {reportStatus && <p className="text-[11px] font-medium">{reportStatus}</p>}
        </div>
      )}
    </div>
  );
}
