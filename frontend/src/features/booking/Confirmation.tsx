import { Link } from 'react-router-dom';

import { ButtonLink } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { formatDateLong, formatDuration, formatMoney, formatTime } from '@/lib/format';
import { managePath } from '@/lib/manageLink';
import type { BookingCreated } from '@/types/api';

export function Confirmation({ result, signedIn }: { result: BookingCreated; signedIn: boolean }) {
  const a = result.appointment;
  const tz = a.timezone;
  return (
    <Card className="mx-auto max-w-2xl p-8 text-center sm:p-12">
      <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-gold-soft text-gold-deep">
        <Icon name="check" size={26} />
      </span>
      <p className="eyebrow mt-6">Booking received</p>
      <h1 className="mt-2 text-4xl sm:text-5xl">Thank you, {a.contact_name.split(' ')[0]}</h1>
      <p className="mt-4 text-taupe">
        {a.status === 'confirmed'
          ? 'Your appointment is confirmed.'
          : 'Your request has been received. The salon will confirm it shortly.'}{' '}
        A confirmation email with your booking link is on its way to <strong className="text-ink">{a.contact_email}</strong>.
      </p>

      <div className="mt-8 rounded-2xl border border-sand bg-ivory p-6 text-left">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[12px] uppercase tracking-wider text-taupe">Booking reference</p>
            <p className="font-display text-3xl tracking-wide text-ink" data-testid="booking-reference">
              {a.reference}
            </p>
          </div>
          <StatusBadge status={a.status} />
        </div>
        <dl className="mt-5 grid gap-3 text-[14.5px] sm:grid-cols-2">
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
            <dt className="text-taupe">When</dt>
            <dd className="text-ink">
              {formatDateLong(a.starts_at, tz)}, {formatTime(a.starts_at, tz)}
            </dd>
          </div>
          <div>
            <dt className="text-taupe">Price</dt>
            <dd className="text-ink">{formatMoney(a.price_minor, a.currency)}</dd>
          </div>
        </dl>
      </div>

      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <ButtonLink to={managePath(a.reference, result.manage_token)}>Manage this booking</ButtonLink>
        {signedIn ? (
          <ButtonLink to="/account" variant="secondary">
            My bookings
          </ButtonLink>
        ) : (
          <ButtonLink to="/" variant="secondary">
            Back to home
          </ButtonLink>
        )}
      </div>
      <p className="mt-6 text-[12.5px] text-taupe">
        Keep your management link private — anyone with it can view or cancel this booking.{' '}
        {!signedIn ? (
          <>
            <Link to="/register" className="text-gold-deep underline">
              Create an account
            </Link>{' '}
            to see future bookings in one place.
          </>
        ) : null}
      </p>
    </Card>
  );
}
