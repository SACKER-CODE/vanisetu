"""FastAPI app: CORS, routes. Never logs transcript text or audio."""
from __future__ import annotations

import logging
import time

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from . import calls
from .config import settings
from .assistant import router as assistant_router
from .speech import router as speech_router
from .schemas import (
    Capabilities,
    CreateCallResponse,
    ErrorResponse,
    HealthResponse,
    TokenRequest,
    TokenResponse,
)

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("vaanisetu")

app = FastAPI(title="VaaniSetu API", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


app.include_router(speech_router)
app.include_router(assistant_router)


@app.middleware("http")
async def log_requests(request: Request, call_next):
    # Log only route, status and duration: never bodies.
    start = time.perf_counter()
    response = await call_next(request)
    ms = (time.perf_counter() - start) * 1000
    log.info("%s %s -> %s (%.0f ms)", request.method, request.url.path, response.status_code, ms)
    return response


def _state(flag: bool) -> str:
    return "live" if flag else "not_configured"


@app.get("/api/health", response_model=HealthResponse)
def health() -> HealthResponse:
    sarvam = _state(settings.sarvam_configured)
    return HealthResponse(
        ok=True,
        capabilities=Capabilities(
            livekit=_state(settings.livekit_configured),
            stt=sarvam,
            translate=sarvam,
            tts=sarvam,
            llm=_state(settings.llm_configured),
        ),
    )


def _error(http_status: int, status: str, message: str) -> JSONResponse:
    return JSONResponse(
        status_code=http_status,
        content=ErrorResponse(status=status, message=message).model_dump(),  # type: ignore[arg-type]
    )


_LIVEKIT_MISSING = "Video calling is not configured on this server. Add the LiveKit keys to backend/.env."


@app.post("/api/calls", response_model=CreateCallResponse)
def create_call():
    if not settings.livekit_configured:
        return _error(503, "not_configured", _LIVEKIT_MISSING)
    return CreateCallResponse(code=calls.create_code())


@app.post("/api/calls/{code}/token", response_model=TokenResponse)
def call_token(code: str, body: TokenRequest):
    if not settings.livekit_configured:
        return _error(503, "not_configured", _LIVEKIT_MISSING)
    if not calls.is_valid_format(code):
        return _error(400, "failed", "A call code is exactly 6 digits.")
    if not calls.code_exists(code):
        return _error(
            404,
            "failed",
            "No call with that code. Check the digits, or ask the other person to start a new call.",
        )
    name = body.display_name.strip()
    if not name:
        return _error(400, "failed", "Please enter a display name.")
    return TokenResponse(token=calls.issue_token(code, name), livekit_url=settings.livekit_url)
