import { ButtonLink } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { cn } from '@/lib/cn';
import { formatDuration, formatMoney } from '@/lib/format';
import type { Service } from '@/types/api';

export function ServiceCard({ service, compact = false }: { service: Service; compact?: boolean }) {
  const unavailable = !service.is_bookable;
  return (
    <article
      className={cn(
        'group flex h-full flex-col rounded-2xl border border-sand bg-white/60 p-6 shadow-soft transition-shadow hover:shadow-lift',
        unavailable && 'bg-cream/50 shadow-none hover:shadow-none',
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="eyebrow">{service.category?.name ?? 'Service'}</span>
        {unavailable ? (
          <span className="rounded-full border border-stone px-2.5 py-0.5 text-[11.5px] text-taupe">
            {service.is_active ? 'No specialist available' : 'Currently unavailable'}
          </span>
        ) : null}
      </div>
      <h3 className="mt-3 text-[1.65rem] leading-snug">{service.name}</h3>
      {!compact && service.description ? (
        <p className="mt-2 flex-1 text-[14px] leading-relaxed text-taupe">{service.description}</p>
      ) : (
        <div className="flex-1" />
      )}
      <div className="mt-6 flex items-end justify-between gap-4 border-t border-sand pt-4">
        <div>
          <p className="font-display text-2xl text-ink">{formatMoney(service.price_minor, service.currency)}</p>
          <p className="mt-0.5 flex items-center gap-1.5 text-[13px] text-taupe">
            <Icon name="clock" size={14} /> {formatDuration(service.duration_minutes)}
          </p>
        </div>
        {unavailable ? null : (
          <ButtonLink
            to={`/book?service=${service.id}`}
            variant="secondary"
            size="sm"
            aria-label={`Book ${service.name}`}
          >
            Book
            <Icon name="arrowRight" size={15} />
          </ButtonLink>
        )}
      </div>
    </article>
  );
}
