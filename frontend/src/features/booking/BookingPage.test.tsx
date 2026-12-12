import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  mockApi,
  notSignedIn,
  renderRoute,
  salonFixture,
  serviceFixture,
  specialistFixture,
  todayKey,
} from '@/test/utils';
import type { Appointment } from '@/types/api';

const today = todayKey('UTC');
const slotStart = `${today}T15:00:00Z`;

function appointment(overrides: Partial<Appointment> = {}): Appointment {
  return {
    id: 'appt-1',
    reference: 'BK-7K2QM9XD',
    status: 'pending',
    service_id: 'svc-1',
    service_name: 'Precision haircut',
    specialist_id: 'sp-1',
    specialist_name: 'Anna K.',
    starts_at: slotStart,
    ends_at: `${today}T16:00:00Z`,
    duration_minutes: 60,
    price_minor: 1_200_000,
    currency: 'KZT',
    timezone: 'UTC',
    notes: '',
    contact_name: 'Dana Example',
    contact_email: 'dana@example.com',
    contact_phone: '+7 700 111 2233',
    is_paid: false,
    cancelled_at: null,
    cancellation_reason: '',
    change_deadline: `${today}T00:00:00Z`,
    can_change: false,
    created_at: `${today}T08:00:00Z`,
    ...overrides,
  };
}

function baseHandlers(bookingResponse: { status: number; body: unknown }) {
  return {
    'GET /auth/me': notSignedIn,
    'GET /salon': { body: salonFixture },
    'GET /services': { body: [serviceFixture] },
    'GET /specialists': { body: [specialistFixture] },
    'GET /availability/dates': { body: { timezone: 'UTC', dates: [today] } },
    'GET /availability/slots': {
      body: {
        date: today,
        timezone: 'UTC',
        service_id: 'svc-1',
        duration_minutes: 60,
        slots: [{ starts_at: slotStart, local_time: '15:00', specialist_ids: ['sp-1'] }],
      },
    },
    'POST /bookings': bookingResponse,
  };
}

async function walkToReview(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: /precision haircut/i }));
  await user.click(await screen.findByRole('button', { name: /any available specialist/i }));

  const dayNumber = String(Number(today.slice(8)));
  const findDay = () =>
    within(screen.getByRole('grid'))
      .getAllByRole('button')
      .find((b) => b.textContent === dayNumber);
  await waitFor(() => expect(findDay()).toBeEnabled());
  await user.click(findDay()!);

  await user.click(await screen.findByRole('button', { name: '15:00' }));
  await user.type(screen.getByLabelText(/full name/i), 'Dana Example');
  await user.type(screen.getByLabelText(/^email/i), 'dana@example.com');
  await user.type(screen.getByLabelText(/^phone/i), '+7 700 111 2233');
  await user.click(screen.getByRole('button', { name: /review booking/i }));
  await screen.findByRole('heading', { name: /review and confirm/i });
}

describe('booking flow', () => {
  it('books a visit end-to-end and shows the reference', async () => {
    const user = userEvent.setup();
    const { calls } = mockApi(
      baseHandlers({
        status: 201,
        body: { appointment: appointment(), manage_token: 't'.repeat(43), manage_url: 'http://x/manage' },
      }),
    );
    renderRoute('/book');
    await walkToReview(user);

    expect(screen.getByText(/any available specialist \(assigned/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /confirm booking/i }));

    expect(await screen.findByTestId('booking-reference')).toHaveTextContent('BK-7K2QM9XD');
    const post = calls.find((c) => c.method === 'POST' && c.path === '/bookings');
    // The client sends only identifiers, time and contact details — never price or duration.
    expect(post?.body).toEqual({
      service_id: 'svc-1',
      specialist_id: null,
      starts_at: slotStart,
      contact: { name: 'Dana Example', email: 'dana@example.com', phone: '+7 700 111 2233' },
      notes: '',
    });
    expect(calls.filter((c) => c.method === 'POST').length).toBe(1);
  });

  it('returns to time selection when the slot was taken meanwhile', async () => {
    const user = userEvent.setup();
    mockApi(
      baseHandlers({
        status: 409,
        body: { error: { code: 'slot_unavailable', message: 'The selected time is no longer available.', details: null } },
      }),
    );
    renderRoute('/book');
    await walkToReview(user);
    await user.click(screen.getByRole('button', { name: /confirm booking/i }));

    expect(await screen.findByRole('heading', { name: /pick a time/i })).toBeInTheDocument();
    expect(screen.getByText(/just booked by someone else/i)).toBeInTheDocument();
  });

  it('validates contact details before review', async () => {
    const user = userEvent.setup();
    mockApi(baseHandlers({ status: 201, body: {} }));
    renderRoute('/book');
    await user.click(await screen.findByRole('button', { name: /precision haircut/i }));
    await user.click(await screen.findByRole('button', { name: /any available specialist/i }));
    const dayNumber = String(Number(today.slice(8)));
    await waitFor(() =>
      expect(within(screen.getByRole('grid')).getAllByRole('button').find((b) => b.textContent === dayNumber)).toBeEnabled(),
    );
    await user.click(within(screen.getByRole('grid')).getAllByRole('button').find((b) => b.textContent === dayNumber)!);
    await user.click(await screen.findByRole('button', { name: '15:00' }));

    await user.click(screen.getByRole('button', { name: /review booking/i }));
    expect(await screen.findByText('Please enter your name')).toBeInTheDocument();
    expect(screen.getByText('Please enter your email')).toBeInTheDocument();
    await user.type(screen.getByLabelText(/^email/i), 'not-an-email');
    await user.click(screen.getByRole('button', { name: /review booking/i }));
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /review and confirm/i })).not.toBeInTheDocument();
  });

  it('shows an error state when services cannot be loaded', async () => {
    mockApi({
      'GET /auth/me': notSignedIn,
      'GET /salon': { body: salonFixture },
      'GET /services': { status: 500, body: { error: { code: 'internal_error', message: 'Something went wrong.', details: null } } },
      'GET /specialists': { body: [] },
    });
    renderRoute('/book');
    expect(await screen.findByText(/we could not load this/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
  });
});
