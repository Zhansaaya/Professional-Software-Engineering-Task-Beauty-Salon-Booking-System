# Salon Booking System

A full-stack booking platform for a beauty salon: a public website with live availability and a multi-step booking flow, self-service booking management, a specialist schedule, and an administrator dashboard for the calendar, services, team, schedules, customers and business settings.

> **Status:** the core scheduling logic, database schema and concurrency guarantees are covered by tests. See [Project status](#project-status) before deploying.

---

## Contents

- [Key features](#key-features)
- [Technology stack](#technology-stack)
- [Architecture](#architecture)
- [Database model](#database-model)
- [Booking and conflict prevention](#booking-and-conflict-prevention)
- [Appointment lifecycle](#appointment-lifecycle)
- [Authentication and authorisation](#authentication-and-authorisation)
- [Time zone strategy](#time-zone-strategy)
- [Notifications](#notifications)
- [Getting started](#getting-started)
- [Environment variables](#environment-variables)
- [Tests and quality checks](#tests-and-quality-checks)
- [API overview and examples](#api-overview-and-examples)
- [Security notes](#security-notes)
- [Implemented vs. planned](#implemented-vs-planned)
- [Project status](#project-status)
- [Troubleshooting](#troubleshooting)

## Key features

**Public site**
- Home page with value proposition, featured services, team, opening hours and contact details.
- Service menu with category filter; inactive or unstaffed services are shown as unavailable.
- Team page with specialties and typical working hours.
- Six-step booking: service → specialist (or "any available") → date → time → contact details → review. Selections are preserved when going back; each step is validated; double submission is prevented.
- Live availability from the backend; if the slot is taken meanwhile, the user is sent back to the time step with an explanation.
- Confirmation page with booking reference and a private management link.

**Customers**
- Optional account (registration, login, logout, profile, password change). Guest booking can be switched off by the salon.
- Manage a booking via the emailed link (token in the URL fragment) or the account: view status, see the cancellation deadline, cancel or reschedule within the policy.

**Specialists**
- Own schedule (7-day view), client details needed for the visit, permitted status updates (confirm, complete, no-show), working hours, breaks and time off.

**Administrators**
- Overview: today, upcoming, completed, cancelled, no-shows, revenue from paid completed visits, unpaid completed visits, operational alerts.
- Calendar: day (per-specialist timeline), week and month views; filter by specialist and status; create, reschedule (incl. to another specialist), confirm, cancel, complete, mark paid.
- Appointment list with search, filters and pagination.
- Services: create/edit, category, price, duration, buffer, active flag.
- Specialists: profile, service assignment, weekly working hours and breaks, time off, sign-in account.
- Customers: search, booking history (guests and registered clients).
- Business settings: salon details, IANA time zone, currency, opening hours, closures/holidays, slot interval, minimum notice, booking horizon, cancellation deadline, guest booking, auto-confirm.
- Email notification log with retry.

## Technology stack

| Layer | Technology |
| --- | --- |
| Frontend | React 18, TypeScript (strict), Vite 5, React Router 6, TanStack Query 5, React Hook Form + Zod, react-day-picker 9, Tailwind CSS 3, self-hosted fonts via Fontsource |
| Backend | Python 3.12+, FastAPI, Pydantic 2, SQLAlchemy 2, Alembic, psycopg 3, Argon2 (argon2-cffi) |
| Database | PostgreSQL 16 (btree_gist, range types, exclusion constraints) |
| Tooling | Ruff, Pytest + HTTPX (TestClient), ESLint 9, Prettier, Vitest + Testing Library |
| Infra | Docker, Docker Compose, nginx, Mailpit (local email inbox) |

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    SPA[React SPA]
  end
  subgraph Web["nginx (frontend container)"]
    Static[Static files]
    Proxy[/api proxy/]
  end
  subgraph API["FastAPI (backend container)"]
    Routes[Routers /api/v1] --> Services[Business services]
    Services --> Engine[Pure slot engine]
    Services --> Outbox[(Notification outbox)]
  end
  Worker[Notification worker] --> Outbox
  Worker --> SMTP[SMTP / Mailpit]
  SPA --> Static
  SPA -->|same-origin, cookies| Proxy --> Routes
  Services --> DB[(PostgreSQL)]
  Outbox --- DB
```

```
backend/
  app/
    api/            deps (auth, CSRF, roles), error handlers, v1 routers
    core/           settings, security (hashing, tokens), rate limiting, logging
    db/             SQLAlchemy base and session
    domain/         framework-free rules: errors, status transitions, cancellation policy
    models/         ORM models
    notifications/  email providers and the outbox service
    scheduling/     pure slot-generation engine (no DB, fully unit-tested)
    schemas/        Pydantic request/response models
    services/       availability, booking, auth, audit, salon settings
    cli.py          create-admin, seed-demo, worker
    seed.py         idempotent demo data
  alembic/          migrations (authoritative schema)
  tests/unit        pure tests (no database)
  tests/integration API + database tests (PostgreSQL)
frontend/
  src/
    api/            fetch client (CSRF, errors) and typed endpoints
    app/            providers, routes
    components/     design system (ui/) and layouts
    features/       auth, booking, services, specialists, customer, admin, specialist-dashboard
    lib/            date/time, money, formatting, status rules, validation
    types/          API types
```

## Database model

| Table | Purpose |
| --- | --- |
| `users` | Accounts with role `customer`, `specialist` or `admin`; Argon2 password hash; lower-cased unique email. |
| `user_sessions` | Server-side sessions: HMAC of the session token, per-session CSRF token, expiry. |
| `salon_settings` | Singleton row: name, contacts, IANA time zone, currency, booking rules. |
| `business_hours` | Opening hours per weekday (0 = Monday). |
| `salon_closures` | Holidays as salon-local dates. |
| `service_categories`, `services` | Catalogue. Prices are **integer minor units** (`price_minor`), never floats. |
| `specialists`, `specialist_services` | Team and which services each person provides. |
| `working_hours`, `recurring_breaks` | Weekly schedules; a GiST exclusion constraint over a custom `timerange` forbids overlaps per specialist and weekday. |
| `time_off` | One-off absences as UTC instants. |
| `appointments` | Bookings with snapshots of service name, specialist name, price, currency, duration and buffer; status; cancellation metadata; hashed management token. |
| `notifications` | Email outbox with status, attempts, last error and a unique `dedupe_key`. |
| `audit_events` | Who changed what (admin edits, status changes, reschedules, logins-related changes). |

Deletion rules: appointments are never deleted. Services and specialists referenced by appointments cannot be deleted (`ON DELETE RESTRICT`); they are deactivated instead. Editing a service never changes past bookings because of the snapshots.

## Booking and conflict prevention

1. **Server-side availability.** The client sends only `service_id`, optional `specialist_id`, `starts_at` and contact details. Price, duration, buffer and specialist eligibility are always read from the database.
2. **Slot engine** (`app/scheduling/engine.py`, pure functions): opening windows = working hours ∩ business hours; a slot reserves `duration + buffer`; the whole block must fit the window and must not touch breaks, time off or other non-cancelled appointments; starts are aligned to the slot interval from local midnight; minimum notice and booking horizon are applied; salon closures remove the day.
3. **Revalidation on write.** Create and reschedule recompute the slots for that specialist and day and require the requested start to be one of them.
4. **Locking.** The chosen specialist row is locked with `SELECT … FOR UPDATE`, so concurrent bookings for one specialist are serialised; the second transaction re-checks after the first commits and receives `409 slot_unavailable`.
5. **Database guarantee.** `ex_appointments_no_overlap` is a PostgreSQL exclusion constraint on `(specialist_id WITH =, tstzrange(starts_at, blocked_until, '[)') WITH &&)` for non-cancelled rows. Even code that bypasses the service layer cannot store overlapping appointments. Intervals are half-open, so back-to-back bookings are allowed; `blocked_until = ends_at + buffer`.

"Any specialist" bookings try every qualified, active specialist in a fixed order and lock the first one that is free.

## Appointment lifecycle

```
pending ──► confirmed ──► completed
   │            │  └────► no_show
   └──► cancelled ◄┘
```

| Rule | Enforced in |
| --- | --- |
| `completed`, `cancelled`, `no_show` are terminal. | `app/domain/status.py` |
| `completed` / `no_show` only after the start time. | same |
| Customers may only cancel (and reschedule) — and only until `cancellation_deadline_hours` before the start. | `status.py`, `policy.py` |
| Specialists may confirm, complete and mark no-show — only on their own appointments. | `status.py`, specialist router |
| Administrators may perform every permitted transition and are not bound by the customer deadline. | `status.py` |
| Only completed visits can be marked paid (also a DB `CHECK`). | `booking.set_payment`, migration |

Revenue on the dashboard counts only `completed` **and** paid visits in the current salon-local month. Unpaid completed visits are shown separately; cancelled and no-show visits never count.

## Authentication and authorisation

- **Sessions:** opaque 256-bit tokens in an `HttpOnly` cookie (`Secure` configurable and required in production, `SameSite=Lax` by default). Only an HMAC-SHA256 of the token is stored. Default lifetime 7 days (`SESSION_TTL_HOURS`). Logout deletes the session; a password change revokes all sessions.
- **CSRF:** every state-changing request authenticated by the cookie must send `X-CSRF-Token` equal to the session's CSRF token (provided in a readable cookie and in `/auth/me`).
- **Passwords:** Argon2id via argon2-cffi; minimum 10 characters mixing letters with digits/symbols; constant-time comparison and a dummy hash for unknown emails.
- **Roles:** checked on the server for every protected endpoint (`require_admin`, `current_specialist`, `require_customer`). Resource-level checks: customers see only their own bookings; specialists only their own appointments (others return `404`).
- **Booking links:** high-entropy token, stored hashed, valid until 7 days after the appointment (`MANAGE_TOKEN_GRACE_DAYS`). The token is in the URL fragment (`/manage/BK-XXXX#token=…`), which browsers do not send to servers, and is passed to the API in the `X-Booking-Token` header. Wrong reference, wrong token and expired token all return the same `404`.
- **Rate limiting:** in-process sliding window on login (per IP and per email), registration, booking creation, booking lookup/changes and availability endpoints.
- **First administrator:** created from the command line only — there are no default credentials and self-registration can never create staff accounts.

## Time zone strategy

- All instants are stored as `timestamptz` and returned as ISO-8601 UTC strings ending in `Z`. Incoming timestamps without an offset are rejected.
- The salon's IANA time zone (`salon_settings.timezone`, default `Asia/Almaty`) defines what a "day", opening hours and schedules mean. UTC offsets such as `+05:00` are rejected.
- The frontend always formats instants with `Intl.DateTimeFormat({ timeZone: salonTz })` — never in the browser's zone. The date picker deals in calendar dates (`YYYY-MM-DD`) only.
- DST: a nonexistent local time (spring-forward gap) is never offered; an ambiguous time (fall-back) resolves to its first occurrence; durations are real elapsed time. Unit tests cover Europe/Berlin transitions.
- Admin calendar and lists filter by salon-local dates converted to UTC day bounds (tested with an appointment at 00:30 local that falls on the previous UTC day).

## Notifications

- Events: booking created, confirmed, cancelled, rescheduled, and reminders (default 24 h before).
- **Outbox pattern:** notifications are inserted in the same transaction as the booking change, so a failing email provider never blocks or rolls back a booking.
- **Delivery:** right after the request a background task attempts delivery; the **worker** (`python -m app.cli worker`, its own container in Compose) retries failed emails with exponential backoff up to `NOTIFICATION_MAX_ATTEMPTS`, then marks them `failed` (visible and retryable in the admin UI). Rows are locked with `SKIP LOCKED`, so several workers are safe.
- **Reminders** are queued by the worker; the dedupe key includes the start time, so polling never sends duplicates and a rescheduled visit gets a new reminder. **Reminders are only sent while the worker is running.**
- **Providers:** `console` (logs kind, masked recipient and subject — never the body), `smtp` (any SMTP server). Docker Compose ships Mailpit; open http://localhost:8025 to read emails.
- Bodies containing a management link are replaced after successful delivery.
- **Real email:** set `EMAIL_PROVIDER=smtp` and your provider's SMTP settings (e.g. `SMTP_HOST=smtp.postmarkapp.com`, `SMTP_PORT=587`, `SMTP_STARTTLS=true`, `SMTP_USERNAME`, `SMTP_PASSWORD`, and an `EMAIL_FROM` on a verified domain).
- Limitation: delivery is at-least-once; a crash between the SMTP hand-off and the database commit can cause one duplicate (the `Message-ID` is derived from the dedupe key). SMS is not implemented.

## Getting started

### Prerequisites

- Docker Desktop **or**: Python 3.12+, Node.js 20+ (22 recommended), PostgreSQL 16.

### Option A — Docker Compose

```bash
cp .env.example .env            # Windows PowerShell: Copy-Item .env.example .env
# edit .env: set POSTGRES_PASSWORD and SECRET_KEY
docker compose up --build -d
docker compose exec backend python -m app.cli seed-demo --with-demo-accounts   # optional demo data
docker compose exec backend python -m app.cli create-admin --email you@example.com --name "Your Name"
```

| URL | What |
| --- | --- |
| http://localhost:8080 | Website and dashboards |
| http://localhost:8000/api/docs | OpenAPI (Swagger UI) |
| http://localhost:8025 | Mailpit inbox |

Migrations run automatically in the one-shot `migrate` service before the API and worker start.

### Option B — run on the host

```bash
# Database (once)
createuser -P salon                 # choose a password
createdb -O salon salon
createdb -O salon salon_test

# Backend
cd backend
python -m venv .venv
source .venv/bin/activate           # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
cp .env.example .env                # set DATABASE_URL, TEST_DATABASE_URL and SECRET_KEY
alembic upgrade head
python -m app.cli seed-demo --with-demo-accounts      # optional
python -m app.cli create-admin --email you@example.com --name "Your Name"
uvicorn app.main:app --reload --port 8000
python -m app.cli worker            # second terminal: emails and reminders

# Frontend (third terminal)
cd frontend
npm install
npm run dev                         # http://localhost:5173 (proxies /api to :8000)
```

### Database migrations

```bash
alembic upgrade head        # apply
alembic downgrade -1        # roll back one revision
alembic revision -m "describe change"   # new migration (write the DDL explicitly)
```

The application never creates tables on startup.

### Demo data

`python -m app.cli seed-demo` is idempotent: it adds missing demo categories, services, four specialists with weekly schedules and a set of future and past demo bookings (only if no demo bookings exist yet). All names are fictional, emails use `@example.com`, bookings are flagged `is_demo`, and the salon name is set to "Maison Ivoire (demo)" **only if the settings still hold the migration default** — real settings are never overwritten.

`--with-demo-accounts` additionally creates `<name>.specialist.demo@example.com` logins for each specialist and `customer.demo@example.com`. The password is taken from `DEMO_ACCOUNT_PASSWORD` or generated and printed once.

### First administrator

```bash
python -m app.cli create-admin --email owner@example.com --name "Salon Owner"
```

You are prompted for the password (or set `ADMIN_PASSWORD` for non-interactive use, e.g. in CI). An existing account is never promoted silently; use `--promote-existing` to do so explicitly. Both actions are written to the audit log.

## Environment variables

Backend (`backend/.env`, or the root `.env` for Compose):

| Variable | Default | Description |
| --- | --- | --- |
| `ENVIRONMENT` | `development` | `production` enforces `COOKIE_SECURE=true` and a non-placeholder `SECRET_KEY`. |
| `DATABASE_URL` | local `salon` DB | SQLAlchemy URL (`postgresql+psycopg://…`). |
| `SECRET_KEY` | — (required) | ≥ 32 chars; keys the HMAC for session and booking tokens. |
| `FRONTEND_URL` | `http://localhost:5173` | Used for links in emails. |
| `CORS_ORIGINS` | `http://localhost:5173` | Comma-separated; only needed if the SPA is served from another origin. |
| `SESSION_TTL_HOURS` | `168` | Session lifetime. |
| `COOKIE_SECURE` / `COOKIE_SAMESITE` | `false` / `lax` | Cookie flags. |
| `MANAGE_TOKEN_GRACE_DAYS` | `7` | Booking link validity after the appointment ends. |
| `RATE_LIMIT_ENABLED` | `true` | In-process rate limiting. |
| `TRUST_PROXY_HEADERS` | `false` | Use `X-Forwarded-For` (only behind a proxy that overwrites it). |
| `MAX_REQUEST_BODY_BYTES` | `65536` | Request size limit. |
| `EMAIL_PROVIDER` | `console` | `console` or `smtp`. |
| `EMAIL_FROM`, `SMTP_*` | Mailpit-friendly | SMTP host/port/credentials, `SMTP_STARTTLS`, `SMTP_SSL`. |
| `NOTIFICATION_MAX_ATTEMPTS` | `5` | Retries before `failed`. |
| `REMINDER_HOURS_BEFORE` | `24` | Reminder window. |
| `WORKER_POLL_SECONDS` | `15` | Worker interval. |
| `TEST_DATABASE_URL` | `…/salon_test` | Test database (name must contain `test`). |

Compose-only: `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`. The frontend has no secrets and no environment variables (`VITE_API_PROXY_TARGET` optionally changes the dev proxy target).

## Tests and quality checks

```bash
# Backend (from backend/)
pytest tests/unit            # pure logic, no database
pytest                       # everything; needs TEST_DATABASE_URL
ruff check . && ruff format --check .

# Frontend (from frontend/)
npm test                     # Vitest
npm run typecheck
npm run lint
npm run format:check
npm run build
```

Backend tests cover: registration/login, invalid credentials, CSRF, session expiry, password change, rate limiting, RBAC and resource-level access, service validation, specialist eligibility, slot generation, working hours/breaks/buffers/time off/closures, overlapping and back-to-back bookings, **concurrent booking attempts (8 parallel requests → exactly one 201)**, the database exclusion constraint itself, cancellation deadlines, rescheduling conflicts, status transitions, revenue rules, time zones and local-date filtering, DST handling, history preservation, notification queuing/failure/retry/reminders, seeding idempotency, error format and body size limits.

Frontend tests cover: the full booking flow against a mocked API (incl. what is sent to the server), the "slot taken" recovery path, form validation, login errors, redirects for anonymous users, role-based access messages, error states, and the pure date/money/status/wizard logic.

A GitHub Actions workflow (`.github/workflows/ci.yml`) runs all of the above with a PostgreSQL service.

## API overview and examples

Base path `/api/v1`. Errors always look like:

```json
{ "error": { "code": "slot_unavailable", "message": "The selected time is no longer available…", "details": null } }
```

| Area | Endpoints |
| --- | --- |
| Health | `GET /health/live`, `GET /health/ready` |
| Auth | `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `PATCH /auth/me`, `POST /auth/password` |
| Public | `GET /salon`, `GET /service-categories`, `GET /services`, `GET /services/{id}`, `GET /specialists`, `GET /availability/slots`, `GET /availability/dates` |
| Bookings | `POST /bookings`, `GET /bookings/{reference}`, `POST /bookings/{reference}/cancel`, `POST /bookings/{reference}/reschedule`, `GET /me/appointments` |
| Specialist | `GET /specialist/me`, `GET /specialist/time-off`, `GET /specialist/appointments`, `POST /specialist/appointments/{id}/status` |
| Admin | `GET /admin/overview`, `GET/POST /admin/appointments`, `GET /admin/calendar`, `GET /admin/appointments/{id}`, `POST …/{id}/reschedule`, `POST …/{id}/status`, `POST …/{id}/payment`, `GET/POST /admin/service-categories`, `GET/POST /admin/services`, `PATCH /admin/services/{id}`, `GET/POST /admin/specialists`, `GET/PATCH /admin/specialists/{id}`, `PUT …/{id}/services`, `PUT …/{id}/schedule`, `GET/POST …/{id}/time-off`, `DELETE …/{id}/time-off/{tid}`, `POST …/{id}/account`, `GET /admin/customers`, `GET /admin/customers/history`, `GET/PUT /admin/settings`, `GET/PUT /admin/business-hours`, `GET/POST /admin/closures`, `DELETE /admin/closures/{id}`, `GET /admin/notifications`, `POST /admin/notifications/{id}/retry`, `GET /admin/audit` |

Full, generated documentation: http://localhost:8000/api/docs (or `/api/redoc`).

```bash
# Free times for a service on a salon-local date (any specialist)
curl "http://localhost:8000/api/v1/availability/slots?service_id=<uuid>&date=2030-03-04"

# Book as a guest (price and duration are decided by the server)
curl -X POST http://localhost:8000/api/v1/bookings -H "Content-Type: application/json" -d '{
  "service_id": "<uuid>", "specialist_id": null, "starts_at": "2030-03-04T05:00:00Z",
  "contact": {"name": "Dana", "email": "dana@example.com", "phone": "+7 700 000 0000"}, "notes": ""
}'

# Look up / cancel with the management token
curl http://localhost:8000/api/v1/bookings/BK-XXXXXXXX -H "X-Booking-Token: <token>"
curl -X POST http://localhost:8000/api/v1/bookings/BK-XXXXXXXX/cancel \
  -H "X-Booking-Token: <token>" -H "Content-Type: application/json" -d '{"reason": "Plans changed"}'

# Admin: sign in (stores cookies), then send the CSRF token on writes
curl -c jar.txt -X POST http://localhost:8000/api/v1/auth/login -H "Content-Type: application/json" \
  -d '{"email": "owner@example.com", "password": "…"}'          # response contains csrf_token
curl -b jar.txt -X POST http://localhost:8000/api/v1/admin/appointments/<id>/status \
  -H "X-CSRF-Token: <csrf_token>" -H "Content-Type: application/json" -d '{"status": "confirmed"}'
```

## Security notes

Implemented: Argon2id hashing, hashed session and booking tokens, HttpOnly/SameSite cookies with `Secure` enforced in production, CSRF tokens, server-side RBAC and resource checks, uniform 404s against enumeration, ORM-parameterised queries, Pydantic validation with length limits, 64 KB body limit, rate limiting, security headers (API and nginx incl. CSP), production-safe error responses without stack traces, masked email addresses in logs and no tokens or passwords in logs, audit log for administrative changes, and no secrets in the repository.

Not implemented: TLS termination (put the stack behind HTTPS and set `ENVIRONMENT=production`, `COOKIE_SECURE=true`); a shared rate limiter for multiple API replicas (the built-in one is per process); account lockout and email verification; 2FA for staff; password reset by email; GDPR-style data export/erasure tooling; backups and monitoring. **This is not a security-audited system.**

## Implemented vs. planned

| Status | Feature |
| --- | --- |
| Implemented | Public site, multi-step booking, guest/account booking, booking management link, cancellation/rescheduling policy |
| Implemented | Specialist dashboard with permitted status updates |
| Implemented | Admin overview, calendar (day/week/month), appointment list, services, categories, specialists, schedules, time off, specialist accounts, customers, settings, opening hours, closures, notification log, audit API |
| Implemented | PostgreSQL schema with exclusion constraints, Alembic migration, idempotent seed, CLI |
| Implemented | Email outbox, background delivery, worker with retries and reminders, console/SMTP providers, Mailpit |
| Implemented | Docker Compose (db, migrate, backend, worker, frontend, mailpit), CI workflow |
| Planned | Password reset and email verification; audit log UI; drag-and-drop calendar; deposits/online payments; SMS/WhatsApp reminders; multi-location salons; i18n of the UI (currently English) |

## Project status

- The PostgreSQL schema, the exclusion constraint and concurrent booking behaviour (parallel transactions for one slot → exactly one succeeds) have been exercised against PostgreSQL 16.
- Unit tests for the slot engine (including DST transitions), status transitions and the cancellation policy pass.
- Integration tests, frontend component tests, linting and the production build are configured and run in CI (`.github/workflows/ci.yml`).
- Run `npm install` once and commit the generated `package-lock.json` for reproducible frontend builds.

## Troubleshooting

- **`SECRET_KEY` field required** — create `backend/.env` from `.env.example` (or export the variable).
- **`permission denied to create extension "btree_gist"`** — on PostgreSQL < 13, or if the extension is restricted, run `CREATE EXTENSION btree_gist;` once as a superuser in each database.
- **Tests exit with "Refusing to run destructive tests"** — `TEST_DATABASE_URL` must point to a database whose name contains `test`.
- **Login works but every change returns `csrf_failed`** — the client must send `X-CSRF-Token`; the frontend reads it from the `salon_csrf` cookie, which requires the SPA and API on the same origin (use the Vite proxy or nginx).
- **Cookies not set in production** — with `COOKIE_SECURE=true` the site must be served over HTTPS.
- **No emails** — with `EMAIL_PROVIDER=console` emails are only logged; use `smtp` + Mailpit (`localhost:8025`). Reminders need the worker running.
- **No free times shown** — check that the specialist has working hours, the service is assigned to them, opening hours cover those hours, the day is not a closure, and the minimum notice/booking horizon allow it.
- **Port already in use** — change the published ports in `docker-compose.yml`.
