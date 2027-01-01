export type FollowUpType =
  | 'application_status'
  | 'interview_thank_you'
  | 'delayed_decision'
  | 'offer_clarification';

export interface FollowUpScheduleInput {
  now: Date;
  lastContactAt?: Date | null;
  timezone?: string;
  cooldownDays?: number;
}

function getLocalParts(date: Date, timeZone: string): { weekday: number; hour: number } {
  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      weekday: 'short',
      hour: 'numeric',
      hour12: false,
    });
    const parts = fmt.formatToParts(date);
    const wdStr = parts.find((p) => p.type === 'weekday')?.value || 'Mon';
    const hrStr = parts.find((p) => p.type === 'hour')?.value || '10';
    const wdMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    return {
      weekday: wdMap[wdStr] ?? date.getUTCDay(),
      hour: Number(hrStr) % 24,
    };
  } catch {
    return { weekday: date.getUTCDay(), hour: date.getUTCHours() };
  }
}

/**
 * Computes the next eligible working-day, non-quiet-hours follow-up suggestion
 * respecting candidate timezone and cooldown days. Never schedules automatic sending.
 */
export function computeNextFollowUpWindow(input: FollowUpScheduleInput): {
  proposedAt: Date;
  adjustedForWeekend: boolean;
  adjustedForQuietHours: boolean;
  adjustedForCooldown: boolean;
} {
  const tz = input.timezone || 'Asia/Kolkata';
  const cooldownDays = Math.max(1, input.cooldownDays ?? 3);
  const minAfterCooldown = input.lastContactAt
    ? new Date(input.lastContactAt.getTime() + cooldownDays * 86400000)
    : input.now;

  let candidate = new Date(Math.max(input.now.getTime(), minAfterCooldown.getTime()));
  const adjustedForCooldown = candidate.getTime() > input.now.getTime();
  let adjustedForWeekend = false;
  let adjustedForQuietHours = false;

  for (let i = 0; i < 14; i++) {
    const { weekday, hour } = getLocalParts(candidate, tz);
    if (weekday === 0 || weekday === 6) {
      adjustedForWeekend = true;
      // Advance by 1 day and set to ~09:30 local equivalent
      candidate = new Date(candidate.getTime() + 86400000);
      continue;
    }
    if (hour < 9 || hour >= 20) {
      adjustedForQuietHours = true;
      const hoursToAdd = hour >= 20 ? 24 - hour + 9.5 : 9.5 - hour;
      candidate = new Date(candidate.getTime() + hoursToAdd * 3600000);
      continue;
    }
    break;
  }

  return {
    proposedAt: candidate,
    adjustedForWeekend,
    adjustedForQuietHours,
    adjustedForCooldown,
  };
}
