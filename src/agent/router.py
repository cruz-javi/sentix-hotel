"""
Patrón 07 (Router y Especialistas): clasificador de intención de entrada.

Usa una llamada estructurada ligera para enrutar cada solicitud hacia el flujo
especializado correcto aplicando un umbral mínimo de confianza (0.60) para evitar
adivinar ante mensajes incompletos o ambiguos.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

from src.agent.llm_client import ClienteLLM

RouteName = Literal[
    "atencion_resena",
    "consulta_operativa",
    "aclaracion",
    "fuera_de_alcance",
]

DEFAULT_ROUTER_THRESHOLD: float = 0.60

ROUTER_CATALOG: dict[str, str] = {
    "atencion_resena": (
        "Cuando el texto contiene una reseña, comentario, elogio o queja concreta de un huésped "
        "(por Portal QR o consulta directa) sobre su estadía, habitación, limpieza, comida o servicio."
    ),
    "consulta_operativa": (
        "Cuando el personal o gerencia consulta información interna del hotel: tickets abiertos, "
        "estado de compensaciones, políticas/protocolos o métricas de rendimiento del modelo."
    ),
    "aclaracion": (
        "Cuando el mensaje menciona el dominio hotelero de forma demasiado vaga o incompleta para "
        "actuar sin adivinar (por ejemplo 'atiende la queja', 'revisa una reseña' o 'ayuda con un huésped')."
    ),
    "fuera_de_alcance": (
        "Cuando la solicitud no guarda relación con hotelería, reseñas de huéspedes, calidad de servicio "
        "ni operación interna de Sentix-Hotel (por ejemplo recetas, código, deportes o tareas escolares)."
    ),
}

ROUTER_SYSTEM_PROMPT = """Eres el enrutador de intención de Sentix-Hotel Ops (sistema de calidad hotelera).
Tu única función es clasificar el mensaje recibido en una de las cuatro rutas disponibles. No respondas al usuario.

Rutas disponibles:
{catalog}

Reglas estrictas:
- route: elige exactamente una de las cuatro claves: atencion_resena, consulta_operativa, aclaracion, fuera_de_alcance.
- confidence: número decimal entre 0.0 y 1.0. Si el mensaje es ambiguo o le falta texto de reseña/contexto para actuar, elige 'aclaracion' con confidence menor a 0.60.
- reason: explicación breve en español (máximo 15 palabras) del motivo de la clasificación."""


class RouteDecision(BaseModel):
    """Salida estructurada emitida por el enrutador antes de delegar al especialista."""

    route: RouteName
    confidence: float = Field(ge=0.0, le=1.0, description="Nivel de confianza entre 0.0 y 1.0.")
    reason: str = Field(description="Motivo breve de la ruta elegida.")


class Enrutador:
    """Clasifica la intención de cada entrada con salida Pydantic y umbral de confianza."""

    def __init__(
        self,
        llm_client: ClienteLLM,
        threshold: float = DEFAULT_ROUTER_THRESHOLD,
    ) -> None:
        self.llm_client = llm_client
        self.threshold = threshold
        catalog_text = "\n".join(f"- {name}: {desc}" for name, desc in ROUTER_CATALOG.items())
        self.system_prompt = ROUTER_SYSTEM_PROMPT.format(catalog=catalog_text)

    def classify(
        self,
        message: str,
        *,
        source_channel: str = "Consola Gerencia",
        has_review_context: bool = False,
    ) -> RouteDecision:
        """Determina la ruta especializada para el mensaje recibido."""
        context_hint = (
            f"Origen: {source_channel} (llega como reseña de huésped).\n"
            if has_review_context
            else f"Origen: {source_channel}.\n"
        )
        return self.llm_client.estructurado(
            RouteDecision,
            f"{context_hint}Mensaje:\n{message}",
            system=self.system_prompt,
            model=self.llm_client.config.fast_model,
            temperature=0.0,
            reasoning_effort="low",
        )

    def is_confident(self, decision: RouteDecision) -> bool:
        """Verifica si la confianza alcanza el umbral mínimo para delegar sin adivinar."""
        return decision.confidence >= self.threshold
