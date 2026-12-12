import { ButtonLink } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/States';

export function NotFoundPage() {
  return (
    <div className="container-page py-24">
      <EmptyState
        icon="search"
        title="This page does not exist"
        description="The link may be outdated. You can start a new booking or return home."
        action={
          <div className="flex gap-3">
            <ButtonLink to="/">Home</ButtonLink>
            <ButtonLink to="/book" variant="secondary">
              Book a visit
            </ButtonLink>
          </div>
        }
      />
    </div>
  );
}
