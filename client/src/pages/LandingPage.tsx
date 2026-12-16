import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  Compass,
  FileCheck2,
  Lock,
  Moon,
  Send,
  ShieldCheck,
  Sparkles,
  Sun,
} from 'lucide-react';
import { useThemeStore } from '../store/useThemeStore';

const WORKFLOW_STEPS = [
  {
    id: 1,
    title: '1. Verify Candidate Career Twin',
    badge: 'Zero Hallucination',
    description:
      'Upload your PDF or DOCX resume. Every extracted skill, project, experience date, notice period, and salary expectation in INR LPA is stored as an editable fact that only you can verify.',
    highlights: [
      'Fact-level audit trail (verified, edited, rejected)',
      'Never fabricates employers, skills, or degrees',
      'Persistent Career Twin memory across applications',
    ],
  },
  {
    id: 2,
    title: '2. India-First ATS Discovery & 9-Criteria Match',
    badge: 'Explainable Scoring',
    description:
      'Discover live opportunities from Greenhouse, Lever, Ashby, Workable, Remotive, and public career pages normalized cleanly into Annual INR and LPA.',
    highlights: [
      'Fresher, Internship, and 0–3 YOE experience filtering',
      'Bengaluru, Hyderabad, Pune, Chennai, Delhi NCR & Remote India hubs',
      'Transparent breakdown across 9 criteria including salary & eligibility',
    ],
  },
  {
    id: 3,
    title: '3. Resume Studio Tailoring & ATS Comparison',
    badge: 'PDF & DOCX Export',
    description:
      'Run keyword gap analysis against any target role, generate tailored fact-grounded resume snapshots, compare ATS deltas side-by-side, and export formatted PDF or DOCX.',
    highlights: [
      'Hallucination guard blocks any unverified skill claims',
      'Real-time ATS missing-keyword diagnostics',
      'Version history and side-by-side comparison',
    ],
  },
  {
    id: 4,
    title: '4. User-Approved Submission & Extension Copilot',
    badge: 'Human-in-the-Loop',
    description:
      'Review tailored cover letters and screening answers before approving submissions—either via idempotent ATS adapters or our Manifest V3 Chrome Extension preview workflow.',
    highlights: [
      'Explicit ApprovedSnapshot consent prior to dispatch',
      'Per-user daily & per-domain hourly rate controls',
      'Manual handoff queue if CAPTCHA or OTP appears (never bypassed)',
    ],
  },
  {
    id: 5,
    title: '5. Recruiter Follow-Ups, Interview Studio & Roadmap',
    badge: '30/60/90-Day Growth',
    description:
      'Track Gmail replies, compose compliant 1-to-1 follow-ups, practice role-specific mock interviews with communication scoring, and build market-driven learning roadmaps.',
    highlights: [
      'HR, Technical, Resume Deep-Dive & System Design mock rounds',
      'Live market demand skill-gap diagnostics from active roles',
      'Structured 30/60/90-day project and milestone plans',
    ],
  },
];

const PRICING_TIERS = [
  {
    name: 'Free Explorer',
    price: '₹0',
    period: '/ month',
    desc: 'Start building a verified Career Twin & discover India-first ATS roles.',
    bullets: ['Up to 5 reviewed applications/day', '20 AI credits/day', 'Resume Studio PDF/DOCX export'],
  },
  {
    name: 'Starter Candidate',
    price: '₹499',
    period: '/ month',
    desc: 'Ideal for freshers and active 0–3 YOE software engineers.',
    bullets: ['Up to 20 applications/day', '100 AI credits/day across 11 agents', 'Chrome Extension (MV3) Greenhouse & Lever autofill'],
  },
  {
    name: 'Pro Autonomous Hunter',
    price: '₹1,499',
    period: '/ month',
    highlighted: true,
    desc: 'Full AI Career Operating System with inbox reply & interview tracking.',
    bullets: ['Up to 50 applications/day', '400 AI credits/day', 'Gmail OAuth reply detection & WhatsApp notifications'],
  },
  {
    name: 'Premium Career OS',
    price: '₹3,999',
    period: '/ month',
    desc: 'High-volume prioritized execution & unlimited comparison history.',
    bullets: ['Up to 150 applications/day', '1,500 AI credits/day', 'Priority BullMQ worker lanes & full data exports'],
  },
];

const FAQS = [
  {
    q: 'Does Hirvanta AI invent skills or submit without my review?',
    a: 'No. Your Career Twin locks every fact to what you verify, our hallucination guard strips ungrounded skill claims, and automated submission requires explicit ApprovedSnapshot review or manual Chrome Extension preview.',
  },
  {
    q: 'Does the platform bypass CAPTCHAs, OTPs, or scrape blocked portals?',
    a: 'Never. Whenever a CAPTCHA, MFA/OTP challenge, or anti-bot gate is detected, automation immediately pauses cleanly and places the application into your Manual Handoff Queue.',
  },
  {
    q: 'Which Indian job workflows are prioritized?',
    a: 'Public and permitted ATS ecosystems—Greenhouse, Lever, Ashby, Workable, Remotive, and JSON-LD company career pages—with Annual CTC / LPA salary normalization and fresher/0–3 YOE filtering.',
  },
  {
    q: 'Can I export or permanently delete my career data?',
    a: 'Yes. You can export your complete Career Twin, resumes, applications, and interview history as portable JSON, or delete all account records at any time.',
  },
];

export const LandingPage: React.FC = () => {
  const [activeStepIdx, setActiveStepIdx] = useState(0);
  const { theme, toggleTheme } = useThemeStore();
  const currentStep = WORKFLOW_STEPS[activeStepIdx];

  return (
    <div className="min-h-screen app-shell bg-slate-950 text-slate-100">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 surface-panel bg-slate-950/90 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center shadow-lg shadow-blue-600/30">
              <Bot className="w-5 h-5 text-white" />
            </div>
            <span className="font-bold text-lg tracking-tight text-adaptive text-white">Hirvanta AI</span>
            <span className="hidden sm:inline-block text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-300 border border-blue-500/30">
              India Career OS
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-slate-300">
            <a href="#workflow" className="hover:text-white transition-colors">Workflow Demo</a>
            <a href="#pricing" className="hover:text-white transition-colors">Pricing (INR)</a>
            <a href="#privacy" className="hover:text-white transition-colors">Privacy &amp; Safety</a>
            <a href="#faq" className="hover:text-white transition-colors">FAQ</a>
          </nav>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={toggleTheme}
              className="h-8 w-8 rounded-lg border border-slate-700/60 text-slate-400 hover:text-blue-400 flex items-center justify-center transition-colors"
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <Link to="/login" className="text-xs font-semibold text-slate-300 hover:text-white px-3 py-2">
              Sign In
            </Link>
            <Link
              to="/register"
              className="btn btn-sm btn-primary bg-blue-600 hover:bg-blue-500 border-0 text-white rounded-xl font-semibold gap-1.5"
            >
              Get Started Free <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="max-w-6xl mx-auto px-6 pt-16 pb-14 text-center space-y-6">
        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-blue-500/10 border border-blue-500/30 text-xs font-semibold text-blue-300">
          <Sparkles className="w-3.5 h-3.5 text-blue-400" />
          Your Career. Autonomously. • Built for Indian Freshers, Graduates &amp; 0–3 YOE Engineers
        </div>

        <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-adaptive text-white max-w-4xl mx-auto leading-tight">
          Your Truth-Grounded{' '}
          <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-600 to-cyan-500 dark:from-blue-400 dark:to-cyan-300">
            AI Career Operating System
          </span>
        </h1>

        <p className="text-slate-400 max-w-2xl mx-auto text-sm sm:text-base leading-relaxed">
          Discover verified ATS roles normalized to INR LPA, maintain a hallucination-free Career Twin,
          tailor ATS-scored resumes in PDF/DOCX, prepare mock interviews, and review every application
          before submission.
        </p>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <Link
            to="/register"
            className="btn btn-primary bg-blue-600 hover:bg-blue-500 border-0 text-white rounded-xl px-7 font-semibold gap-2 shadow-lg shadow-blue-600/30"
          >
            Create Free Account <ArrowRight className="w-4 h-4" />
          </Link>
          <a
            href="#workflow"
            className="btn btn-outline border-slate-700 text-adaptive text-slate-200 hover:bg-slate-900 rounded-xl px-6"
          >
            Explore 5-Step Workflow
          </a>
        </div>
      </section>

      {/* Interactive Real Workflow Demo */}
      <section id="workflow" className="max-w-6xl mx-auto px-6 py-12">
        <div className="surface-panel bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xl font-bold text-adaptive text-white flex items-center gap-2">
                <Compass className="w-5 h-5 text-blue-400" /> End-to-End Architecture Walkthrough
              </h2>
              <p className="text-xs text-slate-400">
                Inspect every step from verified fact extraction to user-approved application dispatch.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {WORKFLOW_STEPS.map((step, idx) => (
              <button
                key={step.id}
                type="button"
                onClick={() => setActiveStepIdx(idx)}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all ${
                  idx === activeStepIdx
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-600/20'
                    : 'surface-subpanel bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
                }`}
              >
                {step.title}
              </button>
            ))}
          </div>

          <div className="surface-subpanel bg-slate-950 border border-slate-800 rounded-2xl p-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-3">
              <span className="badge badge-info badge-outline text-xs">{currentStep.badge}</span>
              <h3 className="text-lg font-bold text-white">{currentStep.title}</h3>
              <p className="text-sm text-slate-300 leading-relaxed">{currentStep.description}</p>
            </div>
            <div className="space-y-2 border-t lg:border-t-0 lg:border-l border-slate-800 pt-4 lg:pt-0 lg:pl-6">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Verified Guarantees
              </div>
              <ul className="space-y-2">
                {currentStep.highlights.map((h) => (
                  <li key={h} className="flex items-start gap-2 text-xs text-slate-300">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span>{h}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* Core Capabilities */}
      <section className="max-w-6xl mx-auto px-6 py-10 grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="surface-panel bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-2">
          <FileCheck2 className="w-6 h-6 text-blue-400" />
          <h3 className="font-bold text-adaptive text-white text-sm">Resume Studio &amp; Career Twin</h3>
          <p className="text-xs text-slate-400">
            ATS keyword scoring, version diffs, missing-skill breakdown, and PDF/DOCX exports strictly grounded in user-verified facts.
          </p>
        </div>
        <div className="surface-panel bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-2">
          <Send className="w-6 h-6 text-emerald-400" />
          <h3 className="font-bold text-adaptive text-white text-sm">Permitted ATS Automation + MV3 Extension</h3>
          <p className="text-xs text-slate-400">
            Greenhouse &amp; Lever extension autofill, idempotency locks, domain rate protection, and instant manual handoff on CAPTCHA/OTP.
          </p>
        </div>
        <div className="surface-panel bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-2">
          <ShieldCheck className="w-6 h-6 text-cyan-400" />
          <h3 className="font-bold text-adaptive text-white text-sm">11 Governed AI Career Agents</h3>
          <p className="text-xs text-slate-400">
            From Job Research to Interview Studio &amp; Career Analytics—every agent enforces Zod schemas, cost budgets, timeouts, and approval gates.
          </p>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="max-w-6xl mx-auto px-6 py-12 space-y-6">
        <div className="text-center space-y-2">
          <h2 className="text-2xl font-bold text-adaptive text-white">Transparent India-First INR Pricing</h2>
          <p className="text-xs text-slate-400">
            Start free with zero credit card required. Upgrade via Razorpay when configured.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
          {PRICING_TIERS.map((tier) => (
            <div
              key={tier.name}
              className={`rounded-2xl p-6 border flex flex-col justify-between ${
                tier.highlighted
                  ? 'bg-gradient-to-b from-blue-50 to-white border-blue-300 shadow-sm dark:from-blue-950/50 dark:to-slate-900 dark:border-blue-500/40'
                  : 'surface-panel bg-slate-900 border-slate-800'
              }`}
            >
              <div>
                <h3 className="font-bold text-adaptive text-white text-base">{tier.name}</h3>
                <div className="flex items-baseline gap-1 mt-2">
                  <span className="text-3xl font-bold text-adaptive text-white">{tier.price}</span>
                  <span className="text-xs text-slate-400">{tier.period}</span>
                </div>
                <p className="text-xs text-slate-400 mt-2">{tier.desc}</p>
                <ul className="space-y-2 mt-4 pt-4 border-t border-slate-800">
                  {tier.bullets.map((b) => (
                    <li key={b} className="flex items-start gap-2 text-xs text-slate-300">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <Link
                to="/register"
                className="btn btn-sm btn-primary bg-blue-600 hover:bg-blue-500 border-0 text-white rounded-xl mt-6 w-full"
              >
                Start Free
              </Link>
            </div>
          ))}
        </div>
      </section>

      {/* Privacy & Compliance */}
      <section id="privacy" className="max-w-6xl mx-auto px-6 py-8">
        <div className="surface-panel bg-slate-900 border border-slate-800 rounded-2xl p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="font-bold text-adaptive text-white text-base flex items-center gap-2">
              <Lock className="w-4 h-4 text-emerald-400" /> Privacy, DPDP/GDPR Portability &amp; Ethics
            </h3>
            <p className="text-xs text-slate-400 max-w-3xl">
              Encrypted OAuth tokens, NoSQL injection sanitization, strict per-user tenant isolation, one-click portable JSON export, and password-verified permanent account deletion.
            </p>
          </div>
          <Link to="/register" className="btn btn-sm btn-outline border-slate-700 text-adaptive text-slate-200 rounded-xl shrink-0">
            Create Free Account
          </Link>
        </div>
      </section>

      {/* FAQs */}
      <section id="faq" className="max-w-6xl mx-auto px-6 py-10 space-y-4">
        <h2 className="text-xl font-bold text-adaptive text-white text-center">Frequently Asked Questions</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {FAQS.map((item) => (
            <div key={item.q} className="surface-panel bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-1.5">
              <h3 className="text-sm font-semibold text-adaptive text-white">{item.q}</h3>
              <p className="text-xs text-slate-400 leading-relaxed">{item.a}</p>
            </div>
          ))}
        </div>
      </section>

      <footer className="border-t border-slate-800/80 py-6 text-center text-xs text-slate-500">
        Hirvanta AI — Your Career. Autonomously. • Built with transparency, human approval, and verified career intelligence.
      </footer>
    </div>
  );
};
