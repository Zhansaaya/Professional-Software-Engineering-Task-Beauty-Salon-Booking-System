import { useQuery } from '@tanstack/react-query';

import { publicApi } from '@/api/endpoints';

export const salonQueryKey = ['public', 'salon'] as const;

export function useSalon() {
  return useQuery({ queryKey: salonQueryKey, queryFn: publicApi.salon, staleTime: 10 * 60_000 });
}

export function useServices(includeInactive = false) {
  return useQuery({
    queryKey: ['public', 'services', { includeInactive }],
    queryFn: () => publicApi.services({ include_inactive: includeInactive }),
    staleTime: 5 * 60_000,
  });
}

export function useCategories() {
  return useQuery({ queryKey: ['public', 'categories'], queryFn: publicApi.categories, staleTime: 10 * 60_000 });
}

export function useSpecialists(serviceId?: string) {
  return useQuery({
    queryKey: ['public', 'specialists', serviceId ?? 'all'],
    queryFn: () => publicApi.specialists(serviceId),
    staleTime: 5 * 60_000,
  });
}
