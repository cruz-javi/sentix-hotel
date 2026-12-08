import React, { useState } from "react";
import {
  Ticket,
  Inbox,
  ShieldAlert,
  ClipboardList,
  CheckCircle2,
  XCircle,
  Clock,
  RefreshCw,
  Wrench,
  Activity,
  Trash2,
} from "lucide-react";

const STATUS_STYLES = {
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

export default function TicketsWorkspace({
  operations,
  loading,
  decisionLoading,
  onRefresh,
  onReset,
  onHumanDecision,
  onReprocessReview,
  onViewExecution,
  onShowFeedback,
}) {
  const [activeTab, setActiveTab] = useState("tickets"); // 'tickets' | 'inbox' | 'compensations' | 'audit'
  const [ticketFilter, setTicketFilter] = useState("todos");
  const [ticketAmounts, setTicketAmounts] = useState({});
  const [ticketNotes, setTicketNotes] = useState({});
  const [ticketUpdatingId, setTicketUpdatingId] = useState(null);

  const counts = operations?.counts || {
    inbox_total: 0,
    open_tickets: 0,
    compensations: 0,
    pending_approvals: 0,
  };

  const allTickets = operations?.tickets || [];
  const filteredTickets = allTickets.filter((item) => {
    const currentStatus = item.status || "abierto";
    if (ticketFilter === "activos") return currentStatus !== "resuelto";
    if (ticketFilter === "resueltos") return currentStatus === "resuelto";
    return true;
  });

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
      await onRefresh?.();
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

  const findExecutionForReview = (reviewId) => {
    if (!reviewId || !operations?.executions) return null;
    return operations.executions.find((item) => item.review_id === reviewId) || null;
  };

  return (
    <div className="space-y-6">
      <div className="sx-surface-card p-4 sm:p-5 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-ink">
            Gestión Operativa de Tickets y Aprobaciones
          </h2>
          <p className="text-xs text-ink-muted">
            Seguimiento de incidentes por habitación, resolución de compensaciones HITL diferidas y bitácora auditable
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            className="h-9 px-3 sx-btn-secondary rounded-lg text-xs font-medium inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Actualizar</span>
          </button>
          <button
            type="button"
            onClick={onReset}
            className="h-9 px-3 bg-surface hover:bg-[#FEF2F2] border border-hairline hover:border-[#FCA5A5] rounded-lg text-xs font-medium text-ink-muted hover:text-[#7F1D1D] inline-flex items-center gap-1.5 transition-colors sx-press"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Reiniciar</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-1.5 rounded-xl bg-surface border border-hairline text-xs font-medium">
        {[
          {
            key: "tickets",
            label: "Tickets",
            icon: Wrench,
            badge: counts.open_tickets || 0,
          },
          {
            key: "inbox",
            label: "Inbox QR",
            icon: Inbox,
            badge: counts.inbox_total || 0,
          },
          {
            key: "compensations",
            label: "Compensaciones",
            icon: ShieldAlert,
            badge: counts.compensations || 0,
          },
          {
            key: "audit",
            label: "Bitácora",
            icon: ClipboardList,
            badge: (operations?.audit_logs || []).length,
          },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`h-9 px-3 rounded-lg flex items-center justify-center gap-1.5 whitespace-nowrap transition-all sx-press ${
                active
                  ? "sx-btn-primary font-semibold"
                  : "text-ink-muted hover:text-ink hover:bg-subtle"
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
              <span
                className={`px-1.5 leading-4 rounded-full text-[10px] font-mono font-semibold tabular-nums ${
                  active
                    ? "bg-white/20 text-white"
                    : "bg-subtle text-ink-muted border border-hairline"
                }`}
              >
                {tab.badge}
              </span>
            </button>
          );
        })}
      </div>

      {activeTab === "tickets" && (
        <div className="space-y-4">
          {(() => {
            const linkedCheckpointIds = new Set(
              allTickets
                .map((t) => t.pending_checkpoint?.checkpoint_id)
                .filter(Boolean)
            );
            const orphanCheckpoints = (
              operations?.pending_approvals || []
            ).filter((cp) => !linkedCheckpointIds.has(cp.checkpoint_id));

            if (orphanCheckpoints.length === 0) return null;

            return (
              <div className="space-y-3">
                {orphanCheckpoints.map((pendingChk) => {
                  const chkId = pendingChk.checkpoint_id;
                  const chkAmountValue =
                    ticketAmounts[chkId] ??
                    String(pendingChk?.tool_arguments?.amount_usd ?? "");
                  const chkNoteValue = ticketNotes[chkId] ?? "";
                  return (
                    <div
                      key={chkId}
                      className="p-4 rounded-xl bg-[#FFFBEB] border border-[#FCD34D] space-y-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-[#78350F]">
                          <ShieldAlert className="w-4 h-4 shrink-0" />
                          <span>
                            Compensación HITL pendiente sin ticket asociado ·{" "}
                            {chkId}
                          </span>
                        </span>
                        <span className="font-mono text-[11px] text-[#78350F]">
                          Hab. {pendingChk.room_number || "Sin especificar"}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#78350F]">
                        {pendingChk.policy_reason}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="number"
                          min="0"
                          step="1"
                          aria-label={`Monto USD para ${chkId}`}
                          value={chkAmountValue}
                          onChange={(e) =>
                            setTicketAmounts((prev) => ({
                              ...prev,
                              [chkId]: e.target.value,
                            }))
                          }
                          placeholder="Monto USD"
                          className="h-8 px-2.5 rounded-md bg-white border border-[#F59E0B] text-ink font-mono text-xs"
                        />
                        <input
                          type="text"
                          aria-label={`Nota de gerencia para ${chkId}`}
                          value={chkNoteValue}
                          onChange={(e) =>
                            setTicketNotes((prev) => ({
                              ...prev,
                              [chkId]: e.target.value,
                            }))
                          }
                          placeholder="Nota de gerencia (opcional)"
                          className="h-8 px-2.5 rounded-md bg-white border border-[#F59E0B] text-ink text-xs"
                        />
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          disabled={decisionLoading}
                          onClick={async () => {
                            await onHumanDecision?.("aprobar", pendingChk, {
                              amountUsd: chkAmountValue,
                              reviewerNote: chkNoteValue,
                            });
                            setTicketAmounts((prev) => {
                              const next = { ...prev };
                              delete next[chkId];
                              return next;
                            });
                            setTicketNotes((prev) => {
                              const next = { ...prev };
                              delete next[chkId];
                              return next;
                            });
                          }}
                          className="h-8 px-3 rounded-md bg-[#065F46] text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-1"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Aprobar compensación</span>
                        </button>
                        <button
                          type="button"
                          disabled={decisionLoading}
                          onClick={async () => {
                            await onHumanDecision?.("rechazar", pendingChk, {
                              reviewerNote: chkNoteValue,
                            });
                            setTicketNotes((prev) => {
                              const next = { ...prev };
                              delete next[chkId];
                              return next;
                            });
                          }}
                          className="h-8 px-3 rounded-md bg-[#991B1B] text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-1"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Rechazar</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}

          {allTickets.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap">
              {[
                { key: "todos", label: "Todos", count: allTickets.length },
                {
                  key: "activos",
                  label: "Activos",
                  count: allTickets.filter(
                    (item) => (item.status || "abierto") !== "resuelto"
                  ).length,
                },
                {
                  key: "resueltos",
                  label: "Resueltos",
                  count: allTickets.filter((item) => item.status === "resuelto")
                    .length,
                },
              ].map((pill) => (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => setTicketFilter(pill.key)}
                  className={`h-8 px-3 rounded-full text-xs font-medium border transition-colors ${
                    ticketFilter === pill.key
                      ? "bg-brand-soft text-brand border-brand-border font-semibold"
                      : "bg-surface text-ink-muted border-hairline hover:text-ink"
                  }`}
                >
                  {pill.label} ({pill.count})
                </button>
              ))}
            </div>
          )}

          {filteredTickets.length === 0 ? (
            <div className="sx-surface-card rounded-xl py-16 px-4 text-center space-y-2">
              <Ticket className="w-8 h-8 text-ink-faint mx-auto opacity-60" />
              <p className="text-sm font-medium text-ink">
                {allTickets.length === 0
                  ? "No hay tickets operativos registrados"
                  : "No hay tickets en esta vista"}
              </p>
              <p className="text-xs text-ink-muted max-w-md mx-auto">
                Cuando un huésped reporte un incidente desde el formulario QR, el agente creará aquí el ticket correspondiente y enlazará cualquier compensación pendiente.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {filteredTickets.map((tkt, idx) => {
                const ticketStatus = tkt.status || "abierto";
                const statusBadge =
                  STATUS_STYLES[ticketStatus] || STATUS_STYLES.abierto;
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
                const linkedExecution = findExecutionForReview(tkt.review_id);

                return (
                  <div
                    key={tkt.ticket_id}
                    style={{ "--sx-delay": `${Math.min(idx * 30, 180)}ms` }}
                    className="sx-stagger-item sx-surface-card p-5 rounded-xl space-y-3 text-xs flex flex-col justify-between"
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="font-mono font-semibold text-ink text-sm">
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
                        <div className="flex items-center gap-3">
                          <span>{tkt.review_id || "Manual"}</span>
                          {linkedExecution && onViewExecution && (
                            <button
                              type="button"
                              onClick={() => onViewExecution(linkedExecution)}
                              className="font-sans text-brand hover:underline font-semibold inline-flex items-center gap-1"
                            >
                              <Activity className="w-3 h-3" />
                              <span>Ver flujo</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {tkt.resolution_note && (
                        <p className="text-[11px] text-ink bg-subtle px-3 py-2 rounded-lg border border-hairline">
                          Nota de gestión: {tkt.resolution_note}
                        </p>
                      )}

                      {pendingChk && (
                        <div className="p-3.5 rounded-lg bg-[#FFFBEB] border border-[#FCD34D] space-y-2.5">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#78350F]">
                            <ShieldAlert className="w-4 h-4 shrink-0" />
                            <span>
                              Compensación HITL pendiente · {pendingChk.checkpoint_id}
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
                              className="h-8 px-2.5 rounded-md bg-white border border-[#F59E0B] text-ink font-mono text-xs"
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
                              className="h-8 px-2.5 rounded-md bg-white border border-[#F59E0B] text-ink text-xs"
                            />
                          </div>
                          <div className="flex items-center gap-2 flex-wrap pt-0.5">
                            <button
                              type="button"
                              disabled={decisionLoading}
                              onClick={async () => {
                                await onHumanDecision?.("aprobar", pendingChk, {
                                  amountUsd: chkAmountValue,
                                  reviewerNote: chkNoteValue,
                                });
                                setTicketAmounts((prev) => {
                                  const next = { ...prev };
                                  delete next[chkId];
                                  return next;
                                });
                                setTicketNotes((prev) => {
                                  const next = { ...prev };
                                  delete next[chkId];
                                  return next;
                                });
                              }}
                              className="h-8 px-3 rounded-md bg-[#065F46] text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-1"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Aprobar compensación</span>
                            </button>
                            <button
                              type="button"
                              disabled={decisionLoading}
                              onClick={async () => {
                                await onHumanDecision?.("rechazar", pendingChk, {
                                  reviewerNote: chkNoteValue,
                                });
                                setTicketNotes((prev) => {
                                  const next = { ...prev };
                                  delete next[chkId];
                                  return next;
                                });
                              }}
                              className="h-8 px-3 rounded-md bg-[#991B1B] text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-1"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Rechazar</span>
                            </button>
                          </div>
                        </div>
                      )}

                      {!pendingChk && tkt.resolved_compensation && (
                        <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-subtle border border-hairline text-[11px] text-ink-muted">
                          <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                            {tkt.resolved_compensation.status === "rechazada" ? (
                              <XCircle className="w-3.5 h-3.5 text-[#991B1B]" />
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#065F46]" />
                            )}
                            <span>
                              Compensación {tkt.resolved_compensation.compensation_id || ""} (
                              {tkt.resolved_compensation.status})
                            </span>
                          </span>
                          <span className="font-mono font-semibold text-ink">
                            USD {tkt.resolved_compensation.amount_usd}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="pt-3 border-t border-hairline space-y-2">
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
                          placeholder="Nota opcional de seguimiento o cierre..."
                          className="w-full h-8 px-3 rounded-lg sx-input-field text-xs"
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
                              className="h-8 px-3 rounded-lg sx-btn-secondary text-xs font-medium disabled:opacity-50 inline-flex items-center gap-1.5"
                            >
                              <Clock className="w-3.5 h-3.5" />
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
                            className="h-8 px-3 rounded-lg sx-btn-primary text-xs font-medium disabled:opacity-50 inline-flex items-center gap-1.5"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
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
                            className="h-8 px-3 rounded-lg sx-btn-secondary text-xs font-medium disabled:opacity-50 inline-flex items-center gap-1.5"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>Reabrir ticket</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === "inbox" && (
        <div className="space-y-3">
          {(operations?.inbox_reviews || []).length === 0 ? (
            <div className="sx-surface-card rounded-xl py-16 px-4 text-center space-y-2">
              <Inbox className="w-8 h-8 text-ink-faint mx-auto opacity-60" />
              <p className="text-sm font-medium text-ink">Bandeja Inbox vacía</p>
              <p className="text-xs text-ink-muted max-w-md mx-auto">
                Las reseñas enviadas desde el formulario QR del huésped aparecen aquí con su polaridad calculada por el clasificador de Regresión Logística.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {operations.inbox_reviews.map((rev, idx) => {
                const linkedExecution = findExecutionForReview(rev.review_id);
                return (
                  <div
                    key={rev.review_id}
                    style={{ "--sx-delay": `${Math.min(idx * 30, 180)}ms` }}
                    className="sx-stagger-item sx-surface-card p-5 rounded-xl space-y-2.5 text-xs"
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
                    <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted pt-2 border-t border-hairline">
                      <span>{rev.channel}</span>
                      <div className="flex items-center gap-3">
                        {linkedExecution && onViewExecution && (
                          <button
                            type="button"
                            onClick={() => onViewExecution(linkedExecution)}
                            className="text-brand hover:underline font-semibold inline-flex items-center gap-1"
                          >
                            <Activity className="w-3 h-3" />
                            <span>Ver flujo</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={loading}
                          onClick={() => onReprocessReview?.(rev)}
                          className="text-brand hover:underline font-semibold"
                        >
                          Reprocesar con Agente
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === "compensations" && (
        <div className="space-y-3">
          {(operations?.compensations || []).length === 0 ? (
            <div className="sx-surface-card rounded-xl py-16 px-4 text-center space-y-2">
              <ShieldAlert className="w-8 h-8 text-ink-faint mx-auto opacity-60" />
              <p className="text-sm font-medium text-ink">
                Sin compensaciones registradas aún
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {operations.compensations.map((cmp, idx) => (
                <div
                  key={cmp.compensation_id}
                  style={{ "--sx-delay": `${Math.min(idx * 30, 180)}ms` }}
                  className="sx-stagger-item sx-surface-card p-5 rounded-xl space-y-2 text-xs"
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
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === "audit" && (
        <div className="sx-surface-card p-5 rounded-xl space-y-2">
          {(operations?.audit_logs || []).length === 0 ? (
            <div className="py-12 px-4 text-center space-y-2">
              <ClipboardList className="w-8 h-8 text-ink-faint mx-auto opacity-60" />
              <p className="text-xs text-ink-muted">
                Sin eventos registrados en bitácora.
              </p>
            </div>
          ) : (
            <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
              {(() => {
                const livePendingCpIds = new Set(
                  (operations?.pending_approvals || []).map((cp) => cp.checkpoint_id)
                );
                return operations.audit_logs.map((entry, idx) => {
                  const isWaitingEntry = entry.status === "esperando_aprobacion";
                  const wasResolvedLater =
                    isWaitingEntry &&
                    entry.checkpoint_id &&
                    !livePendingCpIds.has(entry.checkpoint_id);
                  const refCode =
                    entry.review_id || entry.ticket_id || entry.checkpoint_id || "sistema";

                  return (
                    <div
                      key={`${entry.timestamp}-${idx}`}
                      style={{ "--sx-delay": `${Math.min(idx * 25, 160)}ms` }}
                      className="sx-stagger-item p-3 rounded-lg bg-canvas border border-hairline text-[11px] font-mono flex flex-wrap items-center justify-between gap-2"
                    >
                      <span className="flex items-center gap-1.5 text-ink-muted">
                        <Clock className="w-3 h-3" />
                        {entry.timestamp} · {refCode} · ruta={entry.route}
                      </span>
                      <span className="text-ink-muted">
                        calls={entry.llm_calls} · {entry.total_latency_ms} ms ·{" "}
                        <strong
                          className={
                            wasResolvedLater
                              ? "text-[#065F46]"
                              : isWaitingEntry
                                ? "text-[#78350F]"
                                : "text-ink"
                          }
                        >
                          {wasResolvedLater
                            ? "esperando_aprobacion (resuelto)"
                            : entry.status}
                        </strong>
                      </span>
                    </div>
                  );
                });
              })()}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
