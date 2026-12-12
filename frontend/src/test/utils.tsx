import { render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { vi } from 'vitest';

import { AppProviders, createQueryClient } from '@/app/App';
import { routes } from '@/app/routes';
import type { SalonInfo, Service, Specialist } from '@/types/api';

export interface MockResponse {
  status?: number;
  body?: unknown;
}

export type Handler = (request: { method: string; path: string; query: URLSearchParams; body: unknown }) => MockResponse;

/**
 * Replace fetch with a router keyed by "METHOD /path" (path relative to /api/v1, no query).
 * Unmatched requests fail loudly so tests never silently hit missing mocks.
 */
export function mockApi(handlers: Record<string, Handler | MockResponse>) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost');
    const method = (init?.method ?? 'GET').toUpperCase();
    const path = url.pathname.replace(/^\/api\/v1/, '');
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, body });
    const entry = handlers[`${method} ${path}`];
    if (!entry) {
      return new Response(JSON.stringify({ error: { code: 'unmocked', message: `Unmocked ${method} ${path}`, details: null } }), {
        status: 599,
      });
    }
    const result = typeof entry === 'function' ? entry({ method, path, query: url.searchParams, body }) : entry;
    return new Response(result.body === undefined ? null : JSON.stringify(result.body), {
      status: result.status ?? 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock };
}

export function renderRoute(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const client = createQueryClient();
  client.setDefaultOptions({ queries: { retry: false, refetchOnWindowFocus: false }, mutations: { retry: false } });
  return { router, ...render(<AppProviders client={client}><RouterProvider router={router} /></AppProviders>) };
}

export const notSignedIn: MockResponse = {
  status: 401,
  body: { error: { code: 'not_authenticated', message: 'Not signed in.', details: null } },
};

export function todayKey(timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

export const salonFixture: SalonInfo = {
  salon_name: 'Test Salon',
  tagline: 'Calm and precise',
  phone: '+7 700 000 0000',
  email: 'hello@example.com',
  address: '1 Test Street, Almaty',
  timezone: 'UTC',
  currency: 'KZT',
  slot_interval_minutes: 30,
  cancellation_deadline_hours: 24,
  allow_guest_booking: true,
  max_booking_days_ahead: 60,
  business_hours: Array.from({ length: 7 }, (_, weekday) => ({
    weekday,
    is_closed: false,
    open_time: '10:00:00',
    close_time: '20:00:00',
  })),
  closures: [],
};

export const serviceFixture: Service = {
  id: 'svc-1',
  slug: 'cut',
  name: 'Precision haircut',
  description: 'Cut and finish',
  category: { id: 'cat-1', slug: 'hair', name: 'Hair', sort_order: 1 },
  price_minor: 1_200_000,
  currency: 'KZT',
  duration_minutes: 60,
  buffer_minutes: 0,
  is_active: true,
  is_bookable: true,
  specialist_ids: ['sp-1'],
};

export const specialistFixture: Specialist = {
  id: 'sp-1',
  slug: 'anna',
  display_name: 'Anna K.',
  title: 'Stylist',
  bio: 'Calm hands.',
  service_ids: ['svc-1'],
  working_hours: [{ weekday: 0, start_time: '10:00:00', end_time: '18:00:00' }],
};
