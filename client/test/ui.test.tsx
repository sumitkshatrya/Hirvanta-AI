import React from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, beforeEach } from 'vitest';
import { Briefcase } from 'lucide-react';
import { useThemeStore } from '../src/store/useThemeStore';
import { useAuthStore } from '../src/store/useAuthStore';
import { MetricCard } from '../src/components/MetricCard';
import { StatusPill } from '../src/components/StatusPill';
import { LandingPage } from '../src/pages/LandingPage';
import { LoginPage } from '../src/pages/LoginPage';
import { RegisterPage } from '../src/pages/RegisterPage';
import { BillingPage } from '../src/pages/BillingPage';
import { DiscoverJobsPage } from '../src/pages/DiscoverJobsPage';
import { ApplicationReviewModal } from '../src/components/ApplicationReviewModal';
import { CareerTwinPanel } from '../src/components/CareerTwinPanel';
import { ResumeStudioPanel } from '../src/components/ResumeStudioPanel';
import { InterviewStudioPanel } from '../src/components/InterviewStudioPanel';
import { CareerGrowthPage } from '../src/pages/CareerGrowthPage';
import { AIAgentsPage } from '../src/pages/AIAgentsPage';
import { StartupsPage } from '../src/pages/StartupsPage';
import { Sidebar } from '../src/components/Sidebar';
import { OffersPage } from '../src/pages/OffersPage';
import { RejectionsPage } from '../src/pages/RejectionsPage';
import { ApplicationsPage } from '../src/pages/ApplicationsPage';
import { ApplicationDetailModal } from '../src/components/ApplicationDetailModal';

describe('Frontend Stores, Components & UI Screens', () => {
  beforeEach(() => {
    useThemeStore.getState().setTheme('dark');
    useAuthStore.getState().logout();
  });

  it('toggles theme mode cleanly between dark and light in useThemeStore', () => {
    expect(useThemeStore.getState().theme).toBe('dark');
    useThemeStore.getState().toggleTheme();
    expect(useThemeStore.getState().theme).toBe('light');
    useThemeStore.getState().toggleTheme();
    expect(useThemeStore.getState().theme).toBe('dark');
  });

  it('sets and clears authenticated user session in useAuthStore', () => {
    useAuthStore.getState().setAuth(
      {
        id: 'user-1',
        fullName: 'Alex Rivera',
        email: 'alex@example.com',
        role: 'candidate',
        subscriptionTier: 'pro',
      },
      'jwt-token-123'
    );

    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(useAuthStore.getState().user?.email).toBe('alex@example.com');

    useAuthStore.getState().logout();
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().user).toBeNull();
  });

  it('renders MetricCard and StatusPill including manual_handoff state', () => {
    const cardHtml = renderToString(
      <MetricCard
        label="Verified Submissions"
        value={42}
        subtext="Last 30 days"
        icon={Briefcase}
        color="emerald"
      />
    );
    expect(cardHtml).toContain('Verified Submissions');
    expect(cardHtml).toContain('42');

    const handoffHtml = renderToString(<StatusPill status="manual_handoff" />);
    expect(handoffHtml).toContain('manual handoff');
  });

  it('renders Landing, Login, Register, and Billing pages cleanly without runtime errors', () => {
    const landingHtml = renderToString(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>
    );
    expect(landingHtml).toContain('Hirvanta AI');
    expect(landingHtml).toContain('Your Career. Autonomously.');
    expect(landingHtml).toContain('Transparent India-First INR Pricing');
    expect(landingHtml).toContain('End-to-End Architecture Walkthrough');
    expect(landingHtml).toContain('Privacy, DPDP/GDPR Portability');
    expect(landingHtml).toContain('Frequently Asked Questions');

    const loginHtml = renderToString(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    );
    expect(loginHtml).toContain('Sign In');

    const registerHtml = renderToString(
      <MemoryRouter>
        <RegisterPage />
      </MemoryRouter>
    );
    expect(registerHtml).toContain('Create Account');

    const billingHtml = renderToString(
      <MemoryRouter>
        <BillingPage />
      </MemoryRouter>
    );
    expect(billingHtml).toContain('Starter Candidate');
    expect(billingHtml).toContain('Pro Autonomous Hunter');
  });

  it('renders ApplicationReviewModal with explicit approval controls and disabled submit before consent', () => {
    const modalHtml = renderToString(
      <ApplicationReviewModal
        application={{
          _id: 'app-1',
          submissionMethod: 'greenhouse_api',
          coverLetter: 'Dear Stripe Hiring Team...',
          answers: [{ question: 'Are you authorized?', answer: 'Yes' }],
          tailoredResumeContent: '# Jane Doe\nVerified Resume',
          tailoredResumeId: { atsScore: 88 },
        }}
        job={{
          title: 'Full Stack Engineer',
          company: 'Stripe',
          applicationUrl: 'https://boards.greenhouse.io/stripe/jobs/1',
        }}
        onClose={() => {}}
        onSubmitted={() => {}}
      />
    );
    expect(modalHtml).toContain('Review &amp; Approve Application');
    expect(modalHtml).toContain('Dear Stripe Hiring Team...');
    expect(modalHtml).toContain('Are you authorized?');
    expect(modalHtml).toContain('Approve &amp; Submit');
    expect(modalHtml).toContain('disabled=""');
  });

  it('renders DiscoverJobsPage with India-first filters (India & Remote, Fresher & 0-1 YOE, Min CTC LPA)', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const html = renderToString(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DiscoverJobsPage />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(html).toContain('India &amp; Remote');
    expect(html).toContain('Fresher &amp; 0-1 YOE');
    expect(html).toContain('0 Years (Fresher)');
    expect(html).toContain('10 Years YOE');
    expect(html).toContain('30 Years YOE');
    expect(html).toContain('Write YOE');
    expect(html).toContain('Min CTC (Any)');
    expect(html).toContain('6+ LPA');
    expect(html).toContain('Verified ATS Only');
  });

  it('renders CareerTwinPanel and ResumeStudioPanel cleanly', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const html = renderToString(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <CareerTwinPanel />
          <ResumeStudioPanel />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(html).toContain('AI Career Twin &amp; Fact Verification');
    expect(html).toContain('Resume Studio — ATS Analysis, Tailoring &amp; Export');
    expect(html).toContain('Run ATS &amp; Missing Skill Check');
  });

  it('renders InterviewStudioPanel and CareerGrowthPage cleanly', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const html = renderToString(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <InterviewStudioPanel />
          <CareerGrowthPage />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(html).toContain('AI Interview Studio — Mock Rounds &amp; Scoring');
    expect(html).toContain('Start Mock Session');
    expect(html).toContain('Career Growth &amp; Skill Intelligence');
    expect(html).toContain('Analyze Skill Gaps &amp; Build Roadmap');
  });

  it('renders Phase 7 Sidebar Career OS navigation and AIAgentsPage cleanly', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const html = renderToString(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <Sidebar isOpen />
          <AIAgentsPage />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(html).toContain('Career Twin');
    expect(html).toContain('Startup Radar');
    expect(html).toContain('Career Growth');
    expect(html).toContain('AI Career Agents');
    expect(html).toContain('Offers Received');
    expect(html).toContain('Rejections');
    expect(html).toContain('Autonomous AI Career Agents (11 Specialized Agents)');
  });

  it('renders interactive MetricCard, OffersPage, RejectionsPage, and ApplicationDetailModal with source/company links', () => {
    const clickableCard = renderToString(
      <MetricCard
        label="Offers Received"
        value={1}
        subtext="Final offers"
        icon={Briefcase}
        color="emerald"
        onClick={() => {}}
      />
    );
    expect(clickableCard).toContain('<button');
    expect(clickableCard).toContain('Offers Received');

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const pagesHtml = renderToString(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <ApplicationsPage />
          <OffersPage />
          <RejectionsPage />
          <ApplicationDetailModal
            application={{
              _id: 'app-offer-1',
              status: 'offer',
              submissionMethod: 'greenhouse_api',
              jobId: {
                _id: 'job-1',
                title: 'Full Stack Developer',
                company: 'Stripe',
                source: 'greenhouse',
                applicationUrl: 'https://boards.greenhouse.io/stripe/jobs/12345',
                companyCareerPageUrl: 'https://boards.greenhouse.io/stripe',
              },
              offerDetails: {
                companyName: 'Stripe',
                emailSubject: 'Offer Letter - Full Stack Developer',
                recruiterEmail: 'talent@stripe.com',
                summary: 'We are pleased to offer you the Full Stack Developer role.',
                compensation: 'INR 28 LPA',
              },
              timeline: [],
            }}
            onClose={() => {}}
          />
        </MemoryRouter>
      </QueryClientProvider>
    );
    const normalizedHtml = pagesHtml.replace(/<!-- -->/g, '');
    expect(normalizedHtml).toContain('Application Tracker');
    expect(normalizedHtml).toContain('Offers Received');
    expect(normalizedHtml).toContain('Rejections &amp; Employer Updates');
    expect(normalizedHtml).toContain('Open Original Job Post');
    expect(normalizedHtml).toContain('Company Direct Career Page');
    expect(normalizedHtml).toContain('https://boards.greenhouse.io/stripe/jobs/12345');
    expect(normalizedHtml).toContain('https://boards.greenhouse.io/stripe');
    expect(normalizedHtml).toContain('Offer Received — Stripe');
    expect(normalizedHtml).toContain('INR 28 LPA');
  });

  it('renders StartupsPage cleanly with Startup Radar filters and discovery CTA', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const html = renderToString(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <StartupsPage />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(html).toContain('Startup Radar');
    expect(html).toContain('Discover &amp; Enrich Startups');
    expect(html).toContain('Recently Founded Only');
    expect(html).toContain('Has Email / Phone');
    expect(html).toContain('Experience: Any');
    expect(html).toContain('Write YOE');
  });
});
