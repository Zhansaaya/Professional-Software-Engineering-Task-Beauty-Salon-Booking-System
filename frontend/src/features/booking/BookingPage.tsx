import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';

import { ApiError, errorMessage } from '@/api/client';
import { bookingApi } from '@/api/endpoints';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { EmptyState, ErrorState, InlineAlert, LoadingState } from '@/components/ui/States';
import { useAuth } from '@/features/auth/AuthContext';
import { useSalon, useServices, useSpecialists } from '@/features/salon/useSalon';
import { formatDateKey, formatDuration, formatMoney, formatTime } from '@/lib/format';
import type { BookingCreated } from '@/types/api';

import { bookingReducer, initialBookingState, maxReachableStep, STEPS, type StepIndex } from './bookingState';
import { Confirmation } from './Confirmation';
import { DatePickerPanel } from './DatePickerPanel';
import { SlotList } from './SlotList';
import { Stepper } from './Stepper';
import { DetailsStep } from './steps/DetailsStep';
import { ReviewStep } from './steps/ReviewStep';
import { ServiceStep } from './steps/ServiceStep';
import { SpecialistStep } from './steps/SpecialistStep';

const TITLES: Record<StepIndex, { title: string; hint: string }> = {
  0: { title: 'Choose a service', hint: 'Prices and durations are set by the salon.' },
  1: { title: 'Choose your specialist', hint: 'Or let us match you with anyone available.' },
  2: { title: 'Pick a date', hint: 'Only days with free times can be selected.' },
  3: { title: 'Pick a time', hint: 'Times are live and checked again when you confirm.' },
  4: { title: 'Your details', hint: 'So we can confirm and remind you.' },
  5: { title: 'Review and confirm', hint: 'Nothing is booked until you confirm.' },
};

export function BookingPage() {
  const [params] = useSearchParams();
  const { user } = useAuth();
  const salon = useSalon();
  const services = useServices();
  const queryClient = useQueryClient();
  const [result, setResult] = useState<BookingCreated | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const [state, dispatch] = useReducer(
    bookingReducer,
    undefined,
    () => initialBookingState(params.get('service'), null),
  );
  const preselectedSpecialist = params.get('specialist');

  const service = services.data?.find((s) => s.id === state.serviceId) ?? null;
  const specialistsForService = useSpecialists(state.serviceId ?? undefined);
  const allSpecialists = useSpecialists();
  const eligible = specialistsForService.data ?? [];
  const chosenSpecialist =
    state.specialist && state.specialist !== 'any' ? eligible.find((s) => s.id === state.specialist) ?? null : null;
  const specialistParam = state.specialist && state.specialist !== 'any' ? state.specialist : null;

  // A specialist chosen on the team page narrows the service list to what they offer.
  const offeredServices = useMemo(() => {
    const list = services.data ?? [];
    if (!preselectedSpecialist) return list;
    const sp = allSpecialists.data?.find((s) => s.id === preselectedSpecialist);
    return sp ? list.filter((s) => sp.service_ids.includes(s.id)) : list;
  }, [services.data, allSpecialists.data, preselectedSpecialist]);

  // Pre-fill contact details for signed-in customers (only while the form is still empty).
  useEffect(() => {
    if (user && user.role === 'customer') {
      dispatch({ type: 'prefillContact', contact: { name: user.full_name, email: user.email, phone: user.phone ?? '' } });
    }
  }, [user]);

  // Move focus to the step heading for screen-reader and keyboard users.
  useEffect(() => {
    headingRef.current?.focus();
  }, [state.step]);

  const submitting = useRef(false);
  const create = useMutation({
    mutationFn: () => {
      if (!state.serviceId || !state.slot) throw new Error('Incomplete booking');
      return bookingApi.create({
        service_id: state.serviceId,
        specialist_id: specialistParam,
        starts_at: state.slot.starts_at,
        contact: state.contact,
        notes: state.notes,
      });
    },
    onSuccess: (data) => {
      setResult(data);
      void queryClient.invalidateQueries({ queryKey: ['public', 'slots'] });
      void queryClient.invalidateQueries({ queryKey: ['public', 'available-dates'] });
      void queryClient.invalidateQueries({ queryKey: ['me'] });
      window.scrollTo({ top: 0 });
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'slot_unavailable') {
        void queryClient.invalidateQueries({ queryKey: ['public', 'slots'] });
        void queryClient.invalidateQueries({ queryKey: ['public', 'available-dates'] });
        dispatch({
          type: 'slotTaken',
          message: 'Sorry — that time was just booked by someone else. Please choose another time.',
        });
      }
    },
    onSettled: () => {
      submitting.current = false;
    },
  });

  const confirm = () => {
    if (submitting.current || create.isPending) return; // guard against double submission
    submitting.current = true;
    create.mutate();
  };

  if (result) {
    return (
      <div className="container-page py-14 sm:py-20">
        <Confirmation result={result} signedIn={Boolean(user)} />
      </div>
    );
  }

  if (salon.isPending || services.isPending) return <LoadingState label="Preparing booking…" className="py-32" />;
  if (salon.isError) return <ErrorState error={salon.error} className="container-page my-20" onRetry={() => salon.refetch()} />;
  if (services.isError)
    return <ErrorState error={services.error} className="container-page my-20" onRetry={() => services.refetch()} />;

  const info = salon.data;
  const guestBlocked = !info.allow_guest_booking && !user;
  const reachable = maxReachableStep(state);
  const step = state.step;
  const { title, hint } = TITLES[step];

  // Selecting a specialist from the team page skips that step once a service is chosen.
  const onSelectService = (id: string) => {
    dispatch({ type: 'selectService', serviceId: id });
    if (preselectedSpecialist && allSpecialists.data?.some((s) => s.id === preselectedSpecialist && s.service_ids.includes(id))) {
      dispatch({ type: 'selectSpecialist', specialist: preselectedSpecialist });
    }
  };

  let body: ReactNode = null;
  if (step === 0) {
    body = <ServiceStep services={offeredServices} selectedId={state.serviceId} onSelect={onSelectService} />;
  } else if (step === 1) {
    body = specialistsForService.isPending ? (
      <LoadingState />
    ) : specialistsForService.isError ? (
      <ErrorState error={specialistsForService.error} onRetry={() => specialistsForService.refetch()} />
    ) : (
      <SpecialistStep
        specialists={eligible}
        selected={state.specialist}
        onSelect={(choice) => dispatch({ type: 'selectSpecialist', specialist: choice })}
      />
    );
  } else if (step === 2 && state.serviceId) {
    body = (
      <DatePickerPanel
        serviceId={state.serviceId}
        specialistId={specialistParam}
        timezone={info.timezone}
        maxDaysAhead={info.max_booking_days_ahead}
        value={state.date}
        onChange={(date) => dispatch({ type: 'selectDate', date })}
      />
    );
  } else if (step === 3 && state.serviceId && state.date) {
    body = (
      <div className="space-y-5">
        <p className="text-[15px] text-ink">{formatDateKey(state.date, { year: 'numeric' })}</p>
        {state.slotError ? <InlineAlert tone="warning">{state.slotError}</InlineAlert> : null}
        <SlotList
          serviceId={state.serviceId}
          specialistId={specialistParam}
          date={state.date}
          value={state.slot?.starts_at ?? null}
          onChange={(slot) => dispatch({ type: 'selectSlot', slot })}
        />
      </div>
    );
  } else if (step === 4) {
    body = guestBlocked ? (
      <EmptyState
        icon="user"
        title="Please sign in to finish booking"
        description="This salon accepts online bookings from registered clients."
        action={
          <div className="flex gap-3">
            <ButtonLink to="/login?next=/book">Sign in</ButtonLink>
            <ButtonLink to="/register?next=/book" variant="secondary">
              Create account
            </ButtonLink>
          </div>
        }
      />
    ) : (
      <DetailsStep
        contact={state.contact}
        notes={state.notes}
        onSubmit={(contact, notes) => dispatch({ type: 'setDetails', contact, notes })}
      />
    );
  } else if (step === 5 && service && state.slot) {
    const slotError =
      create.isError && !(create.error instanceof ApiError && create.error.code === 'slot_unavailable')
        ? errorMessage(create.error)
        : null;
    body = (
      <ReviewStep
        salon={info}
        service={service}
        specialist={chosenSpecialist}
        slot={state.slot}
        contact={state.contact}
        notes={state.notes}
        submitting={create.isPending}
        error={slotError}
        onConfirm={confirm}
        onEdit={(s) => dispatch({ type: 'goTo', step: s })}
      />
    );
  }

  return (
    <div className="container-page py-12 sm:py-16">
      <div className="grid gap-10 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0">
          <p className="eyebrow">Online booking</p>
          <Stepper current={step} reachable={reachable} onSelect={(s) => dispatch({ type: 'goTo', step: s })} />
          <div className="mt-10">
            <h1 ref={headingRef} tabIndex={-1} className="text-4xl outline-none sm:text-[2.75rem]">
              {title}
            </h1>
            <p className="mt-2 text-taupe">{hint}</p>
          </div>
          <div className="mt-8">{body}</div>
          {step > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              className="mt-8"
              icon={<Icon name="arrowLeft" size={16} />}
              onClick={() => dispatch({ type: 'goTo', step: (step - 1) as StepIndex })}
            >
              Back to {STEPS[step - 1]?.toLowerCase()}
            </Button>
          ) : null}
        </div>

        <aside aria-label="Booking summary" className="lg:pt-20">
          <Card className="sticky top-24 p-6">
            <p className="eyebrow">Your visit</p>
            {service ? (
              <div className="mt-4 space-y-4 text-[14.5px]">
                <div>
                  <p className="font-display text-2xl leading-snug text-ink">{service.name}</p>
                  <p className="text-taupe">
                    {formatDuration(service.duration_minutes)} · {formatMoney(service.price_minor, service.currency)}
                  </p>
                </div>
                <div className="border-t border-sand pt-4">
                  <p className="text-taupe">Specialist</p>
                  <p className="text-ink">
                    {state.specialist === 'any'
                      ? 'Any available'
                      : chosenSpecialist?.display_name ?? '—'}
                  </p>
                </div>
                <div className="border-t border-sand pt-4">
                  <p className="text-taupe">When</p>
                  <p className="text-ink">
                    {state.date ? formatDateKey(state.date) : '—'}
                    {state.slot ? `, ${formatTime(state.slot.starts_at, info.timezone)}` : ''}
                  </p>
                </div>
              </div>
            ) : (
              <p className="mt-4 text-sm text-taupe">Choose a service to begin.</p>
            )}
          </Card>
        </aside>
      </div>
    </div>
  );
}
