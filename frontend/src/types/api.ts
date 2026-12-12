/** Types mirroring the backend's Pydantic schemas (see backend/app/schemas). */

export type Role = 'customer' | 'specialist' | 'admin';
export type AppointmentStatus = 'pending' | 'confirmed' | 'completed' | 'cancelled' | 'no_show';

/** ISO-8601 instant in UTC, e.g. "2030-01-01T05:00:00Z". */
export type UtcInstant = string;
/** Salon-local calendar date, "YYYY-MM-DD". */
export type DateKey = string;
/** Wall-clock time "HH:MM:SS" or "HH:MM". */
export type WallTime = string;

export interface User {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  role: Role;
  specialist_id: string | null;
}

export interface SessionInfo {
  user: User;
  csrf_token: string;
}

export interface BusinessHours {
  weekday: number;
  is_closed: boolean;
  open_time: WallTime | null;
  close_time: WallTime | null;
}

export interface SalonInfo {
  salon_name: string;
  tagline: string;
  phone: string;
  email: string;
  address: string;
  timezone: string;
  currency: string;
  slot_interval_minutes: number;
  cancellation_deadline_hours: number;
  allow_guest_booking: boolean;
  max_booking_days_ahead: number;
  business_hours: BusinessHours[];
  closures: DateKey[];
}

export interface Category {
  id: string;
  slug: string;
  name: string;
  sort_order: number;
}

export interface Service {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: Category | null;
  price_minor: number;
  currency: string;
  duration_minutes: number;
  buffer_minutes: number;
  is_active: boolean;
  is_bookable: boolean;
  specialist_ids: string[];
}

export interface WeeklyInterval {
  weekday: number;
  start_time: WallTime;
  end_time: WallTime;
}

export interface Specialist {
  id: string;
  slug: string;
  display_name: string;
  title: string;
  bio: string;
  service_ids: string[];
  working_hours: WeeklyInterval[];
}

export interface SpecialistAdmin extends Specialist {
  is_active: boolean;
  sort_order: number;
  breaks: WeeklyInterval[];
  account_email: string | null;
}

export interface TimeOff {
  id: string;
  starts_at: UtcInstant;
  ends_at: UtcInstant;
  reason: string;
}

export interface Slot {
  starts_at: UtcInstant;
  local_time: string;
  specialist_ids: string[];
}

export interface SlotsResponse {
  date: DateKey;
  timezone: string;
  service_id: string;
  duration_minutes: number;
  slots: Slot[];
}

export interface AvailableDates {
  timezone: string;
  dates: DateKey[];
}

export interface Appointment {
  id: string;
  reference: string;
  status: AppointmentStatus;
  service_id: string;
  service_name: string;
  specialist_id: string;
  specialist_name: string;
  starts_at: UtcInstant;
  ends_at: UtcInstant;
  duration_minutes: number;
  price_minor: number;
  currency: string;
  timezone: string;
  notes: string;
  contact_name: string;
  contact_email: string;
  contact_phone: string;
  is_paid: boolean;
  cancelled_at: UtcInstant | null;
  cancellation_reason: string;
  change_deadline: UtcInstant;
  can_change: boolean;
  created_at: UtcInstant;
}

export interface Contact {
  name: string;
  email: string;
  phone: string;
}

export interface BookingRequest {
  service_id: string;
  specialist_id: string | null;
  starts_at: UtcInstant;
  contact: Contact | null;
  notes: string;
}

export interface BookingCreated {
  appointment: Appointment;
  manage_token: string;
  manage_url: string;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

export interface OverviewAppointment {
  id: string;
  reference: string;
  starts_at: UtcInstant;
  service_name: string;
  specialist_name: string;
  contact_name: string;
  status: AppointmentStatus;
}

export interface Overview {
  timezone: string;
  currency: string;
  period_label: string;
  today_appointments: number;
  upcoming_appointments: number;
  completed_visits: number;
  cancelled_appointments: number;
  no_shows: number;
  revenue_paid_minor: number;
  revenue_unpaid_completed_minor: number;
  pending_confirmation: number;
  awaiting_outcome: number;
  failed_notifications: number;
  next_appointments: OverviewAppointment[];
}

export interface SalonSettings {
  salon_name: string;
  tagline: string;
  phone: string;
  email: string;
  address: string;
  timezone: string;
  currency: string;
  slot_interval_minutes: number;
  min_booking_notice_minutes: number;
  max_booking_days_ahead: number;
  cancellation_deadline_hours: number;
  allow_guest_booking: boolean;
  auto_confirm_bookings: boolean;
}

export interface Closure {
  id: string;
  date: DateKey;
  reason: string;
}

export interface CustomerSummary {
  email: string;
  name: string;
  phone: string;
  is_registered: boolean;
  visits: number;
  completed_visits: number;
  last_visit_at: UtcInstant | null;
  next_visit_at: UtcInstant | null;
}

export interface CustomerHistory {
  customer: CustomerSummary;
  appointments: Appointment[];
}

export interface NotificationRecord {
  id: string;
  appointment_id: string | null;
  kind: string;
  recipient: string;
  subject: string;
  status: 'pending' | 'sent' | 'failed';
  attempts: number;
  last_error: string;
  next_attempt_at: UtcInstant;
  sent_at: UtcInstant | null;
  created_at: UtcInstant;
}

export interface ServiceInput {
  slug: string;
  name: string;
  description: string;
  category_id: string | null;
  price_minor: number;
  duration_minutes: number;
  buffer_minutes: number;
  is_active: boolean;
  sort_order: number;
}

export interface SpecialistInput {
  slug: string;
  display_name: string;
  title: string;
  bio: string;
  is_active: boolean;
  sort_order: number;
}

export interface ApiErrorBody {
  error: { code: string; message: string; details: unknown };
}
