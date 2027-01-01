import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Download,
  Eye,
  FileCheck2,
  GitCompare,
  Search,
  SearchCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../lib/api';

export const ResumeStudioPanel: React.FC = () => {
  const qc = useQueryClient();
  const [jobTitle, setJobTitle] = useState('');
  const [jobDescription, setJobDescription] = useState('');
  const [requiredSkillsText, setRequiredSkillsText] = useState('');
  const [analysisResult, setAnalysisResult] = useState<any>(null);
  const [tailorGuard, setTailorGuard] = useState<any>(null);
  const [previewVersion, setPreviewVersion] = useState<any>(null);
  const [versionSearch, setVersionSearch] = useState('');
  const [baseVersionId, setBaseVersionId] = useState('');
  const [targetVersionId, setTargetVersionId] = useState('');
  const [comparison, setComparison] = useState<any>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const { data: versionsRes, error: versionsError } = useQuery({
    queryKey: ['resume-versions', versionSearch],
    queryFn: async () =>
      (
        await api.get('/profile/resume-versions', {
          params: { q: versionSearch.trim() || undefined, limit: 50 },
        })
      ).data,
  });

  const { data: historyRes } = useQuery({
    queryKey: ['document-history'],
    queryFn: async () => (await api.get('/profile/documents/history')).data,
  });

  const analyzeMutation = useMutation({
    mutationFn: async () =>
      (
        await api.post('/profile/resume-studio/analyze', {
          jobTitle: jobTitle || 'Software Engineer',
          jobDescription,
          requiredSkills: requiredSkillsText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        })
      ).data,
    onSuccess: (res) => {
      setErrorMsg(null);
      setStatusMsg(null);
      setAnalysisResult(res.analysis);
      qc.invalidateQueries({ queryKey: ['document-history'] });
    },
    onError: (err: any) => {
      setErrorMsg(err?.response?.data?.message || err.message || 'ATS analysis failed.');
    },
  });

  const tailorMutation = useMutation({
    mutationFn: async () =>
      (
        await api.post('/profile/resume-studio/tailor', {
          jobTitle: jobTitle || 'Software Engineer',
          jobDescription,
          requiredSkills: requiredSkillsText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        })
      ).data,
    onSuccess: (res) => {
      setErrorMsg(null);
      setTailorGuard(res.hallucinationGuard);
      if (res.version) {
        setPreviewVersion(res.version);
        setStatusMsg('Tailored resume version generated! Preview opened below.');
      }
      qc.invalidateQueries({ queryKey: ['resume-versions'] });
      qc.invalidateQueries({ queryKey: ['document-history'] });
    },
    onError: (err: any) => {
      setErrorMsg(err?.response?.data?.message || err.message || 'Resume tailoring failed.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (versionId: string) =>
      (await api.delete(`/profile/resume-versions/${versionId}`)).data,
    onSuccess: (_res, versionId) => {
      setErrorMsg(null);
      if (previewVersion?._id === versionId) setPreviewVersion(null);
      if (baseVersionId === versionId) setBaseVersionId('');
      if (targetVersionId === versionId) setTargetVersionId('');
      qc.invalidateQueries({ queryKey: ['resume-versions'] });
      qc.invalidateQueries({ queryKey: ['document-history'] });
    },
    onError: (err: any) => {
      setErrorMsg(err?.response?.data?.message || err.message || 'Failed to delete resume version.');
    },
  });

  const compareMutation = useMutation({
    mutationFn: async () =>
      (
        await api.get('/profile/resume-versions/compare', {
          params: { baseId: baseVersionId, targetId: targetVersionId },
        })
      ).data,
    onSuccess: (res) => {
      setErrorMsg(null);
      setComparison(res.comparison);
    },
    onError: (err: any) => {
      setErrorMsg(err?.response?.data?.message || err.message || 'Version comparison failed.');
    },
  });

  const handleDownload = async (versionId: string, format: 'pdf' | 'docx') => {
    setErrorMsg(null);
    try {
      const response = await api.get(`/profile/resume-versions/${versionId}/export`, {
        params: { format },
        responseType: 'blob',
      });
      const mimeType =
        format === 'pdf'
          ? 'application/pdf'
          : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      const url = window.URL.createObjectURL(new Blob([response.data], { type: mimeType }));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `tailored-resume-${versionId}.${format}`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      qc.invalidateQueries({ queryKey: ['document-history'] });
    } catch (err: any) {
      let msg = err?.response?.data?.message || err.message || 'Resume export download failed.';
      if (err?.response?.data instanceof Blob) {
        try {
          const text = await err.response.data.text();
          const parsed = JSON.parse(text);
          if (parsed?.message) msg = parsed.message;
        } catch {
          // Keep fallback msg
        }
      }
      setErrorMsg(msg);
    }
  };

  const versions: any[] = versionsRes?.versions || [];
  const totalVersionsCount: number = versionsRes?.totalCount ?? versions.length;
  const history: any[] = historyRes?.history || [];

  return (
    <div className="space-y-6 surface-panel bg-slate-900/40 border border-slate-800 rounded-2xl p-6 shadow-sm">
      <div className="border-b border-slate-800 pb-4">
        <h2 className="text-xl font-bold text-adaptive text-white flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-blue-400" /> Resume Studio — ATS Analysis, Tailoring & Export
        </h2>
        <p className="text-sm text-slate-400 mt-1">
          Analyze ATS keyword coverage, detect missing skills, generate fact-grounded job resumes, preview markdown, compare versions, and export PDF/DOCX.
        </p>
      </div>

      {(errorMsg || versionsError) && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-center justify-between gap-2">
          <span>{errorMsg || (versionsError as any)?.message || 'Failed to load resume versions.'}</span>
          {errorMsg && (
            <button type="button" onClick={() => setErrorMsg(null)} className="hover:text-white">
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {statusMsg && (
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs flex items-center justify-between gap-2">
          <span>{statusMsg}</span>
          <button type="button" onClick={() => setStatusMsg(null)} className="hover:text-white">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ATS Analyzer & Tailoring Inputs */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-semibold text-slate-400 mb-1">Target Role Title</label>
          <input
            type="text"
            className="w-full surface-subpanel bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-adaptive text-slate-200 focus:outline-none focus:border-blue-500"
            placeholder="e.g., Full Stack Engineer (MERN)"
            value={jobTitle}
            onChange={(e) => setJobTitle(e.target.value)}
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-400 mb-1">Required Skills (comma separated)</label>
          <input
            type="text"
            className="w-full surface-subpanel bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-adaptive text-slate-200 focus:outline-none focus:border-blue-500"
            placeholder="React, TypeScript, Node.js, MongoDB, Docker"
            value={requiredSkillsText}
            onChange={(e) => setRequiredSkillsText(e.target.value)}
          />
        </div>
        <div className="md:col-span-2">
          <label className="block text-xs font-semibold text-slate-400 mb-1">
            Job Description for ATS Keyword & Missing Skill Analysis
          </label>
          <textarea
            className="w-full surface-subpanel bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-adaptive text-slate-200 focus:outline-none focus:border-blue-500"
            rows={4}
            placeholder="Paste a target job description (minimum 20 characters)..."
            value={jobDescription}
            onChange={(e) => setJobDescription(e.target.value)}
          />
        </div>
        <div className="md:col-span-2 flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn-sm btn-outline border-slate-700 text-adaptive text-slate-200 hover:bg-slate-800 gap-2 text-xs"
            disabled={jobDescription.trim().length < 20 || analyzeMutation.isPending}
            onClick={() => analyzeMutation.mutate()}
          >
            <SearchCheck className="w-4 h-4 text-blue-400" />
            <span>{analyzeMutation.isPending ? 'Analyzing...' : 'Run ATS & Missing Skill Check'}</span>
          </button>
          <button
            type="button"
            className="btn btn-sm bg-blue-600 hover:bg-blue-700 border-0 text-white gap-2 text-xs"
            disabled={jobDescription.trim().length < 20 || tailorMutation.isPending}
            onClick={() => tailorMutation.mutate()}
          >
            <FileCheck2 className="w-4 h-4" />
            <span>{tailorMutation.isPending ? 'Generating...' : 'Generate Fact-Grounded Resume Version'}</span>
          </button>
        </div>
      </div>

      {analysisResult && (
        <div className="surface-subpanel bg-slate-950/60 rounded-xl p-4 space-y-3 border border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold text-sm text-adaptive text-white">
              ATS Score: <span className="text-blue-400 font-mono">{analysisResult.atsScore}/100</span> • Keyword Match:{' '}
              <span className="font-mono">{analysisResult.keywordMatchRate}%</span>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div>
              <div className="font-semibold text-emerald-400 mb-1">
                Matched Keywords ({analysisResult.matchedKeywords?.length || 0})
              </div>
              <div className="flex flex-wrap gap-1">
                {(analysisResult.matchedKeywords || []).map((k: string) => (
                  <span key={k} className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-mono text-[10px]">
                    {k}
                  </span>
                ))}
              </div>
            </div>
            <div>
              <div className="font-semibold text-amber-400 mb-1">
                Missing Keywords / Skills ({analysisResult.missingKeywords?.length || 0})
              </div>
              <div className="flex flex-wrap gap-1">
                {(analysisResult.missingKeywords || []).map((k: string) => (
                  <span key={k} className="px-2 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20 font-mono text-[10px]">
                    {k}
                  </span>
                ))}
              </div>
            </div>
          </div>
          {analysisResult.recommendations?.length > 0 && (
            <ul className="list-disc list-inside text-xs text-slate-400 space-y-1">
              {analysisResult.recommendations.map((rec: string, i: number) => (
                <li key={i}>{rec}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tailorGuard && (
        <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/25 text-blue-300 text-xs">
          Hallucination Guard:{' '}
          {tailorGuard.factGrounded
            ? '100% grounded in verified facts'
            : `Blocked unverified claims: ${tailorGuard.blockedClaims.join(', ')}`}
        </div>
      )}

      {/* Live Preview Panel */}
      {previewVersion && (
        <div className="surface-subpanel bg-slate-950/80 border border-blue-500/30 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
            <div>
              <div className="font-bold text-sm text-adaptive text-white">
                Preview: {previewVersion.tailoredHeadline}
              </div>
              <div className="text-[11px] text-slate-400">
                ATS: {previewVersion.atsScore ?? 'N/A'}/100 • Quality: {previewVersion.qualityScore ?? 'N/A'}/100 •{' '}
                {previewVersion.highlightedSkills?.length || 0} highlighted skills
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="btn btn-xs bg-blue-600 hover:bg-blue-700 border-0 text-white gap-1"
                onClick={() => handleDownload(previewVersion._id, 'pdf')}
              >
                <Download className="w-3.5 h-3.5" /> PDF
              </button>
              <button
                type="button"
                className="btn btn-xs btn-outline border-slate-700 text-adaptive text-slate-200 gap-1"
                onClick={() => handleDownload(previewVersion._id, 'docx')}
              >
                <Download className="w-3.5 h-3.5" /> DOCX
              </button>
              <button
                type="button"
                onClick={() => setPreviewVersion(null)}
                className="p-1 text-slate-400 hover:text-white"
                aria-label="Close preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <pre className="text-xs font-mono text-adaptive text-slate-300 whitespace-pre-wrap leading-relaxed max-h-80 overflow-y-auto">
            {previewVersion.formattedMarkdownContent}
          </pre>
        </div>
      )}

      {/* Resume Versions & Side-by-Side Compare */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-sm text-adaptive text-white">
            Tailored Resume Versions (showing {versions.length} of {totalVersionsCount})
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                className="surface-subpanel bg-slate-950 border border-slate-800 rounded-lg pl-8 pr-2.5 py-1 text-xs text-adaptive text-slate-200 focus:outline-none focus:border-blue-500"
                placeholder="Search versions..."
                value={versionSearch}
                onChange={(e) => setVersionSearch(e.target.value)}
              />
            </div>
            {versions.length >= 2 && (
              <>
                <select
                  className="select select-bordered select-xs surface-subpanel bg-slate-950 border-slate-800 text-adaptive text-slate-200"
                  value={baseVersionId}
                  onChange={(e) => setBaseVersionId(e.target.value)}
                >
                  <option value="">Base version...</option>
                  {versions.map((v) => (
                    <option key={v._id} value={v._id}>
                      {v.jobId?.title || v.tailoredHeadline} ({v.atsScore ?? '-'}%)
                    </option>
                  ))}
                </select>
                <select
                  className="select select-bordered select-xs surface-subpanel bg-slate-950 border-slate-800 text-adaptive text-slate-200"
                  value={targetVersionId}
                  onChange={(e) => setTargetVersionId(e.target.value)}
                >
                  <option value="">Target version...</option>
                  {versions.map((v) => (
                    <option key={v._id} value={v._id}>
                      {v.jobId?.title || v.tailoredHeadline} ({v.atsScore ?? '-'}%)
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-xs btn-outline border-slate-700 text-adaptive text-slate-200 gap-1"
                  disabled={!baseVersionId || !targetVersionId || baseVersionId === targetVersionId}
                  onClick={() => compareMutation.mutate()}
                >
                  <GitCompare className="w-3.5 h-3.5" /> Compare
                </button>
              </>
            )}
          </div>
        </div>

        {comparison && (
          <div className="surface-subpanel bg-slate-950/60 rounded-xl p-3 text-xs space-y-1 border border-slate-800 text-slate-300">
            <div className="font-semibold text-adaptive text-white">
              Version Comparison: ATS Score Delta{' '}
              {comparison.atsScoreDelta >= 0 ? `+${comparison.atsScoreDelta}` : comparison.atsScoreDelta} | Quality Delta{' '}
              {comparison.qualityScoreDelta >= 0 ? `+${comparison.qualityScoreDelta}` : comparison.qualityScoreDelta}
            </div>
            <div>Added Skills: {comparison.addedSkills.join(', ') || 'None'}</div>
            <div>Removed Skills: {comparison.removedSkills.join(', ') || 'None'}</div>
            <div>Resolved Missing Keywords: {comparison.resolvedMissingKeywords.join(', ') || 'None'}</div>
          </div>
        )}

        <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
          {versions.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">No tailored resume versions match your search.</p>
          ) : (
            versions.map((v) => (
              <div
                key={v._id}
                className="surface-subpanel bg-slate-950/50 border border-slate-800 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-sm text-adaptive text-white truncate">
                    {v.jobId?.title ? `${v.jobId.title} — ${v.jobId.company || ''}` : v.tailoredHeadline}
                  </div>
                  <div className="text-xs text-slate-400">
                    ATS: {v.atsScore ?? 'N/A'}/100 • Quality: {v.qualityScore ?? 'N/A'}/100 •{' '}
                    {v.isFactuallyAccurate ? 'Fact-Verified' : 'Needs Review'} •{' '}
                    {new Date(v.createdAt).toLocaleDateString()}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    className="btn btn-xs btn-outline border-slate-700 text-adaptive text-slate-200 gap-1"
                    onClick={() => setPreviewVersion(v)}
                  >
                    <Eye className="w-3.5 h-3.5" /> Preview
                  </button>
                  <button
                    type="button"
                    className="btn btn-xs btn-outline border-slate-700 text-adaptive text-slate-200 gap-1"
                    onClick={() => handleDownload(v._id, 'pdf')}
                  >
                    <Download className="w-3.5 h-3.5" /> PDF
                  </button>
                  <button
                    type="button"
                    className="btn btn-xs btn-outline border-slate-700 text-adaptive text-slate-200 gap-1"
                    onClick={() => handleDownload(v._id, 'docx')}
                  >
                    <Download className="w-3.5 h-3.5" /> DOCX
                  </button>
                  <button
                    type="button"
                    className="btn btn-xs btn-ghost text-rose-400 hover:bg-rose-500/10"
                    disabled={deleteMutation.isPending}
                    onClick={() => deleteMutation.mutate(v._id)}
                    aria-label="Delete resume version"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {history.length > 0 && (
        <div className="border-t border-slate-800 pt-3">
          <div className="text-xs font-semibold text-slate-400 mb-2">Document Generation History</div>
          <div className="space-y-1 max-h-40 overflow-y-auto text-xs">
            {history.slice(0, 8).map((item) => (
              <div key={item._id} className="flex justify-between text-slate-400">
                <span>
                  [{item.documentType}] {item.title}
                </span>
                <span>{new Date(item.createdAt).toLocaleDateString()}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <ResumeExperimentsSection versions={versions} />
    </div>
  );
};

function ResumeExperimentsSection({ versions }: { versions: any[] }) {
  const qc = useQueryClient();
  const [expName, setExpName] = useState('');
  const [cohort, setCohort] = useState('Full Stack Developer');
  const [varA, setVarA] = useState('');
  const [varB, setVarB] = useState('');
  const [expError, setExpError] = useState<string | null>(null);

  const { data: expRes } = useQuery({
    queryKey: ['resume-experiments'],
    queryFn: async () => (await api.get('/profile/resume-experiments')).data,
  });

  const createExp = useMutation({
    mutationFn: async () =>
      (
        await api.post('/profile/resume-experiments', {
          name: expName,
          targetRoleCohort: cohort,
          variantAVersionId: varA,
          variantBVersionId: varB,
        })
      ).data,
    onSuccess: () => {
      setExpError(null);
      setExpName('');
      qc.invalidateQueries({ queryKey: ['resume-experiments'] });
    },
    onError: (err: any) => setExpError(err?.response?.data?.message || err.message),
  });

  const statusMut = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: 'active' | 'paused' | 'ended' }) =>
      (await api.patch(`/profile/resume-experiments/${id}/status`, { status })).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['resume-experiments'] }),
  });

  const experiments: any[] = expRes?.experiments || [];

  return (
    <div className="border-t border-slate-800 pt-4 space-y-3">
      <div className="text-xs font-bold text-white">Resume A/B Experiments (Opt-In, Reversible, No Auto-Promote)</div>
      {expError && <div className="text-xs text-rose-400">{expError}</div>}
      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 text-xs">
        <input
          type="text"
          placeholder="Experiment Name"
          value={expName}
          onChange={(e) => setExpName(e.target.value)}
          className="input input-bordered input-xs bg-slate-950 border-slate-800 text-slate-200"
        />
        <input
          type="text"
          placeholder="Target Role Cohort"
          value={cohort}
          onChange={(e) => setCohort(e.target.value)}
          className="input input-bordered input-xs bg-slate-950 border-slate-800 text-slate-200"
        />
        <select
          value={varA}
          onChange={(e) => setVarA(e.target.value)}
          className="select select-bordered select-xs bg-slate-950 border-slate-800 text-slate-200"
        >
          <option value="">Variant A (Fact-Checked)</option>
          {versions.map((v) => (
            <option key={v._id} value={v._id}>{v.tailoredHeadline || v._id}</option>
          ))}
        </select>
        <select
          value={varB}
          onChange={(e) => setVarB(e.target.value)}
          className="select select-bordered select-xs bg-slate-950 border-slate-800 text-slate-200"
        >
          <option value="">Variant B (Fact-Checked)</option>
          {versions.map((v) => (
            <option key={v._id} value={v._id}>{v.tailoredHeadline || v._id}</option>
          ))}
        </select>
        <button
          type="button"
          disabled={!expName.trim() || !varA || !varB || createExp.isPending}
          onClick={() => createExp.mutate()}
          className="btn btn-xs btn-primary"
        >
          Start A/B Test
        </button>
      </div>

      {experiments.map((item) => (
        <div key={item.experiment._id} className="p-3 rounded-xl bg-slate-950/60 border border-slate-800 text-xs space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-white">
              {item.experiment.name} ({item.experiment.targetRoleCohort}) — {item.experiment.status}
            </span>
            <div className="flex gap-1.5">
              {item.experiment.status === 'active' && (
                <button type="button" onClick={() => statusMut.mutate({ id: item.experiment._id, status: 'paused' })} className="btn btn-xs btn-outline">
                  Pause
                </button>
              )}
              {item.experiment.status === 'paused' && (
                <button type="button" onClick={() => statusMut.mutate({ id: item.experiment._id, status: 'active' })} className="btn btn-xs btn-outline">
                  Resume
                </button>
              )}
              {item.experiment.status !== 'ended' && (
                <button type="button" onClick={() => statusMut.mutate({ id: item.experiment._id, status: 'ended' })} className="btn btn-xs btn-outline btn-error">
                  End
                </button>
              )}
            </div>
          </div>
          <div className="flex gap-4 text-slate-300 font-mono text-[11px]">
            <span>A: {item.variantA.assigned} apps ({item.variantA.replyRate ?? '—'}% reply)</span>
            <span>B: {item.variantB.assigned} apps ({item.variantB.replyRate ?? '—'}% reply)</span>
          </div>
          <p className="text-[11px] text-amber-300">{item.uncertaintyNote}</p>
          <p className="text-[11px] text-slate-400">{item.confoundingNote}</p>
        </div>
      ))}
    </div>
  );
}
