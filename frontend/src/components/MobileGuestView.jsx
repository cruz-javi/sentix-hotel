import React, { useEffect, useState } from 'react';
import {
  Hotel,
  BedDouble,
  User,
  Send,
  Loader2,
  CheckCircle2,
  Clock,
  AlertTriangle,
  RotateCcw,
} from 'lucide-react';

export default function MobileGuestView({ initialRoom = '' }) {
  const hasLockedRoom = Boolean(initialRoom && initialRoom.trim());
  const [roomNumber, setRoomNumber] = useState(initialRoom.trim());
  const [guestName, setGuestName] = useState('');
  const [reviewText, setReviewText] = useState('');
  const [minWordCount, setMinWordCount] = useState(3);
  const [maxTextLength, setMaxTextLength] = useState(5000);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [submission, setSubmission] = useState(null);

  useEffect(() => {
    let active = true;

    async function fetchLimits() {
      try {
        const res = await fetch('/api/config');
        if (!res.ok) return;
        const data = await res.json();
        if (!active) return;
        if (typeof data.min_word_count === 'number') setMinWordCount(data.min_word_count);
        if (typeof data.max_text_length === 'number') setMaxTextLength(data.max_text_length);
      } catch {
        // Conserva límites por defecto si el servidor aún inicia
      }
    }

    fetchLimits();
    return () => {
      active = false;
    };
  }, []);

  const wordCount = reviewText.trim() ? reviewText.trim().split(/\s+/).length : 0;
  const hasInsufficientWords = wordCount > 0 && wordCount < minWordCount;

  const handleSubmit = async (event) => {
    event.preventDefault();
    const cleanedReview = reviewText.trim();
    const cleanedRoom = roomNumber.trim();

    if (!cleanedRoom) {
      setErrorMessage('Ingresa tu número de habitación para registrar el comentario.');
      return;
    }
    if (!cleanedReview) {
      setErrorMessage('Por favor escribe tu reseña o queja antes de enviarla.');
      return;
    }
    if (wordCount < minWordCount) {
      setErrorMessage(
        `Tu comentario tiene ${wordCount} palabra(s). Ingresa al menos ${minWordCount} palabras para poder clasificarlo y atenderlo.`
      );
      return;
    }

    setErrorMessage('');
    setLoading(true);
    try {
      const response = await fetch('/api/webhooks/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          review_text: cleanedReview,
          room_number: cleanedRoom,
          guest_name: guestName.trim() || 'Huésped',
          channel: 'Portal QR Habitación',
          auto_process: true,
          simulate_ml_failure: false,
        }),
      });

      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload.detail || `Error HTTP ${response.status}`);
      }

      setSubmission(payload);
    } catch (err) {
      setErrorMessage(
        err.message || 'No pudimos conectar con el servidor del hotel en este momento.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleResetForm = () => {
    setSubmission(null);
    setReviewText('');
    setErrorMessage('');
    if (!hasLockedRoom) {
      setRoomNumber('');
    }
  };

  const agentResult = submission?.agent_result;
  const inboxItem = submission?.inbox_item;

  return (
    <div className="min-h-screen bg-canvas text-ink flex flex-col justify-between px-4 py-8">
      <main className="w-full max-w-md mx-auto space-y-6 sx-view-enter">
        <header className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-lg sx-btn-primary flex items-center justify-center flex-shrink-0">
            <Hotel className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-ink">
              Sentix Grand Hotel
            </h1>
            <p className="text-xs text-ink-muted">
              Atención al huésped
            </p>
          </div>
        </header>

        {!submission ? (
          <form
            onSubmit={handleSubmit}
            className="sx-surface-card rounded-xl p-6 space-y-4 sx-view-enter"
          >
            <div className="space-y-1 border-b border-hairline pb-4">
              <h2 className="text-base font-semibold text-ink">
                Califica tu estadía
              </h2>
              <p className="text-xs text-ink-muted leading-relaxed">
                Comparte tu experiencia y te atenderemos de inmediato.
              </p>
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="p-4 rounded-lg bg-[#FEF2F2] border border-[#FCA5A5] text-xs text-[#7F1D1D] flex items-start gap-2 sx-view-enter"
              >
                <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <label
                  htmlFor="mobile-room"
                  className="text-xs font-medium text-ink flex items-center gap-1.5"
                >
                  <BedDouble className="w-3.5 h-3.5 text-ink-muted" />
                  <span>Habitación</span>
                </label>
                <input
                  id="mobile-room"
                  type="text"
                  value={roomNumber}
                  onChange={(e) => setRoomNumber(e.target.value)}
                  maxLength={32}
                  placeholder="Ej. 304"
                  className="w-full h-10 sx-input-field rounded-lg px-3 text-sm"
                />
              </div>

              <div className="space-y-2">
                <label
                  htmlFor="mobile-guest"
                  className="text-xs font-medium text-ink flex items-center gap-1.5"
                >
                  <User className="w-3.5 h-3.5 text-ink-muted" />
                  <span>Nombre (opcional)</span>
                </label>
                <input
                  id="mobile-guest"
                  type="text"
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  maxLength={80}
                  placeholder="Tu nombre"
                  className="w-full h-10 sx-input-field rounded-lg px-3 text-sm"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="mobile-review" className="text-xs font-medium text-ink">
                  Cuéntanos tu experiencia
                </label>
                <span
                  className={`text-xs font-mono tabular-nums ${
                    hasInsufficientWords ? 'text-[#78350F] font-semibold' : 'text-ink-muted'
                  }`}
                >
                  {wordCount}/{minWordCount} palabras mín.
                </span>
              </div>
              <textarea
                id="mobile-review"
                rows={4}
                value={reviewText}
                maxLength={maxTextLength}
                onChange={(e) => {
                  setReviewText(e.target.value);
                  if (errorMessage) setErrorMessage('');
                }}
                placeholder="Limpieza, aire acondicionado, desayuno, atención del personal..."
                className="w-full sx-input-field rounded-lg p-3 text-sm resize-none leading-relaxed"
              />
              {hasInsufficientWords && (
                <p className="text-xs text-[#78350F]">
                  Escribe al menos {minWordCount} palabras para poder clasificar tu reseña o queja.
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={loading || wordCount < minWordCount}
              className="w-full h-10 sx-btn-primary text-sm font-medium rounded-lg flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Enviando al equipo...</span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  <span>Enviar Comentario</span>
                </>
              )}
            </button>
          </form>
        ) : (
          <div className="sx-surface-card rounded-xl p-6 space-y-4 sx-view-enter">
            <div className="flex items-start gap-3 border-b border-hairline pb-4">
              {agentResult?.status === 'esperando_aprobacion' ? (
                <div className="p-2 rounded-lg bg-[#FFFBEB] border border-[#FCD34D] text-[#78350F] flex-shrink-0">
                  <Clock className="w-5 h-5" />
                </div>
              ) : agentResult?.status === 'error' ? (
                <div className="p-2 rounded-lg bg-[#FEF2F2] border border-[#FCA5A5] text-[#7F1D1D] flex-shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
              ) : (
                <div className="p-2 rounded-lg bg-[#ECFDF5] border border-[#A7F3D0] text-[#14532D] flex-shrink-0">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
              )}

              <div>
                <h2 className="text-base font-semibold text-ink">
                  {agentResult?.status === 'esperando_aprobacion'
                    ? 'Reporte recibido · En revisión de gerencia'
                    : agentResult?.status === 'error'
                    ? 'Comentario registrado · Atención directa'
                    : 'Comentario recibido'}
                </h2>
                <p className="text-xs text-ink-muted font-mono">
                  Habitación {inboxItem?.room_number} · Ref. {inboxItem?.review_id}
                </p>
              </div>
            </div>

            {agentResult?.created_ticket && (
              <div className="p-3 rounded-lg bg-subtle border border-hairline flex items-center justify-between text-xs">
                <span className="text-ink-muted font-medium">Seguimiento asignado</span>
                <span className="font-mono font-semibold text-ink">
                  {agentResult.created_ticket.ticket_id} · {agentResult.created_ticket.area}
                </span>
              </div>
            )}

            <div className="p-4 rounded-lg bg-canvas border border-hairline text-sm text-ink leading-relaxed whitespace-pre-line">
              {agentResult?.status === 'esperando_aprobacion'
                ? 'Hemos recibido tu comentario y lo derivamos a gerencia para su evaluación personalizada. Nuestro equipo se pondrá en contacto contigo a la brevedad.'
                : agentResult?.status === 'error'
                ? 'Tu comentario quedó registrado en recepción y nuestro equipo lo revisará de forma directa.'
                : agentResult?.response_text || 'Gracias por compartir tu comentario con nosotros.'}
            </div>

            <button
              type="button"
              onClick={handleResetForm}
              className="w-full h-10 sx-btn-secondary rounded-lg text-xs font-medium flex items-center justify-center gap-2"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Enviar otra opinión</span>
            </button>
          </div>
        )}
      </main>

      <footer className="max-w-md w-full mx-auto pt-8 text-center text-xs text-ink-muted">
        Sentix Grand Hotel · Atención de Calidad
      </footer>
    </div>
  );
}
