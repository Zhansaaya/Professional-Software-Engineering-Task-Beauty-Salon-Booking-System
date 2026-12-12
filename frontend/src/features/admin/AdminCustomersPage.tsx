import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { adminApi } from '@/api/endpoints';
import { SectionHeading } from '@/components/ui/Card';
import { Dialog } from '@/components/ui/Dialog';
import { TextField } from '@/components/ui/Field';
import { Pagination } from '@/components/ui/Misc';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/States';
import { useSalon } from '@/features/salon/useSalon';
import { formatDateTime, formatMoney } from '@/lib/format';

function HistoryDialog({ email, onClose }: { email: string; onClose: () => void }) {
  const salon = useSalon();
  const tz = salon.data?.timezone ?? 'UTC';
  const history = useQuery({ queryKey: ['admin', 'customer', email], queryFn: () => adminApi.customerHistory(email) });
  return (
    <Dialog open onClose={onClose} size="lg" title={history.data?.customer.name || email} description={email}>
      {history.isPending ? (
        <LoadingState />
      ) : history.isError ? (
        <ErrorState error={history.error} />
      ) : (
        <>
          <dl className="mb-6 grid grid-cols-2 gap-4 text-[14px] sm:grid-cols-4">
            <div>
              <dt className="text-taupe">Phone</dt>
              <dd>{history.data.customer.phone || '—'}</dd>
            </div>
            <div>
              <dt className="text-taupe">Bookings</dt>
              <dd>{history.data.customer.visits}</dd>
            </div>
            <div>
              <dt className="text-taupe">Completed</dt>
              <dd>{history.data.customer.completed_visits}</dd>
            </div>
            <div>
              <dt className="text-taupe">Account</dt>
              <dd>{history.data.customer.is_registered ? 'Registered' : 'Guest'}</dd>
            </div>
          </dl>
          <ul className="divide-y divide-sand text-[14px]">
            {history.data.appointments.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span className="w-40 tabular-nums">{formatDateTime(a.starts_at, tz)}</span>
                <span className="min-w-0 flex-1">
                  {a.service_name} <span className="text-taupe">with {a.specialist_name} · {formatMoney(a.price_minor, a.currency)}</span>
                </span>
                <StatusBadge status={a.status} />
              </li>
            ))}
          </ul>
        </>
      )}
    </Dialog>
  );
}

export function AdminCustomersPage() {
  const salon = useSalon();
  const tz = salon.data?.timezone ?? 'UTC';
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const customers = useQuery({
    queryKey: ['admin', 'customers', q, page],
    queryFn: () => adminApi.customers({ q: q || undefined, page, page_size: 25 }),
    placeholderData: keepPreviousData,
  });

  return (
    <div className="space-y-6">
      <SectionHeading
        as="h1"
        eyebrow="Clients"
        title="Customers"
        description="Built from bookings (guests and registered clients). Only contact details needed for appointments are shown."
      />
      <TextField
        label="Search"
        placeholder="Name, email or phone"
        wrapperClassName="max-w-md"
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            setQ(e.currentTarget.value.trim());
            setPage(1);
          }
        }}
        onBlur={(e) => {
          setQ(e.currentTarget.value.trim());
          setPage(1);
        }}
      />
      {customers.isPending ? (
        <LoadingState />
      ) : customers.isError ? (
        <ErrorState error={customers.error} onRetry={() => customers.refetch()} />
      ) : customers.data.items.length === 0 ? (
        <EmptyState icon="users" title={q ? 'No customers match your search' : 'No customers yet'} />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-sand bg-white/60">
          <table className="w-full min-w-[720px] text-left text-[14px]">
            <caption className="sr-only">Customers</caption>
            <thead className="border-b border-sand text-[12px] uppercase tracking-wider text-taupe">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">Name</th>
                <th scope="col" className="px-4 py-3 font-medium">Contact</th>
                <th scope="col" className="px-4 py-3 font-medium">Bookings</th>
                <th scope="col" className="px-4 py-3 font-medium">Last visit</th>
                <th scope="col" className="px-4 py-3 font-medium">Next visit</th>
                <th scope="col" className="px-4 py-3 font-medium">Type</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sand">
              {customers.data.items.map((c) => (
                <tr key={c.email} className="hover:bg-cream/50">
                  <td className="px-4 py-3">
                    <button type="button" className="font-medium text-gold-deep hover:underline" onClick={() => setSelected(c.email)}>
                      {c.name || c.email}
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    {c.email}
                    <span className="block text-taupe">{c.phone}</span>
                  </td>
                  <td className="px-4 py-3">
                    {c.visits} <span className="text-taupe">({c.completed_visits} completed)</span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">{c.last_visit_at ? formatDateTime(c.last_visit_at, tz) : '—'}</td>
                  <td className="whitespace-nowrap px-4 py-3">{c.next_visit_at ? formatDateTime(c.next_visit_at, tz) : '—'}</td>
                  <td className="px-4 py-3">{c.is_registered ? 'Registered' : 'Guest'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {customers.data ? (
        <Pagination page={customers.data.page} pageSize={customers.data.page_size} total={customers.data.total} onPage={setPage} />
      ) : null}
      {selected ? <HistoryDialog email={selected} onClose={() => setSelected(null)} /> : null}
    </div>
  );
}
