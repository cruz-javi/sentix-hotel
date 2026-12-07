import React from 'react';
import { Layers, ArrowDown, CheckCircle2, ShieldCheck, Cpu, Filter, Type } from 'lucide-react';

const DEFAULT_NEGATION_WORDS = ['no', 'nunca', 'jamas', 'tampoco', 'sin', 'nada', 'nadie'];

export default function NlpPipelineView({ nlpSteps, loading, config }) {
  if (loading) {
    return (
      <div className="bg-surface border border-hairline p-8 rounded-xl text-center py-12 space-y-2">
        <Cpu className="w-7 h-7 animate-spin text-brand mx-auto" />
        <h3 className="text-sm font-semibold text-ink">Procesando fases del pipeline de PLN</h3>
        <p className="text-xs text-ink-muted">Normalizando, tokenizando y aplicando transformaciones morfológicas.</p>
      </div>
    );
  }

  if (!nlpSteps) {
    return (
      <div className="bg-surface border border-hairline p-8 rounded-xl text-center py-12 space-y-2">
        <Layers className="w-8 h-8 opacity-40 mx-auto text-ink-faint" />
        <h3 className="text-sm font-semibold text-ink">Sin datos de PLN disponibles</h3>
        <p className="text-xs text-ink-muted max-w-sm mx-auto leading-relaxed">
          Analiza una reseña en el Clasificador en Vivo para visualizar cada fase del preprocesamiento.
        </p>
      </div>
    );
  }

  const negationWords = new Set(
    (config?.negation_words || DEFAULT_NEGATION_WORDS).map((word) => word.toLowerCase())
  );
  const activeMorphologyTokens =
    nlpSteps.active_morphology === 'stemming' ? nlpSteps.stemmed_tokens : nlpSteps.lemmatized_tokens;
  const ngramRange = config?.ngram_range || [1, 2];
  const ngramLabel = `${ngramRange[0]}-gramas${ngramRange[1] > 1 ? ` + ${ngramRange[1]}-gramas` : ''}`;

  return (
    <div className="sx-surface-card p-6 rounded-xl space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2 border-b border-hairline pb-4">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-brand-tint text-brand border border-brand-border flex items-center justify-center">
            <Layers className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-ink">Pipeline de Procesamiento de Lenguaje Natural</h2>
            <p className="text-xs text-ink-muted">
              Desglose secuencial del texto previo a la vectorización numérica
            </p>
          </div>
        </div>
        <span className="text-xs px-3 py-1 rounded-md bg-subtle text-ink border border-hairline font-mono">
          Morfología: {nlpSteps.active_morphology}
        </span>
      </div>

      <div className="space-y-4">
        <div className="p-4 rounded-lg bg-canvas border border-hairline space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-ink flex items-center gap-1.5">
              <Type className="w-3.5 h-3.5 text-brand" /> Fase 1: Normalización de Caracteres
            </span>
            <span className="text-xs text-ink-faint">Minúsculas y limpieza de ruido</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="p-3 rounded-lg bg-surface border border-hairline">
              <span className="text-[11px] text-ink-muted block mb-1 font-medium">Texto Original</span>
              <p className="text-ink break-words">{nlpSteps.original_text}</p>
            </div>
            <div className="p-3 rounded-lg bg-surface border border-hairline">
              <span className="text-[11px] text-brand block mb-1 font-medium">Texto Normalizado</span>
              <p className="text-ink break-words">{nlpSteps.normalized_text}</p>
            </div>
          </div>
        </div>

        <div className="flex justify-center">
          <ArrowDown className="w-3.5 h-3.5 text-ink-faint" />
        </div>

        <div className="p-4 rounded-lg bg-canvas border border-hairline space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-ink flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5 text-brand" /> Fase 2: Tokenización Léxica
            </span>
            <span className="text-xs text-ink-muted">
              Tokens: <strong className="text-ink font-mono tabular-nums">{nlpSteps.tokens.length}</strong>
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto p-3 rounded-lg bg-surface border border-hairline">
            {nlpSteps.tokens.map((token, idx) => (
              <span
                key={idx}
                className="text-xs font-mono px-2 py-0.5 rounded bg-subtle text-ink border border-hairline"
              >
                {token}
              </span>
            ))}
          </div>
        </div>

        <div className="flex justify-center">
          <ArrowDown className="w-3.5 h-3.5 text-ink-faint" />
        </div>

        <div className="p-4 rounded-lg bg-canvas border border-hairline space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-ink flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-brand" /> Fase 3: Stop Words y Negaciones
            </span>
            <span className="text-xs text-ink-muted">
              Filtrados: <strong className="text-ink font-mono tabular-nums">{nlpSteps.tokens_no_stopwords.length}</strong>
            </span>
          </div>
          <div className="p-3 rounded-lg bg-surface border border-hairline text-xs text-ink-muted flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-[#92400E] flex-shrink-0 mt-0.5" />
            <p>
              Se eliminan palabras funcionales vacías reteniendo términos de negación crítica para preservar la polaridad real.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto p-3 rounded-lg bg-surface border border-hairline">
            {nlpSteps.tokens_no_stopwords.map((token, idx) => {
              const isNegation = negationWords.has(token.toLowerCase());
              return (
                <span
                  key={idx}
                  className={`text-xs font-mono px-2 py-0.5 rounded border ${
                    isNegation
                      ? 'bg-[#FFFBEB] text-[#92400E] border-[#FDE68A] font-semibold'
                      : 'bg-subtle text-ink border-hairline'
                  }`}
                >
                  {isNegation ? `[NEG] ${token}` : token}
                </span>
              );
            })}
          </div>
        </div>

        <div className="flex justify-center">
          <ArrowDown className="w-3.5 h-3.5 text-ink-faint" />
        </div>

        <div className="p-4 rounded-lg bg-canvas border border-hairline space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-ink flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-brand" /> Fase 4: Morfología y TF-IDF ({ngramLabel})
            </span>
          </div>
          <div className="p-3 rounded-lg bg-surface border border-hairline font-mono text-xs space-y-2">
            <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
              {activeMorphologyTokens.map((token, idx) => (
                <span
                  key={idx}
                  className="px-2 py-0.5 rounded bg-subtle text-ink border border-hairline"
                >
                  {token}
                </span>
              ))}
            </div>
            <p className="text-brand bg-brand-tint p-3 rounded-lg border border-brand-border break-words">
              "{nlpSteps.final_processed_text}"
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
