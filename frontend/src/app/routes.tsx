import type { RouteObject } from 'react-router-dom';

import { DashboardLayout, type DashboardNavItem } from '@/components/layout/DashboardLayout';
import { PublicLayout } from '@/components/layout/PublicLayout';
import { AdminAppointmentsPage } from '@/features/admin/AdminAppointmentsPage';
import { AdminCalendarPage } from '@/features/admin/AdminCalendarPage';
import { AdminCustomersPage } from '@/features/admin/AdminCustomersPage';
import { AdminNotificationsPage } from '@/features/admin/AdminNotificationsPage';
import { AdminOverviewPage } from '@/features/admin/AdminOverviewPage';
import { AdminServicesPage } from '@/features/admin/AdminServicesPage';
import { AdminSettingsPage } from '@/features/admin/AdminSettingsPage';
import { AdminSpecialistsPage } from '@/features/admin/AdminSpecialistsPage';
import { LoginPage } from '@/features/auth/LoginPage';
import { RegisterPage } from '@/features/auth/RegisterPage';
import { RequireRole } from '@/features/auth/RequireRole';
import { BookingPage } from '@/features/booking/BookingPage';
import { AccountPage } from '@/features/customer/AccountPage';
import { ManageBookingPage } from '@/features/customer/ManageBookingPage';
import { HomePage } from '@/features/home/HomePage';
import { ServicesPage } from '@/features/services/ServicesPage';
import { SpecialistSchedulePage } from '@/features/specialist-dashboard/SpecialistSchedulePage';
import { SpecialistsPage } from '@/features/specialists/SpecialistsPage';
import { NotFoundPage } from '@/routes/NotFoundPage';

export const ADMIN_NAV: DashboardNavItem[] = [
  { to: '/admin', label: 'Overview', icon: 'chart', end: true },
  { to: '/admin/calendar', label: 'Calendar', icon: 'calendar' },
  { to: '/admin/appointments', label: 'Appointments', icon: 'list' },
  { to: '/admin/services', label: 'Services', icon: 'scissors' },
  { to: '/admin/specialists', label: 'Specialists', icon: 'users' },
  { to: '/admin/customers', label: 'Customers', icon: 'user' },
  { to: '/admin/notifications', label: 'Notifications', icon: 'bell' },
  { to: '/admin/settings', label: 'Settings', icon: 'settings' },
];

export const SPECIALIST_NAV: DashboardNavItem[] = [{ to: '/specialist', label: 'My schedule', icon: 'calendar', end: true }];

export const routes: RouteObject[] = [
  {
    element: <PublicLayout />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'services', element: <ServicesPage /> },
      { path: 'specialists', element: <SpecialistsPage /> },
      { path: 'book', element: <BookingPage /> },
      { path: 'manage/:reference', element: <ManageBookingPage /> },
      { path: 'login', element: <LoginPage /> },
      { path: 'register', element: <RegisterPage /> },
      {
        path: 'account',
        element: (
          <RequireRole roles={['customer']}>
            <AccountPage />
          </RequireRole>
        ),
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  {
    path: 'admin',
    element: (
      <RequireRole roles={['admin']}>
        <DashboardLayout title="Salon admin" nav={ADMIN_NAV} />
      </RequireRole>
    ),
    children: [
      { index: true, element: <AdminOverviewPage /> },
      { path: 'calendar', element: <AdminCalendarPage /> },
      { path: 'appointments', element: <AdminAppointmentsPage /> },
      { path: 'services', element: <AdminServicesPage /> },
      { path: 'specialists', element: <AdminSpecialistsPage /> },
      { path: 'customers', element: <AdminCustomersPage /> },
      { path: 'notifications', element: <AdminNotificationsPage /> },
      { path: 'settings', element: <AdminSettingsPage /> },
    ],
  },
  {
    path: 'specialist',
    element: (
      <RequireRole roles={['specialist']}>
        <DashboardLayout title="Specialist" nav={SPECIALIST_NAV} />
      </RequireRole>
    ),
    children: [{ index: true, element: <SpecialistSchedulePage /> }],
  },
];
