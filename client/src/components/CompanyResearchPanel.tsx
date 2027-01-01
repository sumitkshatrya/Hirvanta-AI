import React, { useEffect, useState } from 'react';
import {
  Building2,
  ExternalLink,
  RefreshCw,
  AlertTriangle,
  HelpCircle,
  CheckCircle2,
  Clock,
  Lock,
  Save,
} from 'lucide-react';
import type { ICompanyResearchFact, ICompanyResearchProfile } from '@hirvanta/shared';
import { api } from '../lib/api';
import { sanitizeHttpUrl } from '../lib/url';

interface CompanyResearchPanelProps {
  companyId?: string;
  jobId?: string;
  slug?: string;
  domain?: string;
  initialResearch?: ICompanyResearchProfile | null;
  initialNote?: string;
}

const FACT_BADGE: Record<string, { label: string; cls: string }> = {
  verified: { label: 'Verified', cls: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30' },
  conflicting: { label: 'Conflicting', cls: 'bg-amber-500/10 text-amber-300 border-amber-500/30' },
  stale: { label: 'Stale', cls: 'bg-orange-500/10 text-orange-300 border-orange-500/30' },
  unknown: { label: 'Unknown', cls: 'bg-slate-800 text-slate-400 border-slate-700' },
};

function FactCard({ fact }: { fact: ICompanyResearchFact }) {
  const badge = FACT_BADGE[fact.status] || FACT_BADGE.unknown;
  const safeUrl = sanitizeHttpUrl(fact.sourceUrl);
  return (
    <div className="p-4 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-200">{fact.label}</span>
        <span className={`text-[10px] font-mono px-2 py-0.5 rounded border ${badge.cls}`}>
          {badge.label}
        </span>
      </div>
      <p className="text-xs text-slate-300 leading-relaxed">
        {fact.value || 'Not verified / unavailable from public sources.'}
      </p>
      {fact.status === 'conflicting' && fact.conflictingValues && fact.conflictingValues.length > 0 && (
        <div className="p-2.5 rounded-lg bg-amber-500/5 border border-amber-500/20 space-y-1 text-[11px] text-amber-200">
          <div className="font-semibold">Conflicting sources found:</div>
          {fact.conflictingValues.map((cv, idx) => (
            <div key={idx} className="opacity-90">
              • {cv.value}{' '}
              {sanitizeHttpUrl(cv.sourceUrl) && (
                <a
                  href={sanitizeHttpUrl(cv.sourceUrl)}
                  target="_blank"
                  rel="noreferrer"
                  className="text-blue-400 hover:underline ml-1"
                >
                  Source
                </a>
              )}
            </div>
          ))}
        </div>
      )}
      {(safeUrl || fact.retrievedAt) && (
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
          {safeUrl && (
            <a
              href={safeUrl}
              target="_blank"
              rel="noreferrer"
              className="text-blue-400 hover:underline inline-flex items-center gap-1"
            >
              <span>Source</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
          {fact.retrievedAt && <span>Retrieved: {new Date(fact.retrievedAt).toLocaleDateString()}</span>}
        </div>
      )}
    </div>
  );
}

export const CompanyResearchPanel: React.FC<CompanyResearchPanelProps> = ({
  companyId,
  jobId,
  slug,
  domain,
  initialResearch = null,
  initialNote = '',
}) => {
  const [research, setResearch] = useState<ICompanyResearchProfile | null>(initialResearch);
  const [note, setNote] = useState(initialNote);
  const [loading, setLoading] = useState(!initialResearch);
  const [refreshing, setRefreshing] = useState(false);
  const [savingNote, setSavingNote] = useState(false);
  const [noteSavedMsg, setNoteSavedMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadResearch = async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const res = await api.get('/startups/research', {
        params: { companyId, jobId, slug, domain, refresh: refresh ? 'true' : undefined },
      });
      setResearch(res.data.research || null);
      if (typeof res.data.privateNote === 'string') {
        setNote(res.data.privateNote);
      }
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.message || 'Unable to load company research.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (!initialResearch && (companyId || jobId || slug || domain)) {
      loadResearch(false);
    }
  }, [companyId, jobId, slug, domain]);

  const handleSaveNote = async () => {
    if (!research?.companyId) return;
    setSavingNote(true);
    setNoteSavedMsg(null);
    try {
      await api.put(`/startups/research/${research.companyId}/note`, { content: note });
      setNoteSavedMsg('Private note saved.');
    } catch (err: any) {
      setNoteSavedMsg(err?.response?.data?.message || 'Failed to save note.');
    } finally {
      setSavingNote(false);
    }
  };

  if (loading) {
    return <div className="p-8 text-center text-xs text-slate-400">Loading verified company research...</div>;
  }

  if (error) {
    return (
      <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-center justify-between gap-2">
        <span>{error}</span>
        <button
          type="button"
          onClick={() => loadResearch(false)}
          className="px-3 py-1 rounded-lg bg-rose-600 text-white font-semibold"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!research) {
    return (
      <div className="p-6 rounded-xl bg-slate-950/60 border border-slate-800 text-xs text-slate-400">
        No verified company record linked to this listing yet.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & Cache Status */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-blue-400" />
            <h3 className="text-sm font-bold text-white">{research.name}</h3>
            {research.domain && (
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300">
                {research.domain}
              </span>
            )}
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-blue-500/10 text-blue-300 border border-blue-500/20">
              ID: {research.companyId.slice(-6)}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1">
              {research.cacheStatus === 'fresh' ? (
                <CheckCircle2 className="w-3 h-3 text-emerald-400" />
              ) : research.cacheStatus === 'stale' ? (
                <Clock className="w-3 h-3 text-amber-400" />
              ) : (
                <HelpCircle className="w-3 h-3 text-slate-400" />
              )}
              Cache: {research.cacheStatus}
            </span>
            {research.expiresAt && (
              <span>Expires: {new Date(research.expiresAt).toLocaleString()}</span>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => loadResearch(true)}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span>{refreshing ? 'Refreshing...' : 'Refresh Research'}</span>
        </button>
      </div>

      {research.providerUnavailableReason && (
        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{research.providerUnavailableReason}</span>
        </div>
      )}

      {/* Core Facts */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <FactCard fact={research.overview} />
        <FactCard fact={research.industry} />
        <FactCard fact={research.products} />
      </div>

      {/* Openings & Recent Developments */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="p-4 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80 space-y-2.5">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Current Verified Openings ({research.openings.length})
          </h4>
          {research.openings.length === 0 ? (
            <p className="text-xs text-slate-500">No active openings recorded for this employer.</p>
          ) : (
            <ul className="space-y-2 text-xs">
              {research.openings.map((op) => (
                <li key={op._id} className="flex items-center justify-between gap-2 border-b border-slate-800/60 pb-1.5">
                  <div>
                    <div className="font-medium text-slate-200">{op.title}</div>
                    <div className="text-[11px] text-slate-500">{op.location} · {op.source}</div>
                  </div>
                  {sanitizeHttpUrl(op.applicationUrl) && (
                    <a
                      href={sanitizeHttpUrl(op.applicationUrl)}
                      target="_blank"
                      rel="noreferrer"
                      className="text-blue-400 hover:underline shrink-0"
                    >
                      Apply
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="p-4 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80 space-y-2.5">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Recent Developments & Interview Prompts
          </h4>
          {research.recentDevelopments.map((dev, idx) => (
            <div key={idx} className="text-xs border-b border-slate-800/60 pb-2">
              <div className="font-medium text-slate-200">{dev.title}</div>
              <div className="text-slate-400">{dev.summary}</div>
            </div>
          ))}
          {research.interviewQuestions.map((q, idx) => (
            <div key={`q-${idx}`} className="text-xs pt-1">
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-violet-500/10 text-violet-300 mr-1.5">
                {q.category}
              </span>
              <span className="text-slate-300">{q.question}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Private Candidate Notes */}
      <div className="p-4 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
            <Lock className="w-3.5 h-3.5 text-emerald-400" />
            <span>Private Candidate Notes (Only visible to you)</span>
          </div>
          <button
            type="button"
            onClick={handleSaveNote}
            disabled={savingNote}
            className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold"
          >
            <Save className="w-3 h-3" />
            <span>{savingNote ? 'Saving...' : 'Save Note'}</span>
          </button>
        </div>
        <textarea
          rows={3}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Add private interview prep notes, questions for the hiring manager, or compensation targets..."
          className="w-full p-2.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
          maxLength={4000}
        />
        {noteSavedMsg && <p className="text-[11px] text-emerald-400">{noteSavedMsg}</p>}
      </div>
    </div>
  );
};
