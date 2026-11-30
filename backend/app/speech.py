"""Speech routes: /api/stt, /api/translate, /api/tts. Never logs text or audio."""
from __future__ import annotations

import io
import wave

from fastapi import APIRouter, File, Form, UploadFile

from .config import settings
from .providers.base import FAILED, NOT_CONFIGURED, SUCCESS, UNSUPPORTED, ProviderError
from .providers.sarvam import SarvamClient
from .schemas import (
    SUPPORTED_LANGUAGES,
    SttResponse,
    TranslateRequest,
    TranslateResponse,
    TtsRequest,
    TtsResponse,
)

router = APIRouter(prefix="/api")

MAX_AUDIO_BYTES = 5 * 1024 * 1024
MAX_AUDIO_SECONDS = 30.0
NOT_CONFIGURED_MSG = "Speech services are not configured in this prototype."

_client = SarvamClient(settings.sarvam_api_key) if settings.sarvam_configured else None


def _unsupported_language(code: str) -> str:
    return f"The language {code} is not supported. Choose one of the listed languages."


def _wav_duration(data: bytes) -> float | None:
    try:
        with wave.open(io.BytesIO(data)) as w:
            return w.getnframes() / float(w.getframerate())
    except (wave.Error, EOFError, ZeroDivisionError):
        return None


@router.post("/stt", response_model=SttResponse)
async def stt(audio: UploadFile = File(...), language_code: str = Form("unknown")) -> SttResponse:
    if _client is None:
        return SttResponse(status=NOT_CONFIGURED, message=NOT_CONFIGURED_MSG)
    if language_code != "unknown" and language_code not in SUPPORTED_LANGUAGES:
        return SttResponse(status=UNSUPPORTED, message=_unsupported_language(language_code))

    data = await audio.read(MAX_AUDIO_BYTES + 1)
    if len(data) > MAX_AUDIO_BYTES:
        return SttResponse(status=FAILED, message="That recording is too large. Keep it under 30 seconds.")
    duration = _wav_duration(data)
    if duration is None:
        return SttResponse(status=FAILED, message="The recording could not be read. Please try again.")
    if duration > MAX_AUDIO_SECONDS:
        return SttResponse(status=FAILED, message="That recording is longer than 30 seconds. Please keep it shorter.")
    if duration < 0.3:
        return SttResponse(status=FAILED, message="That was too short. Hold the button while you speak.")

    try:
        result = await _client.transcribe(data, "speech.wav", language_code)
    except ProviderError as e:
        return SttResponse(status=e.status, message=e.message)  # type: ignore[arg-type]

    if not result.text:
        return SttResponse(status=FAILED, message="I didn't catch any speech. Please try again.")
    return SttResponse(status=SUCCESS, text=result.text, language_code=result.language_code or None)


@router.post("/translate", response_model=TranslateResponse)
async def translate(body: TranslateRequest) -> TranslateResponse:
    base = dict(
        original_text=body.text,
        source_language_code=body.source_language_code,
        target_language_code=body.target_language_code,
    )
    if body.target_language_code not in SUPPORTED_LANGUAGES:
        return TranslateResponse(status=UNSUPPORTED, message=_unsupported_language(body.target_language_code), **base)
    if body.source_language_code != "unknown" and body.source_language_code not in SUPPORTED_LANGUAGES:
        return TranslateResponse(status=UNSUPPORTED, message=_unsupported_language(body.source_language_code), **base)
    if body.source_language_code == body.target_language_code:
        return TranslateResponse(status=SUCCESS, translated_text=body.text, **base)
    if _client is None:
        return TranslateResponse(status=NOT_CONFIGURED, message="Translation is not configured in this prototype.",
                                 **base)

    source = "auto" if body.source_language_code == "unknown" else body.source_language_code
    try:
        translated = await _client.translate(body.text, source, body.target_language_code)
    except ProviderError as e:
        return TranslateResponse(status=e.status, message=e.message, **base)  # type: ignore[arg-type]
    if not translated:
        return TranslateResponse(status=FAILED, message="Translation unavailable, showing original.", **base)
    return TranslateResponse(status=SUCCESS, translated_text=translated, **base)


@router.post("/tts", response_model=TtsResponse)
async def tts(body: TtsRequest) -> TtsResponse:
    if _client is None:
        return TtsResponse(status=NOT_CONFIGURED, message="Read-aloud is not configured in this prototype.")
    if body.language_code not in SUPPORTED_LANGUAGES:
        return TtsResponse(status=UNSUPPORTED, message=_unsupported_language(body.language_code))
    try:
        result = await _client.synthesize(body.text, body.language_code, body.pace)
    except ProviderError as e:
        return TtsResponse(status=e.status, message=e.message)  # type: ignore[arg-type]
    return TtsResponse(status=SUCCESS, audio_base64=result.audio_base64, mime_type=result.mime_type)
