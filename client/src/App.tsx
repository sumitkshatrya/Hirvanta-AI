import React, { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useAuthStore } from './store/useAuthStore';
import { Sidebar } from './components/Sidebar';
import { Navbar } from './components/Navbar';
import { PwaStatusBar } from './components/PwaStatusBar';
import { LandingPage } from './pages/LandingPage';
import { OverviewPage } from './pages/OverviewPage';
import { DiscoverJobsPage } from './pages/DiscoverJobsPage';
import { StartupsPage } from './pages/StartupsPage';
import { JobDetailsPage } from './pages/JobDetailsPage';
import { RecommendationsPage } from './pages/RecommendationsPage';
import { MyResumePage } from './pages/MyResumePage';
import { ResumeBuilderPage } from './pages/ResumeBuilderPage';
import { ApplicationsPage } from './pages/ApplicationsPage';
import { RecruiterOutreachPage } from './pages/RecruiterOutreachPage';
import { EmailCenterPage } from './pages/EmailCenterPage';
import { WhatsAppCenterPage } from './pages/WhatsAppCenterPage';
import { InterviewTrackerPage } from './pages/InterviewTrackerPage';
import { OffersPage } from './pages/OffersPage';
import { RejectionsPage } from './pages/RejectionsPage';
import { CareerGrowthPage } from './pages/CareerGrowthPage';
import { AIAgentsPage } from './pages/AIAgentsPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { AutomationSettingsPage } from './pages/AutomationSettingsPage';
import { IntegrationsPage } from './pages/IntegrationsPage';
import { BillingPage } from './pages/BillingPage';
import { ProfilePage } from './pages/ProfilePage';
import { AdminPage } from './pages/AdminPage';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { OnboardingWizardPage } from './pages/OnboardingWizardPage';

const AppLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const location = useLocation();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = React.useState(false);

  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [location.pathname]);

  const getPageInfo = () => {
    if (location.pathname.startsWith('/jobs/')) {
      return { title: 'Job Details', subtitle: 'Verified listing metadata, availability, and match details' };
    }
    switch (location.pathname) {
      case '/':
        return { title: 'Career Pipeline Overview', subtitle: 'Real-time database telemetry, funnel, and worker health' };
      case '/jobs':
        return { title: 'Discover Jobs', subtitle: 'Verified roles across official ATS boards and permitted feeds' };
      case '/startups':
        return {
          title: 'Startup Radar',
          subtitle: 'Recently founded startups with active openings, direct URLs, and verified contacts',
        };
      case '/recommendations':
        return { title: 'AI Job Recommendations', subtitle: 'Explainable scoring grounded in your verified profile' };
      case '/resume':
        return { title: 'Resume Intelligence', subtitle: 'PDF/DOCX parsing and verified candidate facts' };
      case '/resume-builder':
        return { title: 'Resume Builder', subtitle: 'ATS keyword analysis with truthful PDF and DOCX export' };
      case '/applications':
        return { title: 'Application Tracker', subtitle: 'Verified submissions, execution logs, and manual handoffs' };
      case '/outreach':
        return { title: 'Recruiter Outreach', subtitle: 'Verified contacts and compliant 1-to-1 communication' };
      case '/email':
        return { title: 'Email Center', subtitle: 'Gmail OAuth synchronization, SMTP verification, and reply intelligence' };
      case '/whatsapp':
        return { title: 'WhatsApp Center', subtitle: 'Verified Meta WhatsApp Business Cloud API alerts' };
      case '/interviews':
        return { title: 'Interview Tracker', subtitle: 'Extracted interview schedules, meeting links, and stages' };
      case '/offers':
        return { title: 'Offers Received', subtitle: 'Final employer offers, compensation details, and next steps' };
      case '/rejections':
        return { title: 'Rejections & Employer Updates', subtitle: 'Employer rejection updates, reasons, and application history' };
      case '/career-growth':
        return { title: 'Career Growth & Skill Intelligence', subtitle: 'Market skill gaps, 30/60/90-day roadmaps, and portfolio projects' };
      case '/agents':
        return { title: 'AI Career Agents', subtitle: '11 governed autonomous agents with audit logs and approval gates' };
      case '/analytics':
        return { title: 'Analytics & Career Intelligence', subtitle: 'Source performance, conversion rates, and AI insights' };
      case '/settings':
        return { title: 'Automation Control Center', subtitle: 'Autopilot controls, daily limits, sources, and working hours' };
      case '/integrations':
        return { title: 'Integrations & Connectors', subtitle: 'Live authentication and connector health verification' };
      case '/billing':
        return { title: 'Billing & Quotas', subtitle: 'Plan tiers, usage quotas, and worker capacity' };
      case '/profile':
        return { title: 'Profile & Settings', subtitle: 'Verified candidate facts, preferences, and work authorization' };
      case '/admin':
        return { title: 'Admin Dashboard', subtitle: 'Queue metrics, connector health, and audit logs' };
      default:
        return { title: 'Hirvanta AI', subtitle: 'Your Career. Autonomously.' };
    }
  };

  const { title, subtitle } = getPageInfo();

  return (
    <div className="flex min-h-screen app-shell bg-[#090b10] relative overflow-x-hidden">
      <Sidebar isOpen={isMobileMenuOpen} onClose={() => setIsMobileMenuOpen(false)} />
      <div className="flex-1 flex flex-col min-w-0 w-full overflow-hidden">
        <Navbar
          title={title}
          subtitle={subtitle}
          onToggleSidebar={() => setIsMobileMenuOpen((prev) => !prev)}
        />
        <PwaStatusBar />
        <main className="flex-1 overflow-y-auto">{children}</main>
      </div>
    </div>
  );
};

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, isLoading } = useAuthStore();

  if (isLoading) {
    return (
      <div className="min-h-screen app-shell bg-[#090b10] flex items-center justify-center text-slate-500 text-xs">
        Initializing workspace...
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return <AppLayout>{children}</AppLayout>;
};

const RootEntry: React.FC = () => {
  const { isAuthenticated, isLoading } = useAuthStore();

  if (isLoading) {
    return (
      <div className="min-h-screen app-shell bg-[#090b10] flex items-center justify-center text-slate-500 text-xs">
        Loading Hirvanta AI...
      </div>
    );
  }

  if (!isAuthenticated) {
    return <LandingPage />;
  }

  return (
    <AppLayout>
      <OverviewPage />
    </AppLayout>
  );
};

const OnboardingGuard: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, isLoading } = useAuthStore();
  if (isLoading) {
    return (
      <div className="min-h-screen app-shell bg-[#090b10] flex items-center justify-center text-slate-500 text-xs">
        Initializing workspace...
      </div>
    );
  }
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
};

export const App: React.FC = () => {
  const { checkAuth } = useAuthStore();

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/welcome" element={<LandingPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route
          path="/onboarding"
          element={
            <OnboardingGuard>
              <OnboardingWizardPage />
            </OnboardingGuard>
          }
        />

        <Route path="/" element={<RootEntry />} />
        <Route path="/jobs" element={<ProtectedRoute><DiscoverJobsPage /></ProtectedRoute>} />
        <Route path="/startups" element={<ProtectedRoute><StartupsPage /></ProtectedRoute>} />
        <Route path="/jobs/:id" element={<ProtectedRoute><JobDetailsPage /></ProtectedRoute>} />
        <Route path="/recommendations" element={<ProtectedRoute><RecommendationsPage /></ProtectedRoute>} />
        <Route path="/resume" element={<ProtectedRoute><MyResumePage /></ProtectedRoute>} />
        <Route path="/resume-builder" element={<ProtectedRoute><ResumeBuilderPage /></ProtectedRoute>} />
        <Route path="/applications" element={<ProtectedRoute><ApplicationsPage /></ProtectedRoute>} />
        <Route path="/outreach" element={<ProtectedRoute><RecruiterOutreachPage /></ProtectedRoute>} />
        <Route path="/email" element={<ProtectedRoute><EmailCenterPage /></ProtectedRoute>} />
        <Route path="/whatsapp" element={<ProtectedRoute><WhatsAppCenterPage /></ProtectedRoute>} />
        <Route path="/interviews" element={<ProtectedRoute><InterviewTrackerPage /></ProtectedRoute>} />
        <Route path="/offers" element={<ProtectedRoute><OffersPage /></ProtectedRoute>} />
        <Route path="/rejections" element={<ProtectedRoute><RejectionsPage /></ProtectedRoute>} />
        <Route path="/career-growth" element={<ProtectedRoute><CareerGrowthPage /></ProtectedRoute>} />
        <Route path="/agents" element={<ProtectedRoute><AIAgentsPage /></ProtectedRoute>} />
        <Route path="/analytics" element={<ProtectedRoute><AnalyticsPage /></ProtectedRoute>} />
        <Route path="/settings" element={<ProtectedRoute><AutomationSettingsPage /></ProtectedRoute>} />
        <Route path="/integrations" element={<ProtectedRoute><IntegrationsPage /></ProtectedRoute>} />
        <Route path="/billing" element={<ProtectedRoute><BillingPage /></ProtectedRoute>} />
        <Route path="/profile" element={<ProtectedRoute><ProfilePage /></ProtectedRoute>} />
        <Route path="/admin" element={<ProtectedRoute><AdminPage /></ProtectedRoute>} />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
};

export default App;
