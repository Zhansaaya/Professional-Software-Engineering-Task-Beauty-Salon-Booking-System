import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';

import { errorMessage } from '@/api/client';
import { specialistApi } from '@/api/endpoints';
import { Button } from '@/components/ui/Button';
import { Card, SectionHeading } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';
import { ChangePasswordCard } from '@/features/auth/ChangePasswordCard';
import { useSalon } from '@/features/salon/useSalon';
import { summariseHours } from '@/lib/schedule';
import { addDays, dateKeyOfInstant, hhmm, todayInZone, WEEKDAYS } from '@/lib/datetime';
import { formatDateKey, formatDateTime, formatDuration, formatTime } from '@/lib/format';
import { ACTION_LABELS, allowedTransitions } from '@/lib/status';
import type { Appointment, AppointmentStatus } from '@/types/api';

const RANGE_DAYS = 7;

function AppointmentItem({ a, onStatus, busy }: { a: Appointment; onStatus: (s: AppointmentStatus) => void; busy: boolean }) {
  const actions = allowedTransitions(a.status, 'specialist', a.starts_at);
  return (
    <li className="rounded-2xl border border-sand bg-white/60 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-display text-2xl tabular-nums text-ink">
            {formatTime(a.starts_at, a.timezone)}
            <span className="text-taupe"> – {formatTime(a.ends_at, a.timezone)}</span>
          </p>
          <p className="mt-1 text-[15px] text-ink">
            {a.service_name} <span className="text-taupe">· {formatDuration(a.duration_minutes)}</span>
          </p>
        </div>
        <StatusBadge status={a.status} />
      </div>
      <dl className="mt-4 grid gap-2 text-[14px] sm:grid-cols-2">
        <div>
          <dt className="text-taupe">Client</dt>
          <dd>{a.contact_name}</dd>
        </div>
        <div>
          <dt className="text-taupe">Phone</dt>
          <dd>
            <a href={`tel:${a.contact_phone.replace(/\s/g, '')}`} className="hover:underline">
              {a.contact_phone || '—'}
            </a>
          </dd>
        </div>
        {a.notes ? (
          <div className="sm:col-span-2">
            <dt className="text-taupe">Client notes</dt>
            <dd className="whitespace-pre-line">{a.notes}</dd>
          </div>
        ) : null}
      </dl>
      {actions.length ? (
        <div className="mt-4 flex flex-wrap gap-2 border-t border-sand pt-4">
          {actions.map((target) => (
            <Button
              key={target}
              size="sm"
              variant={target === 'confirmed' || target === 'completed' ? 'primary' : 'secondary'}
              disabled={busy}
              onClick={() => onStatus(target)}
            >
              {ACTION_LABELS[target]}
            </Button>
          ))}
        </div>
      ) : null}
    </li>
  );
}

export function SpecialistSchedulePage() {
  const salon = useSalon();
  const tz = salon.data?.timezone ?? 'UTC';
  const today = todayInZone(tz);
  const [start, setStart] = useState<string | null>(null);
  const from = start ?? today;
  const queryClient = useQueryClient();
  const { notify } = useToast();

  const profile = useQuery({ queryKey: ['specialist', 'me'], queryFn: specialistApi.me });
  const timeOff = useQuery({ queryKey: ['specialist', 'time-off'], queryFn: specialistApi.timeOff });
  const appointments = useQuery({
    queryKey: ['specialist', 'appointments', from],
    queryFn: () => specialistApi.appointments(from, RANGE_DAYS),
    enabled: Boolean(salon.data),
  });

  const setStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: AppointmentStatus }) => specialistApi.setStatus(id, status),
    onSuccess: () => {
      notify('Status updated.');
      void queryClient.invalidateQueries({ queryKey: ['specialist', 'appointments'] });
    },
    onError: (err) => notify(errorMessage(err), 'error'),
  });

  const byDay = useMemo(() => {
    const groups = new Map<string, Appointment[]>();
    for (let i = 0; i < RANGE_DAYS; i += 1) groups.set(addDays(from, i), []);
    for (const a of appointments.data ?? []) groups.get(dateKeyOfInstant(a.starts_at, tz))?.push(a);
    return [...groups.entries()];
  }, [appointments.data, from, tz]);

  if (profile.isError) return <ErrorState error={profile.error} onRetry={() => profile.refetch()} />;

  return (
    <div className="space-y-10">
      <SectionHeading
        as="h1"
        eyebrow="My schedule"
        title={profile.data ? `Good day, ${profile.data.display_name.split(' ')[0]}` : 'My schedule'}
        description={`All times in ${tz.replace(/_/g, ' ')}.`}
      />
      <div className="grid gap-8 xl:grid-cols-[1fr_320px]">
        <section aria-label="Appointments">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-2xl">
              {formatDateKey(from, { weekday: undefined, month: 'short' })} –{' '}
              {formatDateKey(addDays(from, RANGE_DAYS - 1), { weekday: undefined, month: 'short' })}
            </h2>
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" onClick={() => setStart(addDays(from, -RANGE_DAYS))} aria-label="Previous week">
                <Icon name="chevronLeft" size={16} />
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setStart(null)}>
                Today
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setStart(addDays(from, RANGE_DAYS))} aria-label="Next week">
                <Icon name="chevronRight" size={16} />
              </Button>
            </div>
          </div>
          {appointments.isPending ? (
            <LoadingState />
          ) : appointments.isError ? (
            <ErrorState error={appointments.error} onRetry={() => appointments.refetch()} />
          ) : (appointments.data ?? []).length === 0 ? (
            <EmptyState icon="calendar" title="No appointments in this period" />
          ) : (
            <div className="space-y-8">
              {byDay
                .filter(([, items]) => items.length)
                .map(([day, items]) => (
                  <div key={day}>
                    <h3 className="mb-3 flex items-baseline gap-3 text-xl">
                      {formatDateKey(day)}
                      {day === today ? <span className="eyebrow">Today</span> : null}
                    </h3>
                    <ul className="space-y-3">
                      {items.map((a) => (
                        <AppointmentItem
                          key={a.id}
                          a={a}
                          busy={setStatus.isPending}
                          onStatus={(status) => setStatus.mutate({ id: a.id, status })}
                        />
                      ))}
                    </ul>
                  </div>
                ))}
            </div>
          )}
        </section>

        <aside className="space-y-6">
          <Card className="p-6">
            <h2 className="text-2xl">Working hours</h2>
            {profile.isPending ? (
              <LoadingState className="py-6" />
            ) : (
              <>
                <ul className="mt-4 space-y-1 text-[14px]">
                  {summariseHours(profile.data.working_hours).map((h) => (
                    <li key={h}>{h}</li>
                  ))}
                  {profile.data.working_hours.length === 0 ? <li className="text-taupe">No hours set yet</li> : null}
                </ul>
                {profile.data.breaks.length ? (
                  <>
                    <p className="mt-5 text-[12px] font-medium uppercase tracking-wider text-taupe">Breaks</p>
                    <ul className="mt-1.5 space-y-1 text-[14px]">
                      {profile.data.breaks.map((b) => (
                        <li key={`${b.weekday}-${b.start_time}`}>
                          {WEEKDAYS[b.weekday]} {hhmm(b.start_time)}–{hhmm(b.end_time)}
                        </li>
                      ))}
                    </ul>
                  </>
                ) : null}
              </>
            )}
          </Card>
          <Card className="p-6">
            <h2 className="text-2xl">Time off</h2>
            {timeOff.data?.length ? (
              <ul className="mt-4 space-y-2 text-[14px]">
                {timeOff.data.map((t) => (
                  <li key={t.id}>
                    {formatDateTime(t.starts_at, tz)} → {formatDateTime(t.ends_at, tz)}
                    {t.reason ? <span className="block text-taupe">{t.reason}</span> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-taupe">No upcoming time off. Ask the salon manager to add holidays.</p>
            )}
          </Card>
          <ChangePasswordCard />
        </aside>
      </div>
    </div>
  );
}
