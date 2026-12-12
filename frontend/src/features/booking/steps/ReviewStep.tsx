import { Button } from '@/components/ui/Button';
import { InlineAlert } from '@/components/ui/States';
import { formatDateLong, formatDuration, formatMoney, formatTime } from '@/lib/format';
import type { Contact, SalonInfo, Service, Slot, Specialist } from '@/types/api';

export function ReviewStep({
  salon,
  service,
  specialist,
  slot,
  contact,
  notes,
  submitting,
  error,
  onConfirm,
  onEdit,
}: {
  salon: SalonInfo;
  service: Service;
  specialist: Specialist | null;
  slot: Slot;
  contact: Contact;
  notes: string;
  submitting: boolean;
  error: string | null;
  onConfirm: () => void;
  onEdit: (step: 0 | 1 | 3 | 4) => void;
}) {
  const tz = salon.timezone;
  const rows: { label: string; value: string; edit?: 0 | 1 | 3 | 4 }[] = [
    { label: 'Service', value: service.name, edit: 0 },
    {
      label: 'Specialist',
      value: specialist ? specialist.display_name : 'Any available specialist (assigned when you confirm)',
      edit: 1,
    },
    { label: 'Date', value: formatDateLong(slot.starts_at, tz), edit: 3 },
    { label: 'Time', value: `${formatTime(slot.starts_at, tz)} (${tz.replace(/_/g, ' ')})`, edit: 3 },
    { label: 'Duration', value: formatDuration(service.duration_minutes) },
    { label: 'Price', value: formatMoney(service.price_minor, service.currency) },
    { label: 'Contact', value: `${contact.name} · ${contact.email} · ${contact.phone}`, edit: 4 },
  ];
  if (notes) rows.push({ label: 'Notes', value: notes, edit: 4 });

  return (
    <div className="space-y-6">
      <dl className="divide-y divide-sand rounded-2xl border border-sand bg-white/60">
        {rows.map((row) => (
          <div key={row.label} className="flex flex-col gap-1 px-5 py-4 sm:flex-row sm:items-center sm:gap-6">
            <dt className="w-28 shrink-0 text-[13px] text-taupe">{row.label}</dt>
            <dd className="flex-1 break-words text-[15px] text-ink">{row.value}</dd>
            {row.edit !== undefined ? (
              <button
                type="button"
                onClick={() => onEdit(row.edit as 0 | 1 | 3 | 4)}
                className="self-start text-[13px] font-medium text-gold-deep hover:underline sm:self-auto"
                aria-label={`Change ${row.label.toLowerCase()}`}
              >
                Change
              </button>
            ) : null}
          </div>
        ))}
      </dl>
      <InlineAlert tone="info">
        Free cancellation or rescheduling up to {salon.cancellation_deadline_hours} hour
        {salon.cancellation_deadline_hours === 1 ? '' : 's'} before your appointment. The final price is confirmed by
        the salon at booking time.
      </InlineAlert>
      {error ? <InlineAlert tone="error">{error}</InlineAlert> : null}
      <Button size="lg" onClick={onConfirm} loading={submitting} disabled={submitting}>
        Confirm booking
      </Button>
    </div>
  );
}
