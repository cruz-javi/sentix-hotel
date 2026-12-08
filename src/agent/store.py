"""
Almacén operativo ligero en JSON/JSONL para Sentix-Hotel Ops.

Gestiona políticas del hotel (solo lectura), reseñas ingresadas por el
Portal QR/Webhook, tickets operativos, compensaciones, checkpoints de pausa
humana y bitácora auditable de ejecuciones.
"""

from __future__ import annotations

import json
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from src.config import DATA_DIR

DEFAULT_POLICIES_PATH = DATA_DIR / "hotel_policies.json"
DEFAULT_RUNTIME_DIR = DATA_DIR / "runtime"


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _empty_state() -> dict[str, Any]:
    return {
        "counters": {"review": 0, "ticket": 0, "compensation": 0},
        "inbox_reviews": [],
        "tickets": [],
        "compensations": [],
        "checkpoints": {},
        "executions": [],
    }


class HotelOperationsStore:
    """Persistencia thread-safe en disco para el estado operativo del agente."""

    def __init__(
        self,
        runtime_dir: Path | None = None,
        policies_path: Path | None = None,
    ) -> None:
        self.runtime_dir = runtime_dir or DEFAULT_RUNTIME_DIR
        self.policies_path = policies_path or DEFAULT_POLICIES_PATH
        self.state_path = self.runtime_dir / "operations_store.json"
        self.audit_log_path = self.runtime_dir / "audit_log.jsonl"
        self._lock = threading.Lock()
        self.runtime_dir.mkdir(parents=True, exist_ok=True)
        if not self.state_path.exists():
            self._write_state(_empty_state())

    def _read_state(self) -> dict[str, Any]:
        if not self.state_path.exists():
            return _empty_state()
        raw = self.state_path.read_text(encoding="utf-8")
        if not raw.strip():
            return _empty_state()
        return json.loads(raw)

    def _write_state(self, state: dict[str, Any]) -> None:
        tmp_path = self.state_path.with_suffix(".json.tmp")
        tmp_path.write_text(json.dumps(state, indent=2, ensure_ascii=False), encoding="utf-8")
        tmp_path.replace(self.state_path)

    def reset_runtime_state(self) -> None:
        """Reinicia reseñas, tickets, checkpoints y bitácora (útil en pruebas o demos)."""
        with self._lock:
            self._write_state(_empty_state())
            if self.audit_log_path.exists():
                self.audit_log_path.unlink()

    def load_policies(self, topic: str | None = None) -> dict[str, Any]:
        """Consulta las políticas operativas del hotel por tema o completas."""
        if not self.policies_path.exists():
            return {"error": f"No se encontró el catálogo de políticas en {self.policies_path}"}

        catalog = json.loads(self.policies_path.read_text(encoding="utf-8"))
        policies = catalog.get("policies", {})
        if not topic or topic.strip().lower() in {"todas", "all", "general"}:
            return {"hotel_name": catalog.get("hotel_name"), "policies": policies}

        normalized = topic.strip().lower()
        matches = {
            key: val
            for key, val in policies.items()
            if normalized in key.lower() or normalized in val.get("title", "").lower()
        }
        return {
            "hotel_name": catalog.get("hotel_name"),
            "query": topic,
            "matched_policies": matches or policies,
            "exact_match": bool(matches),
        }

    def add_inbox_review(
        self,
        review_text: str,
        room_number: str = "Sin especificar",
        guest_name: str = "Huésped",
        channel: str = "Portal QR Habitación",
    ) -> dict[str, Any]:
        """Registra una nueva reseña recibida automáticamente en el Inbox."""
        with self._lock:
            state = self._read_state()
            state["counters"]["review"] += 1
            review_id = f"REV-{state['counters']['review']:03d}"
            item = {
                "review_id": review_id,
                "room_number": room_number.strip() or "Sin especificar",
                "guest_name": guest_name.strip() or "Huésped",
                "channel": channel.strip() or "Portal QR Habitación",
                "review_text": review_text.strip(),
                "status": "pendiente",
                "sentiment_label": None,
                "confidence": None,
                "ticket_id": None,
                "created_at": _utc_now_iso(),
            }
            state["inbox_reviews"].insert(0, item)
            self._write_state(state)
            return item

    def update_review_classification(
        self,
        review_id: str,
        sentiment_label: str,
        confidence: float,
        ticket_id: str | None = None,
        status: str = "atendida",
    ) -> dict[str, Any] | None:
        """Actualiza el sentimiento real y estado de una reseña existente del Inbox."""
        with self._lock:
            state = self._read_state()
            for item in state["inbox_reviews"]:
                if item["review_id"] == review_id:
                    item["sentiment_label"] = sentiment_label
                    item["confidence"] = round(float(confidence), 4)
                    if ticket_id:
                        item["ticket_id"] = ticket_id
                    item["status"] = status
                    self._write_state(state)
                    return item
            return None

    def get_inbox_review(self, review_id: str) -> dict[str, Any] | None:
        with self._lock:
            state = self._read_state()
            for item in state["inbox_reviews"]:
                if item["review_id"] == review_id:
                    return item
            return None

    def create_ticket(
        self,
        area: str,
        priority: str,
        summary: str,
        room_number: str = "Sin especificar",
        review_id: str | None = None,
    ) -> dict[str, Any]:
        """Crea un ticket operativo asignado a un área real del hotel."""
        with self._lock:
            state = self._read_state()
            state["counters"]["ticket"] += 1
            ticket_id = f"TKT-{state['counters']['ticket']:03d}"
            ticket = {
                "ticket_id": ticket_id,
                "area": area,
                "priority": priority,
                "summary": summary.strip(),
                "room_number": room_number,
                "review_id": review_id,
                "status": "abierto",
                "created_at": _utc_now_iso(),
            }
            state["tickets"].insert(0, ticket)
            if review_id:
                for rev in state["inbox_reviews"]:
                    if rev["review_id"] == review_id:
                        rev["ticket_id"] = ticket_id
                        break
            self._write_state(state)
            return ticket

    def update_ticket_status(
        self,
        ticket_id: str,
        status: str,
        resolution_note: str = "",
    ) -> dict[str, Any] | None:
        """Actualiza el estado operativo de un ticket ('abierto', 'pendiente' o 'resuelto')."""
        normalized = (status or "").strip().lower()
        if normalized not in {"abierto", "pendiente", "resuelto"}:
            raise ValueError("El estado del ticket debe ser 'abierto', 'pendiente' o 'resuelto'.")

        with self._lock:
            state = self._read_state()
            for ticket in state["tickets"]:
                if ticket["ticket_id"] == ticket_id:
                    ticket["status"] = normalized
                    if resolution_note.strip():
                        ticket["resolution_note"] = resolution_note.strip()
                    ticket["updated_at"] = _utc_now_iso()
                    if normalized == "resuelto":
                        ticket["resolved_at"] = ticket["updated_at"]
                    else:
                        ticket.pop("resolved_at", None)
                    self._write_state(state)
                    return ticket
            return None

    def record_compensation(
        self,
        compensation_type: str,
        amount_usd: float,
        reason: str,
        status: str,
        room_number: str = "Sin especificar",
        review_id: str | None = None,
        reviewed_by: str | None = None,
    ) -> dict[str, Any]:
        """Registra una compensación emitida o rechazada con trazabilidad de aprobación."""
        with self._lock:
            state = self._read_state()
            state["counters"]["compensation"] += 1
            comp_id = f"CMP-{state['counters']['compensation']:03d}"
            record = {
                "compensation_id": comp_id,
                "compensation_type": compensation_type,
                "amount_usd": round(float(amount_usd), 2),
                "reason": reason.strip(),
                "status": status,
                "room_number": room_number,
                "review_id": review_id,
                "reviewed_by": reviewed_by,
                "created_at": _utc_now_iso(),
            }
            state["compensations"].insert(0, record)
            self._write_state(state)
            return record

    def save_checkpoint(self, checkpoint_data: dict[str, Any]) -> dict[str, Any]:
        """Guarda un punto de control de pausa duradera para Human in the Loop."""
        with self._lock:
            state = self._read_state()
            checkpoint_id = checkpoint_data.get("checkpoint_id") or f"CHK-{uuid.uuid4().hex[:8].upper()}"
            payload = {**checkpoint_data, "checkpoint_id": checkpoint_id, "created_at": _utc_now_iso()}
            state["checkpoints"][checkpoint_id] = payload

            # Vincula la pausa humana al ticket asociado para resolverla en diferido desde Tickets.
            linked_ticket = (checkpoint_data.get("created_ticket") or {}).get("ticket_id")
            review_id = checkpoint_data.get("review_id")
            for ticket in state["tickets"]:
                if (linked_ticket and ticket["ticket_id"] == linked_ticket) or (
                    review_id and ticket.get("review_id") == review_id
                ):
                    ticket["pending_checkpoint_id"] = checkpoint_id
                    if ticket.get("status") == "abierto":
                        ticket["status"] = "pendiente"
                    break

            self._write_state(state)
            return payload

    def get_checkpoint(self, checkpoint_id: str) -> dict[str, Any] | None:
        with self._lock:
            state = self._read_state()
            return state["checkpoints"].get(checkpoint_id)

    def update_checkpoint(self, checkpoint_id: str, updates: dict[str, Any]) -> dict[str, Any] | None:
        with self._lock:
            state = self._read_state()
            existing = state["checkpoints"].get(checkpoint_id)
            if not existing:
                return None
            existing.update(updates)
            existing["updated_at"] = _utc_now_iso()
            state["checkpoints"][checkpoint_id] = existing

            if updates.get("status") and updates["status"] != "pendiente":
                for ticket in state["tickets"]:
                    if ticket.get("pending_checkpoint_id") == checkpoint_id:
                        ticket["pending_checkpoint_id"] = None
                        if updates.get("resolved_compensation"):
                            ticket["resolved_compensation"] = updates["resolved_compensation"]
                        break

                for execution in state.get("executions") or []:
                    cp = execution.get("pending_checkpoint") or {}
                    if cp.get("checkpoint_id") == checkpoint_id:
                        execution["status"] = "completada"
                        execution["pending_checkpoint"] = None
                        if updates.get("resolved_compensation"):
                            execution["resolved_compensation"] = updates["resolved_compensation"]

            self._write_state(state)
            return existing

    def append_audit_log(self, entry: dict[str, Any]) -> dict[str, Any]:
        """Agrega un registro inmutable a la bitácora JSONL de auditoría."""
        record = {"timestamp": _utc_now_iso(), **entry}
        with self._lock:
            with open(self.audit_log_path, "a", encoding="utf-8") as fh:
                fh.write(json.dumps(record, ensure_ascii=False) + "\n")
        return record

    def save_execution(
        self,
        execution_data: dict[str, Any],
        limit: int = 20,
    ) -> dict[str, Any]:
        """Guarda la ejecución completa reciente para sincronizar el flujo en vivo."""
        with self._lock:
            state = self._read_state()
            executions = list(state.get("executions") or [])
            resumed_cp_id = execution_data.get("resumed_from_checkpoint_id")
            if resumed_cp_id:
                executions = [
                    ex
                    for ex in executions
                    if (ex.get("pending_checkpoint") or {}).get("checkpoint_id") != resumed_cp_id
                    and not (
                        ex.get("status") == "esperando_aprobacion"
                        and execution_data.get("review_id")
                        and ex.get("review_id") == execution_data.get("review_id")
                    )
                ]

            record = {
                "execution_id": execution_data.get("execution_id") or f"EXE-{uuid.uuid4().hex[:8].upper()}",
                "timestamp": _utc_now_iso(),
                "source_channel": execution_data.get("source_channel") or "Consola Gerencia",
                "input_text": (execution_data.get("input_text") or "").strip(),
                "room_number": execution_data.get("room_number"),
                "guest_name": execution_data.get("guest_name"),
                "status": execution_data.get("status"),
                "response_text": execution_data.get("response_text"),
                "route": execution_data.get("route"),
                "route_confidence": execution_data.get("route_confidence"),
                "route_reason": execution_data.get("route_reason"),
                "ml_classification": execution_data.get("ml_classification"),
                "created_ticket": execution_data.get("created_ticket"),
                "pending_checkpoint": execution_data.get("pending_checkpoint"),
                "resolved_compensation": execution_data.get("resolved_compensation"),
                "review_id": execution_data.get("review_id"),
                "trace": execution_data.get("trace") or [],
                "llm_calls": execution_data.get("llm_calls", 0),
                "total_latency_ms": execution_data.get("total_latency_ms", 0.0),
            }
            state["executions"] = [record, *executions][:limit]
            self._write_state(state)
            return record

    def read_audit_logs(self, limit: int = 25) -> list[dict[str, Any]]:
        """Devuelve las últimas entradas registradas en la bitácora de auditoría."""
        with self._lock:
            if not self.audit_log_path.exists():
                return []
            lines = [
                line.strip()
                for line in self.audit_log_path.read_text(encoding="utf-8").splitlines()
                if line.strip()
            ]
            recent = lines[-limit:][::-1]
            return [json.loads(line) for line in recent]

    def get_summary(self, limit: int = 10) -> dict[str, Any]:
        """Devuelve el estado consolidado del hotel para herramientas y frontend."""
        with self._lock:
            state = self._read_state()
            open_tickets = [
                t for t in state["tickets"] if t.get("status", "abierto") != "resuelto"
            ]
            pending_checkpoints = [
                cp for cp in state["checkpoints"].values() if cp.get("status") == "pendiente"
            ]
            pending_by_id = {cp["checkpoint_id"]: cp for cp in pending_checkpoints}
            enriched_tickets: list[dict[str, Any]] = []
            for tkt in state["tickets"][:limit]:
                item = dict(tkt)
                cp_id = item.get("pending_checkpoint_id")
                matched_cp = pending_by_id.get(cp_id) if cp_id else None
                if matched_cp is None and item.get("review_id"):
                    matched_cp = next(
                        (
                            cp
                            for cp in pending_checkpoints
                            if cp.get("review_id") == item.get("review_id")
                        ),
                        None,
                    )
                if matched_cp is not None:
                    item["pending_checkpoint"] = {
                        "checkpoint_id": matched_cp["checkpoint_id"],
                        "tool_name": matched_cp.get("tool_name"),
                        "tool_arguments": matched_cp.get("tool_arguments"),
                        "policy_reason": matched_cp.get("policy_reason"),
                        "room_number": matched_cp.get("room_number"),
                    }
                else:
                    item["pending_checkpoint"] = None
                enriched_tickets.append(item)

            executions = list(state.get("executions") or [])[:limit]
            return {
                "counts": {
                    "inbox_total": len(state["inbox_reviews"]),
                    "open_tickets": len(open_tickets),
                    "total_tickets": len(state["tickets"]),
                    "compensations": len(state["compensations"]),
                    "pending_approvals": len(pending_checkpoints),
                },
                "inbox_reviews": state["inbox_reviews"][:limit],
                "tickets": enriched_tickets,
                "compensations": state["compensations"][:limit],
                "pending_approvals": pending_checkpoints,
                "executions": executions,
                "latest_execution": executions[0] if executions else None,
            }
