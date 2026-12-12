import { apiRequest } from './client';
import type {
  Appointment,
  AppointmentStatus,
  AvailableDates,
  BookingCreated,
  BookingRequest,
  BusinessHours,
  Category,
  Closure,
  Contact,
  CustomerHistory,
  CustomerSummary,
  DateKey,
  NotificationRecord,
  Overview,
  Page,
  SalonInfo,
  SalonSettings,
  Service,
  ServiceInput,
  SessionInfo,
  SlotsResponse,
  Specialist,
  SpecialistAdmin,
  SpecialistInput,
  TimeOff,
  User,
  UtcInstant,
  WeeklyInterval,
} from '@/types/api';

const TOKEN_HEADER = 'X-Booking-Token';

export const authApi = {
  me: () => apiRequest<SessionInfo>('/auth/me'),
  login: (email: string, password: string) =>
    apiRequest<SessionInfo>('/auth/login', { method: 'POST', body: { email, password } }),
  register: (data: { email: string; password: string; full_name: string; phone: string | null }) =>
    apiRequest<SessionInfo>('/auth/register', { method: 'POST', body: data }),
  logout: () => apiRequest<{ message: string }>('/auth/logout', { method: 'POST' }),
  updateProfile: (data: { full_name?: string; phone?: string | null }) =>
    apiRequest<User>('/auth/me', { method: 'PATCH', body: data }),
  changePassword: (current_password: string, new_password: string) =>
    apiRequest<SessionInfo>('/auth/password', { method: 'POST', body: { current_password, new_password } }),
};

export const publicApi = {
  salon: () => apiRequest<SalonInfo>('/salon'),
  categories: () => apiRequest<Category[]>('/service-categories'),
  services: (params: { category?: string; include_inactive?: boolean } = {}) =>
    apiRequest<Service[]>('/services', { query: params }),
  specialists: (serviceId?: string) =>
    apiRequest<Specialist[]>('/specialists', { query: { service_id: serviceId } }),
  slots: (serviceId: string, date: DateKey, specialistId: string | null) =>
    apiRequest<SlotsResponse>('/availability/slots', {
      query: { service_id: serviceId, date, specialist_id: specialistId },
    }),
  availableDates: (serviceId: string, start: DateKey, days: number, specialistId: string | null) =>
    apiRequest<AvailableDates>('/availability/dates', {
      query: { service_id: serviceId, start, days, specialist_id: specialistId },
    }),
};

export const bookingApi = {
  create: (data: BookingRequest) => apiRequest<BookingCreated>('/bookings', { method: 'POST', body: data }),
  get: (reference: string, token: string | null) =>
    apiRequest<Appointment>(`/bookings/${encodeURIComponent(reference)}`, {
      headers: token ? { [TOKEN_HEADER]: token } : {},
    }),
  cancel: (reference: string, token: string | null, reason: string) =>
    apiRequest<Appointment>(`/bookings/${encodeURIComponent(reference)}/cancel`, {
      method: 'POST',
      body: { reason },
      headers: token ? { [TOKEN_HEADER]: token } : {},
    }),
  reschedule: (reference: string, token: string | null, startsAt: UtcInstant) =>
    apiRequest<Appointment>(`/bookings/${encodeURIComponent(reference)}/reschedule`, {
      method: 'POST',
      body: { starts_at: startsAt },
      headers: token ? { [TOKEN_HEADER]: token } : {},
    }),
  mine: (scope: 'all' | 'upcoming' | 'past' = 'all') =>
    apiRequest<Appointment[]>('/me/appointments', { query: { scope } }),
};

export const specialistApi = {
  me: () => apiRequest<SpecialistAdmin>('/specialist/me'),
  timeOff: () => apiRequest<TimeOff[]>('/specialist/time-off'),
  appointments: (start: DateKey, days: number) =>
    apiRequest<Appointment[]>('/specialist/appointments', { query: { start, days } }),
  setStatus: (id: string, status: AppointmentStatus, reason = '') =>
    apiRequest<Appointment>(`/specialist/appointments/${id}/status`, {
      method: 'POST',
      body: { status, reason },
    }),
};

export interface AppointmentFilters {
  date_from?: DateKey;
  date_to?: DateKey;
  specialist_id?: string;
  status?: AppointmentStatus | '';
  q?: string;
  page?: number;
  page_size?: number;
}

export const adminApi = {
  overview: () => apiRequest<Overview>('/admin/overview'),
  appointments: (filters: AppointmentFilters) =>
    apiRequest<Page<Appointment>>('/admin/appointments', { query: { ...filters } }),
  calendar: (start: DateKey, end: DateKey, specialistId?: string, status?: string) =>
    apiRequest<Appointment[]>('/admin/calendar', {
      query: { start, end, specialist_id: specialistId, status },
    }),
  appointment: (id: string) => apiRequest<Appointment>(`/admin/appointments/${id}`),
  createAppointment: (data: {
    service_id: string;
    specialist_id: string | null;
    starts_at: UtcInstant;
    contact: Contact;
    notes: string;
    status: 'pending' | 'confirmed';
  }) => apiRequest<Appointment>('/admin/appointments', { method: 'POST', body: data }),
  reschedule: (id: string, startsAt: UtcInstant, specialistId: string | null) =>
    apiRequest<Appointment>(`/admin/appointments/${id}/reschedule`, {
      method: 'POST',
      body: { starts_at: startsAt, specialist_id: specialistId },
    }),
  setStatus: (id: string, status: AppointmentStatus, reason = '', isPaid: boolean | null = null) =>
    apiRequest<Appointment>(`/admin/appointments/${id}/status`, {
      method: 'POST',
      body: { status, reason, is_paid: isPaid },
    }),
  setPaid: (id: string, isPaid: boolean) =>
    apiRequest<Appointment>(`/admin/appointments/${id}/payment`, { method: 'POST', body: { is_paid: isPaid } }),

  categories: () => apiRequest<Category[]>('/admin/service-categories'),
  createCategory: (data: { slug: string; name: string; sort_order: number }) =>
    apiRequest<Category>('/admin/service-categories', { method: 'POST', body: data }),
  services: (params: { q?: string; page?: number; page_size?: number } = {}) =>
    apiRequest<Page<Service>>('/admin/services', { query: params }),
  createService: (data: ServiceInput) => apiRequest<Service>('/admin/services', { method: 'POST', body: data }),
  updateService: (id: string, data: Partial<ServiceInput>) =>
    apiRequest<Service>(`/admin/services/${id}`, { method: 'PATCH', body: data }),

  specialists: () => apiRequest<SpecialistAdmin[]>('/admin/specialists'),
  createSpecialist: (data: SpecialistInput) =>
    apiRequest<SpecialistAdmin>('/admin/specialists', { method: 'POST', body: data }),
  updateSpecialist: (id: string, data: Partial<SpecialistInput>) =>
    apiRequest<SpecialistAdmin>(`/admin/specialists/${id}`, { method: 'PATCH', body: data }),
  setSpecialistServices: (id: string, serviceIds: string[]) =>
    apiRequest<SpecialistAdmin>(`/admin/specialists/${id}/services`, {
      method: 'PUT',
      body: { service_ids: serviceIds },
    }),
  setSchedule: (id: string, workingHours: WeeklyInterval[], breaks: WeeklyInterval[]) =>
    apiRequest<SpecialistAdmin>(`/admin/specialists/${id}/schedule`, {
      method: 'PUT',
      body: { working_hours: workingHours, breaks },
    }),
  timeOff: (id: string) => apiRequest<TimeOff[]>(`/admin/specialists/${id}/time-off`),
  addTimeOff: (id: string, data: { starts_at: UtcInstant; ends_at: UtcInstant; reason: string }) =>
    apiRequest<TimeOff>(`/admin/specialists/${id}/time-off`, { method: 'POST', body: data }),
  deleteTimeOff: (id: string, timeOffId: string) =>
    apiRequest<void>(`/admin/specialists/${id}/time-off/${timeOffId}`, { method: 'DELETE' }),
  createSpecialistAccount: (id: string, data: { email: string; password: string }) =>
    apiRequest<SpecialistAdmin>(`/admin/specialists/${id}/account`, { method: 'POST', body: data }),

  customers: (params: { q?: string; page?: number; page_size?: number }) =>
    apiRequest<Page<CustomerSummary>>('/admin/customers', { query: params }),
  customerHistory: (email: string) =>
    apiRequest<CustomerHistory>('/admin/customers/history', { query: { email } }),

  settings: () => apiRequest<SalonSettings>('/admin/settings'),
  updateSettings: (data: SalonSettings) =>
    apiRequest<SalonSettings>('/admin/settings', { method: 'PUT', body: data }),
  businessHours: () => apiRequest<BusinessHours[]>('/admin/business-hours'),
  updateBusinessHours: (data: BusinessHours[]) =>
    apiRequest<BusinessHours[]>('/admin/business-hours', { method: 'PUT', body: data }),
  closures: () => apiRequest<Closure[]>('/admin/closures'),
  addClosure: (data: { date: DateKey; reason: string }) =>
    apiRequest<Closure>('/admin/closures', { method: 'POST', body: data }),
  deleteClosure: (id: string) => apiRequest<void>(`/admin/closures/${id}`, { method: 'DELETE' }),

  notifications: (params: { status?: string; page?: number }) =>
    apiRequest<Page<NotificationRecord>>('/admin/notifications', { query: params }),
  retryNotification: (id: string) =>
    apiRequest<NotificationRecord>(`/admin/notifications/${id}/retry`, { method: 'POST' }),
};
