import { describe, it, expect } from 'vitest';
import { ResumeIntelligenceService } from '../src/services/ResumeIntelligenceService';

describe('Resume Intelligence ATS Analysis & PDF/DOCX Generation', () => {
  const service = new ResumeIntelligenceService();

  it('should compute accurate ATS keyword overlap and never invent missing keywords', () => {
    const resumeText = 'Full Stack Developer with React, Node.js, Express.js, MongoDB, and Git.';
    const jd = 'Looking for React, Node.js, TypeScript, Kubernetes, and MongoDB engineer.';

    const analysis = service.analyzeAtsAndQuality(
      resumeText,
      jd,
      ['React', 'Node.js', 'TypeScript', 'Kubernetes', 'MongoDB'],
      ['React', 'Node.js', 'MongoDB']
    );

    expect(analysis.matchedKeywords).toContain('React');
    expect(analysis.matchedKeywords).toContain('Node.js');
    expect(analysis.matchedKeywords).toContain('MongoDB');
    expect(analysis.missingKeywords).toContain('TypeScript');
    expect(analysis.missingKeywords).toContain('Kubernetes');
    expect(analysis.atsScore).toBeGreaterThan(0);
    expect(analysis.atsScore).toBeLessThan(100);
  });

  it('should never fall back to hardcoded personal names or GitHub handles when missing', () => {
    const sparseText = 'SUMMARY\nBackend Engineer skilled in Node.js and PostgreSQL.';
    const parsed = service.heuristicExtraction(sparseText);

    expect(parsed.fullName).not.toBe('Sumit Kumar');
    expect(parsed.currentLocation).not.toContain('Moradabad');
    expect(parsed.email).not.toBe('candidate@example.com');
  });

  it('should generate valid PDF and DOCX binary buffers from verified resume facts', async () => {
    const mockVersion: any = {
      tailoredHeadline: 'Full Stack Software Engineer',
      tailoredSummary: 'Experienced developer building React and Node.js applications.',
      highlightedSkills: ['React', 'Node.js', 'MongoDB'],
    };

    const details = {
      fullName: 'Alex Rivera',
      email: 'alex.rivera@example.com',
      phone: '+1 555-0100',
      location: 'Austin, TX',
      workHistory: [
        {
          company: 'Acme Tech',
          role: 'Software Developer',
          startDate: '2022-01',
          endDate: 'Present',
          current: true,
          description: 'Built REST APIs',
          achievements: ['Built REST APIs serving 10k users'],
          technologiesUsed: ['Node.js', 'MongoDB'],
        },
      ],
      education: [
        {
          institution: 'UT Austin',
          degree: 'B.S.',
          fieldOfStudy: 'Computer Science',
          startDate: '2018',
          endDate: '2022',
        },
      ],
    };

    const pdfBuf = await service.buildPdfBuffer(mockVersion, details);
    const docxBuf = await service.buildDocxBuffer(mockVersion, details);

    expect(pdfBuf.subarray(0, 5).toString('utf8')).toBe('%PDF-');
    expect(pdfBuf.length).toBeGreaterThan(500);

    // DOCX is a ZIP container starting with 'PK'
    expect(docxBuf.subarray(0, 2).toString('utf8')).toBe('PK');
    expect(docxBuf.length).toBeGreaterThan(1000);
  });

  it('should match keywords with token boundaries so Java/Git/CSS do not falsely match JavaScript/GitHub/SCSS', () => {
    expect(service.containsKeyword('Skilled in JavaScript, GitHub, and SCSS', 'Java')).toBe(false);
    expect(service.containsKeyword('Skilled in JavaScript, GitHub, and SCSS', 'Git')).toBe(false);
    expect(service.containsKeyword('Skilled in JavaScript, GitHub, and SCSS', 'CSS')).toBe(false);
    expect(service.containsKeyword('Skilled in Java, Git, C++, and Node.js', 'Java')).toBe(true);
    expect(service.containsKeyword('Skilled in Java, Git, C++, and Node.js', 'Git')).toBe(true);
    expect(service.containsKeyword('Skilled in Java, Git, C++, and Node.js', 'C++')).toBe(true);
    expect(service.containsKeyword('Skilled in Java, Git, C++, and Node.js', 'Node.js')).toBe(true);
  });

  it('should detect modern AI/MERN keywords in ATS analysis and apply tailored bullets in rendered markdown', () => {
    const analysis = service.analyzeResumeAgainstJob({
      resumeText: 'Built React.js, Redux, Mongoose, JWT, and RAG pipelines using OpenAI and Gemini APIs.',
      candidateSkills: ['React.js', 'Redux', 'Mongoose', 'JWT', 'RAG'],
      jobTitle: 'AI Full Stack Engineer',
      jobDescription: 'Seeking engineer experienced in React.js, Redux, Mongoose, JWT, RAG, LangChain, and Kubernetes.',
    });

    expect(analysis.matchedKeywords).toEqual(expect.arrayContaining(['React.js', 'Redux', 'Mongoose', 'JWT', 'RAG']));
    expect(analysis.missingKeywords).toEqual(expect.arrayContaining(['LangChain', 'Kubernetes']));

    const tailoredWork = service.applyTailoredBullets(
      [
        {
          company: 'Acme',
          role: 'Engineer',
          location: 'Remote',
          startDate: '2024',
          endDate: 'Present',
          current: true,
          description: '',
          achievements: ['Built REST APIs for platform users.'],
          technologiesUsed: ['Node.js'],
        },
      ],
      [
        {
          originalPoint: 'Built REST APIs for platform users.',
          tailoredPoint: 'Engineered low-latency Node.js REST APIs serving platform users.',
        },
      ]
    );

    const md = service.renderTailoredMarkdown({
      fullName: 'Alex Rivera',
      tailoredHeadline: 'Backend Engineer',
      tailoredSummary: 'Focused on Node.js systems.',
      highlightedSkills: ['Node.js'],
      workHistory: tailoredWork,
      education: [],
      projects: [],
    });

    expect(md).toContain('Engineered low-latency Node.js REST APIs serving platform users.');
    expect(md).not.toContain('- Built REST APIs for platform users.');
  });
});
