import React, { useEffect, useRef } from 'react';
import { AlertCircle, CheckCircle2, AlertTriangle, Info, X } from 'lucide-react';

export default function FeedbackModal({ isOpen, onClose, type = 'info', title, message, details }) {
  const dialogRef = useRef(null);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    if (isOpen) {
      window.addEventListener('keydown', handleKeyDown);
      dialogRef.current?.focus();
    }
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const typeConfig = {
    error: {
      icon: <AlertCircle className="w-5 h-5 text-[#7F1D1D]" />,
      iconBoxClass: 'bg-[#FEF2F2] border-[#FCA5A5]',
      buttonStyle: { backgroundColor: '#991B1B', color: '#FFFFFF' },
    },
    warning: {
      icon: <AlertTriangle className="w-5 h-5 text-[#78350F]" />,
      iconBoxClass: 'bg-[#FFFBEB] border-[#FCD34D]',
      buttonStyle: { backgroundColor: '#92400E', color: '#FFFFFF' },
    },
    success: {
      icon: <CheckCircle2 className="w-5 h-5 text-[#14532D]" />,
      iconBoxClass: 'bg-[#ECFDF5] border-[#A7F3D0]',
      buttonStyle: null,
    },
    info: {
      icon: <Info className="w-5 h-5 text-brand" />,
      iconBoxClass: 'bg-brand-tint border-brand-border',
      buttonStyle: null,
    },
  };

  const current = typeConfig[type] || typeConfig.info;

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#111827]/45 backdrop-blur-[2px] transition-opacity"
      role="dialog"
      aria-modal="true"
      aria-labelledby="feedback-modal-title"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="w-full max-w-md sx-surface-card rounded-xl p-6 space-y-4 relative focus:outline-none sx-qr-reveal"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 p-2 rounded-lg text-ink-muted hover:text-ink hover:bg-subtle transition-colors"
          aria-label="Cerrar ventana"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-start gap-4">
          <div className={`p-2 rounded-lg border flex-shrink-0 ${current.iconBoxClass}`}>
            {current.icon}
          </div>
          <div className="space-y-1 pr-6">
            <h3 id="feedback-modal-title" className="text-sm font-semibold text-ink tracking-tight">
              {title}
            </h3>
            <p className="text-xs text-ink-muted leading-relaxed">
              {message}
            </p>
          </div>
        </div>

        {details && (
          <div className="p-4 rounded-lg bg-subtle border border-hairline text-xs font-mono text-ink max-h-32 overflow-y-auto break-all">
            {details}
          </div>
        )}

        <div className="pt-2 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            style={current.buttonStyle || undefined}
            className={`h-10 px-4 rounded-lg text-xs font-medium sx-press ${
              current.buttonStyle ? 'hover:opacity-90 transition-opacity' : 'sx-btn-primary'
            }`}
          >
            Aceptar
          </button>
        </div>
      </div>
    </div>
  );
}
