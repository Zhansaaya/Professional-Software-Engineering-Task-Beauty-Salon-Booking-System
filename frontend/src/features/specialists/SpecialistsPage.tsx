import { SectionHeading } from '@/components/ui/Card';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/States';
import { useServices, useSpecialists } from '@/features/salon/useSalon';

import { SpecialistCard } from './SpecialistCard';

export function SpecialistsPage() {
  const specialists = useSpecialists();
  const services = useServices();

  return (
    <div className="container-page py-14 sm:py-20">
      <SectionHeading
        as="h1"
        eyebrow="The team"
        title="Specialists"
        description="Experienced, unhurried and meticulous. Choose someone you know, or let us match you with whoever is free."
      />
      <div className="mt-12">
        {specialists.isPending ? (
          <LoadingState label="Loading the team…" />
        ) : specialists.isError ? (
          <ErrorState error={specialists.error} onRetry={() => specialists.refetch()} />
        ) : specialists.data.length === 0 ? (
          <EmptyState title="Our team page is being prepared" icon="users" />
        ) : (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {specialists.data.map((sp) => (
              <SpecialistCard key={sp.id} specialist={sp} services={services.data ?? []} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
