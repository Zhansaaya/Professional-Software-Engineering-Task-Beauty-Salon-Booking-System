import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';

import { SectionHeading } from '@/components/ui/Card';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/States';
import { useCategories, useServices } from '@/features/salon/useSalon';
import { cn } from '@/lib/cn';

import { ServiceCard } from './ServiceCard';

export function ServicesPage() {
  const [params, setParams] = useSearchParams();
  const category = params.get('category') ?? '';
  const services = useServices(true);
  const categories = useCategories();

  const visible = useMemo(() => {
    const all = services.data ?? [];
    const filtered = category ? all.filter((s) => s.category?.slug === category) : all;
    // Bookable services first, then those temporarily unavailable.
    return [...filtered].sort((a, b) => Number(b.is_bookable) - Number(a.is_bookable));
  }, [services.data, category]);

  const chip = (slug: string, label: string) => (
    <button
      key={slug || 'all'}
      type="button"
      onClick={() => setParams(slug ? { category: slug } : {})}
      aria-pressed={category === slug}
      className={cn(
        'rounded-full border px-4 py-2 text-[13.5px] transition-colors',
        category === slug ? 'border-ink bg-ink text-ivory' : 'border-sand text-charcoal hover:border-stone hover:bg-cream',
      )}
    >
      {label}
    </button>
  );

  return (
    <div className="container-page py-14 sm:py-20">
      <SectionHeading
        as="h1"
        eyebrow="Menu"
        title="Services"
        description="Transparent prices and realistic timings. Every appointment includes a consultation."
      />
      <div className="mt-10 flex flex-wrap gap-2" role="group" aria-label="Filter by category">
        {chip('', 'All')}
        {categories.data?.map((c) => chip(c.slug, c.name))}
      </div>
      <div className="mt-10">
        {services.isPending ? (
          <LoadingState label="Loading services…" />
        ) : services.isError ? (
          <ErrorState error={services.error} onRetry={() => services.refetch()} />
        ) : visible.length === 0 ? (
          <EmptyState title="No services in this category yet" description="Try another category or check back soon." />
        ) : (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {visible.map((s) => (
              <ServiceCard key={s.id} service={s} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
