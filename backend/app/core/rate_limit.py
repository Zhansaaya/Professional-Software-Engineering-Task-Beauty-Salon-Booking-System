"""Small in-process sliding-window rate limiter.

Limitation: state is per process. With several API replicas, put a shared limiter
(e.g. Redis-backed or at the reverse proxy) in front of the application.
"""

import threading
import time
from collections import defaultdict, deque

from fastapi import Request

from app.core.config import get_settings
from app.domain.errors import RateLimitedError


class SlidingWindowLimiter:
    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def hit(self, key: str, limit: int, window_seconds: float) -> bool:
        now = time.monotonic()
        with self._lock:
            bucket = self._hits[key]
            while bucket and bucket[0] <= now - window_seconds:
                bucket.popleft()
            if len(bucket) >= limit:
                return False
            bucket.append(now)
            if len(self._hits) > 50_000:  # crude memory bound
                self._hits = defaultdict(deque, {k: v for k, v in self._hits.items() if v})
            return True

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


limiter = SlidingWindowLimiter()


def client_ip(request: Request) -> str:
    settings = get_settings()
    if settings.trust_proxy_headers:
        forwarded = request.headers.get("x-forwarded-for")
        if forwarded:
            return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def enforce(request: Request, scope: str, limit: int, window_seconds: float, extra_key: str = "") -> None:
    if not get_settings().rate_limit_enabled:
        return
    key = f"{scope}:{client_ip(request)}:{extra_key}"
    if not limiter.hit(key, limit, window_seconds):
        raise RateLimitedError("Too many requests. Please wait a moment and try again.")


def rate_limit(scope: str, limit: int, window_seconds: float):
    """FastAPI dependency factory."""

    def dependency(request: Request) -> None:
        enforce(request, scope, limit, window_seconds)

    return dependency
