import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';

import { errorMessage } from '@/api/client';
import { adminApi } from '@/api/endpoints';
import { Button } from '@/components/ui/Button';
import { SectionHeading } from '@/components/ui/Card';
import { SelectField } from '@/components/ui/Field';
import { Pagination } from '@/components/ui/Misc';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';
import { useSalon } from '@/features/salon/useSalon';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/format';

const KIND_LABELS: Record<string, string> = {
  booking_created: 'Booking received',
  booking_confirmed: 'Confirmed',
  booking_cancelled: 'Cancelled',
  booking_rescheduled: 'Rescheduled',
  reminder: 'Reminder',
};

export function AdminNotificationsPage() {
  const salon = useSalon();
  const tz = salon.data?.timezone ?? 'UTC';
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? '';
  const page = Number(params.get('page') ?? '1') || 1;
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const list = useQuery({
    queryKey: ['admin', 'notifications', status, page],
    queryFn: () => adminApi.notifications({ status: status || undefined, page }),
    placeholderData: keepPreviousData,
  });
  const retry = useMutation({
    mutationFn: adminApi.retryNotification,
    onSuccess: (n) => {
      notify(n.status === 'sent' ? 'Email sent.' : 'Retry queued.', n.status === 'failed' ? 'error' : 'success');
      void queryClient.invalidateQueries({ queryKey: ['admin'] });
    },
    onError: (err) => notify(errorMessage(err), 'error'),
  });

  return (
    <div className="space-y-6">
      <SectionHeading
        as="h1"
        eyebrow="Operations"
        title="Email notifications"
        description="Outgoing emails are queued with the booking and delivered in the background. Bookings never depend on email delivery."
      />
      <SelectField
        label="Status"
        wrapperClassName="max-w-xs"
        value={status}
        onChange={(e) => setParams(e.target.value ? { status: e.target.value } : {})}
      >
        <option value="">All</option>
        <option value="pending">Pending</option>
        <option value="sent">Sent</option>
        <option value="failed">Failed</option>
      </SelectField>
      {list.isPending ? (
        <LoadingState />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : list.data.items.length === 0 ? (
        <EmptyState icon="bell" title="No notifications" />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-sand bg-white/60">
          <table className="w-full min-w-[760px] text-left text-[14px]">
            <caption className="sr-only">Notifications</caption>
            <thead className="border-b border-sand text-[12px] uppercase tracking-wider text-taupe">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">Created</th>
                <th scope="col" className="px-4 py-3 font-medium">Type</th>
                <th scope="col" className="px-4 py-3 font-medium">Recipient</th>
                <th scope="col" className="px-4 py-3 font-medium">Status</th>
                <th scope="col" className="px-4 py-3 font-medium">Attempts</th>
                <th scope="col" className="px-4 py-3 font-medium"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sand">
              {list.data.items.map((n) => (
                <tr key={n.id}>
                  <td className="whitespace-nowrap px-4 py-3 tabular-nums">{formatDateTime(n.created_at, tz)}</td>
                  <td className="px-4 py-3">{KIND_LABELS[n.kind] ?? n.kind}</td>
                  <td className="px-4 py-3">{n.recipient}</td>
                  <td className="px-4 py-3">
                    <span className={cn('font-medium', n.status === 'failed' && 'text-danger', n.status === 'sent' && 'text-success')}>
                      {n.status}
                    </span>
                    {n.last_error ? <span className="block max-w-xs truncate text-[12px] text-taupe" title={n.last_error}>{n.last_error}</span> : null}
                  </td>
                  <td className="px-4 py-3">{n.attempts}</td>
                  <td className="px-4 py-3 text-right">
                    {n.status === 'failed' ? (
                      <Button size="sm" variant="secondary" loading={retry.isPending && retry.variables === n.id} onClick={() => retry.mutate(n.id)}>
                        Retry
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list.data ? (
        <Pagination
          page={list.data.page}
          pageSize={list.data.page_size}
          total={list.data.total}
          onPage={(p) => setParams({ ...(status ? { status } : {}), page: String(p) })}
        />
      ) : null}
    </div>
  );
}
