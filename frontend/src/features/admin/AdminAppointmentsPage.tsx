import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { adminApi } from '@/api/endpoints';
import { SectionHeading } from '@/components/ui/Card';
import { SelectField, TextField } from '@/components/ui/Field';
import { Pagination } from '@/components/ui/Misc';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/States';
import { useSalon } from '@/features/salon/useSalon';
import { formatDateTime, formatMoney, STATUS_LABELS } from '@/lib/format';
import type { Appointment, AppointmentStatus } from '@/types/api';

import { AdminAppointmentDialog } from './AdminAppointmentDialog';

export function AdminAppointmentsPage() {
  const salon = useSalon();
  const tz = salon.data?.timezone ?? 'UTC';
  const [params, setParams] = useSearchParams();
  const [selected, setSelected] = useState<Appointment | null>(null);
  const filters = {
    q: params.get('q') ?? '',
    status: (params.get('status') ?? '') as AppointmentStatus | '',
    specialist_id: params.get('specialist') ?? '',
    date_from: params.get('from') ?? '',
    date_to: params.get('to') ?? '',
    page: Number(params.get('page') ?? '1') || 1,
  };
  const update = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!('page' in patch)) next.delete('page');
    setParams(next, { replace: true });
  };

  const specialists = useQuery({ queryKey: ['admin', 'specialists'], queryFn: adminApi.specialists });
  const list = useQuery({
    queryKey: ['admin', 'appointments', filters],
    queryFn: () =>
      adminApi.appointments({
        q: filters.q || undefined,
        status: filters.status || undefined,
        specialist_id: filters.specialist_id || undefined,
        date_from: filters.date_from || undefined,
        date_to: filters.date_to || undefined,
        page: filters.page,
        page_size: 25,
      }),
    placeholderData: keepPreviousData,
  });

  return (
    <div className="space-y-6">
      <SectionHeading as="h1" eyebrow="Appointments" title="All appointments" description={`Times in ${tz.replace(/_/g, ' ')}`} />
      <div className="grid gap-3 rounded-2xl border border-sand bg-white/60 p-4 sm:grid-cols-2 lg:grid-cols-5">
        <TextField
          label="Search"
          placeholder="Reference, name, email, phone"
          defaultValue={filters.q}
          onKeyDown={(e) => {
            if (e.key === 'Enter') update({ q: e.currentTarget.value.trim() });
          }}
          onBlur={(e) => update({ q: e.currentTarget.value.trim() })}
        />
        <SelectField label="Status" value={filters.status} onChange={(e) => update({ status: e.target.value })}>
          <option value="">All</option>
          {(Object.keys(STATUS_LABELS) as AppointmentStatus[]).map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </SelectField>
        <SelectField label="Specialist" value={filters.specialist_id} onChange={(e) => update({ specialist: e.target.value })}>
          <option value="">All</option>
          {specialists.data?.map((s) => (
            <option key={s.id} value={s.id}>
              {s.display_name}
            </option>
          ))}
        </SelectField>
        <TextField label="From" type="date" value={filters.date_from} onChange={(e) => update({ from: e.target.value })} />
        <TextField label="To" type="date" value={filters.date_to} onChange={(e) => update({ to: e.target.value })} />
      </div>

      {list.isPending ? (
        <LoadingState />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : list.data.items.length === 0 ? (
        <EmptyState icon="search" title="No appointments match these filters" />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-sand bg-white/60">
          <table className="w-full min-w-[760px] text-left text-[14px]">
            <caption className="sr-only">Appointments</caption>
            <thead className="border-b border-sand text-[12px] uppercase tracking-wider text-taupe">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">When</th>
                <th scope="col" className="px-4 py-3 font-medium">Reference</th>
                <th scope="col" className="px-4 py-3 font-medium">Client</th>
                <th scope="col" className="px-4 py-3 font-medium">Service</th>
                <th scope="col" className="px-4 py-3 font-medium">Specialist</th>
                <th scope="col" className="px-4 py-3 font-medium">Price</th>
                <th scope="col" className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sand">
              {list.data.items.map((a) => (
                <tr key={a.id} className="hover:bg-cream/50">
                  <td className="whitespace-nowrap px-4 py-3 tabular-nums">{formatDateTime(a.starts_at, tz)}</td>
                  <td className="px-4 py-3">
                    <button type="button" className="font-medium text-gold-deep hover:underline" onClick={() => setSelected(a)}>
                      {a.reference}
                    </button>
                  </td>
                  <td className="px-4 py-3">{a.contact_name}</td>
                  <td className="px-4 py-3">{a.service_name}</td>
                  <td className="px-4 py-3">{a.specialist_name}</td>
                  <td className="whitespace-nowrap px-4 py-3">{formatMoney(a.price_minor, a.currency)}</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={a.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list.data ? (
        <Pagination page={list.data.page} pageSize={list.data.page_size} total={list.data.total} onPage={(p) => update({ page: String(p) })} />
      ) : null}

      {selected ? (
        <AdminAppointmentDialog
          appointment={selected}
          specialists={specialists.data ?? []}
          maxDaysAhead={salon.data?.max_booking_days_ahead ?? 60}
          onClose={() => setSelected(null)}
          onChanged={(a) => {
            setSelected(a);
            void list.refetch();
          }}
        />
      ) : null}
    </div>
  );
}
