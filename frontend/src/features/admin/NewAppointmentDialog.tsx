import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { ApiError, errorMessage } from '@/api/client';
import { adminApi } from '@/api/endpoints';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { SelectField, TextAreaField, TextField } from '@/components/ui/Field';
import { InlineAlert } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';
import { DatePickerPanel } from '@/features/booking/DatePickerPanel';
import { SlotList } from '@/features/booking/SlotList';
import { useSalon, useServices } from '@/features/salon/useSalon';
import { formatDuration, formatMoney, formatTime } from '@/lib/format';
import { contactSchema } from '@/lib/validation';
import type { DateKey, Slot, SpecialistAdmin } from '@/types/api';

const schema = contactSchema.extend({ status: z.enum(['pending', 'confirmed']) });
type Values = z.infer<typeof schema>;

export function NewAppointmentDialog({
  specialists,
  onClose,
  onCreated,
}: {
  specialists: SpecialistAdmin[];
  onClose: () => void;
  onCreated: () => void;
}) {
  const salon = useSalon();
  const services = useServices();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [serviceId, setServiceId] = useState('');
  const [specialistId, setSpecialistId] = useState('');
  const [date, setDate] = useState<DateKey | null>(null);
  const [slot, setSlot] = useState<Slot | null>(null);
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', email: '', phone: '', notes: '', status: 'confirmed' },
  });

  const service = services.data?.find((s) => s.id === serviceId);
  const eligible = specialists.filter((s) => s.is_active && s.service_ids.includes(serviceId));
  const tz = salon.data?.timezone ?? 'UTC';

  const create = useMutation({
    mutationFn: (v: Values) => {
      if (!slot) throw new Error('Choose a time first.');
      return adminApi.createAppointment({
        service_id: serviceId,
        specialist_id: specialistId || null,
        starts_at: slot.starts_at,
        contact: { name: v.name, email: v.email, phone: v.phone },
        notes: v.notes,
        status: v.status,
      });
    },
    onSuccess: (a) => {
      notify(`Appointment ${a.reference} created.`);
      void queryClient.invalidateQueries({ queryKey: ['admin'] });
      void queryClient.invalidateQueries({ queryKey: ['public', 'slots'] });
      onCreated();
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'slot_unavailable') {
        setSlot(null);
        void queryClient.invalidateQueries({ queryKey: ['public', 'slots'] });
      }
    },
  });

  const errors = form.formState.errors;

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title="New appointment"
      description="Availability, duration and price are checked by the server when you save."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={create.isPending}
            disabled={!slot}
            onClick={form.handleSubmit((v) => create.mutate(v))}
          >
            Create appointment
          </Button>
        </>
      }
    >
      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label="Service"
            required
            value={serviceId}
            onChange={(e) => {
              setServiceId(e.target.value);
              setSpecialistId('');
              setDate(null);
              setSlot(null);
            }}
          >
            <option value="">Select a service…</option>
            {services.data
              ?.filter((s) => s.is_bookable)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} — {formatDuration(s.duration_minutes)}, {formatMoney(s.price_minor, s.currency)}
                </option>
              ))}
          </SelectField>
          <SelectField
            label="Specialist"
            value={specialistId}
            disabled={!serviceId}
            onChange={(e) => {
              setSpecialistId(e.target.value);
              setSlot(null);
            }}
          >
            <option value="">Any qualified specialist</option>
            {eligible.map((s) => (
              <option key={s.id} value={s.id}>
                {s.display_name}
              </option>
            ))}
          </SelectField>
        </div>

        {serviceId && salon.data ? (
          <div className="grid gap-6 md:grid-cols-[auto_1fr]">
            <DatePickerPanel
              serviceId={serviceId}
              specialistId={specialistId || null}
              timezone={tz}
              maxDaysAhead={salon.data.max_booking_days_ahead}
              value={date}
              onChange={(d) => {
                setDate(d);
                setSlot(null);
              }}
            />
            <div className="min-w-0">
              {date ? (
                <SlotList
                  serviceId={serviceId}
                  specialistId={specialistId || null}
                  date={date}
                  value={slot?.starts_at ?? null}
                  onChange={setSlot}
                />
              ) : (
                <p className="text-sm text-taupe">Pick a date to see free times.</p>
              )}
            </div>
          </div>
        ) : null}

        {slot && service ? (
          <InlineAlert tone="info">
            {service.name} at {formatTime(slot.starts_at, tz)} ({formatDuration(service.duration_minutes)})
          </InlineAlert>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Client name" required error={errors.name?.message} {...form.register('name')} />
          <TextField label="Client email" type="email" required error={errors.email?.message} {...form.register('email')} />
          <TextField label="Client phone" type="tel" required error={errors.phone?.message} {...form.register('phone')} />
          <SelectField label="Status" {...form.register('status')}>
            <option value="confirmed">Confirmed</option>
            <option value="pending">Pending</option>
          </SelectField>
          <TextAreaField label="Notes" wrapperClassName="sm:col-span-2" maxLength={500} error={errors.notes?.message} {...form.register('notes')} />
        </div>
        {create.isError ? <InlineAlert tone="error">{errorMessage(create.error)}</InlineAlert> : null}
      </div>
    </Dialog>
  );
}
