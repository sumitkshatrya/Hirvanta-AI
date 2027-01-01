import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Copy, Check, Sparkles, Target, BarChart3 } from 'lucide-react';
import { api } from '../lib/api';

export const AnalyticsPage: React.FC = () => {
  const navigate = useNavigate();
  const [metrics, setMetrics] = useState<any>(null);
  const [analytics, setAnalytics] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [copiedReport, setCopiedReport] = useState(false);

  useEffect(() => {
    const fetchMetrics = async () => {
      try {
        const res = await api.get('/analytics/metrics');
        setMetrics(res.data.metrics);
        setAnalytics(res.data.analytics);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    };
    fetchMetrics();
  }, []);

  const generateReportMarkdown = () => {
    const today = new Date().toLocaleDateString();
    return `# Hirvanta AI - Career Analytics Report (${today})

- Total Jobs Discovered: ${metrics?.jobsDiscovered ?? 0}
- Verified Active Jobs: ${metrics?.verifiedActiveJobs ?? 0}
- Profile Eligible Jobs: ${metrics?.eligibleJobs ?? 0}
- Strong Matches (>=85%): ${metrics?.strongMatches ?? 0}
- Applications Submitted: ${metrics?.applicationsSubmitted ?? 0}
- Interviews Scheduled: ${metrics?.interviewsScheduled ?? 0}
- Rejections: ${metrics?.rejections ?? 0}
- Offers Received: ${metrics?.offersReceived ?? 0}
- Response Rate: ${analytics?.rates?.responseRate ?? 0}%
- Interview Conversion Rate: ${analytics?.rates?.interviewConversionRate ?? 0}%`;
  };

  const handleCopyReport = () => {
    navigator.clipboard.writeText(generateReportMarkdown());
    setCopiedReport(true);
    setTimeout(() => setCopiedReport(false), 2000);
  };

  const funnelRows = [
    { label: '1. Jobs Discovered', value: metrics?.jobsDiscovered ?? 0, base: metrics?.jobsDiscovered || 1, color: 'bg-blue-500' },
    { label: '2. Strong Matches (≥85%)', value: metrics?.strongMatches ?? 0, base: metrics?.jobsDiscovered || 1, color: 'bg-indigo-500' },
    { label: '3. Applications Submitted', value: metrics?.applicationsSubmitted ?? 0, base: metrics?.jobsDiscovered || 1, color: 'bg-emerald-500' },
    { label: '4. Recruiter Replies', value: metrics?.repliesReceived ?? 0, base: metrics?.applicationsSubmitted || 1, color: 'bg-amber-500' },
    { label: '5. Interviews Scheduled', value: metrics?.interviewsScheduled ?? 0, base: metrics?.applicationsSubmitted || 1, color: 'bg-violet-500' },
  ];

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-adaptive text-white tracking-tight">
            Analytics & Career Intelligence
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Conversion rates, source performance, match score distribution, and AI insights from database records.
          </p>
        </div>

        <button
          onClick={handleCopyReport}
          className="h-9 px-3.5 rounded-lg border border-slate-700 hover:bg-slate-800/50 text-xs font-medium text-adaptive text-slate-200 inline-flex items-center gap-1.5 self-start sm:self-auto"
        >
          {copiedReport ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copiedReport ? 'Copied!' : 'Copy Markdown Report'}</span>
        </button>
      </div>

      {/* Conversion Rates */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => navigate('/applications?group=outcomes')}
          className="text-left p-4 rounded-xl surface-panel bg-[#0f131d] border border-slate-800/80 hover:border-blue-500/40 transition-colors cursor-pointer"
        >
          <span className="text-[11px] text-slate-400">Response Rate</span>
          <p className="text-2xl font-bold text-adaptive text-white font-mono mt-1">
            {analytics?.rates?.responseRate ?? 0}%
          </p>
        </button>
        <button
          type="button"
          onClick={() => navigate('/interviews')}
          className="text-left p-4 rounded-xl surface-panel bg-[#0f131d] border border-slate-800/80 hover:border-violet-500/40 transition-colors cursor-pointer"
        >
          <span className="text-[11px] text-slate-400">Interview Conversion</span>
          <p className="text-2xl font-bold text-violet-400 font-mono mt-1">
            {analytics?.rates?.interviewConversionRate ?? 0}%
          </p>
        </button>
        <button
          type="button"
          onClick={() => navigate('/rejections')}
          className="text-left p-4 rounded-xl surface-panel bg-[#0f131d] border border-slate-800/80 hover:border-rose-500/40 transition-colors cursor-pointer"
        >
          <span className="text-[11px] text-slate-400">Rejection Rate</span>
          <p className="text-2xl font-bold text-rose-400 font-mono mt-1">
            {analytics?.rates?.rejectionRate ?? 0}%
          </p>
        </button>
        <button
          type="button"
          onClick={() => navigate('/offers')}
          className="text-left p-4 rounded-xl surface-panel bg-[#0f131d] border border-slate-800/80 hover:border-emerald-500/40 transition-colors cursor-pointer"
        >
          <span className="text-[11px] text-slate-400">Success Rate</span>
          <p className="text-2xl font-bold text-emerald-400 font-mono mt-1">
            {analytics?.rates?.successRate ?? 0}%
          </p>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Funnel */}
        <div className="p-6 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-4">
          <h3 className="text-sm font-bold text-adaptive text-white flex items-center gap-2">
            <Target className="w-4 h-4 text-blue-400" />
            <span>Conversion Funnel</span>
          </h3>
          <div className="space-y-3">
            {funnelRows.map((row) => {
              const pct = row.value === 0 ? 0 : Math.min(100, Math.round((row.value / row.base) * 100));
              return (
                <div key={row.label}>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-400">{row.label}</span>
                    <span className="font-mono font-semibold text-adaptive text-white">{row.value}</span>
                  </div>
                  <div className="w-full bg-slate-800/70 h-2 rounded-full overflow-hidden">
                    <div className={`${row.color} h-full`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Actionable Insights */}
        <div className="p-6 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-4">
          <h3 className="text-sm font-bold text-adaptive text-white flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-violet-400" />
            <span>Data-Backed Career Insights</span>
          </h3>
          {loading ? (
            <p className="text-xs text-slate-500">Analyzing records...</p>
          ) : (
            <ul className="space-y-2 text-xs text-slate-300">
              {(analytics?.insights || []).map((insight: string, idx: number) => (
                <li
                  key={idx}
                  className="p-3 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80"
                >
                  {insight}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Applications by Source & Role */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-6 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-3">
          <h3 className="text-sm font-bold text-adaptive text-white flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-emerald-400" />
            <span>Applications by Source</span>
          </h3>
          {!analytics?.bySource?.length ? (
            <p className="text-xs text-slate-500">No applications recorded yet.</p>
          ) : (
            <div className="space-y-2 text-xs">
              {analytics.bySource.map((s: any) => (
                <button
                  key={s._id}
                  type="button"
                  onClick={() => navigate(s._id && s._id !== 'unknown' ? `/jobs?source=${encodeURIComponent(s._id)}` : '/jobs')}
                  className="w-full text-left p-3 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80 hover:border-blue-500/40 flex items-center justify-between cursor-pointer transition-colors"
                >
                  <span className="font-semibold capitalize text-adaptive text-white">{s._id}</span>
                  <div className="flex items-center gap-4 font-mono text-[11px] text-slate-400">
                    <span>Applied: {s.applied}</span>
                    <span className="text-violet-400">Interviews: {s.interviews}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="p-6 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-3">
          <h3 className="text-sm font-bold text-adaptive text-white">Best-Performing Resume Versions</h3>
          {!analytics?.bestResumes?.length ? (
            <p className="text-xs text-slate-500">No tailored resume versions linked to applications yet.</p>
          ) : (
            <div className="space-y-2 text-xs">
              {analytics.bestResumes.map((rv: any) => (
                <div
                  key={rv._id}
                  className="p-3 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80 flex items-center justify-between"
                >
                  <span className="font-semibold text-adaptive text-white truncate max-w-xs">
                    {rv.headline || 'Tailored Resume'}
                  </span>
                  <div className="flex items-center gap-3 font-mono text-[11px] text-slate-400 shrink-0">
                    <span>ATS: {rv.atsScore ?? '—'}%</span>
                    <span>Apps: {rv.applications}</span>
                    <span className="text-emerald-400">Interviews: {rv.interviews}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <CohortAnalyticsSection />
    </div>
  );
};

function CohortAnalyticsSection() {
  const [cohort, setCohort] = useState<any>(null);
  const [sourceFilter, setSourceFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState('');

  const loadCohort = async () => {
    try {
      const res = await api.get('/analytics/cohort', {
        params: {
          source: sourceFilter || undefined,
          role: roleFilter || undefined,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        },
      });
      setCohort(res.data.cohort || null);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadCohort();
  }, []);

  const handleExportCsv = async () => {
    const res = await api.get('/analytics/cohort/export', { responseType: 'blob' });
    const url = window.URL.createObjectURL(new Blob([res.data]));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'application-cohort.csv';
    a.click();
    window.URL.revokeObjectURL(url);
  };

  if (!cohort) return null;

  return (
    <div className="p-6 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-white">Verified Cohort Analytics &amp; Safe CSV Export</h3>
          <p className="text-[11px] text-slate-400">
            Denominator: {cohort.verifiedApplications} unique verified application(s) · User-reported: {cohort.userReportedSubmissions} · Pending: {cohort.pendingOutcomes}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <input
            type="text"
            placeholder="Filter source"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="input input-bordered input-xs bg-slate-950 border-slate-800 text-slate-200"
          />
          <input
            type="text"
            placeholder="Filter role"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="input input-bordered input-xs bg-slate-950 border-slate-800 text-slate-200"
          />
          <button type="button" onClick={loadCohort} className="btn btn-xs btn-primary">
            Apply
          </button>
          <button type="button" onClick={handleExportCsv} className="btn btn-xs btn-outline">
            Export CSV
          </button>
        </div>
      </div>

      {cohort.insufficientEvidence && (
        <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300">
          Insufficient evidence (sample size &lt; 5). Rates may not be representative yet.
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800">
          <span className="text-slate-400">Reply Rate</span>
          <div className="text-lg font-bold font-mono text-white">
            {cohort.replyRate === null ? 'Unavailable' : `${cohort.replyRate}%`}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800">
          <span className="text-slate-400">Interview Rate</span>
          <div className="text-lg font-bold font-mono text-violet-400">
            {cohort.interviewRate === null ? 'Unavailable' : `${cohort.interviewRate}%`}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800">
          <span className="text-slate-400">Offer Rate</span>
          <div className="text-lg font-bold font-mono text-emerald-400">
            {cohort.offerRate === null ? 'Unavailable' : `${cohort.offerRate}%`}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800">
          <span className="text-slate-400">Avg TTFR</span>
          <div className="text-lg font-bold font-mono text-blue-400">
            {cohort.avgTimeToFirstResponseHours === null ? 'Unavailable' : `${cohort.avgTimeToFirstResponseHours}h`}
          </div>
        </div>
      </div>
    </div>
  );
}
