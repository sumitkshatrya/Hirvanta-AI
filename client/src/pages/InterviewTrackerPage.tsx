import React, { useEffect, useState } from 'react';
import { CalendarCheck, Video, Clock, ExternalLink, Mail, Globe, ArrowRight, AlertTriangle } from 'lucide-react';
import { api } from '../lib/api';
import { sanitizeHttpUrl } from '../lib/url';
import { getCompanyDirectUrl, getJobPostUrl } from '../lib/companyLinks';
import { InterviewStudioPanel } from '../components/InterviewStudioPanel';
import { ApplicationDetailModal } from '../components/ApplicationDetailModal';
import { CompanyResearchPanel } from '../components/CompanyResearchPanel';

export const InterviewTrackerPage: React.FC = () => {
  const [interviews, setInterviews] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedInterview, setSelectedInterview] = useState<any>(null);
  const [researchTarget, setResearchTarget] = useState<{ jobId?: string; companyName?: string } | null>(null);

  const fetchInterviews = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/applications', { params: { status: 'interview', limit: 100 } });
      setInterviews(res.data.applications || []);
    } catch (err: any) {
      console.error(err);
      setError(err?.response?.data?.message || err?.message || 'Failed to load interviews.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchInterviews();
  }, []);

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-6xl mx-auto">
      <div>
        <h2 className="text-xl font-bold text-adaptive text-white tracking-tight">
          Interview Tracker
        </h2>
        <p className="text-xs text-slate-400 mt-1">
          Interviews detected from synced recruiter emails or updated in your application pipeline.
        </p>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={fetchInterviews}
            className="h-7 px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="p-12 text-center text-slate-500 text-xs">Loading interview schedules...</div>
      ) : interviews.length === 0 ? (
        <div className="p-12 text-center text-slate-500 text-xs rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-2">
          <CalendarCheck className="w-8 h-8 mx-auto text-violet-400 opacity-60" />
          <p className="font-semibold text-adaptive text-slate-300">No interviews scheduled yet.</p>
          <p className="max-w-md mx-auto text-slate-500">
            Connect and sync Gmail in Email Center to automatically detect interview invitations and extract meeting links.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {interviews.map((app) => {
            const details = app.interviewDetails || {};
            const jobPostUrl = getJobPostUrl(app.jobId);
            const companyUrl = getCompanyDirectUrl(app.jobId);
            return (
              <div
                key={app._id}
                onClick={() => setSelectedInterview(app)}
                className="p-6 rounded-2xl surface-panel bg-[#0f131d] border border-violet-500/30 hover:border-violet-400/70 transition-colors cursor-pointer space-y-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-adaptive text-white">{app.jobId?.title}</h3>
                    <p className="text-xs font-semibold text-violet-400 mt-0.5">{app.jobId?.company}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] uppercase font-mono px-2.5 py-1 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30 font-semibold">
                      {details.interviewType || 'Interview'}
                    </span>
                    <ArrowRight className="w-4 h-4 text-slate-500" />
                  </div>
                </div>

                <div className="p-3.5 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80 text-xs space-y-2">
                  <div className="flex items-center gap-2 text-slate-300">
                    <Clock className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                    <span>
                      {details.interviewDates?.length > 0
                        ? `Dates: ${details.interviewDates.join(', ')}`
                        : 'Check recruiter email for proposed times'}
                    </span>
                  </div>

                  {sanitizeHttpUrl(details.meetingLink) && (
                    <div className="flex items-center gap-2 text-blue-400" onClick={(e) => e.stopPropagation()}>
                      <Video className="w-3.5 h-3.5 shrink-0" />
                      <a href={sanitizeHttpUrl(details.meetingLink)} target="_blank" rel="noreferrer" className="underline truncate inline-flex items-center gap-1">
                        Join Conference Link <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  )}

                  {details.recruiterEmail && (
                    <div className="flex items-center gap-2 text-slate-400">
                      <Mail className="w-3.5 h-3.5 shrink-0" />
                      <span>{details.recruiterEmail}</span>
                    </div>
                  )}

                  {details.nextSteps && (
                    <p className="text-[11px] text-slate-400 pt-1 border-t border-slate-800/70">
                      {details.nextSteps}
                    </p>
                  )}
                </div>

                <div
                  className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center gap-3">
                    {jobPostUrl && (
                      <a href={jobPostUrl} target="_blank" rel="noreferrer" className="text-blue-400 hover:underline inline-flex items-center gap-1">
                        <ExternalLink className="w-3 h-3" />
                        <span>Job Post</span>
                      </a>
                    )}
                    {companyUrl && (
                      <a href={companyUrl} target="_blank" rel="noreferrer" className="text-emerald-400 hover:underline inline-flex items-center gap-1">
                        <Globe className="w-3 h-3" />
                        <span>Company Page</span>
                      </a>
                    )}
                    {app.jobId?._id && (
                      <button
                        type="button"
                        onClick={() => setResearchTarget({ jobId: app.jobId._id, companyName: app.jobId.company })}
                        className="text-violet-400 hover:underline font-medium"
                      >
                        Company Research
                      </button>
                    )}
                  </div>
                  <span>Updated: {new Date(app.updatedAt).toLocaleString()}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {researchTarget && (
        <div className="p-5 rounded-2xl surface-panel bg-[#0f131d] border border-violet-500/30 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">
              Company Research — {researchTarget.companyName || 'Employer'}
            </h3>
            <button
              type="button"
              onClick={() => setResearchTarget(null)}
              className="text-xs text-slate-400 hover:text-white"
            >
              Close
            </button>
          </div>
          <CompanyResearchPanel jobId={researchTarget.jobId} />
        </div>
      )}

      <InterviewStudioPanel />

      {selectedInterview && (
        <ApplicationDetailModal
          application={selectedInterview}
          onClose={() => setSelectedInterview(null)}
          onUpdated={async (updated) => {
            setSelectedInterview(updated);
            await fetchInterviews();
          }}
        />
      )}
    </div>
  );
};
