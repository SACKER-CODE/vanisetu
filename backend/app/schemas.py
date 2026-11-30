"""Pydantic models shared by routes."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel

CapabilityState = Literal["live", "not_configured"]

Status = Literal[
    "success", "partial", "low_confidence", "failed", "unsupported", "cancelled", "not_configured"
]


class Capabilities(BaseModel):
    livekit: CapabilityState
    stt: CapabilityState
    translate: CapabilityState
    tts: CapabilityState
    llm: CapabilityState


class HealthResponse(BaseModel):
    ok: bool
    capabilities: Capabilities
