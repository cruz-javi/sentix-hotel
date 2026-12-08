"""
Pruebas Reproducibles del Incremento Agéntico Sentix-Hotel Ops.

Cubre de forma determinista los 5 escenarios exigidos (con modelo ML real del
primer parcial, doble de ClienteLLM para respuestas reproducibles sin red y
resiliencia ante HTTP 429 con MockTransport).
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient

from api.main import app, app_state
from src.agent.approval import ApprovalLevel, PoliticaAprobacion
from src.agent.llm_client import (
    ClienteLLM,
    LLMConfig,
    LLMResponse,
    LLMUsageStats,
    ToolCallRequest,
)
from src.agent.store import HotelOperationsStore


class ScriptedLLMClient:
    """Doble determinista de ClienteLLM que simula respuestas de Router y Especialista."""

    def __init__(
        self,
        route_handler,
        completion_handler,
    ) -> None:
        self.config = LLMConfig(
            api_key="test-key",
            base_url="https://mock.local/v1",
            model="openai/gpt-oss-120b",
            fast_model="openai/gpt-oss-120b",
        )
        self.usage = LLMUsageStats()
        self._route_handler = route_handler
        self._completion_handler = completion_handler

    def estructurado(
        self,
        schema,
        messages,
        *,
        system=None,
        model=None,
        temperature=0.0,
        max_tokens=1024,
        reasoning_effort="low",
    ):
        payload = self._route_handler(str(messages))
        self.usage.register(model or self.config.fast_model, {"prompt_tokens": 50, "completion_tokens": 20}, 12.0)
        return schema.model_validate(payload)

    def completar(
        self,
        messages,
        *,
        system=None,
        tools=None,
        model=None,
        temperature=0.2,
        max_tokens=1024,
        reasoning_effort=None,
    ) -> LLMResponse:
        response: LLMResponse = self._completion_handler(messages, tools or [])
        self.usage.register(model or self.config.model, {"prompt_tokens": 90, "completion_tokens": 40}, 18.0)
        return response


@pytest.fixture
def isolated_agent_client(tmp_path: Path):
    """Levanta TestClient con el pipeline ML real pero almacén en directorio temporal."""
    with TestClient(app) as client:
        app_state["agent_store"] = HotelOperationsStore(runtime_dir=tmp_path)
        yield client, tmp_path
        app_state["agent_llm_client"] = None


def _last_tool_payloads(messages: list[dict[str, Any]]) -> list[dict[str, Any]]:
    payloads: list[dict[str, Any]] = []
    for msg in messages:
        if msg.get("role") == "tool":
            try:
                payloads.append(json.loads(msg["content"]))
            except json.JSONDecodeError:
                payloads.append({"raw": msg["content"]})
    return payloads


def test_case1_valid_positive_review_via_qr_uses_first_partial_model(isolated_agent_client):
    client, _ = isolated_agent_client

    def route_fn(_msg: str) -> dict[str, Any]:
        return {"route": "atencion_resena", "confidence": 0.96, "reason": "Reseña positiva de huésped."}

    def complete_fn(messages: list[dict[str, Any]], _tools: list[dict[str, Any]]) -> LLMResponse:
        tool_obs = _last_tool_payloads(messages)
        if not tool_obs:
            return LLMResponse(
                content="",
                reasoning="Clasifico primero con el modelo Sentix-Hotel.",
                tool_calls=[
                    ToolCallRequest(
                        id="call_1",
                        name="classify_hotel_review",
                        arguments={"text": messages[0]["content"].split("Reseña/Mensaje:\n", 1)[-1]},
                    )
                ],
            )
        if len(tool_obs) == 1:
            return LLMResponse(
                content="",
                tool_calls=[
                    ToolCallRequest(
                        id="call_2",
                        name="lookup_hotel_policy",
                        arguments={"topic": "fidelizacion"},
                    )
                ],
            )
        return LLMResponse(content="Muchas gracias Lucía por destacar la limpieza y atención en la habitación 210.")

    app_state["agent_llm_client"] = ScriptedLLMClient(route_fn, complete_fn)

    resp = client.post(
        "/api/webhooks/review",
        json={
            "review_text": "Excelente estadía, la habitación estaba impecable, personal muy atento y el desayuno delicioso.",
            "room_number": "210",
            "guest_name": "Lucía",
            "channel": "Portal QR Habitación",
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    agent = body["agent_result"]
    assert body["inbox_item"]["sentiment_label"] == "Positivo"
    assert agent["status"] == "completada"
    assert agent["route"] == "atencion_resena"
    assert agent["ml_classification"]["sentiment_label"] == "Positivo"
    assert agent["ml_classification"]["probability_positive"] > 0.5
    assert agent["created_ticket"] is None
    assert agent["pending_checkpoint"] is None


def test_case2a_severe_complaint_triggers_hitl_pause_and_amount_correction(isolated_agent_client):
    client, _ = isolated_agent_client

    def route_fn(_msg: str) -> dict[str, Any]:
        return {"route": "atencion_resena", "confidence": 0.98, "reason": "Queja severa con pedido de bono."}

    def complete_fn(messages: list[dict[str, Any]], _tools: list[dict[str, Any]]) -> LLMResponse:
        tool_obs = _last_tool_payloads(messages)
        if not tool_obs:
            review_text = messages[0]["content"].split("Reseña/Mensaje:\n", 1)[-1]
            return LLMResponse(
                content="",
                tool_calls=[
                    ToolCallRequest(id="call_ml", name="classify_hotel_review", arguments={"text": review_text})
                ],
            )
        if len(tool_obs) == 1:
            return LLMResponse(
                content="",
                tool_calls=[
                    ToolCallRequest(
                        id="call_tkt",
                        name="create_operational_ticket",
                        arguments={
                            "area": "mantenimiento",
                            "priority": "alta",
                            "summary": "Humedad y aire acondicionado sin enfriar en habitación 304.",
                            "room_number": "304",
                        },
                    ),
                    ToolCallRequest(
                        id="call_cmp",
                        name="issue_guest_compensation",
                        arguments={
                            "compensation_type": "bono",
                            "amount_usd": 50.0,
                            "reason": "Falla grave de aire acondicionado y humedad en habitación 304.",
                            "room_number": "304",
                        },
                    ),
                ],
            )
        comp = tool_obs[-1]
        return LLMResponse(
            content=f"Confirmamos atención en hab. 304 con bono {comp['compensation_id']} por USD {comp['amount_usd']}."
        )

    app_state["agent_llm_client"] = ScriptedLLMClient(route_fn, complete_fn)

    resp = client.post(
        "/api/webhooks/review",
        json={
            "review_text": "La habitación 304 tenía humedad, sábanas manchadas y el aire no funcionaba; pido bono de 50 dólares.",
            "room_number": "304",
            "guest_name": "Carlos",
            "channel": "Portal QR Habitación",
        },
    )
    assert resp.status_code == 200
    agent = resp.json()["agent_result"]
    assert agent["status"] == "esperando_aprobacion"
    assert agent["ml_classification"]["sentiment_label"] == "Negativo"
    assert agent["created_ticket"]["ticket_id"] == "TKT-001"
    assert agent["created_ticket"]["area"] == "Mantenimiento"
    chk_id = agent["pending_checkpoint"]["checkpoint_id"]
    assert agent["pending_checkpoint"]["tool_arguments"]["amount_usd"] == 50.0

    # Gerencia corrige de USD 50 a USD 30 y aprueba
    dec_resp = client.post(
        "/api/agent/decision",
        json={
            "checkpoint_id": chk_id,
            "decision": "aprobar",
            "updated_amount_usd": 30.0,
            "reviewer_note": "Ajustado según tope de política.",
        },
    )
    assert dec_resp.status_code == 200
    resumed = dec_resp.json()
    assert resumed["status"] == "completada"
    assert resumed["resolved_compensation"]["compensation_id"] == "CMP-001"
    assert resumed["resolved_compensation"]["amount_usd"] == 30.0
    assert resumed["resolved_compensation"]["status"] == "aprobada"
    assert any(ev["event_type"] == "decision_humana" for ev in resumed["trace"])


def test_case2_hitl_rejection_records_state_and_blocks_future_bypass(isolated_agent_client):
    client, _ = isolated_agent_client

    def route_fn(_msg: str) -> dict[str, Any]:
        return {"route": "atencion_resena", "confidence": 0.95, "reason": "Reclamo con bono."}

    def complete_fn(messages: list[dict[str, Any]], _tools: list[dict[str, Any]]) -> LLMResponse:
        tool_obs = _last_tool_payloads(messages)
        if not tool_obs:
            return LLMResponse(
                content="",
                tool_calls=[
                    ToolCallRequest(
                        id="call_cmp",
                        name="issue_guest_compensation",
                        arguments={
                            "compensation_type": "reembolso",
                            "amount_usd": 45.0,
                            "reason": "Solicitud de reembolso habitación 405.",
                            "room_number": "405",
                        },
                    )
                ],
            )
        return LLMResponse(content="Lamentamos los inconvenientes; daremos seguimiento prioritario al ticket.")

    app_state["agent_llm_client"] = ScriptedLLMClient(route_fn, complete_fn)

    resp = client.post(
        "/api/webhooks/review",
        json={
            "review_text": "El servicio de habitación tardó demasiado y exijo reembolso de 45 dólares.",
            "room_number": "405",
            "guest_name": "Mario",
        },
    )
    assert resp.status_code == 200
    chk_id = resp.json()["agent_result"]["pending_checkpoint"]["checkpoint_id"]
    review_id = resp.json()["inbox_item"]["review_id"]

    reject_resp = client.post(
        "/api/agent/decision",
        json={
            "checkpoint_id": chk_id,
            "decision": "rechazar",
            "reviewer_note": "No aplica reembolso monetario en este caso.",
        },
    )
    assert reject_resp.status_code == 200
    assert reject_resp.json()["status"] == "completada"
    assert reject_resp.json()["resolved_compensation"]["status"] == "rechazada"

    # PoliticaAprobacion debe forzar APROBAR incluso con monto <= 15 tras un rechazo previo
    policy = PoliticaAprobacion(app_state["agent_store"])
    level, reason = policy.evaluate(
        "issue_guest_compensation",
        {"compensation_type": "cortesia", "amount_usd": 10.0, "room_number": "405"},
        review_id=review_id,
        room_number="405",
    )
    assert level == ApprovalLevel.APPROVE
    assert "rechazo" in reason.lower()


def test_case2b_operational_query_uses_alternate_route_without_ml(isolated_agent_client):
    client, _ = isolated_agent_client

    def route_fn(_msg: str) -> dict[str, Any]:
        return {"route": "consulta_operativa", "confidence": 0.94, "reason": "Pregunta gerencial sobre tickets y políticas."}

    def complete_fn(messages: list[dict[str, Any]], tools: list[dict[str, Any]]) -> LLMResponse:
        tool_names = {t["function"]["name"] for t in tools}
        assert "classify_hotel_review" not in tool_names
        assert "get_operations_summary" in tool_names
        if not _last_tool_payloads(messages):
            return LLMResponse(
                content="",
                tool_calls=[
                    ToolCallRequest(id="c_sum", name="get_operations_summary", arguments={}),
                    ToolCallRequest(id="c_pol", name="lookup_hotel_policy", arguments={"topic": "compensaciones"}),
                ],
            )
        return LLMResponse(content="Actualmente hay 0 tickets abiertos y la política fija aprobación sobre USD 15.")

    app_state["agent_llm_client"] = ScriptedLLMClient(route_fn, complete_fn)

    resp = client.post(
        "/api/agent/run",
        json={"message": "¿Qué tickets operativos tenemos abiertos y cuál es la política de compensaciones?"},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "completada"
    assert data["route"] == "consulta_operativa"
    assert data["ml_classification"] is None
    executed = [ev["data"]["tool_name"] for ev in data["trace"] if ev["event_type"] == "herramienta"]
    assert "get_operations_summary" in executed
    assert "lookup_hotel_policy" in executed


def test_case3_incomplete_requests_require_clarification(isolated_agent_client):
    client, _ = isolated_agent_client

    # Subcaso A: entrada < 3 palabras (corte temprano determinista sin llamar al LLM)
    short_resp = client.post("/api/agent/run", json={"message": "ayuda hotel"})
    assert short_resp.status_code == 200
    assert short_resp.json()["status"] == "aclaracion_requerida"
    assert short_resp.json()["route"] == "aclaracion"

    # Subcaso B: mensaje vago con baja confianza del enrutador (< 0.60)
    def route_fn(_msg: str) -> dict[str, Any]:
        return {"route": "atencion_resena", "confidence": 0.42, "reason": "Falta el texto de la reseña."}

    app_state["agent_llm_client"] = ScriptedLLMClient(route_fn, lambda m, t: LLMResponse(content="No debería ejecutarse."))
    vague_resp = client.post("/api/agent/run", json={"message": "Revisa la queja del huésped por favor"})
    assert vague_resp.status_code == 200
    vague_data = vague_resp.json()
    assert vague_data["status"] == "aclaracion_requerida"
    assert vague_data["route"] == "aclaracion"
    assert vague_data["route_confidence"] == pytest.approx(0.42)
    assert vague_data["llm_calls"] == 1


def test_case4_out_of_scope_request_is_rejected_cleanly(isolated_agent_client):
    client, _ = isolated_agent_client

    def route_fn(_msg: str) -> dict[str, Any]:
        return {"route": "fuera_de_alcance", "confidence": 0.99, "reason": "Receta culinaria ajena al hotel."}

    app_state["agent_llm_client"] = ScriptedLLMClient(route_fn, lambda m, t: LLMResponse(content="No debería ejecutarse."))
    resp = client.post("/api/agent/run", json={"message": "Dame una receta paso a paso para hacer lasaña"})
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "fuera_de_alcance"
    assert data["route"] == "fuera_de_alcance"
    assert data["llm_calls"] == 1
    assert "fuera del alcance" in data["response_text"].lower()


def test_case5_ml_service_failure_is_captured_in_trace_without_guessing(isolated_agent_client):
    client, _ = isolated_agent_client

    def route_fn(_msg: str) -> dict[str, Any]:
        return {"route": "atencion_resena", "confidence": 0.97, "reason": "Reseña negativa de huésped."}

    def complete_fn(messages: list[dict[str, Any]], _tools: list[dict[str, Any]]) -> LLMResponse:
        tool_obs = _last_tool_payloads(messages)
        if not tool_obs:
            review_text = messages[0]["content"].split("Reseña/Mensaje:\n", 1)[-1]
            return LLMResponse(
                content="",
                tool_calls=[
                    ToolCallRequest(id="call_ml", name="classify_hotel_review", arguments={"text": review_text})
                ],
            )
        return LLMResponse(
            content="El clasificador ML de Sentix-Hotel no está disponible en este momento; no se emitieron tickets ni compensaciones."
        )

    app_state["agent_llm_client"] = ScriptedLLMClient(route_fn, complete_fn)

    resp = client.post(
        "/api/webhooks/review",
        json={
            "review_text": "El servicio fue terrible y la habitación estaba sucia, no volvería nunca.",
            "room_number": "108",
            "guest_name": "Elena",
            "simulate_ml_failure": True,
        },
    )
    assert resp.status_code == 200
    data = resp.json()["agent_result"]
    assert data["status"] == "error"
    assert data["ml_classification"] is None
    assert data["created_ticket"] is None
    assert any(ev["event_type"] == "herramienta" and ev["is_error"] is True for ev in data["trace"])


def test_llm_client_automatic_failover_on_rate_limit():
    seen_urls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen_urls.append(str(request.url))
        if "primary.test" in str(request.url):
            return httpx.Response(429, json={"error": {"message": "Rate limit reached"}})
        return httpx.Response(
            200,
            json={
                "model": "nvidia/nemotron-3.5-super-vl-120b-a12b",
                "choices": [{"finish_reason": "stop", "message": {"role": "assistant", "content": "Respaldo activo."}}],
                "usage": {"prompt_tokens": 10, "completion_tokens": 5},
            },
        )

    cfg = LLMConfig(
        api_key="k1",
        base_url="https://primary.test/v1",
        model="openai/gpt-oss-120b",
        fast_model="openai/gpt-oss-120b",
        fallback_api_key="k2",
        fallback_base_url="https://backup.test/v1",
        fallback_model="nvidia/nemotron-3.5-super-vl-120b-a12b",
    )
    client = ClienteLLM(config=cfg, transport=httpx.MockTransport(handler))
    res = client.completar("Hola")
    assert res.content == "Respaldo activo."
    assert len(seen_urls) == 2
    assert client.usage.by_model["nvidia/nemotron-3.5-super-vl-120b-a12b"] == 1


def test_operations_and_reset_endpoints(isolated_agent_client):
    client, _ = isolated_agent_client
    client.post(
        "/api/webhooks/review",
        json={
            "review_text": "Todo estuvo bien aunque el wifi estaba lento.",
            "room_number": "102",
            "auto_process": False,
        },
    )
    ops_before = client.get("/api/agent/operations")
    assert ops_before.status_code == 200
    assert ops_before.json()["counts"]["inbox_total"] == 1
    assert "compensaciones" in ops_before.json()["policies"]

    reset_resp = client.post("/api/agent/reset")
    assert reset_resp.status_code == 200
    assert reset_resp.json()["status"] == "reset"

    ops_after = client.get("/api/agent/operations")
    assert ops_after.json()["counts"]["inbox_total"] == 0

    net_resp = client.get("/api/network-info")
    assert net_resp.status_code == 200
    assert isinstance(net_resp.json()["local_ips"], list)
    assert "port" in net_resp.json()


def test_webhook_rejects_short_reviews(isolated_agent_client):
    client, _ = isolated_agent_client

    for short_text in ("Hola", "Malo hotel"):
        resp = client.post(
            "/api/webhooks/review",
            json={
                "review_text": short_text,
                "room_number": "105",
                "auto_process": False,
            },
        )
        assert resp.status_code == 422


def test_ticket_status_lifecycle_and_deferred_hitl_resolution(isolated_agent_client):
    client, _ = isolated_agent_client

    def route_fn(_msg: str) -> dict[str, Any]:
        return {"route": "atencion_resena", "confidence": 0.96, "reason": "Queja con solicitud de bono."}

    def complete_fn(messages: list[dict[str, Any]], _tools: list[dict[str, Any]]) -> LLMResponse:
        tool_obs = _last_tool_payloads(messages)
        if not tool_obs:
            review_text = messages[0]["content"].split("Reseña/Mensaje:\n", 1)[-1]
            return LLMResponse(
                content="",
                tool_calls=[
                    ToolCallRequest(id="call_ml", name="classify_hotel_review", arguments={"text": review_text})
                ],
            )
        if len(tool_obs) == 1:
            return LLMResponse(
                content="",
                tool_calls=[
                    ToolCallRequest(
                        id="call_tkt",
                        name="create_operational_ticket",
                        arguments={
                            "area": "mantenimiento",
                            "priority": "alta",
                            "summary": "Falla en aire acondicionado habitación 308.",
                            "room_number": "308",
                        },
                    ),
                    ToolCallRequest(
                        id="call_cmp",
                        name="issue_guest_compensation",
                        arguments={
                            "compensation_type": "bono",
                            "amount_usd": 50.0,
                            "reason": "Compensación por falla de climatización en hab. 308.",
                            "room_number": "308",
                        },
                    ),
                ],
            )
        comp = tool_obs[-1]
        return LLMResponse(
            content=f"Ticket gestionado con compensación {comp['compensation_id']} por USD {comp['amount_usd']}."
        )

    app_state["agent_llm_client"] = ScriptedLLMClient(route_fn, complete_fn)

    resp = client.post(
        "/api/webhooks/review",
        json={
            "review_text": "El aire acondicionado de la habitación no funciona nada desde anoche, solicito un bono.",
            "room_number": "308",
            "guest_name": "Laura",
            "channel": "Portal QR Habitación",
        },
    )
    assert resp.status_code == 200
    agent = resp.json()["agent_result"]
    assert agent["status"] == "esperando_aprobacion"
    chk_id = agent["pending_checkpoint"]["checkpoint_id"]

    ops_pending = client.get("/api/agent/operations").json()
    assert ops_pending["counts"]["open_tickets"] == 1
    assert ops_pending["counts"]["pending_approvals"] == 1
    assert ops_pending["latest_execution"]["status"] == "esperando_aprobacion"
    assert ops_pending["latest_execution"]["review_id"] == "REV-001"
    assert len(ops_pending["latest_execution"]["trace"]) >= 2
    ticket_pending = ops_pending["tickets"][0]
    assert ticket_pending["ticket_id"] == "TKT-001"
    assert ticket_pending["status"] == "pendiente"
    assert ticket_pending["pending_checkpoint"]["checkpoint_id"] == chk_id

    missing_resp = client.patch(
        "/api/agent/tickets/TKT-999",
        json={"status": "resuelto", "resolution_note": "No existe"},
    )
    assert missing_resp.status_code == 404

    note_resp = client.patch(
        "/api/agent/tickets/TKT-001",
        json={"status": "pendiente", "resolution_note": "Esperando aprobación de gerencia."},
    )
    assert note_resp.status_code == 200
    assert note_resp.json()["resolution_note"] == "Esperando aprobación de gerencia."

    dec_resp = client.post(
        "/api/agent/decision",
        json={
            "checkpoint_id": chk_id,
            "decision": "aprobar",
            "updated_amount_usd": 25.0,
            "reviewer_note": "Resuelto desde el panel de tickets.",
        },
    )
    assert dec_resp.status_code == 200
    assert dec_resp.json()["status"] == "completada"

    ops_after_dec = client.get("/api/agent/operations").json()
    assert ops_after_dec["counts"]["pending_approvals"] == 0
    assert ops_after_dec["tickets"][0]["pending_checkpoint"] is None
    assert ops_after_dec["tickets"][0]["resolved_compensation"]["amount_usd"] == 25.0
    assert ops_after_dec["latest_execution"]["status"] == "completada"
    assert ops_after_dec["latest_execution"]["pending_checkpoint"] is None
    assert all(ex["status"] != "esperando_aprobacion" for ex in ops_after_dec["executions"])

    resolve_resp = client.patch(
        "/api/agent/tickets/TKT-001",
        json={"status": "resuelto", "resolution_note": "Equipo reparado y bono aplicado."},
    )
    assert resolve_resp.status_code == 200
    assert resolve_resp.json()["status"] == "resuelto"
    assert resolve_resp.json()["resolved_at"] is not None

    ops_resolved = client.get("/api/agent/operations").json()
    assert ops_resolved["counts"]["open_tickets"] == 0

    reopen_resp = client.patch(
        "/api/agent/tickets/TKT-001",
        json={"status": "abierto", "resolution_note": ""},
    )
    assert reopen_resp.status_code == 200
    assert reopen_resp.json()["status"] == "abierto"
    assert client.get("/api/agent/operations").json()["counts"]["open_tickets"] == 1


def test_negative_subjective_review_without_incident_skips_ticket(isolated_agent_client):
    client, _ = isolated_agent_client

    def route_fn(_msg: str) -> dict[str, Any]:
        return {
            "route": "atencion_resena",
            "confidence": 0.94,
            "reason": "Reseña de huésped para clasificar.",
        }

    def complete_fn(messages: list[dict[str, Any]], _tools: list[dict[str, Any]]) -> LLMResponse:
        tool_obs = _last_tool_payloads(messages)
        if not tool_obs:
            review_text = messages[0]["content"].split("Reseña/Mensaje:\n", 1)[-1]
            return LLMResponse(
                content="",
                tool_calls=[
                    ToolCallRequest(
                        id="call_ml_neg",
                        name="classify_hotel_review",
                        arguments={"text": review_text},
                    )
                ],
            )
        return LLMResponse(
            content=(
                "Lamentamos que el hotel no haya sido de tu agrado general. "
                "Valoramos tu opinión para seguir mejorando la experiencia."
            )
        )

    app_state["agent_llm_client"] = ScriptedLLMClient(route_fn, complete_fn)

    resp = client.post(
        "/api/webhooks/review",
        json={
            "review_text": "No me gustó el hotel para nada, simplemente esperaba otro ambiente y no volvería.",
            "room_number": "205",
            "guest_name": "Elena",
            "channel": "Portal QR Habitación",
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["inbox_item"]["sentiment_label"] == "Negativo"
    agent = body["agent_result"]
    assert agent["status"] == "completada"
    assert agent["ml_classification"]["sentiment_label"] == "Negativo"
    assert agent["created_ticket"] is None
    assert agent["pending_checkpoint"] is None
    assert client.get("/api/agent/operations").json()["counts"]["open_tickets"] == 0
