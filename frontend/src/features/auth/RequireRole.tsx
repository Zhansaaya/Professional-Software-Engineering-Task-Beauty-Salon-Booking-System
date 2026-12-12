import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';

import { ButtonLink } from '@/components/ui/Button';
import { EmptyState, LoadingState } from '@/components/ui/States';
import type { Role } from '@/types/api';

import { homePathFor, useAuth } from './AuthContext';

/**
 * Client-side route guard for navigation only. Every protected API endpoint enforces
 * authorisation on the server; this component merely avoids showing unusable screens.
 */
export function RequireRole({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) return <LoadingState label="Checking your session…" />;
  if (!user) {
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  }
  if (!roles.includes(user.role)) {
    return (
      <div className="container-page py-20">
        <EmptyState
          icon="alert"
          title="This area is not available for your account"
          description="You are signed in, but your role does not have access to this page."
          action={<ButtonLink to={homePathFor(user.role)}>Go to my dashboard</ButtonLink>}
        />
      </div>
    );
  }
  return <>{children}</>;
}
