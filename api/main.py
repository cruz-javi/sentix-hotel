"""
Aplicación Principal FastAPI para Sentix-Hotel.
Expone la API REST que consume el pipeline y modelo serializados (.joblib).
No reimplementa preprocesamiento a mano; delega en el artefacto exportado.
"""

import json
import socket
from pathlib import Path
from contextlib import asynccontextmanager
from typing import Dict, Any

from fastapi import FastAPI, HTTPException, Request, status
from fastapi.middleware.cors import CORSMiddleware
import joblib
import uvicorn

from src.config import (
    SERIALIZED_PIPELINE_PATH,
    METRICS_REPORT_PATH,
    API_TITLE,
    API_VERSION,
    API_DESCRIPTION,
    DEFAULT_DECISION_THRESHOLD,
    MIN_WORD_COUNT,
    MAX_TEXT_LENGTH,
    USE_LEMMATIZATION,
    SPACY_MODEL_NAME,
    NEGATION_WORDS,
    NGRAM_RANGE,
    MAX_FEATURES,
    MIN_DF,
    MAX_DF,
    SUBLINEAR_TF,
    RANDOM_STATE,
)
from src.nlp.morphology import is_spacy_model_available
from src.agent import AgentOrchestrator, HotelOperationsStore
from api.schemas import (
    PredictionRequest,
    PredictionResponse,
    BatchPredictionRequest,
    BatchPredictionResponse,
    BatchPredictionItem,
    NlpStepsRequest,
    NlpStepsResponse,
    HealthResponse,
    RuntimeConfigResponse,
    ThresholdUpdateRequest,
    ThresholdResponse,
    WebhookReviewRequest,
    WebhookReviewResponse,
    AgentRunRequest,
    AgentDecisionRequest,
    AgentExecutionResponse,
    OperationsSummaryResponse,
    TicketStatusUpdateRequest,
)

# Estado global de la aplicación (artefactos cargados en memoria)
app_state: Dict[str, Any] = {
    "pipeline": None,
    "metrics_report": None,
    "decision_threshold": DEFAULT_DECISION_THRESHOLD,
    "agent_store": None,
    "agent_llm_client": None,
}

# El nombre del código 422 cambió en versiones recientes de Starlette; se usa el entero
# para mantener compatibilidad con ambas nomenclaturas sin generar avisos de deprecación.
HTTP_422_UNPROCESSABLE = 422


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Carga los artefactos serializados al arrancar la aplicación."""
    if SERIALIZED_PIPELINE_PATH.exists():
        app_state["pipeline"] = joblib.load(SERIALIZED_PIPELINE_PATH)
        print(f"[API Startup] Pipeline cargado desde: {SERIALIZED_PIPELINE_PATH}")
    else:
        print(f"[API Startup] AVISO: No se encontró {SERIALIZED_PIPELINE_PATH}")

    if METRICS_REPORT_PATH.exists():
        with open(METRICS_REPORT_PATH, "r", encoding="utf-8") as f:
            app_state["metrics_report"] = json.load(f)
        print(f"[API Startup] Reporte de métricas cargado desde: {METRICS_REPORT_PATH}")

    app_state.setdefault("decision_threshold", DEFAULT_DECISION_THRESHOLD)
    if app_state.get("agent_store") is None:
        app_state["agent_store"] = HotelOperationsStore()

    yield

    app_state.clear()


app = FastAPI(
    title=API_TITLE,
    version=API_VERSION,
    description=API_DESCRIPTION,
    lifespan=lifespan,
)

# Configuración de CORS para permitir consumo desde el frontend local.
# No se habilitan credenciales porque el comodín "*" es incompatible con ellas según la
# especificación CORS; el servicio no usa cookies ni autenticación.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _detect_lan_ipv4_addresses() -> list[str]:
    """Detecta direcciones IPv4 de red local para facilitar acceso móvil vía QR en Wi-Fi."""
    candidates: list[str] = []
    # Se usa connect UDP sin enviar tráfico real para identificar la interfaz de salida activa.
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe_socket:
            probe_socket.connect(("8.8.8.8", 80))
            primary_ip = probe_socket.getsockname()[0]
            if primary_ip and not primary_ip.startswith(("127.", "169.254.")):
                candidates.append(primary_ip)
    except OSError:
        pass

    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            addr = info[4][0]
            if addr and not addr.startswith(("127.", "169.254.")) and addr not in candidates:
                candidates.append(addr)
    except OSError:
        pass

    return candidates


@app.get("/api/network-info", tags=["Monitoreo"])
async def get_network_info(request: Request):
    """Retorna la URL LAN recomendada para generar códigos QR escaneables en red local."""
    active_port = request.url.port or 8000
    lan_ips = _detect_lan_ipv4_addresses()
    recommended_lan_url = f"http://{lan_ips[0]}:{active_port}" if lan_ips else None
    return {
        "port": active_port,
        "local_ips": lan_ips,
        "recommended_lan_url": recommended_lan_url,
    }


@app.get("/api/health", response_model=HealthResponse, tags=["Monitoreo"])
async def health_check():
    """Verifica la disponibilidad del servicio y el estado del modelo cargado."""
    return HealthResponse(
        status="healthy",
        service=API_TITLE,
        model_loaded=app_state["pipeline"] is not None,
        version=API_VERSION,
        active_morphology="lemmatization" if USE_LEMMATIZATION else "stemming",
        spacy_model_loaded=is_spacy_model_available(),
    )


@app.get("/api/config", response_model=RuntimeConfigResponse, tags=["Configuración"])
async def get_runtime_config():
    """
    Expone la configuración efectiva del pipeline en tiempo de ejecución.

    Evita que el frontend duplique umbrales, rangos de n-gramas o listas de negaciones:
    cualquier cambio en src/config.py se refleja automáticamente en la interfaz.
    """
    metrics_report = app_state.get("metrics_report") or {}
    return RuntimeConfigResponse(
        model_name=metrics_report.get("model_name", "LogisticRegression_Tfidf"),
        model_version=API_VERSION,
        decision_threshold=app_state.get("decision_threshold", DEFAULT_DECISION_THRESHOLD),
        min_word_count=MIN_WORD_COUNT,
        max_text_length=MAX_TEXT_LENGTH,
        use_lemmatization=USE_LEMMATIZATION,
        active_morphology="lemmatization" if USE_LEMMATIZATION else "stemming",
        spacy_model_name=SPACY_MODEL_NAME,
        spacy_model_loaded=is_spacy_model_available(),
        negation_words=list(NEGATION_WORDS),
        ngram_range=list(NGRAM_RANGE),
        max_features=MAX_FEATURES,
        min_df=MIN_DF,
        max_df=MAX_DF,
        sublinear_tf=SUBLINEAR_TF,
        random_state=RANDOM_STATE,
    )


@app.put("/api/config/threshold", response_model=ThresholdResponse, tags=["Configuración"])
async def update_decision_threshold(request: ThresholdUpdateRequest):
    """
    Cambia el umbral de decisión en tiempo de ejecución.

    Permite ajustar la sensibilidad del clasificador sin reiniciar el servicio:
    un umbral más alto exige más confianza para etiquetar como Positivo;
    uno más bajo clasifica más reseñas como Positivas.
    """
    app_state["decision_threshold"] = float(request.new_threshold)
    return ThresholdResponse(
        decision_threshold=app_state["decision_threshold"],
        message=f"Umbral de decisión actualizado a {app_state.get('decision_threshold', DEFAULT_DECISION_THRESHOLD):.2f}",
    )


@app.post("/api/predict", response_model=PredictionResponse, tags=["Inferencia"])
async def predict_sentiment(request: PredictionRequest):
    """
    Clasifica el sentimiento de una reseña hotelera en español.

    Retorna la clase (Positivo/Negativo) y las probabilidades estimadas por el modelo.
    """
    pipeline = app_state.get("pipeline")
    if pipeline is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="El modelo de machine learning no está cargado. Ejecute el script de entrenamiento primero.",
        )

    try:
        # Predecir probabilidades con el pipeline serializado
        # [0] probabilidad de Negativo (clase 0), [1] probabilidad de Positivo (clase 1)
        probabilities = pipeline.predict_proba([request.text])[0]
        prob_neg = float(probabilities[0])
        prob_pos = float(probabilities[1])

        # Asignación de clase según umbral dinámico
        predicted_class = 1 if prob_pos >= app_state.get("decision_threshold", DEFAULT_DECISION_THRESHOLD) else 0
        sentiment_label = "Positivo" if predicted_class == 1 else "Negativo"
        confidence = prob_pos if predicted_class == 1 else prob_neg

        return PredictionResponse(
            sentiment_label=sentiment_label,
            sentiment_class=predicted_class,
            confidence=round(confidence, 4),
            probability_positive=round(prob_pos, 4),
            probability_negative=round(prob_neg, 4),
            model_version=API_VERSION,
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error durante la inferencia: {str(exc)}",
        )


@app.post("/api/predict-batch", response_model=BatchPredictionResponse, tags=["Inferencia"])
async def predict_batch(request: BatchPredictionRequest):
    """
    Clasifica un conjunto de reseñas en lote (útil para procesamiento masivo de CSVs).
    """
    pipeline = app_state.get("pipeline")
    if pipeline is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="El modelo de machine learning no está cargado.",
        )

    try:
        valid_texts = [text.strip() for text in request.texts if text.strip()]
        if not valid_texts:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Ninguno de los textos proporcionados contiene caracteres válidos.",
            )

        # Validación por elemento equivalente a la del endpoint individual, para que el
        # lote no admita entradas que el clasificador no podría procesar correctamente.
        for position, text_item in enumerate(valid_texts, start=1):
            if len(text_item) > MAX_TEXT_LENGTH:
                raise HTTPException(
                    status_code=HTTP_422_UNPROCESSABLE,
                    detail=(
                        f"La reseña #{position} excede el límite de {MAX_TEXT_LENGTH} caracteres."
                    ),
                )
            if len(text_item.split()) < MIN_WORD_COUNT:
                raise HTTPException(
                    status_code=HTTP_422_UNPROCESSABLE,
                    detail=(
                        f"La reseña #{position} tiene menos de {MIN_WORD_COUNT} palabras "
                        "y no aporta señal suficiente para clasificar."
                    ),
                )

        probabilities = pipeline.predict_proba(valid_texts)
        results = []
        positive_count = 0

        for idx, (text_item, probs) in enumerate(zip(valid_texts, probabilities)):
            prob_neg = float(probs[0])
            prob_pos = float(probs[1])
            is_pos = prob_pos >= app_state.get("decision_threshold", DEFAULT_DECISION_THRESHOLD)
            if is_pos:
                positive_count += 1

            results.append(
                BatchPredictionItem(
                    index=idx + 1,
                    text=text_item[:150] + ("..." if len(text_item) > 150 else ""),
                    sentiment_label="Positivo" if is_pos else "Negativo",
                    sentiment_class=1 if is_pos else 0,
                    confidence=round(prob_pos if is_pos else prob_neg, 4),
                    probability_positive=round(prob_pos, 4),
                    probability_negative=round(prob_neg, 4),
                )
            )

        total = len(results)
        negative_count = total - positive_count

        return BatchPredictionResponse(
            total_reviews=total,
            positive_count=positive_count,
            negative_count=negative_count,
            positive_ratio=round(positive_count / total, 4) if total > 0 else 0.0,
            negative_ratio=round(negative_count / total, 4) if total > 0 else 0.0,
            results=results,
        )
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error durante la inferencia por lote: {str(exc)}",
        )


@app.post("/api/nlp-steps", response_model=NlpStepsResponse, tags=["Explicabilidad"])
async def explain_nlp_steps(request: NlpStepsRequest):
    """
    Desglosa el texto paso a paso en cada fase del pipeline de NLP.

    Alimenta la vista interactiva de explicabilidad en el frontend.
    """
    pipeline = app_state.get("pipeline")
    if pipeline is None or "preprocessor" not in pipeline.named_steps:
        # Si no hay pipeline cargado, instanciamos preprocesador directamente
        from src.nlp.pipeline import TextPreprocessor
        preprocessor = TextPreprocessor()
    else:
        preprocessor = pipeline.named_steps["preprocessor"]

    breakdown = preprocessor.get_step_by_step_breakdown(request.text)
    return NlpStepsResponse(**breakdown)


@app.get("/api/metrics", tags=["Métricas"])
async def get_metrics():
    """
    Retorna el reporte de métricas y matriz de confusión del modelo en producción.
    """
    report = app_state.get("metrics_report")
    if report is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No se encontró el reporte de métricas. Ejecute el entrenamiento para generarlo.",
        )
    return report


def _get_agent_store() -> HotelOperationsStore:
    store = app_state.get("agent_store")
    if store is None:
        store = HotelOperationsStore()
        app_state["agent_store"] = store
    return store


def _build_agent_orchestrator() -> AgentOrchestrator:
    return AgentOrchestrator(
        store=_get_agent_store(),
        llm_client=app_state.get("agent_llm_client"),
        pipeline=app_state.get("pipeline"),
        metrics_report=app_state.get("metrics_report"),
        decision_threshold=float(app_state.get("decision_threshold", DEFAULT_DECISION_THRESHOLD)),
    )


@app.post("/api/webhooks/review", response_model=WebhookReviewResponse, tags=["Portal QR y Webhooks"])
def ingest_guest_review_webhook(request: WebhookReviewRequest):
    """
    Recibe reseñas desde el Portal QR de habitación o webhooks externos.

    Registra la entrada en el Inbox operativo y, si `auto_process=True`,
    ejecuta automáticamente el flujo completo del agente sobre la reseña.
    """
    store = _get_agent_store()
    inbox_item = store.add_inbox_review(
        review_text=request.review_text,
        room_number=request.room_number,
        guest_name=request.guest_name,
        channel=request.channel,
    )

    agent_result = None
    if request.auto_process:
        orchestrator = _build_agent_orchestrator()
        execution = orchestrator.run(
            request.review_text,
            source_channel=request.channel,
            room_number=inbox_item["room_number"],
            guest_name=inbox_item["guest_name"],
            review_id=inbox_item["review_id"],
            is_guest_review=True,
            simulate_ml_failure=request.simulate_ml_failure,
        )
        agent_result = AgentExecutionResponse(**execution.to_dict())
        updated_item = store.get_inbox_review(inbox_item["review_id"])
        if updated_item is not None:
            inbox_item = updated_item

    return WebhookReviewResponse(inbox_item=inbox_item, agent_result=agent_result)


@app.post("/api/agent/run", response_model=AgentExecutionResponse, tags=["Agente Operativo"])
def run_agent_operation(request: AgentRunRequest):
    """Ejecuta el agente operativo sobre una consulta de gerencia o reseña del Inbox."""
    store = _get_agent_store()
    message_text = request.message
    room_number = request.room_number
    guest_name = request.guest_name
    source_channel = request.source_channel
    is_guest_review = request.is_guest_review

    if request.review_id:
        inbox_item = store.get_inbox_review(request.review_id)
        if inbox_item is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"No existe la reseña '{request.review_id}' en el Inbox.",
            )
        # Cuando se atiende una reseña existente desde el Inbox, se preserva su contexto real.
        room_number = room_number or inbox_item["room_number"]
        guest_name = guest_name or inbox_item["guest_name"]
        source_channel = inbox_item["channel"]
        is_guest_review = True
        if len(message_text.split()) <= 5 and "atender" in message_text.lower():
            message_text = inbox_item["review_text"]

    orchestrator = _build_agent_orchestrator()
    execution = orchestrator.run(
        message_text,
        source_channel=source_channel,
        room_number=room_number,
        guest_name=guest_name,
        review_id=request.review_id,
        is_guest_review=is_guest_review,
        simulate_ml_failure=request.simulate_ml_failure,
    )
    return AgentExecutionResponse(**execution.to_dict())


@app.post("/api/agent/decision", response_model=AgentExecutionResponse, tags=["Agente Operativo"])
def resolve_agent_checkpoint(request: AgentDecisionRequest):
    """Aprueba, corrige el monto o rechaza una acción pausada (Human in the Loop)."""
    orchestrator = _build_agent_orchestrator()
    try:
        execution = orchestrator.resolve_pending_action(
            request.checkpoint_id,
            request.decision,
            updated_amount_usd=request.updated_amount_usd,
            reviewer_note=request.reviewer_note,
            reviewed_by=request.reviewed_by,
        )
    except ValueError as exc:
        detail = str(exc)
        status_code = status.HTTP_404_NOT_FOUND if "No existe" in detail else status.HTTP_400_BAD_REQUEST
        raise HTTPException(status_code=status_code, detail=detail) from exc

    return AgentExecutionResponse(**execution.to_dict())


@app.get("/api/agent/operations", response_model=OperationsSummaryResponse, tags=["Agente Operativo"])
def get_agent_operations():
    """Retorna el estado operativo del Inbox QR, tickets, aprobaciones pendientes y bitácora."""
    store = _get_agent_store()
    summary = store.get_summary(limit=20)
    policies_payload = store.load_policies("todas")
    return OperationsSummaryResponse(
        **summary,
        audit_logs=store.read_audit_logs(limit=25),
        policies=policies_payload.get("policies") or {},
    )


@app.patch("/api/agent/tickets/{ticket_id}", tags=["Agente Operativo"])
def update_agent_ticket_status(ticket_id: str, request: TicketStatusUpdateRequest):
    """Permite a gerencia marcar un ticket como pendiente, resuelto o reabrirlo."""
    store = _get_agent_store()
    try:
        updated = store.update_ticket_status(
            ticket_id=ticket_id,
            status=request.status,
            resolution_note=request.resolution_note,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    if updated is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No existe el ticket '{ticket_id}'.",
        )
    store.append_audit_log(
        {
            "event": "ticket_status",
            "ticket_id": ticket_id,
            "status": updated["status"],
            "route": "gestion_tickets",
            "llm_calls": 0,
            "total_latency_ms": 0.0,
        }
    )
    return updated


@app.post("/api/agent/reset", tags=["Agente Operativo"])
def reset_agent_operations():
    """Reinicia el estado operativo en memoria y disco para iniciar una nueva demostración."""
    store = _get_agent_store()
    store.reset_runtime_state()
    return {"status": "reset", "message": "Bandeja operativa, tickets, pausas y bitácora reiniciados."}


# Servir Frontend interactivo como archivos estáticos en la raíz
frontend_dist_dir = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if frontend_dist_dir.exists():
    from fastapi.staticfiles import StaticFiles
    app.mount("/", StaticFiles(directory=str(frontend_dist_dir), html=True), name="frontend")


if __name__ == "__main__":
    uvicorn.run("api.main:app", host="127.0.0.1", port=8000, reload=True)

