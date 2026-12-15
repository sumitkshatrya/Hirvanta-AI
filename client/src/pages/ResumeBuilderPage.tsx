import React, { useEffect, useState } from 'react';
import { FileEdit, Sparkles, Copy, Check, Download, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api';

export const ResumeBuilderPage: React.FC = () => {
  const [jobs, setJobs] = useState<any[]>([]);
  const [versions, setVersions] = useState<any[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string>('');
  const [tailoring, setTailoring] = useState(false);
  const [generatedApp, setGeneratedApp] = useState<any>(null);
  const [activeVersion, setActiveVersion] = useState<any>(null);
  const [copied, setCopied] = useState(false);
  const [downloadingFormat, setDownloadingFormat] = useState<string | null>(null);

  const loadData = async () => {
    try {
      const [jobsRes, resumesRes] = await Promise.allSettled([
        api.get('/jobs'),
        api.get('/profile/resumes'),
      ]);
      if (jobsRes.status === 'fulfilled') {
        const list = jobsRes.value.data.jobs || [];
        setJobs(list);
        if (list.length > 0 && !selectedJobId) setSelectedJobId(list[0]._id);
      }
      if (resumesRes.status === 'fulfilled') {
        const vers = resumesRes.value.data.versions || [];
        setVersions(vers);
        if (vers.length > 0 && !activeVersion) setActiveVersion(vers[0]);
      }
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleGenerateTailored = async () => {
    if (!selectedJobId) return;
    setTailoring(true);
    try {
      const res = await api.post('/applications/generate', { jobId: selectedJobId });
      setGeneratedApp(res.data.application);
      const resumesRes = await api.get('/profile/resumes');
      const vers = resumesRes.data.versions || [];
      setVersions(vers);
      const matchedVer = vers.find((v: any) => v._id === res.data.application?.tailoredResumeId) || vers[0];
      if (matchedVer) setActiveVersion(matchedVer);
    } catch (err: any) {
      alert(`Tailoring notice: ${err.response?.data?.message || err.message}`);
    } finally {
      setTailoring(false);
    }
  };

  const handleDownload = async (versionId: string, format: 'pdf' | 'docx') => {
    setDownloadingFormat(format);
    try {
      const res = await api.get(`/profile/resume-versions/${versionId}/download`, {
        params: { format },
        responseType: 'blob',
      });
      const blob = new Blob([res.data], {
        type:
          format === 'pdf'
            ? 'application/pdf'
            : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `tailored-resume-${versionId}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err: any) {
      let msg = err.message;
      if (err.response?.data instanceof Blob) {
        try {
          const text = await err.response.data.text();
          const parsed = JSON.parse(text);
          if (parsed?.message) msg = parsed.message;
        } catch {
          // Keep fallback message
        }
      } else if (err.response?.data?.message) {
        msg = err.response.data.message;
      }
      alert(`Download error: ${msg}`);
    } finally {
      setDownloadingFormat(null);
    }
  };

  const markdownContent =
    activeVersion?.formattedMarkdownContent || generatedApp?.tailoredResumeContent || '';

  const handleCopy = () => {
    if (markdownContent) {
      navigator.clipboard.writeText(markdownContent);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto">
      <div>
        <h2 className="text-xl font-bold text-adaptive text-white tracking-tight flex items-center gap-2">
          <span>AI Resume Builder & ATS Intelligence</span>
          <span className="text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/25 inline-flex items-center gap-1">
            <ShieldCheck className="w-3 h-3" />
            Verified Facts Only
          </span>
        </h2>
        <p className="text-xs text-slate-400 mt-1">
          Reorders and highlights your verified skills and experience for a target posting, analyzes ATS keyword coverage, and exports professional PDF & DOCX documents.
        </p>
      </div>

      {/* Job Selector */}
      <div className="p-5 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="flex-1">
          <label className="block text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
            Target Job Posting
          </label>
          <select
            value={selectedJobId}
            onChange={(e) => setSelectedJobId(e.target.value)}
            className="w-full h-10 surface-subpanel bg-slate-950 border border-slate-800 rounded-lg px-3.5 text-xs text-adaptive text-slate-200 focus:outline-none focus:border-blue-500"
          >
            {jobs.map((job) => (
              <option key={job._id} value={job._id}>
                {job.title} — {job.company} ({job.location})
              </option>
            ))}
          </select>
        </div>

        <button
          onClick={handleGenerateTailored}
          disabled={tailoring || !selectedJobId}
          className="h-10 px-5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-60"
        >
          <Sparkles className={`w-4 h-4 ${tailoring ? 'animate-spin' : ''}`} />
          <span>{tailoring ? 'Generating...' : 'Generate Tailored Version'}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left: ATS Analysis & Version History */}
        <div className="space-y-4">
          {activeVersion && (
            <div className="p-5 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                ATS & Quality Analysis
              </h3>
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80">
                  <span className="text-[10px] text-slate-500 block">ATS Keyword Fit</span>
                  <span className="text-xl font-bold text-blue-400 font-mono">
                    {activeVersion.atsScore ?? 0}%
                  </span>
                </div>
                <div className="p-3 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80">
                  <span className="text-[10px] text-slate-500 block">Quality Score</span>
                  <span className="text-xl font-bold text-emerald-400 font-mono">
                    {activeVersion.qualityScore ?? 0}%
                  </span>
                </div>
              </div>

              {activeVersion.matchedKeywords?.length > 0 && (
                <div className="space-y-1.5">
                  <span className="text-[11px] font-semibold text-emerald-400">Matched Keywords</span>
                  <div className="flex flex-wrap gap-1">
                    {activeVersion.matchedKeywords.map((kw: string, i: number) => (
                      <span key={i} className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 font-mono">
                        {kw}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {activeVersion.missingKeywords?.length > 0 && (
                <div className="space-y-1.5">
                  <span className="text-[11px] font-semibold text-amber-400">Missing JD Keywords (Unverified)</span>
                  <div className="flex flex-wrap gap-1">
                    {activeVersion.missingKeywords.map((kw: string, i: number) => (
                      <span key={i} className="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-400 font-mono">
                        {kw}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Version History */}
          <div className="p-5 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Saved Tailored Versions ({versions.length})
            </h3>
            {versions.length === 0 ? (
              <p className="text-xs text-slate-500">No tailored versions created yet.</p>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {versions.map((v) => (
                  <button
                    key={v._id}
                    type="button"
                    onClick={() => setActiveVersion(v)}
                    className={`w-full text-left p-3 rounded-xl border text-xs transition-colors ${
                      activeVersion?._id === v._id
                        ? 'bg-blue-600/10 border-blue-500/30 text-blue-300'
                        : 'surface-subpanel bg-slate-950/50 border-slate-800/80 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div className="font-semibold truncate">{v.jobId?.title || v.tailoredHeadline}</div>
                    <div className="text-[11px] text-slate-500 flex justify-between mt-0.5">
                      <span>{v.jobId?.company || 'Custom'}</span>
                      <span className="font-mono">{v.atsScore ?? '—'}% ATS</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Document Preview + PDF/DOCX Export */}
        <div className="lg:col-span-2 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Tailored Resume Preview
            </h3>
            {activeVersion && (
              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleDownload(activeVersion._id, 'pdf')}
                  disabled={downloadingFormat === 'pdf'}
                  className="h-8 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{downloadingFormat === 'pdf' ? 'Exporting...' : 'Download PDF'}</span>
                </button>
                <button
                  onClick={() => handleDownload(activeVersion._id, 'docx')}
                  disabled={downloadingFormat === 'docx'}
                  className="h-8 px-3 rounded-lg border border-slate-700 hover:bg-slate-800/60 text-xs font-semibold text-adaptive text-slate-200 inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{downloadingFormat === 'docx' ? 'Exporting...' : 'Download DOCX'}</span>
                </button>
                <button
                  onClick={handleCopy}
                  className="h-8 px-3 rounded-lg border border-slate-700 hover:bg-slate-800/60 text-xs text-adaptive text-slate-300 inline-flex items-center gap-1.5"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy MD'}</span>
                </button>
              </div>
            )}
          </div>

          <div className="p-6 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 font-mono text-xs text-adaptive text-slate-300 whitespace-pre-wrap leading-relaxed min-h-[440px]">
            {markdownContent ? (
              markdownContent
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-slate-500 pt-20">
                <FileEdit className="w-8 h-8 mb-2 opacity-50" />
                <p>Select a job above and click &quot;Generate Tailored Version&quot; to build PDF & DOCX variants.</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
