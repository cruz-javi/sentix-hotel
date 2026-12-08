"""
Patrón 01 (Tool Use): catálogo y registro de herramientas reales para Sentix-Hotel Ops.

Conecta el clasificador serializado del primer parcial (sentix_pipeline.joblib),
el desglose de PLN, las políticas del hotel y la bandeja operativa de tickets
bajo un contrato uniforme que valida argumentos y convierte cualquier fallo en
una observación segura (`is_error=True`) para que el agente nunca alucine datos.
"""

from __future__ import annotations

import json
import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable

import joblib

from src.agent.store import HotelOperationsStore
from src.config import (
    DEFAULT_DECISION_THRESHOLD,
    MAX_TEXT_LENGTH,
    METRICS_REPORT_PATH,
    MIN_WORD_COUNT,
    NEGATION_WORDS,
    SERIALIZED_PIPELINE_PATH,
)
from src.nlp.pipeline import TextPreprocessor

VALID_TICKET_AREAS: dict[str, str] = {
    "mantenimiento": "Mantenimiento",
    "limpieza": "Limpieza",
    "recepcion": "Recepción",
    "recepción": "Recepción",
    "alimentos": "Alimentos",
    "general": "General",
}

VALID_TICKET_PRIORITIES: dict[str, str] = {
    "alta": "Alta",
    "media": "Media",
    "baja": "Baja",
}

VALID_COMPENSATION_TYPES: dict[str, str] = {
    "bono": "bono",
    "reembolso": "reembolso",
    "descuento": "descuento",
    "cortesia": "cortesia",
    "cortesía": "cortesia",
}

REVIEW_SPECIALIST_TOOLS: tuple[str, ...] = (
    "classify_hotel_review",
    "inspect_nlp_breakdown",
    "lookup_hotel_policy",
    "create_operational_ticket",
    "issue_guest_compensation",
)

OPERATIONS_SPECIALIST_TOOLS: tuple[str, ...] = (
    "get_operations_summary",
    "lookup_hotel_policy",
)


@dataclass
class Herramienta:
    """Función tipada con su contrato JSON Schema visible para el modelo LLM."""

    name: str
    description: str
    func: Callable[..., Any]
    parameters: dict[str, dict[str, Any]] = field(default_factory=dict)
    required: list[str] | None = None

    def to_api(self) -> dict[str, Any]:
        """Serializa la herramienta al formato function calling de Groq/OpenAI."""
        req_fields = self.required if self.required is not None else list(self.parameters)
        return {
            "type": "function",
            "function": {
                "name": self.name,
                "description": self.description,
                "parameters": {
                    "type": "object",
                    "properties": self.parameters,
                    "required": req_fields,
                    "additionalProperties": False,
                },
            },
        }

    def execute(self, arguments: dict[str, Any]) -> str:
        """Ejecuta la función asociada con argumentos nombrados y serializa a JSON."""
        result = self.func(**arguments)
        if isinstance(result, str):
            return result
        return json.dumps(result, ensure_ascii=False, default=str)


class RegistroHerramientas:
    """Catálogo controlado de herramientas permitidas para los especialistas."""

    def __init__(self, tools: list[Herramienta]) -> None:
        self._by_name: dict[str, Herramienta] = {tool.name: tool for tool in tools}

    def __contains__(self, name: str) -> bool:
        return name in self._by_name

    def names(self) -> list[str]:
        """Lista los nombres registrados en el catálogo."""
        return list(self._by_name)

    def to_api(self, allowed_names: tuple[str, ...] | list[str] | None = None) -> list[dict[str, Any]]:
        """Exporta solo las herramientas autorizadas para un especialista dado."""
        if allowed_names is None:
            return [tool.to_api() for tool in self._by_name.values()]
        allowed = set(allowed_names)
        return [tool.to_api() for name, tool in self._by_name.items() if name in allowed]

    def execute(
        self,
        name: str,
        arguments: dict[str, Any] | None = None,
        *,
        allowed_names: tuple[str, ...] | list[str] | None = None,
    ) -> tuple[str, bool]:
        """
        Ejecuta una herramienta validando permisos y capturando fallos en ejecución.

        Los errores no detienen al agente de golpe: devuelven `(detalle, True)` para
        que el modelo razone con transparencia sobre el fallo real observado.
        """
        if allowed_names is not None and name not in allowed_names:
            return (
                f"La herramienta '{name}' no está autorizada para esta ruta. "
                f"Permitidas: {', '.join(allowed_names)}.",
                True,
            )

        tool = self._by_name.get(name)
        if tool is None:
            available = ", ".join(self._by_name)
            return f"La herramienta '{name}' no existe. Disponibles: {available}.", True

        try:
            return tool.execute(arguments or {}), False
        except TypeError as exc:
            return f"Argumentos inválidos para {name}: {exc}", True
        except Exception as exc:
            return f"Error al ejecutar {name}: {type(exc).__name__}: {exc}", True


@dataclass
class SentixToolContext:
    """Dependencias compartidas que inyecta la aplicación a las herramientas."""

    store: HotelOperationsStore
    pipeline: Any | None = None
    metrics_report: dict[str, Any] | None = None
    pipeline_path: Path = SERIALIZED_PIPELINE_PATH
    metrics_path: Path = METRICS_REPORT_PATH
    decision_threshold: float = DEFAULT_DECISION_THRESHOLD
    simulate_ml_failure: bool = False
    active_review_id: str | None = None
    active_room_number: str | None = None
    reviewed_by: str = "Gerencia"
    _load_lock: threading.Lock = field(default_factory=threading.Lock, repr=False)

    def get_pipeline(self) -> Any:
        """Retorna el pipeline ML cargado o falla explícitamente si no está disponible."""
        if self.simulate_ml_failure:
            raise RuntimeError(
                "Servicio de predicción Sentix-Hotel no disponible "
                "(fallo simulado para verificación de resiliencia)."
            )
        if self.pipeline is not None:
            return self.pipeline
        with self._load_lock:
            if self.pipeline is None:
                if not self.pipeline_path.exists():
                    raise RuntimeError(
                        f"No se encontró el artefacto del modelo en {self.pipeline_path}."
                    )
                self.pipeline = joblib.load(self.pipeline_path)
            return self.pipeline

    def get_metrics_report(self) -> dict[str, Any] | None:
        """Retorna el reporte de métricas guardado durante el entrenamiento."""
        if self.metrics_report is not None:
            return self.metrics_report
        if not self.metrics_path.exists():
            return None
        self.metrics_report = json.loads(self.metrics_path.read_text(encoding="utf-8"))
        return self.metrics_report


def _validate_review_text(text: str) -> str:
    """Aplica las mismas restricciones léxicas básicas que la API REST."""
    cleaned = (text or "").strip()
    if not cleaned:
        raise ValueError("El texto de la reseña está vacío.")
    if len(cleaned) > MAX_TEXT_LENGTH:
        raise ValueError(f"La reseña excede el límite de {MAX_TEXT_LENGTH} caracteres.")
    if len(cleaned.split()) < MIN_WORD_COUNT:
        raise ValueError(
            f"La reseña tiene menos de {MIN_WORD_COUNT} palabras y no aporta señal suficiente."
        )
    return cleaned


def _normalize_choice(raw_value: str, mapping: dict[str, str], field_name: str) -> str:
    key = (raw_value or "").strip().lower()
    if key in mapping:
        return mapping[key]
    options = ", ".join(sorted(set(mapping.values())))
    raise ValueError(f"Valor inválido para '{field_name}': '{raw_value}'. Opciones: {options}.")


def build_agent_tool_registry(context: SentixToolContext) -> RegistroHerramientas:
    """Construye el catálogo completo de herramientas operativas del agente."""

    def classify_hotel_review(text: str) -> dict[str, Any]:
        cleaned = _validate_review_text(text)
        pipeline = context.get_pipeline()

        probabilities = pipeline.predict_proba([cleaned])[0]
        prob_neg = float(probabilities[0])
        prob_pos = float(probabilities[1])
        predicted_class = 1 if prob_pos >= context.decision_threshold else 0
        sentiment_label = "Positivo" if predicted_class == 1 else "Negativo"
        confidence = prob_pos if predicted_class == 1 else prob_neg

        if context.active_review_id:
            context.store.update_review_classification(
                review_id=context.active_review_id,
                sentiment_label=sentiment_label,
                confidence=confidence,
                status="clasificada",
            )

        return {
            "sentiment_label": sentiment_label,
            "sentiment_class": predicted_class,
            "confidence": round(confidence, 4),
            "probability_positive": round(prob_pos, 4),
            "probability_negative": round(prob_neg, 4),
            "threshold_used": context.decision_threshold,
            "is_borderline_polarity": 0.40 <= prob_pos <= 0.65,
            "review_id": context.active_review_id,
        }

    def inspect_nlp_breakdown(text: str) -> dict[str, Any]:
        cleaned = _validate_review_text(text)
        try:
            pipeline = context.get_pipeline()
            preprocessor = pipeline.named_steps.get("preprocessor") or TextPreprocessor()
        except Exception:
            # Permite auditar la limpieza léxica local incluso si el clasificador ML falló.
            preprocessor = TextPreprocessor()

        breakdown = preprocessor.get_step_by_step_breakdown(cleaned)
        negations_set = {w.lower() for w in NEGATION_WORDS}
        preserved_negations = [
            tok for tok in breakdown["tokens_no_stopwords"] if tok.lower() in negations_set
        ]
        return {
            "normalized_text": breakdown["normalized_text"],
            "tokens_no_stopwords": breakdown["tokens_no_stopwords"],
            "preserved_negations": preserved_negations,
            "active_morphology": breakdown["active_morphology"],
            "final_processed_text": breakdown["final_processed_text"],
        }

    def lookup_hotel_policy(topic: str = "todas") -> dict[str, Any]:
        return context.store.load_policies(topic=topic)

    def create_operational_ticket(
        area: str,
        priority: str,
        summary: str,
        room_number: str = "",
    ) -> dict[str, Any]:
        normalized_area = _normalize_choice(area, VALID_TICKET_AREAS, "area")
        normalized_priority = _normalize_choice(priority, VALID_TICKET_PRIORITIES, "priority")
        cleaned_summary = (summary or "").strip()
        if len(cleaned_summary) < 5:
            raise ValueError("El resumen del ticket debe describir claramente la incidencia.")

        room = (room_number or context.active_room_number or "Sin especificar").strip()
        return context.store.create_ticket(
            area=normalized_area,
            priority=normalized_priority,
            summary=cleaned_summary,
            room_number=room,
            review_id=context.active_review_id,
        )

    def issue_guest_compensation(
        compensation_type: str,
        amount_usd: float,
        reason: str,
        room_number: str = "",
    ) -> dict[str, Any]:
        normalized_type = _normalize_choice(
            compensation_type, VALID_COMPENSATION_TYPES, "compensation_type"
        )
        numeric_amount = float(amount_usd)
        if numeric_amount < 0:
            raise ValueError("El monto de compensación no puede ser negativo.")
        cleaned_reason = (reason or "").strip()
        if len(cleaned_reason) < 5:
            raise ValueError("Debe especificar un motivo operativo para la compensación.")

        room = (room_number or context.active_room_number or "Sin especificar").strip()
        return context.store.record_compensation(
            compensation_type=normalized_type,
            amount_usd=numeric_amount,
            reason=cleaned_reason,
            status="aprobada",
            room_number=room,
            review_id=context.active_review_id,
            reviewed_by=context.reviewed_by,
        )

    def get_operations_summary() -> dict[str, Any]:
        summary = context.store.get_summary(limit=8)
        report = context.get_metrics_report()
        metrics_block = (report or {}).get("metrics") or {}
        cm_block = (report or {}).get("confusion_matrix") or {}
        summary["model_metrics"] = {
            "model_name": (report or {}).get("model_name", "LogisticRegression_Tfidf"),
            "accuracy": metrics_block.get("accuracy"),
            "f1_macro": metrics_block.get("f1_macro"),
            "active_threshold": context.decision_threshold,
            "confusion_matrix": cm_block.get("matrix"),
        }
        return summary

    tools = [
        Herramienta(
            name="classify_hotel_review",
            description=(
                "Clasifica el sentimiento real (Positivo o Negativo) y probabilidades de una "
                "reseña hotelera en español usando el modelo entrenado de Sentix-Hotel. "
                "Úsala siempre antes de diagnosticar o responder una reseña de huésped."
            ),
            func=classify_hotel_review,
            parameters={
                "text": {
                    "type": "string",
                    "description": "Texto completo de la reseña en español (mínimo 3 palabras).",
                }
            },
        ),
        Herramienta(
            name="inspect_nlp_breakdown",
            description=(
                "Muestra el desglose paso a paso del preprocesamiento PLN (normalización, "
                "negaciones retenidas y lematización). Úsala si el resultado del clasificador "
                "es ambiguo o limítrofe (is_borderline_polarity=true) o si piden explicabilidad."
            ),
            func=inspect_nlp_breakdown,
            parameters={
                "text": {
                    "type": "string",
                    "description": "Texto de la reseña a inspeccionar en sus fases de PLN.",
                }
            },
        ),
        Herramienta(
            name="lookup_hotel_policy",
            description=(
                "Consulta las políticas oficiales del hotel (compensaciones, mantenimiento, "
                "limpieza, recepcion, alimentos, fidelizacion o todas) para basar la respuesta "
                "en reglas reales del negocio."
            ),
            func=lookup_hotel_policy,
            parameters={
                "topic": {
                    "type": "string",
                    "description": (
                        "Tema a consultar: compensaciones, mantenimiento, limpieza, "
                        "recepcion, alimentos, fidelizacion o todas."
                    ),
                }
            },
        ),
        Herramienta(
            name="create_operational_ticket",
            description=(
                "Crea un ticket operativo real en la bandeja del hotel únicamente ante una falla, "
                "avería, deficiencia concreta o incidente accionable para un área del hotel. "
                "No la uses para reseñas positivas ni para simples opiniones negativas sin problema operativo concreto."
            ),
            func=create_operational_ticket,
            parameters={
                "area": {
                    "type": "string",
                    "description": "Área responsable: Mantenimiento, Limpieza, Recepción, Alimentos o General.",
                },
                "priority": {
                    "type": "string",
                    "description": "Prioridad según protocolo: Alta, Media o Baja.",
                },
                "summary": {
                    "type": "string",
                    "description": "Descripción breve y accionable del problema reportado.",
                },
                "room_number": {
                    "type": "string",
                    "description": "Número o identificador de habitación si se conoce (opcional).",
                },
            },
            required=["area", "priority", "summary"],
        ),
        Herramienta(
            name="issue_guest_compensation",
            description=(
                "Registra o solicita una compensación al huésped (bono, reembolso, descuento o "
                "cortesia). Montos mayores a USD 15 o reembolsos quedan sujetos a aprobación gerencial."
            ),
            func=issue_guest_compensation,
            parameters={
                "compensation_type": {
                    "type": "string",
                    "description": "Tipo: bono, reembolso, descuento o cortesia.",
                },
                "amount_usd": {
                    "type": "number",
                    "description": "Monto estimado en dólares estadounidenses (ej. 30.0).",
                },
                "reason": {
                    "type": "string",
                    "description": "Justificación de la compensación según la queja del huésped.",
                },
                "room_number": {
                    "type": "string",
                    "description": "Número o identificador de habitación si se conoce (opcional).",
                },
            },
            required=["compensation_type", "amount_usd", "reason"],
        ),
        Herramienta(
            name="get_operations_summary",
            description=(
                "Obtiene el resumen operativo actual del hotel: conteo e historial reciente de "
                "reseñas en Inbox, tickets abiertos, compensaciones, aprobaciones pendientes y "
                "métricas reales del modelo ML."
            ),
            func=get_operations_summary,
            parameters={},
            required=[],
        ),
    ]
    return RegistroHerramientas(tools)
