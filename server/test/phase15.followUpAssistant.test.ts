import { afterEach, describe, expect, it, vi } from 'vitest';
import { Application } from '../src/models/Application';
import { CandidateProfile } from '../src/models/CandidateProfile';
import { EmailAccount } from '../src/models/EmailAccount';
import { OutreachMessage } from '../src/models/OutreachMessage';
import { RecruiterContact } from '../src/models/RecruiterContact';
import { CareerStudioService } from '../src/services/CareerStudioService';
import { computeNextFollowUpWindow } from '../src/services/followUpPolicy';
import { RecruiterOutreachService } from '../src/services/RecruiterOutreachService';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Phase 15 — Recruiter Follow-Up Assistant Gate', () => {
  it('shifts weekend and quiet-hours follow-up suggestions to the next working-day morning in candidate timezone', () => {
    // Saturday 11:00 UTC -> Saturday 16:30 IST -> must shift to Monday
    const sat = new Date('2026-12-26T11:00:00Z');
    const win = computeNextFollowUpWindow({ now: sat, timezone: 'Asia/Kolkata', cooldownDays: 3 });
    expect(win.adjustedForWeekend).toBe(true);
    const day = win.proposedAt.getUTCDay();
    expect(day).not.toBe(0);
    expect(day).not.toBe(6);
  });

  it('asks user to select application on ambiguous threads and blocks opted-out contacts', async () => {
    vi.spyOn(CandidateProfile, 'findOne').mockResolvedValue({ userId: 'u1', fullName: 'Aarav', skills: [] } as any);
    vi.spyOn(RecruiterContact, 'findOne').mockResolvedValue({
      _id: 'rec-1',
      userId: 'u1',
      name: 'Priya',
      email: 'priya@acme.com',
      company: 'Acme',
      optOut: false,
    } as any);
    vi.spyOn(Application, 'find').mockReturnValue({
      populate: () => ({
        sort: () => ({
          limit: vi.fn().mockResolvedValue([
            { _id: 'app-1', status: 'applied', jobId: { title: 'SDE-1', company: 'Acme' } },
            { _id: 'app-2', status: 'interview', jobId: { title: 'SDE-2', company: 'Acme' } },
          ]),
        }),
      }),
    } as any);

    const studio = CareerStudioService.getInstance();
    const ambiguous = await studio.composeFollowUpDraft({ userId: 'u1', recruiterId: 'rec-1' });
    expect(ambiguous.requiresApplicationSelection).toBe(true);
    expect(ambiguous.candidateApplications).toHaveLength(2);

    // Opt-out check
    vi.spyOn(RecruiterContact, 'findOne').mockResolvedValue({
      _id: 'rec-2',
      userId: 'u1',
      name: 'Priya',
      email: 'priya@acme.com',
      company: 'Acme',
      optOut: true,
    } as any);
    await expect(studio.composeFollowUpDraft({ userId: 'u1', recruiterId: 'rec-2' })).rejects.toThrow(/opted out/i);
  });

  it('blocks stale follow-up if reply arrived while draft was open, blocks wrong recipient, and suppresses duplicate clicks', async () => {
    const draftOpenedAt = new Date('2026-12-30T10:00:00Z');
    const outreach = new RecruiterOutreachService();

    // 1. Duplicate click suppression
    vi.spyOn(OutreachMessage, 'findOne').mockResolvedValueOnce({ _id: 'msg-existing', status: 'sent' } as any);
    const dupRes = await outreach.sendApplicationFollowUp({
      userId: 'u1',
      recruiterId: 'rec-1',
      applicationId: 'app-1',
      subject: 'Follow-up',
      body: 'Hello',
      idempotencyKey: 'click-1',
      confirmedByUser: true,
    });
    expect(dupRes.duplicateSuppressed).toBe(true);

    // 2. Wrong recipient
    vi.spyOn(OutreachMessage, 'findOne').mockResolvedValue(null);
    vi.spyOn(RecruiterContact, 'findOne').mockResolvedValue({
      _id: 'rec-wrong',
      userId: 'u1',
      name: 'Bob',
      email: 'bob@other.com',
      company: 'OtherCorp',
      optOut: false,
    } as any);
    vi.spyOn(Application, 'findOne').mockReturnValue({
      populate: vi.fn().mockResolvedValue({
        _id: 'app-1',
        status: 'applied',
        jobId: { title: 'Backend', company: 'Acme' },
        timeline: [],
      }),
    } as any);
    await expect(
      outreach.sendApplicationFollowUp({
        userId: 'u1',
        recruiterId: 'rec-wrong',
        applicationId: 'app-1',
        subject: 'Follow-up',
        body: 'Hello',
        idempotencyKey: 'click-2',
        confirmedByUser: true,
      })
    ).rejects.toThrow(/does not match/i);

    // 3. Reply arrived while draft was open -> cancelled without calling EmailAccount
    const emailSpy = vi.spyOn(EmailAccount, 'findOne');
    vi.spyOn(RecruiterContact, 'findOne').mockResolvedValue({
      _id: 'rec-1',
      userId: 'u1',
      name: 'Priya',
      email: 'priya@acme.com',
      company: 'Acme',
      optOut: false,
    } as any);
    vi.spyOn(Application, 'findOne').mockReturnValue({
      populate: vi.fn().mockResolvedValue({
        _id: 'app-1',
        status: 'applied',
        jobId: { title: 'Backend', company: 'Acme' },
        timeline: [{ status: 'interview', changedAt: new Date('2026-12-30T11:00:00Z'), notes: 'Reply received' }],
      }),
    } as any);
    await expect(
      outreach.sendApplicationFollowUp({
        userId: 'u1',
        recruiterId: 'rec-1',
        applicationId: 'app-1',
        subject: 'Follow-up',
        body: 'Hello',
        idempotencyKey: 'click-3',
        confirmedByUser: true,
        draftOpenedAt,
      })
    ).rejects.toThrow(/Reply arrived/i);
    expect(emailSpy).not.toHaveBeenCalled();
  });
});
