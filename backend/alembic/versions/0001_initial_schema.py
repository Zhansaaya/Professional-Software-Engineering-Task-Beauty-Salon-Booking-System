"""Initial schema: users, sessions, catalogue, schedules, appointments, notifications, audit.

The schema is written as explicit PostgreSQL DDL so that database-level guarantees
(exclusion constraints, range types, CHECK constraints) are reviewed in one place.

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-10-25
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0001_initial_schema"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


UPGRADE_SQL = r"""
-- btree_gist lets a GiST exclusion constraint combine "=" on uuid columns with "&&" on ranges.
-- It is a trusted extension (PostgreSQL 13+), so the database owner can create it.
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Range type over local wall-clock times, used to forbid overlapping weekly schedule entries.
CREATE TYPE timerange AS RANGE (subtype = time);

CREATE TABLE users (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email           varchar(254) NOT NULL,
    full_name       varchar(120) NOT NULL,
    phone           varchar(32),
    role            varchar(20)  NOT NULL,
    password_hash   varchar(255) NOT NULL,
    is_active       boolean      NOT NULL DEFAULT true,
    last_login_at   timestamptz,
    created_at      timestamptz  NOT NULL DEFAULT now(),
    updated_at      timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT ck_users_role CHECK (role IN ('customer', 'specialist', 'admin')),
    CONSTRAINT ck_users_email_lower CHECK (email = lower(email))
);
CREATE UNIQUE INDEX uq_users_email ON users (email);

CREATE TABLE user_sessions (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    token_hash      char(64) NOT NULL,
    csrf_token      varchar(64) NOT NULL,
    created_at      timestamptz NOT NULL DEFAULT now(),
    expires_at      timestamptz NOT NULL,
    last_seen_at    timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_user_sessions_token_hash UNIQUE (token_hash),
    CONSTRAINT ck_user_sessions_expiry CHECK (expires_at > created_at)
);
CREATE INDEX ix_user_sessions_user_id ON user_sessions (user_id);
CREATE INDEX ix_user_sessions_expires_at ON user_sessions (expires_at);

CREATE TABLE salon_settings (
    id                          smallint PRIMARY KEY DEFAULT 1,
    salon_name                  varchar(120) NOT NULL,
    tagline                     varchar(200) NOT NULL DEFAULT '',
    phone                       varchar(32)  NOT NULL DEFAULT '',
    email                       varchar(254) NOT NULL DEFAULT '',
    address                     varchar(300) NOT NULL DEFAULT '',
    timezone                    varchar(64)  NOT NULL,
    currency                    char(3)      NOT NULL,
    slot_interval_minutes       integer      NOT NULL DEFAULT 15,
    min_booking_notice_minutes  integer      NOT NULL DEFAULT 60,
    max_booking_days_ahead      integer      NOT NULL DEFAULT 60,
    cancellation_deadline_hours integer      NOT NULL DEFAULT 24,
    allow_guest_booking         boolean      NOT NULL DEFAULT true,
    auto_confirm_bookings       boolean      NOT NULL DEFAULT false,
    updated_at                  timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT ck_salon_settings_singleton CHECK (id = 1),
    CONSTRAINT ck_salon_settings_slot_interval CHECK (slot_interval_minutes BETWEEN 5 AND 120),
    CONSTRAINT ck_salon_settings_notice CHECK (min_booking_notice_minutes BETWEEN 0 AND 10080),
    CONSTRAINT ck_salon_settings_days_ahead CHECK (max_booking_days_ahead BETWEEN 1 AND 365),
    CONSTRAINT ck_salon_settings_cancel CHECK (cancellation_deadline_hours BETWEEN 0 AND 720),
    CONSTRAINT ck_salon_settings_currency CHECK (currency ~ '^[A-Z]{3}$')
);

-- Salon-wide opening hours; weekday 0 = Monday ... 6 = Sunday.
CREATE TABLE business_hours (
    weekday     smallint PRIMARY KEY,
    is_closed   boolean NOT NULL DEFAULT false,
    open_time   time,
    close_time  time,
    CONSTRAINT ck_business_hours_weekday CHECK (weekday BETWEEN 0 AND 6),
    CONSTRAINT ck_business_hours_times CHECK (
        is_closed OR (open_time IS NOT NULL AND close_time IS NOT NULL AND open_time < close_time)
    )
);

-- Salon-wide holidays / closures, expressed as salon-local calendar dates.
CREATE TABLE salon_closures (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    date        date NOT NULL,
    reason      varchar(200) NOT NULL DEFAULT '',
    created_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_salon_closures_date UNIQUE (date)
);

CREATE TABLE service_categories (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug        varchar(80)  NOT NULL,
    name        varchar(80)  NOT NULL,
    sort_order  integer      NOT NULL DEFAULT 0,
    CONSTRAINT uq_service_categories_slug UNIQUE (slug)
);

CREATE TABLE services (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug              varchar(80)  NOT NULL,
    name              varchar(120) NOT NULL,
    description       text         NOT NULL DEFAULT '',
    category_id       uuid REFERENCES service_categories (id) ON DELETE SET NULL,
    price_minor       integer      NOT NULL,
    duration_minutes  integer      NOT NULL,
    buffer_minutes    integer      NOT NULL DEFAULT 0,
    is_active         boolean      NOT NULL DEFAULT true,
    sort_order        integer      NOT NULL DEFAULT 0,
    created_at        timestamptz  NOT NULL DEFAULT now(),
    updated_at        timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT uq_services_slug UNIQUE (slug),
    CONSTRAINT ck_services_price CHECK (price_minor >= 0 AND price_minor <= 1000000000),
    CONSTRAINT ck_services_duration CHECK (duration_minutes BETWEEN 5 AND 600),
    CONSTRAINT ck_services_buffer CHECK (buffer_minutes BETWEEN 0 AND 240)
);
CREATE INDEX ix_services_category_id ON services (category_id);

CREATE TABLE specialists (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id       uuid REFERENCES users (id) ON DELETE SET NULL,
    slug          varchar(80)  NOT NULL,
    display_name  varchar(120) NOT NULL,
    title         varchar(120) NOT NULL DEFAULT '',
    bio           text         NOT NULL DEFAULT '',
    is_active     boolean      NOT NULL DEFAULT true,
    sort_order    integer      NOT NULL DEFAULT 0,
    created_at    timestamptz  NOT NULL DEFAULT now(),
    updated_at    timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT uq_specialists_slug UNIQUE (slug),
    CONSTRAINT uq_specialists_user_id UNIQUE (user_id)
);

CREATE TABLE specialist_services (
    specialist_id uuid NOT NULL REFERENCES specialists (id) ON DELETE CASCADE,
    service_id    uuid NOT NULL REFERENCES services (id) ON DELETE CASCADE,
    PRIMARY KEY (specialist_id, service_id)
);
CREATE INDEX ix_specialist_services_service_id ON specialist_services (service_id);

-- Weekly recurring working hours (salon-local wall-clock time).
CREATE TABLE working_hours (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    specialist_id  uuid NOT NULL REFERENCES specialists (id) ON DELETE CASCADE,
    weekday        smallint NOT NULL,
    start_time     time NOT NULL,
    end_time       time NOT NULL,
    CONSTRAINT ck_working_hours_weekday CHECK (weekday BETWEEN 0 AND 6),
    CONSTRAINT ck_working_hours_order CHECK (start_time < end_time),
    CONSTRAINT ex_working_hours_overlap EXCLUDE USING gist (
        specialist_id WITH =,
        weekday WITH =,
        timerange(start_time, end_time, '[)') WITH &&
    )
);

-- Weekly recurring breaks (salon-local wall-clock time).
CREATE TABLE recurring_breaks (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    specialist_id  uuid NOT NULL REFERENCES specialists (id) ON DELETE CASCADE,
    weekday        smallint NOT NULL,
    start_time     time NOT NULL,
    end_time       time NOT NULL,
    CONSTRAINT ck_recurring_breaks_weekday CHECK (weekday BETWEEN 0 AND 6),
    CONSTRAINT ck_recurring_breaks_order CHECK (start_time < end_time),
    CONSTRAINT ex_recurring_breaks_overlap EXCLUDE USING gist (
        specialist_id WITH =,
        weekday WITH =,
        timerange(start_time, end_time, '[)') WITH &&
    )
);

-- One-off absences (vacation, sick leave, training) as absolute UTC instants.
CREATE TABLE time_off (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    specialist_id  uuid NOT NULL REFERENCES specialists (id) ON DELETE CASCADE,
    starts_at      timestamptz NOT NULL,
    ends_at        timestamptz NOT NULL,
    reason         varchar(200) NOT NULL DEFAULT '',
    created_at     timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_time_off_order CHECK (ends_at > starts_at)
);
CREATE INDEX ix_time_off_specialist_range ON time_off (specialist_id, starts_at, ends_at);

CREATE TABLE appointments (
    id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    reference                  varchar(16)  NOT NULL,
    customer_id                uuid REFERENCES users (id) ON DELETE SET NULL,
    contact_name               varchar(120) NOT NULL,
    contact_email              varchar(254) NOT NULL,
    contact_phone              varchar(32)  NOT NULL DEFAULT '',
    service_id                 uuid NOT NULL REFERENCES services (id) ON DELETE RESTRICT,
    specialist_id              uuid NOT NULL REFERENCES specialists (id) ON DELETE RESTRICT,
    starts_at                  timestamptz NOT NULL,
    ends_at                    timestamptz NOT NULL,
    blocked_until              timestamptz NOT NULL,
    service_name_snapshot      varchar(120) NOT NULL,
    specialist_name_snapshot   varchar(120) NOT NULL,
    price_minor_snapshot       integer      NOT NULL,
    currency_snapshot          char(3)      NOT NULL,
    duration_minutes_snapshot  integer      NOT NULL,
    buffer_minutes_snapshot    integer      NOT NULL DEFAULT 0,
    status                     varchar(20)  NOT NULL,
    is_paid                    boolean      NOT NULL DEFAULT false,
    notes                      varchar(500) NOT NULL DEFAULT '',
    source                     varchar(20)  NOT NULL DEFAULT 'online',
    is_demo                    boolean      NOT NULL DEFAULT false,
    cancelled_at               timestamptz,
    cancelled_by_id            uuid REFERENCES users (id) ON DELETE SET NULL,
    cancellation_reason        varchar(300) NOT NULL DEFAULT '',
    manage_token_hash          char(64),
    manage_token_expires_at    timestamptz,
    created_at                 timestamptz  NOT NULL DEFAULT now(),
    updated_at                 timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT uq_appointments_reference UNIQUE (reference),
    CONSTRAINT ck_appointments_status CHECK (
        status IN ('pending', 'confirmed', 'completed', 'cancelled', 'no_show')
    ),
    CONSTRAINT ck_appointments_source CHECK (source IN ('online', 'admin', 'demo')),
    CONSTRAINT ck_appointments_times CHECK (ends_at > starts_at AND blocked_until >= ends_at),
    CONSTRAINT ck_appointments_price CHECK (price_minor_snapshot >= 0),
    CONSTRAINT ck_appointments_cancel_meta CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL)),
    CONSTRAINT ck_appointments_paid CHECK (NOT is_paid OR status = 'completed'),
    -- Core guarantee: two non-cancelled appointments of one specialist never overlap.
    -- Half-open [starts_at, blocked_until) so back-to-back bookings are allowed;
    -- blocked_until = ends_at + service buffer.
    CONSTRAINT ex_appointments_no_overlap EXCLUDE USING gist (
        specialist_id WITH =,
        tstzrange(starts_at, blocked_until, '[)') WITH &&
    ) WHERE (status <> 'cancelled')
);
CREATE INDEX ix_appointments_specialist_starts ON appointments (specialist_id, starts_at);
CREATE INDEX ix_appointments_starts_at ON appointments (starts_at);
CREATE INDEX ix_appointments_customer_id ON appointments (customer_id);
CREATE INDEX ix_appointments_status ON appointments (status);
CREATE INDEX ix_appointments_contact_email ON appointments (lower(contact_email));

CREATE TABLE notifications (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    appointment_id   uuid REFERENCES appointments (id) ON DELETE CASCADE,
    kind             varchar(40)  NOT NULL,
    dedupe_key       varchar(160) NOT NULL,
    channel          varchar(20)  NOT NULL DEFAULT 'email',
    recipient        varchar(254) NOT NULL,
    subject          varchar(200) NOT NULL,
    body             text         NOT NULL,
    status           varchar(20)  NOT NULL DEFAULT 'pending',
    attempts         integer      NOT NULL DEFAULT 0,
    last_error       varchar(500) NOT NULL DEFAULT '',
    next_attempt_at  timestamptz  NOT NULL DEFAULT now(),
    sent_at          timestamptz,
    created_at       timestamptz  NOT NULL DEFAULT now(),
    updated_at       timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT uq_notifications_dedupe_key UNIQUE (dedupe_key),
    CONSTRAINT ck_notifications_kind CHECK (kind IN (
        'booking_created', 'booking_confirmed', 'booking_cancelled', 'booking_rescheduled', 'reminder'
    )),
    CONSTRAINT ck_notifications_status CHECK (status IN ('pending', 'sent', 'failed')),
    CONSTRAINT ck_notifications_attempts CHECK (attempts >= 0)
);
CREATE INDEX ix_notifications_due ON notifications (status, next_attempt_at);
CREATE INDEX ix_notifications_appointment_id ON notifications (appointment_id);

CREATE TABLE audit_events (
    id             bigserial PRIMARY KEY,
    occurred_at    timestamptz NOT NULL DEFAULT now(),
    actor_user_id  uuid REFERENCES users (id) ON DELETE SET NULL,
    actor_role     varchar(20)  NOT NULL DEFAULT 'anonymous',
    action         varchar(64)  NOT NULL,
    entity_type    varchar(40)  NOT NULL,
    entity_id      varchar(64)  NOT NULL,
    details        jsonb        NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX ix_audit_events_entity ON audit_events (entity_type, entity_id);
CREATE INDEX ix_audit_events_occurred_at ON audit_events (occurred_at);

-- Default configuration rows (not demo data): a single settings row and opening hours.
INSERT INTO salon_settings (id, salon_name, timezone, currency)
VALUES (1, 'My Salon', 'Asia/Almaty', 'KZT');

INSERT INTO business_hours (weekday, is_closed, open_time, close_time) VALUES
    (0, false, '10:00', '20:00'),
    (1, false, '10:00', '20:00'),
    (2, false, '10:00', '20:00'),
    (3, false, '10:00', '20:00'),
    (4, false, '10:00', '20:00'),
    (5, false, '10:00', '18:00'),
    (6, true,  NULL,    NULL);
"""

DOWNGRADE_SQL = r"""
DROP TABLE IF EXISTS audit_events;
DROP TABLE IF EXISTS notifications;
DROP TABLE IF EXISTS appointments;
DROP TABLE IF EXISTS time_off;
DROP TABLE IF EXISTS recurring_breaks;
DROP TABLE IF EXISTS working_hours;
DROP TABLE IF EXISTS specialist_services;
DROP TABLE IF EXISTS specialists;
DROP TABLE IF EXISTS services;
DROP TABLE IF EXISTS service_categories;
DROP TABLE IF EXISTS salon_closures;
DROP TABLE IF EXISTS business_hours;
DROP TABLE IF EXISTS salon_settings;
DROP TABLE IF EXISTS user_sessions;
DROP TABLE IF EXISTS users;
DROP TYPE IF EXISTS timerange;
"""


def split_statements(sql: str) -> list[str]:
    """Split the script on statement-terminating semicolons (the DDL above has no ';' in literals)."""
    lines = [line for line in sql.splitlines() if not line.strip().startswith("--")]
    return [stmt.strip() for stmt in "\n".join(lines).split(";\n") if stmt.strip().rstrip(";")]


def upgrade() -> None:
    for statement in split_statements(UPGRADE_SQL):
        op.execute(statement.rstrip(";"))


def downgrade() -> None:
    for statement in split_statements(DOWNGRADE_SQL):
        op.execute(statement.rstrip(";"))
