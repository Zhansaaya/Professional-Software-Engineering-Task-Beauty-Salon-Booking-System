import { bookingReducer, initialBookingState, maxReachableStep } from '@/features/booking/bookingState';
import type { Slot } from '@/types/api';

import { formatMoney } from './format';
import { managePath, tokenFromHash } from './manageLink';
import { minorToInput, parseMoneyToMinor } from './money';
import { summariseHours } from './schedule';
import { allowedTransitions } from './status';
import { safeNext } from './validation';

describe('money', () => {
  it('parses decimal input to integer minor units without floats', () => {
    expect(parseMoneyToMinor('12000')).toBe(1_200_000);
    expect(parseMoneyToMinor('12 000,5')).toBe(1_200_050);
    expect(parseMoneyToMinor('0.07')).toBe(7);
    expect(parseMoneyToMinor('-5')).toBeNull();
    expect(parseMoneyToMinor('1.234')).toBeNull();
    expect(parseMoneyToMinor('abc')).toBeNull();
  });

  it('round-trips minor units to input text', () => {
    expect(minorToInput(1_200_000)).toBe('12000');
    expect(minorToInput(1_200_050)).toBe('12000.50');
  });

  it('formats currency', () => {
    expect(formatMoney(1_200_000, 'KZT')).toContain('12');
  });
});

describe('status transitions (UI mirror of backend rules)', () => {
  const past = '2000-01-01T00:00:00Z';
  const future = '2999-01-01T00:00:00Z';

  it('offers completion only after the start', () => {
    expect(allowedTransitions('confirmed', 'admin', future)).toEqual(['cancelled']);
    expect(allowedTransitions('confirmed', 'admin', past)).toEqual(['completed', 'no_show', 'cancelled']);
  });

  it('never lets specialists cancel or customers complete', () => {
    expect(allowedTransitions('confirmed', 'specialist', past)).toEqual(['completed', 'no_show']);
    expect(allowedTransitions('confirmed', 'customer', past)).toEqual(['cancelled']);
  });

  it('treats terminal states as closed', () => {
    expect(allowedTransitions('cancelled', 'admin', past)).toEqual([]);
    expect(allowedTransitions('completed', 'admin', past)).toEqual([]);
  });
});

describe('booking wizard state', () => {
  const slot: Slot = { starts_at: '2030-03-04T05:00:00Z', local_time: '10:00', specialist_ids: ['a'] };

  it('starts at the service step or after a preselected service', () => {
    expect(initialBookingState(null, null).step).toBe(0);
    expect(initialBookingState('svc', null).step).toBe(1);
  });

  it('preserves later selections when going back without changes', () => {
    let s = initialBookingState(null, null);
    s = bookingReducer(s, { type: 'selectService', serviceId: 'svc' });
    s = bookingReducer(s, { type: 'selectSpecialist', specialist: 'any' });
    s = bookingReducer(s, { type: 'selectDate', date: '2030-03-04' });
    s = bookingReducer(s, { type: 'selectSlot', slot });
    s = bookingReducer(s, { type: 'goTo', step: 1 });
    expect(s.step).toBe(1);
    expect(s.slot).toEqual(slot);
    s = bookingReducer(s, { type: 'selectSpecialist', specialist: 'any' });
    expect(s.date).toBe('2030-03-04');
    expect(s.slot).toEqual(slot);
  });

  it('clears dependent choices when the service changes', () => {
    let s = initialBookingState('svc', null);
    s = bookingReducer(s, { type: 'selectSpecialist', specialist: 'sp1' });
    s = bookingReducer(s, { type: 'selectDate', date: '2030-03-04' });
    s = bookingReducer(s, { type: 'selectService', serviceId: 'other' });
    expect(s.specialist).toBeNull();
    expect(s.date).toBeNull();
    expect(s.step).toBe(1);
  });

  it('cannot jump past incomplete steps', () => {
    let s = initialBookingState('svc', null);
    s = bookingReducer(s, { type: 'goTo', step: 5 });
    expect(s.step).toBe(1);
    expect(maxReachableStep(s)).toBe(1);
  });

  it('returns to the time step when the server reports the slot as taken', () => {
    let s = initialBookingState('svc', null);
    s = bookingReducer(s, { type: 'selectSpecialist', specialist: 'any' });
    s = bookingReducer(s, { type: 'selectDate', date: '2030-03-04' });
    s = bookingReducer(s, { type: 'selectSlot', slot });
    s = bookingReducer(s, { type: 'setDetails', contact: { name: 'A', email: 'a@example.com', phone: '12345' }, notes: '' });
    s = bookingReducer(s, { type: 'slotTaken', message: 'taken' });
    expect(s.step).toBe(3);
    expect(s.slot).toBeNull();
    expect(s.slotError).toBe('taken');
    expect(s.contact.name).toBe('A');
  });

  it('prefills contact details only into an empty form', () => {
    let s = initialBookingState(null, null);
    s = bookingReducer(s, { type: 'prefillContact', contact: { name: 'User', email: 'u@example.com', phone: '1' } });
    expect(s.contact.name).toBe('User');
    s = bookingReducer(s, { type: 'prefillContact', contact: { name: 'Other', email: 'o@example.com', phone: '2' } });
    expect(s.contact.name).toBe('User');
  });
});

describe('links and redirects', () => {
  it('reads the management token from the URL fragment', () => {
    const token = 'x'.repeat(43);
    expect(tokenFromHash(`#token=${token}`)).toBe(token);
    expect(tokenFromHash('#token=short')).toBeNull();
    expect(managePath('BK-ABC', token)).toBe(`/manage/BK-ABC#token=${token}`);
  });

  it('only allows same-site redirects', () => {
    expect(safeNext('/admin')).toBe('/admin');
    expect(safeNext('//evil.example')).toBeNull();
    expect(safeNext('https://evil.example')).toBeNull();
    expect(safeNext(null)).toBeNull();
  });
});

describe('schedule summary', () => {
  it('groups consecutive days with equal hours', () => {
    const hours = [0, 1, 2, 3, 4].map((weekday) => ({ weekday, start_time: '10:00:00', end_time: '19:00:00' }));
    hours.push({ weekday: 5, start_time: '10:00:00', end_time: '16:00:00' });
    expect(summariseHours(hours)).toEqual(['Mon–Fri 10:00–19:00', 'Sat 10:00–16:00']);
  });
});
