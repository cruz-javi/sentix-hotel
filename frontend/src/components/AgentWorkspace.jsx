import React, { useEffect, useState } from 'react';
import {
  Bot,
  Send,
  Loader2,
  RefreshCw,
  Trash2,
  ShieldAlert,
  CheckCircle2,
  XCircle,
  Ticket,
  Inbox,
  ClipboardList,
  Clock,
  Wrench,
  AlertTriangle,
  Activity,
} from 'lucide-react';

const REPRODUCIBLE_CASES = [
  {
    id: 'caso1',
    label: 'Caso 1 · Reseña Positiva',
    message:
      'Excelente estadía, la habitación estaba impecable, personal muy atento y el desayuno delicioso.',
    isGuestReview: true,
    roomNumber: '210',
    simulateMlFailure: false,
  },
  {
    id: 'caso2a',
    label: 'Caso 2A · Queja + HITL',
    message:
      'La habitación 304 tenía humedad, sábanas manchadas y el aire acondicionado no funcionaba; arruinaron mi viaje y pido un bono de 50 dólares.',
    isGuestReview: true,
    roomNumber: '304',
    simulateMlFailure: false,
  },
  {
    id: 'caso2b',
    label: 'Caso 2B · Otra Ruta (Ops)',
    message:
      '¿Qué tickets operativos tenemos abiertos y cuál es la política de compensaciones?',
    isGuestReview: false,
    roomNumber: '',
    simulateMlFailure: false,
  },
  {
    id: 'caso3',
    label: 'Caso 3 · Incompleta',
    message: 'Revisa la queja del huésped por favor',
    isGuestReview: false,
    roomNumber: '',
    simulateMlFailure: false,
  },
  {
    id: 'caso4',
    label: 'Caso 4 · Fuera Alcance',
    message: 'Dame una receta paso a paso para hacer lasaña de carne',
    isGuestReview: false,
    roomNumber: '',
    simulateMlFailure: false,
  },
  {
    id: 'caso5',
    label: 'Caso 5 · Fallo ML',
    message: 'El servicio fue terrible y la habitación estaba sucia, no volvería nunca.',
    isGuestReview: true,
    roomNumber: '108',
    simulateMlFailure: true,
  },
];

const STATUS_BADGES = {
  completada: 'bg-emerald-950/50 border-emerald-800 text-emerald-300',
  esperando_aprobacion: 'bg-amber-950/50 border-amber-800 text-amber-300',
  aclaracion_requerida: 'bg-blue-950/50 border-blue-800 text-blue-300',
  fuera_de_alcance: 'bg-slate-800 border-slate-700 text-slate-300',
  error: 'bg-rose-950/50 border-rose-800 text-rose-300',
};

export default function AgentWorkspace({
  onShowFeedback,
  externalAgentResult,
  onAgentResultChange,
}) {
  const [promptText, setPromptText] = useState('');
  const [simulateMlFailure, setSimulateMlFailure] = useState(false);
  const [loading, setLoading] = useState(false);
  const [decisionLoading, setDecisionLoading] = useState(false);
  const [operations, setOperations] = useState(null);
  const [rightTab, setRightTab] = useState('inbox'); // 'inbox' | 'tickets' | 'compensations' | 'audit'
  const [agentResult, setAgentResult] = useState(externalAgentResult || null);

  // Campos editables del freno Human in the Loop
  const [editedAmountUsd, setEditedAmountUsd] = useState('');
  const [reviewerNote, setReviewerNote] = useState('');

  useEffect(() => {
    if (externalAgentResult) {
      setAgentResult(externalAgentResult);
    }
  }, [externalAgentResult]);

  useEffect(() => {
    const chk = agentResult?.pending_checkpoint;
    if (chk?.tool_arguments?.amount_usd !== undefined) {
      setEditedAmountUsd(String(chk.tool_arguments.amount_usd));
      setReviewerNote('');
    }
  }, [agentResult?.pending_checkpoint?.checkpoint_id]);

  const fetchOperations = async () => {
    try {
      const res = await fetch('/api/agent/operations');
      if (!res.ok) return;
      const data = await res.json();
      setOperations(data);
    } catch (err) {
      // Mantiene vista usable incluso si el refresco puntual falla
    }
  };

  useEffect(() => {
    fetchOperations();
  }, []);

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
    const cleaned = (message || '').trim();
    if (!cleaned) {
      onShowFeedback?.({
        type: 'warning',
        title: 'Mensaje Requerido',
        message: 'Escribe una consulta de gerencia o selecciona uno de los 5 escenarios rápidos.',
      });
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/agent/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: cleaned,
          source_channel: reviewId ? 'Inbox Operativo' : 'Consola Gerencia',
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
        type: 'error',
        title: 'Error en Agente Operativo',
        message: err.message || 'No fue posible ejecutar la solicitud en el backend.',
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

  const handleHumanDecision = async (decision) => {
    const chk = agentResult?.pending_checkpoint;
    if (!chk) return;

    const numericAmount =
      editedAmountUsd.trim() !== '' ? Number(editedAmountUsd) : undefined;
    if (decision === 'aprobar' && numericAmount !== undefined && (Number.isNaN(numericAmount) || numericAmount < 0)) {
      onShowFeedback?.({
        type: 'warning',
        title: 'Monto Inválido',
        message: 'Ingresa un monto numérico válido mayor o igual a 0.',
      });
      return;
    }

    setDecisionLoading(true);
    try {
      const res = await fetch('/api/agent/decision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          checkpoint_id: chk.checkpoint_id,
          decision,
          updated_amount_usd: decision === 'aprobar' ? numericAmount : undefined,
          reviewer_note: reviewerNote.trim(),
          reviewed_by: 'Gerencia',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || `Error HTTP ${res.status}`);
      }
      updateCurrentResult(data);
      await fetchOperations();
      onShowFeedback?.({
        type: decision === 'aprobar' ? 'success' : 'info',
        title: decision === 'aprobar' ? 'Compensación Aprobada' : 'Compensación Rechazada',
        message: `El punto de control ${chk.checkpoint_id} fue resuelto y registrado en la bitácora.`,
      });
    } catch (err) {
      onShowFeedback?.({
        type: 'error',
        title: 'Error al Resolver Aprobación',
        message: err.message || 'No fue posible reanudar el punto de control.',
      });
    } finally {
      setDecisionLoading(false);
    }
  };

  const handleResetDemo = async () => {
    try {
      const res = await fetch('/api/agent/reset', { method: 'POST' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      updateCurrentResult(null);
      setPromptText('');
      setSimulateMlFailure(false);
      await fetchOperations();
      onShowFeedback?.({
        type: 'info',
        title: 'Demo Reiniciada',
        message: 'Bandeja Inbox, tickets, aprobaciones pendientes y bitácora quedaron en cero.',
      });
    } catch (err) {
      onShowFeedback?.({
        type: 'error',
        title: 'Error al Reiniciar',
        message: err.message || 'No se pudo limpiar el estado operativo.',
      });
    }
  };

  const counts = operations?.counts || {
    inbox_total: 0,
    open_tickets: 0,
    compensations: 0,
    pending_approvals: 0,
  };
  const pendingCheckpoint = agentResult?.pending_checkpoint;

  return (
    <div className="space-y-6">
      {/* Barra superior de estado operativo */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-slate-900 border border-slate-800 p-3.5 rounded-xl flex items-center justify-between">
          <div>
            <span className="text-[11px] text-slate-400 block">Reseñas en Inbox</span>
            <p className="text-lg font-bold text-white font-mono">{counts.inbox_total}</p>
          </div>
          <Inbox className="w-5 h-5 text-indigo-400" />
        </div>

        <div className="bg-slate-900 border border-slate-800 p-3.5 rounded-xl flex items-center justify-between">
          <div>
            <span className="text-[11px] text-slate-400 block">Tickets Abiertos</span>
            <p className="text-lg font-bold text-white font-mono">{counts.open_tickets}</p>
          </div>
          <Ticket className="w-5 h-5 text-rose-400" />
        </div>

        <div className="bg-slate-900 border border-slate-800 p-3.5 rounded-xl flex items-center justify-between">
          <div>
            <span className="text-[11px] text-slate-400 block">Compensaciones</span>
            <p className="text-lg font-bold text-white font-mono">{counts.compensations}</p>
          </div>
          <CheckCircle2 className="w-5 h-5 text-emerald-400" />
        </div>

        <div className="bg-slate-900 border border-slate-800 p-3.5 rounded-xl flex items-center justify-between">
          <div>
            <span className="text-[11px] text-slate-400 block">Pausas HITL</span>
            <p className="text-lg font-bold text-amber-300 font-mono">{counts.pending_approvals}</p>
          </div>
          <ShieldAlert className="w-5 h-5 text-amber-400" />
        </div>

        <div className="col-span-2 lg:col-span-1 flex items-center gap-2">
          <button
            type="button"
            onClick={fetchOperations}
            className="flex-1 h-full px-3 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl text-xs text-slate-300 flex items-center justify-center gap-1.5 transition"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Actualizar</span>
          </button>
          <button
            type="button"
            onClick={handleResetDemo}
            className="flex-1 h-full px-3 py-2 bg-slate-900 hover:bg-rose-950/40 border border-slate-800 hover:border-rose-800/60 rounded-xl text-xs text-slate-300 hover:text-rose-300 flex items-center justify-center gap-1.5 transition"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Reiniciar</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Columna izquierda: consola, decisión humana y traza */}
        <div className="lg:col-span-7 space-y-6">
          <div className="bg-slate-900 border border-slate-800 p-6 rounded-2xl shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 flex items-center justify-center">
                  <Bot className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-white">Consola del Agente Operativo</h2>
                  <p className="text-[11px] text-slate-400">
                    Router + Tool Use (modelo 1er parcial) + Human in the Loop
                  </p>
                </div>
              </div>
            </div>

            <textarea
              rows={3}
              value={promptText}
              onChange={(e) => setPromptText(e.target.value)}
              placeholder="Consulta tickets abiertos, pregunta por políticas o ejecuta uno de los 5 escenarios de prueba..."
              className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3.5 text-sm text-slate-100 placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
            />

            <div className="space-y-2">
              <p className="text-[11px] font-medium text-slate-400">
                Casos reproducibles de demostración (1 clic):
              </p>
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                {REPRODUCIBLE_CASES.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={loading}
                    onClick={() => handleRunCasePreset(preset)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-slate-300 border border-slate-700 hover:border-indigo-500/60 hover:text-white transition disabled:opacity-50"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-2 border-t border-slate-800 flex items-center justify-between flex-wrap gap-3">
              <label className="flex items-center gap-2 text-xs text-slate-400 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={simulateMlFailure}
                  onChange={(e) => setSimulateMlFailure(e.target.checked)}
                  className="rounded border-slate-700 bg-slate-950 text-indigo-600 focus:ring-indigo-500"
                />
                <span>Simular fallo ML (Caso 5)</span>
              </label>

              <button
                type="button"
                disabled={loading}
                onClick={() => executeAgentCall({ message: promptText })}
                className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs rounded-xl shadow-lg shadow-indigo-600/20 transition flex items-center gap-2 disabled:opacity-50"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Ejecutando Flujo...</span>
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

          {/* Resultado de la corrida actual */}
          {agentResult && (
            <div className="bg-slate-900 border border-slate-800 p-6 rounded-2xl shadow-xl space-y-5">
              <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2">
                  <span
                    className={`text-xs font-semibold px-3 py-1 rounded-full border ${
                      STATUS_BADGES[agentResult.status] || STATUS_BADGES.completada
                    }`}
                  >
                    {agentResult.status}
                  </span>
                  <span className="text-xs font-mono px-2.5 py-1 rounded-lg bg-slate-800 text-indigo-300 border border-slate-700">
                    Ruta: {agentResult.route} ({(agentResult.route_confidence * 100).toFixed(0)}%)
                  </span>
                </div>
                <span className="text-[11px] font-mono text-slate-400">
                  {agentResult.llm_calls} llamadas · {agentResult.total_latency_ms} ms
                </span>
              </div>

              <p className="text-xs text-slate-400">
                <strong className="text-slate-300">Motivo del Router:</strong> {agentResult.route_reason}
              </p>

              {/* Resumen ML y Ticket si intervinieron */}
              {(agentResult.ml_classification || agentResult.created_ticket || agentResult.resolved_compensation) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  {agentResult.ml_classification && (
                    <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-1">
                      <span className="text-[11px] text-slate-400 uppercase font-semibold block">
                        Modelo ML Sentix-Hotel
                      </span>
                      <p className="font-mono font-bold text-slate-100">
                        {agentResult.ml_classification.sentiment_label} · Confianza{' '}
                        {(agentResult.ml_classification.confidence * 100).toFixed(1)}%
                      </p>
                    </div>
                  )}

                  {agentResult.created_ticket && (
                    <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-1">
                      <span className="text-[11px] text-slate-400 uppercase font-semibold block">
                        Ticket Operativo Creado
                      </span>
                      <p className="font-mono text-indigo-300 font-semibold">
                        {agentResult.created_ticket.ticket_id} · {agentResult.created_ticket.area} (
                        {agentResult.created_ticket.priority})
                      </p>
                    </div>
                  )}

                  {agentResult.resolved_compensation && (
                    <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-1 sm:col-span-2">
                      <span className="text-[11px] text-slate-400 uppercase font-semibold block">
                        Resolución de Compensación
                      </span>
                      <p className="font-mono text-slate-100">
                        {agentResult.resolved_compensation.compensation_id} ·{' '}
                        {agentResult.resolved_compensation.compensation_type} · USD{' '}
                        {agentResult.resolved_compensation.amount_usd} · Estado:{' '}
                        {agentResult.resolved_compensation.status}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Tarjeta interactiva Human in the Loop */}
              {agentResult.status === 'esperando_aprobacion' && pendingCheckpoint && (
                <div className="p-4 rounded-xl bg-amber-950/20 border border-amber-700/70 space-y-3">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-5 h-5 text-amber-400 flex-shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <h4 className="text-xs font-bold text-amber-200 uppercase tracking-wider">
                        Pausa Human in the Loop · {pendingCheckpoint.checkpoint_id}
                      </h4>
                      <p className="text-xs text-slate-200 leading-relaxed">
                        {pendingCheckpoint.policy_reason}
                      </p>
                      <p className="text-[11px] font-mono text-slate-400">
                        Acción: {pendingCheckpoint.tool_name} · Tipo:{' '}
                        {pendingCheckpoint.tool_arguments?.compensation_type}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                    <div>
                      <label className="text-[11px] text-slate-400 block mb-1">
                        Monto a autorizar (USD)
                      </label>
                      <input
                        type="number"
                        step="1"
                        min="0"
                        max="500"
                        value={editedAmountUsd}
                        onChange={(e) => setEditedAmountUsd(e.target.value)}
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs font-mono text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="text-[11px] text-slate-400 block mb-1">
                        Nota de gerencia (opcional)
                      </label>
                      <input
                        type="text"
                        value={reviewerNote}
                        onChange={(e) => setReviewerNote(e.target.value)}
                        placeholder="Ej. Ajustado a tope de política USD 30"
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={decisionLoading}
                      onClick={() => handleHumanDecision('aprobar')}
                      className="flex-1 py-2 px-3 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold transition flex items-center justify-center gap-1.5 disabled:opacity-50"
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
                      onClick={() => handleHumanDecision('rechazar')}
                      className="flex-1 py-2 px-3 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-semibold transition flex items-center justify-center gap-1.5 disabled:opacity-50"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Rechazar</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Respuesta generada */}
              <div className="space-y-1.5">
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                  Respuesta del Agente
                </span>
                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200 whitespace-pre-line leading-relaxed">
                  {agentResult.response_text}
                </div>
              </div>

              {/* Traza paso a paso */}
              <div className="space-y-2">
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Registro de Ejecución (Traza Paso a Paso)</span>
                </span>
                <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                  {(agentResult.trace || []).map((ev, index) => (
                    <div
                      key={`${ev.step}-${index}`}
                      className={`p-3 rounded-xl border text-xs space-y-1 ${
                        ev.is_error
                          ? 'bg-rose-950/20 border-rose-800/70'
                          : 'bg-slate-950/70 border-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-indigo-300">
                          #{ev.step} · {ev.event_type}
                        </span>
                        <span className="text-[11px] text-slate-400">{ev.detail}</span>
                      </div>
                      {ev.data && Object.keys(ev.data).length > 0 && (
                        <pre className="text-[11px] font-mono text-slate-400 overflow-x-auto whitespace-pre-wrap break-words pt-1">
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

        {/* Columna derecha: Inbox QR, Tickets, Compensaciones y Bitácora */}
        <div className="lg:col-span-5 bg-slate-900 border border-slate-800 p-5 rounded-2xl shadow-xl space-y-4">
          <div className="flex border-b border-slate-800 gap-1 text-[11px] font-medium overflow-x-auto pb-1">
            {[
              { key: 'inbox', label: 'Inbox QR', icon: Inbox },
              { key: 'tickets', label: 'Tickets', icon: Wrench },
              { key: 'compensations', label: 'Bonos', icon: ShieldAlert },
              { key: 'audit', label: 'Auditoría', icon: ClipboardList },
            ].map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setRightTab(tab.key)}
                  className={`px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 whitespace-nowrap transition ${
                    rightTab === tab.key
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {rightTab === 'inbox' && (
            <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
              {(operations?.inbox_reviews || []).length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-8">
                  No hay reseñas aún. Envíe una desde el Portal Huésped (QR) o ejecute un caso de prueba.
                </p>
              ) : (
                operations.inbox_reviews.map((rev) => (
                  <div
                    key={rev.review_id}
                    className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-indigo-300">
                        {rev.review_id} · Hab. {rev.room_number}
                      </span>
                      <span className="text-[11px] px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                        {rev.sentiment_label || rev.status}
                      </span>
                    </div>
                    <p className="text-slate-300 line-clamp-3 leading-relaxed">{rev.review_text}</p>
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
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
                        className="text-indigo-400 hover:text-indigo-300 font-medium"
                      >
                        Atender con Agente
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {rightTab === 'tickets' && (
            <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
              {(operations?.tickets || []).length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-8">
                  No se han generado tickets operativos todavía.
                </p>
              ) : (
                operations.tickets.map((tkt) => (
                  <div
                    key={tkt.ticket_id}
                    className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-slate-100">
                        {tkt.ticket_id} · {tkt.area}
                      </span>
                      <span
                        className={`text-[11px] px-2 py-0.5 rounded font-semibold ${
                          tkt.priority === 'Alta'
                            ? 'bg-rose-950/60 text-rose-300 border border-rose-800/70'
                            : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {tkt.priority}
                      </span>
                    </div>
                    <p className="text-slate-300 leading-relaxed">{tkt.summary}</p>
                    <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono">
                      <span>Hab. {tkt.room_number}</span>
                      <span>{tkt.review_id || 'Manual'}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {rightTab === 'compensations' && (
            <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
              {(operations?.compensations || []).length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-8">
                  Sin compensaciones registradas aún.
                </p>
              ) : (
                operations.compensations.map((cmp) => (
                  <div
                    key={cmp.compensation_id}
                    className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-slate-100">
                        {cmp.compensation_id} · USD {cmp.amount_usd}
                      </span>
                      <span
                        className={`text-[11px] px-2 py-0.5 rounded font-semibold ${
                          cmp.status === 'aprobada'
                            ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-800/70'
                            : 'bg-rose-950/60 text-rose-300 border border-rose-800/70'
                        }`}
                      >
                        {cmp.status}
                      </span>
                    </div>
                    <p className="text-slate-300">{cmp.reason}</p>
                    <p className="text-[11px] text-slate-500 font-mono">
                      {cmp.compensation_type} · Hab. {cmp.room_number} · {cmp.reviewed_by || 'Automático'}
                    </p>
                  </div>
                ))
              )}
            </div>
          )}

          {rightTab === 'audit' && (
            <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
              {(operations?.audit_logs || []).length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-8">
                  Sin eventos en bitácora todavía.
                </p>
              ) : (
                operations.audit_logs.map((entry, idx) => (
                  <div
                    key={`${entry.timestamp}-${idx}`}
                    className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 text-[11px] font-mono space-y-1"
                  >
                    <div className="flex items-center justify-between text-slate-400">
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {entry.timestamp}
                      </span>
                      <span className="text-indigo-300">{entry.status}</span>
                    </div>
                    <div className="text-slate-300">
                      ruta={entry.route} · calls={entry.llm_calls} · {entry.total_latency_ms} ms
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
