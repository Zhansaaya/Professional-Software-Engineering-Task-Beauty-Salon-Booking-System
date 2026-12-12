import { useQuery } from '@tanstack/react-query';

import { publicApi } from '@/api/endpoints';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/States';
import { cn } from '@/lib/cn';
import type { DateKey, Slot } from '@/types/api';

function slotsQueryKey(serviceId: string, specialistId: string | null, date: DateKey) {
  return ['public', 'slots', serviceId, specialistId ?? 'any', date] as const;
}

const PERIODS = [
  { label: 'Morning', test: (h: number) => h < 12 },
  { label: 'Afternoon', test: (h: number) => h >= 12 && h < 17 },
  { label: 'Evening', test: (h: number) => h >= 17 },
];

interface Props {
  serviceId: string;
  specialistId: string | null;
  date: DateKey;
  value: string | null;
  onChange: (slot: Slot) => void;
  /** Hide a slot (e.g. the appointment's current time when rescheduling). */
  exclude?: string;
}

export function SlotList({ serviceId, specialistId, date, value, onChange, exclude }: Props) {
  const slots = useQuery({
    queryKey: slotsQueryKey(serviceId, specialistId, date),
    queryFn: () => publicApi.slots(serviceId, date, specialistId),
    staleTime: 15_000,
  });

  if (slots.isPending) return <LoadingState label="Finding free times…" className="py-10" />;
  if (slots.isError) return <ErrorState error={slots.error} title="Could not load times" onRetry={() => slots.refetch()} />;

  const list = slots.data.slots.filter((s) => s.starts_at !== exclude);
  if (list.length === 0) {
    return (
      <EmptyState
        icon="calendar"
        title="No free times on this day"
        description="Please pick another date — new times open up as plans change."
        className="py-10"
      />
    );
  }

  return (
    <div className="space-y-6">
      {PERIODS.map((period) => {
        const items = list.filter((s) => period.test(Number(s.local_time.slice(0, 2))));
        if (!items.length) return null;
        return (
          <fieldset key={period.label}>
            <legend className="mb-3 text-[12px] font-medium uppercase tracking-wider text-taupe">{period.label}</legend>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
              {items.map((slot) => {
                const selected = slot.starts_at === value;
                return (
                  <button
                    key={slot.starts_at}
                    type="button"
                    onClick={() => onChange(slot)}
                    aria-pressed={selected}
                    className={cn(
                      'h-11 rounded-xl border text-[14.5px] tabular-nums transition-colors',
                      selected
                        ? 'border-ink bg-ink text-ivory'
                        : 'border-sand bg-white/70 text-ink hover:border-charcoal hover:bg-cream',
                    )}
                  >
                    {slot.local_time}
                  </button>
                );
              })}
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}
