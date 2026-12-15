import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, LogOut, RefreshCw, SlidersHorizontal, Menu, Sun, Moon } from 'lucide-react';
import { useAuthStore } from '../store/useAuthStore';
import { useThemeStore } from '../store/useThemeStore';
import { api } from '../lib/api';

export const Navbar: React.FC<{
  title: string;
  subtitle?: string;
  onToggleSidebar?: () => void;
  onSyncComplete?: () => void;
}> = ({ title, subtitle, onToggleSidebar, onSyncComplete }) => {
  const { logout } = useAuthStore();
  const { theme, toggleTheme } = useThemeStore();
  const navigate = useNavigate();
  const [isSyncing, setIsSyncing] = React.useState(false);

  const handleGlobalSync = async () => {
    setIsSyncing(true);
    try {
      await api.post('/jobs/discover');
      await api.post('/matching/evaluate').catch(() => {});
      if (onSyncComplete) {
        onSyncComplete();
      } else {
        window.dispatchEvent(new CustomEvent('hirvanta:synced'));
      }
    } catch {
      // Handled gracefully
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <header className="h-16 border-b border-slate-800/80 surface-panel bg-[#0d111a]/90 backdrop-blur-md px-4 sm:px-6 flex items-center justify-between sticky top-0 z-30 shrink-0">
      <div className="flex items-center gap-3 min-w-0">
        <button
          onClick={onToggleSidebar}
          className="lg:hidden p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/60 transition-colors shrink-0"
          aria-label="Toggle navigation menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="min-w-0">
          <h2 className="text-sm sm:text-base font-bold text-adaptive text-white tracking-tight truncate">
            {title}
          </h2>
          {subtitle && (
            <p className="text-[11px] text-slate-500 truncate hidden sm:block">{subtitle}</p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0 ml-2">
        <button
          onClick={handleGlobalSync}
          disabled={isSyncing}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-700/80 text-xs font-medium text-adaptive text-slate-300 hover:bg-slate-800/60 transition-colors disabled:opacity-60"
          title="Discover and evaluate active jobs"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-blue-400' : ''}`} />
          <span className="hidden sm:inline">{isSyncing ? 'Syncing...' : 'Sync Jobs'}</span>
        </button>

        <button
          onClick={toggleTheme}
          className="h-8 w-8 rounded-lg border border-slate-700/60 text-slate-400 hover:text-blue-400 flex items-center justify-center transition-colors"
          title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          aria-label="Toggle theme"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        <button
          onClick={() => navigate('/settings')}
          className="h-8 w-8 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800/50 hidden sm:flex items-center justify-center transition-colors"
          title="Automation Control Center"
          aria-label="Automation Control Center"
        >
          <SlidersHorizontal className="w-4 h-4" />
        </button>

        <button
          onClick={() => navigate('/analytics')}
          className="h-8 w-8 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800/50 flex items-center justify-center transition-colors"
          title="Analytics & Alerts"
          aria-label="Analytics and Alerts"
        >
          <Bell className="w-4 h-4" />
        </button>

        <div className="h-4 w-[1px] bg-slate-800 mx-0.5" />

        <button
          onClick={logout}
          className="h-8 px-2.5 rounded-lg text-rose-400 hover:bg-rose-500/10 flex items-center gap-1.5 text-xs font-medium transition-colors"
          title="Sign out"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Sign Out</span>
        </button>
      </div>
    </header>
  );
};
