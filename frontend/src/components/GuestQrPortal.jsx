import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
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
  Printer,
  Copy,
  Check,
  ExternalLink,
  Download,
  Wifi,
  Globe,
  Hotel,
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

const TUNNEL_URL_STORAGE_KEY = 'sentix_hotel_tunnel_url';

export default function GuestQrPortal({ onShowFeedback, onWebhookCompleted, onOpenWorkspace }) {
  const [urlSourceMode, setUrlSourceMode] = useState('lan'); // 'lan' | 'tunnel' | 'origin'
  const [networkInfo, setNetworkInfo] = useState(null);
  const [tunnelUrl, setTunnelUrl] = useState(() => {
    try {
      return localStorage.getItem(TUNNEL_URL_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [qrScope, setQrScope] = useState('generic'); // 'generic' | 'room'
  const [qrRoomNumber, setQrRoomNumber] = useState('304');
  const [qrSvgString, setQrSvgString] = useState('');
  const [copiedUrl, setCopiedUrl] = useState(false);

  const [roomNumber, setRoomNumber] = useState('304');
  const [guestName, setGuestName] = useState('Carlos Mendoza');
  const [channel, setChannel] = useState('Portal QR Habitación');
  const [reviewText, setReviewText] = useState('');
  const [simulateMlFailure, setSimulateMlFailure] = useState(false);
  const [loading, setLoading] = useState(false);
  const [submissionResult, setSubmissionResult] = useState(null);

  useEffect(() => {
    let active = true;

    async function fetchNetwork() {
      try {
        const res = await fetch('/api/network-info');
        if (!res.ok) return;
        const data = await res.json();
        if (!active) return;
        setNetworkInfo(data);
        if (!data.recommended_lan_url) {
          setUrlSourceMode('origin');
        }
      } catch {
        if (active) setUrlSourceMode('origin');
      }
    }

    fetchNetwork();
    return () => {
      active = false;
    };
  }, []);

  const handleTunnelUrlChange = (value) => {
    setTunnelUrl(value);
    try {
      localStorage.setItem(TUNNEL_URL_STORAGE_KEY, value);
    } catch {
      // Ignora restricciones de almacenamiento privado
    }
  };

  const resolvedBaseUrl = useMemo(() => {
    if (urlSourceMode === 'tunnel') {
      const cleaned = tunnelUrl.trim().replace(/\/+$/, '');
      if (cleaned) return cleaned;
    }
    if (urlSourceMode === 'lan' && networkInfo?.recommended_lan_url) {
      return networkInfo.recommended_lan_url;
    }
    return window.location.origin;
  }, [urlSourceMode, tunnelUrl, networkInfo]);

  const qrTargetUrl = useMemo(() => {
    const params = new URLSearchParams({ portal: 'qr' });
    if (qrScope === 'room' && qrRoomNumber.trim()) {
      params.set('room', qrRoomNumber.trim());
    }
    return `${resolvedBaseUrl}/?${params.toString()}`;
  }, [resolvedBaseUrl, qrScope, qrRoomNumber]);

  useEffect(() => {
    let cancelled = false;

    async function generateQrSvg() {
      try {
        const svgMarkup = await QRCode.toString(qrTargetUrl, {
          type: 'svg',
          width: 240,
          margin: 2,
          errorCorrectionLevel: 'M',
          color: {
            dark: '#111827',
            light: '#FFFFFF',
          },
        });
        if (!cancelled) {
          setQrSvgString(svgMarkup);
        }
      } catch {
        if (!cancelled) {
          setQrSvgString('');
        }
      }
    }

    generateQrSvg();
    return () => {
      cancelled = true;
    };
  }, [qrTargetUrl]);

  const qrDataUri = useMemo(() => {
    if (!qrSvgString) return '';
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvgString)}`;
  }, [qrSvgString]);

  const handleCopyQrUrl = async () => {
    try {
      await navigator.clipboard.writeText(qrTargetUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      onShowFeedback?.({
        type: 'warning',
        title: 'Copia Manual',
        message: 'Copia directamente la URL mostrada bajo el QR.',
        details: qrTargetUrl,
      });
    }
  };

  const handleDownloadSvg = () => {
    if (!qrSvgString) return;
    const blob = new Blob([qrSvgString], { type: 'image/svg+xml;charset=utf-8' });
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const suffix = qrScope === 'room' && qrRoomNumber.trim() ? `hab_${qrRoomNumber.trim()}` : 'hotel_generico';
    link.href = blobUrl;
    link.setAttribute('download', `sentix_qr_${suffix}.svg`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(blobUrl);
  };

  const handlePrintCard = () => {
    window.print();
  };

  const handleLoadSample = (sampleKey) => {
    const sample = GUEST_SAMPLES[sampleKey];
    if (!sample) return;
    setRoomNumber(sample.room);
    setGuestName(sample.guest);
    setChannel(sample.channel);
    setReviewText(sample.text);
  };

  const handleSubmitWebhook = async (event) => {
    event.preventDefault();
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
          title: 'Reseña Ingresada · Pausa HITL Activada',
          message: `La reseña ${payload.inbox_item?.review_id} ingresó al Inbox y espera aprobación gerencial en Asistente Operativo.`,
        });
      } else {
        onShowFeedback?.({
          type: 'success',
          title: 'Reseña Procesada por el Agente',
          message: `Registro ${payload.inbox_item?.review_id} guardado y atendido automáticamente.`,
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
      {/* Columna izquierda: Configuración de destino QR + Tarjeta imprimible */}
      <div className="lg:col-span-6 space-y-6">
        <div className="no-print sx-surface-card rounded-xl p-6 space-y-4">
          <div className="border-b border-hairline pb-4">
            <h2 className="text-base font-semibold text-ink">
              Generador QR Imprimible y Escaneo Móvil
            </h2>
            <p className="text-xs text-ink-muted mt-1 leading-relaxed">
              Genera un código QR escaneable para teléfono apuntando por red Wi-Fi local o mediante URL pública de túnel (ngrok, Cloudflare o DevTunnel).
            </p>
          </div>

          <div className="space-y-2">
            <span className="text-xs font-semibold text-ink block">
              Destino de conexión para el teléfono
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {[
                { id: 'lan', label: 'Wi-Fi LAN', icon: Wifi },
                { id: 'tunnel', label: 'Túnel / ngrok', icon: Globe },
                { id: 'origin', label: 'Navegador actual', icon: ExternalLink },
              ].map((opt) => {
                const Icon = opt.icon;
                const active = urlSourceMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setUrlSourceMode(opt.id)}
                    className={`h-10 px-3 rounded-lg text-xs font-medium border transition-all flex items-center justify-center gap-1.5 sx-press ${
                      active
                        ? 'bg-brand-tint border-brand text-brand font-semibold'
                        : 'bg-canvas border-hairline text-ink-muted hover:text-ink hover:border-border-strong'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {urlSourceMode === 'tunnel' ? (
              <div className="pt-2 space-y-1 sx-view-enter">
                <label htmlFor="tunnel-url-input" className="text-xs font-medium text-ink-muted block">
                  URL pública del túnel (ej. https://mi-hotel.ngrok-free.app)
                </label>
                <input
                  id="tunnel-url-input"
                  type="url"
                  value={tunnelUrl}
                  onChange={(e) => handleTunnelUrlChange(e.target.value)}
                  placeholder="https://xxxx.ngrok-free.app"
                  className="w-full h-10 sx-input-field rounded-lg px-3 text-xs font-mono"
                />
              </div>
            ) : urlSourceMode === 'lan' ? (
              <div className="p-3 rounded-lg bg-subtle border border-hairline text-xs text-ink-muted space-y-1 sx-view-enter">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-ink">IP local detectada:</span>
                  <span className="font-mono font-semibold text-brand">
                    {networkInfo?.recommended_lan_url || 'No detectada (se usará host actual)'}
                  </span>
                </div>
                <p className="text-[11px] text-ink-muted">
                  Para que el celular conecte en tu mismo Wi-Fi, inicia el servidor con{' '}
                  <code className="font-mono font-semibold text-ink">.\start.ps1 -Lan</code>.
                </p>
              </div>
            ) : null}
          </div>

          <div className="space-y-2 pt-2">
            <span className="text-xs font-semibold text-ink block">
              Alcance del código QR
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setQrScope('generic')}
                className={`h-10 px-3 rounded-lg text-xs font-medium border transition-all text-left flex items-center justify-between sx-press ${
                  qrScope === 'generic'
                    ? 'bg-brand-tint border-brand text-brand font-semibold'
                    : 'bg-canvas border-hairline text-ink-muted hover:text-ink hover:border-border-strong'
                }`}
              >
                <span>QR genérico del hotel</span>
                <span className="text-[11px] opacity-85">Predeterminado</span>
              </button>

              <button
                type="button"
                onClick={() => setQrScope('room')}
                className={`h-10 px-3 rounded-lg text-xs font-medium border transition-all text-left flex items-center justify-between sx-press ${
                  qrScope === 'room'
                    ? 'bg-brand-tint border-brand text-brand font-semibold'
                    : 'bg-canvas border-hairline text-ink-muted hover:text-ink hover:border-border-strong'
                }`}
              >
                <span>QR fijo por habitación</span>
                <span className="text-[11px] font-mono opacity-85">?room=...</span>
              </button>
            </div>

            {qrScope === 'room' && (
              <div className="pt-2 flex items-center gap-2 sx-view-enter">
                <label htmlFor="qr-room-input" className="text-xs font-medium text-ink whitespace-nowrap">
                  Habitación del cartel:
                </label>
                <input
                  id="qr-room-input"
                  type="text"
                  value={qrRoomNumber}
                  onChange={(e) => setQrRoomNumber(e.target.value)}
                  maxLength={32}
                  placeholder="Ej. 304"
                  className="h-10 w-32 sx-input-field rounded-lg px-3 text-xs font-mono"
                />
              </div>
            )}
          </div>
        </div>

        {/* Tarjeta Imprimible (aislada al pulsar Imprimir) */}
        <div className="print-only-sheet sx-surface-card rounded-xl p-6 text-center space-y-4">
          <div className="flex items-center justify-center gap-2">
            <Hotel className="w-5 h-5 text-brand" />
            <span className="text-sm font-semibold tracking-tight text-ink">
              Sentix Grand Hotel
            </span>
          </div>

          <div className="space-y-1">
            <h3 className="text-base font-semibold text-ink">
              Tu opinión mejora cada detalle de tu estadía
            </h3>
            <p className="text-xs text-ink-muted">
              {qrScope === 'room' && qrRoomNumber.trim()
                ? `Habitación ${qrRoomNumber.trim()} · Escanea con la cámara de tu teléfono`
                : 'Escanea este código e indica tu número de habitación'}
            </p>
          </div>

          <div
            key={qrTargetUrl}
            className="sx-qr-reveal inline-flex items-center justify-center p-4 bg-white border border-border-strong rounded-xl shadow-sm"
          >
            {qrDataUri ? (
              <img
                src={qrDataUri}
                alt={`Código QR para ${qrTargetUrl}`}
                className="w-48 h-48 block"
              />
            ) : (
              <div className="w-48 h-48 flex items-center justify-center text-xs text-ink-muted">
                Generando QR...
              </div>
            )}
          </div>

          <div className="space-y-1">
            <p className="text-xs font-mono text-ink-muted break-all px-2">
              {qrTargetUrl}
            </p>
            {qrScope === 'generic' && (
              <p className="text-xs text-ink-muted hidden print:block pt-2">
                Habitación: ______________________
              </p>
            )}
          </div>

          <div className="no-print pt-3 border-t border-hairline grid grid-cols-2 sm:grid-cols-4 gap-2">
            <button
              type="button"
              onClick={handlePrintCard}
              className="h-10 px-3 rounded-lg sx-btn-primary text-xs font-medium flex items-center justify-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Imprimir</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadSvg}
              className="h-10 px-3 rounded-lg sx-btn-secondary text-xs font-medium flex items-center justify-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>SVG</span>
            </button>

            <button
              type="button"
              onClick={handleCopyQrUrl}
              className={`h-10 px-3 rounded-lg text-xs font-medium border transition-colors flex items-center justify-center gap-1.5 sx-press ${
                copiedUrl
                  ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#14532D]'
                  : 'sx-btn-secondary'
              }`}
            >
              {copiedUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedUrl ? 'Copiado' : 'Copiar'}</span>
            </button>

            <a
              href={qrTargetUrl}
              target="_blank"
              rel="noreferrer"
              className="h-10 px-3 rounded-lg sx-btn-secondary text-xs font-medium flex items-center justify-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Probar</span>
            </a>
          </div>
        </div>
      </div>

      {/* Columna derecha: Simulador directo + acuse en tiempo real */}
      <div className="no-print lg:col-span-6 space-y-6">
        <form
          onSubmit={handleSubmitWebhook}
          className="sx-surface-card p-6 rounded-xl space-y-4"
        >
          <div className="flex items-start justify-between gap-4 border-b border-hairline pb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-brand-tint text-brand border border-brand-border flex items-center justify-center flex-shrink-0">
                <QrCode className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-ink">
                  Simulador Rápido de Recepción QR
                </h2>
                <p className="text-xs text-ink-muted">
                  Envía reseñas directamente al webhook{' '}
                  <code className="font-mono font-semibold text-ink">/api/webhooks/review</code> sin cambiar de dispositivo
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1">
              <label htmlFor="sim-room" className="text-xs font-medium text-ink flex items-center gap-1.5">
                <BedDouble className="w-3.5 h-3.5 text-ink-muted" />
                <span>Habitación</span>
              </label>
              <input
                id="sim-room"
                type="text"
                value={roomNumber}
                onChange={(e) => setRoomNumber(e.target.value)}
                maxLength={32}
                className="w-full h-10 sx-input-field rounded-lg px-3 text-xs"
                placeholder="Ej. 304"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="sim-guest" className="text-xs font-medium text-ink flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-ink-muted" />
                <span>Huésped</span>
              </label>
              <input
                id="sim-guest"
                type="text"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                maxLength={80}
                className="w-full h-10 sx-input-field rounded-lg px-3 text-xs"
                placeholder="Nombre"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="sim-channel" className="text-xs font-medium text-ink flex items-center gap-1.5">
                <Radio className="w-3.5 h-3.5 text-ink-muted" />
                <span>Canal</span>
              </label>
              <select
                id="sim-channel"
                value={channel}
                onChange={(e) => setChannel(e.target.value)}
                className="w-full h-10 sx-input-field rounded-lg px-3 text-xs"
              >
                <option value="Portal QR Habitación">Portal QR Habitación</option>
                <option value="Correo Post-Estadía">Correo Post-Estadía</option>
                <option value="Booking.com Webhook">Booking.com Webhook</option>
                <option value="Google Maps Sync">Google Maps Sync</option>
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label htmlFor="sim-review" className="text-xs font-medium text-ink">
                Experiencia del huésped
              </label>
              <span className="text-xs font-mono text-ink-muted tabular-nums">
                {reviewText.trim() ? reviewText.trim().split(/\s+/).length : 0} palabras
              </span>
            </div>
            <textarea
              id="sim-review"
              rows={3}
              value={reviewText}
              onChange={(e) => setReviewText(e.target.value)}
              placeholder="Describe limpieza, atención, instalaciones o solicitud..."
              className="w-full sx-input-field rounded-lg p-3 text-sm resize-none leading-relaxed"
            />
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-ink-muted">Muestras rápidas:</p>
            <div className="flex flex-wrap gap-2 text-xs">
              <button
                type="button"
                onClick={() => handleLoadSample('positive')}
                className="h-8 px-3 rounded-lg sx-btn-secondary flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-[#14532D]" />
                <span>Caso 1 · Reseña Positiva</span>
              </button>
              <button
                type="button"
                onClick={() => handleLoadSample('severeComplaint')}
                className="h-8 px-3 rounded-lg sx-btn-secondary flex items-center gap-1.5"
              >
                <AlertTriangle className="w-3.5 h-3.5 text-[#7F1D1D]" />
                <span>Caso 2A · Queja + Bono USD 50</span>
              </button>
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
              type="submit"
              disabled={loading}
              className="h-10 px-4 sx-btn-primary font-medium text-xs rounded-lg flex items-center gap-2 disabled:opacity-50"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Procesando...</span>
                </>
              ) : (
                <>
                  <Send className="w-3.5 h-3.5" />
                  <span>Enviar al Agente</span>
                </>
              )}
            </button>
          </div>
        </form>

        {submissionResult && (
          <div className="sx-surface-card p-6 rounded-xl space-y-4 sx-view-enter">
            <div className="flex items-center justify-between border-b border-hairline pb-4">
              <h3 className="text-sm font-semibold text-ink">
                Respuesta del Agente Operativo
              </h3>
              {inboxItem && (
                <span className="text-xs font-mono px-2 py-0.5 rounded bg-subtle text-ink border border-hairline">
                  {inboxItem.review_id} · Hab. {inboxItem.room_number}
                </span>
              )}
            </div>

            {agentResult && (
              <div className="space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2 text-xs">
                  <span
                    className={`px-2.5 py-1 rounded-md font-semibold border ${
                      agentResult.status === 'esperando_aprobacion'
                        ? 'bg-[#FFFBEB] border-[#FCD34D] text-[#78350F]'
                        : agentResult.status === 'error'
                        ? 'bg-[#FEF2F2] border-[#FCA5A5] text-[#7F1D1D]'
                        : 'bg-[#ECFDF5] border-[#A7F3D0] text-[#14532D]'
                    }`}
                  >
                    Estado: {agentResult.status}
                  </span>
                  <span className="font-mono text-ink-muted">
                    Ruta: {agentResult.route}
                  </span>
                </div>

                {agentResult.ml_classification && (
                  <div className="p-3 rounded-lg bg-canvas border border-hairline flex items-center justify-between text-xs">
                    <span className="text-ink-muted font-medium">Modelo ML 1er Parcial</span>
                    <span className="font-mono font-semibold text-ink tabular-nums">
                      {agentResult.ml_classification.sentiment_label} (
                      {(agentResult.ml_classification.confidence * 100).toFixed(1)}%)
                    </span>
                  </div>
                )}

                {agentResult.created_ticket && (
                  <div className="p-3 rounded-lg bg-canvas border border-hairline flex items-center justify-between text-xs">
                    <span className="text-ink-muted font-medium">Ticket Creado</span>
                    <span className="font-mono font-semibold text-ink">
                      {agentResult.created_ticket.ticket_id} · {agentResult.created_ticket.area} (
                      {agentResult.created_ticket.priority})
                    </span>
                  </div>
                )}

                <div className="p-4 rounded-lg bg-canvas border border-hairline text-xs text-ink leading-relaxed whitespace-pre-line">
                  {agentResult.response_text}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => onOpenWorkspace?.(agentResult)}
              className="w-full h-10 px-4 sx-btn-secondary rounded-lg text-xs font-medium flex items-center justify-center gap-2"
            >
              <span>Abrir Traza y Aprobación en Asistente Operativo</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
