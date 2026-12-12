import type { ReactNode } from 'react';

import { Icon } from '@/components/ui/Icon';
import { Monogram } from '@/components/ui/Misc';
import { EmptyState } from '@/components/ui/States';
import { cn } from '@/lib/cn';
import type { Specialist } from '@/types/api';

import type { SpecialistChoice } from '../bookingState';

export function SpecialistStep({
  specialists,
  selected,
  onSelect,
}: {
  specialists: Specialist[];
  selected: SpecialistChoice;
  onSelect: (choice: SpecialistChoice) => void;
}) {
  if (!specialists.length) {
    return <EmptyState title="No specialist offers this service right now" description="Please choose another service." />;
  }
  const option = (key: string, content: ReactNode, isSelected: boolean, label: string) => (
    <li key={key}>
      <button
        type="button"
        onClick={() => onSelect(key)}
        aria-pressed={isSelected}
        aria-label={label}
        className={cn(
          'flex w-full items-center gap-4 rounded-2xl border p-4 text-left transition-colors',
          isSelected ? 'border-ink bg-gold-soft/60' : 'border-sand bg-white/60 hover:border-stone hover:bg-cream/70',
        )}
      >
        {content}
        {isSelected ? (
          <span className="ml-auto flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ink text-ivory">
            <Icon name="check" size={14} />
          </span>
        ) : null}
      </button>
    </li>
  );

  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {option(
        'any',
        <>
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-cream text-gold-deep ring-1 ring-sand">
            <Icon name="users" size={22} />
          </span>
          <span>
            <span className="block font-display text-[1.3rem] text-ink">Any available specialist</span>
            <span className="text-[13px] text-taupe">Most availability — we match you with a qualified specialist</span>
          </span>
        </>,
        selected === 'any',
        'Any available specialist',
      )}
      {specialists.map((sp) =>
        option(
          sp.id,
          <>
            <Monogram name={sp.display_name} />
            <span>
              <span className="block font-display text-[1.3rem] text-ink">{sp.display_name}</span>
              <span className="text-[13px] text-taupe">{sp.title}</span>
            </span>
          </>,
          selected === sp.id,
          sp.display_name,
        ),
      )}
    </ul>
  );
}
