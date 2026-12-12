import type { HTMLAttributes, ReactNode } from 'react';

import { cn } from '@/lib/cn';

export function Card({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-2xl border border-sand bg-white/60 shadow-soft', className)} {...rest} />;
}

export function SectionHeading({
  eyebrow,
  title,
  description,
  action,
  as: Tag = 'h2',
  className,
}: {
  eyebrow?: string;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  as?: 'h1' | 'h2' | 'h3';
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between', className)}>
      <div className="max-w-2xl space-y-2">
        {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
        <Tag className={Tag === 'h1' ? 'text-4xl sm:text-5xl' : 'text-3xl sm:text-[2.5rem] leading-tight'}>
          {title}
        </Tag>
        {description ? <div className="text-taupe">{description}</div> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function StatTile({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <Card className="p-5">
      <p className="text-[12px] font-medium uppercase tracking-wider text-taupe">{label}</p>
      <p className="mt-2 font-display text-[2.1rem] leading-none text-ink">{value}</p>
      {hint ? <p className="mt-2 text-[12.5px] text-taupe">{hint}</p> : null}
    </Card>
  );
}
