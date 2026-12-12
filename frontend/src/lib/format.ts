import type { AppointmentStatus, DateKey, UtcInstant } from '@/types/api';

const LOCALE = 'en-GB';

/** Money is always integer minor units (e.g. tiyn for KZT); never floats in arithmetic. */
export function formatMoney(minor: number, currency: string): string {
  const fractionDigits = minor % 100 === 0 ? 0 : 2;
  try {
    return new Intl.NumberFormat(LOCALE, {
      style: 'currency',
      currency,
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    }).format(minor / 100);
  } catch {
    return `${(minor / 100).toFixed(fractionDigits)} ${currency}`;
  }
}

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export function formatTime(instant: UtcInstant, timeZone: string): string {
  return new Intl.DateTimeFormat(LOCALE, { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(
    new Date(instant),
  );
}

export function formatDateLong(instant: UtcInstant, timeZone: string): string {
  return new Intl.DateTimeFormat(LOCALE, {
    timeZone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(instant));
}

export function formatDateShort(instant: UtcInstant, timeZone: string): string {
  return new Intl.DateTimeFormat(LOCALE, { timeZone, weekday: 'short', day: 'numeric', month: 'short' }).format(
    new Date(instant),
  );
}

export function formatDateTime(instant: UtcInstant, timeZone: string): string {
  return `${formatDateShort(instant, timeZone)}, ${formatTime(instant, timeZone)}`;
}

/** Formats a salon-local calendar date without any time-zone conversion. */
export function formatDateKey(key: DateKey, options: Intl.DateTimeFormatOptions = {}): string {
  const [y, m, d] = key.split('-').map(Number);
  return new Intl.DateTimeFormat(LOCALE, {
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...options,
  }).format(new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1)));
}

export const STATUS_LABELS: Record<AppointmentStatus, string> = {
  pending: 'Awaiting confirmation',
  confirmed: 'Confirmed',
  completed: 'Completed',
  cancelled: 'Cancelled',
  no_show: 'No-show',
};

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

export function timeZoneLabel(timeZone: string): string {
  return timeZone.replace(/_/g, ' ');
}
