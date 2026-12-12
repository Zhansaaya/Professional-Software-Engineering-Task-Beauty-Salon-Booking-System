import { Link } from 'react-router-dom';

import { cn } from '@/lib/cn';

export function Logo({ name, className }: { name: string; className?: string }) {
  const clean = name.replace(/\s*\(demo\)\s*$/i, '');
  return (
    <Link to="/" className={cn('group inline-flex items-center gap-3', className)} aria-label={`${clean} — home`}>
      <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
        <path d="M9 25V12.5a7 7 0 0 1 14 0V25" fill="none" stroke="rgb(var(--c-gold))" strokeWidth="1.6" />
        <path d="M12.5 25v-11a3.5 3.5 0 0 1 7 0v11" fill="none" stroke="rgb(var(--c-ink))" strokeWidth="1.2" />
        <circle cx="16" cy="9.5" r="1.1" fill="rgb(var(--c-gold))" />
      </svg>
      <span className="font-display text-[1.45rem] leading-none tracking-tight text-ink">{clean}</span>
    </Link>
  );
}
