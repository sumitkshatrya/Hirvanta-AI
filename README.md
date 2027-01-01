# Hirvanta AI

### Your Career. Autonomously.

> **Your Career. Autonomously.** — Verified Discovery. Truthful Tailoring. Audited Autonomous Applications.

Hirvanta AI is a full-stack, multi-tenant autonomous career automation SaaS platform built with TypeScript, React, Express, MongoDB, Redis/BullMQ, and Playwright. Following candidate onboarding and resume verification, the platform discovers live job listings across official ATS APIs and permitted feeds, scores candidate fit with explainable weighted criteria, generates truthful tailored PDF/DOCX resumes and cover letters, submits applications via API and Playwright adapters with strict CAPTCHA/manual-handoff safeguards, monitors Gmail/SMTP replies for interview invitations, and logs every action to an isolated audit trail.

---

## Key Capabilities

### 1. Autonomous Job Discovery & Listing Verification
- **Supported Sources**: Greenhouse Job Board API, Lever Postings API, Ashby Public Job Board API, Workable Public API, Remotive, Arbeitnow, Jobicy, RemoteOK, WeWorkRemotely, and YC/HN hiring feeds.
- **Compliance-First Feeds**: LinkedIn, Indeed, and Naukri return empty results unless authorized/partner integrations are configured (zero hardcoded jobs, zero anti-bot bypass).
- **Deduplication & Availability Checks**: SHA-256 deduplication (`duplicateHash`), first-seen (`discoveredAt`) and last-verified (`lastVerifiedAt`) timestamps, and live HTTP verification (`200` vs `404`/`410`/closed-text expiry detection).

### 2. Explainable AI Job Matching Engine
- Weighted multi-factor evaluation blended with optional semantic similarity:
  - **Skills**: `35%`
  - **Experience**: `25%`
  - **Job Title**: `15%`
  - **Location**: `10%`
  - **Seniority**: `10%`
  - **Keywords**: `5%`
- Produces explainable outputs: matched skills, missing skills, employment-type and salary compatibility, `reasonsForMatching`, `reasonsForRejection`, and `applicationRecommendation` with user-configurable minimum match thresholds.

### 3. Truthful AI Resume Intelligence & Document Export
- Parses **PDF** (`pdf-parse`) and **DOCX** (`mammoth`) resumes into structured work history, education, skills, and project experience while preserving immutable original resume records.
- Performs ATS keyword coverage and resume quality scoring (`atsScore`, `matchedKeywords`, `missingKeywords`, `qualityScore`).
- Exports job-tailored resumes as **PDF** (`pdfkit`) and **DOCX** (`docx`) without inventing employment history, dates, degrees, or unverified skills.

### 4. Modular Autonomous Application Engine
- **Submission Adapters**:
  - `GreenhouseSubmissionAdapter` & `LeverSubmissionAdapter` (official API submission when board/API credentials are configured, with Playwright fallback).
  - `PlaywrightBrowserAdapter` (maps verified candidate fields, uploads PDF resume, verifies POST responses/DOM/URL employer confirmation receipts).
- **Safety, Idempotency & Manual Handoff**:
  - Atomic database submission locks and `idempotencyKey` tracking prevent duplicate submissions.
  - Automatically pauses into `manual_handoff` status on CAPTCHA, login/MFA gates, missing mandatory unverified fields, prohibited domains, or uncertain submission outcomes.
  - Never marks an application `applied` without employer confirmation evidence (`POST /api/applications/:id/complete-handoff` allows users to submit manual confirmations with an employer receipt ID).

### 5. Communications, Multi-Agent Queues & Security
- **Email & Interview Intelligence**: Gmail OAuth2 inbox synchronization (`/api/email/sync`), SMTP credential verification (`transporter.verify()`), automatic interview/assessment/rejection classification, calendar link extraction, and reply draft generation.
- **WhatsApp Business Cloud**: Live credential and template verification via Meta Graph API (`WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`).
- **Background Worker Architecture**: 16 standardized queue channels (`QUEUE_NAMES`) backed by **BullMQ + Redis** (`ioredis`) with dead-letter queues and automatic **MongoDB Persistent Queue** (`BackgroundTask`) fallback when Redis is not configured.
- **Multi-Tenant Security**: JWT authentication, `bcrypt` password hashing (cost 12), AES-256-GCM credential encryption (`crypto.ts`), tenant isolation middleware, RBAC (`admin` routes), strict production CORS allowlist, and rate limiting.
- **21-View Responsive UI**: React 18 + Tailwind CSS + DaisyUI interface supporting Dark & Light themes across desktop, tablet, and mobile viewports.

### 6. AI Career Intelligence Suite (Phases 9–19)
- **Job Scam Screening**: Versioned risk assessment (`insufficient_evidence`, `no_detected_signals`, `review_required`, `high_risk`), ATS host recognition, pre-dispatch blocking, false-positive reporting, and automatic reassessment on listing edits.
- **Company Research**: Domain & ID disambiguation, 24h cached public facts with `sourceUrl` & retrieval dates, conflict/stale/unknown flags, and isolated per-user private notes.
- **Adaptive AI Mock Interviews & Career Coach**: English & Hinglish mock rounds with transparent rubrics and grounded sample answers, 30/60/90-day skill-gap roadmaps respecting weekly hour budgets, and evidence-linked coaching with explicit memory controls.
- **Salary Negotiation, Follow-Up & Analytics**: Deterministic INR/LPA/monthly offer comparison with unsent counteroffer drafts, timezone/working-day recruiter follow-up assistant, deduplicated cohort analytics with formula-safe CSV export, opt-in Resume A/B experiments, and Mobile PWA offline shell.

---

## Monorepo Architecture

```text
hirvanta/
├── client/                 # React 18 + Vite + TypeScript + Tailwind CSS + DaisyUI + Zustand
├── server/                 # Node.js + Express + TypeScript + Mongoose + Playwright + PDFKit + DOCX
├── workers/                # Standalone BullMQ + MongoDB background worker engine
├── shared/                 # Shared TypeScript interfaces, constants (QUEUE_NAMES), and Zod schemas
├── infrastructure/docker/  # Multi-stage Dockerfiles for client (Nginx), server, and Playwright workers
├── .github/workflows/      # GitHub Actions CI/CD pipeline (build, Playwright deps, Vitest suites)
├── docker-compose.yml      # Full-stack orchestration (MongoDB, Redis, API, Workers, Client)
├── render.yaml             # Render Blueprint for one-click cloud deployment
└── package.json            # Root npm workspaces manifest
```

---

## Quick Start (Local Development)

### Prerequisites
- **Node.js 20+** (Node.js `22` recommended)
- **MongoDB** (local instance or MongoDB Atlas `MONGODB_URI`)
- *(Optional)* **Redis** for BullMQ distributed queues (falls back cleanly to MongoDB persistent queues if omitted)

### 1. Install Dependencies & Build Workspaces
```bash
npm install
npm run build:shared
npm run build:server
npm run build:workers
```

### 2. Configure Environment Variables
Copy the environment template and fill in your credentials (never commit `.env`):
```bash
cp .env.example .env
```

The API and worker share the same configuration. Environment variables supplied by the host take priority. Development reads `.env.development`, then the root `.env`, then `server/.env` for missing settings. Start production with `NODE_ENV=production` in the host environment. Production secrets come from the host or an optional root `.env.production`. A local production run can also read just `GOOGLE_REDIRECT_URI_PROD` from the root `.env` when no public host or callback override is supplied. Use a separate development database and separate credentials to keep local automation away from production accounts.

For Gmail, register both callback URLs with the Google OAuth client. Set `GOOGLE_REDIRECT_URI_DEV` and `GOOGLE_REDIRECT_URI_PROD` in the root `.env`. The matching variable takes priority over the legacy `GOOGLE_REDIRECT_URI`. Local Docker Compose uses the development URL by default.

- Local development uses `http://localhost:5000/api/auth/google/callback`.
- The current Render deployment uses `https://autoapply-ai-p5e3.onrender.com/api/auth/google/callback`.

Render supplies `RENDER_EXTERNAL_URL`. For the combined web service leave `GOOGLE_REDIRECT_URI`, `FRONTEND_URL`, `CORS_ORIGIN` and `VITE_API_URL` unset in Render. For an independent frontend set `FRONTEND_URL` to its public origin and configure its API base separately. Non-Render hosts can set `PUBLIC_API_URL` to the public API origin.

Key environment variables in [`.env.example`](.env.example):
| Variable | Purpose | Required |
| :--- | :--- | :--- |
| `MONGODB_URI` | MongoDB / Atlas connection string | Yes |
| `JWT_SECRET` | Secret for signing auth & OAuth state JWTs | Yes (Production) |
| `ENCRYPTION_KEY` | 32-byte hex or secret string for AES-256-GCM credentials | Yes (Production) |
| `CORS_ORIGIN` | Additional comma-separated allowed frontend origins | Optional on Render |
| `GEMINI_API_KEY` | Google Gemini API key (`AI_PROVIDER=gemini`) | Recommended |
| `OPENAI_API_KEY` | OpenAI key fallback (`AI_PROVIDER=openai`) | Optional |
| `REDIS_URL` | Redis URL for BullMQ (`redis://` or `rediss://`) | Optional |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Gmail OAuth inbox sync & reply drafts | Optional |
| `SMTP_USER` / `SMTP_PASS` | Verified SMTP email alerts | Optional |
| `WHATSAPP_PHONE_NUMBER_ID` / `WHATSAPP_ACCESS_TOKEN` | Meta WhatsApp Business Cloud API | Optional |

### 3. Run the Development Servers
```bash
# Terminal 1: Backend API Server (Port 5000)
npm run dev:server

# Terminal 2: Background Worker Engine
npm run dev:workers

# Terminal 3: Frontend Client (Port 3000)
npm run dev:client
```
Open [http://localhost:3000](http://localhost:3000), create an account on `/register`, and complete the Onboarding Wizard.

---

## Building & Running Automated Tests

```bash
# Build all packages (shared -> server -> workers -> client)
npm run build

# Typecheck React client
npx tsc --noEmit --project client/tsconfig.json

# Run all automated Vitest suites (server, workers, and client)
npm test
```

Individual test commands:
- `npm run test:server` — API security/RBAC/CORS, Playwright application engine, job discovery & HTTP verification, matching, resume intelligence/parsing, email/recruiter compliance, and crypto.
- `npm run test:workers` — Worker task schema, queue constants, locking transitions, and payload validation. *(Requires `server` to be built via `npm run build:server` first.)*
- `npm run test:client` — Theme & auth stores, UI components, and React page SSR smoke tests.

---

## Deployment

### Option 1: Render Blueprint (Recommended for Quick Cloud Hosting)
This repository includes [`render.yaml`](render.yaml) to deploy the monolithic web service (serving the compiled React SPA, REST API, `/health` probe, and autopilot loop on a single URL):
1. Push to GitHub and open [Render Dashboard](https://dashboard.render.com) → **New +** → **Blueprint**.
2. Connect your repository (`main` branch).
3. Provide `MONGODB_URI`, `GEMINI_API_KEY`, and any optional integration keys (`JWT_SECRET` and `ENCRYPTION_KEY` auto-generate).
4. Keep `AUTOPILOT_EXECUTION=inline` for a single web service. The API runs manual cycles locally and schedules recurring cycles while awake. Sleeping instances cannot run timers. For dedicated workers, use Docker Compose or start `node workers/dist/index.js` with the same MongoDB and Redis settings as the API and unset `AUTOPILOT_EXECUTION`.
5. Use the exact existing database name in `MONGODB_URI`. Earlier versions lowercased the name and replaced spaces with underscores. Check this before upgrading to avoid switching databases.

#### Integration checks

- Keep the existing `ENCRYPTION_KEY` stable across restarts and workers. If a saved Gmail token cannot be decrypted, reconnect Gmail from Integrations. SMTP verification alone does not grant inbox access.
- Register `https://<your-host>/api/auth/google/callback` with the Google OAuth client. Render derives the callback from `RENDER_EXTERNAL_URL` unless a public `GOOGLE_REDIRECT_URI_PROD` or legacy `GOOGLE_REDIRECT_URI` overrides it.
- In WhatsApp Center, replace rejected Meta tokens for the connected account. A saved account takes precedence over the server token. For inbound webhooks, set `WHATSAPP_APP_SECRET` and `WHATSAPP_WEBHOOK_VERIFY_TOKEN` and configure `/api/whatsapp/webhook`.
- For custom DNS, `MONGO_DNS_SERVERS` accepts comma-separated resolver IPs. Leave it unset to use system settings. On Windows the app checks adapter DNS if Node only sees loopback and the MongoDB SRV lookup fails.
- On a submission marked uncertain, check the employer portal or confirmation email before retrying. The application tests use a local employer form and mocked API responses.

### Option 2: Docker Compose (Full Microservice Stack)
Starts **MongoDB 7.0**, **Redis 7**, **API Server**, **Playwright Workers** (`mcr.microsoft.com/playwright`), and **Nginx Client**:
```bash
docker compose up -d --build
```
- **Web UI**: [http://localhost:3000](http://localhost:3000)
- **Health Endpoint**: [http://localhost:5000/health](http://localhost:5000/health)

---

## Compliance & Safeguards
- No CAPTCHA solving or anti-bot circumvention (`manual_handoff` workflow pauses safely for user action).
- No unauthorized scraping of restricted job boards; prefers official public ATS APIs and permitted feeds.
- Strictly truthful resume tailoring with immutable snapshot archiving (`ApprovedSnapshot`).
- Mandatory opt-out support in 1-to-1 recruiter outreach communications.
