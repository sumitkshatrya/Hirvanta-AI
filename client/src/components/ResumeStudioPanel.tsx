import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileCheck2, GitCompare, SearchCheck, Sparkles } from 'lucide-react';
import { api } from '../lib/api';

export const ResumeStudioPanel: React.FC = () => {
  const qc = useQueryClient();
  const [jobTitle, setJobTitle] = useState('');
  const [jobDescription, setJobDescription] = useState('');
  const [requiredSkillsText, setRequiredSkillsText] = useState('');
  const [analysisResult, setAnalysisResult] = useState<any>(null);
  const [tailorGuard, setTailorGuard] = useState<any>(null);
  const [baseVersionId, setBaseVersionId] = useState('');
  const [targetVersionId, setTargetVersionId] = useState('');
  const [comparison, setComparison] = useState<any>(null);

  const { data: versionsRes } = useQuery({
    queryKey: ['resume-versions'],
    queryFn: async () => (await api.get('/profile/resume-versions')).data,
  });

  const { data: historyRes } = useQuery({
    queryKey: ['document-history'],
    queryFn: async () => (await api.get('/profile/documents/history')).data,
  });

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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
      qc.invalidateQueries({ queryKey: ['resume-versions'] });
      qc.invalidateQueries({ queryKey: ['document-history'] });
    },
    onError: (err: any) => {
      setErrorMsg(err?.response?.data?.message || err.message || 'Resume tailoring failed.');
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
      const url = window.URL.createObjectURL(new Blob([response.data]));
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
  const history: any[] = historyRes?.history || [];

  return (
    <div className="space-y-6 bg-base-100 border border-base-300 rounded-2xl p-6 shadow-sm">
      <div className="border-b border-base-200 pb-4">
        <h2 className="text-xl font-bold flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-primary" /> Resume Studio — ATS Analysis, Tailoring & Export
        </h2>
        <p className="text-sm text-base-content/70">
          Analyze ATS keyword coverage, detect missing skills, generate fact-grounded job resumes, compare versions, and export PDF/DOCX.
        </p>
      </div>

      {errorMsg && (
        <div className="alert alert-error text-xs py-2 px-3 rounded-lg">
          <span>{errorMsg}</span>
        </div>
      )}

      {/* ATS Analyzer & Tailoring Inputs */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="form-control">
          <label className="label text-xs font-semibold">Target Role Title</label>
          <input
            type="text"
            className="input input-bordered input-sm"
            placeholder="e.g., Full Stack Engineer (MERN)"
            value={jobTitle}
            onChange={(e) => setJobTitle(e.target.value)}
          />
        </div>
        <div className="form-control">
          <label className="label text-xs font-semibold">Required Skills (comma separated)</label>
          <input
            type="text"
            className="input input-bordered input-sm"
            placeholder="React, TypeScript, Node.js, MongoDB, Docker"
            value={requiredSkillsText}
            onChange={(e) => setRequiredSkillsText(e.target.value)}
          />
        </div>
        <div className="form-control md:col-span-2">
          <label className="label text-xs font-semibold">Job Description for ATS Keyword & Missing Skill Analysis</label>
          <textarea
            className="textarea textarea-bordered textarea-sm"
            rows={4}
            placeholder="Paste a target job description (minimum 20 characters)..."
            value={jobDescription}
            onChange={(e) => setJobDescription(e.target.value)}
          />
        </div>
        <div className="md:col-span-2 flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn-sm btn-outline gap-2"
            disabled={jobDescription.trim().length < 20 || analyzeMutation.isPending}
            onClick={() => analyzeMutation.mutate()}
          >
            <SearchCheck className="w-4 h-4" /> Run ATS & Missing Skill Check
          </button>
          <button
            type="button"
            className="btn btn-sm btn-primary gap-2"
            disabled={jobDescription.trim().length < 20 || tailorMutation.isPending}
            onClick={() => tailorMutation.mutate()}
          >
            <FileCheck2 className="w-4 h-4" /> Generate Fact-Grounded Resume Version
          </button>
        </div>
      </div>

      {analysisResult && (
        <div className="bg-base-200/40 rounded-xl p-4 space-y-3 border border-base-300">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold text-base">
              ATS Score: <span className="text-primary">{analysisResult.atsScore}/100</span> • Keyword Match:{' '}
              {analysisResult.keywordMatchRate}%
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div>
              <div className="font-semibold text-success mb-1">
                Matched Keywords ({analysisResult.matchedKeywords?.length || 0})
              </div>
              <div className="flex flex-wrap gap-1">
                {(analysisResult.matchedKeywords || []).map((k: string) => (
                  <span key={k} className="badge badge-success badge-outline badge-xs">
                    {k}
                  </span>
                ))}
              </div>
            </div>
            <div>
              <div className="font-semibold text-warning mb-1">
                Missing Keywords / Skills ({analysisResult.missingKeywords?.length || 0})
              </div>
              <div className="flex flex-wrap gap-1">
                {(analysisResult.missingKeywords || []).map((k: string) => (
                  <span key={k} className="badge badge-warning badge-outline badge-xs">
                    {k}
                  </span>
                ))}
              </div>
            </div>
          </div>
          {analysisResult.recommendations?.length > 0 && (
            <ul className="list-disc list-inside text-xs text-base-content/80 space-y-1">
              {analysisResult.recommendations.map((rec: string, i: number) => (
                <li key={i}>{rec}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tailorGuard && (
        <div className="alert alert-info py-2 text-xs">
          <span>
            Hallucination Guard: {tailorGuard.factGrounded ? '100% grounded in verified facts' : `Blocked unverified claims: ${tailorGuard.blockedClaims.join(', ')}`}
          </span>
        </div>
      )}

      {/* Resume Versions & Side-by-Side Compare */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-sm">Tailored Resume Versions ({versions.length})</h3>
          {versions.length >= 2 && (
            <div className="flex flex-wrap items-center gap-2">
              <select
                className="select select-bordered select-xs"
                value={baseVersionId}
                onChange={(e) => setBaseVersionId(e.target.value)}
              >
                <option value="">Base version...</option>
                {versions.map((v) => (
                  <option key={v._id} value={v._id}>
                    {v.tailoredHeadline} ({v.atsScore ?? '-'}%)
                  </option>
                ))}
              </select>
              <select
                className="select select-bordered select-xs"
                value={targetVersionId}
                onChange={(e) => setTargetVersionId(e.target.value)}
              >
                <option value="">Target version...</option>
                {versions.map((v) => (
                  <option key={v._id} value={v._id}>
                    {v.tailoredHeadline} ({v.atsScore ?? '-'}%)
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-xs btn-outline gap-1"
                disabled={!baseVersionId || !targetVersionId || baseVersionId === targetVersionId}
                onClick={() => compareMutation.mutate()}
              >
                <GitCompare className="w-3.5 h-3.5" /> Compare
              </button>
            </div>
          )}
        </div>

        {comparison && (
          <div className="bg-base-200/50 rounded-xl p-3 text-xs space-y-1 border border-base-300">
            <div className="font-semibold">
              Version Comparison: ATS Score Delta {comparison.atsScoreDelta >= 0 ? `+${comparison.atsScoreDelta}` : comparison.atsScoreDelta} | Quality Delta{' '}
              {comparison.qualityScoreDelta >= 0 ? `+${comparison.qualityScoreDelta}` : comparison.qualityScoreDelta}
            </div>
            <div>Added Skills: {comparison.addedSkills.join(', ') || 'None'}</div>
            <div>Removed Skills: {comparison.removedSkills.join(', ') || 'None'}</div>
            <div>Resolved Missing Keywords: {comparison.resolvedMissingKeywords.join(', ') || 'None'}</div>
          </div>
        )}

        <div className="space-y-2">
          {versions.map((v) => (
            <div key={v._id} className="border border-base-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-sm">{v.tailoredHeadline}</div>
                <div className="text-xs text-base-content/70">
                  ATS: {v.atsScore ?? 'N/A'}/100 • Quality: {v.qualityScore ?? 'N/A'}/100 •{' '}
                  {v.isFactuallyAccurate ? 'Fact-Verified' : 'Needs Review'}
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn btn-xs btn-outline gap-1"
                  onClick={() => handleDownload(v._id, 'pdf')}
                >
                  <Download className="w-3.5 h-3.5" /> PDF
                </button>
                <button
                  type="button"
                  className="btn btn-xs btn-outline gap-1"
                  onClick={() => handleDownload(v._id, 'docx')}
                >
                  <Download className="w-3.5 h-3.5" /> DOCX
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {history.length > 0 && (
        <div className="border-t border-base-200 pt-3">
          <div className="text-xs font-semibold text-base-content/60 mb-2">Document Generation History</div>
          <div className="space-y-1 max-h-40 overflow-y-auto text-xs">
            {history.slice(0, 8).map((item) => (
              <div key={item._id} className="flex justify-between text-base-content/80">
                <span>
                  [{item.documentType}] {item.title}
                </span>
                <span>{new Date(item.createdAt).toLocaleDateString()}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
