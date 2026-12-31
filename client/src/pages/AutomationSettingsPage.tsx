import React, { useEffect, useState } from 'react';
import {
  Save,
  CheckCircle2,
  Play,
  Pause,
  Square,
  RefreshCw,
  Activity,
} from 'lucide-react';
import { api } from '../lib/api';

const AVAILABLE_SOURCES = [
  'greenhouse',
  'lever',
  'ashby',
  'workable',
  'remotive',
  'arbeitnow',
  'jobicy',
  'remoteok',
  'weworkremotely',
  'ycombinator',
  'linkedin',
  'wellfound',
  'internshala',
];

export const AutomationSettingsPage: React.FC = () => {
  const [settings, setSettings] = useState<any>({
    enabled: false,
    discoveryFrequencyHours: 1,
    autoApplyThreshold: 75,
    dailyApplicationLimit: 25,
    dailyEmailOutreachLimit: 15,
    dailyWhatsAppLimit: 10,
    scoringWeights: {
      skills: 35,
      experience: 25,
      jobTitle: 15,
      location: 10,
      seniority: 10,
      keywords: 5,
    },
    allowedWorkplaceTypes: ['remote', 'hybrid'],
    approvedSources: AVAILABLE_SOURCES,
    workingHours: { enabled: false, startHour: 8, endHour: 22, timezone: 'UTC' },
    sendRecruiterOutreach: false,
    sendWhatsAppAlerts: false,
    sendEmailAlerts: true,
    notificationEmail: '',
    requireApprovalBeforeSubmit: false,
  });

  const [autopilot, setAutopilot] = useState<any>(null);
  const [workerHealth, setWorkerHealth] = useState<any>(null);
  const [metrics, setMetrics] = useState<any>(null);
  const [activity, setActivity] = useState<any[]>([]);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [preview, setPreview] = useState<string>('Loading saved search...');
  const [sources, setSources] = useState<any[] | null>(null);
  const [links, setLinks] = useState<string[] | null>(null);
  const [reviewUrl, setReviewUrl] = useState('');
  const [reviewError, setReviewError] = useState('');
  const zone = settings.workingHours?.timezone || 'UTC';
  const displayDate = (date?: string) => {
    if (!date) return 'No run recorded';
    try { return new Date(date).toLocaleString(undefined, { timeZone: zone }); }
    catch { return 'Check time zone'; }
  };

  const loadControlCenter = async () => {
    try {
      const [settingsRes, statusRes, metricsRes, actRes] = await Promise.allSettled([
        api.get('/settings'),
        api.get('/jobs/autopilot/status'),
        api.get('/analytics/metrics'),
        api.get('/analytics/activity'),
      ]);

      if (settingsRes.status === 'fulfilled' && settingsRes.value.data.settings) {
        setSettings((prev: any) => ({ ...prev, ...settingsRes.value.data.settings }));
      }
      if (statusRes.status === 'fulfilled') {
        setAutopilot(statusRes.value.data.autopilot);
        setWorkerHealth(statusRes.value.data.workerHealth);
      }
      if (metricsRes.status === 'fulfilled') {
        setMetrics(metricsRes.value.data.metrics);
      }
      if (actRes.status === 'fulfilled') {
        setActivity(actRes.value.data.feed || []);
      }
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    loadControlCenter();
    api.get('/jobs/preferences').then(({ data }) => {
      const search = data.preferences[0];
      const terms = search ? [...search.titles, ...search.skills] : [];
      setPreview(terms.length ? [...terms, ...search.locations].join(' / ') :
        'Save a title or skill in Discover Jobs. Without a saved search, your profile titles are used.');
    }).catch(() => setPreview('Saved search unavailable.'));
    api.get('/jobs/sources/health').then(({ data }) => setSources(data.sources))
      .catch(() => setSources(null));
    api.get('/jobs/linkedin-reviews').then(({ data }) => setLinks(data.links))
      .catch(() => setReviewError('Review links unavailable.'));
  }, []);

  const handleToggleAutopilot = async (enabled: boolean) => {
    try {
      const res = await api.post('/jobs/autopilot/toggle', { enabled });
      setSettings((prev: any) => ({ ...prev, enabled }));
      setAutopilot(res.data.autopilot);
      setStatusMessage(res.data.message);
    } catch (err: any) {
      setStatusMessage(err.response?.data?.message || err.message);
    }
  };

  const handleRunCycle = async () => {
    try {
      const res = await api.post('/jobs/autopilot/trigger');
      setStatusMessage(res.data.message);
      setTimeout(loadControlCenter, 2500);
    } catch (err: any) {
      setStatusMessage(err.response?.data?.message || err.message);
    }
  };

  const handleStopAll = async () => {
    try {
      const res = await api.post('/jobs/autopilot/stop-all');
      setSettings((prev: any) => ({ ...prev, enabled: false }));
      setStatusMessage(res.data.message);
      await loadControlCenter();
    } catch (err: any) {
      setStatusMessage(err.response?.data?.message || err.message);
    }
  };

  const toggleSource = (src: string) => {
    const current: string[] = settings.approvedSources || [];
    const next = current.includes(src) ? current.filter((s) => s !== src) : [...current, src];
    setSettings({ ...settings, approvedSources: next });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusMessage(null);
    try {
      await api.put('/settings', settings);
      setStatusMessage('Automation settings, limits, and approved sources saved.');
      await loadControlCenter();
    } catch (err: any) {
      setStatusMessage(`Error: ${err.response?.data?.message || err.message}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-6xl mx-auto">
      {/* Control Header & Live Status */}
      <div className="p-5 sm:p-6 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-adaptive text-white">Automation Control Center</h2>
              <span
                className={`text-[10px] font-semibold px-2.5 py-0.5 rounded-full border ${
                  settings.enabled
                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25'
                    : 'bg-slate-500/10 text-slate-400 border-slate-700'
                }`}
              >
                {settings.enabled ? 'RUNNING' : 'PAUSED'}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              {autopilot?.currentTask
                ? `Current Task: ${autopilot.currentTask}`
                : autopilot?.lastUserRunAt
                ? `Last run: ${new Date(autopilot.lastUserRunAt).toLocaleString()}`
                : 'Ready to run autonomous job search and application pipeline.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!settings.enabled ? (
              <button
                type="button"
                onClick={() => handleToggleAutopilot(true)}
                className="h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Start Autopilot</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleToggleAutopilot(false)}
                className="h-9 px-4 rounded-lg border border-slate-700 hover:bg-slate-800 text-adaptive text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Pause className="w-3.5 h-3.5" />
                <span>Pause Autopilot</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleRunCycle}
              className="h-9 px-3.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Run Cycle Now</span>
            </button>

            <button
              type="button"
              onClick={handleStopAll}
              className="h-9 px-3.5 rounded-lg bg-rose-600/15 hover:bg-rose-600/25 border border-rose-500/30 text-rose-400 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Square className="w-3.5 h-3.5" />
              <span>Stop All Tasks</span>
            </button>
          </div>
        </div>

        <section className="space-y-2 text-sm break-words" aria-label="Discovery and review">
          <h2 className="font-semibold">Saved search</h2>
          <p>{preview}</p>
          <p>Last personal run ({zone}) {displayDate(autopilot?.lastUserRunAt)}</p>
          <p>Next scheduler check ({zone}) {settings.enabled ? displayDate(autopilot?.nextRunAt) : 'Paused'}</p>
          <details>
            <summary className="cursor-pointer">Public source health</summary>
            {!sources?.length && <p>No source results available.</p>}
            {sources?.map(row => <p key={row.source}>
              {row.source} / {row.lastOutcome || row.status} / {row.lastDiscoveredCount} listings /
              Last success {displayDate(row.lastSuccessAt)} {row.lastError}
              {row.nextRetryAt && ' / Retry after ' + displayDate(row.nextRetryAt)}
            </p>)}
          </details>
          <a className="underline" href="/applications">Review application handoffs</a>
          <h2 className="font-semibold">LinkedIn manual review</h2>
          <label className="block">
            <input type="checkbox" checked={!!settings.importLinkedInAlerts}
              onChange={event => setSettings({ ...settings, importLinkedInAlerts: event.target.checked })} />
            {' '}Import job alert links from my connected Gmail when syncing. Save settings to confirm.
          </label>
          <div className="flex flex-wrap gap-4">
            <button type="button" className="underline" onClick={async () => {
              try { window.location.assign((await api.get('/auth/google/url?mode=readonly')).data.authUrl); }
              catch { setReviewError('Gmail connection unavailable.'); }
            }}>Connect Gmail for reading</button>
            <button type="button" className="underline" onClick={async () => {
              try {
                const result = await api.post('/auth/google/revoke');
                setReviewError(result.data.success ? 'Gmail disconnected.' : 'Check Google account permissions to finish revocation.');
              } catch { setReviewError('Unable to disconnect Gmail.'); }
            }}>Disconnect Gmail</button>
          </div>
          <div className="flex flex-wrap gap-2">
            <input type="url" aria-label="LinkedIn job URL" placeholder="https://www.linkedin.com/jobs/view/..."
              className="min-w-0 flex-1 rounded p-2 bg-slate-800" value={reviewUrl} onChange={event => setReviewUrl(event.target.value)} />
            <button type="button" className="underline" onClick={async () => {
              try {
                const result = await api.post('/jobs/linkedin-reviews', { url: reviewUrl });
                setLinks(result.data.links);
                setReviewUrl('');
                setReviewError('');
              } catch { setReviewError('Could not save link. Check the LinkedIn job URL and try again.'); }
            }}>Save for review</button>
          </div>
          <p role="status">{reviewError || (links === null ? 'Loading links...' : !links.length ? 'No job links saved.' : '')}</p>
          {links?.map(link => <a className="block underline" key={link} href={link} rel="noopener noreferrer" target="_blank">
            Review LinkedIn job {link.split('/').pop()}
          </a>)}
        </section>

        {/* Live Counters */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 text-xs pt-2 border-t border-slate-800/70">
          <div className="p-3 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80">
            <span className="text-[10px] text-slate-500 block">Jobs Discovered</span>
            <span className="text-base font-bold text-adaptive text-white font-mono">{metrics?.jobsDiscovered ?? 'Unavailable'}</span>
          </div>
          <div className="p-3 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80">
            <span className="text-[10px] text-slate-500 block">Jobs Matched</span>
            <span className="text-base font-bold text-indigo-400 font-mono">{metrics?.eligibleJobs ?? 'Unavailable'}</span>
          </div>
          <div className="p-3 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80">
            <span className="text-[10px] text-slate-500 block">Submitted</span>
            <span className="text-base font-bold text-emerald-400 font-mono">{metrics?.applicationsSubmitted ?? 'Unavailable'}</span>
          </div>
          <div className="p-3 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80">
            <span className="text-[10px] text-slate-500 block">Failed</span>
            <span className="text-base font-bold text-rose-400 font-mono">{metrics?.failedSubmissions ?? 'Unavailable'}</span>
          </div>
          <div className="p-3 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80">
            <span className="text-[10px] text-slate-500 block">Pending Handoffs</span>
            <span className="text-base font-bold text-amber-400 font-mono">{metrics?.pendingManualHandoffs ?? 'Unavailable'}</span>
          </div>
          <div className="p-3 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80">
            <span className="text-[10px] text-slate-500 block">Worker Mode</span>
            <span className="text-[11px] font-bold text-emerald-400 font-mono mt-1 block">
              {workerHealth?.redisConnected ? 'BullMQ Redis' : 'MongoDB Queue'}
            </span>
          </div>
        </div>
      </div>

      {statusMessage && (
        <div className="p-3.5 rounded-xl bg-blue-500/10 border border-blue-500/25 text-blue-300 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6">
        {/* Thresholds & Limits */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="p-5 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-3">
            <div className="flex justify-between items-center text-xs">
              <span className="font-semibold text-slate-300">Minimum Auto-Apply Match Score</span>
              <span className="font-mono font-bold text-blue-400">{settings.autoApplyThreshold}%</span>
            </div>
            <input
              type="range"
              min="50"
              max="95"
              value={settings.autoApplyThreshold}
              onChange={(e) => setSettings({ ...settings, autoApplyThreshold: parseInt(e.target.value, 10) })}
              className="w-full accent-blue-500"
            />
            <div className="flex items-center justify-between pt-2 text-xs">
              <span className="text-slate-400">Require manual approval before submit</span>
              <input
                type="checkbox"
                checked={settings.requireApprovalBeforeSubmit}
                onChange={(e) => setSettings({ ...settings, requireApprovalBeforeSubmit: e.target.checked })}
                className="toggle toggle-sm toggle-primary"
              />
            </div>
          </div>

          <div className="p-5 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-3">
            <div className="flex justify-between items-center text-xs">
              <span className="font-semibold text-slate-300">Global Daily Application Limit</span>
              <span className="font-mono font-bold text-emerald-400">{settings.dailyApplicationLimit} / day</span>
            </div>
            <input
              type="range"
              min="1"
              max="150"
              value={settings.dailyApplicationLimit}
              onChange={(e) => setSettings({ ...settings, dailyApplicationLimit: parseInt(e.target.value, 10) })}
              className="w-full accent-emerald-500"
            />
            <p className="text-[11px] text-slate-500">Enforced across all workers and ATS/browser adapters.</p>
          </div>
        </div>

        {/* Approved Sources */}
        <div className="p-5 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Approved Job Sources
          </h3>
          <div className="flex flex-wrap gap-2">
            {AVAILABLE_SOURCES.map((src) => {
              const active = (settings.approvedSources || []).includes(src);
              return (
                <button
                  key={src}
                  type="button"
                  onClick={() => toggleSource(src)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors capitalize ${
                    active
                      ? 'bg-blue-600/15 border-blue-500/40 text-blue-400'
                      : 'surface-subpanel bg-slate-950/60 border-slate-800 text-slate-500'
                  }`}
                >
                  {src}
                </button>
              );
            })}
          </div>
        </div>

        {/* Working Hours & Notifications */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="p-5 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-adaptive text-white">Configure Working Hours</span>
              <input
                type="checkbox"
                checked={Boolean(settings.workingHours?.enabled)}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    workingHours: { ...(settings.workingHours || { startHour: 8, endHour: 22, timezone: 'UTC' }), enabled: e.target.checked },
                  })
                }
                className="toggle toggle-sm toggle-primary"
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-[11px] text-slate-500 block mb-1">Start Hour</label>
                <input
                  type="number"
                  min="0"
                  max="23"
                  value={settings.workingHours?.startHour ?? 8}
                  onChange={(e) => {
                    const parsed = parseInt(e.target.value, 10);
                    setSettings({
                      ...settings,
                      workingHours: {
                        ...(settings.workingHours || {}),
                        startHour: Number.isNaN(parsed) ? 0 : Math.min(23, Math.max(0, parsed)),
                      },
                    });
                  }}
                  className="w-full h-8 px-2 surface-subpanel bg-slate-950 border border-slate-800 rounded-lg text-adaptive text-white"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-500 block mb-1">End Hour</label>
                <input
                  type="number"
                  min="0"
                  max="23"
                  value={settings.workingHours?.endHour ?? 22}
                  onChange={(e) => {
                    const parsed = parseInt(e.target.value, 10);
                    setSettings({
                      ...settings,
                      workingHours: {
                        ...(settings.workingHours || {}),
                        endHour: Number.isNaN(parsed) ? 23 : Math.min(23, Math.max(0, parsed)),
                      },
                    });
                  }}
                  className="w-full h-8 px-2 surface-subpanel bg-slate-950 border border-slate-800 rounded-lg text-adaptive text-white"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-500 block mb-1">Timezone</label>
                <input
                  type="text"
                  value={settings.workingHours?.timezone || 'UTC'}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      workingHours: { ...(settings.workingHours || {}), timezone: e.target.value },
                    })
                  }
                  className="w-full h-8 px-2 surface-subpanel bg-slate-950 border border-slate-800 rounded-lg text-adaptive text-white"
                />
              </div>
            </div>
          </div>

          <div className="p-5 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-adaptive text-white">Application Email Alerts</span>
              <input
                type="checkbox"
                checked={settings.sendEmailAlerts !== false}
                onChange={(e) => setSettings({ ...settings, sendEmailAlerts: e.target.checked })}
                className="toggle toggle-sm toggle-primary"
              />
            </div>
            <div>
              <label className="text-[11px] text-slate-500 block mb-1">Destination Notification Email</label>
              <input
                type="email"
                value={settings.notificationEmail || ''}
                onChange={(e) => setSettings({ ...settings, notificationEmail: e.target.value })}
                placeholder="your-email@domain.com"
                className="w-full h-9 px-3 surface-subpanel bg-slate-950 border border-slate-800 rounded-lg text-adaptive text-white font-mono text-xs"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="h-10 px-6 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-2"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Saving...' : 'Save Control Settings'}</span>
          </button>
        </div>
      </form>

      {/* Recent Activity Logs */}
      <div className="p-5 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-2">
          <Activity className="w-3.5 h-3.5 text-blue-400" />
          <span>Recent Automation Activity Logs</span>
        </h3>
        {activity.length === 0 ? (
          <p className="text-xs text-slate-500">No automation events logged yet.</p>
        ) : (
          <div className="space-y-2 max-h-60 overflow-y-auto text-xs">
            {activity.slice(0, 12).map((item) => (
              <div
                key={item._id}
                className="p-2.5 rounded-lg surface-subpanel bg-slate-950/60 border border-slate-800/80 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <span className="font-semibold text-adaptive text-slate-200">{item.title}</span>
                  <p className="text-[11px] text-slate-400 truncate">{item.message}</p>
                </div>
                <span className="text-[10px] font-mono text-slate-500 shrink-0">
                  {new Date(item.createdAt).toLocaleTimeString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
