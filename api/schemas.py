"""
Esquemas Pydantic para validación y serialización de datos de la API REST.
Garantiza validación estricta de entradas y contratos tipados para el frontend.
"""

from typing import List, Dict, Any, Optional, Literal
from pydantic import BaseModel, Field, field_validator
from src.config import MIN_WORD_COUNT, MAX_TEXT_LENGTH


class PredictionRequest(BaseModel):
    """Esquema de solicitud de inferencia para una reseña individual."""

    text: str = Field(
        ...,
        description="Texto de la reseña en español a clasificar",
        min_length=1,
        max_length=MAX_TEXT_LENGTH,
        examples=["El hotel superó todas nuestras expectativas, las habitaciones amplias y el desayuno excelente."],
    )

    @field_validator("text")
    @classmethod
    def validate_meaningful_content(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("La reseña no puede estar vacía o contener solo espacios en blanco.")

        words = stripped.split()
        if len(words) < MIN_WORD_COUNT:
            raise ValueError(
                f"La reseña es demasiado corta ({len(words)} palabras). Ingrese al menos {MIN_WORD_COUNT} palabras."
            )

        return stripped


class PredictionResponse(BaseModel):
    """Esquema de respuesta de inferencia de sentimiento."""

    sentiment_label: str = Field(..., description="Etiqueta clasificada: 'Positivo' o 'Negativo'")
    sentiment_class: int = Field(..., description="Clase binaria: 1 (Positivo) o 0 (Negativo)")
    confidence: float = Field(..., description="Probabilidad o confianza del modelo (0.0 a 1.0)")
    probability_positive: float = Field(..., description="Probabilidad calculada para la clase positiva")
    probability_negative: float = Field(..., description="Probabilidad calculada para la clase negativa")
    model_version: str = Field(default="1.0.0", description="Versión del modelo en producción")


class NlpStepsRequest(BaseModel):
    """Esquema de solicitud para desglose paso a paso del pipeline de NLP."""

    text: str = Field(
        ...,
        description="Texto crudo a descomponer en sus etapas de procesamiento",
        min_length=1,
        max_length=MAX_TEXT_LENGTH,
    )


class NlpStepsResponse(BaseModel):
    """Esquema de respuesta con cada fase del preprocesamiento."""

    original_text: str
    normalized_text: str
    tokens: List[str]
    tokens_no_stopwords: List[str]
    stemmed_tokens: List[str]
    lemmatized_tokens: List[str]
    active_morphology: str
    final_processed_text: str


class BatchPredictionRequest(BaseModel):
    """Esquema para clasificar múltiples reseñas simultáneamente (por lote o CSV)."""

    texts: List[str] = Field(
        ...,
        description="Lista de textos de reseñas a clasificar",
        min_length=1,
        max_length=500,
    )


class BatchPredictionItem(BaseModel):
    """Resultado individual dentro de una predicción por lote."""

    index: int
    text: str
    sentiment_label: str
    sentiment_class: int
    confidence: float
    probability_positive: float
    probability_negative: float


class BatchPredictionResponse(BaseModel):
    """Resumen y detalles de la clasificación por lote."""

    total_reviews: int
    positive_count: int
    negative_count: int
    positive_ratio: float
    negative_ratio: float
    results: List[BatchPredictionItem]


class HealthResponse(BaseModel):
    """Esquema de respuesta de salud del servicio."""

    status: str
    service: str
    model_loaded: bool
    version: str
    active_morphology: str = Field(
        default="lemmatization",
        description="Técnica morfológica activa: 'lemmatization' o 'stemming'",
    )
    spacy_model_loaded: bool = Field(
        default=False,
        description="Indica si el modelo de spaCy está cargado; en caso contrario la lematización degrada a minúsculas",
    )


class RuntimeConfigResponse(BaseModel):
    """Configuración efectiva del pipeline expuesta para evitar duplicarla en el frontend."""

    model_name: str
    model_version: str
    decision_threshold: float
    min_word_count: int
    max_text_length: int
    use_lemmatization: bool
    active_morphology: str
    spacy_model_name: str
    spacy_model_loaded: bool
    negation_words: List[str]
    ngram_range: List[int]
    max_features: int
    min_df: int
    max_df: float
    sublinear_tf: bool
    random_state: int


class ThresholdUpdateRequest(BaseModel):
    """Solicitud para cambiar el umbral de decisión en tiempo de ejecución."""

    new_threshold: float = Field(
        ...,
        description="Nuevo umbral de decisión para clasificar como Positivo (0.0 a 1.0)",
        ge=0.0,
        le=1.0,
        examples=[0.5, 0.7, 0.3],
    )


class ThresholdResponse(BaseModel):
    """Respuesta confirmando el nuevo umbral de decisión."""

    decision_threshold: float = Field(..., description="Umbral de decisión vigente")
    message: str = Field(..., description="Mensaje de confirmación")


class WebhookReviewRequest(BaseModel):
    """Solicitud entrante desde el Portal QR del huésped o webhook externo."""

    review_text: str = Field(
        ...,
        description="Texto de la reseña o comentario enviado por el huésped",
        min_length=1,
        max_length=MAX_TEXT_LENGTH,
        examples=["La habitación 304 tenía humedad y el aire no enfriaba; pido un bono de 50 dólares."],
    )
    room_number: str = Field(default="Sin especificar", max_length=32)
    guest_name: str = Field(default="Huésped", max_length=80)
    channel: str = Field(default="Portal QR Habitación", max_length=60)
    auto_process: bool = Field(
        default=True,
        description="Si es True, dispara automáticamente el flujo del agente operativo",
    )
    simulate_ml_failure: bool = Field(
        default=False,
        description="Activa simulación controlada de fallo del servicio ML para auditoría",
    )

    @field_validator("review_text")
    @classmethod
    def validate_non_blank_review(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("El texto de la reseña no puede contener solo espacios en blanco.")
        if len(stripped.split()) < MIN_WORD_COUNT:
            raise ValueError(
                f"La reseña o queja debe tener al menos {MIN_WORD_COUNT} palabras para ser clasificada."
            )
        return stripped


class AgentRunRequest(BaseModel):
    """Solicitud directa al agente operativo desde consola o re-procesamiento de Inbox."""

    message: str = Field(
        ...,
        description="Mensaje, reseña o consulta operativa dirigida al agente",
        min_length=1,
        max_length=MAX_TEXT_LENGTH,
        examples=["¿Qué tickets operativos tenemos abiertos y cuál es la política de compensaciones?"],
    )
    source_channel: str = Field(default="Consola Gerencia", max_length=60)
    review_id: Optional[str] = Field(
        default=None,
        description="ID opcional de una reseña ya registrada en el Inbox (ej. REV-001)",
    )
    room_number: Optional[str] = Field(default=None, max_length=32)
    guest_name: Optional[str] = Field(default=None, max_length=80)
    is_guest_review: bool = Field(default=False)
    simulate_ml_failure: bool = Field(default=False)

    @field_validator("message")
    @classmethod
    def validate_non_blank_message(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("El mensaje no puede estar vacío.")
        return stripped


class AgentDecisionRequest(BaseModel):
    """Decisión humana (Human in the Loop) sobre un punto de control pausado."""

    checkpoint_id: str = Field(..., min_length=3, max_length=40)
    decision: Literal["aprobar", "rechazar"]
    updated_amount_usd: Optional[float] = Field(
        default=None,
        ge=0.0,
        le=500.0,
        description="Monto corregido opcional en USD al aprobar una compensación",
    )
    reviewer_note: str = Field(default="", max_length=300)
    reviewed_by: str = Field(default="Gerencia", max_length=80)


class TicketStatusUpdateRequest(BaseModel):
    """Actualización manual del estado operativo de un ticket desde gerencia."""

    status: Literal["abierto", "pendiente", "resuelto"]
    resolution_note: str = Field(default="", max_length=300)


class AgentExecutionResponse(BaseModel):
    """Resultado integral y traza auditable de una corrida o reanudación del agente."""

    status: str
    response_text: str
    route: str
    route_confidence: float
    route_reason: str
    ml_classification: Optional[Dict[str, Any]] = None
    created_ticket: Optional[Dict[str, Any]] = None
    pending_checkpoint: Optional[Dict[str, Any]] = None
    resolved_compensation: Optional[Dict[str, Any]] = None
    review_id: Optional[str] = None
    trace: List[Dict[str, Any]] = Field(default_factory=list)
    llm_calls: int = 0
    total_latency_ms: float = 0.0


class WebhookReviewResponse(BaseModel):
    """Respuesta del webhook QR con el registro de Inbox y ejecución opcional del agente."""

    inbox_item: Dict[str, Any]
    agent_result: Optional[AgentExecutionResponse] = None


class OperationsSummaryResponse(BaseModel):
    """Estado consolidado de bandeja QR, tickets, compensaciones, pausas y bitácora."""

    counts: Dict[str, int]
    inbox_reviews: List[Dict[str, Any]]
    tickets: List[Dict[str, Any]]
    compensations: List[Dict[str, Any]]
    pending_approvals: List[Dict[str, Any]]
    executions: List[Dict[str, Any]] = Field(default_factory=list)
    latest_execution: Optional[Dict[str, Any]] = None
    audit_logs: List[Dict[str, Any]]
    policies: Dict[str, Any]
