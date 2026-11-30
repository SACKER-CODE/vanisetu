"""Sarvam AI adapter: speech-to-text, translation, text-to-speech.

Verified against https://docs.sarvam.ai (API reference) on 2026-11-30:
- Auth header `api-subscription-key`; base https://api.sarvam.ai
- POST /speech-to-text (multipart: file, model=saaras:v4, mode=transcribe, language_code incl. "unknown")
  -> {transcript, language_code}
- POST /translate (JSON: input, source_language_code incl. "auto" for mayura:v1 only, target_language_code, model)
  -> {translated_text}; limits: sarvam-translate:v1 2000 chars, mayura:v1 1000 chars
- POST /text-to-speech (JSON: text<=2500, language_code, model=bulbul:v3, speaker, pace 0.5-2.0)
  -> {audios: [base64 wav]}
- Errors: {"error": {"message", "code"}}
"""
from __future__ import annotations

import logging
from typing import Any

import httpx

from .base import FAILED, UNSUPPORTED, ProviderError, SttResult, TtsResult

log = logging.getLogger("vaanisetu.sarvam")

BASE_URL = "https://api.sarvam.ai"
TIMEOUT = httpx.Timeout(20.0)
STT_MODEL = "saaras:v4"
# sarvam-translate:v1 preserved meaning best in round-trip tests ("I need help" stayed "I need help";
# mayura:v1 turned it into "...while I assist you"). It has no auto-detect, so mayura:v1 is used only
# when the source language is unknown.
TRANSLATE_MODEL = "sarvam-translate:v1"
TRANSLATE_MAX_CHARS = 2000
AUTO_TRANSLATE_MODEL = "mayura:v1"
AUTO_TRANSLATE_MAX_CHARS = 1000
TTS_MODEL = "bulbul:v3"
TTS_SPEAKER = "shubh"
TTS_MAX_CHARS = 2500

_FRIENDLY = {
    "invalid_api_key_error": "The speech service key was rejected. Check SARVAM_API_KEY.",
    "authentication_error": "The speech service key was rejected. Check SARVAM_API_KEY.",
    "insufficient_quota_error": "The speech service has run out of credits.",
    "rate_limit_exceeded_error": "The speech service is busy. Please try again in a moment.",
    "gateway_timeout_error": "The speech service took too long. Please try again.",
}


class SarvamClient:
    def __init__(self, api_key: str) -> None:
        self._headers = {"api-subscription-key": api_key}

    async def _post(self, path: str, *, json: dict[str, Any] | None = None,
                    data: dict[str, str] | None = None,
                    files: dict[str, tuple[str, bytes, str]] | None = None) -> dict[str, Any]:
        """POST with a 20 s timeout and one retry on network errors only."""
        last_exc: Exception | None = None
        for attempt in range(2):
            try:
                async with httpx.AsyncClient(base_url=BASE_URL, timeout=TIMEOUT) as client:
                    res = await client.post(path, headers=self._headers, json=json, data=data, files=files)
                break
            except httpx.TimeoutException as exc:
                raise ProviderError(FAILED, "The speech service took too long. Please try again.", "timeout") from exc
            except httpx.TransportError as exc:
                last_exc = exc
                log.warning("sarvam %s network error (attempt %d)", path, attempt + 1)
        else:
            raise ProviderError(FAILED, "The speech service can't be reached right now.", "network_error") from last_exc

        if res.status_code == 200:
            return res.json()

        code, message = "http_error", ""
        try:
            err = res.json().get("error", {})
            code = err.get("code") or code
            message = err.get("message") or ""
        except ValueError:
            pass
        log.warning("sarvam %s -> %s (%s)", path, res.status_code, code)
        friendly = _FRIENDLY.get(code)
        if friendly is None:
            friendly = "The speech service could not process this request."
        raise ProviderError(FAILED, friendly, code)

    # --- Speech to text -------------------------------------------------
    async def transcribe(self, audio: bytes, filename: str, language_code: str) -> SttResult:
        body = await self._post(
            "/speech-to-text",
            data={"model": STT_MODEL, "mode": "transcribe", "language_code": language_code},
            files={"file": (filename, audio, "audio/wav")},
        )
        return SttResult(text=(body.get("transcript") or "").strip(), language_code=body.get("language_code"))

    # --- Translation ----------------------------------------------------
    async def translate(self, text: str, source_language_code: str, target_language_code: str) -> str:
        auto = source_language_code == "auto"
        model = AUTO_TRANSLATE_MODEL if auto else TRANSLATE_MODEL
        limit = AUTO_TRANSLATE_MAX_CHARS if auto else TRANSLATE_MAX_CHARS
        if len(text) > limit:
            raise ProviderError(UNSUPPORTED, f"Text is too long to translate (max {limit} characters).", "too_long")
        body = await self._post(
            "/translate",
            json={
                "input": text,
                "source_language_code": source_language_code,
                "target_language_code": target_language_code,
                "model": model,
                "mode": "formal",
                "numerals_format": "international",
            },
        )
        return (body.get("translated_text") or "").strip()

    # --- Text to speech -------------------------------------------------
    async def synthesize(self, text: str, language_code: str, pace: float) -> TtsResult:
        if len(text) > TTS_MAX_CHARS:
            raise ProviderError(UNSUPPORTED, f"Text is too long to read aloud (max {TTS_MAX_CHARS} characters).",
                                "too_long")
        body = await self._post(
            "/text-to-speech",
            json={
                "text": text,
                "language_code": language_code,
                "model": TTS_MODEL,
                "speaker": TTS_SPEAKER,
                "pace": pace,
            },
        )
        audios = body.get("audios") or []
        if not audios:
            raise ProviderError(FAILED, "The speech service returned no audio.", "empty_audio")
        return TtsResult(audio_base64=audios[0], mime_type="audio/wav")
