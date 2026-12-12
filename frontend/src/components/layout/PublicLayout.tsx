import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';

import { ButtonLink } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { DemoBadge } from '@/components/ui/Misc';
import { homePathFor, useAuth } from '@/features/auth/AuthContext';
import { useSalon } from '@/features/salon/useSalon';
import { cn } from '@/lib/cn';
import { hhmm, WEEKDAYS } from '@/lib/datetime';

import { Logo } from './Logo';

const NAV = [
  { to: '/services', label: 'Services' },
  { to: '/specialists', label: 'Specialists' },
  { to: '/#visit', label: 'Visit' },
];

export function PublicLayout() {
  const salon = useSalon();
  const { user } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  const name = salon.data?.salon_name ?? 'Salon';
  const isDemo = /\(demo\)/i.test(name);

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      'text-[14px] transition-colors hover:text-ink',
      isActive && !location.hash ? 'text-ink' : 'text-taupe',
    );

  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-ink focus:px-4 focus:py-2 focus:text-ivory"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-30 border-b border-sand/80 bg-ivory/90 backdrop-blur">
        <div className="container-page flex h-[72px] items-center justify-between gap-6">
          <div className="flex items-center gap-3">
            <Logo name={name} />
            {isDemo ? <DemoBadge className="hidden sm:inline-flex" /> : null}
          </div>
          <nav aria-label="Main" className="hidden items-center gap-8 md:flex">
            {NAV.map((item) => (
              <NavLink key={item.to} to={item.to} className={navLinkClass}>
                {item.label}
              </NavLink>
            ))}
            {user ? (
              <NavLink to={homePathFor(user.role)} className={navLinkClass}>
                {user.role === 'customer' ? 'My bookings' : 'Dashboard'}
              </NavLink>
            ) : (
              <NavLink to="/login" className={navLinkClass}>
                Sign in
              </NavLink>
            )}
            <ButtonLink to="/book" size="sm">
              Book a visit
            </ButtonLink>
          </nav>
          <button
            type="button"
            className="rounded-full p-2 text-ink md:hidden"
            aria-expanded={menuOpen}
            aria-controls="mobile-nav"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            onClick={() => setMenuOpen((v) => !v)}
          >
            <Icon name={menuOpen ? 'close' : 'menu'} size={22} />
          </button>
        </div>
        {menuOpen ? (
          <nav id="mobile-nav" aria-label="Mobile" className="border-t border-sand bg-ivory md:hidden">
            <div className="container-page flex flex-col gap-1 py-4">
              {[...NAV, user ? { to: homePathFor(user.role), label: 'My account' } : { to: '/login', label: 'Sign in' }].map(
                (item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setMenuOpen(false)}
                    className="rounded-lg px-3 py-3 text-[15px] text-charcoal hover:bg-cream"
                  >
                    {item.label}
                  </NavLink>
                ),
              )}
              <ButtonLink to="/book" className="mt-2" onClick={() => setMenuOpen(false)}>
                Book a visit
              </ButtonLink>
            </div>
          </nav>
        ) : null}
      </header>

      <main id="main" className="flex-1">
        <Outlet />
      </main>

      <footer className="mt-24 border-t border-sand bg-cream/60">
        <div className="container-page grid gap-10 py-14 md:grid-cols-[1.4fr_1fr_1fr]">
          <div className="space-y-4">
            <Logo name={name} />
            <p className="max-w-sm text-sm text-taupe">{salon.data?.tagline}</p>
            {isDemo ? (
              <p className="text-[12.5px] text-taupe">
                This site runs on demonstration data. Names, contacts and bookings are fictional.
              </p>
            ) : null}
          </div>
          <div>
            <p className="eyebrow mb-4">Opening hours</p>
            <ul className="space-y-1.5 text-sm">
              {salon.data?.business_hours.map((h) => (
                <li key={h.weekday} className="flex justify-between gap-6">
                  <span className="text-taupe">{WEEKDAYS[h.weekday]}</span>
                  <span>{h.is_closed ? 'Closed' : `${hhmm(h.open_time)} – ${hhmm(h.close_time)}`}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="space-y-3 text-sm">
            <p className="eyebrow mb-4">Contact</p>
            {salon.data?.address ? (
              <p className="flex gap-2">
                <Icon name="mapPin" className="mt-0.5 shrink-0 text-gold-deep" /> {salon.data.address}
              </p>
            ) : null}
            {salon.data?.phone ? (
              <p className="flex gap-2">
                <Icon name="phone" className="mt-0.5 shrink-0 text-gold-deep" />
                <a href={`tel:${salon.data.phone.replace(/\s/g, '')}`} className="hover:underline">
                  {salon.data.phone}
                </a>
              </p>
            ) : null}
            {salon.data?.email ? (
              <p className="flex gap-2">
                <Icon name="mail" className="mt-0.5 shrink-0 text-gold-deep" />
                <a href={`mailto:${salon.data.email}`} className="hover:underline">
                  {salon.data.email}
                </a>
              </p>
            ) : null}
          </div>
        </div>
        <div className="border-t border-sand">
          <div className="container-page flex flex-col justify-between gap-2 py-5 text-[12.5px] text-taupe sm:flex-row">
            <span>
              © {new Date().getFullYear()} {name.replace(/\s*\(demo\)\s*$/i, '')}
            </span>
            <span>Times shown in {salon.data?.timezone.replace(/_/g, ' ') ?? 'salon local time'}</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
