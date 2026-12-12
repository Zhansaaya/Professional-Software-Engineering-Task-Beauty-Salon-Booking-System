import type { ReactNode } from 'react';

import { errorMessage } from '@/api/client';
import { cn } from '@/lib/cn';

import { Button } from './Button';
import { Icon, type IconName } from './Icon';
import { Spinner } from './Spinner';

export function LoadingState({ label = 'Loading…', className }: { label?: string; className?: string }) {
  return (
    <div className={cn('flex items-center justify-center gap-3 py-16 text-taupe', className)} role="status">
      <Spinner />
      <span>{label}</span>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  icon = 'sparkle',
  action,
  className,
}: {
  title: string;
  description?: ReactNode;
  icon?: IconName;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center rounded-2xl border border-dashed border-stone px-6 py-14 text-center',
        className,
      )}
    >
      <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-cream text-gold-deep">
        <Icon name={icon} size={22} />
      </span>
      <p className="font-display text-2xl text-ink">{title}</p>
      {description ? <div className="mt-2 max-w-md text-sm text-taupe">{description}</div> : null}
      {action ? <div className="mt-6">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  error,
  title = 'We could not load this',
  onRetry,
  className,
}: {
  error: unknown;
  title?: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div role="alert" className={cn('rounded-2xl border border-danger/30 bg-danger/5 px-6 py-8 text-center', className)}>
      <span className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-danger/10 text-danger">
        <Icon name="alert" size={20} />
      </span>
      <p className="font-display text-xl text-ink">{title}</p>
      <p className="mt-1 text-sm text-taupe">{errorMessage(error)}</p>
      {onRetry ? (
        <Button variant="secondary" size="sm" className="mt-5" onClick={onRetry} icon={<Icon name="refresh" size={16} />}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}

export function InlineAlert({
  tone = 'info',
  children,
  className,
}: {
  tone?: 'info' | 'error' | 'success' | 'warning';
  children: ReactNode;
  className?: string;
}) {
  const styles = {
    info: 'border-sand bg-cream text-charcoal',
    error: 'border-danger/30 bg-danger/5 text-danger',
    success: 'border-success/30 bg-success/5 text-success',
    warning: 'border-[#E6D3A8] bg-[#FBF3E2] text-[#6B4600]',
  }[tone];
  const icon: IconName = tone === 'success' ? 'check' : tone === 'info' ? 'info' : 'alert';
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn('flex items-start gap-3 rounded-xl border px-4 py-3 text-sm', styles, className)}
    >
      <Icon name={icon} size={18} className="mt-0.5 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
