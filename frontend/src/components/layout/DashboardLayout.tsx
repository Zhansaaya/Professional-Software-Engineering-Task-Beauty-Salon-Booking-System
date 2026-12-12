import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';

import { Icon, type IconName } from '@/components/ui/Icon';
import { useAuth } from '@/features/auth/AuthContext';
import { useSalon } from '@/features/salon/useSalon';
import { cn } from '@/lib/cn';

import { Logo } from './Logo';

export interface DashboardNavItem {
  to: string;
  label: string;
  icon: IconName;
  end?: boolean;
}

export function DashboardLayout({ title, nav }: { title: string; nav: DashboardNavItem[] }) {
  const { user, logout } = useAuth();
  const salon = useSalon();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  const links = (
    <ul className="space-y-1">
      {nav.map((item) => (
        <li key={item.to}>
          <NavLink
            to={item.to}
            end={item.end}
            onClick={() => setOpen(false)}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] transition-colors',
                isActive ? 'bg-ink text-ivory' : 'text-charcoal hover:bg-cream',
              )
            }
          >
            <Icon name={item.icon} />
            {item.label}
          </NavLink>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[260px_1fr]">
      <aside className="hidden border-r border-sand bg-cream/50 lg:flex lg:flex-col">
        <div className="px-6 pb-6 pt-7">
          <Logo name={salon.data?.salon_name ?? 'Salon'} />
          <p className="mt-2 text-[12px] uppercase tracking-wider text-taupe">{title}</p>
        </div>
        <nav aria-label={title} className="flex-1 px-3">
          {links}
        </nav>
        <div className="border-t border-sand px-6 py-5 text-sm">
          <p className="font-medium text-ink">{user?.full_name}</p>
          <p className="truncate text-[12.5px] text-taupe">{user?.email}</p>
          <button
            type="button"
            onClick={async () => {
              await logout();
              navigate('/');
            }}
            className="mt-3 inline-flex items-center gap-2 text-[13px] text-taupe hover:text-ink"
          >
            <Icon name="logout" size={16} /> Sign out
          </button>
        </div>
      </aside>

      <div className="min-w-0">
        <header className="flex h-16 items-center justify-between border-b border-sand px-5 lg:hidden">
          <Logo name={salon.data?.salon_name ?? 'Salon'} />
          <button
            type="button"
            aria-expanded={open}
            aria-controls="dashboard-mobile-nav"
            aria-label={open ? 'Close navigation' : 'Open navigation'}
            className="rounded-full p-2"
            onClick={() => setOpen((v) => !v)}
          >
            <Icon name={open ? 'close' : 'menu'} size={22} />
          </button>
        </header>
        {open ? (
          <nav id="dashboard-mobile-nav" aria-label={title} className="border-b border-sand bg-cream/60 px-3 py-3 lg:hidden">
            {links}
            <button
              type="button"
              onClick={async () => {
                await logout();
                navigate('/');
              }}
              className="mt-2 flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] text-charcoal hover:bg-cream"
            >
              <Icon name="logout" /> Sign out
            </button>
          </nav>
        ) : null}
        <main id="main" className="px-5 py-8 sm:px-8 lg:px-10 lg:py-10">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
