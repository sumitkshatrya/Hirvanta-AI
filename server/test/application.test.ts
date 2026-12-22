import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import axios from 'axios';
import { ConnectorConfiguration } from '../src/models/ConnectorConfiguration';
import { vi, describe, it, expect, beforeAll, afterAll } from 'vitest';
import { ApplicationGenerationService } from '../src/services/ApplicationGenerationService';
import { GreenhouseSubmissionAdapter, LeverSubmissionAdapter, PlaywrightBrowserAdapter } from '../src/services/ApplicationSubmissionService';
import { ResumeIntelligenceService } from '../src/services/ResumeIntelligenceService';

describe('AI Application Generation & Real Playwright Browser Submission Engine', () => {
  const genService = new ApplicationGenerationService();
  const resumeService = new ResumeIntelligenceService();

  let server: http.Server;
  let baseUrl = '';
  let samplePdfPath = '';
  let lastSubmittedPayload = '';

  const mockProfile: any = {
    userId: '507f1f77bcf86cd799439011',
    fullName: 'Jane Doe',
    email: 'jane@example.com',
    phone: '+1 555-0199',
    country: 'United States',
    currentLocation: 'San Francisco, CA',
    headline: 'Senior Full Stack Engineer',
    yearsOfExperience: 6,
    skills: [
      { name: 'TypeScript', level: 'advanced' },
      { name: 'React', level: 'advanced' },
      { name: 'Node.js', level: 'advanced' },
    ],
    workHistory: [
      {
        company: 'CloudCore',
        role: 'Full Stack Engineer',
        startDate: '2021-01',
        endDate: 'Present',
        current: true,
        description: 'Built TypeScript services.',
        achievements: ['Reduced API latency by 35%'],
        technologiesUsed: ['TypeScript', 'Node.js'],
      },
    ],
    education: [
      {
        institution: 'State University',
        degree: 'B.S.',
        fieldOfStudy: 'Computer Science',
        startDate: '2016',
        endDate: '2020',
      },
    ],
    projects: [{ name: 'CloudScale Platform', description: 'Microservices engine', technologiesUsed: ['React'] }],
    preferences: {
      workAuthorization: ['US Citizen'],
      noticePeriodDays: 30,
      minSalary: 140000,
      currency: 'USD',
      workplaceType: 'remote',
    },
  };

  const mockJob: any = {
    _id: '607f1f77bcf86cd799439022',
    title: 'Senior Full Stack Engineer',
    company: 'Stripe',
    skillsRequired: ['TypeScript', 'React', 'Node.js'],
    applicationUrl: 'https://boards.greenhouse.io/stripe/jobs/1234',
  };

  beforeAll(async () => {
    // Generate a genuine PDF resume buffer for Playwright file upload testing
    const pdfBuf = await resumeService.buildPdfBuffer(
      {
        tailoredHeadline: 'Senior Full Stack Engineer',
        tailoredSummary: 'Experienced TypeScript and React engineer.',
        highlightedSkills: ['TypeScript', 'React', 'Node.js'],
      } as any,
      {
        fullName: mockProfile.fullName,
        email: mockProfile.email,
        phone: mockProfile.phone,
        location: mockProfile.currentLocation,
        workHistory: mockProfile.workHistory,
        education: mockProfile.education,
      }
    );
    samplePdfPath = path.join(os.tmpdir(), `hirvanta-test-resume-${Date.now()}.pdf`);
    fs.writeFileSync(samplePdfPath, pdfBuf);

    server = http.createServer((req, res) => {
      if (req.method === 'GET' && req.url === '/apply-ok') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(`
          <!doctype html>
          <html>
            <body>
              <h1>Apply to Sandbox Corp</h1>
              <form id="app-form">
                <label for="fname">First Name</label>
                <input id="fname" name="first_name" type="text" required />
                <label for="lname">Last Name</label>
                <input id="lname" name="last_name" type="text" required />
                <label for="email">Email</label>
                <input id="email" name="email" type="email" required />
                <label for="phone">Phone</label>
                <input id="phone" name="phone" type="tel" />
                <label for="resume">Resume (PDF)</label>
                <input id="resume" name="resume" type="file" accept=".pdf" />
                <label for="cover">Cover Letter</label>
                <textarea id="cover" name="cover_letter"></textarea>
                <button type="submit">Submit Application</button>
              </form>
              <div id="status"></div>
              <script>
                document.getElementById('app-form').addEventListener('submit', async (e) => {
                  e.preventDefault();
                  const fd = new FormData(e.target);
                  const resp = await fetch('/submit-ok', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      first_name: fd.get('first_name'),
                      email: fd.get('email'),
                      hasFile: fd.get('resume') && fd.get('resume').size > 0
                    })
                  });
                  const data = await resp.json();
                  document.getElementById('status').innerText =
                    'Thank you for applying! Confirmation ID: ' + data.confirmationId;
                });
              </script>
            </body>
          </html>
        `);
        return;
      }

      if (req.method === 'POST' && req.url === '/submit-ok') {
        let body = '';
        req.on('data', (chunk) => (body += chunk));
        req.on('end', () => {
          lastSubmittedPayload = body;
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, confirmationId: 'CONF-TEST-9001' }));
        });
        return;
      }

      if (req.method === 'GET' && req.url === '/apply-captcha') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(`
          <html><body>
            <form>
              <input name="email" type="email" />
              <div class="g-recaptcha" data-sitekey="test">Verify you are human</div>
              <button type="submit">Submit</button>
            </form>
          </body></html>
        `);
        return;
      }

      if (req.method === 'GET' && req.url === '/apply-missing-required') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(`
          <html><body>
            <form>
              <label for="email">Email</label>
              <input id="email" name="email" type="email" required />
              <label for="secret_clearance">Security Clearance Number</label>
              <input id="secret_clearance" name="security_clearance_id" type="text" required />
              <button type="submit">Submit Application</button>
            </form>
          </body></html>
        `);
        return;
      }

      if (req.method === 'GET' && req.url === '/apply-uncertain') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(`
          <html><body>
            <form action="/submit-silent" method="POST">
              <label for="email">Email</label>
              <input id="email" name="email" type="email" required />
              <button type="submit">Submit</button>
            </form>
          </body></html>
        `);
        return;
      }

      if (req.method === 'POST' && req.url === '/submit-silent') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html><body><p>Request processed.</p></body></html>');
        return;
      }

      res.writeHead(404);
      res.end('Not found');
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as any;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    if (samplePdfPath && fs.existsSync(samplePdfPath)) {
      fs.unlinkSync(samplePdfPath);
    }
  });

  it('should generate professional truthful cover letter citing candidate facts', async () => {
    const letter = await genService.generateCoverLetter(mockProfile, mockJob);

    expect(letter).toContain('Stripe');
    expect(letter).toContain('Jane Doe');
    expect(letter).toContain('Senior Full Stack Engineer');
    expect(letter).not.toContain('undefined');
  });

  it('should generate truthful answers for ATS questionnaire', async () => {
    const answers = await genService.generateTruthfulAnswers(mockProfile, mockJob);

    expect(answers).toBeInstanceOf(Array);
    expect(answers.length).toBeGreaterThanOrEqual(5);

    const authAnswer = answers.find((a) => a.question.includes('legally authorized'));
    expect(authAnswer?.answer).toContain('US Citizen');

    const noticeAnswer = answers.find((a) => a.question.includes('notice period'));
    expect(noticeAnswer?.answer).toContain('30 days');
  });

  it('does not attempt a second submission after an ambiguous ATS response', async () => {
    vi.stubEnv('GREENHOUSE_JOB_BOARD_API_KEY', 'sandbox');
    vi.stubEnv('LEVER_POSTINGS_API_KEY', 'sandbox');
    vi.spyOn(ConnectorConfiguration, 'findOne').mockResolvedValue(null);
    const browser = vi.spyOn(PlaywrightBrowserAdapter.prototype, 'submit').mockRejectedValue(new Error('Duplicate submission'));
    const api = vi.spyOn(axios, 'post').mockResolvedValueOnce({ status: 200, data: {} })
      .mockRejectedValueOnce(new Error('timeout'));
    try {
      const job = { ...mockJob, rawData: { boardToken: 'sandbox', companySlug: 'sandbox' } };
      for (const adapter of [new GreenhouseSubmissionAdapter(), new LeverSubmissionAdapter()]) {
        const receipt = await adapter.submit({} as any, job as any, mockProfile, { resumeFilePath: samplePdfPath });
        expect(receipt).toMatchObject({ success: false, uncertainOutcome: true, requiresManualHandoff: true });
        expect(receipt.confirmationId).toBeUndefined();
      }
      expect(api).toHaveBeenCalledTimes(2);
      expect(browser).not.toHaveBeenCalled();
    } finally {
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
    }
  });

  it('validates the sandbox form without submitting in dry-run mode', async () => {
    lastSubmittedPayload = '';
    const receipt = await new PlaywrightBrowserAdapter().submit(
      { _id: '707f1f77bcf86cd799439090', answers: [], coverLetter: 'Sandbox validation' } as any,
      { ...mockJob, applicationUrl: baseUrl + '/apply-ok' } as any,
      mockProfile,
      { resumeFilePath: samplePdfPath, dryRun: true }
    );
    expect(receipt.logs.some(entry => entry.step === 'dry_run')).toBe(true);
    expect(receipt.success).toBe(false);
    expect(lastSubmittedPayload).toBe('');
  }, 60000);

  it('should launch Playwright, map fields, upload PDF resume, submit, and verify real employer confirmation ID', async () => {
    const adapter = new PlaywrightBrowserAdapter();
    const sandboxJob: any = {
      ...mockJob,
      company: 'Sandbox Corp',
      applicationUrl: `${baseUrl}/apply-ok`,
    };
    const mockApp: any = {
      _id: '707f1f77bcf86cd799439099',
      coverLetter: 'Excited to contribute to Sandbox Corp.',
      answers: [],
    };

    const receipt = await adapter.submit(mockApp, sandboxJob, mockProfile, {
      resumeFilePath: samplePdfPath,
    });

    expect(receipt.success).toBe(true);
    expect(receipt.verified).toBe(true);
    expect(receipt.confirmationId).toBe('CONF-TEST-9001');
    expect(lastSubmittedPayload).toContain('Jane');
    expect(lastSubmittedPayload).toContain('jane@example.com');
    expect(lastSubmittedPayload).toContain('"hasFile":true');
    expect(receipt.logs.some((l) => l.step === 'verified_confirmation')).toBe(true);
  }, 60000);

  it('should detect CAPTCHA via Playwright and trigger manual handoff without bypassing', async () => {
    const adapter = new PlaywrightBrowserAdapter();
    const captchaJob: any = {
      ...mockJob,
      applicationUrl: `${baseUrl}/apply-captcha`,
    };

    const receipt = await adapter.submit(
      { _id: '707f1f77bcf86cd799439098', coverLetter: 'Test', answers: [] } as any,
      captchaJob,
      mockProfile,
      { resumeFilePath: samplePdfPath }
    );

    expect(receipt.success).toBe(false);
    expect(receipt.requiresManualHandoff).toBe(true);
    expect(receipt.handoffReason?.toLowerCase()).toContain('captcha');
  }, 60000);

  it('should halt for manual handoff when mandatory unverified field is encountered', async () => {
    const adapter = new PlaywrightBrowserAdapter();
    const requiredJob: any = {
      ...mockJob,
      applicationUrl: `${baseUrl}/apply-missing-required`,
    };

    const receipt = await adapter.submit(
      { _id: '707f1f77bcf86cd799439097', coverLetter: 'Test', answers: [] } as any,
      requiredJob,
      mockProfile,
      { resumeFilePath: samplePdfPath }
    );

    expect(receipt.success).toBe(false);
    expect(receipt.requiresManualHandoff).toBe(true);
    expect(receipt.handoffReason).toContain('Security Clearance Number');
  }, 60000);

  it('should mark uncertain submission outcomes for manual handoff instead of faking success', async () => {
    const adapter = new PlaywrightBrowserAdapter();
    const uncertainJob: any = {
      ...mockJob,
      applicationUrl: `${baseUrl}/apply-uncertain`,
    };

    const receipt = await adapter.submit(
      { _id: '707f1f77bcf86cd799439096', coverLetter: 'Test', answers: [] } as any,
      uncertainJob,
      mockProfile,
      { resumeFilePath: samplePdfPath }
    );

    expect(receipt.success).toBe(false);
    expect(receipt.uncertainOutcome).toBe(true);
    expect(receipt.requiresManualHandoff).toBe(true);
  }, 60000);

  it('should safeguard and trigger manual handoff when anti-bot / protected domain detected', async () => {
    const adapter = new PlaywrightBrowserAdapter();
    const botJob: any = {
      ...mockJob,
      applicationUrl: 'https://www.linkedin.com/jobs/view/9999999',
    };

    const receipt = await adapter.submit({} as any, botJob, mockProfile);
    expect(receipt.success).toBe(false);
    expect(receipt.requiresManualHandoff).toBe(true);
    expect(receipt.failureReason).toContain('anti-bot');
  });
});
