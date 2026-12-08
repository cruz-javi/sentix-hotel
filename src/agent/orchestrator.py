"""
Orquestador de Sentix-Hotel Ops: coordina Router + Tool Use + Human in the Loop.

Centraliza la ejecución trazable de todas las entradas (Portal QR, consola gerencial
y reanudación tras aprobación humana) garantizando límite de pasos, validación,
captura honesta de fallos del servicio ML y bitácora auditable.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any

from src.agent.approval import ApprovalLevel, PoliticaAprobacion
from src.agent.llm_client import ClienteLLM, LLMClientError, LLMResponse, ToolCallRequest
from src.agent.router import DEFAULT_ROUTER_THRESHOLD, Enrutador, RouteDecision
from src.agent.store import HotelOperationsStore
from src.agent.tools import (
    OPERATIONS_SPECIALIST_TOOLS,
    REVIEW_SPECIALIST_TOOLS,
    SentixToolContext,
    build_agent_tool_registry,
)
from src.config import DEFAULT_DECISION_THRESHOLD, MIN_WORD_COUNT

DEFAULT_MAX_STEPS: int = 5

REVIEW_SPECIALIST_PROMPT = """Eres el Especialista de Calidad de Sentix Grand Hotel. Responde en español, breve y verificable.

Reglas obligatorias:
1. Llama primero a `classify_hotel_review` con el texto completo del huésped (nunca adivines el sentimiento).
2. Si `classify_hotel_review` falla (`is_error`), detente sin crear tickets ni compensaciones e informa claramente que el clasificador ML no está disponible.
3. Si `is_borderline_polarity` es true, puedes llamar a `inspect_nlp_breakdown`.
4. Si es POSITIVA: consulta `lookup_hotel_policy(topic="fidelizacion")`, agradece al huésped y no crees tickets ni compensaciones.
5. Si es NEGATIVA:
   - Distingue entre una **falla o incidente accionable** (aire acondicionado dañado, humedad, habitación sucia, sábanas manchadas, ruido por obras, falta de agua, demora en check-in, problema con alimentos, objeto perdido, etc.) y una **simple preferencia o mala calificación subjetiva sin incidente reparable** (ej. "no me gustó el estilo del hotel", "no cumplió mis expectativas", "el lugar no fue de mi agrado" sin señalar ningún desperfecto concreto).
   - Solo si existe un incidente, avería o reclamo operativo concreto para un área del hotel, agrupa si conviene `lookup_hotel_policy` + `create_operational_ticket`. Si es únicamente una opinión o disgusto general sin falla accionable, **no abras ticket**; responde con empatía agradeciendo el comentario para mejora continua.
   - Si el huésped solicita compensación/bono/reembolso o reporta falla grave de habitación/higiene, llama OBLIGATORIAMENTE a `issue_guest_compensation` (nunca prometas solicitar aprobación ni menciones montos en texto sin ejecutar esa herramienta).
   - Nunca reveles ni prometas al huésped un monto interno de compensación cuando la solicitud deba esperar aprobación humana; limita la respuesta a confirmar la revisión de gerencia."""

OPERATIONS_SPECIALIST_PROMPT = """Eres el Asistente Operativo Interno de Sentix Grand Hotel.
Atiendes consultas de gerencia sobre tickets abiertos, reseñas registradas, compensaciones, políticas del hotel y rendimiento del modelo ML.
Usa exclusivamente `get_operations_summary` y `lookup_hotel_policy` para responder con datos reales, sin inventar cifras."""


@dataclass
class TraceEvent:
    """Evento estructurado de auditoría visible en la traza paso a paso."""

    step: int
    event_type: str
    detail: str
    data: dict[str, Any] = field(default_factory=dict)
    is_error: bool = False

    def to_dict(self) -> dict[str, Any]:
        return {
            "step": self.step,
            "event_type": self.event_type,
            "detail": self.detail,
            "data": self.data,
            "is_error": self.is_error,
        }


@dataclass
class AgentExecutionResult:
    """Resultado integral devuelto por una ejecución o reanudación del agente."""

    status: str  # "completada" | "esperando_aprobacion" | "aclaracion_requerida" | "fuera_de_alcance" | "error"
    response_text: str
    route: str
    route_confidence: float
    route_reason: str
    ml_classification: dict[str, Any] | None = None
    created_ticket: dict[str, Any] | None = None
    pending_checkpoint: dict[str, Any] | None = None
    resolved_compensation: dict[str, Any] | None = None
    review_id: str | None = None
    trace: list[dict[str, Any]] = field(default_factory=list)
    llm_calls: int = 0
    total_latency_ms: float = 0.0

    def to_dict(self) -> dict[str, Any]:
        return {
            "status": self.status,
            "response_text": self.response_text,
            "route": self.route,
            "route_confidence": self.route_confidence,
            "route_reason": self.route_reason,
            "ml_classification": self.ml_classification,
            "created_ticket": self.created_ticket,
            "pending_checkpoint": self.pending_checkpoint,
            "resolved_compensation": self.resolved_compensation,
            "review_id": self.review_id,
            "trace": self.trace,
            "llm_calls": self.llm_calls,
            "total_latency_ms": self.total_latency_ms,
        }


def _safe_json_loads(raw_text: str) -> dict[str, Any] | None:
    try:
        parsed = json.loads(raw_text)
        return parsed if isinstance(parsed, dict) else None
    except json.JSONDecodeError:
        return None


def _build_assistant_history_message(response: LLMResponse) -> dict[str, Any]:
    """Preserva contenido y tool_calls exactos del turno del asistente para OpenAI/Groq."""
    if response.raw_message:
        msg: dict[str, Any] = {"role": "assistant", "content": response.raw_message.get("content") or ""}
        if response.raw_message.get("tool_calls"):
            msg["tool_calls"] = response.raw_message["tool_calls"]
        return msg

    fallback: dict[str, Any] = {"role": "assistant", "content": response.content}
    if response.tool_calls:
        fallback["tool_calls"] = [
            {
                "id": call.id,
                "type": "function",
                "function": {
                    "name": call.name,
                    "arguments": json.dumps(call.arguments, ensure_ascii=False),
                },
            }
            for call in response.tool_calls
        ]
    return fallback


class AgentOrchestrator:
    """Orquesta Router, Tool Use y Human in the Loop sobre un mismo flujo trazable."""

    def __init__(
        self,
        store: HotelOperationsStore,
        llm_client: ClienteLLM | None = None,
        *,
        pipeline: Any | None = None,
        metrics_report: dict[str, Any] | None = None,
        decision_threshold: float = DEFAULT_DECISION_THRESHOLD,
        router_threshold: float = DEFAULT_ROUTER_THRESHOLD,
        max_steps: int = DEFAULT_MAX_STEPS,
    ) -> None:
        self.store = store
        self.llm_client = llm_client
        self.pipeline = pipeline
        self.metrics_report = metrics_report
        self.decision_threshold = decision_threshold
        self.router_threshold = router_threshold
        self.max_steps = max_steps

    def _get_llm_client(self) -> ClienteLLM:
        if self.llm_client is not None:
            return self.llm_client
        self.llm_client = ClienteLLM()
        return self.llm_client

    def _create_tool_context(
        self,
        *,
        simulate_ml_failure: bool = False,
        review_id: str | None = None,
        room_number: str | None = None,
        reviewed_by: str = "Gerencia",
    ) -> SentixToolContext:
        return SentixToolContext(
            store=self.store,
            pipeline=self.pipeline,
            metrics_report=self.metrics_report,
            decision_threshold=self.decision_threshold,
            simulate_ml_failure=simulate_ml_failure,
            active_review_id=review_id,
            active_room_number=room_number,
            reviewed_by=reviewed_by,
        )

    def _record_and_return(
        self,
        result: AgentExecutionResult,
        source: str,
        *,
        input_text: str = "",
        room_number: str | None = None,
        guest_name: str | None = None,
        resumed_from_checkpoint_id: str | None = None,
    ) -> AgentExecutionResult:
        self.store.append_audit_log(
            {
                "source": source,
                "status": result.status,
                "route": result.route,
                "route_confidence": result.route_confidence,
                "review_id": result.review_id,
                "ticket_id": (result.created_ticket or {}).get("ticket_id"),
                "checkpoint_id": (result.pending_checkpoint or {}).get("checkpoint_id") or resumed_from_checkpoint_id,
                "compensation_id": (result.resolved_compensation or {}).get("compensation_id"),
                "llm_calls": result.llm_calls,
                "total_latency_ms": result.total_latency_ms,
                "steps_count": len(result.trace),
            }
        )
        self.store.save_execution(
            {
                **result.to_dict(),
                "source_channel": source,
                "input_text": input_text,
                "room_number": room_number,
                "guest_name": guest_name,
                "resumed_from_checkpoint_id": resumed_from_checkpoint_id,
            }
        )
        return result

    def _run_specialist_loop(
        self,
        *,
        client: ClienteLLM,
        route_decision: RouteDecision,
        system_prompt: str,
        allowed_tools: tuple[str, ...],
        messages: list[dict[str, Any]],
        tool_context: SentixToolContext,
        trace: list[dict[str, Any]],
        calls_before: int,
        latency_before: float,
        source_channel: str,
        input_text: str = "",
        guest_name: str | None = None,
        ml_classification: dict[str, Any] | None = None,
        created_ticket: dict[str, Any] | None = None,
        resolved_compensation: dict[str, Any] | None = None,
        resumed_from_checkpoint_id: str | None = None,
    ) -> AgentExecutionResult:
        registry = build_agent_tool_registry(tool_context)
        policy = PoliticaAprobacion(self.store)
        api_tools = registry.to_api(allowed_tools)
        step_counter = len(trace)
        ml_failed = False

        for turn in range(1, self.max_steps + 1):
            response = client.completar(
                messages,
                system=system_prompt,
                tools=api_tools,
                model=client.config.model,
                temperature=0.2,
                reasoning_effort="low",
            )
            assistant_msg = _build_assistant_history_message(response)
            messages.append(assistant_msg)

            if response.reasoning:
                step_counter += 1
                trace.append(
                    TraceEvent(
                        step=step_counter,
                        event_type="razonamiento",
                        detail=f"Turno {turn}: modelo evalúa la solicitud.",
                        data={"summary": response.reasoning[:240], "latency_ms": response.latency_ms},
                    ).to_dict()
                )

            if not response.tool_calls:
                final_status = "error" if ml_failed else "completada"
                return self._record_and_return(
                    AgentExecutionResult(
                        status=final_status,
                        response_text=response.content or "Proceso completado.",
                        route=route_decision.route,
                        route_confidence=route_decision.confidence,
                        route_reason=route_decision.reason,
                        ml_classification=ml_classification,
                        created_ticket=created_ticket,
                        resolved_compensation=resolved_compensation,
                        review_id=tool_context.active_review_id,
                        trace=trace,
                        llm_calls=client.usage.calls - calls_before,
                        total_latency_ms=round(client.usage.total_latency_ms - latency_before, 2),
                    ),
                    source=source_channel,
                    input_text=input_text,
                    room_number=tool_context.active_room_number,
                    guest_name=guest_name,
                    resumed_from_checkpoint_id=resumed_from_checkpoint_id,
                )

            # Evaluamos qué herramientas son de ejecución segura vs. cuáles requieren pausa humana,
            # ejecutando primero las no bloqueantes para preservar orden y parear cada tool_call_id.
            indexed_calls = list(enumerate(response.tool_calls))
            evaluated: list[tuple[int, ToolCallRequest, ApprovalLevel, str]] = []
            for idx, call in indexed_calls:
                level, reason = policy.evaluate(
                    call.name,
                    call.arguments,
                    review_id=tool_context.active_review_id,
                    room_number=tool_context.active_room_number,
                )
                evaluated.append((idx, call, level, reason))

            safe_batch = [item for item in evaluated if item[2] is not ApprovalLevel.APPROVE]
            approve_batch = [item for item in evaluated if item[2] is ApprovalLevel.APPROVE]

            tool_results_by_idx: dict[int, dict[str, Any]] = {}
            for idx, call, level, policy_reason in safe_batch:
                raw_output, is_error = registry.execute(
                    call.name,
                    call.arguments,
                    allowed_names=allowed_tools,
                )
                parsed_output = _safe_json_loads(raw_output)
                if call.name == "classify_hotel_review":
                    if is_error:
                        ml_failed = True
                    elif parsed_output:
                        ml_classification = parsed_output
                elif call.name == "create_operational_ticket" and not is_error and parsed_output:
                    created_ticket = parsed_output
                elif call.name == "issue_guest_compensation" and not is_error and parsed_output:
                    resolved_compensation = parsed_output

                step_counter += 1
                trace.append(
                    TraceEvent(
                        step=step_counter,
                        event_type="herramienta",
                        detail=f"Ejecución de `{call.name}` (política: {level.value}).",
                        data={
                            "tool_name": call.name,
                            "arguments": call.arguments,
                            "policy_level": level.value,
                            "policy_reason": policy_reason,
                            "result": parsed_output if parsed_output is not None else raw_output,
                        },
                        is_error=is_error,
                    ).to_dict()
                )
                tool_results_by_idx[idx] = {
                    "role": "tool",
                    "tool_call_id": call.id,
                    "content": raw_output,
                }

            if approve_batch:
                pending_idx, pending_call, pending_level, pending_reason = approve_batch[0]
                # Cualquier herramienta extra de alto riesgo en el mismo turno se rechaza
                # para mantener una única decisión humana atómica por punto de control.
                for extra_idx, extra_call, _, _ in approve_batch[1:]:
                    tool_results_by_idx[extra_idx] = {
                        "role": "tool",
                        "tool_call_id": extra_call.id,
                        "content": json.dumps(
                            {
                                "status": "omitida",
                                "detail": "Solo se admite una solicitud de aprobación a la vez.",
                            },
                            ensure_ascii=False,
                        ),
                    }

                step_counter += 1
                trace.append(
                    TraceEvent(
                        step=step_counter,
                        event_type="pausa_humana",
                        detail=f"Acción `{pending_call.name}` pausada esperando aprobación gerencial.",
                        data={
                            "tool_name": pending_call.name,
                            "arguments": pending_call.arguments,
                            "policy_level": pending_level.value,
                            "policy_reason": pending_reason,
                        },
                    ).to_dict()
                )

                checkpoint = self.store.save_checkpoint(
                    {
                        "status": "pendiente",
                        "tool_name": pending_call.name,
                        "tool_call_id": pending_call.id,
                        "tool_call_index": pending_idx,
                        "tool_arguments": pending_call.arguments,
                        "policy_reason": pending_reason,
                        "route": route_decision.route,
                        "route_confidence": route_decision.confidence,
                        "route_reason": route_decision.reason,
                        "system_prompt": system_prompt,
                        "allowed_tools": list(allowed_tools),
                        "messages": messages,
                        "completed_tool_results_by_idx": {
                            str(k): v for k, v in tool_results_by_idx.items()
                        },
                        "total_tool_calls_in_turn": len(response.tool_calls),
                        "review_id": tool_context.active_review_id,
                        "room_number": tool_context.active_room_number,
                        "guest_name": guest_name,
                        "input_text": input_text,
                        "simulate_ml_failure": tool_context.simulate_ml_failure,
                        "ml_classification": ml_classification,
                        "created_ticket": created_ticket,
                        "trace": trace,
                    }
                )

                amount = pending_call.arguments.get("amount_usd")
                comp_type = pending_call.arguments.get("compensation_type", "compensación")
                pause_summary = (
                    f"Pausa gerencial (Human in the Loop): sugerencia interna de {comp_type} por "
                    f"USD {amount} sujeta a revisión de gerencia ({pending_reason})."
                )
                return self._record_and_return(
                    AgentExecutionResult(
                        status="esperando_aprobacion",
                        response_text=pause_summary,
                        route=route_decision.route,
                        route_confidence=route_decision.confidence,
                        route_reason=route_decision.reason,
                        ml_classification=ml_classification,
                        created_ticket=created_ticket,
                        pending_checkpoint=checkpoint,
                        review_id=tool_context.active_review_id,
                        trace=trace,
                        llm_calls=client.usage.calls - calls_before,
                        total_latency_ms=round(client.usage.total_latency_ms - latency_before, 2),
                    ),
                    source=source_channel,
                    input_text=input_text,
                    room_number=tool_context.active_room_number,
                    guest_name=guest_name,
                    resumed_from_checkpoint_id=resumed_from_checkpoint_id,
                )

            # Sin pausa humana: adjuntamos las observaciones en el mismo orden de los tool_calls.
            for idx in range(len(response.tool_calls)):
                messages.append(tool_results_by_idx[idx])

        step_counter += 1
        trace.append(
            TraceEvent(
                step=step_counter,
                event_type="limite_pasos",
                detail=f"Se alcanzó el tope de {self.max_steps} turnos del especialista.",
                is_error=True,
            ).to_dict()
        )
        return self._record_and_return(
            AgentExecutionResult(
                status="error",
                response_text=(
                    f"Se alcanzó el límite máximo de {self.max_steps} pasos operativos sin cerrar respuesta. "
                    "Revisa la bandeja operativa o reformula la solicitud."
                ),
                route=route_decision.route,
                route_confidence=route_decision.confidence,
                route_reason=route_decision.reason,
                ml_classification=ml_classification,
                created_ticket=created_ticket,
                review_id=tool_context.active_review_id,
                trace=trace,
                llm_calls=client.usage.calls - calls_before,
                total_latency_ms=round(client.usage.total_latency_ms - latency_before, 2),
            ),
            source=source_channel,
            input_text=input_text,
            room_number=tool_context.active_room_number,
            guest_name=guest_name,
        )

    def run(
        self,
        message: str,
        *,
        source_channel: str = "Consola Gerencia",
        room_number: str | None = None,
        guest_name: str | None = None,
        review_id: str | None = None,
        is_guest_review: bool = False,
        simulate_ml_failure: bool = False,
    ) -> AgentExecutionResult:
        """Ejecuta el pipeline completo del agente con Router, Tool Use y HITL."""
        cleaned = (message or "").strip()
        trace: list[dict[str, Any]] = []

        # Validación temprana determinista: evita llamadas LLM ante entradas vacías o de < 3 palabras.
        if not cleaned or len(cleaned.split()) < MIN_WORD_COUNT:
            trace.append(
                TraceEvent(
                    step=1,
                    event_type="validacion_entrada",
                    detail=(
                        f"Mensaje insuficiente ({len(cleaned.split())} palabras); "
                        f"mínimo requerido: {MIN_WORD_COUNT}."
                    ),
                ).to_dict()
            )
            return self._record_and_return(
                AgentExecutionResult(
                    status="aclaracion_requerida",
                    response_text=(
                        "Tu mensaje es demasiado corto o incompleto. Indica el texto completo "
                        "de la reseña del huésped o qué consulta operativa deseas revisar."
                    ),
                    route="aclaracion",
                    route_confidence=0.0,
                    route_reason="Entrada vacía o inferior al mínimo de palabras configurado.",
                    review_id=review_id,
                    trace=trace,
                ),
                source=source_channel,
                input_text=cleaned,
                room_number=room_number,
                guest_name=guest_name,
            )

        if is_guest_review and not review_id:
            inbox_item = self.store.add_inbox_review(
                review_text=cleaned,
                room_number=room_number or "Sin especificar",
                guest_name=guest_name or "Huésped",
                channel=source_channel,
            )
            review_id = inbox_item["review_id"]
            room_number = inbox_item["room_number"]

        client = self._get_llm_client()
        calls_before = client.usage.calls
        latency_before = client.usage.total_latency_ms

        try:
            router = Enrutador(client, threshold=self.router_threshold)
            decision = router.classify(
                cleaned,
                source_channel=source_channel,
                has_review_context=is_guest_review,
            )
        except LLMClientError as exc:
            trace.append(
                TraceEvent(
                    step=1,
                    event_type="error_llm",
                    detail=str(exc),
                    is_error=True,
                ).to_dict()
            )
            return self._record_and_return(
                AgentExecutionResult(
                    status="error",
                    response_text=(
                        "No fue posible conectar con el servicio LLM en este momento. "
                        "Verifica tu clave y conexión en .env."
                    ),
                    route="aclaracion",
                    route_confidence=0.0,
                    route_reason="Fallo al invocar el enrutador LLM.",
                    review_id=review_id,
                    trace=trace,
                    llm_calls=client.usage.calls - calls_before,
                    total_latency_ms=round(client.usage.total_latency_ms - latency_before, 2),
                ),
                source=source_channel,
                input_text=cleaned,
                room_number=room_number,
                guest_name=guest_name,
            )

        trace.append(
            TraceEvent(
                step=len(trace) + 1,
                event_type="router",
                detail=f"Ruta `{decision.route}` (confianza {decision.confidence:.2f}).",
                data=decision.model_dump(),
            ).to_dict()
        )

        # Cortocircuito si falta información o la confianza del Router no alcanza el umbral.
        if decision.route == "aclaracion" or not router.is_confident(decision):
            clarification_msg = (
                "No cuento con información suficiente para actuar sin adivinar. "
                "Por favor comparte el texto completo de la reseña del huésped o especifica "
                "si deseas consultar tickets abiertos o políticas del hotel."
            )
            return self._record_and_return(
                AgentExecutionResult(
                    status="aclaracion_requerida",
                    response_text=clarification_msg,
                    route="aclaracion",
                    route_confidence=decision.confidence,
                    route_reason=decision.reason,
                    review_id=review_id,
                    trace=trace,
                    llm_calls=client.usage.calls - calls_before,
                    total_latency_ms=round(client.usage.total_latency_ms - latency_before, 2),
                ),
                source=source_channel,
                input_text=cleaned,
                room_number=room_number,
                guest_name=guest_name,
            )

        if decision.route == "fuera_de_alcance":
            out_of_scope_msg = (
                "Esta solicitud está fuera del alcance de Sentix-Hotel Ops. "
                "Solo puedo analizar reseñas de huéspedes con el modelo de sentimiento, "
                "gestionar tickets operativos y consultar políticas o métricas del hotel."
            )
            return self._record_and_return(
                AgentExecutionResult(
                    status="fuera_de_alcance",
                    response_text=out_of_scope_msg,
                    route=decision.route,
                    route_confidence=decision.confidence,
                    route_reason=decision.reason,
                    review_id=review_id,
                    trace=trace,
                    llm_calls=client.usage.calls - calls_before,
                    total_latency_ms=round(client.usage.total_latency_ms - latency_before, 2),
                ),
                source=source_channel,
                input_text=cleaned,
                room_number=room_number,
                guest_name=guest_name,
            )

        tool_context = self._create_tool_context(
            simulate_ml_failure=simulate_ml_failure,
            review_id=review_id,
            room_number=room_number,
        )

        if decision.route == "consulta_operativa":
            user_prompt = cleaned
            system_prompt = OPERATIONS_SPECIALIST_PROMPT
            allowed_tools = OPERATIONS_SPECIALIST_TOOLS
        else:
            room_info = room_number or "Sin especificar"
            guest_info = guest_name or "Huésped"
            user_prompt = (
                f"Canal: {source_channel} | Habitación: {room_info} | Huésped: {guest_info}\n"
                f"Reseña/Mensaje:\n{cleaned}"
            )
            system_prompt = REVIEW_SPECIALIST_PROMPT
            allowed_tools = REVIEW_SPECIALIST_TOOLS

        messages: list[dict[str, Any]] = [{"role": "user", "content": user_prompt}]
        try:
            return self._run_specialist_loop(
                client=client,
                route_decision=decision,
                system_prompt=system_prompt,
                allowed_tools=allowed_tools,
                messages=messages,
                tool_context=tool_context,
                trace=trace,
                calls_before=calls_before,
                latency_before=latency_before,
                source_channel=source_channel,
                input_text=cleaned,
                guest_name=guest_name,
            )
        except LLMClientError as exc:
            trace.append(
                TraceEvent(
                    step=len(trace) + 1,
                    event_type="error_llm",
                    detail=str(exc),
                    is_error=True,
                ).to_dict()
            )
            return self._record_and_return(
                AgentExecutionResult(
                    status="error",
                    response_text=f"Error al comunicarse con el modelo especialista: {exc}",
                    route=decision.route,
                    route_confidence=decision.confidence,
                    route_reason=decision.reason,
                    review_id=review_id,
                    trace=trace,
                    llm_calls=client.usage.calls - calls_before,
                    total_latency_ms=round(client.usage.total_latency_ms - latency_before, 2),
                ),
                source=source_channel,
                input_text=cleaned,
                room_number=room_number,
                guest_name=guest_name,
            )

    def resolve_pending_action(
        self,
        checkpoint_id: str,
        decision: str,
        *,
        updated_amount_usd: float | None = None,
        reviewer_note: str = "",
        reviewed_by: str = "Gerencia",
    ) -> AgentExecutionResult:
        """Reanuda un punto de control tras aprobación, corrección o rechazo humano."""
        checkpoint = self.store.get_checkpoint(checkpoint_id)
        if not checkpoint:
            raise ValueError(f"No existe el punto de control '{checkpoint_id}'.")
        if checkpoint.get("status") != "pendiente":
            raise ValueError(
                f"El punto de control '{checkpoint_id}' ya fue resuelto ({checkpoint.get('status')})."
            )

        normalized_decision = (decision or "").strip().lower()
        if normalized_decision not in {"aprobar", "rechazar"}:
            raise ValueError("La decisión humana debe ser 'aprobar' o 'rechazar'.")

        client = self._get_llm_client()
        calls_before = client.usage.calls
        latency_before = client.usage.total_latency_ms

        trace: list[dict[str, Any]] = list(checkpoint.get("trace") or [])
        tool_args: dict[str, Any] = dict(checkpoint.get("tool_arguments") or {})
        room_number = checkpoint.get("room_number") or tool_args.get("room_number") or "Sin especificar"
        review_id = checkpoint.get("review_id")
        tool_name = checkpoint["tool_name"]
        tool_call_id = checkpoint["tool_call_id"]
        tool_call_index = int(checkpoint["tool_call_index"])
        total_calls = int(checkpoint.get("total_tool_calls_in_turn") or 1)

        if updated_amount_usd is not None:
            if float(updated_amount_usd) < 0:
                raise ValueError("El monto corregido no puede ser negativo.")
            tool_args["amount_usd"] = round(float(updated_amount_usd), 2)

        tool_context = self._create_tool_context(
            simulate_ml_failure=bool(checkpoint.get("simulate_ml_failure", False)),
            review_id=review_id,
            room_number=room_number,
            reviewed_by=reviewed_by,
        )
        registry = build_agent_tool_registry(tool_context)
        allowed_tools = tuple(checkpoint.get("allowed_tools") or REVIEW_SPECIALIST_TOOLS)
        resolved_compensation: dict[str, Any] | None = None

        if normalized_decision == "aprobar":
            raw_output, is_error = registry.execute(
                tool_name,
                tool_args,
                allowed_names=allowed_tools,
            )
            parsed = _safe_json_loads(raw_output)
            if not is_error and parsed:
                resolved_compensation = parsed
            checkpoint_status = "aprobada"
            trace_detail = (
                f"Gerencia aprobó `{tool_name}` (monto final USD {tool_args.get('amount_usd')})."
            )
            observation_content = raw_output
        else:
            checkpoint_status = "rechazada"
            is_error = False
            if tool_name == "issue_guest_compensation":
                resolved_compensation = self.store.record_compensation(
                    compensation_type=str(tool_args.get("compensation_type") or "bono"),
                    amount_usd=float(tool_args.get("amount_usd") or 0.0),
                    reason=str(tool_args.get("reason") or "Rechazada por gerencia"),
                    status="rechazada",
                    room_number=room_number,
                    review_id=review_id,
                    reviewed_by=reviewed_by,
                )
            note_text = reviewer_note.strip() or "Sin justificación adicional."
            trace_detail = f"Gerencia rechazó `{tool_name}` ({note_text})."
            observation_content = json.dumps(
                {
                    "status": "rechazada_por_gerencia",
                    "reviewer_note": note_text,
                    "instruction": (
                        "No emitas ninguna compensación monetaria ni la dividas en montos menores. "
                        "Redacta una respuesta empática enfocada en la atención del ticket operativo."
                    ),
                },
                ensure_ascii=False,
            )

        trace.append(
            TraceEvent(
                step=len(trace) + 1,
                event_type="decision_humana",
                detail=trace_detail,
                data={
                    "checkpoint_id": checkpoint_id,
                    "decision": checkpoint_status,
                    "final_arguments": tool_args,
                    "reviewer_note": reviewer_note,
                    "compensation": resolved_compensation,
                },
                is_error=is_error,
            ).to_dict()
        )

        # Reconstruimos los mensajes de herramientas respetando cada tool_call_id del turno pausado.
        messages: list[dict[str, Any]] = list(checkpoint.get("messages") or [])
        completed_map = dict(checkpoint.get("completed_tool_results_by_idx") or {})
        completed_map[str(tool_call_index)] = {
            "role": "tool",
            "tool_call_id": tool_call_id,
            "content": observation_content,
        }
        for idx in range(total_calls):
            messages.append(completed_map[str(idx)])

        # Quitamos issue_guest_compensation si fue rechazada para garantizar en código que no reintente.
        next_allowed_tools = (
            tuple(t for t in allowed_tools if t != "issue_guest_compensation")
            if checkpoint_status == "rechazada"
            else allowed_tools
        )

        self.store.update_checkpoint(
            checkpoint_id,
            {
                "status": checkpoint_status,
                "final_arguments": tool_args,
                "reviewer_note": reviewer_note,
                "reviewed_by": reviewed_by,
                "resolved_compensation": resolved_compensation,
            },
        )

        route_decision = RouteDecision(
            route=checkpoint["route"],
            confidence=float(checkpoint["route_confidence"]),
            reason=checkpoint["route_reason"],
        )
        try:
            return self._run_specialist_loop(
                client=client,
                route_decision=route_decision,
                system_prompt=checkpoint["system_prompt"],
                allowed_tools=next_allowed_tools,
                messages=messages,
                tool_context=tool_context,
                trace=trace,
                calls_before=calls_before,
                latency_before=latency_before,
                source_channel=f"Reanudación HITL ({checkpoint_status})",
                input_text=str(checkpoint.get("input_text") or ""),
                guest_name=checkpoint.get("guest_name"),
                ml_classification=checkpoint.get("ml_classification"),
                created_ticket=checkpoint.get("created_ticket"),
                resolved_compensation=resolved_compensation,
                resumed_from_checkpoint_id=checkpoint_id,
            )
        except LLMClientError:
            fallback_text = (
                f"Decisión gerencial registrada ({checkpoint_status}) sobre {checkpoint_id}."
                if resolved_compensation is None
                else f"Decisión gerencial registrada ({checkpoint_status}): {resolved_compensation.get('compensation_id')} por USD {resolved_compensation.get('amount_usd')}."
            )
            return self._record_and_return(
                AgentExecutionResult(
                    status="completada",
                    response_text=fallback_text,
                    route=route_decision.route,
                    route_confidence=route_decision.confidence,
                    route_reason=route_decision.reason,
                    ml_classification=checkpoint.get("ml_classification"),
                    created_ticket=checkpoint.get("created_ticket"),
                    resolved_compensation=resolved_compensation,
                    review_id=review_id,
                    trace=trace,
                    llm_calls=client.usage.calls - calls_before,
                    total_latency_ms=round(client.usage.total_latency_ms - latency_before, 2),
                ),
                source=f"Reanudación HITL ({checkpoint_status})",
                input_text=str(checkpoint.get("input_text") or ""),
                room_number=room_number,
                guest_name=checkpoint.get("guest_name"),
                resumed_from_checkpoint_id=checkpoint_id,
            )
