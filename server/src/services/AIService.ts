import axios from 'axios';
import OpenAI from 'openai';
import { config } from '../config';
import { logger } from '../utils/logger';

export class AIService {
  private static instance: AIService;
  private openai: OpenAI | null = null;
  private geminiQuotaExceededUntil: number = 0;
  private geminiTimeoutCooldownUntil: number = 0;
  private geminiUnavailableModels: Map<string, number> = new Map();

  private constructor() {
    if (config.openai.apiKey) {
      this.openai = new OpenAI({ apiKey: config.openai.apiKey });
    }
  }

  private isExternalAiDisabledInTest(): boolean {
    return (
      (config.env === 'test' || process.env.NODE_ENV === 'test') &&
      process.env.ALLOW_LIVE_AI_IN_TEST !== 'true'
    );
  }

  public static getInstance(): AIService {
    if (!AIService.instance) {
      AIService.instance = new AIService();
    }
    return AIService.instance;
  }

  private getGeminiModelsToTry(): string[] {
    const primary = config.ai.geminiModel || 'gemini-3-flash-preview';
    const candidates = [primary, 'gemini-3-flash-preview', 'gemini-flash-lite-latest'];
    const now = Date.now();
    return Array.from(new Set(candidates)).filter((m) => {
      const blockedUntil = this.geminiUnavailableModels.get(m) || 0;
      return now > blockedUntil;
    });
  }

  private handleGeminiError(err: any, model: string, context: string): boolean {
    const msg = err.response?.data?.error?.message || err.message || '';
    const status = err.response?.status;
    if (status === 429 || msg.includes('quota') || msg.includes('Quota exceeded')) {
      this.geminiQuotaExceededUntil = Date.now() + 60 * 60 * 1000;
      logger.warn('Gemini API quota reached. Falling back to alternate provider or deterministic templates.');
      return false; // Stop trying more Gemini models on quota exhaustion
    }
    if (status === 404 || /no longer available|not found/i.test(msg)) {
      this.geminiUnavailableModels.set(model, Date.now() + 60 * 60 * 1000);
      logger.warn(`Gemini model "${model}" unavailable (${status || '404'}). Trying fallback model.`);
      return true;
    }
    if (err.code === 'ECONNABORTED' || /timeout/i.test(msg)) {
      this.geminiTimeoutCooldownUntil = Date.now() + 2 * 60 * 1000;
      logger.warn(`Gemini ${context} timeout on "${model}". Pausing Gemini briefly and falling back.`);
      return true;
    }
    logger.warn(`Gemini ${context} error (${model}): ${msg}`);
    return true;
  }

  private async tryGeminiJson<T>(systemPrompt: string, userPrompt: string): Promise<T | null> {
    if (
      !config.ai.geminiApiKey ||
      (this.geminiQuotaExceededUntil && Date.now() <= this.geminiQuotaExceededUntil) ||
      (this.geminiTimeoutCooldownUntil && Date.now() <= this.geminiTimeoutCooldownUntil)
    ) {
      return null;
    }
    const promptText = `${systemPrompt}\n\nIMPORTANT: You MUST respond ONLY with a single valid JSON object. Do not include markdown code block syntax (like \`\`\`json).\n\nUser request:\n${userPrompt}`;
    for (const model of this.getGeminiModelsToTry()) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
        const response = await axios.post(
          url,
          {
            contents: [{ role: 'user', parts: [{ text: promptText }] }],
            generationConfig: { temperature: 0.1, responseMimeType: 'application/json' },
          },
          { headers: { 'x-goog-api-key': config.ai.geminiApiKey }, timeout: config.ai.timeoutMs || 15000, maxRedirects: 0 }
        );

        const rawText = response.data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (rawText) {
          const cleaned = rawText.replace(/^```json\s*/, '').replace(/```\s*$/, '').trim();
          this.geminiTimeoutCooldownUntil = 0;
          return JSON.parse(cleaned) as T;
        }
      } catch (err: any) {
        const shouldContinue = this.handleGeminiError(err, model, 'generateJSON');
        if (!shouldContinue) break;
        if (err.code === 'ECONNABORTED' || /timeout/i.test(err.message || '')) break;
      }
    }
    return null;
  }

  private async tryOpenAiJson<T>(systemPrompt: string, userPrompt: string): Promise<T | null> {
    if (!this.openai || !config.openai.apiKey) return null;
    try {
      const response = await this.openai.chat.completions.create({
        model: config.openai.model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        response_format: { type: 'json_object' },
        temperature: 0.1,
      });

      const content = response.choices[0]?.message?.content;
      if (content) {
        return JSON.parse(content) as T;
      }
    } catch (err: any) {
      logger.warn(`OpenAI generateJSON error: ${err.message}`);
    }
    return null;
  }

  private async tryGeminiText(systemPrompt: string, userPrompt: string): Promise<string | null> {
    if (
      !config.ai.geminiApiKey ||
      (this.geminiQuotaExceededUntil && Date.now() <= this.geminiQuotaExceededUntil) ||
      (this.geminiTimeoutCooldownUntil && Date.now() <= this.geminiTimeoutCooldownUntil)
    ) {
      return null;
    }
    for (const model of this.getGeminiModelsToTry()) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
        const response = await axios.post(
          url,
          {
            contents: [{ role: 'user', parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }] }],
            generationConfig: { temperature: 0.2 },
          },
          { headers: { 'x-goog-api-key': config.ai.geminiApiKey }, timeout: config.ai.timeoutMs || 15000, maxRedirects: 0 }
        );

        const text = response.data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) {
          this.geminiTimeoutCooldownUntil = 0;
          return text.trim();
        }
      } catch (err: any) {
        const shouldContinue = this.handleGeminiError(err, model, 'generateText');
        if (!shouldContinue) break;
        if (err.code === 'ECONNABORTED' || /timeout/i.test(err.message || '')) break;
      }
    }
    return null;
  }

  private async tryOpenAiText(systemPrompt: string, userPrompt: string): Promise<string | null> {
    if (!this.openai || !config.openai.apiKey) return null;
    try {
      const response = await this.openai.chat.completions.create({
        model: config.openai.model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        temperature: 0.2,
      });

      const text = response.choices[0]?.message?.content?.trim();
      if (text) return text;
    } catch (err: any) {
      logger.warn(`OpenAI generateText error: ${err.message}`);
    }
    return null;
  }

  /**
   * Generates a structured JSON response from Gemini or OpenAI with cross-provider fallback
   */
  public async generateJSON<T = any>(
    systemPrompt: string,
    userPrompt: string,
    fallback?: () => T
  ): Promise<T> {
    if (!this.isExternalAiDisabledInTest()) {
      const providers =
        config.ai.provider === 'openai'
          ? [() => this.tryOpenAiJson<T>(systemPrompt, userPrompt), () => this.tryGeminiJson<T>(systemPrompt, userPrompt)]
          : [() => this.tryGeminiJson<T>(systemPrompt, userPrompt), () => this.tryOpenAiJson<T>(systemPrompt, userPrompt)];

      for (const attempt of providers) {
        const result = await attempt();
        if (result !== null) return result;
      }
    }

    if (fallback) {
      return fallback();
    }
    throw new Error('AI generation failed and no fallback provided');
  }

  /**
   * Generates plaintext response (e.g. cover letter or email outreach) with cross-provider fallback
   */
  public async generateText(
    systemPrompt: string,
    userPrompt: string,
    fallback?: () => string
  ): Promise<string> {
    if (!this.isExternalAiDisabledInTest()) {
      const providers =
        config.ai.provider === 'openai'
          ? [() => this.tryOpenAiText(systemPrompt, userPrompt), () => this.tryGeminiText(systemPrompt, userPrompt)]
          : [() => this.tryGeminiText(systemPrompt, userPrompt), () => this.tryOpenAiText(systemPrompt, userPrompt)];

      for (const attempt of providers) {
        const text = await attempt();
        if (text) return text;
      }
    }

    if (fallback) {
      return fallback();
    }
    return '';
  }

  /**
   * Generates a vector embedding for semantic matching
   */
  public async generateEmbedding(text: string): Promise<number[] | null> {
    if (this.isExternalAiDisabledInTest()) {
      return null;
    }

    const provider = config.ai.provider;

    // 1. Gemini Embedding
    if (
      provider === 'gemini' &&
      config.ai.geminiApiKey &&
      (!this.geminiQuotaExceededUntil || Date.now() > this.geminiQuotaExceededUntil)
    ) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent`;
        const response = await axios.post(
          url,
          {
            content: { parts: [{ text: text.slice(0, 8000) }] },
          },
          { headers: { 'x-goog-api-key': config.ai.geminiApiKey }, timeout: 8000, maxRedirects: 0 }
        );
        return response.data?.embedding?.values || null;
      } catch (err: any) {
        const msg = err.response?.data?.error?.message || err.message || '';
        if (err.response?.status === 429 || msg.includes('quota') || msg.includes('Quota exceeded')) {
          this.geminiQuotaExceededUntil = Date.now() + 60 * 60 * 1000;
        }
        logger.debug(`Gemini embedding notice: ${msg}`);
      }
    }

    // 2. OpenAI Embedding
    if (provider === 'openai' && this.openai && config.openai.apiKey) {
      try {
        const res = await this.openai.embeddings.create({
          model: config.openai.embeddingModel,
          input: text.slice(0, 8000),
        });
        return res.data[0].embedding;
      } catch (err: any) {
        logger.debug(`OpenAI embedding notice: ${err.message}`);
      }
    }

    return null;
  }
}

