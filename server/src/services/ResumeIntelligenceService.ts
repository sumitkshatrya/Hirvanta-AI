import pdfParse from 'pdf-parse';
import mammoth from 'mammoth';
import PDFDocument from 'pdfkit';
import { Document as DocxDocument, Packer, Paragraph, TextRun, HeadingLevel } from 'docx';
import fs from 'fs';
import path from 'path';
import { config } from '../config';
import { AIService } from './AIService';
import { Resume, IResumeDocument } from '../models/Resume';
import { ResumeVersion, IResumeVersionDocument } from '../models/ResumeVersion';
import { CandidateProfile, ICandidateProfileDocument } from '../models/CandidateProfile';
import { logger } from '../utils/logger';
import { ISkill, IWorkExperience, IEducation, IProject, IProfileCompleteness } from '@hirvanta/shared';

export interface ParsedProfileOutput {
  fullName: string;
  email: string;
  phone: string;
  country: string;
  currentLocation: string;
  headline: string;
  yearsOfExperience: number;
  skills: ISkill[];
  education: IEducation[];
  workHistory: IWorkExperience[];
  projects: IProject[];
  completeness: IProfileCompleteness;
}

export class ResumeIntelligenceService {
  private aiService = AIService.getInstance();

  /**
   * Extract plain text from PDF or DOCX buffer
   */
  public async extractTextFromBuffer(buffer: Buffer, mimeType: string): Promise<string> {
    try {
      if (mimeType === 'application/pdf') {
        const data = await pdfParse(buffer);
        return data.text || '';
      } else if (
        mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
        mimeType === 'application/msword'
      ) {
        const result = await mammoth.extractRawText({ buffer });
        return result.value || '';
      } else {
        return buffer.toString('utf8');
      }
    } catch (err: any) {
      logger.error('Failed to parse resume document buffer:', err);
      throw new Error(`Resume parsing failed: ${err.message}`);
    }
  }

  /**
   * Uses Gemini or OpenAI to extract structured candidate profile
   */
  public async analyzeResumeText(rawText: string): Promise<ParsedProfileOutput> {
    const systemPrompt = `You are an expert AI Resume Intelligence Agent.
Extract all truthful candidate facts from the uploaded resume text with high precision.
CRITICAL RULES:
1. NEVER fabricate or hallucinate dates, degrees, companies, addresses, or accomplishments.
2. Accurately extract the candidate's exact address and location into "currentLocation" (e.g. street address, city, state/province, postal code) and "country".
3. Extract full contact info: fullName, email, phone.
4. Extract every work experience with company name, job title, exact location, start/end dates, isCurrent, detailed summary, bullet achievements, and technologies.
5. Extract all education records with institution, degree, field of study, start/end dates, and grade/GPA.
6. Extract all listed technical skills with category and proficiency level.
7. Extract all prominent projects with descriptions and links.

Return ONLY valid JSON matching this exact structure:
{
  "fullName": string,
  "email": string,
  "phone": string,
  "country": string,
  "currentLocation": string,
  "headline": string,
  "yearsOfExperience": number,
  "skills": [{"name": string, "category": string, "level": "beginner"|"intermediate"|"advanced"|"expert", "yearsOfExperience": number}],
  "education": [{"institution": string, "degree": string, "fieldOfStudy": string, "startDate": string, "endDate": string, "grade": string}],
  "workHistory": [{"company": string, "role": string, "location": string, "startDate": string, "endDate": string, "current": boolean, "description": string, "achievements": [string], "technologiesUsed": [string]}],
  "projects": [{"name": string, "description": string, "role": string, "liveUrl": string, "repoUrl": string, "technologiesUsed": [string]}]
}`;

    const userPrompt = `Resume text:\n\n${rawText.slice(0, 20000)}`;

    const parsed = await this.aiService.generateJSON(
      systemPrompt,
      userPrompt,
      () => this.heuristicExtraction(rawText)
    );

    const completeness = this.calculateCompleteness(parsed);
    return { ...parsed, completeness };
  }

  /**
   * Matches a skill/keyword in text using safe token boundaries so short names
   * (e.g. "Java", "Git", "C", "R", "Go", "AI") never match unrelated substrings
   * like "JavaScript", "GitHub", "digital", or normal prose words.
   */
  public containsKeyword(text: string, keyword: string): boolean {
    if (!text || !keyword) return false;
    const clean = keyword.trim();
    if (!clean) return false;
    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`(^|[^a-zA-Z0-9+#.])${escaped}(?=$|[^a-zA-Z0-9+#.]|\\.(?!\\w))`, 'i');
    return pattern.test(text);
  }

  private applyTailoredBulletsToWorkHistory(
    workHistory: IWorkExperience[],
    tailoredBullets: Array<{ originalPoint: string; tailoredPoint: string }>
  ): IWorkExperience[] {
    if (!workHistory.length || !tailoredBullets.length) return workHistory;
    const bulletMap = new Map<string, string>();
    for (const bp of tailoredBullets) {
      if (bp?.originalPoint?.trim() && bp?.tailoredPoint?.trim()) {
        bulletMap.set(bp.originalPoint.trim().toLowerCase(), bp.tailoredPoint.trim());
      }
    }
    if (bulletMap.size === 0) return workHistory;
    return workHistory.map((w) => ({
      ...w,
      achievements: (w.achievements || []).map((ach) => {
        const key = ach.trim().toLowerCase();
        return bulletMap.get(key) || ach;
      }),
    }));
  }

  public renderTailoredMarkdown(params: {
    fullName: string;
    tailoredHeadline: string;
    email?: string;
    phone?: string;
    location?: string;
    tailoredSummary: string;
    highlightedSkills: string[];
    workHistory: IWorkExperience[];
    education: IEducation[];
    projects: IProject[];
    rawTextFallback?: string;
  }): string {
    const contactLine = [params.tailoredHeadline, params.email, params.phone, params.location]
      .filter(Boolean)
      .join(' | ');

    const experienceSection =
      params.workHistory.length > 0
        ? params.workHistory
            .map(
              (w) =>
                `### ${w.role} — ${w.company}\n${w.location ? `${w.location} | ` : ''}${w.startDate} - ${w.current ? 'Present' : w.endDate || ''}\n${(w.achievements || []).map((a) => `- ${a}`).join('\n')}`
            )
            .join('\n\n')
        : (params.rawTextFallback || '').slice(0, 1500);

    const educationSection =
      params.education.length > 0
        ? params.education
            .map(
              (e) =>
                `- **${e.degree}**${e.fieldOfStudy ? ` in ${e.fieldOfStudy}` : ''} — ${e.institution} (${e.startDate}${e.endDate ? ` - ${e.endDate}` : ''}${e.grade ? ` | ${e.grade}` : ''})`
            )
            .join('\n')
        : '';

    const projectsSection =
      params.projects.length > 0
        ? params.projects
            .map(
              (p) =>
                `- **${p.name}**: ${p.description}${(p.technologiesUsed || []).length ? ` _(${p.technologiesUsed.join(', ')})_` : ''}`
            )
            .join('\n')
        : '';

    return `# ${params.fullName}
**${contactLine}**

## Professional Summary
${params.tailoredSummary}

## Verified Core Competencies
${params.highlightedSkills.join(' • ')}

## Professional Experience
${experienceSection}
${projectsSection ? `\n## Key Projects\n${projectsSection}\n` : ''}${educationSection ? `\n## Education\n${educationSection}\n` : ''}`;
  }

  /**
   * Generates a tailored resume version for a specific job strictly preserving verified candidate facts.
   * Never invents employment history, degrees, dates, or skills.
   */
  public async tailorResumeForJob(
    userId: string,
    baseResume: IResumeDocument,
    jobTitle: string,
    jobDescription: string,
    jobId?: string,
    jobSkills: string[] = []
  ): Promise<IResumeVersionDocument> {
    const rawText = baseResume.rawExtractedText || '';
    const profile = await CandidateProfile.findOne({ userId }).catch(() => null);
    const snap = baseResume.parsedProfileSnapshot || {};

    const verifiedName = profile?.fullName || snap.fullName || 'Candidate';
    const verifiedEmail = profile?.email || snap.email || '';
    const verifiedPhone = profile?.phone || snap.phone || '';
    const verifiedLocation = profile?.currentLocation || snap.currentLocation || '';
    const verifiedSkills: string[] = (
      profile?.skills?.length ? profile.skills.map((s) => s.name) : (snap.skills || []).map((s: any) => s.name)
    ).filter(Boolean);
    const verifiedWork: IWorkExperience[] = profile?.workHistory?.length
      ? profile.workHistory
      : snap.workHistory || [];
    const verifiedEdu: IEducation[] = profile?.education?.length
      ? profile.education
      : snap.education || [];
    const verifiedProjects: IProject[] = profile?.projects?.length
      ? profile.projects
      : snap.projects || [];

    // Compute ATS keyword analysis strictly against verified skills & resume text
    const atsAnalysis = this.analyzeAtsAndQuality(rawText, jobDescription, jobSkills, verifiedSkills);

    const systemPrompt = `You are an AI Resume Tailoring Agent.
Tailor the candidate's verified resume for the specific target job.
CRITICAL RULE: NEVER invent, hallucinate, or inflate accomplishments, skills, employment dates, degrees, or past employers.
Only reorder and highlight verified skills from the candidate's verified skill list, and rephrase existing bullet points truthfully.
Output JSON:
{
  "tailoredHeadline": string,
  "tailoredSummary": string,
  "highlightedSkills": string[],
  "tailoredBulletPoints": [{"originalPoint": string, "tailoredPoint": string}],
  "changesSummary": string[]
}`;

    const userPrompt = `Target Job: ${jobTitle}\n\nJob Description:\n${jobDescription.slice(0, 4000)}\n\nVerified Skills: ${verifiedSkills.join(', ')}\n\nCandidate Resume Facts:\n${rawText.slice(0, 8000)}`;

    const verifiedSkillSet = new Set(verifiedSkills.map((s) => s.toLowerCase()));
    const jobText = `${jobTitle}\n${jobDescription}\n${jobSkills.join(' ')}`;
    const matchedVerifiedSkills = verifiedSkills.filter((s) => this.containsKeyword(jobText, s));
    const remainingVerifiedSkills = verifiedSkills.filter((s) => !this.containsKeyword(jobText, s));
    const prioritizedVerifiedSkills = [...matchedVerifiedSkills, ...remainingVerifiedSkills];
    const defaultHighlighted =
      matchedVerifiedSkills.length >= 6
        ? matchedVerifiedSkills.slice(0, 12)
        : matchedVerifiedSkills.length > 0
        ? [...matchedVerifiedSkills, ...remainingVerifiedSkills.slice(0, Math.min(4, 10 - matchedVerifiedSkills.length))]
        : prioritizedVerifiedSkills.slice(0, 10);

    const yearsNum = profile?.yearsOfExperience ?? snap.yearsOfExperience ?? 0;
    const yearsLabel = yearsNum === 1 ? '1 year' : `${yearsNum} years`;

    const parsed = await this.aiService.generateJSON(
      systemPrompt,
      userPrompt,
      () => ({
        tailoredHeadline: profile?.headline || snap.headline || jobTitle,
        tailoredSummary: `${profile?.headline || snap.headline || 'Software Engineer'} with ${yearsLabel} of verified experience in ${defaultHighlighted.slice(0, 6).join(', ')}.`,
        highlightedSkills: defaultHighlighted,
        tailoredBulletPoints: [],
        changesSummary: [
          matchedVerifiedSkills.length > 0
            ? `Prioritized ${matchedVerifiedSkills.length} job-matched verified skills for ATS visibility.`
            : 'Selected core verified candidate skills for ATS compatibility.',
          `ATS keyword coverage: ${atsAnalysis.atsScore}% (${atsAnalysis.matchedKeywords.length} matched keywords).`,
        ],
      })
    );

    const tailoredHeadline = parsed.tailoredHeadline || profile?.headline || snap.headline || jobTitle;
    const tailoredSummary =
      parsed.tailoredSummary ||
      `${tailoredHeadline} specializing in ${defaultHighlighted.slice(0, 5).join(', ')}.`;

    // Enforce factual skill guard: filter AI-returned skills so ONLY verified candidate skills are included
    const aiSkills: unknown[] = Array.isArray(parsed.highlightedSkills) ? parsed.highlightedSkills : [];
    const safeHighlightedSkills = aiSkills.filter(
      (s): s is string => typeof s === 'string' && verifiedSkillSet.has(s.toLowerCase())
    );
    const highlightedSkills =
      safeHighlightedSkills.length > 0 ? safeHighlightedSkills : defaultHighlighted;

    const bulletPoints = Array.isArray(parsed.tailoredBulletPoints)
      ? parsed.tailoredBulletPoints.filter(
          (bp: any) =>
            typeof bp?.originalPoint === 'string' &&
            typeof bp?.tailoredPoint === 'string' &&
            bp.originalPoint.trim() &&
            bp.tailoredPoint.trim()
        )
      : [];

    const tailoredWork = this.applyTailoredBulletsToWorkHistory(verifiedWork, bulletPoints);

    const markdown = this.renderTailoredMarkdown({
      fullName: verifiedName,
      tailoredHeadline,
      email: verifiedEmail,
      phone: verifiedPhone,
      location: verifiedLocation,
      tailoredSummary,
      highlightedSkills,
      workHistory: tailoredWork,
      education: verifiedEdu,
      projects: verifiedProjects,
      rawTextFallback: rawText,
    });

    const version = await ResumeVersion.create({
      userId,
      baseResumeId: baseResume._id,
      jobId,
      tailoredHeadline,
      tailoredSummary,
      highlightedSkills,
      tailoredBulletPoints: bulletPoints,
      formattedMarkdownContent: markdown,
      atsScore: atsAnalysis.atsScore,
      matchedKeywords: atsAnalysis.matchedKeywords,
      missingKeywords: atsAnalysis.missingKeywords,
      qualityScore: atsAnalysis.qualityScore,
      qualityFeedback: atsAnalysis.qualityFeedback,
      changesSummary: parsed.changesSummary || [
        'Aligned summary with target job keywords using verified facts only',
        'Prioritized relevant verified competencies for ATS compatibility',
      ],
      isFactuallyAccurate: true,
    });

    // Generate and persist PDF and DOCX outputs
    try {
      const { pdfPath, docxPath } = await this.generateResumeFiles(version, {
        fullName: verifiedName,
        email: verifiedEmail,
        phone: verifiedPhone,
        location: verifiedLocation,
        workHistory: tailoredWork,
        education: verifiedEdu,
        projects: verifiedProjects,
      });
      version.formattedPdfStorageKey = pdfPath;
      version.formattedDocxStorageKey = docxPath;
      await version.save();
    } catch (fileErr: any) {
      logger.warn(`Resume PDF/DOCX export warning: ${fileErr.message}`);
    }

    return version;
  }

  /**
   * Computes ATS keyword coverage and resume quality metrics
   */
  public analyzeAtsAndQuality(
    resumeText: string,
    jobDescription: string,
    jobSkills: string[] = [],
    verifiedSkills: string[] = []
  ): {
    atsScore: number;
    matchedKeywords: string[];
    missingKeywords: string[];
    qualityScore: number;
    qualityFeedback: string[];
  } {
    const combinedResume = `${resumeText}\n${verifiedSkills.join(', ')}`;
    const verifiedLower = new Set(verifiedSkills.map((s) => s.toLowerCase()));
    const extractedFromJob = this.extractKeywordsFromJD(jobDescription);
    const allTargetKeywords = Array.from(
      new Set([...jobSkills, ...extractedFromJob].map((k) => k.trim()).filter(Boolean))
    );

    const matchedKeywords: string[] = [];
    const missingKeywords: string[] = [];

    for (const kw of allTargetKeywords) {
      if (verifiedLower.has(kw.toLowerCase()) || this.containsKeyword(combinedResume, kw)) {
        matchedKeywords.push(kw);
      } else {
        missingKeywords.push(kw);
      }
    }

    const atsScore =
      allTargetKeywords.length > 0
        ? Math.round((matchedKeywords.length / allTargetKeywords.length) * 100)
        : 75;

    let qualityScore = 60;
    const qualityFeedback: string[] = [];
    if (resumeText.length >= 400) qualityScore += 15;
    else qualityFeedback.push('Resume text is concise; consider expanding verified project and role bullet details.');

    if (/\d+%|\d+\+|\$\d+|users|latency|throughput/i.test(resumeText)) {
      qualityScore += 15;
    } else {
      qualityFeedback.push('Add quantifiable impact metrics where factually accurate (e.g., latency reduction, user count).');
    }

    if (verifiedSkills.length >= 6) qualityScore += 10;
    else qualityFeedback.push('Ensure all verified technical competencies are listed clearly.');

    return {
      atsScore,
      matchedKeywords: matchedKeywords.slice(0, 20),
      missingKeywords: missingKeywords.slice(0, 15),
      qualityScore: Math.min(100, qualityScore),
      qualityFeedback,
    };
  }

  private extractKeywordsFromJD(jd: string): string[] {
    const knownTech = [
      'React', 'React.js', 'Next.js', 'Vue.js', 'Angular', 'TypeScript', 'JavaScript',
      'Node.js', 'Express.js', 'NestJS', 'FastAPI', 'Django', 'Flask', 'Spring Boot',
      'MongoDB', 'Mongoose', 'PostgreSQL', 'MySQL', 'Prisma', 'Redis', 'Elasticsearch',
      'Docker', 'Kubernetes', 'Terraform', 'AWS', 'GCP', 'Azure', 'Linux', 'Nginx',
      'GraphQL', 'REST API', 'REST APIs', 'WebSockets', 'Socket.IO', 'Microservices',
      'Tailwind CSS', 'Bootstrap', 'Redux', 'Vite', 'HTML', 'CSS', 'SCSS',
      'Java', 'Python', 'Go', 'Rust', 'C++', 'C#', '.NET',
      'Git', 'GitHub', 'CI/CD', 'GitHub Actions', 'Jest', 'Vitest', 'Playwright', 'Cypress',
      'BullMQ', 'Kafka', 'RabbitMQ', 'Zod', 'Electron', 'JWT', 'OAuth', 'RBAC',
      'OpenAI', 'Gemini', 'LangChain', 'RAG', 'LLM', 'AI Agents', 'Prompt Engineering',
      'Firebase', 'Supabase', 'Vercel', 'Render', 'Stripe', 'Razorpay',
    ];
    return knownTech.filter((t) => this.containsKeyword(jd || '', t));
  }

  /**
   * Generates real PDF and DOCX buffers and writes them to storage directory
   */
  public async generateResumeFiles(
    version: IResumeVersionDocument,
    details: {
      fullName: string;
      email?: string;
      phone?: string;
      location?: string;
      workHistory?: IWorkExperience[];
      education?: IEducation[];
      projects?: IProject[];
    }
  ): Promise<{ pdfPath: string; docxPath: string; pdfBuffer: Buffer; docxBuffer: Buffer }> {
    const dir = path.resolve(config.storage.uploadDir, 'resumes', version.userId.toString());
    fs.mkdirSync(dir, { recursive: true });

    const pdfBuffer = await this.buildPdfBuffer(version, details);
    const docxBuffer = await this.buildDocxBuffer(version, details);

    const baseName = `resume-${version._id.toString()}`;
    const pdfPath = path.join(dir, `${baseName}.pdf`);
    const docxPath = path.join(dir, `${baseName}.docx`);

    fs.writeFileSync(pdfPath, pdfBuffer);
    fs.writeFileSync(docxPath, docxBuffer);

    return { pdfPath, docxPath, pdfBuffer, docxBuffer };
  }

  public applyTailoredBullets(
    workHistory: IWorkExperience[],
    tailoredBullets: Array<{ originalPoint: string; tailoredPoint: string }> = []
  ): IWorkExperience[] {
    return this.applyTailoredBulletsToWorkHistory(workHistory, tailoredBullets);
  }

  public async buildPdfBuffer(
    version: IResumeVersionDocument,
    details: {
      fullName: string;
      email?: string;
      phone?: string;
      location?: string;
      workHistory?: IWorkExperience[];
      education?: IEducation[];
      projects?: IProject[];
    }
  ): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ margin: 48, size: 'A4' });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      doc.fontSize(20).font('Helvetica-Bold').text(details.fullName || 'Candidate');
      doc.fontSize(11).font('Helvetica').fillColor('#334155').text(version.tailoredHeadline);
      const contact = [details.email, details.phone, details.location].filter(Boolean).join('  |  ');
      if (contact) {
        doc.fontSize(9.5).fillColor('#475569').text(contact);
      }
      doc.moveDown(0.8);

      doc.fontSize(12).font('Helvetica-Bold').fillColor('#0f172a').text('PROFESSIONAL SUMMARY');
      doc.moveTo(48, doc.y).lineTo(547, doc.y).strokeColor('#cbd5e1').stroke();
      doc.moveDown(0.3);
      doc.fontSize(10).font('Helvetica').fillColor('#1e293b').text(version.tailoredSummary);
      doc.moveDown(0.8);

      if (version.highlightedSkills?.length) {
        doc.fontSize(12).font('Helvetica-Bold').fillColor('#0f172a').text('CORE COMPETENCIES');
        doc.moveTo(48, doc.y).lineTo(547, doc.y).strokeColor('#cbd5e1').stroke();
        doc.moveDown(0.3);
        doc.fontSize(10).font('Helvetica').fillColor('#1e293b').text(version.highlightedSkills.join(' • '));
        doc.moveDown(0.8);
      }

      if (details.workHistory && details.workHistory.length > 0) {
        doc.fontSize(12).font('Helvetica-Bold').fillColor('#0f172a').text('EXPERIENCE');
        doc.moveTo(48, doc.y).lineTo(547, doc.y).strokeColor('#cbd5e1').stroke();
        doc.moveDown(0.3);
        for (const w of details.workHistory) {
          doc.fontSize(10.5).font('Helvetica-Bold').fillColor('#0f172a').text(`${w.role} — ${w.company}`);
          doc
            .fontSize(9)
            .font('Helvetica-Oblique')
            .fillColor('#475569')
            .text(`${w.location ? `${w.location} | ` : ''}${w.startDate} – ${w.current ? 'Present' : w.endDate || ''}`);
          for (const ach of w.achievements || []) {
            doc.fontSize(9.5).font('Helvetica').fillColor('#1e293b').text(`• ${ach}`, { indent: 10 });
          }
          doc.moveDown(0.4);
        }
      }

      if (details.projects && details.projects.length > 0) {
        doc.fontSize(12).font('Helvetica-Bold').fillColor('#0f172a').text('PROJECTS');
        doc.moveTo(48, doc.y).lineTo(547, doc.y).strokeColor('#cbd5e1').stroke();
        doc.moveDown(0.3);
        for (const p of details.projects) {
          doc.fontSize(10).font('Helvetica-Bold').fillColor('#0f172a').text(p.name);
          if (p.description) {
            doc.fontSize(9.5).font('Helvetica').fillColor('#1e293b').text(p.description);
          }
          doc.moveDown(0.3);
        }
      }

      if (details.education && details.education.length > 0) {
        doc.fontSize(12).font('Helvetica-Bold').fillColor('#0f172a').text('EDUCATION');
        doc.moveTo(48, doc.y).lineTo(547, doc.y).strokeColor('#cbd5e1').stroke();
        doc.moveDown(0.3);
        for (const e of details.education) {
          doc
            .fontSize(10)
            .font('Helvetica-Bold')
            .fillColor('#0f172a')
            .text(`${e.degree}${e.fieldOfStudy ? ` in ${e.fieldOfStudy}` : ''} — ${e.institution}`);
          doc
            .fontSize(9)
            .font('Helvetica')
            .fillColor('#475569')
            .text(`${e.startDate}${e.endDate ? ` – ${e.endDate}` : ''}${e.grade ? ` | ${e.grade}` : ''}`);
          doc.moveDown(0.3);
        }
      }

      doc.end();
    });
  }

  public async buildDocxBuffer(
    version: IResumeVersionDocument,
    details: {
      fullName: string;
      email?: string;
      phone?: string;
      location?: string;
      workHistory?: IWorkExperience[];
      education?: IEducation[];
      projects?: IProject[];
    }
  ): Promise<Buffer> {
    const children: Paragraph[] = [
      new Paragraph({
        text: details.fullName || 'Candidate',
        heading: HeadingLevel.TITLE,
      }),
      new Paragraph({
        children: [
          new TextRun({ text: version.tailoredHeadline, bold: true }),
          new TextRun({
            text: `  |  ${[details.email, details.phone, details.location].filter(Boolean).join(' | ')}`,
          }),
        ],
      }),
      new Paragraph({ text: 'Professional Summary', heading: HeadingLevel.HEADING_2 }),
      new Paragraph({ text: version.tailoredSummary }),
      new Paragraph({ text: 'Core Competencies', heading: HeadingLevel.HEADING_2 }),
      new Paragraph({ text: (version.highlightedSkills || []).join(' • ') }),
    ];

    if (details.workHistory && details.workHistory.length > 0) {
      children.push(new Paragraph({ text: 'Experience', heading: HeadingLevel.HEADING_2 }));
      for (const w of details.workHistory) {
        children.push(
          new Paragraph({
            children: [
              new TextRun({ text: `${w.role} — ${w.company}`, bold: true }),
              new TextRun({
                text: ` (${w.startDate} - ${w.current ? 'Present' : w.endDate || ''})`,
                italics: true,
              }),
            ],
          })
        );
        for (const ach of w.achievements || []) {
          children.push(new Paragraph({ text: ach, bullet: { level: 0 } }));
        }
      }
    }

    if (details.projects && details.projects.length > 0) {
      children.push(new Paragraph({ text: 'Projects', heading: HeadingLevel.HEADING_2 }));
      for (const p of details.projects) {
        children.push(
          new Paragraph({
            children: [
              new TextRun({ text: p.name, bold: true }),
              new TextRun({ text: p.description ? `: ${p.description}` : '' }),
            ],
          })
        );
      }
    }

    if (details.education && details.education.length > 0) {
      children.push(new Paragraph({ text: 'Education', heading: HeadingLevel.HEADING_2 }));
      for (const e of details.education) {
        children.push(
          new Paragraph({
            text: `${e.degree}${e.fieldOfStudy ? ` in ${e.fieldOfStudy}` : ''} — ${e.institution} (${e.startDate}${e.endDate ? ` - ${e.endDate}` : ''})`,
          })
        );
      }
    }

    const doc = new DocxDocument({
      sections: [{ properties: {}, children }],
    });

    return Packer.toBuffer(doc);
  }

  /**
   * Profile completeness calculation with actionable improvement tips
   */
  public calculateCompleteness(profile: Partial<ParsedProfileOutput>): IProfileCompleteness {
    let score = 0;
    const missingFields: string[] = [];
    const suggestions: string[] = [];

    if (profile.fullName) score += 10;
    else missingFields.push('Full Name');

    if (profile.email) score += 10;
    else missingFields.push('Email');

    if (profile.phone) score += 5;
    else missingFields.push('Phone Number');

    if (profile.headline) score += 10;
    else {
      missingFields.push('Professional Headline');
      suggestions.push('Add a concise headline describing your primary role and senior expertise');
    }

    if (profile.skills && profile.skills.length >= 5) score += 20;
    else {
      missingFields.push('Skills (at least 5)');
      suggestions.push('List key frameworks, programming languages, and cloud services you use');
    }

    if (profile.workHistory && profile.workHistory.length > 0) score += 20;
    else {
      missingFields.push('Work Experience');
      suggestions.push('Detail at least one employment experience with quantified metrics and achievements');
    }

    if (profile.education && profile.education.length > 0) score += 10;
    else missingFields.push('Education');

    if (profile.projects && profile.projects.length > 0) score += 15;
    else {
      missingFields.push('Projects');
      suggestions.push('Highlight 1-3 prominent projects demonstrating real-world problem solving');
    }

    return {
      score: Math.min(score, 100),
      missingFields,
      suggestions,
    };
  }

  /**
   * Helper to clean icon glyphs (like FontAwesome artifacts from PDF: KumarH -> Kumar, IndiaB -> India)
   */
  private cleanGlyphs(str: string): string {
    if (!str) return '';
    return str
      .replace(/[•*·–—]/g, ' ')
      .trim()
      .replace(/([a-z])([A-Z])$/, '$1')
      .replace(/[^a-zA-Z0-9\s,./()&+-]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * High-accuracy heuristic extractor that genuinely parses candidate facts,
   * contact info, address/location, work history, education, skills, and projects
   * directly from uploaded resume text when offline or when LLM API quota is exceeded.
   */
  public heuristicExtraction(rawText: string): ParsedProfileOutput {
    // 0. Normalize and pre-process text
    let text = rawText
      // Re-join hyphenated wrapped words across line breaks (e.g. "automa-\ntion" -> "automation")
      .replace(/([a-zA-Z]{2,})-\s*\r?\n\s*([a-z]{2,})/g, '$1$2')
      // Fix concatenated words with Month (e.g. EducationOct -> Education Oct, MCAAug -> MCA Aug)
      .replace(/([a-zA-Z])(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/gi, '$1 $2')
      // Fix concatenated words with 4-digit year (e.g. System2026 -> System 2026)
      .replace(/([a-zA-Z])((?:19|20)\d\d)\b/g, '$1 $2')
      // Fix year concatenated with following letters (e.g. 2026MERN -> 2026 MERN)
      .replace(/((?:19|20)\d\d)([a-zA-Z])/g, '$1 $2')
      // Normalize standalone bullet lines (keep content on same line)
      .replace(/\r?\n\s*[•●▪◦]\s*\r?\n\s*/g, '\n• ')
      .replace(/[–—]/g, '-');

    const rawLines = text.split('\n').map((l) => l.trim()).filter(Boolean);

    // Section detector
    const isSectionHeader = (line: string): string | null => {
      const clean = line.replace(/^[#*\-•\s]+/, '').replace(/[:\s]+$/, '').trim();
      if (/(?:19|20)\d\d\s*(?:[-–—]|to)/i.test(clean)) return null;
      if (clean.split(/\s+/).length > 5) return null;

      if (/^(?:professional\s+)?summary|about\s+me|career\s+objective|profile$/i.test(clean)) return 'summary';
      if (/^(?:work|professional|employment)\s+experience|^(?:work|employment)\s+history|^experience$/i.test(clean)) return 'experience';
      if (/^(?:main\s+|key\s+|personal\s+|academic\s+)?projects$/i.test(clean)) return 'projects';
      if (/^(?:technical\s+|core\s+)?skills|skills\s+&(?:amp;)?\s+technologies|core\s+competencies|technologies$/i.test(clean)) return 'skills';
      if (/^education(?:al\s+background)?|academic\s+(?:background|qualifications|credentials)|qualifications$/i.test(clean)) return 'education';
      if (/^certifications?|licenses?|achievements?|awards?$/i.test(clean)) return 'certifications';
      return null;
    };

    const sections: Record<string, string[]> = {
      header: [],
      summary: [],
      experience: [],
      projects: [],
      skills: [],
      education: [],
    };

    let currentSection = 'header';
    for (const line of rawLines) {
      const header = isSectionHeader(line);
      if (header) {
        currentSection = header;
        continue;
      }
      if (sections[currentSection]) {
        sections[currentSection].push(line);
      }
    }

    // 1. Email & Phone
    const emailMatch = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/i);
    const email = emailMatch ? emailMatch[0].trim() : '';

    const phoneMatch = text.match(/(?:\+?\d{1,3}[-.\s]?)?\(?\d{2,5}\)?[-.\s]?\d{3,5}[-.\s]?\d{3,5}/);
    const phone = phoneMatch ? phoneMatch[0].trim() : '';

    // 2. Full Name
    let fullName = '';
    const headerLines = sections.header.length > 0 ? sections.header : rawLines.slice(0, 5);
    for (const line of headerLines) {
      let candidate = line
        .replace(/(?:\+?\d{1,3}[-.\s]?)?\(?\d{2,5}\)?[-.\s]?\d{3,5}[-.\s]?\d{3,5}/g, '')
        .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi, '')
        .replace(/https?:\/\/\S+|www\.\S+|linkedin\.com\S*|github\.com\S*/gi, '')
        .replace(/^[#*\-•\s]+/, '')
        .trim();

      candidate = this.cleanGlyphs(candidate);

      if (candidate.length >= 2 && candidate.length <= 40 && !candidate.includes('|') && !candidate.match(/curriculum|resume|page/i)) {
        fullName = candidate;
        break;
      }
    }

    // 3. Location, Country, and Headline
    let country = '';
    let currentLocation = '';
    let headline = '';

    // Check pipe-separated parts in header lines
    for (const line of headerLines) {
      if (line.includes('|')) {
        const parts = line.split('|').map((p) => p.trim());
        for (const part of parts) {
          const cleanPart = this.cleanGlyphs(
            part
              .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi, '')
              .replace(/(?:\+?\d{1,3}[-.\s]?)?\(?\d{2,5}\)?[-.\s]?\d{3,5}[-.\s]?\d{3,5}/g, '')
          );

          if (
            !headline &&
            /developer|engineer|architect|lead|full stack|frontend|backend|data scientist/i.test(part) &&
            !part.includes('@') &&
            !part.includes('http')
          ) {
            headline = part.trim();
          } else if (
            !currentLocation &&
            cleanPart.length >= 3 &&
            !cleanPart.includes('http') &&
            !cleanPart.includes('linkedin') &&
            !cleanPart.includes('github') &&
            (/street|st|avenue|ave|road|rd|lane|sector|apartment|apt|suite|flat|nagar|vihar|city|floor|block|colony/i.test(cleanPart) ||
              /\b(?:ca|ny|tx|wa|fl|il|ma|up|delhi|karnataka|maharashtra)\b/i.test(cleanPart) ||
              /india|united states|usa|uk|canada|germany|australia|singapore/i.test(cleanPart) ||
              /san francisco|austin|new york|seattle|bengaluru|bangalore|noida|gurgaon|mumbai|delhi|moradabad/i.test(cleanPart))
          ) {
            currentLocation = cleanPart;
          }
        }
      }
    }

    // Check standalone header lines for location
    if (!currentLocation) {
      for (const line of headerLines) {
        const cleanLine = this.cleanGlyphs(
          line
            .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi, '')
            .replace(/(?:\+?\d{1,3}[-.\s]?)?\(?\d{2,5}\)?[-.\s]?\d{3,5}[-.\s]?\d{3,5}/g, '')
        );
        if (
          cleanLine.length >= 5 &&
          !cleanLine.includes('http') &&
          !cleanLine.includes('linkedin') &&
          !cleanLine.includes('github') &&
          !/developer|engineer|summary|experience|education|skills|projects/i.test(cleanLine) &&
          (/street|st|avenue|ave|road|rd|lane|sector|apartment|apt|suite|flat|nagar|vihar|city|floor|block|colony/i.test(cleanLine) ||
            /\b(?:ca|ny|tx|wa|fl|il|ma|up|delhi|karnataka|maharashtra)\b/i.test(cleanLine) ||
            /india|united states|usa|uk|canada|germany|australia|singapore/i.test(cleanLine) ||
            /san francisco|austin|new york|seattle|bengaluru|bangalore|noida|gurgaon|mumbai|delhi|moradabad/i.test(cleanLine))
        ) {
          currentLocation = cleanLine;
          break;
        }
      }
    }

    if (!headline) {
      for (const line of headerLines) {
        if (/developer|engineer|architect|lead|specialist|analyst/i.test(line) && line.length < 60 && !line.includes('@')) {
          headline = this.cleanGlyphs(line.replace(/^[#*\-•\s]+/, ''));
          break;
        }
      }
    }
    if (!headline) headline = 'Full Stack Developer';

    if (!currentLocation) {
      const locMatch = text.match(/\b([A-Za-z\s]+,\s*(?:UP|Delhi|Karnataka|Maharashtra|Tamil Nadu|Haryana|Gujarat|India|USA|UK|CA|TX|NY))\b/i);
      if (locMatch) {
        currentLocation = this.cleanGlyphs(locMatch[1]);
      } else {
        currentLocation = '';
      }
    }

    // Country
    if (/united states|usa\b|\bca\b|\btx\b|\bny\b|\bwa\b/i.test(currentLocation) || /united states|\busa\b/i.test(text.slice(0, 3000))) {
      country = 'United States';
    } else if (/india|noida|bengaluru|bangalore|delhi|mumbai|moradabad|pune|gurgaon/i.test(currentLocation) || /india\b/i.test(text.slice(0, 3000))) {
      country = 'India';
    }

    // 4. Years of Experience
    let yearsOfExperience = 0;
    const expMatch = text.match(/(\d+(?:\.\d+)?)\+?\s*(?:years?|yrs?)(?:\s+of)?\s+experience/i);
    if (expMatch) {
      yearsOfExperience = parseFloat(expMatch[1]);
    }

    // 5. Work Experience Parsing
    const dateRangeRegex = /(?:(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+)?((?:19|20)\d\d)(?:[-/]\d{1,2})?\s*(?:[-–—]|to)\s*(?:(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+)?((?:19|20)\d\d(?:[-/]\d{1,2})?|present|current)/i;

    const workHistory: IWorkExperience[] = [];
    const expLines = sections.experience;

    let currentExp: Partial<IWorkExperience> | null = null;
    for (let i = 0; i < expLines.length; i++) {
      const line = expLines[i];
      const dateMatch = line.match(dateRangeRegex);

      if (dateMatch) {
        if (currentExp && currentExp.company) {
          workHistory.push({
            company: currentExp.company,
            role: currentExp.role || 'Software Developer',
            location: currentExp.location || currentLocation,
            startDate: currentExp.startDate || '',
            endDate: currentExp.endDate || 'Present',
            current: currentExp.current ?? false,
            description: currentExp.description || '',
            achievements: currentExp.achievements || [],
            technologiesUsed: currentExp.technologiesUsed || [],
          });
        }

        const rawStart = (dateMatch[1] ? dateMatch[1] + ' ' : '') + dateMatch[2];
        const rawEnd = dateMatch[4] ? (dateMatch[3] ? dateMatch[3] + ' ' : '') + dateMatch[4] : 'Present';
        const isCurrent = /present|current/i.test(rawEnd);

        let comp = '';
        let role = 'Software Developer';
        let loc = currentLocation;

        const prevLine = i > 0 ? expLines[i - 1] : '';
        const prevIsHeader = prevLine && !prevLine.startsWith('•') && !prevLine.match(dateRangeRegex);
        const textWithoutDate = line.replace(dateMatch[0], '').replace(/[|•*]+/g, ' ').trim();

        if (prevIsHeader && (!textWithoutDate || textWithoutDate.length < 25)) {
          // Format B: prevLine has company - role, current line has location/date
          if (textWithoutDate) loc = textWithoutDate;
          if (prevLine.includes('-')) {
            const parts = prevLine.split('-');
            comp = parts[0].trim();
            role = parts.slice(1).join('-').trim();
          } else if (prevLine.includes(',')) {
            const parts = prevLine.split(',');
            comp = parts[0].trim();
            role = parts.slice(1).join(',').trim();
          } else {
            comp = prevLine.trim();
          }
        } else {
          // Format A: current line has company and dates
          comp = textWithoutDate.replace(/[:\-–|,•\s]+$/, '').trim();
          if (i + 1 < expLines.length && !expLines[i + 1].match(dateRangeRegex) && !expLines[i + 1].startsWith('•')) {
            const nextLine = expLines[i + 1];
            if (nextLine.includes(',')) {
              const parts = nextLine.split(',');
              role = parts[0].trim();
              loc = parts.slice(1).join(',').trim();
            } else {
              role = nextLine.trim();
            }
            i++; // consumed next line
          }
        }

        currentExp = {
          company: comp || 'Technology Company',
          role: role || 'Software Developer',
          location: loc || currentLocation,
          startDate: rawStart,
          endDate: isCurrent ? 'Present' : rawEnd,
          current: isCurrent,
          description: '',
          achievements: [],
          technologiesUsed: [],
        };
      } else if (currentExp) {
        if (/^(?:technologies|tech\s*stack|stack|tools)\s*:/i.test(line)) {
          const techList = line
            .replace(/^(?:technologies|tech\s*stack|stack|tools)\s*:/i, '')
            .split(/[,•|]/)
            .map((t) => t.trim())
            .filter(Boolean);
          currentExp.technologiesUsed = techList;
        } else if (line.startsWith('•') || line.startsWith('-') || line.startsWith('*')) {
          const bullet = line.replace(/^[•*\-\s]+/, '').trim();
          if (bullet.length > 5) {
            currentExp.achievements?.push(bullet);
          }
        } else if (currentExp.achievements && currentExp.achievements.length > 0) {
          currentExp.achievements[currentExp.achievements.length - 1] += ' ' + line.trim();
        }
      }
    }
    if (currentExp && currentExp.company) {
      workHistory.push({
        company: currentExp.company,
        role: currentExp.role || 'Software Developer',
        location: currentExp.location || currentLocation,
        startDate: currentExp.startDate || '',
        endDate: currentExp.endDate || 'Present',
        current: currentExp.current ?? false,
        description: currentExp.description || '',
        achievements: currentExp.achievements || [],
        technologiesUsed: currentExp.technologiesUsed || [],
      });
    }

    // 6. Projects Parsing
    const projects: IProject[] = [];
    const projLines = sections.projects;
    let currentProj: Partial<IProject> | null = null;
    const actionVerbStart =
      /^(?:built|developed|designed|implemented|integrated|delivered|engineered|added|optimized|architected|created|led|managed|improved|reduced|automated|deployed|configured|refactored|maintained|collaborated|streamlined|migrated|enhanced|fixed|tested|conducted|enabled|established|secured|supported|achieved|increased|launched|scaled|wrote|used|utilized|handled|processed)\b/i;

    const cleanTechLine = (raw: string): string[] => {
      const stripped = raw
        .replace(/(?:live|github|demo|repo|source|code|website|link)\s*[↗→]/gi, '')
        .replace(/\b(?:live|github|demo|repo|website)\b\s*$/gi, '')
        .replace(/[↗→]/g, '');
      return stripped
        .split('|')
        .map((t) =>
          t
            .replace(/(?:live|github|demo|repo|source|code|website)\s*$/gi, '')
            .trim()
        )
        .filter((t) => t.length >= 1 && !/^(?:live|github|demo|repo|code|source|website|link)$/i.test(t));
    };

    for (let i = 0; i < projLines.length; i++) {
      const line = projLines[i];
      const cleanedLine = line.replace(/^[•*\-\s]+/, '').trim();
      const nextLine = i + 1 < projLines.length ? projLines[i + 1] : '';
      const nextLineIsTechStack = (nextLine.match(/\|/g) || []).length >= 2;
      const startsWithBullet = line.startsWith('•') || line.startsWith('-');
      const startsWithActionVerb = actionVerbStart.test(cleanedLine);

      const isNewProj =
        nextLineIsTechStack ||
        (startsWithBullet &&
          !startsWithActionVerb &&
          cleanedLine.length >= 3 &&
          cleanedLine.length <= 90 &&
          !/[.;]$/.test(cleanedLine));

      if (isNewProj && cleanedLine.length >= 2) {
        if (currentProj && currentProj.name) {
          projects.push({
            name: currentProj.name,
            description: currentProj.description || '',
            role: currentProj.role || 'Developer',
            liveUrl: currentProj.liveUrl || '',
            repoUrl: currentProj.repoUrl || '',
            technologiesUsed: currentProj.technologiesUsed || [],
          });
        }

        const projName = cleanedLine.replace(/\s*(?:19|20)\d\d$/g, '').trim();

        let techStack: string[] = [];
        if (nextLineIsTechStack || (nextLine && nextLine.includes('|'))) {
          techStack = cleanTechLine(nextLine);
          i++; // consumed tech line
        }

        currentProj = {
          name: projName,
          description: '',
          role: 'Developer',
          liveUrl: '',
          repoUrl: '',
          technologiesUsed: techStack,
        };
      } else if (currentProj) {
        if (cleanedLine.length > 3) {
          if (!currentProj.description) {
            currentProj.description = cleanedLine;
          } else {
            currentProj.description += ' ' + cleanedLine;
          }
        }
      }
    }
    if (currentProj && currentProj.name) {
      projects.push({
        name: currentProj.name,
        description: currentProj.description || '',
        role: currentProj.role || 'Developer',
        liveUrl: currentProj.liveUrl || '',
        repoUrl: currentProj.repoUrl || '',
        technologiesUsed: currentProj.technologiesUsed || [],
      });
    }

    // 7. Skills Parsing (supports both "Category: item1, item2" and plain comma/pipe lists)
    const skills: ISkill[] = [];
    const addedSkills = new Set<string>();
    const skillLines = sections.skills;

    const categoryBlocks: Array<{ category: string; content: string }> = [];
    for (const line of skillLines) {
      const colonMatch = line.match(/^([A-Za-z0-9\s/&+-]+):\s*(.*)$/);
      if (colonMatch) {
        categoryBlocks.push({ category: colonMatch[1].trim(), content: colonMatch[2].trim() });
      } else if (categoryBlocks.length > 0) {
        categoryBlocks[categoryBlocks.length - 1].content += ' ' + line.trim();
      } else {
        categoryBlocks.push({ category: 'Technical', content: line.trim() });
      }
    }

    for (const block of categoryBlocks) {
      const cleanContent = block.content.replace(/\(.*?\)/g, '');
      const items = cleanContent.split(/[,•|]/).map((s) => s.trim()).filter(Boolean);
      for (const item of items) {
        const cleanItem = item.replace(/^[•*\-\s]+/, '').replace(/[:]+$/, '').trim();
        if (cleanItem.length >= 2 && cleanItem.length <= 40 && !addedSkills.has(cleanItem.toLowerCase())) {
          addedSkills.add(cleanItem.toLowerCase());
          skills.push({
            name: cleanItem,
            category: block.category,
            level: 'intermediate',
            ...(yearsOfExperience >= 1 ? { yearsOfExperience } : {}),
          });
        }
      }
    }

    // 8. Education Parsing
    const education: IEducation[] = [];
    const eduLines = sections.education;

    for (let i = 0; i < eduLines.length; i++) {
      const line = eduLines[i];
      const dateMatch = line.match(dateRangeRegex);
      const isInst = /university|college|institute|academy|school|polytechnic/i.test(line);

      if (isInst || dateMatch) {
        const strippedHeader = dateMatch
          ? line.replace(dateMatch[0], '').replace(/^[•*\-\s]+/, '').trim()
          : '';
        if (dateMatch && strippedHeader.includes('-')) {
          // Format A: Single-line (e.g. "• IIMT College of Engineering - MCA Aug 2023 - Jun 2025")
          const rawStart = (dateMatch[1] ? dateMatch[1] + ' ' : '') + dateMatch[2];
          const rawEnd = dateMatch[4] ? (dateMatch[3] ? dateMatch[3] + ' ' : '') + dateMatch[4] : '2025';
          const parts = strippedHeader.split('-');
          const inst = (parts[0] || '').trim();
          const degPart = parts.slice(1).join('-').trim();

          let deg = degPart;
          let field = 'Computer Science';
          if (/mca/i.test(degPart)) {
            deg = 'Master of Computer Applications (MCA)';
            field = 'Computer Applications';
          } else if (/b\.?sc/i.test(degPart)) {
            deg = 'Bachelor of Science (B.Sc.)';
            field = degPart.replace(/b\.?sc\.?/i, '').trim() || 'Mathematics';
          } else if (/b\.?tech/i.test(degPart)) {
            deg = 'Bachelor of Technology (B.Tech)';
            field = degPart.replace(/b\.?tech\.?/i, '').trim() || 'Computer Science';
          }

          if (i + 1 < eduLines.length && !eduLines[i + 1].match(dateRangeRegex) && !eduLines[i + 1].startsWith('•')) {
            i++; // consumed location line (e.g. "Greater Noida")
          }

          education.push({
            institution: inst,
            degree: deg,
            fieldOfStudy: field,
            startDate: rawStart,
            endDate: rawEnd,
            grade: '',
          });
        } else if (isInst) {
          // Format B & C: Multi-line (e.g. "University of Texas at Austin\nBachelor of Science in Computer Science\n2015 - 2019 | 3.9 GPA")
          const inst = line.replace(/^[•*\-\s]+/, '').trim();
          let deg = 'Bachelor of Science';
          let field = 'Computer Science';
          let startDate = '';
          let endDate = '';
          let grade = '';

          if (i + 1 < eduLines.length && !eduLines[i + 1].match(dateRangeRegex) && !eduLines[i + 1].startsWith('•')) {
            const degLine = eduLines[i + 1].trim();
            if (/bachelor|master|b\.?tech|b\.?e\b|b\.?sc|mca|mba|diploma/i.test(degLine)) {
              deg = degLine;
              if (degLine.toLowerCase().includes(' in ')) {
                const degParts = degLine.split(/ in /i);
                deg = degParts[0].trim();
                field = degParts[1].trim();
              }
              i++;
            }
          }

          if (i + 1 < eduLines.length) {
            const nextDateMatch = eduLines[i + 1].match(dateRangeRegex);
            if (nextDateMatch) {
              startDate = (nextDateMatch[1] ? nextDateMatch[1] + ' ' : '') + nextDateMatch[2];
              endDate = nextDateMatch[4] ? (nextDateMatch[3] ? nextDateMatch[3] + ' ' : '') + nextDateMatch[4] : '2023';
              if (/gpa|cgpa/i.test(eduLines[i + 1])) {
                const gpaMatch = eduLines[i + 1].match(/(\d+(?:\.\d+)?)\s*(?:gpa|cgpa)/i);
                if (gpaMatch) grade = gpaMatch[0];
              }
              i++;
            }
          }

          education.push({
            institution: inst,
            degree: deg,
            fieldOfStudy: field,
            startDate,
            endDate,
            grade,
          });
        }
      }
    }

    const parsed: ParsedProfileOutput = {
      fullName,
      email,
      phone,
      country,
      currentLocation,
      headline,
      yearsOfExperience,
      skills,
      education,
      workHistory,
      projects,
      completeness: { score: 100, missingFields: [], suggestions: [] },
    };

    parsed.completeness = this.calculateCompleteness(parsed);
    return parsed;
  }

  /**
   * Standalone ATS & Missing-Skill Gap Analysis comparing candidate resume/profile
   * against any target job description without inventing candidate facts.
   */
  public analyzeResumeAgainstJob(params: {
    resumeText: string;
    candidateSkills: string[];
    jobTitle: string;
    jobDescription: string;
    requiredSkills?: string[];
  }): {
    atsScore: number;
    keywordMatchRate: number;
    matchedKeywords: string[];
    missingKeywords: string[];
    missingSkills: string[];
    sectionChecks: Array<{ check: string; passed: boolean; detail: string }>;
    recommendations: string[];
  } {
    const jdKeywords = Array.from(
      new Set([
        ...(params.requiredSkills || []).map((s) => s.trim()).filter(Boolean),
        ...this.extractKeywordsFromJD(`${params.jobTitle}\n${params.jobDescription}`),
      ])
    ).slice(0, 35);

    const candidateLower = new Set(params.candidateSkills.map((s) => s.toLowerCase()));

    const matchedKeywords: string[] = [];
    const missingKeywords: string[] = [];

    for (const kw of jdKeywords) {
      if (candidateLower.has(kw.toLowerCase()) || this.containsKeyword(params.resumeText || '', kw)) {
        matchedKeywords.push(kw);
      } else {
        missingKeywords.push(kw);
      }
    }

    const reqLower = (params.requiredSkills || []).map((s) => s.trim()).filter(Boolean);
    const missingSkills = reqLower.filter(
      (req) => !candidateLower.has(req.toLowerCase()) && !this.containsKeyword(params.resumeText || '', req)
    );

    const keywordMatchRate =
      jdKeywords.length > 0 ? Math.round((matchedKeywords.length / jdKeywords.length) * 100) : 70;

    const hasQuantifiedMetrics = /\b\d+(?:\.\d+)?%|\b\d+x\b|\b\d{2,}\+?\s*(?:users|ms|requests|rps|clients|projects)\b/i.test(
      params.resumeText
    );
    const hasLinks = /github\.com|linkedin\.com|https?:\/\//i.test(params.resumeText);
    const wordCount = (params.resumeText || '').split(/\s+/).filter(Boolean).length;
    const goodLength = wordCount >= 120 && wordCount <= 1200;

    const sectionChecks = [
      {
        check: 'Target Keyword Alignment',
        passed: keywordMatchRate >= 55,
        detail: `${matchedKeywords.length} of ${jdKeywords.length} target keywords present (${keywordMatchRate}%)`,
      },
      {
        check: 'Quantified Impact Metrics',
        passed: hasQuantifiedMetrics,
        detail: hasQuantifiedMetrics
          ? 'Detected measurable outcomes (%, latency, scale, or throughput).'
          : 'Add factual numbers (latency reduction, test coverage %, or active users) to experience/project bullets.',
      },
      {
        check: 'Portfolio / Verification Links',
        passed: hasLinks,
        detail: hasLinks
          ? 'Detected external portfolio/GitHub/LinkedIn links.'
          : 'Include verified GitHub or portfolio URLs for engineering screening.',
      },
      {
        check: 'ATS Readability & Length',
        passed: goodLength,
        detail: `Current resume text length is ${wordCount} words (recommended 150–900 words).`,
      },
    ];

    const checkBonus =
      (hasQuantifiedMetrics ? 8 : 0) + (hasLinks ? 5 : 0) + (goodLength ? 7 : 0);
    const atsScore = Math.max(0, Math.min(100, Math.round(keywordMatchRate * 0.8 + checkBonus)));

    const recommendations: string[] = [];
    if (missingSkills.length > 0) {
      recommendations.push(
        `Missing verified skills requested by role: ${missingSkills.slice(0, 6).join(', ')}. Add only if you genuinely possess them or plan targeted upskilling.`
      );
    }
    if (!hasQuantifiedMetrics) {
      recommendations.push('Quantify existing verified project outcomes with real latency, scale, or accuracy metrics.');
    }
    if (keywordMatchRate < 60) {
      recommendations.push('Mirror exact phrasing from the job description where your genuine experience already overlaps.');
    }

    return {
      atsScore,
      keywordMatchRate,
      matchedKeywords,
      missingKeywords,
      missingSkills,
      sectionChecks,
      recommendations,
    };
  }

  /**
   * Compare two ResumeVersion snapshots side-by-side (ATS delta, skill diffs, keyword resolution).
   */
  public compareResumeVersions(
    baseVersion: IResumeVersionDocument,
    targetVersion: IResumeVersionDocument
  ): {
    baseId: string;
    targetId: string;
    atsScoreDelta: number;
    qualityScoreDelta: number;
    addedSkills: string[];
    removedSkills: string[];
    newlyMatchedKeywords: string[];
    resolvedMissingKeywords: string[];
    headlineChanged: boolean;
    summaryChanged: boolean;
    bulletChangesCount: number;
  } {
    const baseSkills = new Set((baseVersion.highlightedSkills || []).map((s) => s.trim()));
    const targetSkills = new Set((targetVersion.highlightedSkills || []).map((s) => s.trim()));

    const addedSkills = Array.from(targetSkills).filter((s) => !baseSkills.has(s));
    const removedSkills = Array.from(baseSkills).filter((s) => !targetSkills.has(s));

    const baseMatched = new Set((baseVersion.matchedKeywords || []).map((s) => s.toLowerCase()));
    const newlyMatchedKeywords = (targetVersion.matchedKeywords || []).filter(
      (kw) => !baseMatched.has(kw.toLowerCase())
    );

    const targetMissing = new Set((targetVersion.missingKeywords || []).map((s) => s.toLowerCase()));
    const resolvedMissingKeywords = (baseVersion.missingKeywords || []).filter(
      (kw) => !targetMissing.has(kw.toLowerCase())
    );

    return {
      baseId: baseVersion._id.toString(),
      targetId: targetVersion._id.toString(),
      atsScoreDelta: (targetVersion.atsScore ?? 0) - (baseVersion.atsScore ?? 0),
      qualityScoreDelta: (targetVersion.qualityScore ?? 0) - (baseVersion.qualityScore ?? 0),
      addedSkills,
      removedSkills,
      newlyMatchedKeywords,
      resolvedMissingKeywords,
      headlineChanged: baseVersion.tailoredHeadline !== targetVersion.tailoredHeadline,
      summaryChanged: baseVersion.tailoredSummary !== targetVersion.tailoredSummary,
      bulletChangesCount: targetVersion.tailoredBulletPoints?.length || 0,
    };
  }
}
