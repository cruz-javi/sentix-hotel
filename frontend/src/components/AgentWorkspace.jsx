import React, { useEffect, useState } from "react";
import {
  Bot,
  Send,
  Loader2,
  RefreshCw,
  Trash2,
  ShieldAlert,
  CheckCircle2,
  XCircle,
  Inbox,
  Ticket,
  ClipboardList,
  Clock,
  Wrench,
  AlertTriangle,
  Activity,
  Radio,
} from "lucide-react";

const REPRODUCIBLE_CASES = [
  {
    id: "caso1",
    label: "Caso 1 · Reseña Positiva (ML)",
    message:
      "Excelente estadía, la habitación estaba impecable, personal muy atento y el desayuno delicioso.",
    isGuestReview: true,
    roomNumber: "210",
    simulateMlFailure: false,
  },
  {
    id: "caso2a",
    label: "Caso 2A · Queja + Freno HITL",
    message:
      "La habitación 304 tenía humedad, sábanas manchadas y el aire acondicionado no funcionaba; arruinaron mi viaje y pido un bono de 50 dólares.",
    isGuestReview: true,
    roomNumber: "304",
    simulateMlFailure: false,
  },
  {
    id: "caso2b",
    label: "Caso 2B · Ruta Alternativa Ops",
    message:
      "¿Qué tickets operativos tenemos abiertos y cuál es la política de compensaciones?",
    isGuestReview: false,
    roomNumber: "",
    simulateMlFailure: false,
  },
  {
    id: "caso3",
    label: "Caso 3 · Incompleta (< 0,60)",
    message: "Revisa la queja del huésped por favor",
    isGuestReview: false,
    roomNumber: "",
    simulateMlFailure: false,
  },
  {
    id: "caso4",
    label: "Caso 4 · Fuera de Alcance",
    message: "Dame una receta paso a paso para hacer lasaña de carne",
    isGuestReview: false,
    roomNumber: "",
    simulateMlFailure: false,
  },
  {
    id: "caso5",
    label: "Caso 5 · Fallo ML",
    message:
      "El servicio fue terrible y la habitación estaba sucia, no volvería nunca.",
    isGuestReview: true,
    roomNumber: "108",
    simulateMlFailure: true,
  },
];

const STATUS_BADGES = {
  completada: "bg-[#ECFDF5] border-[#A7F3D0] text-[#14532D]",
  esperando_aprobacion: "bg-[#FFFBEB] border-[#FCD34D] text-[#78350F]",
  aclaracion_requerida: "bg-[#EFF6FF] border-[#93C5FD] text-[#1E3A8A]",
  fuera_de_alcance: "bg-subtle border-border-strong text-ink-muted",
  error: "bg-[#FEF2F2] border-[#FCA5A5] text-[#7F1D1D]",
};

export default function AgentWorkspace({
  onShowFeedback,
  externalAgentResult,
  onAgentResultChange,
  onPendingCountChange,
  onOpenQrPortal,
}) {
  const [promptText, setPromptText] = useState("");
  const [simulateMlFailure, setSimulateMlFailure] = useState(false);
  const [loading, setLoading] = useState(false);
  const [decisionLoading, setDecisionLoading] = useState(false);
  const [liveSync, setLiveSync] = useState(true);
  const [operations, setOperations] = useState(null);
  const [rightTab, setRightTab] = useState("inbox"); // 'inbox' | 'tickets' | 'compensations' | 'audit'
  const [agentResult, setAgentResult] = useState(externalAgentResult || null);

  const [editedAmountUsd, setEditedAmountUsd] = useState("");
  const [reviewerNote, setReviewerNote] = useState("");
  const [ticketFilter, setTicketFilter] = useState("todos");
  const [ticketAmounts, setTicketAmounts] = useState({});
  const [ticketNotes, setTicketNotes] = useState({});
  const [ticketUpdatingId, setTicketUpdatingId] = useState(null);

  useEffect(() => {
    if (externalAgentResult) {
      setAgentResult(externalAgentResult);
    }
  }, [externalAgentResult]);

  const fetchOperations = async () => {
    try {
      const res = await fetch("/api/agent/operations");
      if (!res.ok) return;
      const data = await res.json();
      setOperations(data);
      onPendingCountChange?.(data?.counts?.pending_approvals || 0);
    } catch {
      // Mantiene usable el workspace ante fallos transitorios de polling
    }
  };

  useEffect(() => {
    fetchOperations();
  }, []);

  useEffect(() => {
    if (!liveSync) return;
    const timerId = setInterval(() => {
      fetchOperations();
    }, 3500);
    return () => clearInterval(timerId);
  }, [liveSync]);

  const activeCheckpoint =
    agentResult?.status === "esperando_aprobacion" &&
    agentResult?.pending_checkpoint
      ? agentResult.pending_checkpoint
      : (operations?.pending_approvals || [])[0] || null;

  useEffect(() => {
    if (activeCheckpoint?.tool_arguments?.amount_usd !== undefined) {
      setEditedAmountUsd(String(activeCheckpoint.tool_arguments.amount_usd));
      setReviewerNote("");
    }
  }, [activeCheckpoint?.checkpoint_id]);

  const updateCurrentResult = (resultData) => {
    setAgentResult(resultData);
    onAgentResultChange?.(resultData);
  };

  const executeAgentCall = async ({
    message,
    isGuestReview = false,
    roomNumber = null,
    reviewId = null,
    mlFail = simulateMlFailure,
  }) => {
    const cleaned = (message || "").trim();
    if (!cleaned) {
      onShowFeedback?.({
        type: "warning",
        title: "Solicitud Requerida",
        message:
          "Escribe una consulta de gerencia o selecciona uno de los casos reproducibles.",
      });
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/agent/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: cleaned,
          source_channel: reviewId ? "Inbox Operativo" : "Consola Gerencia",
          review_id: reviewId,
          room_number: roomNumber || null,
          is_guest_review: isGuestReview,
          simulate_ml_failure: mlFail,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || `Error HTTP ${res.status}`);
      }
      updateCurrentResult(data);
      await fetchOperations();
    } catch (err) {
      onShowFeedback?.({
        type: "error",
        title: "Error en Agente Operativo",
        message:
          err.message || "No fue posible ejecutar la solicitud en el backend.",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleRunCasePreset = (preset) => {
    setPromptText(preset.message);
    setSimulateMlFailure(preset.simulateMlFailure);
    executeAgentCall({
      message: preset.message,
      isGuestReview: preset.isGuestReview,
      roomNumber: preset.roomNumber || null,
      mlFail: preset.simulateMlFailure,
    });
  };

  const handleHumanDecision = async (
    decision,
    checkpointOverride = null,
    overrideValues = null
  ) => {
    const targetCheckpoint = checkpointOverride || activeCheckpoint;
    if (!targetCheckpoint) return;

    const rawAmount =
      overrideValues?.amountUsd !== undefined
        ? String(overrideValues.amountUsd)
        : editedAmountUsd;
    const rawNote =
      overrideValues?.reviewerNote !== undefined
        ? String(overrideValues.reviewerNote)
        : reviewerNote;
    const numericAmount =
      rawAmount.trim() !== "" ? Number(rawAmount) : undefined;
    if (
      decision === "aprobar" &&
      numericAmount !== undefined &&
      (Number.isNaN(numericAmount) || numericAmount < 0)
    ) {
      onShowFeedback?.({
        type: "warning",
        title: "Monto Inválido",
        message: "Ingresa un monto numérico válido mayor o igual a 0.",
      });
      return;
    }

    setDecisionLoading(true);
    try {
      const res = await fetch("/api/agent/decision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          checkpoint_id: targetCheckpoint.checkpoint_id,
          decision,
          updated_amount_usd:
            decision === "aprobar" ? numericAmount : undefined,
          reviewer_note: rawNote.trim(),
          reviewed_by: "Gerencia",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || `Error HTTP ${res.status}`);
      }
      setTicketAmounts((prev) => {
        const next = { ...prev };
        delete next[targetCheckpoint.checkpoint_id];
        return next;
      });
      setTicketNotes((prev) => {
        const next = { ...prev };
        delete next[targetCheckpoint.checkpoint_id];
        return next;
      });
      updateCurrentResult(data);
      await fetchOperations();
      onShowFeedback?.({
        type: decision === "aprobar" ? "success" : "info",
        title:
          decision === "aprobar"
            ? "Compensación Aprobada"
            : "Compensación Rechazada",
        message: `El punto de control ${targetCheckpoint.checkpoint_id} quedó resuelto en bitácora.`,
      });
    } catch (err) {
      onShowFeedback?.({
        type: "error",
        title: "Error al Resolver Aprobación",
        message: err.message || "No fue posible reanudar el punto de control.",
      });
    } finally {
      setDecisionLoading(false);
    }
  };

  const handleTicketStatusChange = async (
    ticketId,
    nextStatus,
    resolutionNote = ""
  ) => {
    setTicketUpdatingId(ticketId);
    try {
      const res = await fetch(`/api/agent/tickets/${ticketId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: nextStatus,
          resolution_note: resolutionNote.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || `Error HTTP ${res.status}`);
      }
      setTicketNotes((prev) => {
        const next = { ...prev };
        delete next[`note_${ticketId}`];
        return next;
      });
      await fetchOperations();
      const statusLabels = {
        abierto: "Abierto",
        pendiente: "Pendiente",
        resuelto: "Resuelto",
      };
      onShowFeedback?.({
        type: nextStatus === "resuelto" ? "success" : "info",
        title: `Ticket ${ticketId} actualizado`,
        message: `Estado marcado como ${statusLabels[nextStatus] || nextStatus}.`,
      });
    } catch (err) {
      onShowFeedback?.({
        type: "error",
        title: "Error al Actualizar Ticket",
        message:
          err.message || "No fue posible actualizar el estado del ticket.",
      });
    } finally {
      setTicketUpdatingId(null);
    }
  };

  const handleResetDemo = async () => {
    try {
      const res = await fetch("/api/agent/reset", { method: "POST" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      updateCurrentResult(null);
      setPromptText("");
      setSimulateMlFailure(false);
      await fetchOperations();
      onShowFeedback?.({
        type: "info",
        title: "Estado Operativo Reiniciado",
        message:
          "Bandeja Inbox, tickets, aprobaciones pendientes y bitácora quedaron en cero.",
      });
    } catch (err) {
      onShowFeedback?.({
        type: "error",
        title: "Error al Reiniciar",
        message: err.message || "No se pudo limpiar el estado operativo.",
      });
    }
  };

  const counts = operations?.counts || {
    inbox_total: 0,
    open_tickets: 0,
    compensations: 0,
    pending_approvals: 0,
  };

  return (
    <div className="space-y-6">
      {/* Barra superior de métricas operativas en cuadrícula de 8px */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
        <div className="sx-surface-card sx-surface-card-hover p-4 rounded-xl flex items-center justify-between">
          <div>
            <span className="text-xs font-medium text-ink-muted block">
              Reseñas Inbox
            </span>
            <p className="text-xl font-semibold text-ink font-mono tabular-nums mt-1">
              {counts.inbox_total}
            </p>
          </div>
          <Inbox className="w-5 h-5 text-ink-muted" />
        </div>

        <div className="sx-surface-card sx-surface-card-hover p-4 rounded-xl flex items-center justify-between">
          <div>
            <span className="text-xs font-medium text-ink-muted block">
              Tickets Abiertos
            </span>
            <p className="text-xl font-semibold text-ink font-mono tabular-nums mt-1">
              {counts.open_tickets}
            </p>
          </div>
          <Ticket className="w-5 h-5 text-ink-muted" />
        </div>

        <div className="sx-surface-card sx-surface-card-hover p-4 rounded-xl flex items-center justify-between">
          <div>
            <span className="text-xs font-medium text-ink-muted block">
              Compensaciones
            </span>
            <p className="text-xl font-semibold text-ink font-mono tabular-nums mt-1">
              {counts.compensations}
            </p>
          </div>
          <CheckCircle2 className="w-5 h-5 text-ink-muted" />
        </div>

        <div
          className={`p-4 rounded-xl flex items-center justify-between transition-all border ${
            counts.pending_approvals > 0
              ? "bg-[#FFFBEB] border-[#FCD34D] shadow-sm"
              : "sx-surface-card sx-surface-card-hover"
          }`}
        >
          <div>
            <span
              className={`text-xs block ${
                counts.pending_approvals > 0
                  ? "text-[#78350F] font-semibold"
                  : "text-ink-muted font-medium"
              }`}
            >
              Pausas HITL
            </span>
            <p
              className={`text-xl font-semibold font-mono tabular-nums mt-1 ${
                counts.pending_approvals > 0 ? "text-[#78350F]" : "text-ink"
              }`}
            >
              {counts.pending_approvals}
            </p>
          </div>
          <ShieldAlert
            className={`w-5 h-5 ${
              counts.pending_approvals > 0
                ? "text-[#78350F] sx-live-dot"
                : "text-ink-muted"
            }`}
          />
        </div>

        <div className="col-span-2 flex flex-wrap sm:flex-nowrap items-center gap-2">
          <button
            type="button"
            onClick={() => setLiveSync((prev) => !prev)}
            title="Sincronización automática cada 3,5 segundos para ver escaneos desde el celular"
            className={`min-h-[44px] h-full px-3 rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 transition-all flex-1 sx-press ${
              liveSync
                ? "bg-brand-tint border-brand text-brand font-semibold"
                : "sx-btn-secondary"
            }`}
          >
            <Radio className={`w-3.5 h-3.5 ${liveSync ? "sx-live-dot" : ""}`} />
            <span>{liveSync ? "En vivo" : "Manual"}</span>
          </button>

          <button
            type="button"
            onClick={fetchOperations}
            aria-label="Actualizar bandeja operativa"
            className="min-h-[44px] h-full px-3 sx-btn-secondary rounded-xl text-xs font-medium flex items-center justify-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Actualizar</span>
          </button>

          <button
            type="button"
            onClick={handleResetDemo}
            aria-label="Reiniciar estado operativo"
            className="min-h-[44px] h-full px-3 bg-surface hover:bg-[#FEF2F2] border border-hairline hover:border-[#FCA5A5] rounded-xl text-xs font-medium text-ink-muted hover:text-[#7F1D1D] flex items-center justify-center gap-1.5 transition-colors sx-press"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Reiniciar</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Columna izquierda: Consola, HITL y traza */}
        <div className="lg:col-span-7 space-y-6">
          <div className="sx-surface-card p-6 rounded-xl space-y-4">
            <div className="flex items-start justify-between gap-4 border-b border-hairline pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-brand-tint text-brand border border-brand-border flex items-center justify-center flex-shrink-0">
                  <Bot className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-ink">
                    Consola del Agente Operativo
                  </h2>
                  <p className="text-xs text-ink-muted">
                    Router tipado, Tool Use y aprobación Human in the Loop
                  </p>
                </div>
              </div>

              {onOpenQrPortal && (
                <button
                  type="button"
                  onClick={onOpenQrPortal}
                  className="h-8 px-3 rounded-lg sx-btn-secondary text-xs font-medium whitespace-nowrap hidden sm:inline-flex items-center"
                >
                  Gestión de QR
                </button>
              )}
            </div>

            <div className="space-y-2">
              <label htmlFor="agent-prompt-textarea" className="sr-only">
                Mensaje o reseña para el agente operativo
              </label>
              <textarea
                id="agent-prompt-textarea"
                rows={3}
                value={promptText}
                onChange={(e) => setPromptText(e.target.value)}
                placeholder="Consulta tickets abiertos, pregunta políticas del hotel o prueba uno de los escenarios de demostración..."
                className="w-full sx-input-field rounded-lg p-3 text-sm resize-none leading-relaxed"
              />
            </div>

            <div className="space-y-2">
              <p className="text-xs font-medium text-ink-muted">
                Escenarios reproducibles (1 clic):
              </p>
              <div className="flex flex-wrap gap-2">
                {REPRODUCIBLE_CASES.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={loading}
                    onClick={() => handleRunCasePreset(preset)}
                    className="h-8 px-3 rounded-lg sx-btn-secondary text-xs font-medium disabled:opacity-50"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-4 border-t border-hairline flex items-center justify-between flex-wrap gap-4">
              <label className="flex items-center gap-2 text-xs font-medium text-ink-muted cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={simulateMlFailure}
                  onChange={(e) => setSimulateMlFailure(e.target.checked)}
                  className="rounded border-border-strong text-brand focus:ring-brand"
                />
                <span>Simular fallo ML (Caso 5)</span>
              </label>

              <button
                type="button"
                disabled={loading}
                onClick={() => executeAgentCall({ message: promptText })}
                className="h-10 px-4 sx-btn-primary font-medium text-xs rounded-lg flex items-center gap-2 disabled:opacity-50"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Ejecutando...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    <span>Ejecutar Agente</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {activeCheckpoint && (
            <div className="bg-[#FFFBEB] border border-[#FCD34D] p-6 rounded-xl space-y-4 shadow-sm sx-view-enter">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 text-[#78350F] flex-shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <h3 className="text-sm font-semibold text-[#78350F]">
                      Aprobación Gerencial Requerida ·{" "}
                      {activeCheckpoint.checkpoint_id}
                    </h3>
                    <p className="text-xs text-[#78350F] leading-relaxed">
                      {activeCheckpoint.policy_reason}
                    </p>
                    <p className="text-xs font-mono text-[#78350F]">
                      Hab. {activeCheckpoint.room_number || "Sin especificar"} ·{" "}
                      {activeCheckpoint.tool_name} (
                      {activeCheckpoint.tool_arguments?.compensation_type})
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-1">
                  <label
                    htmlFor="hitl-amount"
                    className="text-xs font-semibold text-[#78350F] block"
                  >
                    Monto a autorizar (USD)
                  </label>
                  <input
                    id="hitl-amount"
                    type="number"
                    step="1"
                    min="0"
                    max="500"
                    value={editedAmountUsd}
                    onChange={(e) => setEditedAmountUsd(e.target.value)}
                    className="w-full h-10 bg-white border border-[#F59E0B] rounded-lg px-3 text-xs font-mono text-ink tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#92400E]/30"
                  />
                </div>
                <div className="sm:col-span-2 space-y-1">
                  <label
                    htmlFor="hitl-note"
                    className="text-xs font-semibold text-[#78350F] block"
                  >
                    Nota de gerencia (opcional)
                  </label>
                  <input
                    id="hitl-note"
                    type="text"
                    value={reviewerNote}
                    onChange={(e) => setReviewerNote(e.target.value)}
                    placeholder="Ej. Ajustado según tope de política USD 30"
                    className="w-full h-10 bg-white border border-[#F59E0B] rounded-lg px-3 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#92400E]/30"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={decisionLoading}
                  onClick={() => handleHumanDecision("aprobar")}
                  className="flex-1 h-10 px-4 sx-btn-primary rounded-lg text-xs font-medium flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {decisionLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                  <span>Aprobar Compensación</span>
                </button>
                <button
                  type="button"
                  disabled={decisionLoading}
                  onClick={() => handleHumanDecision("rechazar")}
                  style={{ backgroundColor: "#991B1B", color: "#FFFFFF" }}
                  className="flex-1 h-10 px-4 rounded-lg text-xs font-medium flex items-center justify-center gap-2 disabled:opacity-50 hover:opacity-90 transition-opacity sx-press"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Rechazar</span>
                </button>
              </div>
            </div>
          )}

          {agentResult && (
            <div className="sx-surface-card p-6 rounded-xl space-y-4 sx-view-enter">
              <div className="flex items-center justify-between flex-wrap gap-2 border-b border-hairline pb-4">
                <div className="flex items-center gap-2">
                  <span
                    className={`text-xs font-semibold px-2.5 py-1 rounded-md border ${
                      STATUS_BADGES[agentResult.status] ||
                      STATUS_BADGES.completada
                    }`}
                  >
                    {agentResult.status}
                  </span>
                  <span className="text-xs font-mono px-2.5 py-1 rounded-md bg-subtle text-ink border border-hairline tabular-nums">
                    Ruta: {agentResult.route} (
                    {(agentResult.route_confidence * 100).toFixed(0)}%)
                  </span>
                </div>
                <span className="text-xs font-mono text-ink-muted tabular-nums">
                  {agentResult.llm_calls} llamadas LLM ·{" "}
                  {agentResult.total_latency_ms} ms
                </span>
              </div>

              <p className="text-xs text-ink-muted">
                <strong className="text-ink font-semibold">
                  Motivo del enrutador:
                </strong>{" "}
                {agentResult.route_reason}
              </p>

              {(agentResult.ml_classification ||
                agentResult.created_ticket ||
                agentResult.resolved_compensation) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  {agentResult.ml_classification && (
                    <div className="p-4 rounded-lg bg-canvas border border-hairline space-y-1">
                      <span className="text-[11px] text-ink-muted font-medium block">
                        Clasificador ML (1er Parcial)
                      </span>
                      <p className="font-mono font-semibold text-ink tabular-nums">
                        {agentResult.ml_classification.sentiment_label} ·{" "}
                        {(
                          agentResult.ml_classification.confidence * 100
                        ).toFixed(1)}
                        %
                      </p>
                    </div>
                  )}

                  {agentResult.created_ticket && (
                    <div className="p-4 rounded-lg bg-canvas border border-hairline space-y-1">
                      <span className="text-[11px] text-ink-muted font-medium block">
                        Ticket Operativo
                      </span>
                      <p className="font-mono font-semibold text-ink">
                        {agentResult.created_ticket.ticket_id} ·{" "}
                        {agentResult.created_ticket.area} (
                        {agentResult.created_ticket.priority})
                      </p>
                    </div>
                  )}

                  {agentResult.resolved_compensation && (
                    <div className="p-4 rounded-lg bg-canvas border border-hairline space-y-1 sm:col-span-2">
                      <span className="text-[11px] text-ink-muted font-medium block">
                        Resolución de Compensación
                      </span>
                      <p className="font-mono font-semibold text-ink tabular-nums">
                        {agentResult.resolved_compensation.compensation_id} ·{" "}
                        {agentResult.resolved_compensation.compensation_type} ·
                        USD {agentResult.resolved_compensation.amount_usd} ·
                        Estado: {agentResult.resolved_compensation.status}
                      </p>
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-ink">
                  Respuesta del Agente
                </h3>
                <div className="p-4 rounded-lg bg-canvas border border-hairline text-xs text-ink whitespace-pre-line leading-relaxed">
                  {agentResult.response_text}
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-ink flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-brand" />
                  <span>Traza Paso a Paso</span>
                </h3>
                <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                  {(agentResult.trace || []).map((ev, index) => (
                    <div
                      key={`${ev.step}-${index}`}
                      style={{ "--sx-delay": `${Math.min(index * 35, 210)}ms` }}
                      className={`sx-stagger-item p-3 rounded-lg border text-xs space-y-1 ${
                        ev.is_error
                          ? "bg-[#FEF2F2] border-[#FCA5A5]"
                          : "bg-canvas border-hairline"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="font-mono font-semibold text-ink">
                          #{ev.step} · {ev.event_type}
                        </span>
                        <span className="text-ink-muted">{ev.detail}</span>
                      </div>
                      {ev.data && Object.keys(ev.data).length > 0 && (
                        <pre className="text-[11px] font-mono text-ink-muted overflow-x-auto whitespace-pre-wrap break-words pt-1">
                          {JSON.stringify(ev.data, null, 2)}
                        </pre>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Columna derecha: Bandeja viva */}
        <div className="lg:col-span-5 sx-surface-card p-6 rounded-xl space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-lg bg-subtle border border-hairline text-xs font-medium">
            {[
              { key: "inbox", label: "Inbox QR", icon: Inbox, badge: 0 },
              {
                key: "tickets",
                label: "Tickets",
                icon: Wrench,
                badge: counts.open_tickets || 0,
              },
              {
                key: "compensations",
                label: "Bonos",
                icon: ShieldAlert,
                badge: 0,
              },
              {
                key: "audit",
                label: "Bitácora",
                icon: ClipboardList,
                badge: 0,
              },
            ].map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setRightTab(tab.key)}
                  className={`flex-1 h-8 px-2 rounded-md flex items-center justify-center gap-1.5 whitespace-nowrap transition-all sx-press ${
                    rightTab === tab.key
                      ? "bg-surface text-ink shadow-sm border border-hairline font-semibold"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{tab.label}</span>
                  {tab.badge > 0 && (
                    <span className="px-1.5 leading-4 rounded-full text-[10px] font-mono font-semibold bg-brand-soft text-brand">
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {rightTab === "inbox" && (
            <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
              {(operations?.inbox_reviews || []).length === 0 ? (
                <div className="py-12 px-4 text-center space-y-2">
                  <Inbox className="w-8 h-8 text-ink-faint mx-auto opacity-60" />
                  <p className="text-xs font-semibold text-ink">
                    Bandeja Inbox vacía
                  </p>
                  <p className="text-xs text-ink-muted max-w-xs mx-auto leading-relaxed">
                    Escanea el código QR desde tu teléfono o ejecuta uno de los
                    casos rápidos para observar el procesamiento en vivo.
                  </p>
                </div>
              ) : (
                operations.inbox_reviews.map((rev, idx) => (
                  <div
                    key={rev.review_id}
                    style={{ "--sx-delay": `${Math.min(idx * 30, 180)}ms` }}
                    className="sx-stagger-item p-4 rounded-lg bg-canvas border border-hairline hover:border-border-strong transition-colors space-y-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-ink">
                        {rev.review_id} · Hab. {rev.room_number}
                      </span>
                      <span
                        className={`text-[11px] px-2 py-0.5 rounded border font-semibold ${
                          rev.sentiment_label === "Positivo"
                            ? "bg-[#ECFDF5] border-[#A7F3D0] text-[#14532D]"
                            : rev.sentiment_label === "Negativo"
                              ? "bg-[#FEF2F2] border-[#FCA5A5] text-[#7F1D1D]"
                              : "bg-subtle border-hairline text-ink-muted"
                        }`}
                      >
                        {rev.sentiment_label || rev.status}
                      </span>
                    </div>
                    <p className="text-ink-muted leading-relaxed">
                      {rev.review_text}
                    </p>
                    <div className="flex items-center justify-between text-[11px] text-ink-muted pt-1">
                      <span>{rev.channel}</span>
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() =>
                          executeAgentCall({
                            message: rev.review_text,
                            reviewId: rev.review_id,
                            roomNumber: rev.room_number,
                            isGuestReview: true,
                          })
                        }
                        className="text-brand hover:underline font-semibold"
                      >
                        Reprocesar con Agente
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {rightTab === "tickets" && (
            <div className="space-y-3">
              {(operations?.tickets || []).length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  {[
                    {
                      key: "todos",
                      label: "Todos",
                      count: (operations?.tickets || []).length,
                    },
                    {
                      key: "activos",
                      label: "Activos",
                      count: (operations?.tickets || []).filter(
                        (item) => (item.status || "abierto") !== "resuelto"
                      ).length,
                    },
                    {
                      key: "resueltos",
                      label: "Resueltos",
                      count: (operations?.tickets || []).filter(
                        (item) => item.status === "resuelto"
                      ).length,
                    },
                  ].map((pill) => (
                    <button
                      key={pill.key}
                      type="button"
                      onClick={() => setTicketFilter(pill.key)}
                      className={`h-7 px-2.5 rounded-full text-[11px] font-medium border transition-colors ${
                        ticketFilter === pill.key
                          ? "bg-brand-soft text-brand border-brand-border font-semibold"
                          : "bg-canvas text-ink-muted border-hairline hover:text-ink"
                      }`}
                    >
                      {pill.label} ({pill.count})
                    </button>
                  ))}
                </div>
              )}

              <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
                {(() => {
                  const allTickets = operations?.tickets || [];
                  const filteredTickets = allTickets.filter((item) => {
                    const currentStatus = item.status || "abierto";
                    if (ticketFilter === "activos") {
                      return currentStatus !== "resuelto";
                    }
                    if (ticketFilter === "resueltos") {
                      return currentStatus === "resuelto";
                    }
                    return true;
                  });

                  if (filteredTickets.length === 0) {
                    return (
                      <div className="py-12 px-4 text-center space-y-2">
                        <Ticket className="w-8 h-8 text-ink-faint mx-auto opacity-60" />
                        <p className="text-xs text-ink-muted">
                          {allTickets.length === 0
                            ? "No hay tickets operativos abiertos."
                            : "No hay tickets en esta vista."}
                        </p>
                      </div>
                    );
                  }

                  const statusStyles = {
                    abierto: {
                      label: "Abierto",
                      cls: "bg-[#EFF6FF] text-[#1E3A8A] border-[#BFDBFE]",
                    },
                    pendiente: {
                      label: "Pendiente",
                      cls: "bg-[#FFFBEB] text-[#78350F] border-[#FCD34D]",
                    },
                    resuelto: {
                      label: "Resuelto",
                      cls: "bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]",
                    },
                  };

                  return filteredTickets.map((tkt, idx) => {
                    const ticketStatus = tkt.status || "abierto";
                    const statusBadge =
                      statusStyles[ticketStatus] || statusStyles.abierto;
                    const pendingChk = tkt.pending_checkpoint;
                    const chkId = pendingChk?.checkpoint_id;
                    const chkAmountValue = chkId
                      ? ticketAmounts[chkId] ??
                        String(pendingChk?.tool_arguments?.amount_usd ?? "")
                      : "";
                    const chkNoteValue = chkId ? ticketNotes[chkId] ?? "" : "";
                    const statusNoteKey = `note_${tkt.ticket_id}`;
                    const statusNoteValue = ticketNotes[statusNoteKey] ?? "";
                    const isUpdating = ticketUpdatingId === tkt.ticket_id;

                    return (
                      <div
                        key={tkt.ticket_id}
                        style={{ "--sx-delay": `${Math.min(idx * 30, 180)}ms` }}
                        className="sx-stagger-item p-4 rounded-lg bg-canvas border border-hairline hover:border-border-strong transition-colors space-y-2.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="font-mono font-semibold text-ink">
                            {tkt.ticket_id} · {tkt.area}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`text-[11px] px-2 py-0.5 rounded border font-semibold ${statusBadge.cls}`}
                            >
                              {statusBadge.label}
                            </span>
                            <span
                              className={`text-[11px] px-2 py-0.5 rounded border font-semibold ${
                                tkt.priority === "Alta"
                                  ? "bg-[#FEF2F2] text-[#7F1D1D] border-[#FCA5A5]"
                                  : "bg-subtle text-ink-muted border-hairline"
                              }`}
                            >
                              {tkt.priority}
                            </span>
                          </div>
                        </div>

                        <p className="text-ink-muted leading-relaxed">
                          {tkt.summary}
                        </p>

                        <div className="flex items-center justify-between text-[11px] text-ink-muted font-mono">
                          <span>Hab. {tkt.room_number}</span>
                          <span>{tkt.review_id || "Manual"}</span>
                        </div>

                        {tkt.resolution_note && (
                          <p className="text-[11px] text-ink bg-subtle px-2.5 py-1.5 rounded border border-hairline">
                            Nota de gestión: {tkt.resolution_note}
                          </p>
                        )}

                        {pendingChk && (
                          <div className="p-3 rounded-lg bg-[#FFFBEB] border border-[#FCD34D] space-y-2">
                            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#78350F]">
                              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                Compensación pendiente · {pendingChk.checkpoint_id}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#78350F] leading-relaxed">
                              {pendingChk.policy_reason ||
                                "Requiere autorización de gerencia antes de emitirse."}
                            </p>
                            {pendingChk.tool_arguments?.reason && (
                              <p className="text-[11px] text-[#92400E]">
                                Motivo ({pendingChk.tool_arguments?.compensation_type || "bono"}):{" "}
                                {pendingChk.tool_arguments.reason}
                              </p>
                            )}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <input
                                type="number"
                                min="0"
                                step="1"
                                aria-label={`Monto USD para ${pendingChk.checkpoint_id}`}
                                value={chkAmountValue}
                                onChange={(e) =>
                                  setTicketAmounts((prev) => ({
                                    ...prev,
                                    [chkId]: e.target.value,
                                  }))
                                }
                                placeholder="Monto USD"
                                className="h-8 px-2.5 rounded-md bg-surface border border-[#F59E0B] text-ink font-mono text-xs"
                              />
                              <input
                                type="text"
                                aria-label={`Nota de gerencia para ${pendingChk.checkpoint_id}`}
                                value={chkNoteValue}
                                onChange={(e) =>
                                  setTicketNotes((prev) => ({
                                    ...prev,
                                    [chkId]: e.target.value,
                                  }))
                                }
                                placeholder="Nota de gerencia (opcional)"
                                className="h-8 px-2.5 rounded-md bg-surface border border-[#F59E0B] text-ink text-xs"
                              />
                            </div>
                            <div className="flex items-center gap-2 pt-0.5">
                              <button
                                type="button"
                                disabled={decisionLoading}
                                onClick={() =>
                                  handleHumanDecision("aprobar", pendingChk, {
                                    amountUsd: chkAmountValue,
                                    reviewerNote: chkNoteValue,
                                  })
                                }
                                className="h-7 px-3 rounded-md bg-[#065F46] text-white text-[11px] font-semibold hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-1"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                <span>Aprobar compensación</span>
                              </button>
                              <button
                                type="button"
                                disabled={decisionLoading}
                                onClick={() =>
                                  handleHumanDecision("rechazar", pendingChk, {
                                    reviewerNote: chkNoteValue,
                                  })
                                }
                                className="h-7 px-3 rounded-md bg-[#991B1B] text-white text-[11px] font-semibold hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-1"
                              >
                                <XCircle className="w-3 h-3" />
                                <span>Rechazar</span>
                              </button>
                            </div>
                          </div>
                        )}

                        {!pendingChk && tkt.resolved_compensation && (
                          <div className="flex items-center justify-between px-2.5 py-1.5 rounded bg-subtle border border-hairline text-[11px] text-ink-muted">
                            <span className="inline-flex items-center gap-1 font-medium text-ink">
                              {tkt.resolved_compensation.status === "rechazada" ? (
                                <XCircle className="w-3.5 h-3.5 text-[#991B1B]" />
                              ) : (
                                <CheckCircle2 className="w-3.5 h-3.5 text-[#065F46]" />
                              )}
                              <span>
                                Compensación{" "}
                                {tkt.resolved_compensation.compensation_id || ""}{" "}
                                ({tkt.resolved_compensation.status})
                              </span>
                            </span>
                            <span className="font-mono font-semibold text-ink">
                              USD {tkt.resolved_compensation.amount_usd}
                            </span>
                          </div>
                        )}

                        <div className="pt-2 border-t border-hairline space-y-2">
                          {ticketStatus !== "resuelto" && (
                            <input
                              type="text"
                              aria-label={`Nota de seguimiento para ${tkt.ticket_id}`}
                              value={statusNoteValue}
                              onChange={(e) =>
                                setTicketNotes((prev) => ({
                                  ...prev,
                                  [statusNoteKey]: e.target.value,
                                }))
                              }
                              placeholder="Nota opcional al cambiar estado..."
                              className="w-full h-7 px-2.5 rounded-md sx-input-field text-[11px]"
                            />
                          )}

                          <div className="flex items-center gap-2 flex-wrap">
                            {ticketStatus !== "pendiente" &&
                              ticketStatus !== "resuelto" && (
                                <button
                                  type="button"
                                  disabled={isUpdating}
                                  onClick={() =>
                                    handleTicketStatusChange(
                                      tkt.ticket_id,
                                      "pendiente",
                                      statusNoteValue
                                    )
                                  }
                                  className="h-7 px-2.5 rounded-md sx-btn-secondary text-[11px] font-medium disabled:opacity-50 inline-flex items-center gap-1"
                                >
                                  <Clock className="w-3 h-3" />
                                  <span>Marcar pendiente</span>
                                </button>
                              )}

                            {ticketStatus !== "resuelto" && (
                              <button
                                type="button"
                                disabled={isUpdating}
                                onClick={() =>
                                  handleTicketStatusChange(
                                    tkt.ticket_id,
                                    "resuelto",
                                    statusNoteValue
                                  )
                                }
                                className="h-7 px-2.5 rounded-md sx-btn-primary text-[11px] font-medium disabled:opacity-50 inline-flex items-center gap-1"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                <span>Marcar resuelto</span>
                              </button>
                            )}

                            {ticketStatus === "resuelto" && (
                              <button
                                type="button"
                                disabled={isUpdating}
                                onClick={() =>
                                  handleTicketStatusChange(
                                    tkt.ticket_id,
                                    "abierto",
                                    ""
                                  )
                                }
                                className="h-7 px-2.5 rounded-md sx-btn-secondary text-[11px] font-medium disabled:opacity-50 inline-flex items-center gap-1"
                              >
                                <RefreshCw className="w-3 h-3" />
                                <span>Reabrir ticket</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  });
                })()}
              </div>
            </div>
          )}

          {rightTab === "compensations" && (
            <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
              {(operations?.compensations || []).length === 0 ? (
                <div className="py-12 px-4 text-center space-y-2">
                  <ShieldAlert className="w-8 h-8 text-ink-faint mx-auto opacity-60" />
                  <p className="text-xs text-ink-muted">
                    Sin compensaciones registradas aún.
                  </p>
                </div>
              ) : (
                operations.compensations.map((cmp, idx) => (
                  <div
                    key={cmp.compensation_id}
                    style={{ "--sx-delay": `${Math.min(idx * 30, 180)}ms` }}
                    className="sx-stagger-item p-4 rounded-lg bg-canvas border border-hairline hover:border-border-strong transition-colors space-y-2 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-semibold text-ink tabular-nums">
                        {cmp.compensation_id} · USD {cmp.amount_usd}
                      </span>
                      <span
                        className={`text-[11px] px-2 py-0.5 rounded border font-semibold ${
                          cmp.status === "aprobada"
                            ? "bg-[#ECFDF5] text-[#14532D] border-[#A7F3D0]"
                            : "bg-[#FEF2F2] text-[#7F1D1D] border-[#FCA5A5]"
                        }`}
                      >
                        {cmp.status}
                      </span>
                    </div>
                    <p className="text-ink-muted">{cmp.reason}</p>
                    <p className="text-[11px] text-ink-muted font-mono">
                      {cmp.compensation_type} · Hab. {cmp.room_number} ·{" "}
                      {cmp.reviewed_by || "Automático"}
                    </p>
                  </div>
                ))
              )}
            </div>
          )}

          {rightTab === "audit" && (
            <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
              {(operations?.audit_logs || []).length === 0 ? (
                <div className="py-12 px-4 text-center space-y-2">
                  <ClipboardList className="w-8 h-8 text-ink-faint mx-auto opacity-60" />
                  <p className="text-xs text-ink-muted">
                    Sin eventos registrados en bitácora.
                  </p>
                </div>
              ) : (
                operations.audit_logs.map((entry, idx) => (
                  <div
                    key={`${entry.timestamp}-${idx}`}
                    style={{ "--sx-delay": `${Math.min(idx * 25, 160)}ms` }}
                    className="sx-stagger-item p-3 rounded-lg bg-canvas border border-hairline text-[11px] font-mono space-y-1"
                  >
                    <div className="flex items-center justify-between text-ink-muted">
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {entry.timestamp}
                      </span>
                      <span className="text-ink font-semibold">
                        {entry.status}
                      </span>
                    </div>
                    <div className="text-ink-muted">
                      ruta={entry.route} · calls={entry.llm_calls} ·{" "}
                      {entry.total_latency_ms} ms
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
