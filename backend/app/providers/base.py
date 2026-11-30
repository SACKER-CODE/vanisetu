"""Provider interfaces. Routes depend on these, never on a concrete vendor."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol

# Shared status vocabulary (see SPEC section 6).
SUCCESS = "success"
FAILED = "failed"
UNSUPPORTED = "unsupported"
NOT_CONFIGURED = "not_configured"


@dataclass
class ProviderError(Exception):
    status: str
    message: str
    code: str = "provider_error"

    def __str__(self) -> str:  # pragma: no cover
        return f"{self.code}: {self.message}"


@dataclass
class SttResult:
    text: str
    language_code: str | None


@dataclass
class TtsResult:
    audio_base64: str
    mime_type: str


class SpeechToTextProvider(Protocol):
    async def transcribe(self, audio: bytes, filename: str, language_code: str) -> SttResult: ...


class TranslationProvider(Protocol):
    async def translate(self, text: str, source_language_code: str, target_language_code: str) -> str: ...


class TextToSpeechProvider(Protocol):
    async def synthesize(self, text: str, language_code: str, pace: float) -> TtsResult: ...


class LlmProvider(Protocol):
    async def complete_json(self, system: str, user: str, schema: dict) -> str:
        """Return the model's raw text, which should be one JSON object matching `schema`."""
        ...
