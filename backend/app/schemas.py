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


# Languages enabled in the UI: confirmed in the Sarvam docs for STT, translate and TTS.
SUPPORTED_LANGUAGES = {"en-IN", "hi-IN", "te-IN", "ta-IN", "kn-IN", "bn-IN", "mr-IN"}


class SttResponse(BaseModel):
    status: Status
    text: str = ""
    language_code: str | None = None
    message: str | None = None


class TranslateRequest(BaseModel):
    text: str = Field(min_length=1, max_length=2000)
    source_language_code: str  # one of SUPPORTED_LANGUAGES, or "unknown"
    target_language_code: str


class TranslateResponse(BaseModel):
    status: Status
    original_text: str
    translated_text: str | None = None
    source_language_code: str
    target_language_code: str
    message: str | None = None


class TtsRequest(BaseModel):
    text: str = Field(min_length=1, max_length=2500)
    language_code: str
    pace: float = Field(default=1.0, ge=0.5, le=2.0)


class TtsResponse(BaseModel):
    status: Status
    audio_base64: str | None = None
    mime_type: str | None = None
    message: str | None = None
