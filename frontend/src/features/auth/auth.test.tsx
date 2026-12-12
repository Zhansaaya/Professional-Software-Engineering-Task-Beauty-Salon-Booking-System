import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { mockApi, notSignedIn, renderRoute, salonFixture } from '@/test/utils';
import type { SessionInfo } from '@/types/api';

const customer: SessionInfo = {
  user: { id: 'u1', email: 'c@example.com', full_name: 'Cara Client', phone: null, role: 'customer', specialist_id: null },
  csrf_token: 'csrf',
};

describe('authentication and role-based navigation', () => {
  it('validates the login form and shows server errors', async () => {
    const user = userEvent.setup();
    mockApi({
      'GET /auth/me': notSignedIn,
      'GET /salon': { body: salonFixture },
      'POST /auth/login': {
        status: 401,
        body: { error: { code: 'invalid_credentials', message: 'Invalid email or password.', details: null } },
      },
    });
    renderRoute('/login');
    await user.click(await screen.findByRole('button', { name: /^sign in$/i }));
    expect(await screen.findByText('Enter your email')).toBeInTheDocument();
    expect(screen.getByText('Enter your password')).toBeInTheDocument();

    await user.type(screen.getByLabelText(/email/i), 'c@example.com');
    await user.type(screen.getByLabelText(/password/i), 'wrong-pass-1');
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));
    expect(await screen.findByText('Invalid email or password.')).toBeInTheDocument();
  });

  it('redirects anonymous visitors from admin pages to sign in', async () => {
    mockApi({ 'GET /auth/me': notSignedIn, 'GET /salon': { body: salonFixture } });
    const { router } = renderRoute('/admin');
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(router.state.location.search).toContain('next=%2Fadmin');
  });

  it('tells signed-in customers that the admin area is not available', async () => {
    mockApi({ 'GET /auth/me': { body: customer }, 'GET /salon': { body: salonFixture } });
    renderRoute('/admin');
    expect(await screen.findByText(/not available for your account/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /go to my dashboard/i })).toHaveAttribute('href', '/account');
  });

  it('sends a signed-in customer to their account after login', async () => {
    const user = userEvent.setup();
    let signedIn = false;
    mockApi({
      'GET /auth/me': () => (signedIn ? { body: customer } : notSignedIn),
      'GET /salon': { body: salonFixture },
      'POST /auth/login': () => {
        signedIn = true;
        return { body: customer };
      },
      'GET /me/appointments': { body: [] },
    });
    const { router } = renderRoute('/login');
    await user.type(await screen.findByLabelText(/email/i), 'c@example.com');
    await user.type(screen.getByLabelText(/password/i), 'Correct-horse-42');
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/account'));
    expect(await screen.findByText(/no upcoming appointments/i)).toBeInTheDocument();
  });
});
