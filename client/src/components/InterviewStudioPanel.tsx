import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Award, Mic, Play, Send, Sparkles } from 'lucide-react';
import { api } from '../lib/api';

export const InterviewStudioPanel: React.FC = () => {
  const qc = useQueryClient();
  const [targetRole, setTargetRole] = useState('MERN Stack Developer');
  const [companyName, setCompanyName] = useState('');
  const [roundType, setRoundType] = useState<'technical' | 'hr' | 'behavioral' | 'mixed' | 'resume_based' | 'system_design'>('technical');
  const [language, setLanguage] = useState<'en' | 'hinglish'>('en');
  const [activeSession, setActiveSession] = useState<any>(null);
  const [answerDrafts, setAnswerDrafts] = useState<Record<string, string>>({});
  const [listeningId, setListeningId] = useState<string | null>(null);

  const { data: sessionsRes } = useQuery({
    queryKey: ['interview-studio-sessions'],
    queryFn: async () => (await api.get('/career-studio/interviews')).data,
  });

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const startMutation = useMutation({
    mutationFn: async () =>
      (
        await api.post('/career-studio/interviews/start', {
          targetRole,
          companyName: companyName || undefined,
          roundType,
          language,
        })
      ).data,
    onSuccess: (res) => {
      setErrorMsg(null);
      setActiveSession(res.session);
      qc.invalidateQueries({ queryKey: ['interview-studio-sessions'] });
    },
    onError: (err: any) => {
      setErrorMsg(err?.response?.data?.message || err.message || 'Could not start interview session.');
    },
  });

  const answerMutation = useMutation({
    mutationFn: async ({
      sessionId,
      questionId,
      answer,
      inputMode,
    }: {
      sessionId: string;
      questionId: string;
      answer: string;
      inputMode: 'text' | 'voice';
    }) =>
      (
        await api.post(`/career-studio/interviews/${sessionId}/answer`, {
          questionId,
          answer,
          inputMode,
          idempotencyKey: `${sessionId}:${questionId}:${answer.length}`,
        })
      ).data,
    onSuccess: (res) => {
      setErrorMsg(null);
      setActiveSession(res.session);
      qc.invalidateQueries({ queryKey: ['interview-studio-sessions'] });
    },
    onError: (err: any) => {
      setErrorMsg(err?.response?.data?.message || err.message || 'Could not submit answer.');
    },
  });

  const skipMutation = useMutation({
    mutationFn: async ({ sessionId, questionId }: { sessionId: string; questionId: string }) =>
      (await api.post(`/career-studio/interviews/${sessionId}/skip`, { questionId })).data,
    onSuccess: (res) => {
      setActiveSession(res.session);
      qc.invalidateQueries({ queryKey: ['interview-studio-sessions'] });
    },
  });

  const pauseResumeMutation = useMutation({
    mutationFn: async ({ sessionId, pause }: { sessionId: string; pause: boolean }) =>
      (await api.post(`/career-studio/interviews/${sessionId}/${pause ? 'pause' : 'resume'}`)).data,
    onSuccess: (res) => {
      setActiveSession(res.session);
      qc.invalidateQueries({ queryKey: ['interview-studio-sessions'] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (sessionId: string) =>
      (await api.delete(`/career-studio/interviews/${sessionId}`)).data,
    onSuccess: () => {
      setActiveSession(null);
      qc.invalidateQueries({ queryKey: ['interview-studio-sessions'] });
    },
  });

  const startVoiceCapture = (questionId: string) => {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) return;
    const rec = new SpeechRec();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    setListeningId(questionId);
    rec.onresult = (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      setAnswerDrafts((prev) => ({
        ...prev,
        [questionId]: `${prev[questionId] ? `${prev[questionId]} ` : ''}${transcript}`.trim(),
      }));
    };
    rec.onend = () => setListeningId(null);
    rec.onerror = () => setListeningId(null);
    rec.start();
  };

  const sessions: any[] = sessionsRes?.sessions || [];

  return (
    <div className="space-y-6 surface-panel bg-slate-900 border border-slate-800 rounded-2xl p-6 mt-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <h2 className="text-lg font-bold text-adaptive text-white flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-blue-400" /> AI Interview Studio — Mock Rounds & Scoring
          </h2>
          <p className="text-xs text-slate-400">
            Practice HR, technical, resume-based, and system design interviews with text or browser voice capture and communication scoring.
          </p>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
        <input
          type="text"
          className="input input-bordered input-sm surface-subpanel bg-slate-950 border-slate-800 text-adaptive text-slate-200"
          placeholder="Target Role"
          value={targetRole}
          onChange={(e) => setTargetRole(e.target.value)}
        />
        <input
          type="text"
          className="input input-bordered input-sm surface-subpanel bg-slate-950 border-slate-800 text-adaptive text-slate-200"
          placeholder="Company (optional)"
          value={companyName}
          onChange={(e) => setCompanyName(e.target.value)}
        />
        <select
          className="select select-bordered select-sm surface-subpanel bg-slate-950 border-slate-800 text-adaptive text-slate-200"
          value={roundType}
          onChange={(e) => setRoundType(e.target.value as any)}
        >
          <option value="technical">Technical Round</option>
          <option value="behavioral">Behavioral (STAR)</option>
          <option value="mixed">Mixed Adaptive</option>
          <option value="resume_based">Resume Deep-Dive</option>
          <option value="hr">HR Screening</option>
          <option value="system_design">System Design</option>
        </select>
        <select
          className="select select-bordered select-sm surface-subpanel bg-slate-950 border-slate-800 text-adaptive text-slate-200"
          value={language}
          onChange={(e) => setLanguage(e.target.value as 'en' | 'hinglish')}
        >
          <option value="en">English</option>
          <option value="hinglish">Hinglish</option>
        </select>
        <button
          type="button"
          className="btn btn-primary btn-sm gap-2"
          disabled={!targetRole.trim() || startMutation.isPending}
          onClick={() => startMutation.mutate()}
        >
          <Play className="w-4 h-4" /> Start Mock Session
        </button>
      </div>

      {activeSession && (
        <div className="space-y-4 surface-subpanel bg-slate-950/70 border border-slate-800 rounded-xl p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-semibold text-adaptive text-white">
              {activeSession.targetRole} {activeSession.companyName ? `@ ${activeSession.companyName}` : ''} ({activeSession.roundType})
            </div>
            <div className="flex flex-wrap gap-2 text-xs items-center">
              <span className="badge badge-primary badge-outline">Overall: {activeSession.overallScore}/100</span>
              <span className="badge badge-info badge-outline">Comm: {activeSession.communicationScore}/100</span>
              <span className="badge badge-success badge-outline">Tech: {activeSession.technicalScore}/100</span>
              {activeSession.status !== 'completed' && (
                <button
                  type="button"
                  onClick={() =>
                    pauseResumeMutation.mutate({
                      sessionId: activeSession._id,
                      pause: activeSession.status !== 'paused',
                    })
                  }
                  className="btn btn-xs btn-outline"
                >
                  {activeSession.status === 'paused' ? 'Resume' : 'Pause'}
                </button>
              )}
              <button
                type="button"
                onClick={() => deleteMutation.mutate(activeSession._id)}
                className="btn btn-xs btn-outline btn-error"
              >
                Delete Transcript
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {(activeSession.questions || []).map((q: any, idx: number) => (
              <div key={q.questionId} className="p-3 rounded-xl surface-panel bg-slate-900 border border-slate-800 space-y-2">
                <div className="flex justify-between gap-2">
                  <div className="text-sm font-medium text-adaptive text-slate-100">
                    Q{idx + 1}. {q.question}
                  </div>
                  <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 text-[10px] font-mono uppercase shrink-0">
                    {q.focusArea}
                  </span>
                </div>

                {q.skipped ? (
                  <div className="text-xs text-slate-500 italic">Question skipped.</div>
                ) : q.userAnswer ? (
                  <div className="text-xs space-y-1.5 surface-subpanel bg-slate-950 p-3 rounded-lg border border-slate-800">
                    <div className="text-slate-300">
                      <span className="font-semibold text-slate-400">Your Answer:</span> {q.userAnswer}
                    </div>
                    {q.rubric && (
                      <div className="flex flex-wrap gap-2 text-[11px] font-mono text-blue-300">
                        <span>Relevance: {q.rubric.relevance}/100</span>
                        <span>Structure: {q.rubric.structure}/100</span>
                        <span>Specificity: {q.rubric.specificity}/100</span>
                        <span>Accuracy: {q.rubric.accuracy !== null ? `${q.rubric.accuracy}/100` : 'N/A'}</span>
                      </div>
                    )}
                    {q.citedExcerpts?.length > 0 && (
                      <div className="text-slate-400">
                        <span className="font-semibold">Cited:</span> &ldquo;{q.citedExcerpts[0]}&rdquo;
                      </div>
                    )}
                    <div className="text-emerald-300">{q.feedback}</div>
                    {q.groundedSampleResponse && (
                      <div className="text-slate-300 bg-slate-900/70 p-2 rounded border border-slate-800">
                        <span className="font-semibold text-slate-400">Grounded Sample:</span> {q.groundedSampleResponse}
                      </div>
                    )}
                    {q.nextPracticeTask && (
                      <div className="text-amber-300">Next Practice: {q.nextPracticeTask}</div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <textarea
                      className="textarea textarea-bordered textarea-sm w-full surface-subpanel bg-slate-950 border-slate-800 text-adaptive text-slate-200"
                      rows={3}
                      placeholder="Write your answer (use STAR + concrete metrics) or tap Voice Input..."
                      value={answerDrafts[q.questionId] || ''}
                      onChange={(e) =>
                        setAnswerDrafts((prev) => ({ ...prev, [q.questionId]: e.target.value }))
                      }
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="btn btn-xs btn-outline gap-1"
                        onClick={() => startVoiceCapture(q.questionId)}
                      >
                        <Mic className="w-3.5 h-3.5" />
                        {listeningId === q.questionId ? 'Listening...' : 'Voice Input'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-xs btn-outline"
                        disabled={activeSession.status === 'paused' || skipMutation.isPending}
                        onClick={() =>
                          skipMutation.mutate({
                            sessionId: activeSession._id,
                            questionId: q.questionId,
                          })
                        }
                      >
                        Skip
                      </button>
                      <button
                        type="button"
                        className="btn btn-xs btn-primary gap-1"
                        disabled={
                          activeSession.status === 'paused' ||
                          (answerDrafts[q.questionId] || '').trim().length < 5 ||
                          answerMutation.isPending
                        }
                        onClick={() =>
                          answerMutation.mutate({
                            sessionId: activeSession._id,
                            questionId: q.questionId,
                            answer: answerDrafts[q.questionId] || '',
                            inputMode: 'text',
                          })
                        }
                      >
                        <Send className="w-3.5 h-3.5" /> Evaluate Answer
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {sessions.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-semibold text-slate-400 flex items-center gap-1.5">
            <Award className="w-4 h-4 text-amber-400" /> Past Interview Studio Sessions
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {sessions.slice(0, 6).map((s) => (
              <button
                type="button"
                key={s._id}
                onClick={() => setActiveSession(s)}
                className="text-left p-3 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800 hover:border-blue-500/40 flex justify-between items-center"
              >
                <div>
                  <div className="text-xs font-semibold text-adaptive text-white">{s.targetRole}</div>
                  <div className="text-[11px] text-slate-400">
                    {s.roundType} • {s.status}
                  </div>
                </div>
                <span className="badge badge-sm badge-primary">{s.overallScore}/100</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
