"""Pure slot-generation engine.

No database or framework imports: everything is passed in, which keeps the most
business-critical logic deterministic and unit-testable.

Rules
-----
* Weekly schedules (business hours, working hours, breaks) are salon-local wall-clock
  times on a calendar date in an IANA time zone.
* Booked appointments and time off are absolute UTC instants.
* All intervals are half-open ``[start, end)``.
* A slot reserves ``duration + buffer``; the whole reserved block must fit inside an
  opening window (working hours ∩ business hours) and must not touch a break,
  time off or another blocking appointment.
* Candidate start times are aligned to ``step_minutes`` counted from local midnight.
* DST: a local wall time that does not exist (spring-forward gap) is never offered.
  An ambiguous wall time (fall-back overlap) resolves to its first occurrence
  (``fold=0``). Durations are measured in real elapsed time.
"""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo


@dataclass(frozen=True, slots=True)
class LocalInterval:
    """Wall-clock interval within one local day."""

    start: time
    end: time

    def __post_init__(self) -> None:
        if not self.start < self.end:
            raise ValueError("interval start must be before end")


@dataclass(frozen=True, slots=True)
class UtcInterval:
    start: datetime
    end: datetime

    def __post_init__(self) -> None:
        if self.start.tzinfo is None or self.end.tzinfo is None:
            raise ValueError("UTC intervals must be timezone-aware")
        if not self.start < self.end:
            raise ValueError("interval start must be before end")

    def overlaps(self, start: datetime, end: datetime) -> bool:
        return self.start < end and start < self.end


@dataclass(frozen=True, slots=True)
class SlotQuery:
    day: date
    tz: ZoneInfo
    duration: timedelta
    buffer: timedelta
    step_minutes: int
    business_hours: LocalInterval | None
    working_hours: Sequence[LocalInterval]
    breaks: Sequence[LocalInterval] = field(default_factory=tuple)
    busy: Sequence[UtcInterval] = field(default_factory=tuple)
    earliest_start: datetime | None = None
    latest_start: datetime | None = None


def local_to_utc(day: date, wall: time, tz: ZoneInfo) -> datetime | None:
    """Convert a salon-local wall time to UTC; ``None`` if it does not exist (DST gap)."""
    naive = datetime.combine(day, wall)
    aware = naive.replace(tzinfo=tz, fold=0)
    utc = aware.astimezone(UTC)
    if utc.astimezone(tz).replace(tzinfo=None) != naive:
        return None
    return utc


def boundary_to_utc(day: date, wall: time, tz: ZoneInfo) -> datetime:
    """Convert a schedule boundary; a nonexistent boundary maps to the instant the gap ends."""
    naive = datetime.combine(day, wall)
    exact = local_to_utc(day, wall, tz)
    if exact is not None:
        return exact
    # Inside a spring-forward gap: walk forward minute by minute to the first real wall time.
    probe = naive
    for _ in range(24 * 60):
        probe += timedelta(minutes=1)
        resolved = local_to_utc(probe.date(), probe.time(), tz)
        if resolved is not None:
            return resolved
    raise ValueError("could not resolve local time")  # pragma: no cover


def local_day_bounds(day: date, tz: ZoneInfo) -> tuple[datetime, datetime]:
    """UTC instants of local midnight at the start and end of ``day``."""
    start = boundary_to_utc(day, time(0, 0), tz)
    end = boundary_to_utc(day + timedelta(days=1), time(0, 0), tz)
    return start, end


def _intersect(a: LocalInterval, b: LocalInterval) -> LocalInterval | None:
    start = max(a.start, b.start)
    end = min(a.end, b.end)
    return LocalInterval(start, end) if start < end else None


def opening_windows(
    business_hours: LocalInterval | None, working_hours: Iterable[LocalInterval]
) -> list[LocalInterval]:
    if business_hours is None:
        return []
    windows = [w for wh in working_hours if (w := _intersect(wh, business_hours)) is not None]
    return sorted(windows, key=lambda w: w.start)


def _minutes(t: time) -> int:
    return t.hour * 60 + t.minute


def generate_slots(query: SlotQuery) -> list[datetime]:
    """Return available UTC start instants for one specialist on one local day."""
    if query.step_minutes <= 0:
        raise ValueError("step_minutes must be positive")
    if query.duration <= timedelta(0):
        raise ValueError("duration must be positive")

    block = query.duration + query.buffer
    tz = query.tz
    break_intervals = [
        UtcInterval(boundary_to_utc(query.day, b.start, tz), boundary_to_utc(query.day, b.end, tz))
        for b in query.breaks
        if boundary_to_utc(query.day, b.start, tz) < boundary_to_utc(query.day, b.end, tz)
    ]
    obstacles = [*break_intervals, *query.busy]

    result: set[datetime] = set()
    for window in opening_windows(query.business_hours, query.working_hours):
        window_start = boundary_to_utc(query.day, window.start, tz)
        window_end = boundary_to_utc(query.day, window.end, tz)
        first = -(-_minutes(window.start) // query.step_minutes) * query.step_minutes
        for minute in range(first, _minutes(window.end), query.step_minutes):
            wall = time(minute // 60, minute % 60)
            start = local_to_utc(query.day, wall, tz)
            if start is None or start < window_start:
                continue
            end = start + block
            if end > window_end:
                continue
            if query.earliest_start is not None and start < query.earliest_start:
                continue
            if query.latest_start is not None and start > query.latest_start:
                continue
            if any(o.overlaps(start, end) for o in obstacles):
                continue
            result.add(start)
    return sorted(result)


def format_local(instant: datetime, tz: ZoneInfo) -> str:
    return instant.astimezone(tz).strftime("%H:%M")
