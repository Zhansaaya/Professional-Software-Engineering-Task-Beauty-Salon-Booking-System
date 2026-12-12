import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { errorMessage } from '@/api/client';
import { adminApi } from '@/api/endpoints';
import { Button } from '@/components/ui/Button';
import { Card, SectionHeading } from '@/components/ui/Card';
import { Checkbox, TextField } from '@/components/ui/Field';
import { Icon } from '@/components/ui/Icon';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';
import { ChangePasswordCard } from '@/features/auth/ChangePasswordCard';
import { hhmm, WEEKDAYS } from '@/lib/datetime';
import { formatDateKey } from '@/lib/format';
import type { BusinessHours, SalonSettings } from '@/types/api';

function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)+$/.test(tz) || tz === 'UTC';
  } catch {
    return false;
  }
}

const schema = z.object({
  salon_name: z.string().trim().min(1, 'Required').max(120),
  tagline: z.string().max(200),
  phone: z.string().max(32),
  email: z.union([z.literal(''), z.string().email('Enter a valid email')]),
  address: z.string().max(300),
  timezone: z.string().refine(isValidTimeZone, 'Use an IANA time zone such as Asia/Almaty (not a UTC offset)'),
  currency: z.string().regex(/^[A-Z]{3}$/, 'Three-letter ISO code, e.g. KZT'),
  slot_interval_minutes: z.coerce.number().int().min(5).max(120),
  min_booking_notice_minutes: z.coerce.number().int().min(0).max(10080),
  max_booking_days_ahead: z.coerce.number().int().min(1).max(365),
  cancellation_deadline_hours: z.coerce.number().int().min(0).max(720),
  allow_guest_booking: z.boolean(),
  auto_confirm_bookings: z.boolean(),
});

function SettingsForm({ settings }: { settings: SalonSettings }) {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const form = useForm<SalonSettings>({ resolver: zodResolver(schema), defaultValues: settings });
  const save = useMutation({
    mutationFn: (v: SalonSettings) => adminApi.updateSettings(v),
    onSuccess: (s) => {
      form.reset(s);
      notify('Settings saved.');
      void queryClient.invalidateQueries({ queryKey: ['admin'] });
      void queryClient.invalidateQueries({ queryKey: ['public'] });
    },
  });
  const e = form.formState.errors;
  return (
    <Card className="p-6">
      <h2 className="text-2xl">Salon details &amp; booking rules</h2>
      <form className="mt-6 grid gap-4 sm:grid-cols-2" noValidate onSubmit={form.handleSubmit((v) => save.mutate(v))}>
        <TextField label="Salon name" required error={e.salon_name?.message} {...form.register('salon_name')} />
        <TextField label="Tagline" error={e.tagline?.message} {...form.register('tagline')} />
        <TextField label="Phone" {...form.register('phone')} />
        <TextField label="Email" type="email" error={e.email?.message} {...form.register('email')} />
        <TextField label="Address" wrapperClassName="sm:col-span-2" {...form.register('address')} />
        <TextField label="Time zone (IANA)" hint="e.g. Asia/Almaty, Europe/Berlin" error={e.timezone?.message} {...form.register('timezone')} />
        <TextField label="Currency" error={e.currency?.message} {...form.register('currency')} />
        <TextField label="Slot interval (minutes)" type="number" error={e.slot_interval_minutes?.message} {...form.register('slot_interval_minutes')} />
        <TextField label="Minimum notice (minutes)" type="number" error={e.min_booking_notice_minutes?.message} {...form.register('min_booking_notice_minutes')} />
        <TextField label="Book up to (days ahead)" type="number" error={e.max_booking_days_ahead?.message} {...form.register('max_booking_days_ahead')} />
        <TextField
          label="Free cancellation until (hours before)"
          type="number"
          error={e.cancellation_deadline_hours?.message}
          {...form.register('cancellation_deadline_hours')}
        />
        <Checkbox label="Allow guest booking" description="Clients can book without creating an account." {...form.register('allow_guest_booking')} />
        <Checkbox label="Confirm bookings automatically" description="Otherwise new bookings wait for staff confirmation." {...form.register('auto_confirm_bookings')} />
        {save.isError ? (
          <InlineAlert tone="error" className="sm:col-span-2">
            {errorMessage(save.error)}
          </InlineAlert>
        ) : null}
        <div className="sm:col-span-2">
          <Button type="submit" loading={save.isPending}>
            Save settings
          </Button>
        </div>
      </form>
    </Card>
  );
}

function BusinessHoursForm({ initial }: { initial: BusinessHours[] }) {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [rows, setRows] = useState(() =>
    initial.map((h) => ({ ...h, open_time: hhmm(h.open_time) || '10:00', close_time: hhmm(h.close_time) || '19:00' })),
  );
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => adminApi.updateBusinessHours(rows.map((r) => (r.is_closed ? { ...r, open_time: null, close_time: null } : r))),
    onSuccess: () => {
      notify('Opening hours saved.');
      void queryClient.invalidateQueries({ queryKey: ['public'] });
    },
  });
  const submit = () => {
    const bad = rows.find((r) => !r.is_closed && (!r.open_time || !r.close_time || r.open_time >= r.close_time));
    if (bad) return setError(`${WEEKDAYS[bad.weekday]}: opening time must be before closing time.`);
    setError(null);
    save.mutate();
  };
  return (
    <Card className="p-6">
      <h2 className="text-2xl">Opening hours</h2>
      <div className="mt-5 space-y-2">
        {rows.map((r, i) => (
          <div key={r.weekday} className="flex flex-wrap items-center gap-3 text-[14px]">
            <span className="w-28 text-charcoal">{WEEKDAYS[r.weekday]}</span>
            <label className="flex items-center gap-2 text-taupe">
              <input
                type="checkbox"
                checked={!r.is_closed}
                onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, is_closed: !e.target.checked } : x)))}
              />
              Open
            </label>
            {!r.is_closed ? (
              <>
                <input
                  type="time"
                  aria-label={`${WEEKDAYS[r.weekday]} opens`}
                  className="h-10 rounded-lg border border-sand bg-white/70 px-3"
                  value={r.open_time ?? ''}
                  onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, open_time: e.target.value } : x)))}
                />
                <span className="text-taupe">to</span>
                <input
                  type="time"
                  aria-label={`${WEEKDAYS[r.weekday]} closes`}
                  className="h-10 rounded-lg border border-sand bg-white/70 px-3"
                  value={r.close_time ?? ''}
                  onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, close_time: e.target.value } : x)))}
                />
              </>
            ) : (
              <span className="text-taupe">Closed</span>
            )}
          </div>
        ))}
      </div>
      {error || save.isError ? (
        <InlineAlert tone="error" className="mt-4">
          {error ?? errorMessage(save.error)}
        </InlineAlert>
      ) : null}
      <Button className="mt-5" onClick={submit} loading={save.isPending}>
        Save opening hours
      </Button>
    </Card>
  );
}

function ClosuresCard() {
  const queryClient = useQueryClient();
  const closures = useQuery({ queryKey: ['admin', 'closures'], queryFn: adminApi.closures });
  const [date, setDate] = useState('');
  const [reason, setReason] = useState('');
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin', 'closures'] });
    void queryClient.invalidateQueries({ queryKey: ['public'] });
  };
  const add = useMutation({
    mutationFn: () => adminApi.addClosure({ date, reason }),
    onSuccess: () => {
      setDate('');
      setReason('');
      refresh();
    },
  });
  const remove = useMutation({ mutationFn: adminApi.deleteClosure, onSuccess: refresh });
  return (
    <Card className="p-6">
      <h2 className="text-2xl">Holidays &amp; closures</h2>
      <p className="mt-1 text-sm text-taupe">No online bookings are offered on these salon-local dates.</p>
      <div className="mt-5 flex flex-wrap items-end gap-3">
        <TextField label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <TextField label="Reason" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
        <Button onClick={() => add.mutate()} disabled={!date} loading={add.isPending}>
          Add
        </Button>
      </div>
      {add.isError ? (
        <InlineAlert tone="error" className="mt-3">
          {errorMessage(add.error)}
        </InlineAlert>
      ) : null}
      <ul className="mt-5 divide-y divide-sand text-[14px]">
        {closures.data?.map((c) => (
          <li key={c.id} className="flex items-center justify-between py-2.5">
            <span>
              {formatDateKey(c.date, { year: 'numeric' })}
              {c.reason ? <span className="text-taupe"> · {c.reason}</span> : null}
            </span>
            <button
              type="button"
              className="rounded-full p-2 text-taupe hover:bg-cream hover:text-danger"
              aria-label={`Remove closure on ${c.date}`}
              onClick={() => remove.mutate(c.id)}
            >
              <Icon name="trash" size={16} />
            </button>
          </li>
        ))}
        {closures.data?.length === 0 ? <li className="py-2.5 text-taupe">No upcoming closures.</li> : null}
      </ul>
    </Card>
  );
}

export function AdminSettingsPage() {
  const settings = useQuery({ queryKey: ['admin', 'settings'], queryFn: adminApi.settings });
  const hours = useQuery({ queryKey: ['admin', 'business-hours'], queryFn: adminApi.businessHours });
  return (
    <div className="space-y-6">
      <SectionHeading as="h1" eyebrow="Configuration" title="Business settings" />
      {settings.isPending || hours.isPending ? (
        <LoadingState />
      ) : settings.isError ? (
        <ErrorState error={settings.error} onRetry={() => settings.refetch()} />
      ) : hours.isError ? (
        <ErrorState error={hours.error} onRetry={() => hours.refetch()} />
      ) : (
        <div className="grid gap-6 xl:grid-cols-[1.3fr_1fr]">
          <SettingsForm settings={settings.data} />
          <div className="space-y-6">
            <BusinessHoursForm initial={hours.data} />
            <ClosuresCard />
            <ChangePasswordCard />
          </div>
        </div>
      )}
    </div>
  );
}
