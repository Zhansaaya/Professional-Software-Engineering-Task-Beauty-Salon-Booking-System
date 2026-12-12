"""Operational commands.

python -m app.cli create-admin --email owner@example.com --name "Salon Owner"
python -m app.cli seed-demo [--with-demo-accounts]
python -m app.cli worker [--once]
"""

import argparse
import getpass
import logging
import os
import signal
import sys
import time

from sqlalchemy import select

from app.core.config import get_settings
from app.core.logging import configure_logging
from app.db.session import SessionLocal
from app.domain.status import Role
from app.models import User
from app.services import audit
from app.services.auth import create_user, normalize_email

logger = logging.getLogger("app.cli")


def _read_password(env_var: str) -> str:
    password = os.environ.get(env_var)
    if password:
        return password
    if not sys.stdin.isatty():
        raise SystemExit(f"Set {env_var} or run interactively to enter a password.")
    first = getpass.getpass("Password (min 10 chars, letters and digits): ")
    second = getpass.getpass("Repeat password: ")
    if first != second:
        raise SystemExit("Passwords do not match.")
    return first


def _check_password(password: str) -> None:
    if len(password) < 10 or password.isdigit() or password.isalpha():
        raise SystemExit("Password must be at least 10 characters and mix letters with digits or symbols.")


def cmd_create_admin(args: argparse.Namespace) -> None:
    email = normalize_email(args.email)
    with SessionLocal() as db:
        existing = db.scalars(select(User).where(User.email == email)).one_or_none()
        if existing is not None:
            if not args.promote_existing:
                raise SystemExit(
                    f"An account with {email} already exists (role: {existing.role}). "
                    "Re-run with --promote-existing to grant it administrator rights explicitly."
                )
            previous = existing.role
            existing.role = Role.ADMIN.value
            audit.record(
                db,
                actor=None,
                action="user.promoted_to_admin",
                entity_type="user",
                entity_id=existing.id,
                details={"previous_role": previous, "via": "cli"},
            )
            db.commit()
            print(f"Promoted {email} to administrator.")
            return
        password = _read_password("ADMIN_PASSWORD")
        _check_password(password)
        user = create_user(db, email=email, password=password, full_name=args.name, phone=None, role=Role.ADMIN)
        audit.record(
            db, actor=None, action="user.admin_created", entity_type="user", entity_id=user.id, details={"via": "cli"}
        )
        db.commit()
        print(f"Administrator {email} created.")


def cmd_seed_demo(args: argparse.Namespace) -> None:
    from app.seed import seed_demo

    with SessionLocal() as db:
        report = seed_demo(db, with_accounts=args.with_demo_accounts, password=os.environ.get("DEMO_ACCOUNT_PASSWORD"))
    for line in report:
        print(line)


def cmd_worker(args: argparse.Namespace) -> None:
    from app.notifications.service import dispatch_due, enqueue_reminders

    settings = get_settings()
    stopping = False

    def stop(*_: object) -> None:
        nonlocal stopping
        stopping = True
        logger.info("worker stopping")

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    logger.info("notification worker started (poll every %ss)", settings.worker_poll_seconds)
    while not stopping:
        try:
            with SessionLocal() as db:
                queued = enqueue_reminders(db)
            sent = dispatch_due(SessionLocal, limit=50)
            if queued or sent:
                logger.info("reminders queued=%s emails sent=%s", queued, sent)
        except Exception:
            logger.exception("worker iteration failed")
        if args.once:
            break
        for _ in range(settings.worker_poll_seconds):
            if stopping:
                break
            time.sleep(1)


def main(argv: list[str] | None = None) -> None:
    configure_logging(get_settings().log_level)
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    sub = parser.add_subparsers(dest="command", required=True)

    p_admin = sub.add_parser(
        "create-admin", help="Create the first administrator (password via prompt or ADMIN_PASSWORD)"
    )
    p_admin.add_argument("--email", required=True)
    p_admin.add_argument("--name", default="Administrator")
    p_admin.add_argument("--promote-existing", action="store_true", help="Explicitly promote an existing account")
    p_admin.set_defaults(func=cmd_create_admin)

    p_seed = sub.add_parser("seed-demo", help="Idempotently load demo services, specialists, schedules and bookings")
    p_seed.add_argument(
        "--with-demo-accounts",
        action="store_true",
        help="Also create demo specialist/customer logins (password from DEMO_ACCOUNT_PASSWORD or generated)",
    )
    p_seed.set_defaults(func=cmd_seed_demo)

    p_worker = sub.add_parser("worker", help="Send queued emails and schedule reminders")
    p_worker.add_argument("--once", action="store_true", help="Run a single iteration and exit")
    p_worker.set_defaults(func=cmd_worker)

    args = parser.parse_args(argv)
    args.func(args)


if __name__ == "__main__":
    main()
