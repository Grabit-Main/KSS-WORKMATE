"""
JARVIS 2.0 Security Utilities
- Sliding-window per-user rate limiter
- Input validation & control-character sanitization
- Secret redaction so tokens/passwords/keys never enter LLM prompts or logs
"""
import re
import time
from collections import defaultdict, deque
from fastapi import HTTPException, status

_RATE_BUCKETS: dict[str, deque[float]] = defaultdict(deque)

SECRET_PATTERNS = [
    re.compile(r"Bearer\s+[A-Za-z0-9\-_\.]+", re.IGNORECASE),
    re.compile(r"eyJ[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+"),
    re.compile(r"(sk|AIza|ghp|sb_publishable|sb_secret)[A-Za-z0-9\-_]{10,}"),
]


def sanitize_user_text(text: str, max_length: int = 2000) -> str:
    if not isinstance(text, str):
        raise HTTPException(status_code=400, detail="Message must be a string.")
    cleaned = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", "", text).strip()
    if not cleaned:
        raise HTTPException(status_code=400, detail="Message cannot be empty.")
    if len(cleaned) > max_length:
        cleaned = cleaned[:max_length]
    for pat in SECRET_PATTERNS:
        cleaned = pat.sub("[REDACTED]", cleaned)
    return cleaned


def enforce_rate_limit(user_id: str, max_requests: int, window_seconds: int) -> None:
    now = time.monotonic()
    bucket = _RATE_BUCKETS[user_id]
    cutoff = now - window_seconds
    while bucket and bucket[0] < cutoff:
        bucket.popleft()
    if len(bucket) >= max_requests:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many JARVIS requests. Please wait a moment and try again.",
        )
    bucket.append(now)
