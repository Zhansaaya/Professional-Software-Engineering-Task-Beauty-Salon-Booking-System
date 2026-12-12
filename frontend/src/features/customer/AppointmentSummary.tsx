import { StatusBadge } from '@/components/ui/StatusBadge';
import { formatDateLong, formatDateTime, formatDuration, formatMoney, formatTime } from '@/lib/format';
import type { Appointment } from '@/types/api';

export function AppointmentSummary({ appointment: a, showContact = false }: { appointment: Appointment; showContact?: boolean }) {
  const tz = a.timezone;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[12px] uppercase tracking-wider text-taupe">Reference</p>
          <p className="font-display text-2xl tracking-wide text-ink">{a.reference}</p>
        </div>
        <StatusBadge status={a.status} />
      </div>
      <dl className="grid gap-4 text-[14.5px] sm:grid-cols-2">
        <div>
          <dt className="text-taupe">Service</dt>
          <dd className="text-ink">
            {a.service_name} · {formatDuration(a.duration_minutes)}
          </dd>
        </div>
        <div>
          <dt className="text-taupe">Specialist</dt>
          <dd className="text-ink">{a.specialist_name}</dd>
        </div>
        <div>
          <dt className="text-taupe">Date</dt>
          <dd className="text-ink">{formatDateLong(a.starts_at, tz)}</dd>
        </div>
        <div>
          <dt className="text-taupe">Time</dt>
          <dd className="text-ink">
            {formatTime(a.starts_at, tz)} – {formatTime(a.ends_at, tz)}{' '}
            <span className="text-taupe">({tz.replace(/_/g, ' ')})</span>
          </dd>
        </div>
        <div>
          <dt className="text-taupe">Price</dt>
          <dd className="text-ink">
            {formatMoney(a.price_minor, a.currency)}
            {a.status === 'completed' ? <span className="text-taupe"> · {a.is_paid ? 'paid' : 'unpaid'}</span> : null}
          </dd>
        </div>
        {showContact ? (
          <div>
            <dt className="text-taupe">Client</dt>
            <dd className="text-ink">
              {a.contact_name}
              <br />
              <span className="text-[13.5px]">
                {a.contact_email} · {a.contact_phone}
              </span>
            </dd>
          </div>
        ) : null}
        {a.notes ? (
          <div className="sm:col-span-2">
            <dt className="text-taupe">Notes</dt>
            <dd className="whitespace-pre-line text-ink">{a.notes}</dd>
          </div>
        ) : null}
        {a.status === 'cancelled' && a.cancelled_at ? (
          <div className="sm:col-span-2">
            <dt className="text-taupe">Cancelled</dt>
            <dd className="text-ink">
              {formatDateTime(a.cancelled_at, tz)}
              {a.cancellation_reason ? ` — ${a.cancellation_reason}` : ''}
            </dd>
          </div>
        ) : null}
      </dl>
    </div>
  );
}
