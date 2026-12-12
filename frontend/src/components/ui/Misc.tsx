import { cn } from '@/lib/cn';
import { initials } from '@/lib/format';

import { Button } from './Button';
import { Icon } from './Icon';

const MONOGRAM_TONES = ['bg-[#EADFCB]', 'bg-[#E4E0D6]', 'bg-[#EFE3D8]', 'bg-[#E2E3DA]'];

/** Local, image-free avatar: initials on a warm tone derived from the name. */
export function Monogram({ name, size = 56, className }: { name: string; size?: number; className?: string }) {
  const tone = MONOGRAM_TONES[[...name].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % MONOGRAM_TONES.length];
  return (
    <span
      aria-hidden="true"
      className={cn('flex shrink-0 items-center justify-center rounded-full font-display text-ink ring-1 ring-sand', tone, className)}
      style={{ width: size, height: size, fontSize: size * 0.38 }}
    >
      {initials(name)}
    </span>
  );
}

export function Pagination({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <nav className="flex items-center justify-between gap-4 pt-4 text-sm text-taupe" aria-label="Pagination">
      <span>
        Page {page} of {pages} · {total} total
      </span>
      <div className="flex gap-2">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => onPage(page - 1)}
          disabled={page <= 1}
          icon={<Icon name="chevronLeft" size={16} />}
        >
          Previous
        </Button>
        <Button variant="secondary" size="sm" onClick={() => onPage(page + 1)} disabled={page >= pages}>
          Next
          <Icon name="chevronRight" size={16} />
        </Button>
      </div>
    </nav>
  );
}

export function DemoBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border border-gold/50 bg-gold-soft px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-gold-deep',
        className,
      )}
    >
      Demo data
    </span>
  );
}
