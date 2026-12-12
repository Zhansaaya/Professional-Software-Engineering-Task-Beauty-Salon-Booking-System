"""Shared test configuration.

Integration tests need a dedicated PostgreSQL database (default: salon_test). The
database name must contain "test"; the suite refuses to run against anything else
because it truncates tables between tests.
"""

import os

os.environ.setdefault("ENVIRONMENT", "test")
os.environ["DATABASE_URL"] = os.environ.get(
    "TEST_DATABASE_URL", "postgresql+psycopg://salon:salon@localhost:5432/salon_test"
)
os.environ.setdefault("SECRET_KEY", "test-secret-key-test-secret-key-0123456789")
os.environ.setdefault("RATE_LIMIT_ENABLED", "false")
os.environ.setdefault("EMAIL_PROVIDER", "console")
