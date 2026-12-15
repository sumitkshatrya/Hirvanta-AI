import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import {
  Search,
  MapPin,
  DollarSign,
  ExternalLink,
  RefreshCw,
  Building,
  Send,
  Eye,
  CheckCircle2,
  ShieldCheck,
  Bookmark,
} from 'lucide-react';
import { api } from '../lib/api';
import { sanitizeHttpUrl } from '../lib/url';
import { ApplicationReviewModal } from '../components/ApplicationReviewModal';

export const DiscoverJobsPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [workplaceType, setWorkplaceType] = useState('any');
  const [employmentType, setEmploymentType] = useState('');
  const [locationFilter, setLocationFilter] = useState('');
  const [minLpa, setMinLpa] = useState('');
  const [fresherOnly, setFresherOnly] = useState(false);
  const [indiaFirst, setIndiaFirst] = useState(false);
  const [employerVerifiedOnly, setEmployerVerifiedOnly] = useState(false);
  const [source, setSource] = useState('');
  const [isSyncing, setIsSyncing] = useState(false);
  const [savingPref, setSavingPref] = useState(false);
  const [applyingJobId, setApplyingJobId] = useState<string | null>(null);
  const [reviewContext, setReviewContext] = useState<{ application: any; job: any } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  const {
    data: jobsData,
    isLoading,
    isFetching,
  } = useQuery({
    queryKey: [
      'jobs',
      debouncedQuery,
      workplaceType,
      employmentType,
      locationFilter,
      minLpa,
      fresherOnly,
      indiaFirst,
      employerVerifiedOnly,
      source,
    ],
    queryFn: async () => {
      const res = await api.get('/jobs', {
        params: {
          query: debouncedQuery || undefined,
          workplaceType: workplaceType !== 'any' ? workplaceType : undefined,
          employmentType: employmentType || undefined,
          location: locationFilter.trim() || undefined,
          minLpa: minLpa ? Number(minLpa) : undefined,
          fresherOnly: fresherOnly || undefined,
          indiaFirst: indiaFirst || undefined,
          employerVerifiedOnly: employerVerifiedOnly || undefined,
          source: source || undefined,
          limit: 60,
        },
      });
      return res.data;
    },
    staleTime: 60 * 1000,
    gcTime: 10 * 60 * 1000,
    placeholderData: keepPreviousData,
  });

  const jobs: any[] = jobsData?.jobs || [];

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setDebouncedQuery(query.trim());
  };

  const handleTriggerDiscovery = async () => {
    setIsSyncing(true);
    setNotice(null);
    try {
      const res = await api.post('/jobs/discover');
      setNotice(res.data.message);
      await queryClient.invalidateQueries({ queryKey: ['jobs'] });
    } catch (err: any) {
      setNotice(err.response?.data?.message || 'Job discovery failed');
    } finally {
      setIsSyncing(false);
    }
  };

  const handlePrepareReview = async (job: any) => {
    setApplyingJobId(job._id);
    setNotice(null);
    try {
      const genRes = await api.post('/applications/generate', {
        jobId: job._id,
        submissionMethod:
          job.applicationMethod && job.applicationMethod !== 'external_redirect'
            ? job.applicationMethod
            : 'playwright_browser',
      });
      setReviewContext({
        application: genRes.data.application,
        job,
      });
    } catch (err: any) {
      setNotice(err.response?.data?.message || err.message);
    } finally {
      setApplyingJobId(null);
    }
  };

  const handleSavePreference = async () => {
    setSavingPref(true);
    setNotice(null);
    try {
      await api.post('/jobs/preferences', {
        name: 'India-First Search',
        titles: debouncedQuery ? [debouncedQuery] : ['Software Engineer'],
        locations: locationFilter.trim() ? [locationFilter.trim()] : ['India', 'Remote'],
        workplaceTypes: workplaceType !== 'any' ? [workplaceType] : ['remote', 'hybrid'],
        employmentTypes: employmentType ? [employmentType] : ['full_time', 'internship'],
        fresherFriendly: fresherOnly,
        minLpa: minLpa ? Number(minLpa) : undefined,
        indiaFirst,
        isDefault: true,
      });
      setNotice('Saved India-first job search preferences.');
    } catch (err: any) {
      setNotice(err.response?.data?.message || 'Could not save search preference');
    } finally {
      setSavingPref(false);
    }
  };

  const formatSalary = (job: any) => {
    if (job.salaryLpaMin || job.salaryLpaMax) {
      const minLpaVal = job.salaryLpaMin ?? job.salaryLpaMax;
      const maxLpaVal = job.salaryLpaMax ?? job.salaryLpaMin;
      const lpaLabel =
        minLpaVal === maxLpaVal
          ? `INR ${minLpaVal} LPA`
          : `INR ${minLpaVal}-${maxLpaVal} LPA`;
      if (job.salaryCurrency && job.salaryCurrency !== 'INR' && job.salaryMin) {
        const minK = Math.round(job.salaryMin / 1000);
        const maxK = job.salaryMax ? Math.round(job.salaryMax / 1000) : null;
        const orig = maxK ? `${job.salaryCurrency} ${minK}k-${maxK}k` : `${job.salaryCurrency} ${minK}k`;
        return `${orig} (~${lpaLabel})`;
      }
      return lpaLabel;
    }
    if (!job.salaryMin) return null;
    const isINR = job.salaryCurrency === 'INR';
    if (isINR) {
      if (job.salaryMin >= 100000) {
        const minL = (job.salaryMin / 100000).toFixed(1);
        const maxL = job.salaryMax ? (job.salaryMax / 100000).toFixed(1) : null;
        return maxL ? `INR ${minL}-${maxL} LPA` : `INR ${minL} LPA`;
      }
      return `INR ${job.salaryMin.toLocaleString('en-IN')}`;
    }
    const minK = Math.round(job.salaryMin / 1000);
    const maxK = job.salaryMax ? Math.round(job.salaryMax / 1000) : null;
    return maxK ? `${job.salaryCurrency || 'USD'} ${minK}k - ${maxK}k` : `${job.salaryCurrency || 'USD'} ${minK}k`;
  };

  const popularSources = [
    { key: '', label: 'All Sources' },
    { key: 'greenhouse', label: 'Greenhouse' },
    { key: 'lever', label: 'Lever' },
    { key: 'ashby', label: 'Ashby' },
    { key: 'workable', label: 'Workable' },
    { key: 'linkedin', label: 'LinkedIn' },
    { key: 'remotive', label: 'Remotive' },
    { key: 'arbeitnow', label: 'Arbeitnow' },
    { key: 'jobicy', label: 'Jobicy' },
    { key: 'remoteok', label: 'RemoteOK' },
    { key: 'weworkremotely', label: 'WeWorkRemotely' },
    { key: 'ycombinator', label: 'YC / HN' },
    { key: 'wellfound', label: 'Wellfound' },
    { key: 'internshala', label: 'Internshala' },
  ];

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-5 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-adaptive text-white tracking-tight flex items-center gap-2">
            <span>Discover Verified Jobs</span>
            {isFetching && !isLoading && (
              <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-400 border border-blue-500/20">
                Updating...
              </span>
            )}
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Normalized listings from official ATS boards (Greenhouse, Lever, Ashby, Workable), LinkedIn public listings, and permitted feeds.
          </p>
        </div>

        <button
          onClick={handleTriggerDiscovery}
          disabled={isSyncing}
          className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-2 self-start sm:self-auto transition-colors disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
          <span>{isSyncing ? 'Discovering in Parallel...' : 'Run Live Discovery'}</span>
        </button>
      </div>

      {notice && (
        <div className="p-3.5 rounded-xl surface-panel bg-blue-500/10 border border-blue-500/25 text-xs text-blue-300 flex items-center justify-between">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} className="text-slate-400 hover:text-white">
            Dismiss
          </button>
        </div>
      )}

      {/* Source Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {popularSources.map((s) => (
          <button
            key={s.key}
            type="button"
            onClick={() => setSource(s.key)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
              source === s.key
                ? 'bg-blue-600 text-white'
                : 'surface-panel bg-[#0f131d] text-slate-400 hover:text-white border border-slate-800/80'
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {/* Filter Bar */}
      <form
        onSubmit={handleSearchSubmit}
        className="space-y-3 surface-panel bg-[#0f131d] p-4 rounded-2xl border border-slate-800/80"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="lg:col-span-2 relative">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search title, skills (MERN, React, Node), or company..."
              className="w-full h-9 pl-9 pr-3 surface-subpanel bg-slate-950 border border-slate-800 rounded-lg text-xs text-adaptive text-slate-200 focus:outline-none focus:border-blue-500"
            />
          </div>

          <input
            type="text"
            value={locationFilter}
            onChange={(e) => setLocationFilter(e.target.value)}
            placeholder="Location (e.g. Bengaluru, India)"
            className="h-9 px-3 surface-subpanel bg-slate-950 border border-slate-800 rounded-lg text-xs text-adaptive text-slate-200 focus:outline-none focus:border-blue-500"
          />

          <select
            value={workplaceType}
            onChange={(e) => setWorkplaceType(e.target.value)}
            className="h-9 px-3 surface-subpanel bg-slate-950 border border-slate-800 rounded-lg text-xs text-adaptive text-slate-200 focus:outline-none focus:border-blue-500"
          >
            <option value="any">Any Work Mode</option>
            <option value="remote">Remote</option>
            <option value="hybrid">Hybrid</option>
            <option value="onsite">On-Site</option>
          </select>

          <select
            value={employmentType}
            onChange={(e) => setEmploymentType(e.target.value)}
            className="h-9 px-3 surface-subpanel bg-slate-950 border border-slate-800 rounded-lg text-xs text-adaptive text-slate-200 focus:outline-none focus:border-blue-500"
          >
            <option value="">All Job Types</option>
            <option value="full_time">Full-Time</option>
            <option value="internship">Internship</option>
            <option value="contract">Contract</option>
          </select>

          <select
            value={minLpa}
            onChange={(e) => setMinLpa(e.target.value)}
            className="h-9 px-3 surface-subpanel bg-slate-950 border border-slate-800 rounded-lg text-xs text-adaptive text-slate-200 focus:outline-none focus:border-blue-500"
          >
            <option value="">Min CTC (Any)</option>
            <option value="3">3+ LPA</option>
            <option value="6">6+ LPA</option>
            <option value="10">10+ LPA</option>
            <option value="15">15+ LPA</option>
            <option value="25">25+ LPA</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setIndiaFirst((p) => !p)}
              className={`px-3 py-1 rounded-lg border text-[11px] font-medium transition-colors ${
                indiaFirst
                  ? 'bg-blue-600/20 border-blue-500/40 text-blue-300'
                  : 'border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              India &amp; Remote
            </button>
            <button
              type="button"
              onClick={() => setFresherOnly((p) => !p)}
              className={`px-3 py-1 rounded-lg border text-[11px] font-medium transition-colors ${
                fresherOnly
                  ? 'bg-emerald-600/20 border-emerald-500/40 text-emerald-300'
                  : 'border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              Fresher &amp; 0-1 YOE
            </button>
            <button
              type="button"
              onClick={() => setEmployerVerifiedOnly((p) => !p)}
              className={`px-3 py-1 rounded-lg border text-[11px] font-medium transition-colors inline-flex items-center gap-1 ${
                employerVerifiedOnly
                  ? 'bg-indigo-600/20 border-indigo-500/40 text-indigo-300'
                  : 'border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              <ShieldCheck className="w-3 h-3" />
              <span>Verified ATS Only</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSavePreference}
              disabled={savingPref}
              className="h-8 px-3 rounded-lg border border-slate-700 hover:bg-slate-800/60 text-[11px] font-medium text-slate-300 inline-flex items-center gap-1"
            >
              <Bookmark className="w-3 h-3" />
              <span>{savingPref ? 'Saving...' : 'Save Preference'}</span>
            </button>
            <button
              type="submit"
              className="h-8 px-4 rounded-lg border border-slate-700 hover:bg-slate-800/60 text-xs font-semibold text-adaptive text-white transition-colors"
            >
              Filter Listings
            </button>
          </div>
        </div>
      </form>

      {/* Jobs Grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="p-5 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-4 animate-pulse"
            >
              <div className="flex items-center justify-between">
                <div className="h-4 w-20 rounded bg-slate-800" />
                <div className="h-4 w-14 rounded bg-slate-800" />
              </div>
              <div className="space-y-2">
                <div className="h-4 w-3/4 rounded bg-slate-800" />
                <div className="h-3 w-1/2 rounded bg-slate-800" />
              </div>
              <div className="flex gap-1.5 pt-2">
                <div className="h-5 w-14 rounded bg-slate-800" />
                <div className="h-5 w-16 rounded bg-slate-800" />
                <div className="h-5 w-12 rounded bg-slate-800" />
              </div>
            </div>
          ))}
        </div>
      ) : jobs.length === 0 ? (
        <div className="p-12 text-center text-slate-500 text-xs surface-panel bg-[#0f131d] rounded-2xl border border-slate-800/80">
          No active job postings match your filter. Click &quot;Run Live Discovery&quot; to fetch verified roles.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {jobs.map((job) => {
            const salaryText = formatSalary(job);
            return (
              <div
                key={job._id}
                className="p-5 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 hover:border-slate-700 transition-colors flex flex-col justify-between space-y-4"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-md bg-blue-500/10 text-blue-400 border border-blue-500/20">
                        {job.source}
                      </span>
                      {job.employerVerified && (
                        <span
                          className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-indigo-500/10 text-indigo-300 border border-indigo-500/20 inline-flex items-center gap-0.5"
                          title="Verified Official Employer ATS"
                        >
                          <ShieldCheck className="w-2.5 h-2.5" />
                          Verified
                        </span>
                      )}
                      {job.isFresherFriendly && (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">
                          Fresher
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] text-emerald-400 inline-flex items-center gap-1 font-mono">
                      <CheckCircle2 className="w-3 h-3" />
                      {job.listingStatus || 'active'}
                    </span>
                  </div>

                  <div>
                    <h3
                      onClick={() => navigate(`/jobs/${job._id}`)}
                      className="font-bold text-sm text-adaptive text-white hover:text-blue-400 cursor-pointer transition-colors"
                    >
                      {job.title}
                    </h3>
                    <p className="text-xs text-slate-400 flex items-center gap-1.5 mt-1">
                      <Building className="w-3.5 h-3.5 text-slate-500" />
                      <span>{job.company}</span>
                    </p>
                  </div>

                  <div className="space-y-1 text-xs text-slate-400">
                    <div className="flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      <span className="truncate">{job.location}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800/80 text-slate-300 capitalize ml-auto">
                        {job.workplaceType}
                      </span>
                    </div>
                    {salaryText && (
                      <div className="flex items-center gap-1.5 text-emerald-400 font-medium">
                        <DollarSign className="w-3.5 h-3.5 shrink-0" />
                        <span>{salaryText}</span>
                      </div>
                    )}
                  </div>

                  {job.skillsRequired?.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-1">
                      {job.skillsRequired.slice(0, 4).map((skill: string, i: number) => (
                        <span
                          key={i}
                          className="text-[10px] px-2 py-0.5 rounded surface-subpanel bg-slate-950 border border-slate-800 text-slate-300 font-mono"
                        >
                          {skill}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 pt-3 border-t border-slate-800/70">
                  <button
                    onClick={() => navigate(`/jobs/${job._id}`)}
                    className="h-8 px-2.5 rounded-lg border border-slate-800 text-slate-300 hover:bg-slate-800/50 text-[11px] font-medium inline-flex items-center gap-1"
                  >
                    <Eye className="w-3 h-3" />
                    <span>Details</span>
                  </button>
                  {sanitizeHttpUrl(job.applicationUrl) && (
                    <a
                      href={sanitizeHttpUrl(job.applicationUrl)}
                      target="_blank"
                      rel="noreferrer"
                      className="h-8 px-2.5 rounded-lg text-slate-400 hover:text-white text-[11px] inline-flex items-center gap-1"
                    >
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  <button
                    onClick={() => handlePrepareReview(job)}
                    disabled={applyingJobId === job._id}
                    className="ml-auto h-8 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                  >
                    <Send className="w-3 h-3" />
                    <span>{applyingJobId === job._id ? 'Preparing...' : 'Review & Apply'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {reviewContext && (
        <ApplicationReviewModal
          application={reviewContext.application}
          job={reviewContext.job}
          onClose={() => setReviewContext(null)}
          onSubmitted={(_app, msg) => setNotice(msg)}
          onSavedDraft={() =>
            setNotice(`Draft application package saved for ${reviewContext.job.company}. Review anytime in Application Tracker.`)
          }
        />
      )}
    </div>
  );
};
