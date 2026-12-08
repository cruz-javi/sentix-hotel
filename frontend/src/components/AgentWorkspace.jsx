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
  AlertTriangle,
  Activity,
  Radio,
  Terminal,
  EyeOff,
  ArrowRight,
  Clock,
} from "lucide-react";

const AUTO_DEFER_SECONDS = 25;

const STATUS_BADGES = {
  completada: "bg-[#ECFDF5] border-[#A7F3D0] text-[#14532D]",
  esperando_aprobacion: "bg-[#FFFBEB] border-[#FCD34D] text-[#78350F]",
  aclaracion_requerida: "bg-[#EFF6FF] border-[#93C5FD] text-[#1E3A8A]",
  fuera_de_alcance: "bg-subtle border-border-strong text-ink-muted",
  error: "bg-[#FEF2F2] border-[#FCA5A5] text-[#7F1D1D]",
};

export default function AgentWorkspace({
  operations,
  agentResult,
  onSelectExecution,
  onRunAgent,
  onHumanDecision,
  onRefresh,
  onReset,
  onShowFeedback,
  onOpenQrPortal,
  onOpenTickets,
  deferredCheckpointIds = [],
  onDeferCheckpoint,
  onRestoreCheckpoint,
  showConsole,
  onToggleConsole,
  liveSync,
  onToggleLiveSync,
  loading,
  decisionLoading,
}) {
  const [promptText, setPromptText] = useState("");
  const [simulateMlFailure, setSimulateMlFailure] = useState(false);
  const [editedAmountUsd, setEditedAmountUsd] = useState("");
  const [reviewerNote, setReviewerNote] = useState("");
  const [deferCountdown, setDeferCountdown] = useState(AUTO_DEFER_SECONDS);
  const [autoDeferPaused, setAutoDeferPaused] = useState(false);

  const livePendingApprovals = operations?.pending_approvals || [];
  const livePendingIds = new Set(
    livePendingApprovals.map((cp) => cp.checkpoint_id),
  );
  const rawResultCheckpoint =
    agentResult?.status === "esperando_aprobacion" &&
    agentResult?.pending_checkpoint
      ? agentResult.pending_checkpoint
      : null;
  const isResultCheckpointStillPending = Boolean(
    rawResultCheckpoint &&
    (!operations || livePendingIds.has(rawResultCheckpoint.checkpoint_id)),
  );
  const activeCheckpoint = isResultCheckpointStillPending
    ? rawResultCheckpoint
    : livePendingApprovals[0] || null;

  const isCheckpointDeferred = Boolean(
    activeCheckpoint &&
    deferredCheckpointIds.includes(activeCheckpoint.checkpoint_id),
  );

  useEffect(() => {
    if (activeCheckpoint?.tool_arguments?.amount_usd !== undefined) {
      setEditedAmountUsd(String(activeCheckpoint.tool_arguments.amount_usd));
      setReviewerNote("");
    }
    setDeferCountdown(AUTO_DEFER_SECONDS);
    setAutoDeferPaused(false);
  }, [activeCheckpoint?.checkpoint_id, isCheckpointDeferred]);

  useEffect(() => {
    if (
      !activeCheckpoint ||
      isCheckpointDeferred ||
      autoDeferPaused ||
      decisionLoading
    ) {
      return;
    }

    const intervalId = setInterval(() => {
      setDeferCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(intervalId);
          onDeferCheckpoint?.(activeCheckpoint.checkpoint_id);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(intervalId);
  }, [
    activeCheckpoint?.checkpoint_id,
    isCheckpointDeferred,
    autoDeferPaused,
    decisionLoading,
  ]);

  const counts = operations?.counts || {
    inbox_total: 0,
    open_tickets: 0,
    compensations: 0,
    pending_approvals: 0,
  };

  const recentExecutions = operations?.executions || [];

  const handleConsoleSubmit = async () => {
    const cleaned = promptText.trim();
    if (!cleaned) {
      onShowFeedback?.({
        type: "warning",
        title: "Solicitud Requerida",
        message:
          "Escribe una consulta operativa o instrucción para enviar al agente.",
      });
      return;
    }
    await onRunAgent?.({ message: cleaned, simulateMlFailure });
  };

  return (
    <div className="space-y-6">
      {/* Barra superior de métricas operativas */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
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

        <button
          type="button"
          onClick={onOpenTickets}
          className="sx-surface-card sx-surface-card-hover p-4 rounded-xl flex items-center justify-between text-left sx-press"
        >
          <div>
            <span className="text-xs font-medium text-ink-muted block">
              Tickets Abiertos
            </span>
            <p className="text-xl font-semibold text-ink font-mono tabular-nums mt-1">
              {counts.open_tickets}
            </p>
          </div>
          <Ticket className="w-5 h-5 text-ink-muted" />
        </button>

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
      </div>

      {/* Barra de control en vivo y visibilidad de consola */}
      <div className="sx-surface-card px-4 py-3 rounded-xl flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={onToggleLiveSync}
            title="Sincronización automática cada 1,5 segundos con el formulario QR"
            className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-all sx-press ${
              liveSync
                ? "bg-brand-tint border-brand text-brand font-semibold"
                : "sx-btn-secondary"
            }`}
          >
            <Radio className={`w-3.5 h-3.5 ${liveSync ? "sx-live-dot" : ""}`} />
            <span>{liveSync ? "Sincronización en vivo" : "Modo manual"}</span>
          </button>

          <button
            type="button"
            onClick={onToggleConsole}
            className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-all sx-press ${
              showConsole
                ? "bg-subtle border-border-strong text-ink font-semibold"
                : "sx-btn-secondary"
            }`}
          >
            {showConsole ? (
              <>
                <EyeOff className="w-3.5 h-3.5" />
                <span>Ocultar consola</span>
              </>
            ) : (
              <>
                <Terminal className="w-3.5 h-3.5" />
                <span>Mostrar consola</span>
              </>
            )}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            aria-label="Actualizar flujo operativo"
            className="h-9 px-3 sx-btn-secondary rounded-lg text-xs font-medium inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Actualizar</span>
          </button>

          <button
            type="button"
            onClick={onReset}
            aria-label="Reiniciar estado operativo"
            className="h-9 px-3 bg-surface hover:bg-[#FEF2F2] border border-hairline hover:border-[#FCA5A5] rounded-lg text-xs font-medium text-ink-muted hover:text-[#7F1D1D] inline-flex items-center gap-1.5 transition-colors sx-press"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Reiniciar</span>
          </button>
        </div>
      </div>

      {/* Área principal: Consola (colapsable) + Flujo en Tiempo Real */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {showConsole && (
          <div className="xl:col-span-5 sx-surface-card p-6 rounded-xl space-y-4 sx-view-enter">
            <div className="flex items-start justify-between gap-3 border-b border-hairline pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-brand-tint text-brand border border-brand-border flex items-center justify-center flex-shrink-0">
                  <Bot className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-ink">
                    Consola del Agente
                  </h2>
                  <p className="text-xs text-ink-muted">
                    Consultas gerenciales, políticas y control de alcance
                  </p>
                </div>
              </div>

              {onOpenQrPortal && (
                <button
                  type="button"
                  onClick={onOpenQrPortal}
                  className="h-8 px-3 rounded-lg sx-btn-secondary text-xs font-medium whitespace-nowrap shrink-0 inline-flex items-center"
                >
                  Gestión de QR
                </button>
              )}
            </div>

            <div className="space-y-2">
              <label htmlFor="agent-prompt-textarea" className="sr-only">
                Consulta o instrucción para el agente operativo
              </label>
              <textarea
                id="agent-prompt-textarea"
                rows={4}
                value={promptText}
                onChange={(e) => setPromptText(e.target.value)}
                placeholder="Escribe una consulta de gerencia sobre tickets, políticas, o prueba el comportamiento del enrutador..."
                className="w-full sx-input-field rounded-lg p-3 text-sm resize-none leading-relaxed"
              />
            </div>

            <div className="pt-2 border-t border-hairline flex items-center justify-between flex-wrap gap-3">
              <label className="flex items-center gap-2 text-xs font-medium text-ink-muted cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={simulateMlFailure}
                  onChange={(e) => setSimulateMlFailure(e.target.checked)}
                  className="rounded border-border-strong text-brand focus:ring-brand"
                />
                <span>Simular fallo ML </span>
              </label>

              <button
                type="button"
                disabled={loading}
                onClick={handleConsoleSubmit}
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
                    <span>Enviar al Agente</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        <div
          className={`${
            showConsole ? "xl:col-span-7" : "xl:col-span-12"
          } space-y-6`}
        >
          {activeCheckpoint && !isCheckpointDeferred && (
            <div className="bg-[#FFFBEB] border border-[#FCD34D] p-6 rounded-xl space-y-4 shadow-sm sx-view-enter">
              <div className="flex items-start justify-between gap-3 flex-wrap">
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

                <span className="text-[11px] font-mono px-2.5 py-1 rounded-md bg-white/80 text-[#78350F] border border-[#F59E0B] tabular-nums whitespace-nowrap">
                  {autoDeferPaused
                    ? "Edición activa"
                    : `Pasa a Tickets en ${deferCountdown}s`}
                </span>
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
                    onFocus={() => setAutoDeferPaused(true)}
                    onChange={(e) => {
                      setAutoDeferPaused(true);
                      setEditedAmountUsd(e.target.value);
                    }}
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
                    onFocus={() => setAutoDeferPaused(true)}
                    onChange={(e) => {
                      setAutoDeferPaused(true);
                      setReviewerNote(e.target.value);
                    }}
                    placeholder="Ej. Ajustado según tope de política USD 30"
                    className="w-full h-10 bg-white border border-[#F59E0B] rounded-lg px-3 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#92400E]/30"
                  />
                </div>
              </div>

              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                <button
                  type="button"
                  disabled={decisionLoading}
                  onClick={() =>
                    onHumanDecision?.("aprobar", activeCheckpoint, {
                      amountUsd: editedAmountUsd,
                      reviewerNote,
                    })
                  }
                  className="flex-1 min-w-[160px] h-10 px-4 sx-btn-primary rounded-lg text-xs font-medium flex items-center justify-center gap-2 disabled:opacity-50"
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
                  onClick={() =>
                    onHumanDecision?.("rechazar", activeCheckpoint, {
                      reviewerNote,
                    })
                  }
                  style={{ backgroundColor: "#991B1B", color: "#FFFFFF" }}
                  className="flex-1 min-w-[120px] h-10 px-4 rounded-lg text-xs font-medium flex items-center justify-center gap-2 disabled:opacity-50 hover:opacity-90 transition-opacity sx-press"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Rechazar</span>
                </button>
                <button
                  type="button"
                  disabled={decisionLoading}
                  onClick={() =>
                    onDeferCheckpoint?.(activeCheckpoint.checkpoint_id)
                  }
                  className="h-10 px-4 rounded-lg bg-white text-[#78350F] border border-[#F59E0B] hover:bg-[#FEF3C7] text-xs font-medium flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50 transition-colors sx-press"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Resolver luego</span>
                </button>
              </div>
            </div>
          )}

          {activeCheckpoint && isCheckpointDeferred && (
            <div className="p-3.5 rounded-xl border border-[#FCD34D] bg-[#FFFBEB] flex flex-wrap items-center justify-between gap-3 text-xs sx-view-enter">
              <span className="inline-flex items-center gap-2 text-[#78350F] font-medium">
                <Clock className="w-4 h-4 shrink-0" />
                <span>
                  Pausa HITL {activeCheckpoint.checkpoint_id} pospuesta ·
                  guardada en Gestión de Tickets
                </span>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onRestoreCheckpoint?.(activeCheckpoint.checkpoint_id)
                  }
                  className="h-8 px-3 rounded-lg bg-white border border-[#F59E0B] text-[#78350F] hover:bg-[#FEF3C7] font-medium transition-colors"
                >
                  Resolver aquí
                </button>
                {onOpenTickets && (
                  <button
                    type="button"
                    onClick={onOpenTickets}
                    className="h-8 px-3 rounded-lg sx-btn-primary font-medium"
                  >
                    Ir a Tickets
                  </button>
                )}
              </div>
            </div>
          )}

          {recentExecutions.length > 0 && (
            <div className="sx-surface-card p-3 rounded-xl flex items-center gap-2 overflow-x-auto">
              <span className="text-[11px] font-semibold text-ink-muted whitespace-nowrap px-1">
                Flujos recientes:
              </span>
              {recentExecutions.slice(0, 6).map((item) => {
                const isSelected =
                  agentResult?.execution_id &&
                  item.execution_id === agentResult.execution_id;
                return (
                  <button
                    key={item.execution_id}
                    type="button"
                    onClick={() => onSelectExecution?.(item)}
                    className={`h-7 px-2.5 rounded-full text-[11px] font-mono whitespace-nowrap border transition-colors ${
                      isSelected
                        ? "bg-brand-soft text-brand border-brand-border font-semibold"
                        : "bg-canvas text-ink-muted border-hairline hover:text-ink"
                    }`}
                  >
                    {item.review_id || item.route} · {item.status}
                  </button>
                );
              })}
            </div>
          )}

          {agentResult ? (
            <div className="sx-surface-card p-6 rounded-xl space-y-4 sx-view-enter">
              <div className="flex items-center justify-between flex-wrap gap-2 border-b border-hairline pb-4">
                <div className="flex items-center gap-2 flex-wrap">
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
                  {agentResult.source_channel && (
                    <span className="text-xs px-2.5 py-1 rounded-md bg-brand-tint text-brand border border-brand-border font-medium">
                      {agentResult.source_channel}
                      {agentResult.room_number
                        ? ` · Hab. ${agentResult.room_number}`
                        : ""}
                    </span>
                  )}
                </div>
                <span className="text-xs font-mono text-ink-muted tabular-nums inline-flex items-center gap-1.5">
                  {agentResult.timestamp && (
                    <>
                      <Clock className="w-3 h-3" />
                      <span>{agentResult.timestamp} ·</span>
                    </>
                  )}
                  <span>
                    {agentResult.llm_calls} llamadas LLM ·{" "}
                    {agentResult.total_latency_ms} ms
                  </span>
                </span>
              </div>

              {agentResult.input_text && (
                <div className="p-3 rounded-lg bg-subtle border border-hairline text-xs space-y-1">
                  <span className="text-[11px] font-semibold text-ink-muted block">
                    Entrada recibida{" "}
                    {agentResult.review_id ? `(${agentResult.review_id})` : ""}
                  </span>
                  <p className="text-ink leading-relaxed">
                    {agentResult.input_text}
                  </p>
                </div>
              )}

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
                        Clasificador Regresión Logística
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
                    <div className="p-4 rounded-lg bg-canvas border border-hairline space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-ink-muted font-medium">
                          Ticket Operativo
                        </span>
                        {onOpenTickets && (
                          <button
                            type="button"
                            onClick={onOpenTickets}
                            className="text-[11px] text-brand hover:underline font-semibold inline-flex items-center gap-0.5"
                          >
                            <span>Gestionar</span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        )}
                      </div>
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
                <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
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
          ) : (
            <div className="sx-surface-card rounded-xl py-16 px-6 text-center space-y-2">
              <Activity className="w-8 h-8 text-ink-faint mx-auto opacity-60" />
              <h3 className="text-sm font-semibold text-ink">
                Monitor de Flujo en Tiempo Real
              </h3>
              <p className="text-xs text-ink-muted max-w-md mx-auto leading-relaxed">
                Envía una reseña desde el formulario QR del huésped o utiliza la
                consola del agente para observar en vivo el enrutamiento, la
                clasificación con Regresión Logística, el uso de herramientas y
                la traza paso a paso.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
