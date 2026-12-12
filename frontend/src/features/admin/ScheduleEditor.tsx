import { useState } from 'react';

import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { InlineAlert } from '@/components/ui/States';
import { hhmm, WEEKDAYS } from '@/lib/datetime';
import type { WeeklyInterval } from '@/types/api';

interface Row {
  key: string;
  weekday: number;
  start: string;
  end: string;
}

let rowCounter = 0;
const toRows = (items: WeeklyInterval[]): Row[] =>
  items.map((i) => ({ key: `r${(rowCounter += 1)}`, weekday: i.weekday, start: hhmm(i.start_time), end: hhmm(i.end_time) }));

/** Client-side check mirroring the server: start < end and no overlaps within a weekday. */
export function validateIntervals(rows: { weekday: number; start: string; end: string }[], label: string): string | null {
  for (const r of rows) {
    if (!r.start || !r.end || r.start >= r.end) return `${WEEKDAYS[r.weekday]}: ${label} must start before it ends.`;
  }
  for (let d = 0; d < 7; d += 1) {
    const day = rows.filter((r) => r.weekday === d).sort((a, b) => a.start.localeCompare(b.start));
    for (let i = 1; i < day.length; i += 1) {
      const prev = day[i - 1];
      const cur = day[i];
      if (prev && cur && cur.start < prev.end) return `${WEEKDAYS[d]}: overlapping ${label}.`;
    }
  }
  return null;
}

function IntervalList({
  title,
  rows,
  onChange,
  addLabel,
}: {
  title: string;
  rows: Row[];
  onChange: (rows: Row[]) => void;
  addLabel: string;
}) {
  return (
    <fieldset className="space-y-3">
      <legend className="text-[13px] font-medium uppercase tracking-wider text-taupe">{title}</legend>
      {rows.length === 0 ? <p className="text-sm text-taupe">None.</p> : null}
      {rows.map((row) => (
        <div key={row.key} className="flex flex-wrap items-end gap-2">
          <label className="text-[12.5px] text-taupe">
            Day
            <select
              className="mt-1 block h-10 rounded-lg border border-sand bg-white/70 px-3 text-[14px] text-ink"
              value={row.weekday}
              onChange={(e) => onChange(rows.map((r) => (r.key === row.key ? { ...r, weekday: Number(e.target.value) } : r)))}
            >
              {WEEKDAYS.map((d, i) => (
                <option key={d} value={i}>
                  {d}
                </option>
              ))}
            </select>
          </label>
          <label className="text-[12.5px] text-taupe">
            From
            <input
              type="time"
              step={300}
              className="mt-1 block h-10 rounded-lg border border-sand bg-white/70 px-3 text-[14px] text-ink"
              value={row.start}
              onChange={(e) => onChange(rows.map((r) => (r.key === row.key ? { ...r, start: e.target.value } : r)))}
            />
          </label>
          <label className="text-[12.5px] text-taupe">
            To
            <input
              type="time"
              step={300}
              className="mt-1 block h-10 rounded-lg border border-sand bg-white/70 px-3 text-[14px] text-ink"
              value={row.end}
              onChange={(e) => onChange(rows.map((r) => (r.key === row.key ? { ...r, end: e.target.value } : r)))}
            />
          </label>
          <button
            type="button"
            onClick={() => onChange(rows.filter((r) => r.key !== row.key))}
            className="mb-1 rounded-full p-2 text-taupe hover:bg-cream hover:text-danger"
            aria-label={`Remove ${WEEKDAYS[row.weekday]} ${row.start}–${row.end}`}
          >
            <Icon name="trash" size={16} />
          </button>
        </div>
      ))}
      <Button
        variant="ghost"
        size="sm"
        icon={<Icon name="plus" size={15} />}
        onClick={() => onChange([...rows, { key: `r${(rowCounter += 1)}`, weekday: 0, start: '10:00', end: '18:00' }])}
      >
        {addLabel}
      </Button>
    </fieldset>
  );
}

export function ScheduleEditor({
  workingHours,
  breaks,
  saving,
  serverError,
  onSave,
}: {
  workingHours: WeeklyInterval[];
  breaks: WeeklyInterval[];
  saving: boolean;
  serverError: string | null;
  onSave: (workingHours: WeeklyInterval[], breaks: WeeklyInterval[]) => void;
}) {
  const [hours, setHours] = useState<Row[]>(() => toRows(workingHours));
  const [pauses, setPauses] = useState<Row[]>(() => toRows(breaks));
  const [error, setError] = useState<string | null>(null);

  const save = () => {
    const problem = validateIntervals(hours, 'working hours') ?? validateIntervals(pauses, 'breaks');
    setError(problem);
    if (problem) return;
    const toApi = (rows: Row[]): WeeklyInterval[] =>
      rows.map((r) => ({ weekday: r.weekday, start_time: r.start, end_time: r.end }));
    onSave(toApi(hours), toApi(pauses));
  };

  return (
    <div className="space-y-8">
      <IntervalList title="Working hours" rows={hours} onChange={setHours} addLabel="Add working interval" />
      <IntervalList title="Breaks" rows={pauses} onChange={setPauses} addLabel="Add break" />
      <p className="text-[12.5px] text-taupe">
        Times are salon-local. Bookings are only offered where working hours overlap the salon&apos;s opening hours.
        Changing the schedule does not move existing appointments.
      </p>
      {error || serverError ? <InlineAlert tone="error">{error ?? serverError}</InlineAlert> : null}
      <Button onClick={save} loading={saving}>
        Save schedule
      </Button>
    </div>
  );
}
