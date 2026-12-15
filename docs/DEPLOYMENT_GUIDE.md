# Hirvanta AI - Production Deployment Guide

## 1. Local Development (All Workspaces)

### Prerequisites
- Node.js 20+ (Node.js 22 or 24 recommended)
- MongoDB running locally or MongoDB Atlas URI (Persistent queue and database store)

```bash
# 1. Install dependencies across all workspaces
npm install

# 2. Build shared contracts
npm run build:shared

# 3. Start development servers concurrently
npm run dev:server
npm run dev:workers
npm run dev:client
```

Client: `http://localhost:3000`
API Server: `http://localhost:5000`

---

## 2. Deploy on Render (Blueprint / One-Click GitHub Deploy — Recommended)

This repository includes [render.yaml](render.yaml) configured to deploy the full-stack monolithic platform (React SPA + Express REST API + 24/7 Autopilot Loop + Persistent MongoDB Task Queue) on Render.

### Step 1: Connect Repository in Render
1. Open the Render Dashboard (`https://dashboard.render.com`).
2. Click **New +** → **Blueprint** (or **Web Service**).
3. Connect `https://github.com/sumitkshatrya/hirvanta-ai` (`main` branch).
4. Render automatically detects `render.yaml`:
   - **Runtime**: Node 22
   - **Build Command**: `npm install --include=dev && npm run build`
   - **Start Command**: `npm start`
   - **Health Check Path**: `/health`

### Step 2: Set Required Secrets in Render Dashboard
Render auto-generates `JWT_SECRET` and `ENCRYPTION_KEY`. Provide your external service credentials during Blueprint setup:
- **Required**:
  - `MONGODB_URI`: MongoDB Atlas connection string (`mongodb+srv://...`) — ensure Atlas Network Access allows Render (`0.0.0.0/0` or Render outbound IPs).
  - `GEMINI_API_KEY`: Google Gemini API key (or set `AI_PROVIDER=openai` and `OPENAI_API_KEY`).
- **Recommended / Optional**:
  - `CORS_ORIGIN`: Your Render URL (`https://<your-service>.onrender.com`) — Render's `RENDER_EXTERNAL_URL` is automatically allowed at runtime.
  - `REDIS_URL`: Optional managed Redis URL for BullMQ (if omitted, `QueueService` operates on the persistent MongoDB queue automatically).
  - `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`: For Gmail OAuth inbox monitoring (set Authorized Redirect URI in Google Cloud Console to `https://<your-service>.onrender.com/api/auth/google/callback`).
  - `SMTP_USER` / `SMTP_PASS`: Gmail App Password for SMTP alerts.
  - `WHATSAPP_PHONE_NUMBER_ID` / `WHATSAPP_WABA_ID` / `WHATSAPP_ACCESS_TOKEN`: Meta WhatsApp Business Cloud credentials.

### Notes for Playwright Browser Automation on Render
- Render's native Node runtime runs API-based ATS submissions (Greenhouse/Lever) cleanly. For full Playwright Chromium form automation in production, deploy the `workers` service using `infrastructure/docker/Dockerfile.workers` (which bundles headless Chromium + system libraries) alongside `REDIS_URL` / `MONGODB_URI`.

---

## 3. Docker Compose Deployment

Deploy the full microservice stack (MongoDB, Redis, API Server, Playwright Workers, Nginx Client):

```bash
docker compose up -d --build
docker compose ps
docker compose logs -f
```
