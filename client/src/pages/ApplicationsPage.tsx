import React, { useEffect, useState } from 'react';
import { Send, Eye, RefreshCw, CheckCircle2, AlertTriangle, ExternalLink } from 'lucide-react';
import { StatusPill } from '../components/StatusPill';
import { ApplicationReviewModal } from '../components/ApplicationReviewModal';
import { api } from '../lib/api';
import { sanitizeHttpUrl } from '../lib/url';

export const ApplicationsPage: React.FC = () => {
  const [applications, setApplications] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedApp, setSelectedApp] = useState<any>(null);
  const [reviewApp, setReviewApp] = useState<any>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [handoffConfirmationId, setHandoffConfirmationId] = useState('');
  const [handoffNotes, setHandoffNotes] = useState('');

  const fetchApps = async () => {
    setLoading(true);
    try {
      const res = await api.get('/applications', {
        params: { status: statusFilter || undefined },
      });
      setApplications(res.data.applications || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchApps();
  }, [statusFilter]);

  const handleCompleteHandoff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedApp || !handoffConfirmationId.trim()) return;
    setIsSubmitting(true);
    try {
      const res = await api.post(`/applications/${selectedApp._id}/complete-handoff`, {
        confirmationId: handoffConfirmationId.trim(),
        notes: handoffNotes.trim() || undefined,
      });
      setSelectedApp(res.data.application);
      setHandoffConfirmationId('');
      setHandoffNotes('');
      await fetchApps();
    } catch (err: any) {
      alert(err.response?.data?.message || err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-5 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-adaptive text-white tracking-tight">
            Application Tracker
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Verified submission receipts, execution audit logs, and manual handoff resolution for protected portals.
          </p>
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-9 surface-panel bg-[#0f131d] border border-slate-800 rounded-lg px-3 text-xs text-adaptive text-slate-300 focus:outline-none focus:border-blue-500 self-start sm:self-auto"
        >
          <option value="">All Statuses</option>
          <option value="ready">Ready</option>
          <option value="submitting">Submitting</option>
          <option value="applied">Applied (Verified)</option>
          <option value="manual_handoff">Manual Handoff Required</option>
          <option value="under_review">Under Review</option>
          <option value="interview">Interview</option>
          <option value="offer">Offer</option>
          <option value="rejected">Rejected</option>
          <option value="failed">Failed</option>
        </select>
      </div>

      {loading ? (
        <div className="p-12 text-center text-slate-500 text-xs">
          <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-blue-500" />
          Loading applications...
        </div>
      ) : applications.length === 0 ? (
        <div className="p-12 text-center text-slate-500 text-xs rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80">
          No applications recorded yet.
        </div>
      ) : (
        <div className="rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[700px]">
              <thead className="border-b border-slate-800/80 text-slate-400 font-semibold">
                <tr>
                  <th className="p-4">Role & Company</th>
                  <th className="p-4">Adapter</th>
                  <th className="p-4">Status</th>
                  <th className="p-4">Confirmation Ref</th>
                  <th className="p-4">Updated</th>
                  <th className="p-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/50">
                {applications.map((app) => (
                  <tr key={app._id} className="hover:bg-slate-800/20 transition-colors">
                    <td className="p-4">
                      <div className="font-semibold text-adaptive text-slate-200">{app.jobId?.title || 'Role'}</div>
                      <div className="text-[11px] text-slate-500">{app.jobId?.company}</div>
                    </td>
                    <td className="p-4 text-slate-400 font-mono text-[11px]">{app.submissionMethod}</td>
                    <td className="p-4"><StatusPill status={app.status} /></td>
                    <td className="p-4 font-mono text-[11px] text-slate-400">
                      {app.submissionResult?.confirmationId || '—'}
                    </td>
                    <td className="p-4 text-slate-500 text-[11px]">
                      {new Date(app.updatedAt).toLocaleDateString()}
                    </td>
                    <td className="p-4 text-right space-x-2">
                      <button
                        onClick={() => setSelectedApp(app)}
                        className="h-7 px-2.5 rounded-lg border border-slate-700/70 text-slate-300 hover:bg-slate-800 text-[11px] inline-flex items-center gap-1"
                      >
                        <Eye className="w-3 h-3" />
                        <span>Inspect</span>
                      </button>
                      {app.status === 'ready' && (
                        <button
                          onClick={() => setReviewApp(app)}
                          disabled={isSubmitting}
                          className="h-7 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                        >
                          <Send className="w-3 h-3" />
                          <span>Review &amp; Submit</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Inspection & Manual Handoff Modal */}
      {selectedApp && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="surface-panel bg-[#0f131d] border border-slate-800 rounded-2xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-start justify-between border-b border-slate-800 pb-4">
              <div>
                <h3 className="text-base font-bold text-adaptive text-white">{selectedApp.jobId?.title}</h3>
                <p className="text-xs text-slate-400">{selectedApp.jobId?.company}</p>
              </div>
              <button onClick={() => setSelectedApp(null)} className="text-slate-400 hover:text-white">
                ✕
              </button>
            </div>

            {selectedApp.submissionResult?.confirmationId && (
              <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs space-y-1">
                <span className="font-semibold text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  Verified Submission Receipt
                </span>
                <p className="text-slate-300 font-mono text-[11px]">
                  Confirmation ID: {selectedApp.submissionResult.confirmationId}
                </p>
                <p className="text-slate-400 text-[11px]">{selectedApp.submissionResult.details}</p>
              </div>
            )}

            {/* Manual Handoff Completion Workflow */}
            {(selectedApp.status === 'manual_handoff' || selectedApp.status === 'failed') && (
              <form
                onSubmit={handleCompleteHandoff}
                className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/25 space-y-3 text-xs"
              >
                <div className="flex items-start gap-2 text-amber-300">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">Manual Handoff Required</p>
                    <p className="text-amber-200/80 text-[11px] mt-0.5">
                      {selectedApp.handoffReason || selectedApp.failureReason}
                    </p>
                    {sanitizeHttpUrl(selectedApp.jobId?.applicationUrl) && (
                      <a
                        href={sanitizeHttpUrl(selectedApp.jobId.applicationUrl)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-blue-400 underline mt-1.5"
                      >
                        Open Application Page <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    required
                    value={handoffConfirmationId}
                    onChange={(e) => setHandoffConfirmationId(e.target.value)}
                    placeholder="Employer confirmation ID / email ref"
                    className="h-9 px-3 surface-subpanel bg-slate-950 border border-slate-800 rounded-lg text-xs text-white"
                  />
                  <input
                    type="text"
                    value={handoffNotes}
                    onChange={(e) => setHandoffNotes(e.target.value)}
                    placeholder="Optional notes"
                    className="h-9 px-3 surface-subpanel bg-slate-950 border border-slate-800 rounded-lg text-xs text-white"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="h-8 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
                >
                  Confirm & Mark Submitted
                </button>
              </form>
            )}

            {/* Execution Logs */}
            {selectedApp.executionLogs?.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Execution Logs</h4>
                <div className="p-3 rounded-xl surface-subpanel bg-slate-950 border border-slate-800/80 font-mono text-[11px] space-y-1 max-h-40 overflow-y-auto">
                  {selectedApp.executionLogs.map((log: any, idx: number) => (
                    <div key={idx} className="text-slate-300">
                      <span className="text-slate-500">[{log.step}]</span> {log.message}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Screening Answers */}
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                Verified Screening Answers
              </h4>
              <div className="space-y-2">
                {selectedApp.answers?.map((ans: any, i: number) => (
                  <div key={i} className="p-3 rounded-lg surface-subpanel bg-slate-950/60 border border-slate-800/80 text-xs">
                    <p className="font-semibold text-adaptive text-slate-300">{ans.question}</p>
                    <p className="text-slate-400 text-[11px] mt-0.5">{ans.answer}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Cover Letter */}
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Cover Letter</h4>
              <div className="p-4 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80 text-xs text-slate-300 whitespace-pre-wrap leading-relaxed max-h-48 overflow-y-auto">
                {selectedApp.coverLetter}
              </div>
            </div>
          </div>
        </div>
      )}

      {reviewApp && (
        <ApplicationReviewModal
          application={reviewApp}
          job={reviewApp.jobId}
          onClose={() => setReviewApp(null)}
          onSubmitted={async () => {
            await fetchApps();
          }}
          onSavedDraft={async () => {
            await fetchApps();
          }}
        />
      )}
    </div>
  );
};
