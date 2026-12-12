/**
 * Date/time helpers.
 *
 * Rule: every appointment instant is displayed in the *salon's* IANA time zone, never
 * the browser's. A `DateKey` ("YYYY-MM-DD") always means a salon-local calendar date.
 * The date picker works with plain calendar days: a `Date` from the picker is converted
 * to a DateKey using its year/month/day fields only, so the browser time zone never
 * shifts the chosen day.
 */
import type { DateKey, UtcInstant } from '@/types/api';

const pad = (n: number) => String(n).padStart(2, '0');

function partsInZone(instant: Date, timeZone: string) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const map: Record<string, string> = {};
  for (const p of fmt.formatToParts(instant)) map[p.type] = p.value;
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour),
    minute: Number(map.minute),
  };
}

export function todayInZone(timeZone: string, now: Date = new Date()): DateKey {
  const p = partsInZone(now, timeZone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

export function dateKeyOfInstant(instant: UtcInstant, timeZone: string): DateKey {
  const p = partsInZone(new Date(instant), timeZone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** Minutes since salon-local midnight for an instant (used to position calendar blocks). */
export function minutesInZone(instant: UtcInstant, timeZone: string): number {
  const p = partsInZone(new Date(instant), timeZone);
  return p.hour * 60 + p.minute;
}

/** Calendar Date (from the picker) -> DateKey, ignoring time zones. */
export function dateKeyFromCalendarDate(date: Date): DateKey {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** DateKey -> calendar Date at local noon (noon avoids DST edge cases in the picker). */
export function calendarDateFromKey(key: DateKey): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1, 12);
}

export function addDays(key: DateKey, days: number): DateKey {
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + days));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** 0 = Monday … 6 = Sunday (matches the backend). */
export function weekdayOf(key: DateKey): number {
  const [y, m, d] = key.split('-').map(Number);
  const js = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1)).getUTCDay();
  return (js + 6) % 7;
}

export function startOfWeek(key: DateKey): DateKey {
  return addDays(key, -weekdayOf(key));
}

export function startOfMonth(key: DateKey): DateKey {
  return `${key.slice(0, 7)}-01`;
}

export function daysInMonth(key: DateKey): number {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y ?? 1970, m ?? 1, 0)).getUTCDate();
}

export function compareKeys(a: DateKey, b: DateKey): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Convert a salon-local wall time to a UTC ISO instant without relying on the browser
 * time zone. Iteratively corrects the offset (handles DST); returns null for wall times
 * that do not exist in the zone (spring-forward gap).
 */
export function zonedWallTimeToUtc(key: DateKey, hhmm: string, timeZone: string): UtcInstant | null {
  const [y, m, d] = key.split('-').map(Number);
  const [hh, mm] = hhmm.split(':').map(Number);
  const target = Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1, hh ?? 0, mm ?? 0);
  let guess = target;
  for (let i = 0; i < 3; i += 1) {
    const p = partsInZone(new Date(guess), timeZone);
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    guess += target - asUtc;
  }
  const check = partsInZone(new Date(guess), timeZone);
  if (Date.UTC(check.year, check.month - 1, check.day, check.hour, check.minute) !== target) return null;
  return new Date(guess).toISOString().replace('.000Z', 'Z');
}

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const WEEKDAYS_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function hhmm(wall: string | null | undefined): string {
  return wall ? wall.slice(0, 5) : '';
}
