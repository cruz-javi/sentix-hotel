"""
Patrón 09 (Human in the Loop): gobernanza determinista de acciones de riesgo.

La política de aprobación vive estrictamente en código Python fuera del prompt,
impidiendo que el modelo autorice compensaciones económicas superiores al límite
o evada un rechazo previo de gerencia fragmentando montos.
"""

from __future__ import annotations

from enum import Enum
from typing import Any

from src.agent.store import HotelOperationsStore

DEFAULT_AUTO_NOTIFY_LIMIT_USD: float = 15.0

READ_ONLY_TOOLS: frozenset[str] = frozenset(
    {
        "classify_hotel_review",
        "inspect_nlp_breakdown",
        "lookup_hotel_policy",
        "get_operations_summary",
    }
)


class ApprovalLevel(str, Enum):
    """Niveles de control operativo; solo `APROBAR` detiene la ejecución."""

    AUTOMATIC = "automatico"
    NOTIFY = "notificar"
    APPROVE = "aprobar"


class PoliticaAprobacion:
    """Evalúa en código determinista el riesgo de cada herramienta solicitada."""

    def __init__(
        self,
        store: HotelOperationsStore,
        auto_notify_limit_usd: float | None = None,
    ) -> None:
        self.store = store
        self.auto_notify_limit_usd = (
            float(auto_notify_limit_usd)
            if auto_notify_limit_usd is not None
            else self._load_limit_from_policies()
        )

    def _load_limit_from_policies(self) -> float:
        data = self.store.load_policies("compensaciones")
        policies = data.get("matched_policies") or data.get("policies") or {}
        comp_policy = policies.get("compensaciones") or {}
        raw_limit = comp_policy.get("auto_notify_limit_usd", DEFAULT_AUTO_NOTIFY_LIMIT_USD)
        try:
            return float(raw_limit)
        except (TypeError, ValueError):
            return DEFAULT_AUTO_NOTIFY_LIMIT_USD

    def _has_prior_rejection(
        self,
        review_id: str | None = None,
        room_number: str | None = None,
    ) -> bool:
        """Evita que el agente reintente montos fragmentados tras un rechazo gerencial."""
        summary = self.store.get_summary(limit=50)
        for comp in summary.get("compensations", []):
            if comp.get("status") != "rechazada":
                continue
            if review_id and comp.get("review_id") == review_id:
                return True
            if (
                room_number
                and room_number != "Sin especificar"
                and comp.get("room_number") == room_number
            ):
                return True
        return False

    def evaluate(
        self,
        tool_name: str,
        arguments: dict[str, Any],
        *,
        review_id: str | None = None,
        room_number: str | None = None,
    ) -> tuple[ApprovalLevel, str]:
        """Asigna nivel de control y justificación auditable para la llamada."""
        if tool_name in READ_ONLY_TOOLS:
            return ApprovalLevel.AUTOMATIC, "Consulta de lectura sin impacto operativo ni financiero."

        if tool_name == "create_operational_ticket":
            return (
                ApprovalLevel.NOTIFY,
                "Ticket interno registrado para el área operativa correspondiente.",
            )

        if tool_name == "issue_guest_compensation":
            target_room = str(arguments.get("room_number") or room_number or "").strip() or None
            if self._has_prior_rejection(review_id=review_id, room_number=target_room):
                return (
                    ApprovalLevel.APPROVE,
                    "Existe un rechazo gerencial previo para este caso o habitación; requiere aprobación humana.",
                )

            comp_type = str(arguments.get("compensation_type") or "").strip().lower()
            if comp_type == "reembolso":
                return (
                    ApprovalLevel.APPROVE,
                    "Todo reembolso monetario requiere aprobación expresa de gerencia.",
                )

            raw_amount = arguments.get("amount_usd")
            try:
                amount = float(raw_amount)
            except (TypeError, ValueError):
                return (
                    ApprovalLevel.APPROVE,
                    "Monto de compensación no numérico o indefinido; requiere validación humana.",
                )

            if amount > self.auto_notify_limit_usd:
                return (
                    ApprovalLevel.APPROVE,
                    (
                        f"La compensación propuesta (USD {amount:.2f}) supera el límite autónomo "
                        f"de USD {self.auto_notify_limit_usd:.2f}."
                    ),
                )

            return (
                ApprovalLevel.NOTIFY,
                (
                    f"Cortesía menor (USD {amount:.2f} <= USD {self.auto_notify_limit_usd:.2f}) "
                    "emitida con notificación operativa."
                ),
            )

        return ApprovalLevel.APPROVE, f"Acción '{tool_name}' sujeta a verificación humana por defecto."
