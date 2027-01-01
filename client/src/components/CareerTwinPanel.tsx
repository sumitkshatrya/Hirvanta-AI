import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Edit3, Plus, RefreshCw, ShieldCheck, XCircle, Sparkles, MessageSquare, Trash2, ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';

interface CandidateFact {
  _id: string;
  category: string;
  label: string;
  value: string;
  source: string;
  confidence: number;
  verificationStatus: 'pending' | 'verified' | 'edited' | 'rejected';
  editedByUser: boolean;
}

export const CareerTwinPanel: React.FC = () => {
  const qc = useQueryClient();
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editValue, setEditValue] = useState('');
  const [newFact, setNewFact] = useState({ category: 'certification', label: '', value: '' });
  const [careerGoalsDraft, setCareerGoalsDraft] = useState<string | null>(null);
  const [noticeDraft, setNoticeDraft] = useState<string | null>(null);
  const [minLpaDraft, setMinLpaDraft] = useState<string | null>(null);
  const [workAuthDraft, setWorkAuthDraft] = useState<string | null>(null);
  const [checkInNote, setCheckInNote] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['career-twin'],
    queryFn: async () => (await api.get('/profile/career-twin')).data,
  });

  const { data: coachRes } = useQuery({
    queryKey: ['career-coach'],
    queryFn: async () => (await api.get('/profile/career-twin/coach')).data,
  });

  const checkInMutation = useMutation({
    mutationFn: async () =>
      (await api.post('/profile/career-twin/coach/check-in', { note: checkInNote })).data,
    onSuccess: () => {
      setCheckInNote('');
      qc.invalidateQueries({ queryKey: ['career-coach'] });
    },
  });

  const confirmNoteMutation = useMutation({
    mutationFn: async (payload: { category: string; content: string }) =>
      (await api.post('/profile/career-twin/memory/notes', payload)).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['career-twin'] });
      qc.invalidateQueries({ queryKey: ['career-coach'] });
    },
  });

  const deleteNoteMutation = useMutation({
    mutationFn: async (noteId: string) =>
      (await api.delete(`/profile/career-twin/memory/notes/${noteId}`)).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['career-twin'] });
      qc.invalidateQueries({ queryKey: ['career-coach'] });
    },
  });

  const syncMutation = useMutation({
    mutationFn: async () => (await api.post('/profile/career-twin/sync')).data,
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['career-twin'] });
      setStatusMsg(`Synchronized ${res.syncedFactsCount ?? 0} facts into Career Twin.`);
    },
    onError: (err: any) => {
      setStatusMsg(`Sync failed: ${err?.response?.data?.message || err.message}`);
    },
  });

  const memoryMutation = useMutation({
    mutationFn: async (payload: any) => (await api.post('/profile/career-twin/memory', payload)).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['career-twin'] });
      setCareerGoalsDraft(null);
      setNoticeDraft(null);
      setMinLpaDraft(null);
      setWorkAuthDraft(null);
      setStatusMsg('Career Twin memory and preferences saved.');
    },
    onError: (err: any) => {
      setStatusMsg(`Failed to save Career Twin memory: ${err?.response?.data?.message || err.message}`);
    },
  });

  const verifyMutation = useMutation({
    mutationFn: async ({
      factId,
      action,
      label,
      value,
    }: {
      factId: string;
      action: 'verified' | 'edited' | 'rejected' | 'restored';
      label?: string;
      value?: string;
    }) => (await api.patch(`/profile/facts/${factId}`, { action, label, value })).data,
    onSuccess: () => {
      setEditingId(null);
      qc.invalidateQueries({ queryKey: ['career-twin'] });
      qc.invalidateQueries({ queryKey: ['profile'] });
    },
    onError: (err: any) => {
      setStatusMsg(`Fact update failed: ${err?.response?.data?.message || err.message}`);
    },
  });

  const addFactMutation = useMutation({
    mutationFn: async () =>
      (
        await api.post('/profile/facts', {
          category: newFact.category,
          label: newFact.label,
          value: newFact.value,
          verificationStatus: 'verified',
        })
      ).data,
    onSuccess: () => {
      setNewFact({ category: 'certification', label: '', value: '' });
      qc.invalidateQueries({ queryKey: ['career-twin'] });
      setStatusMsg('Verified fact added to Career Twin.');
    },
    onError: (err: any) => {
      setStatusMsg(`Failed to add fact: ${err?.response?.data?.message || err.message}`);
    },
  });

  const memory = data?.memory;
  const facts: CandidateFact[] = data?.facts || [];
  const verifications: any[] = data?.recentVerifications || [];
  const filteredFacts =
    categoryFilter === 'all' ? facts : facts.filter((f) => f.category === categoryFilter);

  return (
    <div className="space-y-6 bg-base-100 border border-base-300 rounded-2xl p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-base-200 pb-4">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-primary" /> AI Career Twin & Fact Verification
          </h2>
          <p className="text-sm text-base-content/70">
            Central verified candidate memory. Every resume tailor and auto-fill answer uses only facts you approve.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-sm btn-outline gap-2"
          onClick={() => syncMutation.mutate()}
          disabled={syncMutation.isPending}
        >
          <RefreshCw className={`w-4 h-4 ${syncMutation.isPending ? 'animate-spin' : ''}`} />
          Sync Facts from Resume & Profile
        </button>
      </div>

      {statusMsg && (
        <div className="alert alert-success py-2 text-sm flex justify-between">
          <span>{statusMsg}</span>
          <button type="button" className="btn btn-xs btn-ghost" onClick={() => setStatusMsg(null)}>
            Dismiss
          </button>
        </div>
      )}

      {isLoading ? (
        <div className="text-sm text-base-content/60">Loading Career Twin memory...</div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div className="p-3 rounded-xl bg-base-200/70">
              <div className="text-xs text-base-content/60">Verified Facts</div>
              <div className="text-2xl font-bold text-success">{memory?.verifiedFactsCount ?? 0}</div>
            </div>
            <div className="p-3 rounded-xl bg-base-200/70">
              <div className="text-xs text-base-content/60">Pending Review</div>
              <div className="text-2xl font-bold text-warning">{memory?.pendingFactsCount ?? 0}</div>
            </div>
            <div className="p-3 rounded-xl bg-base-200/70">
              <div className="text-xs text-base-content/60">Verified Skills</div>
              <div className="text-2xl font-bold">{memory?.verifiedSkills?.length ?? 0}</div>
            </div>
            <div className="p-3 rounded-xl bg-base-200/70">
              <div className="text-xs text-base-content/60">Submitted Applications</div>
              <div className="text-2xl font-bold">{memory?.totalApplicationsSubmitted ?? 0}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-base-200/40 p-4 rounded-xl">
            <div className="form-control md:col-span-2">
              <label className="label text-xs font-semibold">Career Goals & Target Positioning</label>
              <textarea
                className="textarea textarea-bordered textarea-sm"
                rows={2}
                placeholder="e.g., Full Stack / MERN engineer targeting product startups in Bengaluru or remote India roles (8–14 LPA)"
                value={careerGoalsDraft ?? memory?.careerGoals ?? ''}
                onChange={(e) => setCareerGoalsDraft(e.target.value)}
              />
            </div>
            <div className="form-control">
              <label className="label text-xs font-semibold">Notice Period (Days)</label>
              <input
                type="number"
                className="input input-bordered input-sm"
                value={noticeDraft ?? String(memory?.noticePeriodDays ?? 30)}
                onChange={(e) => setNoticeDraft(e.target.value)}
              />
            </div>
            <div className="form-control">
              <label className="label text-xs font-semibold">Minimum Expected CTC (INR LPA)</label>
              <input
                type="number"
                step="0.5"
                className="input input-bordered input-sm"
                value={minLpaDraft ?? String(memory?.salaryExpectation?.minLpa ?? '')}
                onChange={(e) => setMinLpaDraft(e.target.value)}
                placeholder="e.g., 8"
              />
            </div>
            <div className="form-control md:col-span-2">
              <label className="label text-xs font-semibold">Work Authorization (comma separated)</label>
              <input
                type="text"
                className="input input-bordered input-sm"
                value={workAuthDraft ?? (memory?.workAuthorization || []).join(', ')}
                onChange={(e) => setWorkAuthDraft(e.target.value)}
                placeholder="India Citizen, Remote Global Contractor"
              />
            </div>
            <div className="md:col-span-2 flex justify-end">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={memoryMutation.isPending}
                onClick={() =>
                  memoryMutation.mutate({
                    careerGoals: careerGoalsDraft ?? memory?.careerGoals ?? '',
                    noticePeriodDays: Number(noticeDraft ?? memory?.noticePeriodDays ?? 30),
                    salaryExpectation:
                      (minLpaDraft ?? memory?.salaryExpectation?.minLpa) !== undefined &&
                      String(minLpaDraft ?? memory?.salaryExpectation?.minLpa ?? '').trim() !== ''
                        ? {
                            minLpa: Number(minLpaDraft ?? memory?.salaryExpectation?.minLpa),
                            currency: 'INR',
                          }
                        : { minLpa: null, minAnnualInr: null, currency: 'INR' },
                    workAuthorization: (workAuthDraft ?? (memory?.workAuthorization || []).join(', '))
                      .split(',')
                      .map((s: string) => s.trim())
                      .filter(Boolean),
                  })
                }
              >
                Save Career Twin Preferences
              </button>
            </div>
          </div>

          {/* Add verified manual fact / certification */}
          <div className="flex flex-wrap gap-2 items-end bg-base-200/30 p-3 rounded-xl">
            <select
              className="select select-bordered select-sm"
              value={newFact.category}
              onChange={(e) => setNewFact({ ...newFact, category: e.target.value })}
            >
              <option value="certification">Certification</option>
              <option value="skill">Skill</option>
              <option value="project">Project</option>
              <option value="experience">Experience</option>
              <option value="education">Education</option>
              <option value="authorization">Work Auth / Notice</option>
              <option value="goal">Career Goal</option>
            </select>
            <input
              type="text"
              className="input input-bordered input-sm flex-1 min-w-[160px]"
              placeholder="Fact label (e.g., AWS Developer Associate)"
              value={newFact.label}
              onChange={(e) => setNewFact({ ...newFact, label: e.target.value })}
            />
            <input
              type="text"
              className="input input-bordered input-sm flex-[2] min-w-[220px]"
              placeholder="Verified detail / value"
              value={newFact.value}
              onChange={(e) => setNewFact({ ...newFact, value: e.target.value })}
            />
            <button
              type="button"
              className="btn btn-sm btn-secondary gap-1"
              disabled={!newFact.label.trim() || !newFact.value.trim() || addFactMutation.isPending}
              onClick={() => addFactMutation.mutate()}
            >
              <Plus className="w-4 h-4" /> Add Verified Fact
            </button>
          </div>

          {/* Fact Filter & Verification List */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-primary" /> Extracted & Editable Candidate Facts ({filteredFacts.length})
              </div>
              <select
                className="select select-bordered select-xs"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
              >
                <option value="all">All Categories</option>
                <option value="skill">Skills</option>
                <option value="experience">Experience</option>
                <option value="project">Projects</option>
                <option value="education">Education</option>
                <option value="certification">Certifications</option>
                <option value="authorization">Authorization & Notice</option>
                <option value="preference">Preferences</option>
                <option value="goal">Goals</option>
                <option value="contact">Contact</option>
              </select>
            </div>

            <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
              {filteredFacts.map((fact) => (
                <div
                  key={fact._id}
                  className="border border-base-200 rounded-xl p-3 flex flex-col gap-2 bg-base-100"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="badge badge-xs badge-ghost uppercase">{fact.category}</span>
                        <span
                          className={`badge badge-xs ${
                            fact.verificationStatus === 'verified' || fact.verificationStatus === 'edited'
                              ? 'badge-success'
                              : fact.verificationStatus === 'rejected'
                              ? 'badge-error'
                              : 'badge-warning'
                          }`}
                        >
                          {fact.verificationStatus}
                        </span>
                        <span className="text-xs text-base-content/50">
                          {fact.source} • {Math.round((fact.confidence || 0.9) * 100)}%
                        </span>
                      </div>

                      {editingId === fact._id ? (
                        <div className="space-y-2 pt-1">
                          <input
                            className="input input-bordered input-xs w-full"
                            value={editLabel}
                            onChange={(e) => setEditLabel(e.target.value)}
                          />
                          <textarea
                            className="textarea textarea-bordered textarea-xs w-full"
                            rows={2}
                            value={editValue}
                            onChange={(e) => setEditValue(e.target.value)}
                          />
                          <div className="flex gap-2">
                            <button
                              type="button"
                              className="btn btn-xs btn-primary"
                              onClick={() =>
                                verifyMutation.mutate({
                                  factId: fact._id,
                                  action: 'edited',
                                  label: editLabel,
                                  value: editValue,
                                })
                              }
                            >
                              Save & Verify
                            </button>
                            <button
                              type="button"
                              className="btn btn-xs btn-ghost"
                              onClick={() => setEditingId(null)}
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="font-medium text-sm">{fact.label}</div>
                          <div className="text-xs text-base-content/75 whitespace-pre-wrap">{fact.value}</div>
                        </>
                      )}
                    </div>

                    {editingId !== fact._id && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          title="Verify Fact"
                          className="btn btn-xs btn-ghost text-success"
                          onClick={() => verifyMutation.mutate({ factId: fact._id, action: 'verified' })}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Edit Fact"
                          className="btn btn-xs btn-ghost"
                          onClick={() => {
                            setEditingId(fact._id);
                            setEditLabel(fact.label);
                            setEditValue(fact.value);
                          }}
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Reject Inaccurate Fact"
                          className="btn btn-xs btn-ghost text-error"
                          onClick={() => verifyMutation.mutate({ factId: fact._id, action: 'rejected' })}
                        >
                          <XCircle className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {filteredFacts.length === 0 && (
                <div className="text-xs text-base-content/60 py-4 text-center">
                  No facts in this category yet. Upload a resume or click Sync Facts.
                </div>
              )}
            </div>
          </div>

          {verifications.length > 0 && (
            <div className="border-t border-base-200 pt-3">
              <div className="text-xs font-semibold text-base-content/60 mb-2">
                Recent Fact Verification Audit Trail
              </div>
              <div className="flex flex-wrap gap-2">
                {verifications.slice(0, 6).map((v) => (
                  <span key={v._id} className="badge badge-outline badge-sm text-xs">
                    {v.action}: {v.category} — {String(v.newValue).slice(0, 36)}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Phase 13: AI Career Coach & Memory Controls */}
          <div className="border-t border-base-200 pt-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-bold flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-primary" />
                <span>AI Career Coach — Weekly Check-in &amp; Next Actions</span>
              </div>
              <span className="text-[11px] text-base-content/60">
                Advisory only — never submits or mutates profile without confirmation
              </span>
            </div>

            {coachRes?.conflictingFacts?.length > 0 && (
              <div className="alert alert-warning text-xs py-2">
                <span>Conflicting facts detected ({coachRes.conflictingFacts.length}). Review your facts above.</span>
              </div>
            )}

            {coachRes?.plan?.lastCoachSummary && (
              <p className="text-xs text-base-content/80 bg-base-200/50 p-3 rounded-lg">
                {coachRes.plan.lastCoachSummary}
              </p>
            )}

            <div className="flex gap-2">
              <input
                type="text"
                className="input input-bordered input-sm flex-1"
                placeholder="Weekly check-in: share progress, blockers, or goals..."
                value={checkInNote}
                onChange={(e) => setCheckInNote(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!checkInNote.trim() || checkInMutation.isPending}
                onClick={() => checkInMutation.mutate()}
              >
                Check In
              </button>
            </div>

            {coachRes?.pendingFactSuggestions?.length > 0 && (
              <div className="p-2.5 rounded-lg bg-info/10 border border-info/30 text-xs flex flex-wrap items-center justify-between gap-2">
                <span>Save this preference to coaching memory? &ldquo;{coachRes.pendingFactSuggestions[0].content}&rdquo;</span>
                <button
                  type="button"
                  className="btn btn-xs btn-info"
                  onClick={() => confirmNoteMutation.mutate(coachRes.pendingFactSuggestions[0])}
                >
                  Confirm &amp; Store
                </button>
              </div>
            )}

            {(coachRes?.plan?.nextActions || []).length > 0 && (
              <div className="space-y-2">
                {coachRes.plan.nextActions.map((act: any) => (
                  <div key={act.actionId} className="p-3 rounded-xl bg-base-200/40 border border-base-300 flex items-center justify-between gap-3">
                    <div className="text-xs space-y-0.5">
                      <div className="font-semibold">{act.title}</div>
                      <div className="text-base-content/70">{act.whyItMatters}</div>
                    </div>
                    <Link to={act.actionRoute || '/career-growth'} className="btn btn-xs btn-outline gap-1 shrink-0">
                      <span>Open</span>
                      <ArrowRight className="w-3 h-3" />
                    </Link>
                  </div>
                ))}
              </div>
            )}

            {(memory?.approvedMemoryNotes || []).length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-base-content/70">Stored Coaching Memory Notes</div>
                {memory.approvedMemoryNotes.map((n: any) => (
                  <div key={n.noteId} className="flex items-center justify-between gap-2 text-xs p-2 rounded bg-base-200/30">
                    <span>[{n.category}] {n.content}</span>
                    <button
                      type="button"
                      onClick={() => deleteNoteMutation.mutate(n.noteId)}
                      className="btn btn-xs btn-ghost text-error"
                      title="Delete coaching memory"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
