import React from 'react';
import { Send, Loader2, FileEdit, CheckCircle2, XCircle, ShieldAlert, SplitSquareVertical } from 'lucide-react';

const EXAMPLES = {
  pos: 'El hotel superó todas nuestras expectativas, las habitaciones muy amplias y el personal muy atento y educado.',
  neg: 'Pésima atención en recepción, la habitación olía a humedad, no nos cambiaron las sábanas y no volvería jamás.',
  negation: 'El servicio no fue bueno, la comida no tenía sabor y definitivamente no lo recomiendo.',
  mixed: 'Las instalaciones y la piscina son hermosas, aunque el wifi no funcionaba bien en la habitación.',
};

export default function ReviewInput({ text, setText, onAnalyze, loading, config }) {
  const handleKeyDown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      onAnalyze();
    }
  };

  const maxTextLength = config?.max_text_length ?? 5000;
  const minWordCount = config?.min_word_count ?? 3;
  const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0;
  const isTooShort = wordCount > 0 && wordCount < minWordCount;

  return (
    <div className="sx-surface-card p-6 rounded-xl space-y-4">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor="review-textarea" className="text-sm font-semibold text-ink flex items-center gap-2">
          <FileEdit className="w-4 h-4 text-brand" />
          <span>Ingreso de Reseña Hotelera</span>
        </label>
        <span className={`text-xs font-mono tabular-nums ${isTooShort ? 'text-[#78350F] font-semibold' : 'text-ink-muted'}`}>
          {text.length}/{maxTextLength} caracteres · {wordCount} palabras
        </span>
      </div>

      <textarea
        id="review-textarea"
        rows={4}
        value={text}
        maxLength={maxTextLength}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Ejemplo: Las instalaciones del hotel superaron nuestras expectativas, la habitación amplia y el personal muy atento..."
        className="w-full sx-input-field rounded-lg p-3 text-sm resize-none leading-relaxed"
      />

      {isTooShort && (
        <p className="text-xs text-[#92400E]">
          Se requieren al menos {minWordCount} palabras para clasificar la reseña.
        </p>
      )}

      <div className="space-y-2">
        <p className="text-xs font-medium text-ink-muted">Casos de prueba del clasificador:</p>
        <div className="flex flex-wrap gap-2 text-xs">
          <button
            type="button"
            onClick={() => setText(EXAMPLES.pos)}
            className="h-8 px-3 rounded-lg bg-canvas hover:bg-subtle text-ink border border-hairline transition-colors flex items-center gap-1.5"
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-[#166534]" />
            <span>Favorable (Positiva)</span>
          </button>
          <button
            type="button"
            onClick={() => setText(EXAMPLES.neg)}
            className="h-8 px-3 rounded-lg bg-canvas hover:bg-subtle text-ink border border-hairline transition-colors flex items-center gap-1.5"
          >
            <XCircle className="w-3.5 h-3.5 text-[#991B1B]" />
            <span>Desfavorable (Negativa)</span>
          </button>
          <button
            type="button"
            onClick={() => setText(EXAMPLES.negation)}
            className="h-8 px-3 rounded-lg bg-canvas hover:bg-subtle text-ink border border-hairline transition-colors flex items-center gap-1.5"
          >
            <ShieldAlert className="w-3.5 h-3.5 text-brand" />
            <span>Con Negaciones</span>
          </button>
          <button
            type="button"
            onClick={() => setText(EXAMPLES.mixed)}
            className="h-8 px-3 rounded-lg bg-canvas hover:bg-subtle text-ink border border-hairline transition-colors flex items-center gap-1.5"
          >
            <SplitSquareVertical className="w-3.5 h-3.5 text-[#92400E]" />
            <span>Polaridad Mixta</span>
          </button>
        </div>
      </div>

      <div className="pt-2 border-t border-hairline flex items-center justify-between gap-4">
        <p className="text-xs text-ink-faint hidden sm:block">
          Presiona <kbd className="px-1.5 py-0.5 rounded bg-subtle text-ink border border-hairline font-mono text-[11px]">Ctrl</kbd> + <kbd className="px-1.5 py-0.5 rounded bg-subtle text-ink border border-hairline font-mono text-[11px]">Enter</kbd>
        </p>
        <button
          type="button"
          onClick={onAnalyze}
          disabled={loading || isTooShort}
          className="h-10 w-full sm:w-auto px-4 sx-btn-primary font-medium text-xs rounded-lg flex items-center justify-center gap-2 disabled:opacity-50"
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Procesando...</span>
            </>
          ) : (
            <>
              <Send className="w-3.5 h-3.5" />
              <span>Analizar Sentimiento</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
