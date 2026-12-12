import { cn } from '@/lib/cn';

import { STEPS, type StepIndex } from './bookingState';

export function Stepper({
  current,
  reachable,
  onSelect,
}: {
  current: StepIndex;
  reachable: StepIndex;
  onSelect: (step: StepIndex) => void;
}) {
  return (
    <nav aria-label="Booking progress">
      <ol className="flex gap-1.5 overflow-x-auto pb-1 sm:gap-2">
        {STEPS.map((label, index) => {
          const i = index as StepIndex;
          const done = i < current;
          const active = i === current;
          const enabled = i <= reachable && !active;
          return (
            <li key={label} className="min-w-[88px] flex-1">
              <button
                type="button"
                disabled={!enabled}
                onClick={() => onSelect(i)}
                aria-current={active ? 'step' : undefined}
                className={cn(
                  'w-full border-t-2 pt-2.5 text-left text-[12.5px] transition-colors disabled:cursor-default',
                  active ? 'border-ink text-ink' : done ? 'border-gold text-charcoal hover:text-ink' : 'border-sand text-taupe',
                )}
              >
                <span className="block font-medium tabular-nums">{String(i + 1).padStart(2, '0')}</span>
                <span>{label}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
