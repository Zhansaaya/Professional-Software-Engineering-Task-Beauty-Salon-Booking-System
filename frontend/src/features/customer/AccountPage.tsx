import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { errorMessage } from '@/api/client';
import { authApi, bookingApi } from '@/api/endpoints';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Card, SectionHeading } from '@/components/ui/Card';
import { Dialog } from '@/components/ui/Dialog';
import { TextField } from '@/components/ui/Field';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { EmptyState, ErrorState, InlineAlert, LoadingState } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';
import { ME_QUERY_KEY, useAuth } from '@/features/auth/AuthContext';
import { ChangePasswordCard } from '@/features/auth/ChangePasswordCard';
import { useSalon } from '@/features/salon/useSalon';
import { formatDateTime, formatMoney } from '@/lib/format';
import type { Appointment, SessionInfo } from '@/types/api';

import { ManagePanel } from './ManageBookingPage';

const profileSchema = z.object({
  full_name: z.string().trim().min(1, 'Enter your name').max(120),
  phone: z
    .string()
    .trim()
    .max(32)
    .regex(/^[0-9+()\-\s]*$/, 'Use digits, spaces, +, - or brackets'),
});

function ProfileCard() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const form = useForm<z.infer<typeof profileSchema>>({
    resolver: zodResolver(profileSchema),
    defaultValues: { full_name: user?.full_name ?? '', phone: user?.phone ?? '' },
  });
  const save = useMutation({
    mutationFn: (v: z.infer<typeof profileSchema>) => authApi.updateProfile({ full_name: v.full_name, phone: v.phone || null }),
    onSuccess: (updated) => {
      queryClient.setQueryData<SessionInfo | null>(ME_QUERY_KEY, (old) => (old ? { ...old, user: updated } : old));
      notify('Profile saved.');
    },
  });
  return (
    <Card className="p-6">
      <h2 className="text-2xl">Profile</h2>
      <p className="mt-1 text-sm text-taupe">{user?.email}</p>
      <form className="mt-5 space-y-4" noValidate onSubmit={form.handleSubmit((v) => save.mutate(v))}>
        <TextField label="Full name" error={form.formState.errors.full_name?.message} {...form.register('full_name')} />
        <TextField label="Phone" type="tel" error={form.formState.errors.phone?.message} {...form.register('phone')} />
        {save.isError ? <InlineAlert tone="error">{errorMessage(save.error)}</InlineAlert> : null}
        <Button type="submit" variant="secondary" size="sm" loading={save.isPending}>
          Save profile
        </Button>
      </form>
    </Card>
  );
}

function AppointmentRow({ a, onOpen }: { a: Appointment; onOpen: () => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full flex-col gap-2 rounded-2xl border border-sand bg-white/60 p-5 text-left transition-colors hover:border-stone hover:bg-cream/60 sm:flex-row sm:items-center sm:justify-between"
      >
        <span>
          <span className="block font-display text-xl text-ink">{a.service_name}</span>
          <span className="text-[13.5px] text-taupe">
            {formatDateTime(a.starts_at, a.timezone)} · {a.specialist_name} · {formatMoney(a.price_minor, a.currency)}
          </span>
        </span>
        <StatusBadge status={a.status} />
      </button>
    </li>
  );
}

export function AccountPage() {
  const { user } = useAuth();
  const salon = useSalon();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<Appointment | null>(null);
  const appointments = useQuery({ queryKey: ['me', 'appointments'], queryFn: () => bookingApi.mine('all') });

  const now = Date.now();
  const upcoming = (appointments.data ?? [])
    .filter((a) => Date.parse(a.starts_at) >= now && (a.status === 'pending' || a.status === 'confirmed'))
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const history = (appointments.data ?? []).filter((a) => !upcoming.includes(a));

  return (
    <div className="container-page py-14 sm:py-20">
      <SectionHeading
        as="h1"
        eyebrow="My account"
        title={`Hello, ${user?.full_name.split(' ')[0] ?? ''}`}
        action={<ButtonLink to="/book">Book a new visit</ButtonLink>}
      />
      <div className="mt-12 grid gap-10 lg:grid-cols-[1fr_340px]">
        <div className="space-y-10">
          {appointments.isPending ? (
            <LoadingState />
          ) : appointments.isError ? (
            <ErrorState error={appointments.error} onRetry={() => appointments.refetch()} />
          ) : (
            <>
              <section>
                <h2 className="text-2xl">Upcoming</h2>
                {upcoming.length ? (
                  <ul className="mt-4 space-y-3">
                    {upcoming.map((a) => (
                      <AppointmentRow key={a.id} a={a} onOpen={() => setSelected(a)} />
                    ))}
                  </ul>
                ) : (
                  <EmptyState
                    className="mt-4"
                    icon="calendar"
                    title="No upcoming appointments"
                    action={<ButtonLink to="/book" variant="secondary">Book now</ButtonLink>}
                  />
                )}
              </section>
              {history.length ? (
                <section>
                  <h2 className="text-2xl">History</h2>
                  <ul className="mt-4 space-y-3">
                    {history.map((a) => (
                      <AppointmentRow key={a.id} a={a} onOpen={() => setSelected(a)} />
                    ))}
                  </ul>
                </section>
              ) : null}
            </>
          )}
        </div>
        <div className="space-y-6">
          <ProfileCard />
          <ChangePasswordCard />
        </div>
      </div>
      <Dialog open={Boolean(selected)} onClose={() => setSelected(null)} title="Appointment" size="lg">
        {selected ? (
          <ManagePanel
            appointment={selected}
            token={null}
            onUpdated={(a) => {
              setSelected(a);
              void queryClient.invalidateQueries({ queryKey: ['me', 'appointments'] });
            }}
            maxDaysAhead={salon.data?.max_booking_days_ahead ?? 60}
            deadlineHours={salon.data?.cancellation_deadline_hours ?? 24}
          />
        ) : null}
      </Dialog>
    </div>
  );
}
