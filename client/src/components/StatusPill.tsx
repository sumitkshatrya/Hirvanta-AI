import React from 'react';
import { ApplicationStatus } from '@hirvanta/shared';

export const StatusPill: React.FC<{ status: ApplicationStatus | string }> = ({ status }) => {
  const styles: Record<string, string> = {
    draft: 'bg-slate-500/10 text-slate-700 dark:text-slate-400 border-slate-500/25',
    ready: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 border-indigo-500/25',
    submitting: 'bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30',
    applied: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25',
    failed: 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/25',
    manual_handoff: 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30 font-semibold',
    under_review: 'bg-sky-500/10 text-sky-700 dark:text-sky-400 border-sky-500/25',
    interview: 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/30 font-semibold',
    rejected: 'bg-slate-500/10 text-slate-600 dark:text-slate-500 border-slate-500/30 dark:border-slate-700',
    offer: 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/40 font-bold',
    withdrawn: 'bg-slate-500/10 text-slate-600 dark:text-slate-500 border-slate-500/30 dark:border-slate-700',
  };

  const safeStatus = String(status || 'unknown');
  const currentStyle = styles[safeStatus] || 'bg-slate-500/10 text-slate-700 dark:text-slate-400 border-slate-500/30 dark:border-slate-700';

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold border uppercase tracking-wider ${currentStyle}`}
    >
      {safeStatus.replace(/_/g, ' ')}
    </span>
  );
};
