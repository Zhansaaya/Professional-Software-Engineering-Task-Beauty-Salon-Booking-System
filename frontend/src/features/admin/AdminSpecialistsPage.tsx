import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { ApiError, errorMessage } from '@/api/client';
import { adminApi } from '@/api/endpoints';
import { Button } from '@/components/ui/Button';
import { SectionHeading } from '@/components/ui/Card';
import { Dialog } from '@/components/ui/Dialog';
import { Checkbox, TextAreaField, TextField } from '@/components/ui/Field';
import { Icon } from '@/components/ui/Icon';
import { Monogram } from '@/components/ui/Misc';
import { EmptyState, ErrorState, InlineAlert, LoadingState } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';
import { useSalon } from '@/features/salon/useSalon';
import { summariseHours } from '@/lib/schedule';
import { cn } from '@/lib/cn';
import { zonedWallTimeToUtc } from '@/lib/datetime';
import { formatDateTime } from '@/lib/format';
import { passwordSchema } from '@/lib/validation';
import type { SpecialistAdmin, WeeklyInterval } from '@/types/api';

import { ScheduleEditor } from './ScheduleEditor';

type Tab = 'profile' | 'services' | 'schedule' | 'timeoff' | 'account';

const profileSchema = z.object({
  display_name: z.string().trim().min(1, 'Required').max(120),
  slug: z
    .string()
    .trim()
    .min(1, 'Required')
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Lowercase letters, numbers and single hyphens'),
  title: z.string().max(120),
  bio: z.string().max(2000),
  is_active: z.boolean(),
  sort_order: z.coerce.number().int(),
});
type ProfileValues = z.infer<typeof profileSchema>;

function useInvalidate() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: ['admin', 'specialists'] });
    void queryClient.invalidateQueries({ queryKey: ['public'] });
  };
}

function ProfileTab({ specialist, onSaved }: { specialist: SpecialistAdmin | null; onSaved: (s: SpecialistAdmin) => void }) {
  const invalidate = useInvalidate();
  const { notify } = useToast();
  const form = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: specialist
      ? { display_name: specialist.display_name, slug: specialist.slug, title: specialist.title, bio: specialist.bio, is_active: specialist.is_active, sort_order: specialist.sort_order }
      : { display_name: '', slug: '', title: '', bio: '', is_active: true, sort_order: 0 },
  });
  const save = useMutation({
    mutationFn: (v: ProfileValues) => (specialist ? adminApi.updateSpecialist(specialist.id, v) : adminApi.createSpecialist(v)),
    onSuccess: (s) => {
      notify(specialist ? 'Profile saved.' : 'Specialist created. Now assign services and a schedule.');
      invalidate();
      onSaved(s);
    },
  });
  const errors = form.formState.errors;
  return (
    <form className="grid gap-4 sm:grid-cols-2" noValidate onSubmit={form.handleSubmit((v) => save.mutate(v))}>
      <TextField label="Display name" required error={errors.display_name?.message} {...form.register('display_name')} />
      <TextField label="URL slug" required error={errors.slug?.message} {...form.register('slug')} />
      <TextField label="Title" wrapperClassName="sm:col-span-2" placeholder="e.g. Senior stylist" {...form.register('title')} />
      <TextAreaField label="Bio" wrapperClassName="sm:col-span-2" maxLength={2000} {...form.register('bio')} />
      <TextField label="Sort order" type="number" {...form.register('sort_order')} />
      <Checkbox
        className="self-end"
        label="Active"
        description="Inactive specialists are hidden and cannot be booked. History is kept."
        {...form.register('is_active')}
      />
      {save.isError ? (
        <InlineAlert tone="error" className="sm:col-span-2">
          {errorMessage(save.error)}
        </InlineAlert>
      ) : null}
      <div className="sm:col-span-2">
        <Button type="submit" loading={save.isPending}>
          {specialist ? 'Save profile' : 'Create specialist'}
        </Button>
      </div>
    </form>
  );
}

function ServicesTab({ specialist, onSaved }: { specialist: SpecialistAdmin; onSaved: (s: SpecialistAdmin) => void }) {
  const services = useQuery({ queryKey: ['admin', 'services'], queryFn: () => adminApi.services({ page_size: 100 }) });
  const [selected, setSelected] = useState<string[]>(specialist.service_ids);
  const invalidate = useInvalidate();
  const { notify } = useToast();
  const save = useMutation({
    mutationFn: () => adminApi.setSpecialistServices(specialist.id, selected),
    onSuccess: (s) => {
      notify('Services updated.');
      invalidate();
      onSaved(s);
    },
  });
  if (services.isPending) return <LoadingState />;
  if (services.isError) return <ErrorState error={services.error} />;
  return (
    <div className="space-y-5">
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 text-sm text-taupe">Only assigned services can be booked with this specialist.</legend>
        {services.data.items.map((s) => (
          <Checkbox
            key={s.id}
            label={s.name}
            description={s.is_active ? s.category?.name : 'Inactive service'}
            checked={selected.includes(s.id)}
            onChange={(e) => setSelected((list) => (e.target.checked ? [...list, s.id] : list.filter((id) => id !== s.id)))}
          />
        ))}
      </fieldset>
      {save.isError ? <InlineAlert tone="error">{errorMessage(save.error)}</InlineAlert> : null}
      <Button onClick={() => save.mutate()} loading={save.isPending}>
        Save services
      </Button>
    </div>
  );
}

function TimeOffTab({ specialist, timezone }: { specialist: SpecialistAdmin; timezone: string }) {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const key = ['admin', 'time-off', specialist.id];
  const list = useQuery({ queryKey: key, queryFn: () => adminApi.timeOff(specialist.id) });
  const [form, setForm] = useState({ startDate: '', startTime: '00:00', endDate: '', endTime: '23:59', reason: '' });
  const [localError, setLocalError] = useState<string | null>(null);

  const add = useMutation({
    mutationFn: () => {
      const starts = zonedWallTimeToUtc(form.startDate, form.startTime, timezone);
      const ends = zonedWallTimeToUtc(form.endDate, form.endTime, timezone);
      if (!starts || !ends) throw new Error('One of the times does not exist in the salon time zone (DST change).');
      return adminApi.addTimeOff(specialist.id, { starts_at: starts, ends_at: ends, reason: form.reason });
    },
    onSuccess: () => {
      notify('Time off added.');
      setForm({ startDate: '', startTime: '00:00', endDate: '', endTime: '23:59', reason: '' });
      void queryClient.invalidateQueries({ queryKey: key });
      void queryClient.invalidateQueries({ queryKey: ['public'] });
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => adminApi.deleteTimeOff(specialist.id, id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: key });
      void queryClient.invalidateQueries({ queryKey: ['public'] });
    },
  });

  const submit = () => {
    if (!form.startDate || !form.endDate) return setLocalError('Choose start and end dates.');
    if (`${form.startDate}T${form.startTime}` >= `${form.endDate}T${form.endTime}`) return setLocalError('The end must be after the start.');
    setLocalError(null);
    add.mutate();
  };

  const conflictRefs =
    add.error instanceof ApiError && add.error.code === 'time_off_conflicts'
      ? ((add.error.details as { references?: string[] } | null)?.references ?? [])
      : [];

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="From date" type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
        <TextField label="From time" type="time" value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} />
        <TextField label="Until date" type="date" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} />
        <TextField label="Until time" type="time" value={form.endTime} onChange={(e) => setForm({ ...form, endTime: e.target.value })} />
        <TextField label="Reason" wrapperClassName="sm:col-span-2" maxLength={200} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
      </div>
      <p className="text-[12.5px] text-taupe">Dates and times are in {timezone.replace(/_/g, ' ')}.</p>
      {localError ? <InlineAlert tone="error">{localError}</InlineAlert> : null}
      {add.isError ? (
        <InlineAlert tone="error">
          {errorMessage(add.error)}
          {conflictRefs.length ? ` Affected bookings: ${conflictRefs.join(', ')}.` : ''}
        </InlineAlert>
      ) : null}
      <Button onClick={submit} loading={add.isPending}>
        Add time off
      </Button>
      <div className="border-t border-sand pt-5">
        {list.isPending ? (
          <LoadingState />
        ) : list.data?.length ? (
          <ul className="divide-y divide-sand text-[14px]">
            {list.data.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3 py-2.5">
                <span>
                  {formatDateTime(t.starts_at, timezone)} → {formatDateTime(t.ends_at, timezone)}
                  {t.reason ? <span className="text-taupe"> · {t.reason}</span> : null}
                </span>
                <button
                  type="button"
                  className="rounded-full p-2 text-taupe hover:bg-cream hover:text-danger"
                  aria-label="Remove time off"
                  onClick={() => remove.mutate(t.id)}
                >
                  <Icon name="trash" size={16} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-taupe">No time off recorded.</p>
        )}
      </div>
    </div>
  );
}

const accountSchema = z.object({ email: z.string().trim().email('Enter a valid email'), password: passwordSchema });

function AccountTab({ specialist, onSaved }: { specialist: SpecialistAdmin; onSaved: (s: SpecialistAdmin) => void }) {
  const invalidate = useInvalidate();
  const form = useForm<z.infer<typeof accountSchema>>({ resolver: zodResolver(accountSchema), defaultValues: { email: '', password: '' } });
  const create = useMutation({
    mutationFn: (v: z.infer<typeof accountSchema>) => adminApi.createSpecialistAccount(specialist.id, v),
    onSuccess: (s) => {
      invalidate();
      onSaved(s);
    },
  });
  if (specialist.account_email) {
    return (
      <InlineAlert tone="success">
        Sign-in account: <strong>{specialist.account_email}</strong>. The specialist can change their password after signing in.
      </InlineAlert>
    );
  }
  return (
    <form className="space-y-4" noValidate onSubmit={form.handleSubmit((v) => create.mutate(v))}>
      <p className="text-sm text-taupe">
        Create a login so {specialist.display_name} can see their own schedule. The account gets the specialist role only — it
        cannot manage prices, staff or settings.
      </p>
      <TextField label="Email" type="email" error={form.formState.errors.email?.message} {...form.register('email')} />
      <TextField
        label="Temporary password"
        type="password"
        autoComplete="new-password"
        hint="Share it privately; ask them to change it on first sign-in."
        error={form.formState.errors.password?.message}
        {...form.register('password')}
      />
      {create.isError ? <InlineAlert tone="error">{errorMessage(create.error)}</InlineAlert> : null}
      <Button type="submit" loading={create.isPending}>
        Create account
      </Button>
    </form>
  );
}

function SpecialistDialog({ initial, timezone, onClose }: { initial: SpecialistAdmin | null; timezone: string; onClose: () => void }) {
  const [specialist, setSpecialist] = useState<SpecialistAdmin | null>(initial);
  const [tab, setTab] = useState<Tab>('profile');
  const invalidate = useInvalidate();
  const { notify } = useToast();
  const schedule = useMutation({
    mutationFn: ({ hours, breaks }: { hours: WeeklyInterval[]; breaks: WeeklyInterval[] }) =>
      adminApi.setSchedule(specialist?.id ?? '', hours, breaks),
    onSuccess: (s) => {
      setSpecialist(s);
      notify('Schedule saved.');
      invalidate();
    },
  });
  const tabs: { id: Tab; label: string }[] = [
    { id: 'profile', label: 'Profile' },
    { id: 'services', label: 'Services' },
    { id: 'schedule', label: 'Schedule' },
    { id: 'timeoff', label: 'Time off' },
    { id: 'account', label: 'Account' },
  ];
  return (
    <Dialog open onClose={onClose} size="lg" title={specialist ? specialist.display_name : 'New specialist'}>
      {specialist ? (
        <div role="tablist" aria-label="Specialist settings" className="mb-6 flex flex-wrap gap-1 border-b border-sand">
          {tabs.map((t) => (
            <button
              key={t.id}
              role="tab"
              type="button"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={cn('-mb-px border-b-2 px-3 py-2 text-[14px]', tab === t.id ? 'border-ink text-ink' : 'border-transparent text-taupe hover:text-ink')}
            >
              {t.label}
            </button>
          ))}
        </div>
      ) : null}
      <div role="tabpanel">
        {tab === 'profile' || !specialist ? <ProfileTab specialist={specialist} onSaved={setSpecialist} /> : null}
        {specialist && tab === 'services' ? <ServicesTab specialist={specialist} onSaved={setSpecialist} /> : null}
        {specialist && tab === 'schedule' ? (
          <ScheduleEditor
            key={specialist.id}
            workingHours={specialist.working_hours}
            breaks={specialist.breaks}
            saving={schedule.isPending}
            serverError={schedule.isError ? errorMessage(schedule.error) : null}
            onSave={(hours, breaks) => schedule.mutate({ hours, breaks })}
          />
        ) : null}
        {specialist && tab === 'timeoff' ? <TimeOffTab specialist={specialist} timezone={timezone} /> : null}
        {specialist && tab === 'account' ? <AccountTab specialist={specialist} onSaved={setSpecialist} /> : null}
      </div>
    </Dialog>
  );
}

export function AdminSpecialistsPage() {
  const salon = useSalon();
  const specialists = useQuery({ queryKey: ['admin', 'specialists'], queryFn: adminApi.specialists });
  const [editing, setEditing] = useState<SpecialistAdmin | 'new' | null>(null);

  return (
    <div className="space-y-6">
      <SectionHeading
        as="h1"
        eyebrow="Team"
        title="Specialists"
        action={
          <Button onClick={() => setEditing('new')} icon={<Icon name="plus" size={16} />}>
            New specialist
          </Button>
        }
      />
      {specialists.isPending ? (
        <LoadingState />
      ) : specialists.isError ? (
        <ErrorState error={specialists.error} onRetry={() => specialists.refetch()} />
      ) : specialists.data.length === 0 ? (
        <EmptyState icon="users" title="No specialists yet" />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {specialists.data.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => setEditing(s)}
                className={cn(
                  'flex h-full w-full flex-col rounded-2xl border border-sand bg-white/60 p-5 text-left shadow-soft transition-shadow hover:shadow-lift',
                  !s.is_active && 'opacity-60',
                )}
              >
                <span className="flex items-center gap-3">
                  <Monogram name={s.display_name} size={48} />
                  <span>
                    <span className="block font-display text-xl text-ink">{s.display_name}</span>
                    <span className="text-[13px] text-taupe">
                      {s.title || 'Specialist'} {s.is_active ? '' : '· inactive'}
                    </span>
                  </span>
                </span>
                <span className="mt-4 text-[13px] text-taupe">
                  {s.service_ids.length} service(s) · {s.account_email ? 'has sign-in' : 'no sign-in yet'}
                </span>
                <span className="mt-2 text-[13px] text-charcoal">{summariseHours(s.working_hours).join(' · ') || 'No schedule'}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {editing ? (
        <SpecialistDialog
          initial={editing === 'new' ? null : editing}
          timezone={salon.data?.timezone ?? 'UTC'}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </div>
  );
}
