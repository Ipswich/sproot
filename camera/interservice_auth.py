"""Checks that a request comes from a Sproot server that has the same key."""

import hashlib
import hmac
import os
from datetime import datetime, timedelta, timezone
from typing import Optional


def load_key() -> str:
    key = os.environ.get("INTERSERVICE_AUTHENTICATION_KEY", "")
    if key == "":
        raise ValueError(
            "CAMERA_REQUIRE_AUTHENTICATION is on, but INTERSERVICE_AUTHENTICATION_KEY is not set"
        )
    return key


def generate_token(key: str, now: datetime) -> str:
    """The same token as `generateInterserviceAuthenticationToken` in `common`: it changes at half past each hour."""
    nearest_hour = (now.astimezone(timezone.utc) + timedelta(minutes=30)).replace(
        minute=0, second=0, microsecond=0
    )
    message = nearest_hour.strftime("%Y-%m-%dT%H:%M:%S.000Z")
    return hmac.new(key.encode(), message.encode(), hashlib.sha256).hexdigest()


def is_authorized(key: str, authorization: Optional[bytes], now: datetime) -> bool:
    """Also accepts the previous and next hour's token, so the two clocks can be up to an hour apart."""
    scheme, _, token = (authorization or b"").partition(b" ")
    if scheme.lower() != b"bearer":
        return False
    accepted = [generate_token(key, now + timedelta(hours=offset)) for offset in (-1, 0, 1)]
    return any([hmac.compare_digest(candidate.encode(), token) for candidate in accepted])


class InterserviceAuthMiddleware:
    """Answers 401 to requests without a valid token. It covers every path, including unknown ones."""

    def __init__(self, app, key: str) -> None:
        self.app = app
        self.key = key

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http" or is_authorized(
            self.key,
            dict(scope["headers"]).get(b"authorization"),
            datetime.now(timezone.utc),
        ):
            await self.app(scope, receive, send)
            return

        body = b'{"detail":"A valid interservice authentication token is required"}'
        await send(
            {
                "type": "http.response.start",
                "status": 401,
                "headers": [
                    (b"content-type", b"application/json"),
                    (b"content-length", str(len(body)).encode()),
                    (b"www-authenticate", b'Bearer realm="Sproot Camera"'),
                ],
            }
        )
        await send({"type": "http.response.body", "body": body})
