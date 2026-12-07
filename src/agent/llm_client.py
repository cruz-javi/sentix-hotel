"""
Cliente LLM minimalista sobre protocolo OpenAI-compatible usando httpx.

Centraliza las llamadas al modelo gratuito (Groq por defecto, configurable
mediante variables de entorno) en dos primitivas: `completar()` para respuestas
con o sin herramientas, y `estructurado()` para salidas Pydantic validadas.
"""

from __future__ import annotations

import json
import os
import re
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, TypeVar

import httpx
from pydantic import BaseModel, ValidationError

from src.config import PROJECT_ROOT

T = TypeVar("T", bound=BaseModel)

DEFAULT_BASE_URL = "https://api.groq.com/openai/v1"
DEFAULT_MODEL = "openai/gpt-oss-120b"
DEFAULT_FAST_MODEL = "openai/gpt-oss-120b"
DEFAULT_TIMEOUT_SECONDS = 30.0


class LLMClientError(RuntimeError):
    """Error controlado al invocar o validar la respuesta del proveedor LLM."""


@dataclass(frozen=True)
class LLMConfig:
    """Parámetros de conexión al proveedor LLM leídos desde entorno o .env."""

    api_key: str
    base_url: str = DEFAULT_BASE_URL
    model: str = DEFAULT_MODEL
    fast_model: str = DEFAULT_FAST_MODEL
    timeout_seconds: float = DEFAULT_TIMEOUT_SECONDS


@dataclass
class ToolCallRequest:
    """Solicitud de ejecución de herramienta emitida por el modelo."""

    id: str
    name: str
    arguments: dict[str, Any] = field(default_factory=dict)


@dataclass
class LLMResponse:
    """Respuesta normalizada de una llamada al endpoint de chat completions."""

    content: str
    tool_calls: list[ToolCallRequest] = field(default_factory=list)
    reasoning: str = ""
    finish_reason: str = "stop"
    model: str = ""
    latency_ms: float = 0.0
    raw_message: dict[str, Any] = field(default_factory=dict)


@dataclass
class LLMUsageStats:
    """Acumulador ligero de llamadas, tokens y latencia por ejecución."""

    calls: int = 0
    input_tokens: int = 0
    output_tokens: int = 0
    total_latency_ms: float = 0.0
    by_model: dict[str, int] = field(default_factory=dict)

    def register(self, model: str, usage: dict[str, Any], latency_ms: float) -> None:
        prompt_tokens = int(usage.get("prompt_tokens") or 0)
        completion_tokens = int(usage.get("completion_tokens") or 0)
        self.calls += 1
        self.input_tokens += prompt_tokens
        self.output_tokens += completion_tokens
        self.total_latency_ms = round(self.total_latency_ms + latency_ms, 2)
        self.by_model[model] = self.by_model.get(model, 0) + 1


def _parse_env_file(env_path: Path) -> dict[str, str]:
    """Lee pares CLAVE=VALOR de un .env local sin requerir dependencias extra."""
    if not env_path.exists():
        return {}
    parsed: dict[str, str] = {}
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        clean_key = key.strip()
        clean_value = value.strip().strip('"').strip("'")
        if clean_key and clean_value:
            parsed[clean_key] = clean_value
    return parsed


def load_llm_config(env_path: Path | None = None, require_key: bool = True) -> LLMConfig:
    """Carga configuración priorizando variables de entorno sobre el archivo .env."""
    file_values = _parse_env_file(env_path or (PROJECT_ROOT / ".env"))

    def _get(name: str, fallback: str = "") -> str:
        return os.environ.get(name) or file_values.get(name) or fallback

    api_key = _get("LLM_API_KEY") or _get("GROQ_API_KEY")
    if require_key and not api_key:
        raise LLMClientError(
            "Falta LLM_API_KEY en el entorno o en .env. "
            "Copia .env.example a .env y configura tu clave gratuita de Groq."
        )

    base_url = _get("LLM_BASE_URL", DEFAULT_BASE_URL).rstrip("/")
    model = _get("LLM_MODEL", DEFAULT_MODEL)
    fast_model = _get("LLM_FAST_MODEL", DEFAULT_FAST_MODEL)
    try:
        timeout = float(_get("LLM_TIMEOUT_SECONDS", str(DEFAULT_TIMEOUT_SECONDS)))
    except ValueError:
        timeout = DEFAULT_TIMEOUT_SECONDS

    return LLMConfig(
        api_key=api_key,
        base_url=base_url,
        model=model,
        fast_model=fast_model,
        timeout_seconds=timeout,
    )


def _strip_json_fences(raw_text: str) -> str:
    """Extrae el bloque JSON si el modelo rodeó la salida con delimitadores Markdown."""
    cleaned = raw_text.strip()
    fenced = re.search(r"```(?:json)?\s*([\s\S]*?)\s*```", cleaned)
    if fenced:
        return fenced.group(1).strip()
    return cleaned


def _parse_tool_arguments(raw_args: Any) -> dict[str, Any]:
    """Convierte el campo `arguments` de tool_calls en un diccionario seguro."""
    if isinstance(raw_args, dict):
        return raw_args
    if not raw_args or not isinstance(raw_args, str):
        return {}
    try:
        parsed = json.loads(raw_args)
        return parsed if isinstance(parsed, dict) else {}
    except json.JSONDecodeError:
        return {}


class ClienteLLM:
    """Cliente uniforme para invocar modelos OpenAI-compatibles (Groq / Gemini)."""

    def __init__(
        self,
        config: LLMConfig | None = None,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self.config = config or load_llm_config()
        self.usage = LLMUsageStats()
        self._transport = transport

    def _post_chat_completion(self, payload: dict[str, Any]) -> tuple[dict[str, Any], float]:
        headers = {
            "Authorization": f"Bearer {self.config.api_key}",
            "Content-Type": "application/json",
        }
        url = f"{self.config.base_url}/chat/completions"
        start = time.perf_counter()
        try:
            with httpx.Client(
                timeout=self.config.timeout_seconds,
                transport=self._transport,
            ) as client:
                response = client.post(url, headers=headers, json=payload)
        except httpx.HTTPError as exc:
            raise LLMClientError(f"Error de red al consultar {self.config.base_url}: {exc}") from exc

        latency_ms = round((time.perf_counter() - start) * 1000.0, 2)
        if response.status_code >= 400:
            detail = response.text[:300]
            raise LLMClientError(
                f"El proveedor LLM respondió HTTP {response.status_code}: {detail}"
            )

        try:
            data = response.json()
        except json.JSONDecodeError as exc:
            raise LLMClientError("La respuesta del proveedor LLM no es JSON válido.") from exc

        return data, latency_ms

    @staticmethod
    def _build_messages(
        messages: str | list[dict[str, Any]],
        system: str | None = None,
    ) -> list[dict[str, Any]]:
        formatted: list[dict[str, Any]] = []
        if system:
            formatted.append({"role": "system", "content": system})
        if isinstance(messages, str):
            formatted.append({"role": "user", "content": messages})
        else:
            formatted.extend(messages)
        return formatted

    def completar(
        self,
        messages: str | list[dict[str, Any]],
        *,
        system: str | None = None,
        tools: list[dict[str, Any]] | None = None,
        model: str | None = None,
        temperature: float = 0.2,
        max_tokens: int = 1024,
        reasoning_effort: str | None = None,
    ) -> LLMResponse:
        """Ejecuta una llamada de chat completion normal o con tool calling."""
        selected_model = model or self.config.model
        payload: dict[str, Any] = {
            "model": selected_model,
            "messages": self._build_messages(messages, system=system),
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        if tools:
            payload["tools"] = tools
            payload["tool_choice"] = "auto"
        if reasoning_effort and "gpt-oss" in selected_model:
            payload["reasoning_effort"] = reasoning_effort

        data, latency_ms = self._post_chat_completion(payload)
        self.usage.register(selected_model, data.get("usage") or {}, latency_ms)

        choices = data.get("choices") or []
        if not choices:
            raise LLMClientError("El proveedor LLM devolvió una lista de opciones vacía.")

        choice = choices[0]
        message = choice.get("message") or {}
        raw_calls = message.get("tool_calls") or []
        parsed_calls = [
            ToolCallRequest(
                id=str(call.get("id") or f"call_{idx}"),
                name=str((call.get("function") or {}).get("name") or ""),
                arguments=_parse_tool_arguments((call.get("function") or {}).get("arguments")),
            )
            for idx, call in enumerate(raw_calls, start=1)
        ]

        return LLMResponse(
            content=(message.get("content") or "").strip(),
            tool_calls=parsed_calls,
            reasoning=str(message.get("reasoning") or "").strip(),
            finish_reason=str(choice.get("finish_reason") or "stop"),
            model=str(data.get("model") or selected_model),
            latency_ms=latency_ms,
            raw_message=message,
        )

    def estructurado(
        self,
        schema: type[T],
        messages: str | list[dict[str, Any]],
        *,
        system: str | None = None,
        model: str | None = None,
        temperature: float = 0.0,
        max_tokens: int = 1024,
        reasoning_effort: str | None = "low",
    ) -> T:
        """Ejecuta una llamada en modo JSON y valida la salida con un esquema Pydantic."""
        selected_model = model or self.config.fast_model
        json_schema = json.dumps(schema.model_json_schema(), ensure_ascii=False)
        schema_instruction = (
            "Responde EXCLUSIVAMENTE con un objeto JSON válido que cumpla este esquema:\n"
            f"{json_schema}"
        )
        full_system = f"{system}\n\n{schema_instruction}" if system else schema_instruction

        payload: dict[str, Any] = {
            "model": selected_model,
            "messages": self._build_messages(messages, system=full_system),
            "temperature": temperature,
            "max_tokens": max_tokens,
            "response_format": {"type": "json_object"},
        }
        if reasoning_effort and "gpt-oss" in selected_model:
            payload["reasoning_effort"] = reasoning_effort

        data, latency_ms = self._post_chat_completion(payload)
        self.usage.register(selected_model, data.get("usage") or {}, latency_ms)

        choices = data.get("choices") or []
        if not choices:
            raise LLMClientError("El proveedor LLM devolvió una respuesta estructurada vacía.")

        raw_content = (choices[0].get("message") or {}).get("content") or ""
        try:
            parsed_json = json.loads(_strip_json_fences(raw_content))
            return schema.model_validate(parsed_json)
        except (json.JSONDecodeError, ValidationError) as exc:
            raise LLMClientError(
                f"La salida estructurada no cumple el esquema {schema.__name__}: {exc}"
            ) from exc
