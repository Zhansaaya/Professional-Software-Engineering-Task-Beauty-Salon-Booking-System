import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';

import { adminApi } from '@/api/endpoints';
import { ButtonLink } from '@/components/ui/Button';
import { Card, SectionHeading, StatTile } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { EmptyState, ErrorState, InlineAlert, LoadingState } from '@/components/ui/States';
import { formatDateTime, formatMoney } from '@/lib/format';

export function AdminOverviewPage() {
  const overview = useQuery({ queryKey: ['admin', 'overview'], queryFn: adminApi.overview, refetchInterval: 60_000 });

  if (overview.isPending) return <LoadingState />;
  if (overview.isError) return <ErrorState error={overview.error} onRetry={() => overview.refetch()} />;
  const o = overview.data;

  const alerts = [
    o.pending_confirmation > 0 && {
      text: `${o.pending_confirmation} upcoming booking${o.pending_confirmation === 1 ? '' : 's'} awaiting confirmation`,
      to: '/admin/appointments?status=pending',
    },
    o.awaiting_outcome > 0 && {
      text: `${o.awaiting_outcome} past appointment${o.awaiting_outcome === 1 ? '' : 's'} still need an outcome (completed or no-show)`,
      to: '/admin/appointments?status=confirmed',
    },
    o.failed_notifications > 0 && {
      text: `${o.failed_notifications} email notification${o.failed_notifications === 1 ? '' : 's'} failed`,
      to: '/admin/notifications?status=failed',
    },
  ].filter(Boolean) as { text: string; to: string }[];

  return (
    <div className="space-y-10">
      <SectionHeading
        as="h1"
        eyebrow="Overview"
        title="Today at the salon"
        description={`Figures for ${o.period_label} unless stated otherwise · ${o.timezone.replace(/_/g, ' ')}`}
        action={<ButtonLink to="/admin/calendar">Open calendar</ButtonLink>}
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Today" value={o.today_appointments} hint="Non-cancelled appointments today" />
        <StatTile label="Upcoming" value={o.upcoming_appointments} hint="Pending or confirmed, from now on" />
        <StatTile label="Completed visits" value={o.completed_visits} hint={`${o.no_shows} no-show(s) this month`} />
        <StatTile label="Cancelled" value={o.cancelled_appointments} hint="This month" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <StatTile
          label="Revenue — paid visits"
          value={formatMoney(o.revenue_paid_minor, o.currency)}
          hint="Completed and marked paid. Cancelled, no-show and unpaid visits are excluded."
        />
        <StatTile
          label="Completed, not yet paid"
          value={formatMoney(o.revenue_unpaid_completed_minor, o.currency)}
          hint="Not counted as revenue until marked paid"
        />
      </div>

      {alerts.length ? (
        <div className="space-y-2">
          {alerts.map((a) => (
            <InlineAlert key={a.text} tone="warning">
              <Link to={a.to} className="underline-offset-2 hover:underline">
                {a.text}
              </Link>
            </InlineAlert>
          ))}
        </div>
      ) : null}

      <Card className="p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-2xl">Next appointments</h2>
          <Link to="/admin/appointments" className="inline-flex items-center gap-1 text-sm text-gold-deep hover:underline">
            All appointments <Icon name="arrowRight" size={14} />
          </Link>
        </div>
        {o.next_appointments.length ? (
          <ul className="mt-4 divide-y divide-sand">
            {o.next_appointments.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-[14.5px]">
                <span className="w-44 tabular-nums text-ink">{formatDateTime(a.starts_at, o.timezone)}</span>
                <span className="min-w-0 flex-1">
                  {a.service_name} · <span className="text-taupe">{a.contact_name} with {a.specialist_name}</span>
                </span>
                <StatusBadge status={a.status} />
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState className="mt-4" icon="calendar" title="Nothing scheduled yet" />
        )}
      </Card>
    </div>
  );
}
