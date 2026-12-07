import React, { useEffect, useState } from 'react';
import { Bot, QrCode, FlaskConical, ExternalLink, Hotel } from 'lucide-react';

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
    <header className="no-print sticky top-0 z-40 bg-surface border-b border-hairline shadow-[0_1px_2px_rgba(17,24,39,0.04)]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
        {/* Identidad del producto */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-lg sx-btn-primary flex items-center justify-center flex-shrink-0">
            <Hotel className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base font-semibold tracking-tight text-ink truncate">
              Sentix-Hotel Ops
            </h1>
            <p className="text-xs text-ink-muted hidden md:block truncate">
              Agente operativo de calidad y recuperación hotelera
            </p>
          </div>
        </div>

        {/* Navegación principal */}
        <nav
          aria-label="Navegación principal"
          className="flex items-center gap-2 overflow-x-auto"
        >
          {primaryTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeView === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectView(tab.id)}
                className={`h-10 px-4 rounded-lg text-xs font-medium flex items-center gap-2 whitespace-nowrap sx-press ${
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

          <div className="h-6 w-px bg-hairline mx-1 hidden sm:block" />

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
            <span>Laboratorio ML (Fase 1)</span>
          </button>
        </nav>

        {/* Controles derechos: selector de tema centralizado + estado API + Docs */}
        <div className="hidden lg:flex items-center gap-2 flex-shrink-0">
          {onChangeTheme && (
            <div
              role="group"
              aria-label="Selector de paleta de colores"
              className="h-8 px-2 rounded-lg bg-canvas border border-hairline flex items-center gap-1.5"
            >
              <span className="text-[11px] font-medium text-ink-muted pr-1">Paleta</span>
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
                        : 'opacity-70 hover:opacity-100 hover:scale-105'
                    }`}
                    style={{ backgroundColor: opt.swatch }}
                  />
                );
              })}
            </div>
          )}

          <div
            className={`h-8 px-3 rounded-lg text-xs font-medium border flex items-center gap-2 transition-colors ${
              apiStatus === 'healthy'
                ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#14532D]'
                : apiStatus === 'checking'
                ? 'bg-subtle border-hairline text-ink-muted'
                : 'bg-[#FEF2F2] border-[#FCA5A5] text-[#7F1D1D]'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                apiStatus === 'healthy'
                  ? 'bg-[#15803D] sx-live-dot'
                  : apiStatus === 'checking'
                  ? 'bg-[#52525B]'
                  : 'bg-[#991B1B]'
              }`}
            />
            <span>
              {apiStatus === 'healthy'
                ? 'API activa'
                : apiStatus === 'checking'
                ? 'Conectando...'
                : 'Sin conexión'}
            </span>
          </div>

          <a
            href="/docs"
            target="_blank"
            rel="noreferrer"
            className="h-8 px-3 rounded-lg sx-btn-secondary text-xs font-medium flex items-center gap-1.5 sx-press"
          >
            <span>API Docs</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>
    </header>
  );
}
