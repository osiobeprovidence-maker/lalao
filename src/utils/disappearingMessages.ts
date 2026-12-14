export type DisappearingMode = 'off' | 'after_read' | '24_hours' | '7_days' | '1_month' | 'custom';

export const DAY_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_AFTER_READ_MS = 24 * 60 * 60 * 1000;

/**
 * Adds exactly one calendar month in UTC, clamping month-end dates properly
 * (e.g., Jan 31 -> Feb 28/29, Mar 31 -> Apr 30).
 */
export function addOneCalendarMonthUtc(timestampMs: number): number {
  const d = new Date(timestampMs);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();
  const day = d.getUTCDate();
  const hours = d.getUTCHours();
  const minutes = d.getUTCMinutes();
  const seconds = d.getUTCSeconds();
  const ms = d.getUTCMilliseconds();

  const targetMonth = month + 1;
  const targetYear = year + Math.floor(targetMonth / 12);
  const normalizedMonth = targetMonth % 12;
  const lastDayOfTargetMonth = new Date(Date.UTC(targetYear, normalizedMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, lastDayOfTargetMonth);

  return Date.UTC(targetYear, normalizedMonth, clampedDay, hours, minutes, seconds, ms);
}

/**
 * Computes the expiration timestamp for a newly sent message.
 * - 'off' => null (never expires)
 * - 'after_read' => null until first qualifying read by recipient
 * - '24_hours' => sentAtMs + 24h
 * - '7_days' => sentAtMs + 7d
 * - '1_month' => exact calendar month from sentAtMs
 */
export function computeMessageExpiresAt(
  mode: DisappearingMode | string | undefined,
  sentAtMs: number,
  customValue?: number,
  customUnit?: 'hours' | 'days' | 'weeks' | 'months' | string,
): number | null {
  switch (mode) {
    case 'off':
    case undefined:
    case '':
      return null;
    case 'after_read':
      return null;
    case '24_hours':
      return sentAtMs + DAY_MS;
    case '7_days':
      return sentAtMs + 7 * DAY_MS;
    case '1_month':
      return addOneCalendarMonthUtc(sentAtMs);
    case 'custom': {
      const val = Math.max(1, Math.floor(customValue || 1));
      if (customUnit === 'hours') return sentAtMs + val * 60 * 60 * 1000;
      if (customUnit === 'weeks') return sentAtMs + val * 7 * DAY_MS;
      if (customUnit === 'months') {
        let ts = sentAtMs;
        for (let i = 0; i < val; i++) ts = addOneCalendarMonthUtc(ts);
        return ts;
      }
      return sentAtMs + val * DAY_MS;
    }
    default:
      return null;
  }
}

/**
 * Starts the after-read countdown ONLY on the first qualifying read.
 * Never restarts if existingExpiresAt is already set.
 */
export function computeReadExpiry(
  existingExpiresAt: number | null | undefined,
  firstReadAtMs: number,
  readExpiryMs = DEFAULT_AFTER_READ_MS,
): number {
  if (typeof existingExpiresAt === 'number' && existingExpiresAt > 0) {
    return existingExpiresAt;
  }
  return firstReadAtMs + readExpiryMs;
}

/**
 * Returns true ONLY if expiresAt is explicitly set (> 0) and has passed.
 * Messages with null/undefined expiresAt ('off' or unread 'after_read') NEVER expire.
 */
export function isMessageExpired(expiresAt: number | null | undefined, nowMs: number): boolean {
  if (typeof expiresAt !== 'number' || expiresAt <= 0) return false;
  return nowMs >= expiresAt;
}
