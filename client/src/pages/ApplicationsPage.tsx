import React, { useEffect, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  Send,
  Eye,
  RefreshCw,
  ExternalLink,
  Globe,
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
  const [loading, setLoading] = useState(true);
  const [selectedApp, setSelectedApp] = useState<any>(null);
  const [reviewApp, setReviewApp] = useState<any>(null);

  const activeGroup = searchParams.get('group') || '';
  const activeStatus = searchParams.get('status') || '';
  const activeTabKey = activeGroup || activeStatus || 'all';

  const fetchApps = async () => {
    setLoading(true);
    try {
      const res = await api.get('/applications', {
        params: {
          group: activeGroup || undefined,
          status: !activeGroup && activeStatus ? activeStatus : undefined,
        },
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
  }, [activeGroup, activeStatus]);

  const handleSelectTab = (tab: (typeof PIPELINE_TABS)[number]) => {
    const next = new URLSearchParams();
    if (tab.type === 'group') next.set('group', tab.key);
    if (tab.type === 'status') next.set('status', tab.key);
    setSearchParams(next);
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

        <span className="text-xs font-mono px-3 py-1.5 rounded-lg surface-panel bg-[#0f131d] border border-slate-800 text-slate-300 self-start sm:self-auto">
          {applications.length} application{applications.length === 1 ? '' : 's'}
        </span>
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

      {loading ? (
        <div className="p-12 text-center text-slate-500 text-xs">
          <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-blue-500" />
          Loading applications...
        </div>
      ) : applications.length === 0 ? (
        <div className="p-12 text-center text-slate-500 text-xs rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-2">
          <p>No applications match this filter yet.</p>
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
      ) : (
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
                          {app.jobId?.company || 'Employer'}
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
                          className="h-7 px-2.5 rounded-lg border border-slate-700/70 text-slate-300 hover:bg-slate-800 text-[11px] inline-flex items-center gap-1"
                        >
                          <Eye className="w-3 h-3" />
                          <span>Details</span>
                        </button>
                        {app.status === 'ready' && (
                          <button
                            type="button"
                            onClick={() => setReviewApp(app)}
                            className="h-7 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                          >
                            <Send className="w-3 h-3" />
                            <span>Review &amp; Submit</span>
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
