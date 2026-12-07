"""
Módulo base del agente operativo Sentix-Hotel Ops.

Incluye el cliente LLM ligero compatible con Groq/OpenAI sobre httpx y el
almacén de estado operativo para Inbox QR, tickets, compensaciones y auditoría.
"""

from src.agent.approval import ApprovalLevel, PoliticaAprobacion
from src.agent.llm_client import (
    ClienteLLM,
    LLMClientError,
    LLMConfig,
    LLMResponse,
    LLMUsageStats,
    ToolCallRequest,
    load_llm_config,
)
from src.agent.orchestrator import AgentExecutionResult, AgentOrchestrator, TraceEvent
from src.agent.router import DEFAULT_ROUTER_THRESHOLD, Enrutador, RouteDecision
from src.agent.store import HotelOperationsStore
from src.agent.tools import (
    OPERATIONS_SPECIALIST_TOOLS,
    REVIEW_SPECIALIST_TOOLS,
    Herramienta,
    RegistroHerramientas,
    SentixToolContext,
    build_agent_tool_registry,
)

__all__ = [
    "ApprovalLevel",
    "PoliticaAprobacion",
    "AgentExecutionResult",
    "AgentOrchestrator",
    "TraceEvent",
    "DEFAULT_ROUTER_THRESHOLD",
    "Enrutador",
    "RouteDecision",
    "ClienteLLM",
    "LLMClientError",
    "LLMConfig",
    "LLMResponse",
    "LLMUsageStats",
    "ToolCallRequest",
    "HotelOperationsStore",
    "Herramienta",
    "RegistroHerramientas",
    "SentixToolContext",
    "REVIEW_SPECIALIST_TOOLS",
    "OPERATIONS_SPECIALIST_TOOLS",
    "build_agent_tool_registry",
    "load_llm_config",
]
