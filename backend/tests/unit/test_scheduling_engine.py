"""Unit tests for the pure slot engine (no database required)."""

from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

import pytest

from app.scheduling.engine import (
    LocalInterval,
    SlotQuery,
    UtcInterval,
    boundary_to_utc,
    generate_slots,
    local_day_bounds,
    local_to_utc,
)

ALMATY = ZoneInfo("Asia/Almaty")
BERLIN = ZoneInfo("Europe/Berlin")
DAY = date(2030, 3, 4)  # a Monday


def q(**overrides):
    base = dict(
        day=DAY,
        tz=ALMATY,
        duration=timedelta(minutes=60),
        buffer=timedelta(0),
        step_minutes=30,
        business_hours=LocalInterval(time(10), time(20)),
        working_hours=[LocalInterval(time(10), time(14))],
    )
    base.update(overrides)
    return SlotQuery(**base)


def local(slots, tz=ALMATY):
    return [s.astimezone(tz).strftime("%H:%M") for s in slots]


def test_basic_slots_fit_full_duration():
    assert local(generate_slots(q())) == ["10:00", "10:30", "11:00", "11:30", "12:00", "12:30", "13:00"]


def test_slots_are_utc_aware():
    slots = generate_slots(q())
    assert all(s.tzinfo is not None and s.utcoffset() == timedelta(0) for s in slots)


def test_working_hours_are_intersected_with_business_hours():
    slots = generate_slots(q(working_hours=[LocalInterval(time(8), time(12))]))
    assert local(slots)[0] == "10:00"
    assert local(slots)[-1] == "11:00"


def test_closed_day_has_no_slots():
    assert generate_slots(q(business_hours=None)) == []


def test_break_is_respected():
    slots = generate_slots(q(breaks=[LocalInterval(time(12), time(13))]))
    assert local(slots) == ["10:00", "10:30", "11:00", "13:00"]


def test_buffer_extends_block():
    slots = generate_slots(q(buffer=timedelta(minutes=15)))
    # last start must leave room for 60 + 15 minutes before 14:00
    assert local(slots)[-1] == "12:30"


def test_existing_booking_blocks_half_open():
    booked_start = local_to_utc(DAY, time(11), ALMATY)
    busy = [UtcInterval(booked_start, booked_start + timedelta(hours=1))]
    slots = local(generate_slots(q(busy=busy)))
    assert "10:00" in slots  # ends exactly when the booking starts: allowed
    assert "10:30" not in slots
    assert "11:00" not in slots and "11:30" not in slots
    assert "12:00" in slots  # starts exactly when the booking ends: allowed


def test_time_off_blocks_slots():
    start = local_to_utc(DAY, time(10), ALMATY)
    slots = generate_slots(q(busy=[UtcInterval(start, start + timedelta(hours=3))]))
    assert local(slots) == ["13:00"]


def test_earliest_start_filters_past_slots():
    earliest = local_to_utc(DAY, time(11, 10), ALMATY)
    assert local(generate_slots(q(earliest_start=earliest)))[0] == "11:30"


def test_step_alignment_from_midnight():
    slots = generate_slots(q(working_hours=[LocalInterval(time(10, 10), time(12))], step_minutes=15))
    assert local(slots) == ["10:15", "10:30", "10:45", "11:00"]


def test_multiple_windows_split_day():
    slots = generate_slots(q(working_hours=[LocalInterval(time(10), time(11)), LocalInterval(time(15), time(16, 30))]))
    assert local(slots) == ["10:00", "15:00", "15:30"]


def test_service_longer_than_window_has_no_slots():
    assert generate_slots(q(duration=timedelta(hours=5))) == []


def test_local_to_utc_almaty():
    assert local_to_utc(DAY, time(10), ALMATY) == datetime(2030, 3, 4, 5, 0, tzinfo=UTC)


def test_dst_spring_forward_skips_nonexistent_times():
    spring = date(2030, 3, 31)  # Europe/Berlin jumps 02:00 -> 03:00
    assert local_to_utc(spring, time(2, 30), BERLIN) is None
    slots = generate_slots(
        q(
            day=spring,
            tz=BERLIN,
            business_hours=LocalInterval(time(0, 30), time(6)),
            working_hours=[LocalInterval(time(1), time(4))],
        )
    )
    walls = local(slots, BERLIN)
    assert "02:00" not in walls and "02:30" not in walls
    # 01:00 + 60 min of real time ends at 03:00 local, inside the window
    assert walls[0] == "01:00"
    for s in slots:
        assert s + timedelta(hours=1) <= boundary_to_utc(spring, time(4), BERLIN)


def test_dst_fall_back_uses_real_elapsed_time():
    autumn = date(2030, 10, 27)  # Europe/Berlin falls back 03:00 -> 02:00
    start, end = local_day_bounds(autumn, BERLIN)
    assert end - start == timedelta(hours=25)
    slots = generate_slots(
        q(
            day=autumn,
            tz=BERLIN,
            business_hours=LocalInterval(time(0), time(23)),
            working_hours=[LocalInterval(time(1), time(4))],
        )
    )
    # ambiguous 02:00 / 02:30 appear once (first occurrence)
    walls = local(slots, BERLIN)
    assert walls.count("02:00") == 1
    assert len(slots) == len(set(slots))


def test_local_day_bounds_regular_day():
    start, end = local_day_bounds(DAY, ALMATY)
    assert end - start == timedelta(hours=24)
    assert start == datetime(2030, 3, 3, 19, 0, tzinfo=UTC)


def test_naive_utc_interval_rejected():
    with pytest.raises(ValueError):
        UtcInterval(datetime(2030, 1, 1), datetime(2030, 1, 2))


def test_invalid_local_interval_rejected():
    with pytest.raises(ValueError):
        LocalInterval(time(12), time(11))
