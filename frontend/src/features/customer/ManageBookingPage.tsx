import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';

import { ApiError } from '@/api/client';
import { bookingApi } from '@/api/endpoints';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState, ErrorState, InlineAlert, LoadingState } from '@/components/ui/States';
import { useAuth } from '@/features/auth/AuthContext';
import { useSalon } from '@/features/salon/useSalon';
import { formatDateTime } from '@/lib/format';
import { tokenFromHash } from '@/lib/manageLink';
import type { Appointment } from '@/types/api';

import { AppointmentSummary } from './AppointmentSummary';
import { CancelDialog, RescheduleDialog } from './ManageDialogs';
import { useManageAppointment } from './useManageAppointment';

export function ManagePanel({
  appointment,
  token,
  onUpdated,
  maxDaysAhead,
  deadlineHours,
}: {
  appointment: Appointment;
  token: string | null;
  onUpdated: (a: Appointment) => void;
  maxDaysAhead: number;
  deadlineHours: number;
}) {
  const [dialog, setDialog] = useState<'cancel' | 'reschedule' | null>(null);
  const { cancel, reschedule } = useManageAppointment(appointment.reference, token, (a) => {
    onUpdated(a);
    setDialog(null);
  });
  const open = appointment.status === 'pending' || appointment.status === 'confirmed';
  const tz = appointment.timezone;

  return (
    <>
      <AppointmentSummary appointment={appointment} />
      <div className="mt-8 border-t border-sand pt-6">
        {open && appointment.can_change ? (
          <>
            <p className="text-sm text-taupe">
              You can cancel or reschedule online until{' '}
              <strong className="text-ink">{formatDateTime(appointment.change_deadline, tz)}</strong> ({deadlineHours} h
              before the start).
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Button variant="secondary" onClick={() => setDialog('reschedule')}>
                Reschedule
              </Button>
              <Button variant="danger" onClick={() => setDialog('cancel')}>
                Cancel appointment
              </Button>
            </div>
          </>
        ) : open ? (
          <InlineAlert tone="warning">
            Online changes closed at {formatDateTime(appointment.change_deadline, tz)} ({deadlineHours} h before the
            appointment). Please call the salon if your plans have changed.
          </InlineAlert>
        ) : (
          <p className="text-sm text-taupe">This appointment can no longer be changed.</p>
        )}
      </div>
      <CancelDialog
        open={dialog === 'cancel'}
        onClose={() => {
          setDialog(null);
          cancel.reset();
        }}
        onConfirm={(reason) => cancel.mutate(reason)}
        pending={cancel.isPending}
        error={cancel.error}
      />
      {dialog === 'reschedule' ? (
        <RescheduleDialog
          open
          onClose={() => {
            setDialog(null);
            reschedule.reset();
          }}
          appointment={appointment}
          maxDaysAhead={maxDaysAhead}
          onConfirm={(slot) => reschedule.mutate(slot.starts_at)}
          pending={reschedule.isPending}
          error={reschedule.error}
        />
      ) : null}
    </>
  );
}

export function ManageBookingPage() {
  const { reference = '' } = useParams();
  const location = useLocation();
  const { user } = useAuth();
  const salon = useSalon();
  const queryClient = useQueryClient();
  const token = tokenFromHash(location.hash);
  const canUseSession = user?.role === 'customer';
  const queryKey = ['booking', reference, token ? 'token' : 'session'];

  const booking = useQuery({
    queryKey,
    queryFn: () => bookingApi.get(reference, token),
    enabled: Boolean(token) || canUseSession,
    retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
  });

  if (!token && !canUseSession) {
    return (
      <div className="container-page py-20">
        <EmptyState
          icon="calendar"
          title="Open your booking link"
          description="Use the link from your confirmation email, or sign in to see bookings made with your account."
          action={<ButtonLink to={`/login?next=${encodeURIComponent(location.pathname)}`}>Sign in</ButtonLink>}
        />
      </div>
    );
  }

  return (
    <div className="container-page py-14 sm:py-20">
      <Card className="mx-auto max-w-2xl p-7 sm:p-10">
        <p className="eyebrow">Your booking</p>
        <h1 className="mt-2 text-4xl">Appointment details</h1>
        <div className="mt-8">
          {booking.isPending ? (
            <LoadingState />
          ) : booking.isError ? (
            booking.error instanceof ApiError && booking.error.status === 404 ? (
              <EmptyState
                icon="alert"
                title="This link is invalid or has expired"
                description="Please contact the salon if you need help with your booking."
              />
            ) : (
              <ErrorState error={booking.error} onRetry={() => booking.refetch()} />
            )
          ) : (
            <ManagePanel
              appointment={booking.data}
              token={token}
              onUpdated={(a) => queryClient.setQueryData(queryKey, a)}
              maxDaysAhead={salon.data?.max_booking_days_ahead ?? 60}
              deadlineHours={salon.data?.cancellation_deadline_hours ?? 24}
            />
          )}
        </div>
      </Card>
    </div>
  );
}
