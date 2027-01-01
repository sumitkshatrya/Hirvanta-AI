import React, { useEffect, useState } from 'react';
import { Trophy, Building2, ExternalLink, Globe, Mail, ArrowRight, RefreshCw, AlertTriangle } from 'lucide-react';
import { api } from '../lib/api';
import { formatJobSourceLabel, getCompanyDirectUrl, getJobPostUrl } from '../lib/companyLinks';
import { ApplicationDetailModal } from '../components/ApplicationDetailModal';

export const OffersPage: React.FC = () => {
  const [offers, setOffers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedOffer, setSelectedOffer] = useState<any>(null);

  const fetchOffers = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/applications', { params: { status: 'offer', limit: 100 } });
      setOffers(res.data.applications || []);
    } catch (err: any) {
      console.error(err);
      setError(err?.response?.data?.message || err?.message || 'Failed to load offers.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOffers();
  }, []);

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-6xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-adaptive text-white tracking-tight flex items-center gap-2">
            <Trophy className="w-5 h-5 text-emerald-400" />
            <span>Offers Received</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Final employer offers detected via email or recorded in your career pipeline. Click any card to inspect complete details.
          </p>
        </div>

        <span className="text-xs font-mono px-3 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 self-start sm:self-auto">
          {offers.length} offer{offers.length === 1 ? '' : 's'}
        </span>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={fetchOffers}
            className="h-7 px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="p-12 text-center text-slate-500 text-xs">
          <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-emerald-400" />
          Loading offers...
        </div>
      ) : offers.length === 0 ? (
        <div className="p-12 text-center text-slate-500 text-xs rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-2">
          <Trophy className="w-8 h-8 mx-auto text-emerald-400 opacity-60" />
          <p className="font-semibold text-adaptive text-slate-300">No offers recorded yet.</p>
          <p className="max-w-md mx-auto text-slate-500">
            When an employer sends an offer letter to your connected Gmail or you mark an application as Offer, it will appear here with company details.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {offers.map((app) => {
            const job = app.jobId || {};
            const details = app.offerDetails || {};
            const companyName = details.companyName || job.company || 'Employer';
            const jobPostUrl = getJobPostUrl(job);
            const companyUrl = getCompanyDirectUrl(job);

            return (
              <div
                key={app._id}
                onClick={() => setSelectedOffer(app)}
                className="p-6 rounded-2xl surface-panel bg-[#0f131d] border border-emerald-500/35 hover:border-emerald-400/70 transition-colors cursor-pointer space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-semibold">
                        Offer Received
                      </span>
                      {job.source && (
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                          {formatJobSourceLabel(job.source)}
                        </span>
                      )}
                    </div>
                    <h3 className="text-base font-bold text-adaptive text-white truncate">
                      {job.title || 'Role Offer'}
                    </h3>
                    <p className="text-xs font-semibold text-emerald-400 flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 shrink-0" />
                      <span>{companyName}</span>
                    </p>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-500 shrink-0 mt-1" />
                </div>

                <div className="p-3.5 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80 text-xs space-y-1.5">
                  {details.emailSubject && (
                    <p className="font-semibold text-slate-200">{details.emailSubject}</p>
                  )}
                  {details.compensation && (
                    <p className="text-emerald-300 font-semibold">Compensation: {details.compensation}</p>
                  )}
                  <p className="text-slate-300 line-clamp-3">
                    {details.summary || 'Click to view full offer details, application receipt, and timeline.'}
                  </p>
                  {details.recruiterEmail && (
                    <p className="text-slate-400 flex items-center gap-1.5 pt-1">
                      <Mail className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span>{details.recruiterEmail}</span>
                    </p>
                  )}
                </div>

                <div
                  className="flex flex-wrap items-center justify-between gap-2 text-[11px] pt-1"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center gap-3">
                    {jobPostUrl && (
                      <a
                        href={jobPostUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-blue-400 hover:underline inline-flex items-center gap-1"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Original Job Post</span>
                      </a>
                    )}
                    {companyUrl && (
                      <a
                        href={companyUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-emerald-400 hover:underline inline-flex items-center gap-1"
                      >
                        <Globe className="w-3 h-3" />
                        <span>Company Career Page</span>
                      </a>
                    )}
                  </div>
                  <span className="text-slate-500 font-mono">
                    {new Date(details.receivedAt || app.updatedAt).toLocaleDateString()}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {selectedOffer && (
        <ApplicationDetailModal
          application={selectedOffer}
          onClose={() => setSelectedOffer(null)}
          onUpdated={async (updated) => {
            setSelectedOffer(updated);
            await fetchOffers();
          }}
        />
      )}

      <OfferNegotiationAssistant />
    </div>
  );
};

function OfferNegotiationAssistant() {
  const [scenarios, setScenarios] = useState<any[]>([]);
  const [mixedCurrencyNote, setMixedCurrencyNote] = useState<string | null>(null);
  const [companyName, setCompanyName] = useState('');
  const [roleTitle, setRoleTitle] = useState('');
  const [currency, setCurrency] = useState('INR');
  const [fixedAmount, setFixedAmount] = useState('12');
  const [fixedUnit, setFixedUnit] = useState<'lpa' | 'annual' | 'monthly'>('lpa');
  const [oneTimeBonus, setOneTimeBonus] = useState('1');
  const [targetFixedAnnual, setTargetFixedAnnual] = useState('1500000');
  const [draftLang, setDraftLang] = useState<'en' | 'hinglish'>('en');
  const [draftText, setDraftText] = useState('');

  const loadScenarios = async () => {
    try {
      const res = await api.get('/career-studio/offers');
      setScenarios(res.data.offers || []);
      setMixedCurrencyNote(res.data.comparison?.mixedCurrencyNote || null);
    } catch {
      // ignore initial load error
    }
  };

  useEffect(() => {
    loadScenarios();
  }, []);

  const handleAddScenario = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyName.trim() || !roleTitle.trim()) return;
    await api.post('/career-studio/offers', {
      companyName: companyName.trim(),
      roleTitle: roleTitle.trim(),
      currency,
      fixedAmount: Number(fixedAmount) || 0,
      fixedUnit,
      oneTimeBonus: Number(oneTimeBonus) || 0,
      oneTimeBonusUnit: fixedUnit,
    });
    setCompanyName('');
    setRoleTitle('');
    await loadScenarios();
  };

  const handleDraft = async (offer: any) => {
    const res = await api.post('/career-studio/offers/counteroffer-draft', {
      companyName: offer.companyName,
      roleTitle: offer.roleTitle,
      currency: offer.breakdown.currency,
      currentFixedAnnual: offer.breakdown.annualFixed,
      targetFixedAnnual: Number(targetFixedAnnual) || offer.breakdown.annualFixed,
      language: draftLang,
    });
    setDraftText(res.data.draft || '');
  };

  return (
    <div className="p-6 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-5">
      <div>
        <h3 className="text-base font-bold text-white">Offer Comparison &amp; Salary Negotiation Assistant</h3>
        <p className="text-xs text-slate-400 mt-1">
          Deterministic breakdown of monthly gross fixed, recurring cash, first-year cash, and CTC. Drafts are private and never auto-sent.
        </p>
      </div>

      <form onSubmit={handleAddScenario} className="grid grid-cols-1 sm:grid-cols-7 gap-2.5 text-xs">
        <input
          type="text"
          placeholder="Company"
          value={companyName}
          onChange={(e) => setCompanyName(e.target.value)}
          className="input input-bordered input-sm bg-slate-950 border-slate-800 text-slate-200"
          required
        />
        <input
          type="text"
          placeholder="Role"
          value={roleTitle}
          onChange={(e) => setRoleTitle(e.target.value)}
          className="input input-bordered input-sm bg-slate-950 border-slate-800 text-slate-200"
          required
        />
        <select
          value={currency}
          onChange={(e) => setCurrency(e.target.value)}
          className="select select-bordered select-sm bg-slate-950 border-slate-800 text-slate-200"
        >
          <option value="INR">INR</option>
          <option value="USD">USD</option>
        </select>
        <input
          type="number"
          step="0.1"
          placeholder="Fixed"
          value={fixedAmount}
          onChange={(e) => setFixedAmount(e.target.value)}
          className="input input-bordered input-sm bg-slate-950 border-slate-800 text-slate-200"
        />
        <input
          type="number"
          step="0.1"
          placeholder="Joining Bonus"
          value={oneTimeBonus}
          onChange={(e) => setOneTimeBonus(e.target.value)}
          className="input input-bordered input-sm bg-slate-950 border-slate-800 text-slate-200"
        />
        <select
          value={fixedUnit}
          onChange={(e) => setFixedUnit(e.target.value as any)}
          className="select select-bordered select-sm bg-slate-950 border-slate-800 text-slate-200"
        >
          <option value="lpa">LPA</option>
          <option value="annual">Annual</option>
          <option value="monthly">Monthly</option>
        </select>
        <button type="submit" className="btn btn-primary btn-sm">Add Offer</button>
      </form>

      {mixedCurrencyNote && (
        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300">
          {mixedCurrencyNote}
        </div>
      )}

      {scenarios.length > 0 && (
        <div className="overflow-x-auto">
          <table className="table table-xs text-xs">
            <thead>
              <tr className="text-slate-400">
                <th>Company / Role</th>
                <th>Monthly Gross Fixed</th>
                <th>Recurring Cash</th>
                <th>First-Year Cash</th>
                <th>CTC</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {scenarios.map((s) => (
                <tr key={s._id} className="border-slate-800">
                  <td className="font-semibold text-white">{s.companyName} — {s.roleTitle}</td>
                  <td>{s.breakdown.currency} {s.breakdown.monthlyGrossFixed.toLocaleString()}</td>
                  <td>{s.breakdown.currency} {s.breakdown.recurringCash.toLocaleString()}</td>
                  <td>{s.breakdown.currency} {s.breakdown.firstYearCash.toLocaleString()}</td>
                  <td>{s.breakdown.currency} {s.breakdown.ctc.toLocaleString()}</td>
                  <td>
                    <button type="button" onClick={() => handleDraft(s)} className="btn btn-xs btn-outline">
                      Draft Counteroffer
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
        <input
          type="number"
          value={targetFixedAnnual}
          onChange={(e) => setTargetFixedAnnual(e.target.value)}
          placeholder="Target Annual Fixed"
          className="input input-bordered input-sm bg-slate-950 border-slate-800 text-slate-200"
        />
        <select
          value={draftLang}
          onChange={(e) => setDraftLang(e.target.value as 'en' | 'hinglish')}
          className="select select-bordered select-sm bg-slate-950 border-slate-800 text-slate-200"
        >
          <option value="en">English Counteroffer</option>
          <option value="hinglish">Hinglish Counteroffer</option>
        </select>
      </div>

      {draftText && (
        <textarea
          rows={6}
          value={draftText}
          onChange={(e) => setDraftText(e.target.value)}
          className="w-full p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200"
        />
      )}
    </div>
  );
}

