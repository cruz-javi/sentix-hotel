import React, { useEffect, useState } from 'react';
import { Bot, QrCode, FlaskConical, Hotel } from 'lucide-react';

const THEME_OPTIONS = [
  { id: 'botanical', label: 'Botánico Pizarra', swatch: '#16423C' },
  { id: 'coastal', label: 'Marino Ejecutivo', swatch: '#1B365D' },
  { id: 'charcoal', label: 'Grafito Editorial', swatch: '#18181B' },
];

export default function Navbar({
  activeView,
  onSelectView,
  pendingHitlCount = 0,
  activeTheme = 'botanical',
  onChangeTheme,
}) {
  const [apiStatus, setApiStatus] = useState('checking'); // 'healthy' | 'error' | 'checking'

  useEffect(() => {
    let active = true;

    async function checkHealth() {
      try {
        const res = await fetch('/api/health');
        const data = await res.json();
        if (!active) return;
        setApiStatus(data.status === 'healthy' && data.model_loaded ? 'healthy' : 'error');
      } catch {
        if (active) setApiStatus('error');
      }
    }

    checkHealth();
    const interval = setInterval(checkHealth, 12000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, []);

  const primaryTabs = [
    {
      id: 'agent',
      label: 'Asistente Operativo',
      icon: Bot,
      badge: pendingHitlCount > 0 ? pendingHitlCount : null,
    },
    {
      id: 'qr-portal',
      label: 'Portal Huésped y QR',
      icon: QrCode,
      badge: null,
    },
  ];

  return (
    <header className="no-print sticky top-0 z-40 sx-header">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2.5 lg:py-0 lg:min-h-[64px] flex flex-wrap items-center justify-between gap-3">
        {/* Identidad del hotel con eslogan breve */}
        <div className="flex items-center gap-3 shrink-0">
          <div className="w-10 h-10 rounded-lg sx-btn-primary flex items-center justify-center flex-shrink-0">
            <Hotel className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base font-semibold tracking-tight text-ink leading-tight">
              Sentix-Hotel Ops
            </h1>
            <p className="text-xs text-ink-muted leading-tight">
              Calidad y Atención Hotelera
            </p>
          </div>
        </div>

        {/* Estado y selector de paleta (ordenado arriba a la derecha sin empujar la navegación) */}
        <div className="flex items-center gap-2 lg:order-3 shrink-0">
          {onChangeTheme && (
            <div
              role="group"
              aria-label="Selector de paleta de colores"
              className="h-8 px-2.5 rounded-lg bg-canvas border border-hairline flex items-center gap-1.5"
            >
              <span className="text-[11px] font-medium text-ink-muted hidden sm:inline pr-0.5">
                Paleta
              </span>
              {THEME_OPTIONS.map((opt) => {
                const selected = activeTheme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    title={opt.label}
                    aria-label={`Paleta ${opt.label}`}
                    aria-pressed={selected}
                    onClick={() => onChangeTheme(opt.id)}
                    className={`w-4 h-4 rounded-full transition-transform ${
                      selected
                        ? 'ring-2 ring-offset-1 ring-ink scale-110'
                        : 'opacity-75 hover:opacity-100 hover:scale-105'
                    }`}
                    style={{ backgroundColor: opt.swatch }}
                  />
                );
              })}
            </div>
          )}

          <div
            className={`h-8 px-2.5 sm:px-3 rounded-lg text-xs font-medium border flex items-center gap-2 transition-colors ${
              apiStatus === 'healthy'
                ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#14532D]'
                : apiStatus === 'checking'
                ? 'bg-subtle border-hairline text-ink-muted'
                : 'bg-[#FEF2F2] border-[#FCA5A5] text-[#7F1D1D]'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full flex-shrink-0 ${
                apiStatus === 'healthy'
                  ? 'bg-[#15803D] sx-live-dot'
                  : apiStatus === 'checking'
                  ? 'bg-[#52525B]'
                  : 'bg-[#991B1B]'
              }`}
            />
            <span className="whitespace-nowrap">
              {apiStatus === 'healthy'
                ? 'API activa'
                : apiStatus === 'checking'
                ? 'Conectando...'
                : 'Sin conexión'}
            </span>
          </div>
        </div>

        {/* Navegación sin scroll horizontal ni recortes */}
        <nav
          aria-label="Navegación principal"
          className="w-full lg:w-auto lg:order-2 flex flex-wrap items-center gap-2"
        >
          {primaryTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeView === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectView(tab.id)}
                className={`h-10 px-3.5 rounded-lg text-xs font-medium flex items-center gap-2 whitespace-nowrap sx-press ${
                  isActive
                    ? 'sx-btn-primary'
                    : 'bg-surface text-ink-muted border border-transparent hover:bg-subtle hover:text-ink hover:border-hairline transition-colors'
                }`}
              >
                <Icon className="w-4 h-4 flex-shrink-0" />
                <span>{tab.label}</span>
                {tab.badge !== null && (
                  <span
                    className={`px-1.5 py-0.5 rounded text-[11px] font-mono font-semibold tabular-nums ${
                      isActive
                        ? 'bg-white/20 text-white'
                        : 'bg-[#FFFBEB] text-[#78350F] border border-[#FCD34D]'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}

          <div className="h-5 w-px bg-hairline hidden sm:block" />

          <button
            type="button"
            onClick={() => onSelectView('ml-lab')}
            className={`h-10 px-3 rounded-lg text-xs font-medium transition-colors flex items-center gap-2 whitespace-nowrap border sx-press ${
              activeView === 'ml-lab'
                ? 'bg-subtle text-ink border-border-strong font-semibold'
                : 'bg-surface text-ink-muted border-transparent hover:bg-subtle hover:text-ink hover:border-hairline'
            }`}
          >
            <FlaskConical className="w-3.5 h-3.5 flex-shrink-0" />
            <span>Laboratorio ML</span>
          </button>
        </nav>
      </div>
    </header>
  );
}
