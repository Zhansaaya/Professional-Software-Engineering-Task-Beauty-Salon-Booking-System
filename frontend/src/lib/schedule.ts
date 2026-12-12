import { hhmm, WEEKDAYS_SHORT } from '@/lib/datetime';
import type { WeeklyInterval } from '@/types/api';

/** Summarise weekly hours as e.g. "Mon–Fri 10:00–19:00". */
export function summariseHours(intervals: WeeklyInterval[]): string[] {
  const byDay = new Map<number, string>();
  for (const w of intervals) {
    const label = `${hhmm(w.start_time)}–${hhmm(w.end_time)}`;
    byDay.set(w.weekday, byDay.has(w.weekday) ? `${byDay.get(w.weekday)}, ${label}` : label);
  }
  const groups: { from: number; to: number; label: string }[] = [];
  for (let d = 0; d < 7; d += 1) {
    const label = byDay.get(d);
    if (!label) continue;
    const last = groups[groups.length - 1];
    if (last && last.label === label && last.to === d - 1) last.to = d;
    else groups.push({ from: d, to: d, label });
  }
  return groups.map((g) =>
    g.from === g.to
      ? `${WEEKDAYS_SHORT[g.from]} ${g.label}`
      : `${WEEKDAYS_SHORT[g.from]}–${WEEKDAYS_SHORT[g.to]} ${g.label}`,
  );
}
