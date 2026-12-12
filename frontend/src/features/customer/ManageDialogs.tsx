import { useState, type ReactNode } from 'react';

import { errorMessage } from '@/api/client';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { TextAreaField } from '@/components/ui/Field';
import { InlineAlert } from '@/components/ui/States';
import { DatePickerPanel } from '@/features/booking/DatePickerPanel';
import { SlotList } from '@/features/booking/SlotList';
import { formatDateLong, formatTime } from '@/lib/format';
import type { Appointment, DateKey, Slot } from '@/types/api';

export function CancelDialog({
  open,
  onClose,
  onConfirm,
  pending,
  error,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void;
  pending: boolean;
  error: unknown;
}) {
  const [reason, setReason] = useState('');
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Cancel this appointment?"
      description="The time will be released for other clients. This cannot be undone online."
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            Keep appointment
          </Button>
          <Button variant="danger" onClick={() => onConfirm(reason)} loading={pending}>
            Cancel appointment
          </Button>
        </>
      }
    >
      <TextAreaField
        label="Reason (optional)"
        maxLength={300}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
      {error ? (
        <InlineAlert tone="error" className="mt-4">
          {errorMessage(error)}
        </InlineAlert>
      ) : null}
    </Dialog>
  );
}

export function RescheduleDialog({
  open,
  onClose,
  appointment,
  maxDaysAhead,
  onConfirm,
  pending,
  error,
  specialistId,
  toolbar,
}: {
  open: boolean;
  onClose: () => void;
  appointment: Appointment;
  maxDaysAhead: number;
  onConfirm: (slot: Slot) => void;
  pending: boolean;
  error: unknown;
  /** Defaults to the appointment's specialist. */
  specialistId?: string | null;
  /** Extra controls rendered above the calendar (e.g. an admin specialist selector). */
  toolbar?: ReactNode;
}) {
  const [date, setDate] = useState<DateKey | null>(null);
  const [slot, setSlot] = useState<Slot | null>(null);
  const tz = appointment.timezone;
  const spec = specialistId === undefined ? appointment.specialist_id : specialistId;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title="Choose a new time"
      description={`Currently ${formatDateLong(appointment.starts_at, tz)} at ${formatTime(appointment.starts_at, tz)}.`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            Close
          </Button>
          <Button onClick={() => { if (slot) onConfirm(slot); }} disabled={!slot} loading={pending}>
            {slot ? `Move to ${formatTime(slot.starts_at, tz)}` : 'Select a time'}
          </Button>
        </>
      }
    >
      {toolbar ? <div className="mb-6">{toolbar}</div> : null}
      <div className="grid gap-8 md:grid-cols-[auto_1fr]">
        <DatePickerPanel
          serviceId={appointment.service_id}
          specialistId={spec}
          timezone={tz}
          maxDaysAhead={maxDaysAhead}
          value={date}
          onChange={(d) => {
            setDate(d);
            setSlot(null);
          }}
        />
        <div className="min-w-0">
          {date ? (
            <SlotList
              serviceId={appointment.service_id}
              specialistId={spec}
              date={date}
              value={slot?.starts_at ?? null}
              onChange={setSlot}
              exclude={appointment.starts_at}
            />
          ) : (
            <p className="text-sm text-taupe">Select a date to see free times.</p>
          )}
        </div>
      </div>
      {error ? (
        <InlineAlert tone="error" className="mt-5">
          {errorMessage(error)}
        </InlineAlert>
      ) : null}
    </Dialog>
  );
}
