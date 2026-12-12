import { useMemo, useState } from 'react';

import { Icon } from '@/components/ui/Icon';
import { EmptyState } from '@/components/ui/States';
import { cn } from '@/lib/cn';
import { formatDuration, formatMoney } from '@/lib/format';
import type { Service } from '@/types/api';

export function ServiceStep({
  services,
  selectedId,
  onSelect,
}: {
  services: Service[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const bookable = services.filter((s) => s.is_bookable);
  const categories = useMemo(() => {
    const seen = new Map<string, string>();
    for (const s of bookable) if (s.category) seen.set(s.category.slug, s.category.name);
    return [...seen.entries()];
  }, [bookable]);
  const [category, setCategory] = useState<string>('');
  const visible = category ? bookable.filter((s) => s.category?.slug === category) : bookable;

  if (!bookable.length) {
    return <EmptyState title="Online booking is not available right now" description="Please contact the salon directly." />;
  }

  return (
    <div>
      {categories.length > 1 ? (
        <div className="mb-6 flex flex-wrap gap-2" role="group" aria-label="Filter by category">
          {[['', 'All'] as const, ...categories].map(([slug, name]) => (
            <button
              key={slug || 'all'}
              type="button"
              onClick={() => setCategory(slug)}
              aria-pressed={category === slug}
              className={cn(
                'rounded-full border px-3.5 py-1.5 text-[13px]',
                category === slug ? 'border-ink bg-ink text-ivory' : 'border-sand hover:bg-cream',
              )}
            >
              {name}
            </button>
          ))}
        </div>
      ) : null}
      <ul className="grid gap-3 sm:grid-cols-2">
        {visible.map((s) => {
          const selected = s.id === selectedId;
          return (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => onSelect(s.id)}
                aria-pressed={selected}
                className={cn(
                  'flex w-full items-start justify-between gap-4 rounded-2xl border p-5 text-left transition-colors',
                  selected ? 'border-ink bg-gold-soft/60' : 'border-sand bg-white/60 hover:border-stone hover:bg-cream/70',
                )}
              >
                <span>
                  <span className="block text-[11px] font-semibold uppercase tracking-eyebrow text-gold-deep">
                    {s.category?.name}
                  </span>
                  <span className="mt-1 block font-display text-[1.35rem] leading-snug text-ink">{s.name}</span>
                  <span className="mt-1 flex items-center gap-1.5 text-[13px] text-taupe">
                    <Icon name="clock" size={14} /> {formatDuration(s.duration_minutes)}
                  </span>
                </span>
                <span className="flex flex-col items-end gap-2">
                  <span className="font-display text-xl text-ink">{formatMoney(s.price_minor, s.currency)}</span>
                  {selected ? (
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-ink text-ivory">
                      <Icon name="check" size={14} />
                    </span>
                  ) : null}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
