import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, CheckCircle2, Clock, Play, ShieldAlert } from 'lucide-react';
import { api } from '../lib/api';

export const AIAgentsPage: React.FC = () => {
  const qc = useQueryClient();
  const [selectedAgent, setSelectedAgent] = useState('career_analytics');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const { data: registryRes } = useQuery({
    queryKey: ['agents-registry'],
    queryFn: async () => (await api.get('/agents/registry')).data,
  });

  const { data: execRes } = useQuery({
    queryKey: ['agents-executions'],
    queryFn: async () => (await api.get('/agents/executions')).data,
  });

  const executeMutation = useMutation({
    mutationFn: async (agentType: string) =>
      (await api.post('/agents/execute', { agentType, input: {} })).data,
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['agents-executions'] });
      setStatusMsg(
        res.awaitingApproval
          ? 'Agent paused cleanly awaiting human approval.'
          : `Executed ${res.execution?.agentName || 'agent'} (${res.execution?.status}).`
      );
    },
    onError: (err: any) => {
      setStatusMsg(err?.response?.data?.message || 'Agent run requires specific parameters.');
    },
  });

  const approveMutation = useMutation({
    mutationFn: async (executionId: string) =>
      (await api.post(`/agents/executions/${executionId}/approve`)).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['agents-executions'] });
      setStatusMsg('Execution approved and completed.');
    },
    onError: (err: any) => {
      setStatusMsg(err?.response?.data?.message || err.message || 'Approval execution failed.');
    },
  });

  const agents: any[] = registryRes?.agents || [];
  const executions: any[] = execRes?.executions || [];

  return (
    <div className="space-y-6">
      <div className="surface-panel bg-slate-900 border border-slate-800 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-adaptive text-white flex items-center gap-2">
            <Bot className="w-5 h-5 text-blue-400" /> Autonomous AI Career Agents (11 Specialized Agents)
          </h1>
          <p className="text-xs text-slate-400">
            Schema-validated, permission-checked orchestration with timeout bounds, cost limits, audit trails, and human approval gates.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            className="select select-bordered select-sm surface-subpanel bg-slate-950 border-slate-800 text-adaptive text-slate-200"
            value={selectedAgent}
            onChange={(e) => setSelectedAgent(e.target.value)}
          >
            <option value="career_analytics">Career Analytics Agent</option>
            <option value="career_profile">Career Profile Agent</option>
            <option value="job_research">Job Research Agent</option>
            <option value="job_verification">Job Verification Agent</option>
            <option value="job_matching">Job Matching Agent</option>
            <option value="email_intelligence">Email Intelligence Agent</option>
          </select>
          <button
            type="button"
            className="btn btn-primary btn-sm gap-1.5"
            disabled={executeMutation.isPending}
            onClick={() => executeMutation.mutate(selectedAgent)}
          >
            <Play className="w-4 h-4" /> Run Agent
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="alert surface-panel bg-slate-900 border border-blue-500/30 text-xs text-adaptive text-slate-200">
          <span>{statusMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {agents.map((agent) => (
          <div key={agent.agentType} className="surface-panel bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-sm text-adaptive text-white">{agent.agentName}</span>
              {agent.requiresHumanApproval ? (
                <span className="badge badge-warning badge-xs gap-1">
                  <ShieldAlert className="w-3 h-3" /> Approval Gate
                </span>
              ) : (
                <span className="badge badge-info badge-xs">Autonomous</span>
              )}
            </div>
            <p className="text-xs text-slate-400">{agent.responsibility}</p>
            <div className="text-[11px] text-slate-500 flex flex-wrap gap-2 pt-1 border-t border-slate-800">
              <span>Timeout: {Math.round(agent.timeoutMs / 1000)}s</span>
              <span>• Retries: {agent.maxRetries}</span>
              <span>• Credits: {agent.maxCostCredits}</span>
            </div>
          </div>
        ))}
      </div>

      <div className="surface-panel bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
        <h2 className="text-sm font-bold text-adaptive text-white flex items-center gap-2">
          <Clock className="w-4 h-4 text-blue-400" /> Agent Execution Audit History ({executions.length})
        </h2>
        <div className="space-y-2">
          {executions.map((ex) => (
            <div
              key={ex._id}
              className="p-3 rounded-xl surface-subpanel bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs"
            >
              <div>
                <div className="font-semibold text-adaptive text-white">{ex.agentName}</div>
                <div className="text-slate-400">
                  Status: {ex.status} • Credits: {ex.costCreditsUsed}/{ex.maxCostCredits} • Attempts: {ex.attemptsMade}
                </div>
              </div>
              {ex.status === 'awaiting_approval' ? (
                <button
                  type="button"
                  className="btn btn-xs btn-warning gap-1"
                  onClick={() => approveMutation.mutate(ex._id)}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> Approve Execution
                </button>
              ) : (
                <span className="badge badge-outline badge-xs">{ex.status}</span>
              )}
            </div>
          ))}
          {executions.length === 0 && (
            <div className="text-xs text-slate-500 py-3">
              No agent runs recorded yet. Trigger an agent above to view execution telemetry.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
