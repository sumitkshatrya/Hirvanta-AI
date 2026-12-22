import React, { useState, useEffect } from 'react';
import { CheckCircle2, AlertCircle, Mail, RefreshCw } from 'lucide-react';
import { api } from '../lib/api';

export const IntegrationsPage: React.FC = () => {
  const [services, setServices] = useState<any>(null);
  const [connectors, setConnectors] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState('all');

  const fetchIntegrations = async () => {
    setLoading(true);
    try {
      const res = await api.get('/settings/integrations');
      setServices(res.data.services);
      setConnectors(res.data.connectors || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchIntegrations();
  }, []);

  const handleConnectGoogle = async () => {
    setConnecting(true);
    try {
      const res = await api.get('/auth/google/url');
      if (res.data?.authUrl) {
        window.location.href = res.data.authUrl;
      }
    } catch (err: any) {
      alert(`Google OAuth error: ${err.response?.data?.message || err.message}`);
    } finally {
      setConnecting(false);
    }
  };

  const handleRunHealthCheck = async () => {
    setCheckingHealth(true);
    try {
      await api.post('/settings/integrations/check');
      await fetchIntegrations();
    } catch (err) {
      console.error(err);
    } finally {
      setCheckingHealth(false);
    }
  };

  const filteredConnectors =
    categoryFilter === 'all'
      ? connectors
      : categoryFilter === 'connected'
      ? connectors.filter((c) => c.configured && c.status !== 'error')
      : connectors.filter((c) => !c.configured || c.status === 'error' || c.status === 'degraded');

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-6xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-adaptive text-white tracking-tight">
            Integrations & Connectors
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Connection and configuration status for job boards, Gmail OAuth, SMTP, Meta WhatsApp Cloud API, AI providers, and BullMQ queues.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            onClick={handleRunHealthCheck}
            disabled={checkingHealth || loading}
            className="h-9 px-3.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checkingHealth ? 'animate-spin' : ''}`} />
            <span>{checkingHealth ? 'Testing Feeds...' : 'Test Live Health'}</span>
          </button>
          <button
            onClick={fetchIntegrations}
            disabled={loading}
            className="h-9 px-3.5 rounded-lg border border-slate-700/80 hover:bg-slate-800/50 text-xs font-medium text-adaptive text-slate-200 inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Core Platform Services */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-adaptive text-white">Gmail OAuth 2.0</span>
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                services?.gmailOAuth?.connected
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25'
                  : 'bg-slate-800 text-slate-400 border-slate-700'
              }`}
            >
              {services?.gmailOAuth?.connected ? 'Connected' : 'Not Connected'}
            </span>
          </div>
          <p className="text-[11px] text-slate-400">
            {services?.gmailOAuth?.connected
              ? `Signed in as ${services.gmailOAuth.email}`
              : services?.gmailOAuth?.problem || (services?.gmailOAuth?.configured
              ? 'OAuth credentials detected. Authorize your mailbox.'
              : 'Missing GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET.')}
          </p>
          {!services?.gmailOAuth?.connected && (
            <button
              onClick={handleConnectGoogle}
              disabled={connecting || !services?.gmailOAuth?.configured}
              className="w-full h-8 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>{connecting ? 'Redirecting...' : 'Connect Gmail'}</span>
            </button>
          )}
        </div>

        <div className="p-5 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-adaptive text-white">SMTP Mailer</span>
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                services?.smtp?.connected
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25'
                  : 'bg-slate-800 text-slate-400 border-slate-700'
              }`}
            >
              {services?.smtp?.connected ? 'Verified' : services?.smtp?.envConfiguredOnly ? 'Server configured' : 'Unconfigured'}
            </span>
          </div>
          <p className="text-[11px] text-slate-400">
            {services?.smtp?.connected ? `Active: ${services.smtp.email}` : services?.smtp?.envConfiguredOnly ? 'Server SMTP is configured. Personal SMTP is optional.' : 'Configure verified SMTP in Email Center.'}
          </p>
        </div>

        <div className="p-5 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-adaptive text-white">WhatsApp Cloud</span>
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                services?.whatsapp?.connected
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25'
                  : 'bg-slate-800 text-slate-400 border-slate-700'
              }`}
            >
              {services?.whatsapp?.connected ? 'Verified' : 'Not Connected'}
            </span>
          </div>
          <p className="text-[11px] text-slate-400">
            {services?.whatsapp?.connected
              ? services.whatsapp.businessPhoneNumber || 'Server phone number verified'
              : services?.whatsapp?.problem || 'Configure Meta Phone Number ID & token in WhatsApp Center.'}
          </p>
        </div>

        <div className="p-5 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-adaptive text-white">AI & Queue Engine</span>
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                services?.aiEngine?.connected
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25'
                  : 'bg-amber-500/10 text-amber-400 border-amber-500/25'
              }`}
            >
              {services?.aiEngine?.connected ? 'Configured' : 'Missing Key'}
            </span>
          </div>
          <p className="text-[11px] text-slate-400 font-mono">
            AI: {services?.aiEngine?.provider} / {services?.aiEngine?.model}
          </p>
          <p className="text-[11px] text-slate-500 font-mono">
            Queue: {services?.queueBackend?.redisConnected ? 'BullMQ + Redis' : 'MongoDB Persistent'}
          </p>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-800/80 pb-3">
        {[
          { key: 'all', label: `All Connectors (${connectors.length})` },
          { key: 'connected', label: 'Active Public APIs & Feeds' },
          { key: 'requires', label: 'Requires Partner Credentials / Handoff' },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setCategoryFilter(tab.key)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              categoryFilter === tab.key
                ? 'bg-blue-600/15 text-blue-400 border border-blue-500/25'
                : 'text-slate-400 hover:text-white surface-panel bg-[#0f131d]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Connectors Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredConnectors.map((conn) => (
          <div
            key={conn.id}
            className="p-5 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 flex flex-col justify-between space-y-3"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-bold text-sm text-adaptive text-white">{conn.name}</h3>
                <span className="text-[10px] uppercase font-mono text-slate-500">{conn.category}</span>
              </div>
              <span
                className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border inline-flex items-center gap-1 shrink-0 ${
                  conn.status === 'connected' || conn.status === 'ready'
                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25'
                    : conn.status === 'error'
                    ? 'bg-rose-500/10 text-rose-400 border-rose-500/25'
                    : 'bg-amber-500/10 text-amber-400 border-amber-500/25'
                }`}
              >
                {conn.status === 'connected' || conn.status === 'ready' ? (
                  <CheckCircle2 className="w-3 h-3" />
                ) : (
                  <AlertCircle className="w-3 h-3" />
                )}
                <span>{conn.status.replace(/_/g, ' ')}</span>
              </span>
            </div>

            <div className="pt-2 border-t border-slate-800/70 flex items-center justify-between text-[11px] text-slate-400 font-mono">
              <span>Mode: {conn.mode}</span>
              <span>Active Jobs: {conn.activeJobs}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
