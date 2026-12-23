import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search,
  Sparkles,
  Send,
  CalendarCheck,
  CheckCircle2,
  XCircle,
  Trophy,
  ArrowRight,
  Clock,
  AlertTriangle,
  Cpu,
  Activity,
  Percent,
  ExternalLink,
  Globe,
} from 'lucide-react';
import { MetricCard } from '../components/MetricCard';
import { ActivityFeed, type ActivityItem } from '../components/ActivityFeed';
import { StatusPill } from '../components/StatusPill';
import { ApplicationDetailModal } from '../components/ApplicationDetailModal';
import { api } from '../lib/api';
import { getCompanyDirectUrl, getJobPostUrl } from '../lib/companyLinks';

export const OverviewPage: React.FC = () => {
  const navigate = useNavigate();
  const [metrics, setMetrics] = useState<any>(null);
  const [analytics, setAnalytics] = useState<any>(null);
  const [activity, setActivity] = useState<any[]>([]);
  const [recentApps, setRecentApps] = useState<any[]>([]);
  const [autopilot, setAutopilot] = useState<any>(null);
  const [workerHealth, setWorkerHealth] = useState<any>(null);
  const [integrations, setIntegrations] = useState<any>(null);
  const [selectedApp, setSelectedApp] = useState<any>(null);
  const [recentAppsPage, setRecentAppsPage] = useState(1);
  const RECENT_APPS_PER_PAGE = 5;
  const [loading, setLoading] = useState(true);

  const fetchData = async () => {
    try {
      const [metricsRes, activityRes, autopilotRes, integrationsRes] = await Promise.allSettled([
        api.get('/analytics/metrics'),
        api.get('/analytics/activity'),
        api.get('/jobs/autopilot/status'),
        api.get('/settings/integrations'),
      ]);

      if (metricsRes.status === 'fulfilled') {
        setMetrics(metricsRes.value.data.metrics);
        setAnalytics(metricsRes.value.data.analytics);
      }
      if (activityRes.status === 'fulfilled') {
        setActivity(activityRes.value.data.feed || []);
        setRecentApps(activityRes.value.data.recentApplications || []);
        setRecentAppsPage(1);
      }
      if (autopilotRes.status === 'fulfilled') {
        setAutopilot(autopilotRes.value.data.autopilot);
        setWorkerHealth(autopilotRes.value.data.workerHealth);
      }
      if (integrationsRes.status === 'fulfilled') {
        setIntegrations(integrationsRes.value.data.services);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    const handler = () => fetchData();
    window.addEventListener('hirvanta:synced', handler);
    return () => window.removeEventListener('hirvanta:synced', handler);
  }, []);

  const upcomingInterviews = recentApps.filter((a) => a.status === 'interview');
  const failedAlerts = workerHealth?.failedAlerts || [];

  const funnelStages = [
    { label: 'Jobs Discovered', value: metrics?.jobsDiscovered ?? 0, color: 'bg-blue-500', to: '/jobs' },
    { label: 'Verified Active', value: metrics?.verifiedActiveJobs ?? 0, color: 'bg-sky-500', to: '/jobs?verified=active' },
    { label: 'Profile Eligible', value: metrics?.eligibleJobs ?? 0, color: 'bg-indigo-500', to: '/recommendations?eligible=true' },
    { label: 'Submitted', value: metrics?.applicationsSubmitted ?? 0, color: 'bg-emerald-500', to: '/applications?group=submitted' },
    { label: 'Interviews', value: metrics?.interviewsScheduled ?? 0, color: 'bg-violet-500', to: '/interviews' },
    { label: 'Offers', value: metrics?.offersReceived ?? 0, color: 'bg-teal-400', to: '/offers' },
  ];
  const funnelMax = Math.max(1, ...funnelStages.map((s) => s.value));

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Top Status Strip */}
      <div className="p-5 sm:p-6 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-2 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                autopilot?.userEnabled
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25'
                  : 'bg-slate-500/10 text-slate-400 border-slate-700'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${autopilot?.userEnabled ? 'bg-emerald-400' : 'bg-slate-500'}`} />
              {autopilot?.userEnabled ? 'Autopilot Active' : 'Autopilot Paused'}
            </span>
            {autopilot?.currentTask && (
              <span className="text-[11px] font-mono text-blue-400 truncate">
                {autopilot.currentTask}
              </span>
            )}
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-adaptive text-white tracking-tight">
            Autonomous Career Pipeline
          </h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            Every metric below reflects live persisted MongoDB & Redis telemetry across discovery, matching, ATS submissions, and email reply intelligence.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            onClick={() => navigate('/recommendations')}
            className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Review AI Matches</span>
          </button>
          <button
            onClick={() => navigate('/settings')}
            className="h-9 px-4 rounded-lg border border-slate-700/80 hover:bg-slate-800/50 text-adaptive text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <span>Control Center</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 10 Interactive Database-Backed KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
        <MetricCard
          label="Total Jobs Discovered"
          value={metrics?.jobsDiscovered ?? 0}
          icon={Search}
          subtext="Normalized listings"
          color="blue"
          onClick={() => navigate('/jobs')}
        />
        <MetricCard
          label="Verified Active Jobs"
          value={metrics?.verifiedActiveJobs ?? 0}
          icon={CheckCircle2}
          subtext="Non-expired URLs"
          color="emerald"
          onClick={() => navigate('/jobs?verified=active')}
        />
        <MetricCard
          label="Matching Profile"
          value={metrics?.eligibleJobs ?? 0}
          icon={Sparkles}
          subtext={`${metrics?.strongMatches ?? 0} strong (≥85%)`}
          color="indigo"
          onClick={() => navigate('/recommendations?eligible=true')}
        />
        <MetricCard
          label="Applications Submitted"
          value={metrics?.applicationsSubmitted ?? 0}
          icon={Send}
          subtext="Verified receipts"
          color="emerald"
          onClick={() => navigate('/applications?group=submitted')}
        />
        <MetricCard
          label="Awaiting Response"
          value={metrics?.applicationsAwaitingResponse ?? 0}
          icon={Clock}
          subtext="Applied / Under review"
          color="amber"
          onClick={() => navigate('/applications?group=awaiting_response')}
        />
        <MetricCard
          label="Interviews Scheduled"
          value={metrics?.interviewsScheduled ?? 0}
          icon={CalendarCheck}
          subtext="Detected via email"
          color="purple"
          onClick={() => navigate('/interviews')}
        />
        <MetricCard
          label="Rejections"
          value={metrics?.rejections ?? 0}
          icon={XCircle}
          subtext="Employer updates"
          color="rose"
          onClick={() => navigate('/rejections')}
        />
        <MetricCard
          label="Offers Received"
          value={metrics?.offersReceived ?? 0}
          icon={Trophy}
          subtext="Final offers"
          color="emerald"
          onClick={() => navigate('/offers')}
        />
        <MetricCard
          label="Success Rate"
          value={`${metrics?.applicationSuccessRate ?? 0}%`}
          icon={Percent}
          subtext="Interviews + offers"
          color="blue"
          onClick={() => navigate('/analytics')}
        />
        <MetricCard
          label="Manual Handoffs"
          value={metrics?.pendingManualHandoffs ?? 0}
          icon={AlertTriangle}
          subtext="CAPTCHA / MFA queue"
          color="amber"
          onClick={() => navigate('/applications?status=manual_handoff')}
        />
      </div>

      {/* Funnel + Discovery Trends + Health */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Application Funnel */}
        <div className="p-5 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-adaptive text-white">Application Funnel</h3>
            <span className="text-[11px] text-slate-500 font-mono">Live DB</span>
          </div>
          <div className="space-y-3">
            {funnelStages.map((stage) => {
              const pct = stage.value === 0 ? 0 : Math.max(4, Math.round((stage.value / funnelMax) * 100));
              return (
                <button
                  key={stage.label}
                  type="button"
                  onClick={() => navigate(stage.to)}
                  className="w-full text-left space-y-1 group cursor-pointer"
                >
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-400 group-hover:text-blue-400 transition-colors">{stage.label}</span>
                    <span className="font-mono font-semibold text-adaptive text-slate-200">{stage.value}</span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-800/70 overflow-hidden">
                    <div className={`h-full rounded-full ${stage.color}`} style={{ width: `${pct}%` }} />
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Job Discovery Trends */}
        <div className="p-5 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-adaptive text-white">Job Discovery Trends</h3>
            <span className="text-[11px] text-slate-500 font-mono">Last 14d</span>
          </div>
          {!analytics?.discoveryTrends?.length ? (
            <div className="h-40 flex items-center justify-center text-xs text-slate-500 text-center">
              No discovery history in the last 14 days yet. Trigger Job Discovery to start tracking daily volume.
            </div>
          ) : (
            <div className="h-44 flex items-end gap-1.5 pt-4">
              {analytics.discoveryTrends.map((day: any) => {
                const maxDay = Math.max(1, ...analytics.discoveryTrends.map((d: any) => d.discovered));
                const heightPct = Math.max(8, Math.round((day.discovered / maxDay) * 100));
                return (
                  <div key={day._id} className="flex-1 flex flex-col items-center gap-1 group">
                    <span className="text-[10px] font-mono text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity">
                      {day.discovered}
                    </span>
                    <div
                      className="w-full rounded-t bg-blue-500/80 hover:bg-blue-400 transition-colors"
                      style={{ height: `${heightPct}%` }}
                      title={`${day._id}: ${day.discovered} discovered`}
                    />
                    <span className="text-[9px] font-mono text-slate-500 truncate max-w-full">
                      {day._id.slice(5)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Integration & Worker Health */}
        <div className="p-5 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-adaptive text-white flex items-center gap-2">
              <Cpu className="w-4 h-4 text-blue-400" />
              <span>Integration & Worker Health</span>
            </h3>
            <button onClick={() => navigate('/integrations')} className="text-[11px] text-blue-400 hover:underline">
              Manage
            </button>
          </div>

          <div className="space-y-2.5 text-xs">
            <div className="p-2.5 rounded-lg surface-subpanel bg-slate-950/60 border border-slate-800/80 flex items-center justify-between">
              <span className="text-slate-400">Queue Engine</span>
              <span className="font-mono text-[11px] text-emerald-400">
                {workerHealth?.redisConnected ? 'BullMQ + Redis' : 'MongoDB Persistent'}
              </span>
            </div>
            <div className="p-2.5 rounded-lg surface-subpanel bg-slate-950/60 border border-slate-800/80 flex items-center justify-between">
              <span className="text-slate-400">AI Engine</span>
              <span className={`font-mono text-[11px] ${integrations?.aiEngine?.connected ? 'text-emerald-400' : 'text-amber-400'}`}>
                {integrations?.aiEngine?.connected ? `${integrations.aiEngine.provider} (${integrations.aiEngine.model})` : 'Key Missing'}
              </span>
            </div>
            <div className="p-2.5 rounded-lg surface-subpanel bg-slate-950/60 border border-slate-800/80 flex items-center justify-between">
              <span className="text-slate-400">Gmail OAuth</span>
              <span className={`font-mono text-[11px] ${integrations?.gmailOAuth?.connected ? 'text-emerald-400' : 'text-slate-500'}`}>
                {integrations?.gmailOAuth?.connected ? 'Connected' : 'Not Connected'}
              </span>
            </div>
            <div className="p-2.5 rounded-lg surface-subpanel bg-slate-950/60 border border-slate-800/80 flex items-center justify-between">
              <span className="text-slate-400">WhatsApp Cloud</span>
              <span className={`font-mono text-[11px] ${integrations?.whatsapp?.connected ? 'text-emerald-400' : 'text-slate-500'}`}>
                {integrations?.whatsapp?.connected ? 'Verified' : 'Not Connected'}
              </span>
            </div>
          </div>

          {failedAlerts.length > 0 && (
            <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/25 text-[11px] text-rose-300 space-y-1">
              <span className="font-semibold flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5" />
                {failedAlerts.length} Failed Background Task(s)
              </span>
              <p className="text-rose-300/80 truncate">{failedAlerts[0].lastError || failedAlerts[0].jobName}</p>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Row: Recent Applications, Upcoming Interviews, Live Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-adaptive text-white">Recent Applications</h3>
            <button onClick={() => navigate('/applications')} className="text-xs text-blue-400 hover:underline font-medium">
              View all
            </button>
          </div>

          <div className="rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 overflow-hidden">
            {loading ? (
              <div className="p-8 text-center text-xs text-slate-500">Loading applications...</div>
            ) : recentApps.length === 0 ? (
              <div className="p-8 text-center text-slate-500 text-xs">
                No applications recorded yet. Match jobs or enable Autopilot in Control Center.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs min-w-[480px]">
                  <thead className="border-b border-slate-800/80 text-slate-400 font-semibold">
                    <tr>
                      <th className="p-3.5">Role & Company</th>
                      <th className="p-3.5">Adapter</th>
                      <th className="p-3.5">Status</th>
                      <th className="p-3.5">Updated</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/50">
                    {recentApps
                      .slice(
                        (Math.min(recentAppsPage, Math.max(1, Math.ceil(recentApps.length / RECENT_APPS_PER_PAGE))) - 1) *
                          RECENT_APPS_PER_PAGE,
                        Math.min(recentAppsPage, Math.max(1, Math.ceil(recentApps.length / RECENT_APPS_PER_PAGE))) *
                          RECENT_APPS_PER_PAGE
                      )
                      .map((app) => {
                      const jobPostUrl = getJobPostUrl(app.jobId);
                      const companyUrl = getCompanyDirectUrl(app.jobId);
                      return (
                        <tr
                          key={app._id}
                          onClick={() => setSelectedApp(app)}
                          className="hover:bg-slate-800/30 transition-colors cursor-pointer"
                        >
                          <td className="p-3.5">
                            <div className="font-semibold text-adaptive text-slate-200 hover:text-blue-400">
                              {app.jobId?.title || 'Role'}
                            </div>
                            <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-2 mt-0.5">
                              <span>{app.jobId?.company || 'Company'}</span>
                              {jobPostUrl && (
                                <a
                                  href={jobPostUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="text-blue-400 hover:underline inline-flex items-center gap-0.5"
                                >
                                  Post <ExternalLink className="w-2.5 h-2.5" />
                                </a>
                              )}
                              {companyUrl && (
                                <a
                                  href={companyUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="text-emerald-400 hover:underline inline-flex items-center gap-0.5"
                                >
                                  Company <Globe className="w-2.5 h-2.5" />
                                </a>
                              )}
                            </div>
                          </td>
                          <td className="p-3.5 text-slate-400 font-mono text-[11px]">{app.submissionMethod}</td>
                          <td className="p-3.5"><StatusPill status={app.status} /></td>
                          <td className="p-3.5 text-slate-500 text-[11px]">
                            {new Date(app.updatedAt).toLocaleDateString()}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {recentApps.length > RECENT_APPS_PER_PAGE && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-t border-slate-800/80 bg-slate-950/30">
                <span className="text-[11px] text-slate-400">
                  Showing {(Math.min(recentAppsPage, Math.ceil(recentApps.length / RECENT_APPS_PER_PAGE)) - 1) * RECENT_APPS_PER_PAGE + 1}–
                  {Math.min(
                    Math.min(recentAppsPage, Math.ceil(recentApps.length / RECENT_APPS_PER_PAGE)) * RECENT_APPS_PER_PAGE,
                    recentApps.length
                  )}{' '}
                  of {recentApps.length}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setRecentAppsPage((p) => Math.max(1, p - 1))}
                    disabled={recentAppsPage <= 1}
                    className="h-7 px-2.5 rounded-md border border-slate-700 hover:bg-slate-800/60 disabled:opacity-40 disabled:cursor-not-allowed text-[11px] font-medium text-slate-200"
                  >
                    Prev
                  </button>
                  {Array.from({ length: Math.ceil(recentApps.length / RECENT_APPS_PER_PAGE) }, (_, i) => i + 1).map((pageNum) => (
                    <button
                      key={pageNum}
                      type="button"
                      onClick={() => setRecentAppsPage(pageNum)}
                      className={`h-7 min-w-7 px-2 rounded-md text-[11px] font-medium border ${
                        pageNum === Math.min(recentAppsPage, Math.ceil(recentApps.length / RECENT_APPS_PER_PAGE))
                          ? 'bg-blue-600 border-blue-500 text-white'
                          : 'border-slate-700 hover:bg-slate-800/60 text-slate-300'
                      }`}
                    >
                      {pageNum}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      setRecentAppsPage((p) => Math.min(Math.ceil(recentApps.length / RECENT_APPS_PER_PAGE), p + 1))
                    }
                    disabled={recentAppsPage >= Math.ceil(recentApps.length / RECENT_APPS_PER_PAGE)}
                    className="h-7 px-2.5 rounded-md border border-slate-700 hover:bg-slate-800/60 disabled:opacity-40 disabled:cursor-not-allowed text-[11px] font-medium text-slate-200"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Upcoming Interviews */}
          <div className="p-5 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-adaptive text-white flex items-center gap-2">
                <CalendarCheck className="w-4 h-4 text-violet-400" />
                <span>Upcoming Interviews</span>
              </h3>
              <button onClick={() => navigate('/interviews')} className="text-xs text-blue-400 hover:underline">
                Open Tracker
              </button>
            </div>
            {upcomingInterviews.length === 0 ? (
              <p className="text-xs text-slate-500">No interview invitations detected yet.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {upcomingInterviews.slice(0, 4).map((item) => (
                  <button
                    key={item._id}
                    type="button"
                    onClick={() => setSelectedApp(item)}
                    className="text-left p-3 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80 hover:border-violet-500/50 text-xs space-y-1 transition-colors cursor-pointer"
                  >
                    <div className="font-semibold text-adaptive text-white">{item.jobId?.title}</div>
                    <div className="text-slate-400">{item.jobId?.company}</div>
                    {item.interviewDetails?.interviewDates?.length > 0 && (
                      <div className="text-[11px] text-violet-400 font-mono">
                        {item.interviewDetails.interviewDates[0]}
                      </div>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Live Agent Activity Feed */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-adaptive text-white flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-400" />
              <span>Live Agent Activity</span>
            </h3>
            <span className="text-[10px] text-emerald-400 font-mono font-semibold">REAL-TIME</span>
          </div>

          <div className="rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 p-4">
            <ActivityFeed
              items={activity}
              pageSize={5}
              onItemClick={(item: ActivityItem) => {
                if (item.metadata?.applicationId) {
                  navigate(`/applications?applicationId=${encodeURIComponent(String(item.metadata.applicationId))}`);
                } else if (item.metadata?.jobId) {
                  navigate(`/applications?jobId=${encodeURIComponent(String(item.metadata.jobId))}`);
                } else if (item.link) {
                  navigate(item.link);
                } else {
                  navigate('/applications');
                }
              }}
            />
          </div>
        </div>
      </div>

      {selectedApp && (
        <ApplicationDetailModal
          application={selectedApp}
          onClose={() => setSelectedApp(null)}
          onUpdated={async (updated) => {
            setSelectedApp(updated);
            await fetchData();
          }}
        />
      )}
    </div>
  );
};
