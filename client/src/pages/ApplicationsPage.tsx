import React, { useEffect, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  Send,
  Eye,
  RefreshCw,
  ExternalLink,
  Globe,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { StatusPill } from '../components/StatusPill';
import { ApplicationReviewModal } from '../components/ApplicationReviewModal';
import { ApplicationDetailModal } from '../components/ApplicationDetailModal';
import { api } from '../lib/api';
import { formatJobSourceLabel, getCompanyDirectUrl, getJobPostUrl } from '../lib/companyLinks';

const PIPELINE_TABS = [
  { key: 'all', label: 'All', type: 'all' as const },
  { key: 'submitted', label: 'Submitted', type: 'group' as const },
  { key: 'awaiting_response', label: 'Awaiting Response', type: 'group' as const },
  { key: 'interview', label: 'Interviews', type: 'status' as const },
  { key: 'offer', label: 'Offers', type: 'status' as const },
  { key: 'rejected', label: 'Rejections', type: 'status' as const },
  { key: 'manual_handoff', label: 'Manual Handoffs', type: 'status' as const },
  { key: 'ready', label: 'Ready / Drafts', type: 'status' as const },
  { key: 'failed', label: 'Failed', type: 'status' as const },
];

export const ApplicationsPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [applications, setApplications] = useState<any[]>([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 40, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedApp, setSelectedApp] = useState<any>(null);
  const [reviewApp, setReviewApp] = useState<any>(null);
  const [loadingReviewId, setLoadingReviewId] = useState<string | null>(null);

  const activeGroup = searchParams.get('group') || '';
  const activeStatus = searchParams.get('status') || '';
  const activePage = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
  const targetApplicationId = searchParams.get('applicationId') || '';
  const targetJobId = searchParams.get('jobId') || '';
  const activeTabKey = activeGroup || activeStatus || 'all';

  const fetchApps = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/applications', {
        params: {
          group: activeGroup || undefined,
          status: !activeGroup && activeStatus ? activeStatus : undefined,
          page: activePage,
          limit: 40,
        },
      });
      const list = res.data.applications || [];
      setApplications(list);
      setPagination(
        res.data.pagination || {
          page: activePage,
          limit: 40,
          total: list.length,
          totalPages: 1,
        }
      );
    } catch (err: any) {
      console.error(err);
      setError(
        err?.response?.data?.message ||
          err?.message ||
          'Failed to load applications from server.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchApps();
  }, [activeGroup, activeStatus, activePage]);

  useEffect(() => {
    if (!targetApplicationId && !targetJobId) return;

    const openTarget = async () => {
      if (targetApplicationId) {
        try {
          const res = await api.get(`/applications/${targetApplicationId}`);
          if (res.data?.application) {
            setSelectedApp(res.data.application);
            return;
          }
        } catch {
          // Fall back to list search below
        }
      }

      if (targetJobId) {
        const localMatch = applications.find(
          (app) => String(app.jobId?._id || app.jobId) === String(targetJobId)
        );
        if (localMatch) {
          setSelectedApp(localMatch);
          return;
        }
        try {
          const res = await api.get('/applications', { params: { page: 1, limit: 100 } });
          const match = (res.data?.applications || []).find(
            (app: any) => String(app.jobId?._id || app.jobId) === String(targetJobId)
          );
          if (match) setSelectedApp(match);
        } catch {
          // Ignore if not found
        }
      }
    };

    openTarget();
  }, [targetApplicationId, targetJobId, applications.length]);

  const handleSelectTab = (tab: (typeof PIPELINE_TABS)[number]) => {
    const next = new URLSearchParams();
    if (tab.type === 'group') next.set('group', tab.key);
    if (tab.type === 'status') next.set('status', tab.key);
    setSearchParams(next);
  };

  const handlePageChange = (nextPage: number) => {
    const next = new URLSearchParams(searchParams);
    if (nextPage > 1) next.set('page', String(nextPage));
    else next.delete('page');
    setSearchParams(next);
  };

  const handleOpenReview = async (app: any) => {
    setLoadingReviewId(app._id);
    try {
      const res = await api.get(`/applications/${app._id}`);
      setReviewApp(res.data?.application || app);
    } catch {
      setReviewApp(app);
    } finally {
      setLoadingReviewId(null);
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
            Verified submission receipts, original job sources, company pages, and employer updates.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <span className="text-xs font-mono px-3 py-1.5 rounded-lg surface-panel bg-[#0f131d] border border-slate-800 text-adaptive text-slate-300">
            {(pagination.total || applications.length).toLocaleString()} application
            {(pagination.total || applications.length) === 1 ? '' : 's'}
          </span>
          <button
            type="button"
            onClick={fetchApps}
            disabled={loading}
            className="h-8 px-2.5 rounded-lg border border-slate-800 surface-panel bg-[#0f131d] text-slate-300 hover:text-white text-xs inline-flex items-center gap-1"
            title="Refresh applications"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Pipeline Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {PIPELINE_TABS.map((tab) => {
          const isActive = activeTabKey === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => handleSelectTab(tab)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                isActive
                  ? 'bg-blue-600 text-white'
                  : 'surface-panel bg-[#0f131d] text-slate-400 hover:text-white border border-slate-800/80'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={fetchApps}
            className="h-7 px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="p-12 text-center text-slate-500 text-xs">
          <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-blue-500" />
          Loading applications...
        </div>
      ) : applications.length === 0 ? (
        <div className="p-12 text-center text-slate-500 text-xs rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-2">
          <p>{error ? 'Could not load applications.' : 'No applications match this filter yet.'}</p>
          <div className="flex items-center justify-center gap-3">
            {activePage > 1 && (
              <button
                type="button"
                onClick={() => handlePageChange(1)}
                className="text-blue-400 hover:underline font-medium"
              >
                Reset to Page 1
              </button>
            )}
            {activeTabKey !== 'all' && (
              <button
                type="button"
                onClick={() => setSearchParams(new URLSearchParams())}
                className="text-blue-400 hover:underline font-medium"
              >
                View all applications
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs min-w-[780px]">
                <thead className="border-b border-slate-800/80 text-slate-400 font-semibold">
                  <tr>
                    <th className="p-4">Role &amp; Company</th>
                    <th className="p-4">Source &amp; Links</th>
                    <th className="p-4">Status</th>
                    <th className="p-4">Confirmation Ref</th>
                    <th className="p-4">Updated</th>
                    <th className="p-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/50">
                  {applications.map((app) => {
                    const jobPostUrl = getJobPostUrl(app.jobId);
                    const companyUrl = getCompanyDirectUrl(app.jobId);
                    return (
                      <tr
                        key={app._id}
                        onClick={() => setSelectedApp(app)}
                        className="hover:bg-slate-800/25 transition-colors cursor-pointer"
                      >
                        <td className="p-4">
                          <div className="font-semibold text-adaptive text-slate-200 hover:text-blue-400">
                            {app.jobId?.title || 'Role'}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {app.jobId?.company || app.offerDetails?.companyName || app.rejectionDetails?.companyName || 'Employer'}
                          </div>
                        </td>
                        <td className="p-4" onClick={(e) => e.stopPropagation()}>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                              {formatJobSourceLabel(app.jobId?.source)}
                            </span>
                            {jobPostUrl && (
                              <a
                                href={jobPostUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="text-[11px] text-blue-400 hover:underline inline-flex items-center gap-0.5"
                              >
                                Post <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                            {companyUrl && (
                              <a
                                href={companyUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="text-[11px] text-emerald-400 hover:underline inline-flex items-center gap-0.5"
                              >
                                Company <Globe className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                        </td>
                        <td className="p-4"><StatusPill status={app.status} /></td>
                        <td className="p-4 font-mono text-[11px] text-slate-400">
                          {app.submissionResult?.evidenceType === 'manual_receipt' ? 'Self-reported / ' :
                            app.submissionResult?.verified ? 'Provider confirmed / ' :
                            app.submissionResult?.uncertainOutcome ? 'Needs reconciliation / ' : ''}
                          {app.submissionResult?.confirmationId || '—'}
                        </td>
                        <td className="p-4 text-slate-500 text-[11px]">
                          {new Date(app.updatedAt).toLocaleDateString()}
                        </td>
                        <td className="p-4 text-right space-x-2" onClick={(e) => e.stopPropagation()}>
                          {app.jobId?._id && (
                            <button
                              type="button"
                              onClick={() => navigate(`/jobs/${app.jobId._id}`)}
                              className="h-7 px-2 rounded-lg border border-slate-800 text-slate-400 hover:text-white text-[11px] inline-flex items-center gap-1"
                            >
                              Job
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setSelectedApp(app)}
                            className="h-7 px-2.5 rounded-lg border border-slate-700/70 text-adaptive text-slate-300 hover:bg-slate-800 text-[11px] inline-flex items-center gap-1"
                          >
                            <Eye className="w-3 h-3" />
                            <span>Details</span>
                          </button>
                          {app.status === 'ready' && (
                            <button
                              type="button"
                              disabled={loadingReviewId === app._id}
                              onClick={() => handleOpenReview(app)}
                              className="h-7 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-60"
                            >
                              <Send className="w-3 h-3" />
                              <span>{loadingReviewId === app._id ? 'Loading...' : 'Review & Submit'}</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {pagination.totalPages > 1 && (
            <div className="flex items-center justify-between p-4 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 text-xs">
              <span className="text-slate-400">
                Showing page <span className="font-mono text-adaptive text-white font-semibold">{pagination.page}</span> of{' '}
                <span className="font-mono text-adaptive text-white font-semibold">{pagination.totalPages}</span> (
                {pagination.total.toLocaleString()} total)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={pagination.page <= 1}
                  onClick={() => handlePageChange(Math.max(1, pagination.page - 1))}
                  className="h-8 px-3 rounded-lg border border-slate-700 text-adaptive text-slate-300 hover:bg-slate-800/60 disabled:opacity-40 inline-flex items-center gap-1"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Prev</span>
                </button>
                <button
                  type="button"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => handlePageChange(Math.min(pagination.totalPages, pagination.page + 1))}
                  className="h-8 px-3 rounded-lg border border-slate-700 text-adaptive text-slate-300 hover:bg-slate-800/60 disabled:opacity-40 inline-flex items-center gap-1"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {selectedApp && (
        <ApplicationDetailModal
          application={selectedApp}
          onClose={() => setSelectedApp(null)}
          onUpdated={async (updated) => {
            setSelectedApp(updated);
            await fetchApps();
          }}
        />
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
