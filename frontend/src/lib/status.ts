import type { AppointmentStatus, Role } from '@/types/api';

/**
 * Mirror of backend/app/domain/status.py, used only to decide which buttons to show.
 * The backend re-validates every transition.
 */
const TRANSITIONS: Record<AppointmentStatus, AppointmentStatus[]> = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['completed', 'no_show', 'cancelled'],
  completed: [],
  cancelled: [],
  no_show: [],
};

const ROLE_TARGETS: Record<Role, AppointmentStatus[]> = {
  admin: ['confirmed', 'completed', 'cancelled', 'no_show'],
  specialist: ['confirmed', 'completed', 'no_show'],
  customer: ['cancelled'],
};

export function allowedTransitions(
  status: AppointmentStatus,
  role: Role,
  startsAt: string,
  now: number = Date.now(),
): AppointmentStatus[] {
  const started = Date.parse(startsAt) <= now;
  return TRANSITIONS[status].filter(
    (target) => ROLE_TARGETS[role].includes(target) && (started || (target !== 'completed' && target !== 'no_show')),
  );
}

export const ACTION_LABELS: Record<AppointmentStatus, string> = {
  pending: 'Mark pending',
  confirmed: 'Confirm',
  completed: 'Mark completed',
  cancelled: 'Cancel',
  no_show: 'Mark no-show',
};
