import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { errorMessage } from '@/api/client';
import { adminApi } from '@/api/endpoints';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Checkbox, SelectField, TextAreaField } from '@/components/ui/Field';
import { InlineAlert } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';
import { AppointmentSummary } from '@/features/customer/AppointmentSummary';
import { RescheduleDialog } from '@/features/customer/ManageDialogs';
import { ACTION_LABELS, allowedTransitions } from '@/lib/status';
import type { Appointment, AppointmentStatus, SpecialistAdmin } from '@/types/api';

export function AdminAppointmentDialog({
  appointment,
  specialists,
  maxDaysAhead,
  onClose,
  onChanged,
}: {
  appointment: Appointment;
  specialists: SpecialistAdmin[];
  maxDaysAhead: number;
  onClose: () => void;
  onChanged: (a: Appointment) => void;
}) {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [pendingTarget, setPendingTarget] = useState<AppointmentStatus | null>(null);
  const [reason, setReason] = useState('');
  const [paid, setPaid] = useState(true);
  const [rescheduling, setRescheduling] = useState(false);
  const [rescheduleSpecialist, setRescheduleSpecialist] = useState(appointment.specialist_id);

  const done = (a: Appointment, message: string) => {
    onChanged(a);
    notify(message);
    void queryClient.invalidateQueries({ queryKey: ['admin'] });
    void queryClient.invalidateQueries({ queryKey: ['public', 'slots'] });
  };

  const status = useMutation({
    mutationFn: (target: AppointmentStatus) =>
      adminApi.setStatus(appointment.id, target, reason, target === 'completed' ? paid : null),
    onSuccess: (a) => {
      setPendingTarget(null);
      setReason('');
      done(a, 'Appointment updated.');
    },
  });
  const payment = useMutation({
    mutationFn: (isPaid: boolean) => adminApi.setPaid(appointment.id, isPaid),
    onSuccess: (a) => done(a, a.is_paid ? 'Marked as paid.' : 'Marked as unpaid.'),
  });
  const reschedule = useMutation({
    mutationFn: (startsAt: string) => adminApi.reschedule(appointment.id, startsAt, rescheduleSpecialist),
    onSuccess: (a) => {
      setRescheduling(false);
      done(a, 'Appointment moved.');
    },
  });

  const actions = allowedTransitions(appointment.status, 'admin', appointment.starts_at);
  const open = appointment.status === 'pending' || appointment.status === 'confirmed';
  const eligible = specialists.filter((s) => s.is_active && s.service_ids.includes(appointment.service_id));

  return (
    <>
      <Dialog open onClose={onClose} title="Appointment" size="lg">
        <AppointmentSummary appointment={appointment} showContact />

        {pendingTarget ? (
          <div className="mt-6 space-y-4 rounded-2xl border border-sand bg-cream/50 p-5">
            <p className="font-medium text-ink">{ACTION_LABELS[pendingTarget]}?</p>
            {pendingTarget === 'cancelled' ? (
              <TextAreaField label="Reason (shared with the client)" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
            ) : null}
            {pendingTarget === 'completed' ? (
              <Checkbox
                label="Payment received"
                description="Only paid visits count towards revenue."
                checked={paid}
                onChange={(e) => setPaid(e.target.checked)}
              />
            ) : null}
            {status.isError ? <InlineAlert tone="error">{errorMessage(status.error)}</InlineAlert> : null}
            <div className="flex gap-2">
              <Button
                size="sm"
                variant={pendingTarget === 'cancelled' ? 'danger' : 'primary'}
                loading={status.isPending}
                onClick={() => status.mutate(pendingTarget)}
              >
                Confirm
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setPendingTarget(null)}>
                Back
              </Button>
            </div>
          </div>
        ) : (
          <div className="mt-6 flex flex-wrap gap-2 border-t border-sand pt-5">
            {actions.map((target) => (
              <Button
                key={target}
                size="sm"
                variant={target === 'cancelled' ? 'danger' : target === 'no_show' ? 'secondary' : 'primary'}
                onClick={() => {
                  status.reset();
                  setPendingTarget(target);
                }}
              >
                {ACTION_LABELS[target]}
              </Button>
            ))}
            {open ? (
              <Button size="sm" variant="secondary" onClick={() => setRescheduling(true)}>
                Reschedule
              </Button>
            ) : null}
            {appointment.status === 'completed' ? (
              <Button size="sm" variant="secondary" loading={payment.isPending} onClick={() => payment.mutate(!appointment.is_paid)}>
                {appointment.is_paid ? 'Mark as unpaid' : 'Mark as paid'}
              </Button>
            ) : null}
            {!actions.length && !open && appointment.status !== 'completed' ? (
              <p className="text-sm text-taupe">This appointment is closed; its record is kept for history.</p>
            ) : null}
          </div>
        )}
        {payment.isError ? (
          <InlineAlert tone="error" className="mt-4">
            {errorMessage(payment.error)}
          </InlineAlert>
        ) : null}
      </Dialog>

      {rescheduling ? (
        <RescheduleDialog
          open
          onClose={() => {
            setRescheduling(false);
            reschedule.reset();
          }}
          appointment={appointment}
          maxDaysAhead={maxDaysAhead}
          specialistId={rescheduleSpecialist}
          toolbar={
            eligible.length > 1 ? (
              <SelectField
                label="Specialist"
                value={rescheduleSpecialist}
                onChange={(e) => setRescheduleSpecialist(e.target.value)}
                wrapperClassName="max-w-xs"
              >
                {eligible.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.display_name}
                  </option>
                ))}
              </SelectField>
            ) : undefined
          }
          onConfirm={(slot) => reschedule.mutate(slot.starts_at)}
          pending={reschedule.isPending}
          error={reschedule.error}
        />
      ) : null}
    </>
  );
}

