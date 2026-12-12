"""Email delivery providers.

* ``console`` (default for development): logs a *safe* preview — kind, masked recipient
  and subject — never the body, which may contain a booking-management link.
* ``smtp``: real delivery through any SMTP server (Mailpit locally, or a provider such as
  Postmark, SendGrid, Mailgun or Amazon SES via their SMTP endpoints).
"""

import logging
import smtplib
import ssl
from dataclasses import dataclass
from email.message import EmailMessage
from email.utils import make_msgid
from typing import Protocol

from app.core.config import Settings, get_settings
from app.core.logging import mask_email

logger = logging.getLogger("app.notifications")


@dataclass(frozen=True)
class OutgoingEmail:
    to: str
    subject: str
    body: str
    idempotency_key: str


class EmailProvider(Protocol):
    def send(self, message: OutgoingEmail) -> None: ...


class ConsoleEmailProvider:
    def send(self, message: OutgoingEmail) -> None:
        logger.info(
            "email (console provider) to=%s subject=%r key=%s",
            mask_email(message.to),
            message.subject,
            message.idempotency_key,
        )


class SmtpEmailProvider:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    def send(self, message: OutgoingEmail) -> None:
        s = self.settings
        msg = EmailMessage()
        msg["From"] = s.email_from
        msg["To"] = message.to
        msg["Subject"] = message.subject
        msg["Message-ID"] = make_msgid(idstring=message.idempotency_key.replace(":", "."))
        msg.set_content(message.body)
        context = ssl.create_default_context()
        if s.smtp_ssl:
            client: smtplib.SMTP = smtplib.SMTP_SSL(
                s.smtp_host, s.smtp_port, timeout=s.smtp_timeout_seconds, context=context
            )
        else:
            client = smtplib.SMTP(s.smtp_host, s.smtp_port, timeout=s.smtp_timeout_seconds)
        with client:
            if s.smtp_starttls and not s.smtp_ssl:
                client.starttls(context=context)
            if s.smtp_username:
                client.login(s.smtp_username, s.smtp_password)
            client.send_message(msg)


class InMemoryEmailProvider:
    """Used by tests."""

    def __init__(self, fail: bool = False) -> None:
        self.sent: list[OutgoingEmail] = []
        self.fail = fail

    def send(self, message: OutgoingEmail) -> None:
        if self.fail:
            raise ConnectionError("simulated provider outage")
        self.sent.append(message)


_override: EmailProvider | None = None


def set_provider_override(provider: EmailProvider | None) -> None:
    global _override
    _override = provider


def get_email_provider() -> EmailProvider:
    if _override is not None:
        return _override
    settings = get_settings()
    if settings.email_provider == "smtp":
        return SmtpEmailProvider(settings)
    return ConsoleEmailProvider()
