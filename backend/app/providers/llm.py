"""LLM adapters for the transcript assistant.

- `anthropic`: official Anthropic Python SDK (Messages API) with structured outputs
  (`output_config.format` = json_schema), so the reply is a single JSON object.
- `openai_compatible`: POST {LLM_BASE_URL}/chat/completions with a json_schema `response_format`.
  Verified against Google's Gemini OpenAI-compatibility docs on 2026-11-30 (Bearer auth,
  `reasoning_effort`); json_schema output tested live with gemini-3.1-flash-lite.

Never logs prompts or replies: only status codes and error codes.
"""
from __future__ import annotations

import logging
from typing import Any

import anthropic
import httpx

from ..config import Settings
from .base import FAILED, NOT_CONFIGURED, LlmProvider, ProviderError

log = logging.getLogger("vaanisetu.llm")

TIMEOUT_SECONDS = 30.0
MAX_TOKENS = 4000  # includes any model thinking; the answer itself is under 60 words
_ANTHROPIC_EFFORTS = {"low", "medium", "high", "xhigh", "max"}
_OPENAI_EFFORTS = {"none", "minimal", "low", "medium", "high"}  # accepted values vary by model

_BUSY = "The assistant is busy right now. Please try again in a moment."
_KEY = "The assistant's API key was rejected. Check LLM_API_KEY."
_SLOW = "The assistant took too long. Please try again."
_DOWN = "The assistant can't be reached right now."
_GENERIC = "The assistant could not answer this time. Please try again."


class AnthropicLlm:
    def __init__(self, api_key: str, model: str, effort: str) -> None:
        self._client = anthropic.AsyncAnthropic(api_key=api_key, timeout=TIMEOUT_SECONDS, max_retries=1)
        self._model = model
        self._effort = effort if effort in _ANTHROPIC_EFFORTS else ""

    async def complete_json(self, system: str, user: str, schema: dict) -> str:
        output_config: dict[str, Any] = {"format": {"type": "json_schema", "schema": schema}}
        if self._effort:
            output_config["effort"] = self._effort
        try:
            msg = await self._client.messages.create(
                model=self._model,
                max_tokens=MAX_TOKENS,
                system=system,
                messages=[{"role": "user", "content": user}],
                output_config=output_config,
            )
        except anthropic.AuthenticationError as e:
            raise ProviderError(FAILED, _KEY, "auth_error") from e
        except anthropic.PermissionDeniedError as e:
            raise ProviderError(FAILED, _KEY, "permission_error") from e
        except anthropic.NotFoundError as e:
            raise ProviderError(FAILED, "The configured LLM_MODEL was not found.", "model_not_found") from e
        except anthropic.RateLimitError as e:
            raise ProviderError(FAILED, _BUSY, "rate_limited") from e
        except anthropic.APITimeoutError as e:
            raise ProviderError(FAILED, _SLOW, "timeout") from e
        except anthropic.APIStatusError as e:
            log.warning("anthropic -> %s", e.status_code)
            raise ProviderError(FAILED, _BUSY if e.status_code >= 500 else _GENERIC, f"http_{e.status_code}") from e
        except anthropic.APIConnectionError as e:
            raise ProviderError(FAILED, _DOWN, "network_error") from e

        if msg.stop_reason == "refusal":
            raise ProviderError(FAILED, "The assistant declined to answer this request.", "refusal")
        if msg.stop_reason == "max_tokens":
            raise ProviderError(FAILED, _GENERIC, "max_tokens")
        text = next((b.text for b in msg.content if b.type == "text"), "")
        if not text:
            raise ProviderError(FAILED, _GENERIC, "empty_reply")
        return text


class OpenAICompatibleLlm:
    def __init__(self, api_key: str, model: str, base_url: str, effort: str) -> None:
        self._headers = {"Authorization": f"Bearer {api_key}"}
        self._url = base_url.rstrip("/") + "/chat/completions"
        self._model = model
        self._effort = effort if effort in _OPENAI_EFFORTS else ""

    async def complete_json(self, system: str, user: str, schema: dict) -> str:
        body: dict[str, Any] = {
            "model": self._model,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
            "response_format": {"type": "json_schema", "json_schema": {"name": "assistant_answer", "schema": schema}},
            "max_tokens": MAX_TOKENS,
        }
        if self._effort:
            body["reasoning_effort"] = self._effort

        last_exc: Exception | None = None
        for attempt in range(2):  # one retry on network errors only
            try:
                async with httpx.AsyncClient(timeout=TIMEOUT_SECONDS) as client:
                    res = await client.post(self._url, headers=self._headers, json=body)
                break
            except httpx.TimeoutException as exc:
                raise ProviderError(FAILED, _SLOW, "timeout") from exc
            except httpx.TransportError as exc:
                last_exc = exc
                log.warning("llm network error (attempt %d)", attempt + 1)
        else:
            raise ProviderError(FAILED, _DOWN, "network_error") from last_exc

        if res.status_code != 200:
            log.warning("llm -> %s", res.status_code)
            if res.status_code in (401, 403):
                raise ProviderError(FAILED, _KEY, "auth_error")
            if res.status_code == 404:
                raise ProviderError(FAILED, "The configured LLM_MODEL was not found.", "model_not_found")
            if res.status_code == 429 or res.status_code >= 500:
                raise ProviderError(FAILED, _BUSY, f"http_{res.status_code}")
            raise ProviderError(FAILED, _GENERIC, f"http_{res.status_code}")

        try:
            choice = res.json()["choices"][0]
            content = choice["message"]["content"]
        except (ValueError, KeyError, IndexError, TypeError) as exc:
            raise ProviderError(FAILED, _GENERIC, "bad_reply") from exc
        if isinstance(content, list):  # some providers return content parts
            content = "".join(p.get("text", "") for p in content if isinstance(p, dict))
        if choice.get("finish_reason") == "length":
            raise ProviderError(FAILED, _GENERIC, "max_tokens")
        if not isinstance(content, str) or not content.strip():
            raise ProviderError(FAILED, _GENERIC, "empty_reply")
        return content


def build_llm(settings: Settings) -> LlmProvider | None:
    """Return the configured provider, or None (the route then answers `not_configured`)."""
    if not settings.llm_configured:
        return None
    if settings.llm_provider == "openai_compatible":
        return OpenAICompatibleLlm(settings.llm_api_key, settings.llm_model, settings.llm_base_url,
                                   settings.llm_reasoning_effort)
    if settings.llm_provider == "anthropic":
        return AnthropicLlm(settings.llm_api_key, settings.llm_model, settings.llm_reasoning_effort)
    raise ProviderError(NOT_CONFIGURED, "Unknown LLM_PROVIDER.", "bad_provider")  # pragma: no cover
