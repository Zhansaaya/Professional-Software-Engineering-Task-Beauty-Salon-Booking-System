import { useMutation, useQueryClient } from '@tanstack/react-query';

import { bookingApi } from '@/api/endpoints';
import { useToast } from '@/components/ui/Toast';
import type { Appointment } from '@/types/api';

/** Cancel / reschedule for a customer, via management token or the signed-in session. */
export function useManageAppointment(reference: string, token: string | null, onUpdated: (a: Appointment) => void) {
  const queryClient = useQueryClient();
  const { notify } = useToast();

  const refresh = (appointment: Appointment) => {
    onUpdated(appointment);
    void queryClient.invalidateQueries({ queryKey: ['me'] });
    void queryClient.invalidateQueries({ queryKey: ['public', 'slots'] });
    void queryClient.invalidateQueries({ queryKey: ['public', 'available-dates'] });
  };

  const cancel = useMutation({
    mutationFn: (reason: string) => bookingApi.cancel(reference, token, reason),
    onSuccess: (a) => {
      refresh(a);
      notify('Your appointment has been cancelled.');
    },
  });

  const reschedule = useMutation({
    mutationFn: (startsAt: string) => bookingApi.reschedule(reference, token, startsAt),
    onSuccess: (a) => {
      refresh(a);
      notify('Your appointment has been moved.');
    },
  });

  return { cancel, reschedule };
}
