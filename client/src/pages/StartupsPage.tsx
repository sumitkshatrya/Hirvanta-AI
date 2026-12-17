import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import {
  Rocket,
  Search,
  RefreshCw,
  Globe,
  ExternalLink,
  Mail,
  Phone,
  Copy,
  Check,
  Send,
  Sparkles,
  MapPin,
  Briefcase,
  UserPlus,
  ChevronLeft,
  ChevronRight,
  Building2,
  Clock,
  Linkedin,
} from 'lucide-react';
import type { IStartupProfile, IStartupVacancy } from '@hirvanta/shared';
import { api } from '../lib/api';
import { sanitizeHttpUrl } from '../lib/url';
import { formatJobSourceLabel } from '../lib/companyLinks';
import { ApplicationReviewModal } from '../components/ApplicationReviewModal';

function formatDomainLabel(url?: string): string {
  if (!url) return '';
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return url;
  }
}

function formatRelativeTime(iso?: string): string {
  if (!iso) return 'Recently';
  const diffMs = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(diffMs) || diffMs < 0) return 'Recently';
  const hours = Math.floor(diffMs / (1000 * 60 * 60));
  if (hours < 1) return 'Just now';
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}

function formatVacancySalary(v: IStartupVacancy): string | null {
  if (v.salaryLpaMin || v.salaryLpaMax) {
    const min = v.salaryLpaMin ?? v.salaryLpaMax;
    const max = v.salaryLpaMax ?? v.salaryLpaMin;
    return min === max ? `INR ${min} LPA` : `INR ${min}-${max} LPA`;
  }
  if (!v.salaryMin) return null;
  const currency = v.salaryCurrency || 'USD';
  if (currency === 'INR' && v.salaryMin >= 100000) {
    const minL = (v.salaryMin / 100000).toFixed(1);
    const maxL = v.salaryMax ? (v.salaryMax / 100000).toFixed(1) : null;
    return maxL ? `INR ${minL}-${maxL} LPA` : `INR ${minL} LPA`;
  }
  const minK = Math.round(v.salaryMin / 1000);
  const maxK = v.salaryMax ? Math.round(v.salaryMax / 1000) : null;
  return maxK ? `${currency} ${minK}k-${maxK}k` : `${currency} ${minK}k`;
}

function formatVacancyExperience(v: IStartupVacancy): string {
  if (v.experienceRequirement) return v.experienceRequirement;
  if (v.minExperienceYears !== undefined) {
    if (v.maxExperienceYears !== undefined && v.maxExperienceYears !== v.minExperienceYears) {
      return `${v.minExperienceYears}-${v.maxExperienceYears} yrs`;
    }
    return v.minExperienceYears === 0 ? '0 yrs (Fresher)' : `${v.minExperienceYears}+ yrs`;
  }
  if (v.isFresherFriendly) return 'Fresher';
  return v.experienceLevel ? v.experienceLevel.charAt(0).toUpperCase() + v.experienceLevel.slice(1) : 'Any YOE';
}

export const StartupsPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [recentlyFoundedOnly, setRecentlyFoundedOnly] = useState(false);
  const [hasContactOnly, setHasContactOnly] = useState(false);
  const [indiaFirst, setIndiaFirst] = useState(false);
  const [workplaceType, setWorkplaceType] = useState('any');
  const [experienceMode, setExperienceMode] = useState<string>('any');
  const [manualExperience, setManualExperience] = useState<string>('');
  const [debouncedManualExperience, setDebouncedManualExperience] = useState<string>('');
  const [sortBy, setSortBy] = useState<'newest_jobs' | 'recently_founded' | 'most_openings'>('newest_jobs');
  const [page, setPage] = useState(1);

  const [isDiscovering, setIsDiscovering] = useState(false);
  const [enrichingSlug, setEnrichingSlug] = useState<string | null>(null);
  const [savingContactSlug, setSavingContactSlug] = useState<string | null>(null);
  const [applyingJobId, setApplyingJobId] = useState<string | null>(null);
  const [expandedSlugs, setExpandedSlugs] = useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reviewContext, setReviewContext] = useState<{ application: any; job: any } | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedManualExperience(manualExperience.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [manualExperience]);

  const parsedManualYoe =
    debouncedManualExperience !== '' &&
    !Number.isNaN(Number(debouncedManualExperience)) &&
    Number(debouncedManualExperience) >= 0 &&
    Number(debouncedManualExperience) <= 50
      ? Number(debouncedManualExperience)
      : undefined;

  const activeExperienceYears =
    experienceMode === 'fresher'
      ? undefined
      : parsedManualYoe !== undefined
      ? parsedManualYoe
      : experienceMode !== 'any' && experienceMode !== 'custom'
      ? Number(experienceMode)
      : undefined;

  const { data, isLoading, isFetching } = useQuery({
    queryKey: [
      'startups',
      debouncedQuery,
      recentlyFoundedOnly,
      hasContactOnly,
      indiaFirst,
      workplaceType,
      experienceMode,
      activeExperienceYears,
      sortBy,
      page,
    ],
    queryFn: async () => {
      const res = await api.get('/startups', {
        params: {
          query: debouncedQuery || undefined,
          recentlyFoundedOnly: recentlyFoundedOnly || undefined,
          hasContactOnly: hasContactOnly || undefined,
          indiaFirst: indiaFirst || undefined,
          fresherOnly: experienceMode === 'fresher' ? true : undefined,
          experienceYears: activeExperienceYears,
          workplaceType: workplaceType !== 'any' ? workplaceType : undefined,
          sortBy,
          page,
          limit: 12,
        },
      });
      return res.data;
    },
    staleTime: 45 * 1000,
    gcTime: 10 * 60 * 1000,
    placeholderData: keepPreviousData,
  });

  const startups: IStartupProfile[] = data?.startups || [];
  const stats = data?.stats || {
    totalStartups: 0,
    totalOpenRoles: 0,
    withEmailCount: 0,
    withPhoneCount: 0,
    withLinkedinCount: 0,
    recentlyFoundedCount: 0,
  };
  const pagination = data?.pagination || { page: 1, limit: 12, total: 0, totalPages: 1 };

  const handleCopy = async (key: string, value: string) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(value);
        setCopiedKey(key);
        setTimeout(() => setCopiedKey(null), 1800);
      }
    } catch {
      // Ignore clipboard failures in restricted browsers
    }
  };

  const handleDiscoverStartups = async () => {
    setIsDiscovering(true);
    setNotice(null);
    try {
      const res = await api.post('/startups/discover');
      setNotice(res.data.message);
      await queryClient.invalidateQueries({ queryKey: ['startups'] });
      await queryClient.invalidateQueries({ queryKey: ['jobs'] });
    } catch (err: any) {
      setNotice(err.response?.data?.message || 'Startup discovery failed');
    } finally {
      setIsDiscovering(false);
    }
  };

  const handleEnrichStartup = async (slug: string) => {
    setEnrichingSlug(slug);
    setNotice(null);
    try {
      const res = await api.post(`/startups/${slug}/enrich`);
      setNotice(res.data.message);
      await queryClient.invalidateQueries({ queryKey: ['startups'] });
    } catch (err: any) {
      setNotice(err.response?.data?.message || 'Could not enrich startup contacts');
    } finally {
      setEnrichingSlug(null);
    }
  };

  const handleSaveToRecruiterHub = async (startup: IStartupProfile) => {
    if (!startup.contactEmail) return;
    setSavingContactSlug(startup.slug);
    setNotice(null);
    try {
      const res = await api.post(`/startups/${startup.slug}/save-contact`, {
        email: startup.contactEmail,
      });
      setNotice(res.data.message);
    } catch (err: any) {
      setNotice(err.response?.data?.message || 'Could not save contact');
    } finally {
      setSavingContactSlug(null);
    }
  };

  const handleQuickApply = async (startup: IStartupProfile, vacancy: IStartupVacancy) => {
    setApplyingJobId(vacancy._id);
    setNotice(null);
    try {
      const genRes = await api.post('/applications/generate', {
        jobId: vacancy._id,
        submissionMethod:
          vacancy.applicationMethod && vacancy.applicationMethod !== 'external_redirect'
            ? vacancy.applicationMethod
            : 'playwright_browser',
      });
      setReviewContext({
        application: genRes.data.application,
        job: {
          ...vacancy,
          company: startup.name,
          companyWebsite: startup.website,
          companyLinkedinUrl: startup.linkedinUrl,
          companyCareerPageUrl: startup.careerPageUrl,
          contactEmail: startup.contactEmail,
          contactPhone: startup.contactPhone,
        },
      });
    } catch (err: any) {
      setNotice(err.response?.data?.message || err.message);
    } finally {
      setApplyingJobId(null);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-5 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-adaptive text-white tracking-tight flex items-center gap-2">
            <Rocket className="w-5 h-5 text-blue-400" />
            <span>Startup Radar</span>
            {stats.totalStartups > 0 && (
              <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-300 border border-blue-500/20">
                {stats.totalStartups} startups • {stats.totalOpenRoles} openings
              </span>
            )}
            {isFetching && !isLoading && (
              <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">
                Updating...
              </span>
            )}
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Recently founded &amp; fast-growing startups with active vacancies — direct Website, LinkedIn, Email, Phone, and 1-click Apply.
          </p>
        </div>

        <button
          onClick={handleDiscoverStartups}
          disabled={isDiscovering}
          className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-2 self-start sm:self-auto transition-colors disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isDiscovering ? 'animate-spin' : ''}`} />
          <span>{isDiscovering ? 'Scanning Startups & Websites...' : 'Discover & Enrich Startups'}</span>
        </button>
      </div>

      {notice && (
        <div className="p-3.5 rounded-xl surface-panel bg-blue-500/10 border border-blue-500/25 text-xs text-blue-300 flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} className="text-slate-400 hover:text-white shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {/* Telemetry Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <div className="p-3.5 rounded-xl surface-panel bg-[#0f131d] border border-slate-800/80">
          <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Startups Hiring</span>
          <span className="text-lg font-bold font-mono text-adaptive text-white mt-0.5 block">
            {stats.totalStartups}
          </span>
        </div>
        <div className="p-3.5 rounded-xl surface-panel bg-[#0f131d] border border-slate-800/80">
          <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Active Vacancies</span>
          <span className="text-lg font-bold font-mono text-emerald-400 mt-0.5 block">
            {stats.totalOpenRoles}
          </span>
        </div>
        <div className="p-3.5 rounded-xl surface-panel bg-[#0f131d] border border-slate-800/80">
          <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Recently Founded</span>
          <span className="text-lg font-bold font-mono text-indigo-400 mt-0.5 block">
            {stats.recentlyFoundedCount}
          </span>
        </div>
        <div className="p-3.5 rounded-xl surface-panel bg-[#0f131d] border border-slate-800/80">
          <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Direct Emails</span>
          <span className="text-lg font-bold font-mono text-blue-400 mt-0.5 block">
            {stats.withEmailCount}
          </span>
        </div>
        <div className="p-3.5 rounded-xl surface-panel bg-[#0f131d] border border-slate-800/80 col-span-2 sm:col-span-1">
          <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Phone Numbers</span>
          <span className="text-lg font-bold font-mono text-amber-400 mt-0.5 block">
            {stats.withPhoneCount}
          </span>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="p-4 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-6 relative">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search startup name, role, tech stack (React, AI, Node.js), or YC batch..."
              className="w-full h-9 pl-9 pr-3 rounded-lg surface-subpanel bg-slate-950 border border-slate-800 text-xs text-adaptive text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500/60"
            />
          </div>

          <div className="md:col-span-3">
            <select
              value={workplaceType}
              onChange={(e) => {
                setWorkplaceType(e.target.value);
                setPage(1);
              }}
              className="w-full h-9 px-3 rounded-lg surface-subpanel bg-slate-950 border border-slate-800 text-xs text-adaptive text-white focus:outline-none focus:border-blue-500/60"
            >
              <option value="any">Any Workplace</option>
              <option value="remote">Remote Only</option>
              <option value="hybrid">Hybrid</option>
              <option value="onsite">Onsite</option>
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as any);
                setPage(1);
              }}
              className="w-full h-9 px-3 rounded-lg surface-subpanel bg-slate-950 border border-slate-800 text-xs text-adaptive text-white focus:outline-none focus:border-blue-500/60"
            >
              <option value="newest_jobs">Sort: Newest Openings</option>
              <option value="recently_founded">Sort: Recently Founded First</option>
              <option value="most_openings">Sort: Most Vacancies</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => {
              setRecentlyFoundedOnly((prev) => !prev);
              setPage(1);
            }}
            className={`h-8 px-3 rounded-lg text-[11px] font-medium border inline-flex items-center gap-1.5 transition-colors ${
              recentlyFoundedOnly
                ? 'bg-indigo-500/15 border-indigo-500/40 text-indigo-300'
                : 'border-slate-800 text-slate-400 hover:text-white'
            }`}
          >
            <Sparkles className="w-3 h-3" />
            <span>Recently Founded Only</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setHasContactOnly((prev) => !prev);
              setPage(1);
            }}
            className={`h-8 px-3 rounded-lg text-[11px] font-medium border inline-flex items-center gap-1.5 transition-colors ${
              hasContactOnly
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'border-slate-800 text-slate-400 hover:text-white'
            }`}
          >
            <Mail className="w-3 h-3" />
            <span>Has Email / Phone</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setIndiaFirst((prev) => !prev);
              setPage(1);
            }}
            className={`h-8 px-3 rounded-lg text-[11px] font-medium border inline-flex items-center gap-1.5 transition-colors ${
              indiaFirst
                ? 'bg-blue-500/15 border-blue-500/40 text-blue-300'
                : 'border-slate-800 text-slate-400 hover:text-white'
            }`}
          >
            <MapPin className="w-3 h-3" />
            <span>India &amp; Global Remote</span>
          </button>

          <div className="inline-flex items-center h-8 rounded-lg border border-slate-800 surface-subpanel bg-slate-950 overflow-hidden">
            <select
              aria-label="Startup experience years"
              value={experienceMode}
              onChange={(e) => {
                const val = e.target.value;
                setExperienceMode(val);
                setPage(1);
                if (val === 'any' || val === 'fresher') {
                  setManualExperience('');
                  setDebouncedManualExperience('');
                } else if (val !== 'custom') {
                  setManualExperience(val);
                  setDebouncedManualExperience(val);
                }
              }}
              className={`h-8 px-2.5 bg-transparent text-[11px] font-medium focus:outline-none ${
                experienceMode !== 'any' ? 'text-emerald-400' : 'text-adaptive text-slate-300'
              }`}
            >
              <option value="any">Experience: Any</option>
              <option value="fresher">Fresher &amp; 0-1 YOE</option>
              {Array.from({ length: 31 }, (_, yr) => (
                <option key={yr} value={String(yr)}>
                  {yr === 0 ? '0 Years (Fresher)' : yr === 1 ? '1 Year YOE' : `${yr} Years YOE`}
                </option>
              ))}
              <option value="custom">Custom / Manual YOE</option>
            </select>

            <div className="h-4 w-px bg-slate-800" />

            <input
              type="number"
              min={0}
              max={50}
              step="0.5"
              aria-label="Manual startup years of experience"
              value={manualExperience}
              onChange={(e) => {
                const raw = e.target.value;
                setManualExperience(raw);
                setPage(1);
                const trimmed = raw.trim();
                if (!trimmed) {
                  setExperienceMode('any');
                  return;
                }
                const num = Number(trimmed);
                if (!Number.isNaN(num) && num >= 0 && num <= 50) {
                  if (Number.isInteger(num) && num <= 30) {
                    setExperienceMode(String(num));
                  } else {
                    setExperienceMode('custom');
                  }
                }
              }}
              placeholder="Write YOE"
              title="Write experience years manually (e.g. 0, 1.5, 3, 12)"
              className="w-24 h-8 px-2 bg-transparent text-[11px] text-adaptive text-slate-200 placeholder:text-slate-500 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Startup Cards Grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="p-5 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-4 animate-pulse"
            >
              <div className="h-5 w-40 rounded bg-slate-800" />
              <div className="h-4 w-3/4 rounded bg-slate-800" />
              <div className="h-16 w-full rounded-xl bg-slate-800/60" />
              <div className="h-20 w-full rounded-xl bg-slate-800/60" />
            </div>
          ))}
        </div>
      ) : startups.length === 0 ? (
        <div className="p-12 text-center rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-3">
          <Rocket className="w-8 h-8 text-slate-600 mx-auto" />
          <p className="text-xs text-slate-400">
            No startups match the active filters yet. Click &quot;Discover &amp; Enrich Startups&quot; to pull live startup openings and extract company contacts.
          </p>
          <button
            type="button"
            onClick={handleDiscoverStartups}
            disabled={isDiscovering}
            className="h-8 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isDiscovering ? 'animate-spin' : ''}`} />
            <span>Discover Startups Now</span>
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {startups.map((startup) => {
              const websiteUrl = sanitizeHttpUrl(startup.website);
              const linkedinUrl = sanitizeHttpUrl(startup.linkedinUrl);
              const careerUrl = sanitizeHttpUrl(startup.careerPageUrl);
              const linkedinFallbackSearch = `https://www.linkedin.com/search/results/companies/?keywords=${encodeURIComponent(
                startup.name
              )}`;
              const isExpanded = Boolean(expandedSlugs[startup.slug]);
              const visibleVacancies = isExpanded ? startup.vacancies : startup.vacancies.slice(0, 3);

              return (
                <div
                  key={startup.slug}
                  className="p-5 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 hover:border-slate-700/90 transition-colors flex flex-col justify-between space-y-4"
                >
                  {/* Top Header */}
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-600/25 to-indigo-600/25 border border-blue-500/30 flex items-center justify-center text-sm font-bold text-blue-300 shrink-0">
                          {startup.name.charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <h3 className="font-bold text-base text-adaptive text-white truncate">
                              {startup.name}
                            </h3>
                            {startup.isRecentlyFounded && (
                              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                                Recently Founded
                              </span>
                            )}
                            {startup.foundedYear && (
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                                Est. {startup.foundedYear}
                              </span>
                            )}
                            {(startup.batch || startup.fundingStage) && (
                              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-300 border border-amber-500/25">
                                {startup.batch || startup.fundingStage}
                              </span>
                            )}
                          </div>
                          {startup.tagline ? (
                            <p className="text-xs text-slate-400 mt-1 line-clamp-2">{startup.tagline}</p>
                          ) : (
                            <p className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-2">
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="w-3 h-3" />
                                {startup.locations[0] || 'Remote / Global'}
                              </span>
                              <span>•</span>
                              <span className="inline-flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                {formatRelativeTime(startup.latestJobDiscoveredAt)}
                              </span>
                            </p>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleEnrichStartup(startup.slug)}
                        disabled={enrichingSlug === startup.slug}
                        title="Scan startup website for latest LinkedIn, Email, and Phone"
                        className="h-7 px-2.5 rounded-lg border border-slate-700/80 hover:bg-slate-800/60 text-[11px] font-medium text-slate-300 inline-flex items-center gap-1 shrink-0 disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${enrichingSlug === startup.slug ? 'animate-spin text-blue-400' : ''}`}
                        />
                        <span>{enrichingSlug === startup.slug ? 'Scanning...' : 'Enrich'}</span>
                      </button>
                    </div>

                    {/* Direct Clickable Company URLs: Website + LinkedIn + Careers */}
                    <div className="flex flex-wrap items-center gap-2">
                      {websiteUrl ? (
                        <a
                          href={websiteUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="h-7 px-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/20 inline-flex items-center gap-1.5"
                        >
                          <Globe className="w-3 h-3" />
                          <span>{formatDomainLabel(websiteUrl)}</span>
                          <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      ) : (
                        <span className="h-7 px-2.5 rounded-lg bg-slate-900/70 border border-slate-800 text-[11px] text-slate-500 inline-flex items-center gap-1.5">
                          <Globe className="w-3 h-3" />
                          <span>Website not listed</span>
                        </span>
                      )}

                      {linkedinUrl ? (
                        <a
                          href={linkedinUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="h-7 px-2.5 rounded-lg bg-sky-500/10 border border-sky-500/25 text-[11px] font-semibold text-sky-300 hover:bg-sky-500/20 inline-flex items-center gap-1.5"
                        >
                          <Linkedin className="w-3 h-3" />
                          <span>LinkedIn Page</span>
                          <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      ) : (
                        <a
                          href={linkedinFallbackSearch}
                          target="_blank"
                          rel="noreferrer"
                          title="LinkedIn URL not yet extracted; open LinkedIn company search"
                          className="h-7 px-2.5 rounded-lg bg-slate-900/70 border border-slate-800 text-[11px] font-medium text-slate-300 hover:border-sky-500/40 hover:text-sky-300 inline-flex items-center gap-1.5"
                        >
                          <Linkedin className="w-3 h-3" />
                          <span>Find on LinkedIn</span>
                          <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      )}

                      {careerUrl && (
                        <a
                          href={careerUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="h-7 px-2.5 rounded-lg bg-blue-500/10 border border-blue-500/25 text-[11px] font-semibold text-blue-300 hover:bg-blue-500/20 inline-flex items-center gap-1.5"
                        >
                          <Building2 className="w-3 h-3" />
                          <span>Careers URL</span>
                          <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      )}
                    </div>

                    {/* Direct Contact Info Box: Email & Phone */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3 rounded-xl surface-subpanel bg-slate-950/70 border border-slate-800/80">
                      <div className="min-w-0 space-y-1">
                        <span className="text-[10px] uppercase tracking-wider text-slate-500 flex items-center gap-1">
                          <Mail className="w-3 h-3 text-blue-400" />
                          <span>Company Email</span>
                        </span>
                        {startup.contactEmail ? (
                          <div className="flex items-center gap-1.5">
                            <a
                              href={`mailto:${startup.contactEmail}`}
                              className="text-xs font-mono text-blue-300 hover:underline truncate"
                              title={startup.contactEmail}
                            >
                              {startup.contactEmail}
                            </a>
                            <button
                              type="button"
                              onClick={() => handleCopy(`email:${startup.slug}`, startup.contactEmail!)}
                              className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white shrink-0"
                              title="Copy email"
                            >
                              {copiedKey === `email:${startup.slug}` ? (
                                <Check className="w-3 h-3 text-emerald-400" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSaveToRecruiterHub(startup)}
                              disabled={savingContactSlug === startup.slug}
                              className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-emerald-400 shrink-0"
                              title="Save email to Recruiter Hub for outreach"
                            >
                              <UserPlus className="w-3 h-3" />
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-500 block">Not publicly listed</span>
                        )}
                      </div>

                      <div className="min-w-0 space-y-1">
                        <span className="text-[10px] uppercase tracking-wider text-slate-500 flex items-center gap-1">
                          <Phone className="w-3 h-3 text-amber-400" />
                          <span>Company Phone</span>
                        </span>
                        {startup.contactPhone ? (
                          <div className="flex items-center gap-1.5">
                            <a
                              href={`tel:${startup.contactPhone.replace(/[^\d+]/g, '')}`}
                              className="text-xs font-mono text-amber-300 hover:underline truncate"
                              title={startup.contactPhone}
                            >
                              {startup.contactPhone}
                            </a>
                            <button
                              type="button"
                              onClick={() => handleCopy(`phone:${startup.slug}`, startup.contactPhone!)}
                              className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white shrink-0"
                              title="Copy phone number"
                            >
                              {copiedKey === `phone:${startup.slug}` ? (
                                <Check className="w-3 h-3 text-emerald-400" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-500 block">Not publicly listed</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Active Vacancies List */}
                  <div className="space-y-2 pt-2 border-t border-slate-800/70">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                        <Briefcase className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Open Vacancies ({startup.activeJobCount})</span>
                      </span>
                      <span className="text-[10px] text-slate-500">
                        {startup.sources.map((src) => formatJobSourceLabel(src)).join(', ')}
                      </span>
                    </div>

                    <div className="space-y-2">
                      {visibleVacancies.map((v) => {
                        const salaryText = formatVacancySalary(v);
                        const postUrl = sanitizeHttpUrl(v.applicationUrl);
                        return (
                          <div
                            key={v._id}
                            className="p-2.5 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <button
                                type="button"
                                onClick={() => navigate(`/jobs/${v._id}`)}
                                className="text-xs font-semibold text-adaptive text-white hover:text-blue-400 text-left truncate block max-w-full"
                              >
                                {v.title}
                              </button>
                              <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-400">
                                <span className="truncate max-w-[180px]">{v.location}</span>
                                <span className="px-1.5 py-0.5 rounded bg-slate-800/80 text-slate-300 capitalize">
                                  {v.workplaceType}
                                </span>
                                <span className="px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-300 border border-indigo-500/20">
                                  {formatVacancyExperience(v)}
                                </span>
                                {salaryText && <span className="text-emerald-400 font-medium">{salaryText}</span>}
                                <span>{formatRelativeTime(v.discoveredAt)}</span>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {postUrl && (
                                <a
                                  href={postUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  title="Open original job posting"
                                  className="h-7 px-2 rounded-lg border border-slate-700/80 text-slate-300 hover:bg-slate-800/60 text-[11px] inline-flex items-center gap-1"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  <span>Post</span>
                                </a>
                              )}
                              <button
                                type="button"
                                onClick={() => handleQuickApply(startup, v)}
                                disabled={applyingJobId === v._id}
                                className="h-7 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-60"
                              >
                                <Send className="w-3 h-3" />
                                <span>{applyingJobId === v._id ? 'Preparing...' : 'Apply Now'}</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {startup.vacancies.length > 3 && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedSlugs((prev) => ({ ...prev, [startup.slug]: !prev[startup.slug] }))
                        }
                        className="text-[11px] text-blue-400 hover:underline font-medium"
                      >
                        {isExpanded
                          ? 'Show fewer vacancies'
                          : `Show all ${startup.vacancies.length} open vacancies`}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Pagination */}
          {pagination.totalPages > 1 && (
            <div className="flex items-center justify-between p-4 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 text-xs">
              <span className="text-slate-400">
                Page <span className="font-mono text-adaptive text-white font-semibold">{pagination.page}</span> of{' '}
                <span className="font-mono text-adaptive text-white font-semibold">{pagination.totalPages}</span> (
                {pagination.total} startups)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={pagination.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="h-8 px-3 rounded-lg border border-slate-700 text-adaptive text-slate-300 hover:bg-slate-800/60 disabled:opacity-40 inline-flex items-center gap-1"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Prev</span>
                </button>
                <button
                  type="button"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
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

      {reviewContext && (
        <ApplicationReviewModal
          application={reviewContext.application}
          job={reviewContext.job}
          onClose={() => setReviewContext(null)}
          onSubmitted={(_app, msg) => setNotice(msg)}
          onSavedDraft={() =>
            setNotice(`Draft saved for ${reviewContext.job.company}. Review anytime in Application Tracker.`)
          }
        />
      )}
    </div>
  );
};

