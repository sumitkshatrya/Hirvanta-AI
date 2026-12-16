import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Compass, Layers, Rocket, TrendingUp } from 'lucide-react';
import { api } from '../lib/api';

export const CareerGrowthPage: React.FC = () => {
  const qc = useQueryClient();
  const [targetRole, setTargetRole] = useState('Full Stack MERN Developer');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['career-growth'],
    queryFn: async () => (await api.get('/career-studio/growth')).data,
  });

  const analyzeMutation = useMutation({
    mutationFn: async () =>
      (await api.post('/career-studio/growth/analyze', { targetRole })).data,
    onSuccess: () => {
      setErrorMsg(null);
      qc.invalidateQueries({ queryKey: ['career-growth'] });
    },
    onError: (err: any) => {
      setErrorMsg(err?.response?.data?.message || err.message || 'Skill gap analysis failed.');
    },
  });

  const latestReport = data?.reports?.[0];
  const latestRoadmap = data?.roadmaps?.[0];

  return (
    <div className="space-y-6">
      <div className="surface-panel bg-slate-900 border border-slate-800 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-adaptive text-white flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-blue-400" /> Career Growth &amp; Skill Intelligence
          </h1>
          <p className="text-xs text-slate-400">
            Live market demand analysis from discovered roles compared against your verified Career Twin skills, plus a 30/60/90-day learning roadmap.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            className="input input-bordered input-sm surface-subpanel bg-slate-950 border-slate-800 text-adaptive text-slate-200"
            value={targetRole}
            onChange={(e) => setTargetRole(e.target.value)}
            placeholder="Target Role"
          />
          <button
            type="button"
            className="btn btn-primary btn-sm gap-2"
            disabled={!targetRole.trim() || analyzeMutation.isPending}
            onClick={() => analyzeMutation.mutate()}
          >
            <Compass className="w-4 h-4" /> Analyze Skill Gaps &amp; Build Roadmap
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          {errorMsg}
        </div>
      )}

      {isLoading ? (
        <div className="text-sm text-slate-400">Loading career intelligence reports...</div>
      ) : latestReport ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="surface-panel bg-slate-900 border border-slate-800 rounded-xl p-4">
              <div className="text-xs text-slate-400">Market Readiness Score</div>
              <div className="text-2xl font-bold text-blue-400">{latestReport.readinessScore}%</div>
            </div>
            <div className="surface-panel bg-slate-900 border border-slate-800 rounded-xl p-4">
              <div className="text-xs text-slate-400">Live Jobs Analyzed</div>
              <div className="text-2xl font-bold text-adaptive text-white">{latestReport.jobsAnalyzedCount}</div>
            </div>
            <div className="surface-panel bg-slate-900 border border-slate-800 rounded-xl p-4">
              <div className="text-xs text-slate-400">Verified Matched Skills</div>
              <div className="text-2xl font-bold text-emerald-400">{latestReport.matchedSkills?.length || 0}</div>
            </div>
            <div className="surface-panel bg-slate-900 border border-slate-800 rounded-xl p-4">
              <div className="text-xs text-slate-400">Priority Missing Skills</div>
              <div className="text-2xl font-bold text-amber-400">{latestReport.missingSkills?.length || 0}</div>
            </div>
          </div>

          <div className="surface-panel bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
            <h2 className="text-sm font-bold text-adaptive text-white flex items-center gap-2">
              <Layers className="w-4 h-4 text-blue-400" /> Market Skill Demand vs Verified Profile ({latestReport.targetRole})
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {(latestReport.marketDemandBreakdown || []).map((item: any) => (
                <div
                  key={item.skill}
                  className="p-3 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800 flex items-center justify-between"
                >
                  <div>
                    <div className="text-sm font-medium text-adaptive text-white">{item.skill}</div>
                    <div className="text-[11px] text-slate-400">
                      Seen in {item.demandCount} roles ({item.demandPercent}%) • {item.priority}
                    </div>
                  </div>
                  <span
                    className={`badge badge-sm ${
                      item.candidateHasSkill ? 'badge-success' : 'badge-warning'
                    }`}
                  >
                    {item.candidateHasSkill ? 'Verified' : 'Gap'}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {latestRoadmap && (
            <div className="surface-panel bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
              <h2 className="text-sm font-bold text-adaptive text-white flex items-center gap-2">
                <Rocket className="w-4 h-4 text-emerald-400" /> 30 / 60 / 90-Day Learning Roadmap &amp; Projects
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {(latestRoadmap.phases || []).map((p: any) => (
                  <div key={p.phase} className="p-4 rounded-xl surface-subpanel bg-slate-950/70 border border-slate-800 space-y-2">
                    <div className="text-xs font-bold text-blue-400 uppercase">{p.title}</div>
                    <div className="flex flex-wrap gap-1">
                      {(p.focusSkills || []).map((s: string) => (
                        <span key={s} className="badge badge-xs badge-outline">
                          {s}
                        </span>
                      ))}
                    </div>
                    <ul className="list-disc list-inside text-xs text-slate-300 space-y-1">
                      {(p.milestones || []).map((m: string, i: number) => (
                        <li key={i}>{m}</li>
                      ))}
                    </ul>
                    {p.deliverableProject && (
                      <div className="text-[11px] text-emerald-300 pt-1 border-t border-slate-800">
                        Deliverable: {p.deliverableProject}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="surface-panel bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center text-sm text-slate-400">
          No Skill Gap Report yet. Enter your target role above and click &ldquo;Analyze Skill Gaps &amp; Build Roadmap&rdquo;.
        </div>
      )}
    </div>
  );
};
