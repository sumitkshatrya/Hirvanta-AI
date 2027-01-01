import { ListingEvidence } from '../components/ListingEvidence';
import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Building,
  MapPin,
  ExternalLink,
  RefreshCw,
  Send,
  CheckCircle2,
  AlertTriangle,
  Briefcase,
  Globe,
  ShieldCheck,
  Clock,
  Mail,
  Phone,
  Linkedin,
} from 'lucide-react';
import { api } from '../lib/api';
import { sanitizeHttpUrl } from '../lib/url';
import { formatJobSourceLabel, getCompanyDirectUrl, getJobPostUrl } from '../lib/companyLinks';
import { ApplicationReviewModal } from '../components/ApplicationReviewModal';
import { CompanyResearchPanel } from '../components/CompanyResearchPanel';

export const JobDetailsPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [job, setJob] = useState<any>(null);
  const [company, setCompany] = useState<any>(null);
  const [verifications, setVerifications] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [applying, setApplying] = useState(false);
  const [reviewApplication, setReviewApplication] = useState<any | null>(null);
  const [activeTab, setActiveTab] = useState<'overview' | 'research'>('overview');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'warn' | 'error'; msg: string } | null>(null);

  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let current = true;
    const fetchJob = async () => {
      if (!id) return;
      setLoading(true);
      setFeedback(null);
      setJob(null);
      setReviewApplication(null);
      try {
        const res = await api.get(`/jobs/${id}`);
        if (!current) return;
        setJob(res.data.job);
        setCompany(res.data.company || null);
        setVerifications(res.data.verifications || []);
      } catch (err: any) {
        if (!current) return;
        setFeedback({ type: 'error', msg: err.response?.data?.message || 'Failed to load job details' });
      } finally {
        if (current) setLoading(false);
      }
    };

    fetchJob();
    return () => { current = false; };
  }, [id, retry]);

  const handleVerifyAvailability = async () => {
    if (!id) return;
    setVerifying(true);
    setFeedback(null);
    try {
      const res = await api.post(`/jobs/${id}/verify`);
      setJob(res.data.job);
      if (Array.isArray(res.data.verifications)) {
        setVerifications(res.data.verifications);
      }
      const v = res.data.verification;
      setFeedback({
        type: v.isActive ? 'success' : 'warn',
        msg: v.isActive
          ? `Listing verified active (HTTP ${v.httpStatus || 200}).`
          : `Listing flagged expired: ${v.reason || 'Unavailable'}`,
      });
    } catch (err: any) {
      setFeedback({ type: 'error', msg: err.response?.data?.message || err.message });
    } finally {
      setVerifying(false);
    }
  };

  const handlePrepareReview = async () => {
    if (!id) return;
    setApplying(true);
    setFeedback(null);
    try {
      const genRes = await api.post('/applications/generate', {
        jobId: id,
        submissionMethod:
          job?.applicationMethod && job.applicationMethod !== 'external_redirect'
            ? job.applicationMethod
            : 'playwright_browser',
      });
      setReviewApplication(genRes.data.application);
    } catch (err: any) {
      setFeedback({ type: 'error', msg: err.response?.data?.message || err.message });
    } finally {
      setApplying(false);
    }
  };

  if (loading) {
    return (
      <div className="p-8 text-center text-xs text-slate-500">
        <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-blue-500" />
        Loading verified job metadata...
      </div>
    );
  }

  if (!job) {
    return (
      <div className="p-8 max-w-4xl mx-auto space-y-4">
        <button
          onClick={() => navigate('/jobs')}
          className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Jobs
        </button>
        <div className="p-8 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800 text-center text-xs text-slate-400">
          {feedback?.msg || 'Job record not found.'}
          <button className="ml-3 text-blue-400 underline" onClick={() => setRetry(n => n + 1)}>Retry</button>
        </div>
      </div>
    );
  }

  const linkedIn = sanitizeHttpUrl(job.companyLinkedinUrl) || sanitizeHttpUrl(company?.linkedinUrl);
  const careerUrl = getCompanyDirectUrl({ ...job, companyWebsite: undefined, companyLinkedinUrl: undefined });
  const site = sanitizeHttpUrl(job.companyWebsite) || sanitizeHttpUrl(company?.website);
  const website = site && ![linkedIn, careerUrl, getJobPostUrl(job)].includes(site) ? site : undefined;

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-5xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <button
          onClick={() => navigate('/jobs')}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-blue-400"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Discover Jobs</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleVerifyAvailability}
            disabled={verifying}
            className="h-9 px-3 rounded-lg border border-slate-700/80 text-xs font-medium text-adaptive text-slate-200 hover:bg-slate-800/50 inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${verifying ? 'animate-spin' : ''}`} />
            <span>{verifying ? 'Checking URL...' : 'Verify Availability'}</span>
          </button>

          <button
            onClick={handlePrepareReview}
            disabled={applying || job.isExpired}
            className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{applying ? 'Preparing...' : 'Review & Apply'}</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-4 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : feedback.type === 'warn'
              ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.msg}</span>
          </div>
          <button onClick={() => navigate('/applications')} className="underline font-semibold shrink-0">
            Open Tracker
          </button>
        </div>
      )}

      {/* Main Card */}
      <div className="p-4 sm:p-6 [overflow-wrap:anywhere] rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 border-b border-slate-800/80 pb-5">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-semibold uppercase px-2.5 py-0.5 rounded-full bg-blue-500/10 text-blue-400 border border-blue-500/20">
                {formatJobSourceLabel(job.source)}
              </span>
              {job.employerVerified && (
                <span className="text-[10px] font-semibold uppercase px-2.5 py-0.5 rounded-full bg-indigo-500/10 text-indigo-300 border border-indigo-500/25 inline-flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3" />
                  Official Employer ATS
                </span>
              )}
              <span
                className={`text-[10px] font-semibold uppercase px-2.5 py-0.5 rounded-full border ${
                  job.isExpired
                    ? 'bg-rose-500/10 text-rose-400 border-rose-500/25'
                    : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25'
                }`}
              >
                {job.isExpired ? 'Expired' : job.listingStatus || 'Active'}
              </span>
            </div>

            <h1 className="text-xl sm:text-2xl font-bold text-adaptive text-white">{job.title}</h1>
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-200">
                <Building className="w-3.5 h-3.5 text-slate-500" />
                {job.company}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-slate-500" />
                {[job.location, job.workplaceType].filter(Boolean).join(' / ')}
              </span>
              <span className="inline-flex items-center gap-1.5 capitalize">
                <Briefcase className="w-3.5 h-3.5 text-slate-500" />
                {[job.employmentType, job.experienceLevel].filter(Boolean).join(' / ').replace(/_/g, ' ')}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 lg:max-w-xs">
            {getJobPostUrl(job) && (
              <a
                href={getJobPostUrl(job)}
                target="_blank"
                rel="noreferrer"
                className="h-9 px-3.5 rounded-lg bg-blue-600/15 border border-blue-500/30 text-xs font-semibold text-blue-400 hover:bg-blue-600/25 inline-flex items-center gap-1.5"
              >
                <span>Original Job Posting</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            {careerUrl && careerUrl !== getJobPostUrl(job) && careerUrl !== linkedIn && (
              <a
                href={careerUrl}
                target="_blank"
                rel="noreferrer"
                className="h-9 px-3.5 rounded-lg border border-slate-700/80 text-xs font-semibold text-emerald-400 hover:bg-slate-800/50 inline-flex items-center gap-1.5"
              >
                <Globe className="w-3.5 h-3.5" />
                <span>Company Career Page</span>
              </a>
            )}
            {linkedIn && linkedIn !== getJobPostUrl(job) && (
              <a
                href={sanitizeHttpUrl(job.companyLinkedinUrl) || sanitizeHttpUrl(company?.linkedinUrl)}
                target="_blank"
                rel="noreferrer"
                className="h-9 px-3.5 rounded-lg border border-sky-500/30 bg-sky-500/10 text-xs font-semibold text-sky-300 hover:bg-sky-500/20 inline-flex items-center gap-1.5"
              >
                <Linkedin className="w-3.5 h-3.5" />
                <span>LinkedIn</span>
              </a>
            )}
          </div>
        </div>

        <RoleDescription job={job} />
        {/* Metadata Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80">
            <span className="text-[10px] uppercase text-slate-500 block">Salary</span>
            <span className="font-semibold text-adaptive text-slate-200 mt-0.5 block">
              {formatSalary(job)}
            </span>
          </div>
          <div className="p-3 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80">
            <span className="text-[10px] uppercase text-slate-500 block">Experience Requirement</span>
            <span className="font-semibold text-adaptive text-slate-200 mt-0.5 block">
              {job.experienceRequirement || job.experienceLevel || 'Not specified'}
            </span>
          </div>
          <div className="p-3 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80">
            <span className="text-[10px] uppercase text-slate-500 block">First Discovered</span>
            <span className="font-semibold text-adaptive text-slate-200 mt-0.5 block">
              {new Date(job.discoveredAt).toLocaleDateString()}
            </span>
          </div>
          <div className="p-3 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80">
            <span className="text-[10px] uppercase text-slate-500 block">Last Verified</span>
            <span className="font-semibold text-adaptive text-slate-200 mt-0.5 block">
              {job.verificationHttpStatus && job.lastVerifiedAt ? new Date(job.lastVerifiedAt).toLocaleString() : 'Not checked'}
            </span>
          </div>
        </div>

        {/* Skills */}
        <ListingEvidence job={job} />
        {job.skillsRequired?.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Extracted Skills</h3>
            <div className="flex flex-wrap gap-1.5">
              {job.skillsRequired.map((s: string, i: number) => (
                <span
                  key={i}
                  className="text-xs px-2.5 py-1 rounded-lg surface-subpanel bg-slate-950 border border-slate-800 text-slate-300 font-mono"
                >
                  {s}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Direct Company Contact Row (Email / Phone / Website) */}
        {(job.contactEmail ||
          company?.contactEmail ||
          job.contactPhone ||
          job.companyPhone ||
          company?.contactPhone ||
          website) && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="p-3 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80">
              <span className="text-[10px] uppercase text-slate-500 flex items-center gap-1">
                <Globe className="w-3 h-3 text-emerald-400" /> Company Website
              </span>
              {website ? (
                <a
                  href={website}
                  target="_blank"
                  rel="noreferrer"
                  className="text-emerald-400 hover:underline mt-1 block break-all text-sm"
                >
                  {website}
                </a>
              ) : (
                <span className="text-slate-500 mt-1 block">Not publicly listed</span>
              )}
            </div>
            <div className="p-3 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80">
              <span className="text-[10px] uppercase text-slate-500 flex items-center gap-1">
                <Mail className="w-3 h-3 text-blue-400" /> Hiring / Contact Email
              </span>
              {job.contactEmail || company?.contactEmail ? (
                <a
                  href={`mailto:${job.contactEmail || company?.contactEmail}`}
                  className="text-blue-400 hover:underline mt-1 block break-all text-sm"
                >
                  {job.contactEmail || company?.contactEmail}
                </a>
              ) : (
                <span className="text-slate-500 mt-1 block">Not publicly listed</span>
              )}
            </div>
            <div className="p-3 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80">
              <span className="text-[10px] uppercase text-slate-500 flex items-center gap-1">
                <Phone className="w-3 h-3 text-amber-400" /> Company Phone
              </span>
              {job.contactPhone || job.companyPhone || company?.contactPhone ? (
                <a
                  href={`tel:${(job.contactPhone || job.companyPhone || company?.contactPhone).replace(/[^\d+]/g, '')}`}
                  className="text-amber-300 hover:underline mt-1 block break-all text-sm"
                >
                  {job.contactPhone || job.companyPhone || company?.contactPhone}
                </a>
              ) : (
                <span className="text-slate-500 mt-1 block">Not publicly listed</span>
              )}
            </div>
          </div>
        )}

          <div className="flex items-center gap-2 border-b border-slate-800/80 pb-2">
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                activeTab === 'overview'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
              }`}
            >
              Overview
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('research')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                activeTab === 'research'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
              }`}
            >
              Research
            </button>
          </div>

          {activeTab === 'research' ? (
            <CompanyResearchPanel
              companyId={company?._id || job.companyId}
              jobId={job._id}
            />
          ) : (
            <div className="space-y-6">
              {verifications.length > 0 && (
            <div className="pt-2 border-t border-slate-800/70 space-y-1.5">
              <span className="text-[10px] uppercase text-slate-500 font-semibold block">
                Verification Check History ({verifications.length})
              </span>
              <div className="space-y-1 max-h-32 overflow-y-auto">
                {verifications.map((v: any, idx: number) => (
                  <div key={v._id || idx} className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <Clock className="w-3 h-3 text-slate-500 shrink-0" />
                      <span className={v.isActive ? 'text-emerald-400' : 'text-rose-400'}>
                        {v.isActive ? 'ACTIVE' : 'EXPIRED'}
                      </span>
                      {v.httpStatus && <span>HTTP {v.httpStatus}</span>}
                      {v.reason && <span className="text-slate-500 truncate">— {v.reason}</span>}
                    </span>
                    <span className="text-slate-500 shrink-0">
                      {new Date(v.checkedAt).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
            </div>
          )}
      </div>

      {reviewApplication && (
        <ApplicationReviewModal
          application={reviewApplication}
          job={job}
          onClose={() => setReviewApplication(null)}
          onSubmitted={(app, msg) =>
            setFeedback({
              type: app.status === 'applied' ? 'success' : 'warn',
              msg,
            })
          }
          onSavedDraft={() =>
            setFeedback({
              type: 'success',
              msg: `Draft saved for ${job.company}. Review and submit anytime from Application Tracker.`,
            })
          }
        />
      )}
    </div>
  );
};

function formatSalary({ salaryMin: min, salaryMax: max, salaryCurrency: currency = '' }: {
  salaryMin?: number; salaryMax?: number; salaryCurrency?: string;
}) {
  if (min == null && max == null) return 'Not disclosed';
  if (min == null) return 'Up to ' + currency + ' ' + max?.toLocaleString();
  const base = currency + ' ' + min.toLocaleString();
  return max == null ? 'From ' + base : max === min ? base : base + ' - ' + max.toLocaleString();
}

function RoleDescription({ job }: { job: { description?: string; title: string; company: string; applicationUrl?: string } }) {
  const text = job.description?.trim() || '';
  const missing = !text || text === job.title || text === job.title + ' at ' + job.company ||
    /Visit (?:the official )?application link|Verified live (?:listing on Internshala|job posting on Wellfound)|View verified opening on LinkedIn|Apply via WeWorkRemotely/i.test(text) ||
    (text.startsWith(job.title + ' (') && text.includes(') at ' + job.company + ' \u2014 '));
  const heading = /^(?:(?:key|core|main|job|your|primary) responsibilities|responsibilities|(?:preferred |minimum |required |basic )?(?:qualifications|skills|requirements)|benefits(?: and perks)?|about (?:us|the role|the job|the company)|what (?:we offer|you['\u2019]ll do|you bring)|compensation|job description):?$/i;
  const blocks: React.ReactNode[] = [];
  let bullets: string[] = [];
  function flush() {
    if (!bullets.length) return;
    blocks.push(<ul key={blocks.length} className="list-disc pl-6 space-y-1 marker:text-blue-400">
      {bullets.map((item, i) => <li key={i}>{item}</li>)}
    </ul>);
    bullets = [];
  }
  for (const line of text.split(/\r?\n/).map(line => line.trim()).filter(Boolean)) {
    if (/^[-*\u2022]\s+/.test(line)) {
      bullets.push(line.slice(1).trim());
      continue;
    }
    flush();
    blocks.push(heading.test(line)
      ? <h3 key={blocks.length} className="pt-2 font-semibold text-adaptive text-white">{line}</h3>
      : <p key={blocks.length}>{line}</p>);
  }
  flush();
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold text-adaptive text-white">Role Description</h2>
      <div className="space-y-3 text-base leading-7 text-slate-300">
        {missing ? <p>The source did not include a full description.{getJobPostUrl(job) && ' See the original job posting above for details.'}</p> : blocks}
      </div>
    </section>
  );
}
