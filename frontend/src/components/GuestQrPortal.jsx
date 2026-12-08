import React, { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import {
  QrCode,
  Printer,
  Copy,
  Check,
  ExternalLink,
  Download,
  Wifi,
  Globe,
  Hotel,
  ArrowRight,
} from "lucide-react";

export default function GuestQrPortal({ onShowFeedback, onOpenWorkspace }) {
  const [urlSourceMode, setUrlSourceMode] = useState("lan"); // 'lan' | 'custom'
  const [networkInfo, setNetworkInfo] = useState(null);
  const [customBaseUrl, setCustomBaseUrl] = useState(
    () => window.location.origin,
  );
  const [qrScope, setQrScope] = useState("generic"); // 'generic' | 'room'
  const [qrRoomNumber, setQrRoomNumber] = useState("304");
  const [qrSvgString, setQrSvgString] = useState("");
  const [copiedUrl, setCopiedUrl] = useState(false);

  useEffect(() => {
    let active = true;

    async function fetchNetwork() {
      try {
        const res = await fetch("/api/network-info");
        if (!res.ok) return;
        const data = await res.json();
        if (!active) return;
        setNetworkInfo(data);
        if (!data.recommended_lan_url) {
          setUrlSourceMode("custom");
        }
      } catch {
        if (active) setUrlSourceMode("custom");
      }
    }

    fetchNetwork();
    return () => {
      active = false;
    };
  }, []);

  const resolvedBaseUrl = useMemo(() => {
    if (urlSourceMode === "lan" && networkInfo?.recommended_lan_url) {
      return networkInfo.recommended_lan_url;
    }
    const cleaned = customBaseUrl.trim().replace(/\/+$/, "");
    return cleaned || window.location.origin;
  }, [urlSourceMode, customBaseUrl, networkInfo]);

  const qrTargetUrl = useMemo(() => {
    const params = new URLSearchParams({ portal: "qr" });
    if (qrScope === "room" && qrRoomNumber.trim()) {
      params.set("room", qrRoomNumber.trim());
    }
    return `${resolvedBaseUrl}/?${params.toString()}`;
  }, [resolvedBaseUrl, qrScope, qrRoomNumber]);

  useEffect(() => {
    let cancelled = false;

    async function generateQrSvg() {
      try {
        const svgMarkup = await QRCode.toString(qrTargetUrl, {
          type: "svg",
          width: 240,
          margin: 2,
          errorCorrectionLevel: "M",
          color: {
            dark: "#111827",
            light: "#FFFFFF",
          },
        });
        if (!cancelled) {
          setQrSvgString(svgMarkup);
        }
      } catch {
        if (!cancelled) {
          setQrSvgString("");
        }
      }
    }

    generateQrSvg();
    return () => {
      cancelled = true;
    };
  }, [qrTargetUrl]);

  const qrDataUri = useMemo(() => {
    if (!qrSvgString) return "";
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvgString)}`;
  }, [qrSvgString]);

  const handleCopyQrUrl = async () => {
    try {
      await navigator.clipboard.writeText(qrTargetUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      onShowFeedback?.({
        type: "warning",
        title: "Copia Manual",
        message: "Copia directamente la URL mostrada bajo el código QR.",
        details: qrTargetUrl,
      });
    }
  };

  const handleDownloadSvg = () => {
    if (!qrSvgString) return;
    const blob = new Blob([qrSvgString], {
      type: "image/svg+xml;charset=utf-8",
    });
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const suffix =
      qrScope === "room" && qrRoomNumber.trim()
        ? `hab_${qrRoomNumber.trim()}`
        : "hotel_generico";
    link.href = blobUrl;
    link.setAttribute("download", `sentix_qr_${suffix}.svg`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(blobUrl);
  };

  const handlePrintCard = () => {
    window.print();
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Columna izquierda: Configuración de QR imprimible y conexión móvil */}
      <div className="no-print lg:col-span-6 space-y-6">
        <div className="sx-surface-card rounded-xl p-6 space-y-4">
          <div className="flex items-start justify-between gap-4 border-b border-hairline pb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-brand-tint text-brand border border-brand-border flex items-center justify-center flex-shrink-0">
                <QrCode className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-ink">
                  Gestión de QR Imprimible y Escaneo Móvil
                </h2>
                <p className="text-xs text-ink-muted">
                  Configura el código QR para habitaciones o recepción y
                  pruébalo desde tu teléfono.
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <span className="text-xs font-semibold text-ink block">
              Conexión de destino
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setUrlSourceMode("lan")}
                className={`h-10 px-3 rounded-lg text-xs font-medium border transition-all flex items-center justify-center gap-2 sx-press ${
                  urlSourceMode === "lan"
                    ? "bg-brand-tint border-brand text-brand font-semibold"
                    : "bg-canvas border-hairline text-ink-muted hover:text-ink hover:border-border-strong"
                }`}
              >
                <Wifi className="w-3.5 h-3.5" />
                <span>Wi-Fi LAN (Teléfono)</span>
              </button>

              <button
                type="button"
                onClick={() => setUrlSourceMode("custom")}
                className={`h-10 px-3 rounded-lg text-xs font-medium border transition-all flex items-center justify-center gap-2 sx-press ${
                  urlSourceMode === "custom"
                    ? "bg-brand-tint border-brand text-brand font-semibold"
                    : "bg-canvas border-hairline text-ink-muted hover:text-ink hover:border-border-strong"
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                <span>Local / URL del servidor</span>
              </button>
            </div>

            {urlSourceMode === "lan" ? (
              <div className="p-3 rounded-lg bg-subtle border border-hairline text-xs text-ink-muted space-y-1 sx-view-enter">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="font-medium text-ink">
                    IP local detectada:
                  </span>
                  <span className="font-mono font-semibold text-brand">
                    {networkInfo?.recommended_lan_url ||
                      "No detectada (usa servidor actual)"}
                  </span>
                </div>
                <p className="text-[11px] text-ink-muted">
                  Inicia con{" "}
                  <code className="font-mono font-semibold text-ink">
                    .\start.ps1 -Lan
                  </code>{" "}
                  para recibir escaneos desde celulares en tu misma red Wi-Fi.
                </p>
              </div>
            ) : (
              <div className="pt-1 space-y-1 sx-view-enter">
                <label
                  htmlFor="custom-base-url"
                  className="text-xs font-medium text-ink-muted block"
                >
                  URL base del servidor
                </label>
                <input
                  id="custom-base-url"
                  type="url"
                  value={customBaseUrl}
                  onChange={(e) => setCustomBaseUrl(e.target.value)}
                  placeholder="http://127.0.0.1:8000"
                  className="w-full h-10 sx-input-field rounded-lg px-3 text-xs font-mono"
                />
              </div>
            )}
          </div>

          <div className="space-y-2 pt-2">
            <span className="text-xs font-semibold text-ink block">
              Alcance del código QR
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setQrScope("generic")}
                className={`h-10 px-3 rounded-lg text-xs font-medium border transition-all text-left flex items-center justify-between sx-press ${
                  qrScope === "generic"
                    ? "bg-brand-tint border-brand text-brand font-semibold"
                    : "bg-canvas border-hairline text-ink-muted hover:text-ink hover:border-border-strong"
                }`}
              >
                <span>QR genérico del hotel</span>
                <span className="text-[11px] opacity-85">Predeterminado</span>
              </button>

              <button
                type="button"
                onClick={() => setQrScope("room")}
                className={`h-10 px-3 rounded-lg text-xs font-medium border transition-all text-left flex items-center justify-between sx-press ${
                  qrScope === "room"
                    ? "bg-brand-tint border-brand text-brand font-semibold"
                    : "bg-canvas border-hairline text-ink-muted hover:text-ink hover:border-border-strong"
                }`}
              >
                <span>QR fijo por habitación</span>
                <span className="text-[11px] font-mono opacity-85">
                  ?room=...
                </span>
              </button>
            </div>

            {qrScope === "room" && (
              <div className="pt-2 flex items-center gap-2 sx-view-enter">
                <label
                  htmlFor="qr-room-input"
                  className="text-xs font-medium text-ink whitespace-nowrap"
                >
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

          <div className="p-4 rounded-lg bg-canvas border border-hairline space-y-2 text-xs text-ink-muted">
            {onOpenWorkspace && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => onOpenWorkspace()}
                  className="text-brand hover:underline font-semibold inline-flex items-center gap-1"
                >
                  <span>Ir al Asistente Operativo</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Columna derecha: Tarjeta Imprimible (aislada en @media print) */}
      <div className="lg:col-span-6">
        <div className="print-only-sheet sx-surface-card rounded-xl p-6 sm:p-8 text-center space-y-4">
          <div className="flex items-center justify-center gap-2">
            <Hotel className="w-5 h-5 text-brand" />
            <span className="text-sm font-semibold tracking-tight text-ink">
              Sentix Grand Hotel
            </span>
          </div>

          <div className="space-y-1">
            <h3 className="text-lg font-semibold text-ink">
              Califica tu estadía
            </h3>
            <p className="text-xs text-ink-muted">
              {qrScope === "room" && qrRoomNumber.trim()
                ? `Habitación ${qrRoomNumber.trim()} · Escanea con tu teléfono`
                : "Escanea e indica tu habitación"}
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
                className="w-52 h-52 block"
              />
            ) : (
              <div className="w-52 h-52 flex items-center justify-center text-xs text-ink-muted">
                Generando QR...
              </div>
            )}
          </div>

          <div className="space-y-1">
            <p className="text-xs font-mono text-ink-muted break-all px-2">
              {qrTargetUrl}
            </p>
            {qrScope === "generic" && (
              <p className="text-xs text-ink-muted hidden print:block pt-2">
                Habitación: ______________________
              </p>
            )}
          </div>

          <div className="no-print pt-4 border-t border-hairline grid grid-cols-2 sm:grid-cols-4 gap-2">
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
                  ? "bg-[#ECFDF5] border-[#A7F3D0] text-[#14532D]"
                  : "sx-btn-secondary"
              }`}
            >
              {copiedUrl ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedUrl ? "Copiado" : "Copiar"}</span>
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
    </div>
  );
}
