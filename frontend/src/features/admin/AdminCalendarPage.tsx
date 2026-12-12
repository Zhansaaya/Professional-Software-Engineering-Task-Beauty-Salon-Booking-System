import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';

import { adminApi } from '@/api/endpoints';
import { Button } from '@/components/ui/Button';
import { SectionHeading } from '@/components/ui/Card';
import { SelectField } from '@/components/ui/Field';
import { Icon } from '@/components/ui/Icon';
import { statusBlockStyles } from '@/components/ui/StatusBadge';
import { ErrorState, LoadingState } from '@/components/ui/States';
import { useSalon } from '@/features/salon/useSalon';
import { cn } from '@/lib/cn';
import {
  addDays,
  daysInMonth,
  dateKeyOfInstant,
  minutesInZone,
  startOfMonth,
  startOfWeek,
  todayInZone,
  WEEKDAYS_SHORT,
} from '@/lib/datetime';
import { formatDateKey, formatTime, STATUS_LABELS } from '@/lib/format';
import type { Appointment, AppointmentStatus, SpecialistAdmin } from '@/types/api';

import { AdminAppointmentDialog } from './AdminAppointmentDialog';
import { NewAppointmentDialog } from './NewAppointmentDialog';

type View = 'day' | 'week' | 'month';
const HOUR_PX = 64;

function rangeFor(view: View, anchor: string): { start: string; end: string } {
  if (view === 'day') return { start: anchor, end: anchor };
  if (view === 'week') {
    const start = startOfWeek(anchor);
    return { start, end: addDays(start, 6) };
  }
  const first = startOfMonth(anchor);
  const gridStart = startOfWeek(first);
  const last = addDays(first, daysInMonth(first) - 1);
  return { start: gridStart, end: addDays(startOfWeek(last), 6) };
}

function shift(view: View, anchor: string, dir: 1 | -1): string {
  if (view === 'day') return addDays(anchor, dir);
  if (view === 'week') return addDays(anchor, 7 * dir);
  const first = startOfMonth(anchor);
  return dir === 1 ? addDays(first, daysInMonth(first)) : startOfMonth(addDays(first, -1));
}

function Chip({ a, tz, onOpen }: { a: Appointment; tz: string; onOpen: (a: Appointment) => void }) {
  return (
    <button
      type="button"
      onClick={() => onOpen(a)}
      className={cn(
        'w-full truncate rounded-md border-l-[3px] px-2 py-1 text-left text-[12px] text-ink hover:brightness-95',
        statusBlockStyles[a.status],
      )}
      aria-label={`${formatTime(a.starts_at, tz)} ${a.service_name} for ${a.contact_name}, ${STATUS_LABELS[a.status]}`}
    >
      <span className="tabular-nums font-medium">{formatTime(a.starts_at, tz)}</span> {a.contact_name}
    </button>
  );
}

function DayView({
  day,
  appointments,
  specialists,
  tz,
  openHour,
  closeHour,
  onOpen,
}: {
  day: string;
  appointments: Appointment[];
  specialists: SpecialistAdmin[];
  tz: string;
  openHour: number;
  closeHour: number;
  onOpen: (a: Appointment) => void;
}) {
  const hours = Array.from({ length: closeHour - openHour }, (_, i) => openHour + i);
  const columns = specialists.filter((s) => s.is_active || appointments.some((a) => a.specialist_id === s.id));
  const height = hours.length * HOUR_PX;
  return (
    <div className="overflow-x-auto rounded-2xl border border-sand bg-white/60">
      <div className="min-w-[640px]">
        <div className="grid border-b border-sand" style={{ gridTemplateColumns: `64px repeat(${columns.length}, minmax(140px, 1fr))` }}>
          <div />
          {columns.map((s) => (
            <div key={s.id} className="border-l border-sand px-3 py-3 text-[13px] font-medium text-ink">
              {s.display_name}
            </div>
          ))}
        </div>
        <div className="grid" style={{ gridTemplateColumns: `64px repeat(${columns.length}, minmax(140px, 1fr))` }}>
          <div className="relative" style={{ height }}>
            {hours.map((h, i) => (
              <span key={h} className="absolute right-2 -translate-y-2 text-[11px] tabular-nums text-taupe" style={{ top: i * HOUR_PX }}>
                {String(h).padStart(2, '0')}:00
              </span>
            ))}
          </div>
          {columns.map((s) => (
            <div key={s.id} className="relative border-l border-sand" style={{ height }} aria-label={`${s.display_name}, ${formatDateKey(day)}`}>
              {hours.map((h, i) => (
                <div key={h} className="absolute inset-x-0 border-t border-sand/70" style={{ top: i * HOUR_PX }} />
              ))}
              {appointments
                .filter((a) => a.specialist_id === s.id)
                .map((a) => {
                  const startMin = minutesInZone(a.starts_at, tz) - openHour * 60;
                  const top = Math.max(0, (startMin / 60) * HOUR_PX);
                  const blockHeight = Math.max(28, (a.duration_minutes / 60) * HOUR_PX - 4);
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => onOpen(a)}
                      className={cn(
                        'absolute inset-x-1.5 overflow-hidden rounded-lg border-l-[3px] px-2.5 py-1.5 text-left text-[12px] leading-tight text-ink shadow-sm hover:brightness-95',
                        statusBlockStyles[a.status],
                      )}
                      style={{ top: top + 2, height: blockHeight }}
                      aria-label={`${formatTime(a.starts_at, tz)} ${a.service_name}, ${a.contact_name}, ${STATUS_LABELS[a.status]}`}
                    >
                      <span className="block font-medium tabular-nums">
                        {formatTime(a.starts_at, tz)}–{formatTime(a.ends_at, tz)}
                      </span>
                      <span className="block truncate">{a.service_name}</span>
                      <span className="block truncate text-taupe">{a.contact_name}</span>
                    </button>
                  );
                })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function AdminCalendarPage() {
  const salon = useSalon();
  const tz = salon.data?.timezone ?? 'UTC';
  const [view, setView] = useState<View>('week');
  const [anchor, setAnchor] = useState<string | null>(null);
  const [specialistId, setSpecialistId] = useState('');
  const [status, setStatus] = useState<AppointmentStatus | ''>('');
  const [selected, setSelected] = useState<Appointment | null>(null);
  const [creating, setCreating] = useState(false);
  const today = todayInZone(tz);
  const current = anchor ?? today;
  const { start, end } = rangeFor(view, current);

  const specialists = useQuery({ queryKey: ['admin', 'specialists'], queryFn: adminApi.specialists });
  const calendar = useQuery({
    queryKey: ['admin', 'calendar', start, end, specialistId, status],
    queryFn: () => adminApi.calendar(start, end, specialistId || undefined, status || undefined),
    enabled: Boolean(salon.data),
  });

  const byDay = useMemo(() => {
    const map = new Map<string, Appointment[]>();
    for (const a of calendar.data ?? []) {
      const key = dateKeyOfInstant(a.starts_at, tz);
      map.set(key, [...(map.get(key) ?? []), a]);
    }
    return map;
  }, [calendar.data, tz]);

  const hoursRange = useMemo(() => {
    const open = salon.data?.business_hours.filter((h) => !h.is_closed) ?? [];
    const openHour = Math.min(...open.map((h) => Number(h.open_time?.slice(0, 2) ?? 9)), 9);
    const closeHour = Math.max(...open.map((h) => Math.ceil(Number(h.close_time?.slice(0, 2) ?? 18) + Number(h.close_time?.slice(3, 5) ?? 0) / 60)), 18);
    return { openHour, closeHour };
  }, [salon.data]);

  const visibleSpecialists = (specialists.data ?? []).filter((s) => !specialistId || s.id === specialistId);
  const title =
    view === 'day'
      ? formatDateKey(current, { year: 'numeric' })
      : view === 'week'
        ? `${formatDateKey(start, { weekday: undefined, month: 'short' })} – ${formatDateKey(end, { weekday: undefined, month: 'short', year: 'numeric' })}`
        : formatDateKey(startOfMonth(current), { weekday: undefined, day: undefined, month: 'long', year: 'numeric' });

  return (
    <div className="space-y-6">
      <SectionHeading
        as="h1"
        eyebrow="Calendar"
        title="Appointments"
        description={`Shown in ${tz.replace(/_/g, ' ')}`}
        action={
          <Button onClick={() => setCreating(true)} icon={<Icon name="plus" size={16} />}>
            New appointment
          </Button>
        }
      />

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-full border border-sand p-1" role="group" aria-label="Calendar view">
            {(['day', 'week', 'month'] as View[]).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => setView(v)}
                className={cn('rounded-full px-4 py-1.5 text-[13px] capitalize', view === v ? 'bg-ink text-ivory' : 'text-charcoal hover:bg-cream')}
              >
                {v}
              </button>
            ))}
          </div>
          <Button variant="secondary" size="sm" aria-label="Previous" onClick={() => setAnchor(shift(view, current, -1))}>
            <Icon name="chevronLeft" size={16} />
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setAnchor(null)}>
            Today
          </Button>
          <Button variant="secondary" size="sm" aria-label="Next" onClick={() => setAnchor(shift(view, current, 1))}>
            <Icon name="chevronRight" size={16} />
          </Button>
          <h2 className="ml-2 font-display text-2xl" aria-live="polite">
            {title}
          </h2>
        </div>
        <div className="flex flex-wrap gap-3">
          <SelectField label="Specialist" value={specialistId} onChange={(e) => setSpecialistId(e.target.value)} wrapperClassName="w-48">
            <option value="">All specialists</option>
            {specialists.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.display_name}
              </option>
            ))}
          </SelectField>
          <SelectField label="Status" value={status} onChange={(e) => setStatus(e.target.value as AppointmentStatus | '')} wrapperClassName="w-48">
            <option value="">All statuses</option>
            {(Object.keys(STATUS_LABELS) as AppointmentStatus[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </SelectField>
        </div>
      </div>

      {calendar.isPending || specialists.isPending ? (
        <LoadingState />
      ) : calendar.isError ? (
        <ErrorState error={calendar.error} onRetry={() => calendar.refetch()} />
      ) : view === 'day' ? (
        <DayView
          day={current}
          appointments={byDay.get(current) ?? []}
          specialists={visibleSpecialists}
          tz={tz}
          openHour={hoursRange.openHour}
          closeHour={hoursRange.closeHour}
          onOpen={setSelected}
        />
      ) : view === 'week' ? (
        <div className="grid gap-3 md:grid-cols-7">
          {Array.from({ length: 7 }, (_, i) => addDays(start, i)).map((day, i) => {
            const items = byDay.get(day) ?? [];
            return (
              <section key={day} className={cn('min-h-[180px] rounded-2xl border border-sand bg-white/60 p-3', day === today && 'border-gold')}>
                <button type="button" onClick={() => { setView('day'); setAnchor(day); }} className="mb-2 text-left text-[13px] hover:underline">
                  <span className="font-medium text-ink">{WEEKDAYS_SHORT[i]}</span>{' '}
                  <span className="text-taupe">{formatDateKey(day, { weekday: undefined, month: 'short' })}</span>
                </button>
                <div className="space-y-1.5">
                  {items.length ? items.map((a) => <Chip key={a.id} a={a} tz={tz} onOpen={setSelected} />) : (
                    <p className="text-[12px] text-taupe">No bookings</p>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-sand bg-white/60">
          <div className="grid grid-cols-7 border-b border-sand text-center text-[12px] font-medium uppercase tracking-wider text-taupe">
            {WEEKDAYS_SHORT.map((d) => (
              <div key={d} className="py-2">
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {(() => {
              const cells: string[] = [];
              for (let d = start; d <= end; d = addDays(d, 1)) cells.push(d);
              return cells.map((day) => {
                const items = byDay.get(day) ?? [];
                const inMonth = day.slice(0, 7) === current.slice(0, 7);
                return (
                  <div key={day} className={cn('min-h-[112px] border-b border-r border-sand p-1.5', !inMonth && 'bg-cream/40')}>
                    <button
                      type="button"
                      onClick={() => { setView('day'); setAnchor(day); }}
                      className={cn('mb-1 rounded-full px-1.5 text-[12px] tabular-nums hover:bg-cream', day === today ? 'bg-ink text-ivory hover:bg-ink' : inMonth ? 'text-ink' : 'text-taupe')}
                      aria-label={`Open ${formatDateKey(day)}`}
                    >
                      {Number(day.slice(8))}
                    </button>
                    <div className="space-y-1">
                      {items.slice(0, 3).map((a) => (
                        <Chip key={a.id} a={a} tz={tz} onOpen={setSelected} />
                      ))}
                      {items.length > 3 ? <p className="px-1 text-[11.5px] text-taupe">+{items.length - 3} more</p> : null}
                    </div>
                  </div>
                );
              });
            })()}
          </div>
        </div>
      )}

      {selected ? (
        <AdminAppointmentDialog
          appointment={selected}
          specialists={specialists.data ?? []}
          maxDaysAhead={salon.data?.max_booking_days_ahead ?? 60}
          onClose={() => setSelected(null)}
          onChanged={(a) => {
            setSelected(a);
            void calendar.refetch();
          }}
        />
      ) : null}
      {creating ? (
        <NewAppointmentDialog
          specialists={specialists.data ?? []}
          onClose={() => setCreating(false)}
          onCreated={() => {
            setCreating(false);
            void calendar.refetch();
          }}
        />
      ) : null}
    </div>
  );
}
