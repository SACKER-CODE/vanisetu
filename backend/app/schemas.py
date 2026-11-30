"""Pydantic models shared by routes."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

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


class CreateCallResponse(BaseModel):
    code: str


class TokenRequest(BaseModel):
    display_name: str = Field(min_length=1, max_length=40)


class TokenResponse(BaseModel):
    token: str
    livekit_url: str


class ErrorResponse(BaseModel):
    status: Status
    message: str
