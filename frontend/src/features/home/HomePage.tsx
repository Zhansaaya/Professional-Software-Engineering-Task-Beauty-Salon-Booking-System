import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

import { ButtonLink } from '@/components/ui/Button';
import { SectionHeading } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { ErrorState, LoadingState } from '@/components/ui/States';
import { useSalon, useServices, useSpecialists } from '@/features/salon/useSalon';
import { ServiceCard } from '@/features/services/ServiceCard';
import { SpecialistCard } from '@/features/specialists/SpecialistCard';
import { hhmm, WEEKDAYS } from '@/lib/datetime';

function HeroArt() {
  // Decorative, image-free composition of arches in the brand palette.
  return (
    <svg viewBox="0 0 420 480" className="h-full w-full" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="arch" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="rgb(var(--c-gold-soft))" />
          <stop offset="1" stopColor="rgb(var(--c-cream))" />
        </linearGradient>
      </defs>
      <path d="M40 470V200a170 170 0 0 1 340 0v270Z" fill="url(#arch)" />
      <path d="M90 470V215a120 120 0 0 1 240 0v255" fill="none" stroke="rgb(var(--c-gold))" strokeWidth="1.2" />
      <path d="M140 470V230a70 70 0 0 1 140 0v240" fill="none" stroke="rgb(var(--c-stone))" strokeWidth="1" />
      <circle cx="210" cy="132" r="5" fill="rgb(var(--c-gold))" />
      <path d="M0 470h420" stroke="rgb(var(--c-sand))" />
    </svg>
  );
}

export function HomePage() {
  const salon = useSalon();
  const services = useServices();
  const specialists = useSpecialists();
  const location = useLocation();

  useEffect(() => {
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: 'smooth' });
  }, [location.hash]);

  const featured = (services.data ?? []).filter((s) => s.is_bookable).slice(0, 3);
  const name = salon.data?.salon_name.replace(/\s*\(demo\)\s*$/i, '') ?? '';

  return (
    <>
      <section className="relative overflow-hidden border-b border-sand">
        <div className="container-page grid items-center gap-12 py-16 sm:py-24 lg:grid-cols-[1.15fr_0.85fr]">
          <div>
            <p className="eyebrow">{salon.data?.address ? salon.data.address.split(',').slice(-1)[0]?.trim() : 'Beauty salon'}</p>
            <h1 className="mt-5 text-[2.9rem] leading-[1.05] sm:text-[4.2rem]">
              {salon.data?.tagline || 'Considered beauty, unhurried care.'}
            </h1>
            <p className="mt-6 max-w-xl text-[16.5px] leading-relaxed text-taupe">
              {name ? `${name} brings` : 'We bring'} together hair, nail and skin specialists in one calm space. See live
              availability and book in under a minute — no calls, no waiting.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              <ButtonLink to="/book" size="lg">
                Book an appointment
                <Icon name="arrowRight" size={17} />
              </ButtonLink>
              <ButtonLink to="/services" variant="secondary" size="lg">
                View services
              </ButtonLink>
            </div>
            <dl className="mt-12 grid max-w-lg grid-cols-3 gap-6 border-t border-sand pt-6">
              <div>
                <dt className="text-[12px] uppercase tracking-wider text-taupe">Services</dt>
                <dd className="mt-1 font-display text-3xl">{services.data ? services.data.length : '—'}</dd>
              </div>
              <div>
                <dt className="text-[12px] uppercase tracking-wider text-taupe">Specialists</dt>
                <dd className="mt-1 font-display text-3xl">{specialists.data ? specialists.data.length : '—'}</dd>
              </div>
              <div>
                <dt className="text-[12px] uppercase tracking-wider text-taupe">Free changes</dt>
                <dd className="mt-1 font-display text-3xl">
                  {salon.data ? `${salon.data.cancellation_deadline_hours}h` : '—'}
                </dd>
              </div>
            </dl>
          </div>
          <div className="mx-auto hidden w-full max-w-sm lg:block">
            <HeroArt />
          </div>
        </div>
      </section>

      <section className="container-page py-20">
        <SectionHeading
          eyebrow="Signature menu"
          title="Featured services"
          action={
            <ButtonLink to="/services" variant="ghost" size="sm">
              All services <Icon name="arrowRight" size={15} />
            </ButtonLink>
          }
        />
        <div className="mt-10">
          {services.isPending ? (
            <LoadingState />
          ) : services.isError ? (
            <ErrorState error={services.error} onRetry={() => services.refetch()} />
          ) : (
            <div className="grid gap-6 md:grid-cols-3">
              {featured.map((s) => (
                <ServiceCard key={s.id} service={s} />
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="border-y border-sand bg-cream/50">
        <div className="container-page py-20">
          <SectionHeading
            eyebrow="The team"
            title="Meet your specialists"
            action={
              <ButtonLink to="/specialists" variant="ghost" size="sm">
                Full team <Icon name="arrowRight" size={15} />
              </ButtonLink>
            }
          />
          <div className="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
            {(specialists.data ?? []).slice(0, 4).map((sp) => (
              <SpecialistCard key={sp.id} specialist={sp} services={services.data ?? []} />
            ))}
          </div>
        </div>
      </section>

      <section id="visit" className="container-page scroll-mt-24 py-20">
        <div className="grid gap-10 rounded-2xl border border-sand bg-white/60 p-8 shadow-soft sm:p-12 lg:grid-cols-2">
          <div>
            <p className="eyebrow">Visit us</p>
            <h2 className="mt-3 text-[2.5rem] leading-tight">Opening hours &amp; contact</h2>
            <div className="mt-6 space-y-3 text-[15px]">
              {salon.data?.address ? (
                <p className="flex gap-3">
                  <Icon name="mapPin" className="mt-1 text-gold-deep" /> {salon.data.address}
                </p>
              ) : null}
              {salon.data?.phone ? (
                <p className="flex gap-3">
                  <Icon name="phone" className="mt-1 text-gold-deep" /> {salon.data.phone}
                </p>
              ) : null}
              {salon.data?.email ? (
                <p className="flex gap-3">
                  <Icon name="mail" className="mt-1 text-gold-deep" /> {salon.data.email}
                </p>
              ) : null}
            </div>
            <ButtonLink to="/book" className="mt-8">
              Book your visit
            </ButtonLink>
          </div>
          <table className="w-full self-start text-[15px]">
            <caption className="sr-only">Opening hours</caption>
            <tbody>
              {salon.data?.business_hours.map((h) => (
                <tr key={h.weekday} className="border-b border-sand last:border-0">
                  <th scope="row" className="py-3 text-left font-normal text-taupe">
                    {WEEKDAYS[h.weekday]}
                  </th>
                  <td className="py-3 text-right">
                    {h.is_closed ? 'Closed' : `${hhmm(h.open_time)} – ${hhmm(h.close_time)}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
