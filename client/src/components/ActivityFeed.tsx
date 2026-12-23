import React, { useEffect, useState } from 'react';
import { Sparkles, CalendarCheck, CheckCircle2, AlertCircle, ChevronRight } from 'lucide-react';

export interface ActivityItem {
  _id: string;
  title: string;
  message: string;
  type: string;
  link?: string;
  metadata?: {
    applicationId?: string;
    jobId?: string;
    company?: string;
    title?: string;
    [key: string]: any;
  };
  createdAt: string;
}

interface ActivityFeedProps {
  items: ActivityItem[];
  pageSize?: number;
  onItemClick?: (item: ActivityItem) => void;
}

export const ActivityFeed: React.FC<ActivityFeedProps> = ({ items, pageSize = 5, onItemClick }) => {
  const [page, setPage] = useState(1);

  useEffect(() => {
    setPage(1);
  }, [items.length]);

  if (items.length === 0) {
    return (
      <div className="p-6 text-center text-slate-500 text-xs">
        No autonomous activity logged yet. Trigger discovery or matching to view live background events.
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const startIdx = (currentPage - 1) * pageSize;
  const visibleItems = items.slice(startIdx, startIdx + pageSize);

  const getIcon = (type: string) => {
    switch (type) {
      case 'interview_alert':
        return <CalendarCheck className="w-4 h-4 text-purple-400" />;
      case 'success':
        return <CheckCircle2 className="w-4 h-4 text-emerald-400" />;
      case 'error':
        return <AlertCircle className="w-4 h-4 text-rose-400" />;
      case 'warning':
        return <AlertCircle className="w-4 h-4 text-amber-400" />;
      default:
        return <Sparkles className="w-4 h-4 text-blue-400" />;
    }
  };

  return (
    <div className="space-y-3">
      <div className="space-y-2.5">
        {visibleItems.map((item) => {
          const isInteractive = Boolean(onItemClick);
          const Tag = isInteractive ? 'button' : 'div';
          return (
            <Tag
              key={item._id}
              {...(isInteractive ? { type: 'button' as const, onClick: () => onItemClick?.(item) } : {})}
              className={`w-full text-left p-3 rounded-lg surface-subpanel bg-slate-900/50 border border-slate-800/80 flex items-start gap-2.5 sm:gap-3 transition-colors ${
                isInteractive
                  ? 'cursor-pointer hover:border-blue-500/40 hover:bg-slate-800/50 focus:outline-none focus:ring-1 focus:ring-blue-500/50'
                  : 'hover:border-slate-700'
              }`}
            >
              <div className="p-1.5 rounded-md bg-slate-800 shrink-0 mt-0.5">{getIcon(item.type)}</div>
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                  <h4 className="text-xs font-semibold text-adaptive text-slate-200 break-words sm:truncate">
                    {item.title}
                  </h4>
                  <span className="text-[10px] text-slate-500 shrink-0">
                    {new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5 line-clamp-2 break-words">{item.message}</p>
              </div>
              {isInteractive && <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-1" />}
            </Tag>
          );
        })}
      </div>

      {items.length > pageSize && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/70">
          <span className="text-[11px] text-slate-400">
            {startIdx + 1}–{Math.min(startIdx + pageSize, items.length)} of {items.length}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={currentPage <= 1}
              className="h-7 px-2 rounded-md border border-slate-700 hover:bg-slate-800/60 disabled:opacity-40 disabled:cursor-not-allowed text-[11px] font-medium text-slate-200"
            >
              Prev
            </button>
            {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => (
              <button
                key={pageNum}
                type="button"
                onClick={() => setPage(pageNum)}
                className={`h-7 min-w-7 px-1.5 rounded-md text-[11px] font-medium border ${
                  pageNum === currentPage
                    ? 'bg-blue-600 border-blue-500 text-white'
                    : 'border-slate-700 hover:bg-slate-800/60 text-slate-300'
                }`}
              >
                {pageNum}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={currentPage >= totalPages}
              className="h-7 px-2 rounded-md border border-slate-700 hover:bg-slate-800/60 disabled:opacity-40 disabled:cursor-not-allowed text-[11px] font-medium text-slate-200"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

