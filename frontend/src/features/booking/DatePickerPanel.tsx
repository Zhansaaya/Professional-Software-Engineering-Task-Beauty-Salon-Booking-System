import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { DayPicker } from 'react-day-picker';
import 'react-day-picker/style.css';

import { publicApi } from '@/api/endpoints';
import { Spinner } from '@/components/ui/Spinner';
import { InlineAlert } from '@/components/ui/States';
import { errorMessage } from '@/api/client';
import {
  addDays,
  calendarDateFromKey,
  compareKeys,
  dateKeyFromCalendarDate,
  daysInMonth,
  startOfMonth,
  todayInZone,
} from '@/lib/datetime';
import type { DateKey } from '@/types/api';

interface Props {
  serviceId: string;
  specialistId: string | null;
  timezone: string;
  maxDaysAhead: number;
  value: DateKey | null;
  onChange: (date: DateKey) => void;
}

/**
 * Calendar of bookable salon-local dates. Availability for the visible month is
 * loaded from the backend; days without free slots are disabled.
 */
export function DatePickerPanel({ serviceId, specialistId, timezone, maxDaysAhead, value, onChange }: Props) {
  const today = todayInZone(timezone);
  const last = addDays(today, maxDaysAhead);
  const [month, setMonth] = useState<DateKey>(startOfMonth(value ?? today));

  const rangeStart = compareKeys(month, today) < 0 ? today : month;
  const monthEnd = addDays(month, daysInMonth(month) - 1);
  const days = Math.max(1, Math.min(62, (Date.parse(monthEnd) - Date.parse(rangeStart)) / 86_400_000 + 1));

  const availability = useQuery({
    queryKey: ['public', 'available-dates', serviceId, specialistId, rangeStart, days],
    queryFn: () => publicApi.availableDates(serviceId, rangeStart, days, specialistId),
    enabled: compareKeys(rangeStart, last) <= 0,
    staleTime: 30_000,
  });

  const available = useMemo(() => new Set(availability.data?.dates ?? []), [availability.data]);

  return (
    <div className="relative">
      <DayPicker
        mode="single"
        weekStartsOn={1}
        showOutsideDays={false}
        month={calendarDateFromKey(month)}
        onMonthChange={(d) => setMonth(startOfMonth(dateKeyFromCalendarDate(d)))}
        startMonth={calendarDateFromKey(startOfMonth(today))}
        endMonth={calendarDateFromKey(startOfMonth(last))}
        selected={value ? calendarDateFromKey(value) : undefined}
        onSelect={(d) => {
          if (d) onChange(dateKeyFromCalendarDate(d));
        }}
        disabled={(d: Date) => {
          const key = dateKeyFromCalendarDate(d);
          if (compareKeys(key, today) < 0 || compareKeys(key, last) > 0) return true;
          if (!availability.data) return true;
          return !available.has(key);
        }}
        footer={
          <p className="mt-3 text-[12.5px] text-taupe">
            Dates and times are in the salon&apos;s time zone ({timezone.replace(/_/g, ' ')}).
          </p>
        }
      />
      {availability.isFetching ? (
        <div className="absolute right-2 top-2 text-taupe" aria-live="polite">
          <Spinner size={16} label="Checking availability" />
        </div>
      ) : null}
      {availability.isError ? (
        <InlineAlert tone="error" className="mt-3">
          Could not load availability: {errorMessage(availability.error)}{' '}
          <button type="button" className="underline" onClick={() => availability.refetch()}>
            Retry
          </button>
        </InlineAlert>
      ) : null}
      {availability.data && availability.data.dates.length === 0 ? (
        <p className="mt-3 text-sm text-taupe">No free dates this month — try the next month.</p>
      ) : null}
    </div>
  );
}
