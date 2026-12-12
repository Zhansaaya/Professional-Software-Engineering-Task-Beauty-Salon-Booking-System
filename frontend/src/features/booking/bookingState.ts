import type { Contact, DateKey, Slot } from '@/types/api';

export const STEPS = ['Service', 'Specialist', 'Date', 'Time', 'Details', 'Review'] as const;
export type StepIndex = 0 | 1 | 2 | 3 | 4 | 5;

/** 'any' = let the salon assign any qualified specialist who is free. */
export type SpecialistChoice = string | 'any' | null;

export interface BookingState {
  step: StepIndex;
  serviceId: string | null;
  specialist: SpecialistChoice;
  date: DateKey | null;
  slot: Slot | null;
  contact: Contact;
  notes: string;
  /** Message shown on the time step when the server rejected the chosen slot. */
  slotError: string | null;
}

export type BookingAction =
  | { type: 'goTo'; step: StepIndex }
  | { type: 'selectService'; serviceId: string }
  | { type: 'selectSpecialist'; specialist: SpecialistChoice }
  | { type: 'selectDate'; date: DateKey }
  | { type: 'selectSlot'; slot: Slot }
  | { type: 'setDetails'; contact: Contact; notes: string }
  | { type: 'slotTaken'; message: string }
  | { type: 'prefillContact'; contact: Contact };

export const emptyContact: Contact = { name: '', email: '', phone: '' };

export function initialBookingState(serviceId: string | null, specialist: string | null): BookingState {
  return {
    step: serviceId ? (specialist ? 2 : 1) : 0,
    serviceId,
    specialist: specialist ?? null,
    date: null,
    slot: null,
    contact: emptyContact,
    notes: '',
    slotError: null,
  };
}

/** Furthest step the user may open given the current selections. */
export function maxReachableStep(state: BookingState): StepIndex {
  if (!state.serviceId) return 0;
  if (!state.specialist) return 1;
  if (!state.date) return 2;
  if (!state.slot) return 3;
  if (!state.contact.name || !state.contact.email || !state.contact.phone) return 4;
  return 5;
}

export function bookingReducer(state: BookingState, action: BookingAction): BookingState {
  switch (action.type) {
    case 'goTo':
      return { ...state, step: Math.min(action.step, maxReachableStep(state)) as StepIndex };
    case 'selectService':
      if (action.serviceId === state.serviceId) return { ...state, step: 1 };
      // A different service invalidates later choices that depend on it.
      return { ...state, serviceId: action.serviceId, specialist: null, date: null, slot: null, step: 1, slotError: null };
    case 'selectSpecialist':
      if (action.specialist === state.specialist) return { ...state, step: 2 };
      return { ...state, specialist: action.specialist, slot: null, step: 2, slotError: null };
    case 'selectDate':
      if (action.date === state.date) return { ...state, step: 3 };
      return { ...state, date: action.date, slot: null, step: 3, slotError: null };
    case 'selectSlot':
      return { ...state, slot: action.slot, step: 4, slotError: null };
    case 'setDetails':
      return { ...state, contact: action.contact, notes: action.notes, step: 5 };
    case 'prefillContact':
      // Only fill an untouched form; never overwrite what the user typed.
      if (state.contact.name || state.contact.email || state.contact.phone) return state;
      return { ...state, contact: action.contact };
    case 'slotTaken':
      return { ...state, slot: null, step: 3, slotError: action.message };
    default:
      return state;
  }
}
