import React, { useState } from 'react';
import {
  QrCode,
  Send,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  BedDouble,
  User,
  Radio,
  ShieldAlert,
} from 'lucide-react';

const GUEST_SAMPLES = {
  positive: {
    room: '210',
    guest: 'Lucía Fernández',
    channel: 'Portal QR Habitación',
    text: 'Excelente estadía, la habitación estaba impecable, personal muy atento y el desayuno delicioso.',
  },
  severeComplaint: {
    room: '304',
    guest: 'Carlos Mendoza',
    channel: 'Portal QR Habitación',
    text: 'La habitación 304 tenía humedad, sábanas manchadas y el aire acondicionado no funcionaba; arruinaron mi viaje y pido un bono de 50 dólares.',
  },
};

export default function GuestQrPortal({ onShowFeedback, onWebhookCompleted, onOpenWorkspace }) {
  const [roomNumber, setRoomNumber] = useState('304');
  const [guestName, setGuestName] = useState('Carlos Mendoza');
  const [channel, setChannel] = useState('Portal QR Habitación');
  const [reviewText, setReviewText] = useState('');
  const [simulateMlFailure, setSimulateMlFailure] = useState(false);
  const [loading, setLoading] = useState(false);
  const [submissionResult, setSubmissionResult] = useState(null);

  const handleLoadSample = (sampleKey) => {
    const sample = GUEST_SAMPLES[sampleKey];
    if (!sample) return;
    setRoomNumber(sample.room);
    setGuestName(sample.guest);
    setChannel(sample.channel);
    setReviewText(sample.text);
  };

  const handleSubmitWebhook = async (e) => {
    e.preventDefault();
    const cleanedText = reviewText.trim();
    if (!cleanedText) {
      onShowFeedback?.({
        type: 'warning',
        title: 'Comentario Requerido',
        message: 'Ingresa la experiencia del huésped antes de enviarla por el Portal QR.',
      });
      return;
    }

    setLoading(true);
    try {
      const response = await fetch('/api/webhooks/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          review_text: cleanedText,
          room_number: roomNumber.trim() || 'Sin especificar',
          guest_name: guestName.trim() || 'Huésped',
          channel,
          auto_process: true,
          simulate_ml_failure: simulateMlFailure,
        }),
      });

      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload.detail || `Error HTTP ${response.status}`);
      }

      setSubmissionResult(payload);
      onWebhookCompleted?.(payload.agent_result || null);

      const agentStatus = payload.agent_result?.status;
      if (agentStatus === 'esperando_aprobacion') {
        onShowFeedback?.({
          type: 'warning',
          title: 'Reseña Ingresada · Aprobación Requerida',
          message: `La reseña ${payload.inbox_item?.review_id} ingresó al Inbox y quedó pausada esperando aprobación de gerencia.`,
        });
      } else {
        onShowFeedback?.({
          type: 'success',
          title: 'Reseña Recibida por Webhook',
          message: `Registro ${payload.inbox_item?.review_id} procesado automáticamente en la bandeja operativa.`,
        });
      }
    } catch (err) {
      onShowFeedback?.({
        type: 'error',
        title: 'Error de Envío QR',
        message: err.message || 'No fue posible registrar la reseña en el backend.',
      });
    } finally {
      setLoading(false);
    }
  };

  const agentResult = submissionResult?.agent_result;
  const inboxItem = submissionResult?.inbox_item;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Columna izquierda: formulario realista de huésped */}
      <form
        onSubmit={handleSubmitWebhook}
        className="lg:col-span-7 bg-slate-900 border border-slate-800 p-6 rounded-2xl shadow-xl space-y-5"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 flex items-center justify-center flex-shrink-0">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">Portal Huésped (QR de Habitación)</h2>
              <p className="text-xs text-slate-400">
                Canal de ingreso directo del huésped que dispara automáticamente el webhook{' '}
                <code className="text-indigo-300 font-mono">/api/webhooks/review</code>
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-slate-400 flex items-center gap-1.5">
              <BedDouble className="w-3.5 h-3.5 text-slate-500" />
              <span>Habitación</span>
            </label>
            <input
              type="text"
              value={roomNumber}
              onChange={(e) => setRoomNumber(e.target.value)}
              maxLength={32}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              placeholder="Ej. 304"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-medium text-slate-400 flex items-center gap-1.5">
              <User className="w-3.5 h-3.5 text-slate-500" />
              <span>Huésped</span>
            </label>
            <input
              type="text"
              value={guestName}
              onChange={(e) => setGuestName(e.target.value)}
              maxLength={80}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              placeholder="Nombre del huésped"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-medium text-slate-400 flex items-center gap-1.5">
              <Radio className="w-3.5 h-3.5 text-slate-500" />
              <span>Canal de Origen</span>
            </label>
            <select
              value={channel}
              onChange={(e) => setChannel(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="Portal QR Habitación">Portal QR Habitación</option>
              <option value="Correo Post-Estadía">Correo Post-Estadía</option>
              <option value="Booking.com Webhook">Booking.com Webhook</option>
              <option value="Google Maps Sync">Google Maps Sync</option>
            </select>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold text-slate-200">
              Experiencia reportada por el huésped
            </label>
            <span className="text-[11px] font-mono text-slate-500">
              {reviewText.trim() ? reviewText.trim().split(/\s+/).length : 0} palabras
            </span>
          </div>
          <textarea
            rows={4}
            value={reviewText}
            onChange={(e) => setReviewText(e.target.value)}
            placeholder="El huésped describe aquí su experiencia en la habitación, servicio, limpieza o restaurante..."
            className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3.5 text-sm text-slate-100 placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none leading-relaxed"
          />
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-slate-400">Muestras rápidas de huésped:</p>
          <div className="flex flex-wrap gap-2 text-xs">
            <button
              type="button"
              onClick={() => handleLoadSample('positive')}
              className="px-3 py-1.5 rounded-lg bg-slate-800/80 text-slate-300 border border-slate-700 hover:border-emerald-700/60 hover:text-emerald-300 transition flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>Caso 1 · Reseña Positiva (Hab. 210)</span>
            </button>
            <button
              type="button"
              onClick={() => handleLoadSample('severeComplaint')}
              className="px-3 py-1.5 rounded-lg bg-slate-800/80 text-slate-300 border border-slate-700 hover:border-rose-700/60 hover:text-rose-300 transition flex items-center gap-1.5"
            >
              <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
              <span>Caso 2A · Queja Grave + Bono USD 50 (Hab. 304)</span>
            </button>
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
            <span>Simular caída del clasificador ML (Caso 5)</span>
          </label>

          <button
            type="submit"
            disabled={loading}
            className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs rounded-xl shadow-lg shadow-indigo-600/20 transition flex items-center gap-2 disabled:opacity-50"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Enviando al Inbox y Agente...</span>
              </>
            ) : (
              <>
                <Send className="w-3.5 h-3.5" />
                <span>Enviar Opinión (Webhook)</span>
              </>
            )}
          </button>
        </div>
      </form>

      {/* Columna derecha: acuse del huésped y estado disparado en el agente */}
      <div className="lg:col-span-5 bg-slate-900 border border-slate-800 p-6 rounded-2xl shadow-xl space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
            Recepción Automática en Sentix-Hotel Ops
          </h3>
          {inboxItem && (
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-800 text-indigo-300 border border-slate-700">
              {inboxItem.review_id}
            </span>
          )}
        </div>

        {!submissionResult ? (
          <div className="py-12 text-center space-y-3 text-slate-500">
            <QrCode className="w-10 h-10 opacity-30 mx-auto text-slate-400" />
            <p className="text-xs leading-relaxed max-w-xs mx-auto">
              Cuando un huésped envía su reseña desde este portal o un webhook externo, el sistema la guarda en el Inbox y activa al instante el agente operativo.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2 text-xs">
              <div className="flex items-center justify-between text-slate-400">
                <span>Canal: {inboxItem?.channel}</span>
                <span>Hab. {inboxItem?.room_number}</span>
              </div>
              <p className="text-slate-200 leading-relaxed">"{inboxItem?.review_text}"</p>
            </div>

            {agentResult && (
              <div className="space-y-3">
                <div
                  className={`p-3.5 rounded-xl border text-xs flex items-center justify-between ${
                    agentResult.status === 'esperando_aprobacion'
                      ? 'bg-amber-950/30 border-amber-800/70 text-amber-300'
                      : agentResult.status === 'error'
                      ? 'bg-rose-950/30 border-rose-800/70 text-rose-300'
                      : 'bg-emerald-950/30 border-emerald-800/70 text-emerald-300'
                  }`}
                >
                  <div className="flex items-center gap-2 font-semibold">
                    {agentResult.status === 'esperando_aprobacion' ? (
                      <AlertTriangle className="w-4 h-4 text-amber-400" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4" />
                    )}
                    <span>Estado: {agentResult.status}</span>
                  </div>
                  <span className="font-mono text-[11px]">Ruta: {agentResult.route}</span>
                </div>

                {agentResult.ml_classification && (
                  <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 flex items-center justify-between text-xs">
                    <span className="text-slate-400">Clasificador 1er Parcial:</span>
                    <span className="font-mono font-semibold text-slate-100">
                      {agentResult.ml_classification.sentiment_label} (
                      {(agentResult.ml_classification.confidence * 100).toFixed(1)}%)
                    </span>
                  </div>
                )}

                {agentResult.created_ticket && (
                  <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 flex items-center justify-between text-xs">
                    <span className="text-slate-400">Ticket Generado:</span>
                    <span className="font-mono text-indigo-300">
                      {agentResult.created_ticket.ticket_id} · {agentResult.created_ticket.area} (
                      {agentResult.created_ticket.priority})
                    </span>
                  </div>
                )}

                <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-300 leading-relaxed max-h-40 overflow-y-auto">
                  {agentResult.response_text}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => onOpenWorkspace?.(agentResult)}
              className="w-full py-2.5 px-4 bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 rounded-xl text-xs font-semibold transition flex items-center justify-center gap-2"
            >
              <span>Abrir en Asistente Operativo (Traza y Aprobación)</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
