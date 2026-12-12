import { ButtonLink } from '@/components/ui/Button';
import { Monogram } from '@/components/ui/Misc';
import { summariseHours } from '@/lib/schedule';
import type { Service, Specialist } from '@/types/api';

export function SpecialistCard({ specialist, services }: { specialist: Specialist; services: Service[] }) {
  const offered = services.filter((s) => specialist.service_ids.includes(s.id) && s.is_bookable);
  const hours = summariseHours(specialist.working_hours);
  return (
    <article className="flex h-full flex-col rounded-2xl border border-sand bg-white/60 p-6 shadow-soft">
      <div className="flex items-center gap-4">
        <Monogram name={specialist.display_name} size={64} />
        <div>
          <h3 className="text-[1.6rem] leading-tight">{specialist.display_name}</h3>
          <p className="text-[13.5px] text-gold-deep">{specialist.title}</p>
        </div>
      </div>
      <p className="mt-4 flex-1 text-[14px] leading-relaxed text-taupe">{specialist.bio}</p>
      {offered.length ? (
        <ul className="mt-5 flex flex-wrap gap-1.5" aria-label="Services">
          {offered.slice(0, 5).map((s) => (
            <li key={s.id} className="rounded-full bg-cream px-3 py-1 text-[12.5px] text-charcoal">
              {s.name}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="mt-5 border-t border-sand pt-4">
        <p className="text-[12px] font-medium uppercase tracking-wider text-taupe">Usually available</p>
        {hours.length ? (
          <ul className="mt-1.5 space-y-0.5 text-[13.5px]">
            {hours.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        ) : (
          <p className="mt-1.5 text-[13.5px] text-taupe">Schedule to be announced</p>
        )}
      </div>
      {offered.length ? (
        <ButtonLink to={`/book?specialist=${specialist.id}`} variant="secondary" size="sm" className="mt-6 self-start">
          Book with {specialist.display_name.split(' ')[0]}
        </ButtonLink>
      ) : null}
    </article>
  );
}
