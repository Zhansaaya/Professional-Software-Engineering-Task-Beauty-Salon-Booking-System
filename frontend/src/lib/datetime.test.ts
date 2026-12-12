import {
  addDays,
  dateKeyFromCalendarDate,
  dateKeyOfInstant,
  minutesInZone,
  startOfMonth,
  startOfWeek,
  todayInZone,
  weekdayOf,
  zonedWallTimeToUtc,
} from './datetime';

describe('salon-local date helpers', () => {
  it('computes today in the salon zone, not the browser zone', () => {
    // 2030-01-01 20:00 UTC is already 2 January in Almaty (UTC+5).
    const instant = new Date('2030-01-01T20:00:00Z');
    expect(todayInZone('Asia/Almaty', instant)).toBe('2030-01-02');
    expect(todayInZone('America/New_York', instant)).toBe('2030-01-01');
  });

  it('maps an instant to its salon-local date across midnight', () => {
    expect(dateKeyOfInstant('2030-03-03T19:30:00Z', 'Asia/Almaty')).toBe('2030-03-04');
    expect(dateKeyOfInstant('2030-03-03T18:59:00Z', 'Asia/Almaty')).toBe('2030-03-03');
  });

  it('returns minutes since local midnight', () => {
    expect(minutesInZone('2030-03-04T05:30:00Z', 'Asia/Almaty')).toBe(10 * 60 + 30);
  });

  it('does simple calendar arithmetic without time zones', () => {
    expect(addDays('2030-02-28', 1)).toBe('2030-03-01');
    expect(addDays('2030-01-01', -1)).toBe('2029-12-31');
    expect(weekdayOf('2030-03-04')).toBe(0); // Monday
    expect(weekdayOf('2030-03-10')).toBe(6); // Sunday
    expect(startOfWeek('2030-03-07')).toBe('2030-03-04');
    expect(startOfMonth('2030-03-17')).toBe('2030-03-01');
  });

  it('reads calendar dates by their fields only', () => {
    expect(dateKeyFromCalendarDate(new Date(2030, 0, 5, 23, 59))).toBe('2030-01-05');
  });

  it('converts salon wall time to UTC using the IANA zone', () => {
    expect(zonedWallTimeToUtc('2030-03-04', '10:00', 'Asia/Almaty')).toBe('2030-03-04T05:00:00Z');
    // Berlin is UTC+1 in winter and UTC+2 in summer.
    expect(zonedWallTimeToUtc('2030-01-15', '10:00', 'Europe/Berlin')).toBe('2030-01-15T09:00:00Z');
    expect(zonedWallTimeToUtc('2030-07-15', '10:00', 'Europe/Berlin')).toBe('2030-07-15T08:00:00Z');
  });

  it('rejects wall times that do not exist because of DST', () => {
    expect(zonedWallTimeToUtc('2030-03-31', '02:30', 'Europe/Berlin')).toBeNull();
  });
});
