import React, { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard,
  Search,
  Sparkles,
  FileText,
  FileEdit,
  Send,
  Users,
  Mail,
  MessageSquare,
  CalendarCheck,
  Trophy,
  XCircle,
  BarChart3,
  Sliders,
  Cpu,
  CreditCard,
  UserCheck,
  ShieldAlert,
  Zap,
  X,
  TrendingUp,
  Bot,
  Rocket,
} from 'lucide-react';
import { useAuthStore } from '../store/useAuthStore';
import { api } from '../lib/api';

interface NavItem {
  label: string;
  path: string;
  icon: React.ElementType;
  badge?: string;
  adminOnly?: boolean;
  group: 'core' | 'assets' | 'comms' | 'system';
}

const navItems: NavItem[] = [
  { label: 'Overview', path: '/', icon: LayoutDashboard, group: 'core' },
  { label: 'Discover Jobs', path: '/jobs', icon: Search, group: 'core' },
  { label: 'Startup Radar', path: '/startups', icon: Rocket, group: 'core' },
  { label: 'AI Matchmaker', path: '/recommendations', icon: Sparkles, group: 'core' },
  { label: 'Applications', path: '/applications', icon: Send, group: 'core' },
  { label: 'Interview Studio', path: '/interviews', icon: CalendarCheck, group: 'core' },
  { label: 'Offers Received', path: '/offers', icon: Trophy, group: 'core' },
  { label: 'Rejections', path: '/rejections', icon: XCircle, group: 'core' },

  { label: 'Resume Studio', path: '/resume', icon: FileText, group: 'assets' },
  { label: 'Resume Builder', path: '/resume-builder', icon: FileEdit, group: 'assets' },
  { label: 'Career Growth', path: '/career-growth', icon: TrendingUp, group: 'assets' },
  { label: 'Career Analytics', path: '/analytics', icon: BarChart3, group: 'assets' },

  { label: 'Email Center', path: '/email', icon: Mail, group: 'comms' },
  { label: 'WhatsApp Alerts', path: '/whatsapp', icon: MessageSquare, group: 'comms' },
  { label: 'Recruiter Hub', path: '/outreach', icon: Users, group: 'comms' },

  { label: 'AI Career Agents', path: '/agents', icon: Bot, group: 'system' },
  { label: 'Autopilot Rules', path: '/settings', icon: Sliders, group: 'system' },
  { label: 'Integrations', path: '/integrations', icon: Cpu, group: 'system' },
  { label: 'Billing & Quotas', path: '/billing', icon: CreditCard, group: 'system' },
  { label: 'Career Twin', path: '/profile', icon: UserCheck, group: 'system' },
  { label: 'Admin Console', path: '/admin', icon: ShieldAlert, adminOnly: true, group: 'system' },
];

const groupLabels: Record<NavItem['group'], string> = {
  core: 'Career Pipeline',
  assets: 'Intelligence & Assets',
  comms: 'Communications',
  system: 'Control & Workspace',
};

interface SidebarProps {
  isOpen?: boolean;
  onClose?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ isOpen = false, onClose }) => {
  const { user } = useAuthStore();
  const isAdmin = user?.role === 'admin';
  const [autopilotEnabled, setAutopilotEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    api
      .get('/jobs/autopilot/status')
      .then((res) => {
        setAutopilotEnabled(Boolean(res.data?.autopilot?.userEnabled));
      })
      .catch(() => {});
  }, []);

  const groups: Array<NavItem['group']> = ['core', 'assets', 'comms', 'system'];

  return (
    <>
      {isOpen && (
        <div
          onClick={onClose}
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40 lg:hidden"
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 surface-panel bg-[#0d111a] border-r border-slate-800/80 flex flex-col h-screen select-none transition-transform duration-200 ease-out lg:static lg:translate-x-0 ${
          isOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full'
        }`}
      >
        {/* Brand */}
        <div className="px-5 h-16 border-b border-slate-800/80 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center shadow-sm">
              <Zap className="w-4 h-4 text-white" />
            </div>
            <div>
              <h1 className="font-bold text-sm tracking-tight text-adaptive text-white leading-none">
                Hirvanta <span className="text-blue-500">AI</span>
              </h1>
              <p className="text-[10px] text-slate-500 font-medium tracking-wide mt-0.5">
                Your Career. Autonomously.
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/60"
            aria-label="Close sidebar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Live Agent Status Indicator */}
        <div className="mx-3.5 mt-3 mb-1 px-3 py-2 rounded-xl surface-subpanel bg-slate-900/70 border border-slate-800/80 flex items-center justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                autopilotEnabled ? 'bg-emerald-500' : 'bg-slate-500'
              }`}
            />
            <span className="text-[11px] font-semibold text-adaptive text-slate-200 truncate">
              {autopilotEnabled === null
                ? 'Agent Status'
                : autopilotEnabled
                ? 'Autopilot Active'
                : 'Autopilot Paused'}
            </span>
          </div>
          <NavLink
            to="/settings"
            onClick={onClose}
            className="text-[10px] font-medium text-blue-400 hover:underline shrink-0"
          >
            Configure
          </NavLink>
        </div>

        {/* Grouped Navigation */}
        <nav className="flex-1 overflow-y-auto px-3 py-2 space-y-4">
          {groups.map((group) => {
            const items = navItems.filter((item) => item.group === group && (!item.adminOnly || isAdmin));
            if (items.length === 0) return null;
            return (
              <div key={group} className="space-y-0.5">
                <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  {groupLabels[group]}
                </p>
                {items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.path}
                      to={item.path}
                      end={item.path === '/'}
                      onClick={onClose}
                      className={({ isActive }) =>
                        `flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                          isActive
                            ? 'bg-blue-600/12 text-blue-500 border border-blue-500/20 font-semibold'
                            : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/40'
                        }`
                      }
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </div>
                    </NavLink>
                  );
                })}
              </div>
            );
          })}
        </nav>

        {/* User Footer */}
        <div className="p-3.5 border-t border-slate-800/80 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full surface-subpanel bg-slate-800 border border-slate-700 flex items-center justify-center font-bold text-xs text-blue-400 shrink-0">
              {user?.fullName?.charAt(0)?.toUpperCase() || 'U'}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-adaptive text-slate-200 truncate">
                {user?.fullName || 'Candidate'}
              </p>
              <p className="text-[10px] text-slate-500 truncate capitalize">
                {user?.subscriptionTier || 'Starter'} Plan
              </p>
            </div>
          </div>
        </div>
      </aside>
    </>
  );
};
