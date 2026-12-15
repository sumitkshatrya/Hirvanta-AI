import React, { useEffect, useState } from 'react';
import { CalendarCheck, Video, Clock, ExternalLink, Mail } from 'lucide-react';
import { api } from '../lib/api';
import { sanitizeHttpUrl } from '../lib/url';
import { InterviewStudioPanel } from '../components/InterviewStudioPanel';

export const InterviewTrackerPage: React.FC = () => {
  const [interviews, setInterviews] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchInterviews = async () => {
      try {
        const res = await api.get('/applications', { params: { status: 'interview' } });
        setInterviews(res.data.applications || []);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    };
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
            return (
              <div
                key={app._id}
                className="p-6 rounded-2xl surface-panel bg-[#0f131d] border border-violet-500/30 space-y-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-adaptive text-white">{app.jobId?.title}</h3>
                    <p className="text-xs font-semibold text-violet-400 mt-0.5">{app.jobId?.company}</p>
                  </div>
                  <span className="text-[10px] uppercase font-mono px-2.5 py-1 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30 font-semibold">
                    {details.interviewType || 'Interview'}
                  </span>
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
                    <div className="flex items-center gap-2 text-blue-400">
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

                <div className="text-[11px] text-slate-500">
                  Updated: {new Date(app.updatedAt).toLocaleString()}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <InterviewStudioPanel />
    </div>
  );
};
