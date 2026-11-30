"""Environment loading and capability flags. Secrets stay server-side."""
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent.parent / ".env")


def _env(name: str, default: str = "") -> str:
    # Strip inline comments ("value   # note") and whitespace.
    raw = os.getenv(name, default) or ""
    return raw.split("#", 1)[0].strip()


@dataclass(frozen=True)
class Settings:
    app_env: str
    cors_origins: list[str]
    livekit_url: str
    livekit_api_key: str
    livekit_api_secret: str
    sarvam_api_key: str
    llm_provider: str
    llm_api_key: str
    llm_model: str
    llm_base_url: str
    llm_reasoning_effort: str

    @property
    def livekit_configured(self) -> bool:
        return bool(self.livekit_url and self.livekit_api_key and self.livekit_api_secret)

    @property
    def sarvam_configured(self) -> bool:
        return bool(self.sarvam_api_key)

    @property
    def llm_configured(self) -> bool:
        if not self.llm_api_key:
            return False
        if self.llm_provider == "openai_compatible":
            return bool(self.llm_base_url and self.llm_model)
        return self.llm_provider == "anthropic"


def load_settings() -> Settings:
    provider = _env("LLM_PROVIDER", "anthropic") or "anthropic"
    model = _env("LLM_MODEL")
    if not model and provider == "anthropic":
        model = "claude-haiku-5-5"
    return Settings(
        app_env=_env("APP_ENV", "development"),
        cors_origins=[o.strip() for o in _env("CORS_ORIGINS", "http://localhost:5173").split(",") if o.strip()],
        livekit_url=_env("LIVEKIT_URL"),
        livekit_api_key=_env("LIVEKIT_API_KEY"),
        livekit_api_secret=_env("LIVEKIT_API_SECRET"),
        sarvam_api_key=_env("SARVAM_API_KEY"),
        llm_provider=provider,
        llm_api_key=_env("LLM_API_KEY"),
        llm_model=model,
        llm_base_url=_env("LLM_BASE_URL"),
        llm_reasoning_effort=_env("LLM_REASONING_EFFORT").lower(),
    )


settings = load_settings()
