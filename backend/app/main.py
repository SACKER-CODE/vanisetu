"""FastAPI app: CORS, routes. Never logs transcript text or audio."""
from __future__ import annotations

import logging
import time

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from .config import settings
from .schemas import Capabilities, HealthResponse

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
