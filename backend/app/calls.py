"""Room codes (in memory only) and LiveKit access tokens."""
from __future__ import annotations

import re
import secrets
import threading
import uuid
from datetime import timedelta

from livekit import api

from .config import settings

CODE_PATTERN = re.compile(r"^\d{6}$")
TOKEN_TTL = timedelta(hours=2)

_codes: set[str] = set()
_lock = threading.Lock()


def room_name(code: str) -> str:
    return f"vaanisetu-{code}"


def create_code() -> str:
    """Create a random 6-digit numeric code that is not already in use."""
    with _lock:
        while True:
            code = f"{secrets.randbelow(1_000_000):06d}"
            if code not in _codes:
                _codes.add(code)
                return code


def is_valid_format(code: str) -> bool:
    return bool(CODE_PATTERN.fullmatch(code))


def code_exists(code: str) -> bool:
    with _lock:
        return code in _codes


def issue_token(code: str, display_name: str) -> str:
    """Token that can join only this call's room, valid for 2 hours."""
    token = (
        api.AccessToken(settings.livekit_api_key, settings.livekit_api_secret)
        .with_identity(str(uuid.uuid4()))
        .with_name(display_name)
        .with_ttl(TOKEN_TTL)
        .with_grants(
            api.VideoGrants(
                room_join=True,
                room=room_name(code),
                can_publish=True,
                can_subscribe=True,
                can_publish_data=True,
            )
        )
    )
    return token.to_jwt()
