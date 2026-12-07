import React from 'react';
import { CheckCircle2, AlertTriangle, Scale, Target, Activity } from 'lucide-react';

export default function SentimentResult({ result, config, decisionThreshold }) {
  if (!result) {
    return (
      <div className="sx-surface-card h-full p-6 rounded-xl flex flex-col justify-center items-center text-center py-12 space-y-2">
        <Scale className="w-8 h-8 text-ink-faint opacity-50" />
        <h3 className="text-sm font-semibold text-ink">En espera de reseña</h3>
        <p className="text-xs text-ink-muted max-w-xs leading-relaxed">
          Ingresa un texto y selecciona "Analizar Sentimiento" para consultar el clasificador base.
        </p>
      </div>
    );
  }

  const isPositive = result.sentiment_class === 1;
  const pPos = (result.probability_positive * 100).toFixed(1);
  const pNeg = (result.probability_negative * 100).toFixed(1);
  const confidence = (result.confidence * 100).toFixed(1);
  const modelName = config?.model_name || 'LogisticRegression_Tfidf';
  const currentThreshold = decisionThreshold ?? config?.decision_threshold ?? 0.5;

  return (
    <div className="sx-surface-card h-full p-6 rounded-xl flex flex-col justify-between space-y-4 sx-view-enter">
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-ink-muted uppercase tracking-wider flex items-center gap-1.5">
            <Target className="w-4 h-4 text-brand" />
            <span>Resultado de Clasificación</span>
          </h3>
          <span className="text-xs font-mono px-2 py-0.5 rounded bg-subtle text-ink-muted border border-hairline">
            v{result.model_version}
          </span>
        </div>

        <div
          className={`flex items-center justify-between p-4 rounded-lg border ${
            isPositive
              ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
              : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
          }`}
        >
          <div className="flex items-center gap-3">
            {isPositive ? (
              <CheckCircle2 className="w-6 h-6 flex-shrink-0" />
            ) : (
              <AlertTriangle className="w-6 h-6 flex-shrink-0" />
            )}
            <div>
              <p className="text-[11px] opacity-80 font-medium uppercase tracking-wider">
                Sentimiento Predicho
              </p>
              <h4 className="text-2xl font-semibold tracking-tight">{result.sentiment_label}</h4>
            </div>
          </div>
          <div className="text-right">
            <span className="text-[11px] opacity-80 block uppercase">Confianza</span>
            <p className="text-xl font-semibold font-mono tabular-nums">{confidence}%</p>
          </div>
        </div>

        <div className="space-y-3 p-4 rounded-lg bg-canvas border border-hairline">
          <div className="space-y-1">
            <div className="flex justify-between text-xs font-medium">
              <span className="text-[#166534]">Probabilidad Positiva</span>
              <span className="text-ink font-mono tabular-nums">{pPos}%</span>
            </div>
            <div className="w-full bg-subtle rounded-full h-2 overflow-hidden border border-hairline">
              <div
                className="bg-[#166534] h-2 rounded-full transition-all duration-300"
                style={{ width: `${pPos}%` }}
              />
            </div>
          </div>

          <div className="space-y-1 pt-1">
            <div className="flex justify-between text-xs font-medium">
              <span className="text-[#991B1B]">Probabilidad Negativa</span>
              <span className="text-ink font-mono tabular-nums">{pNeg}%</span>
            </div>
            <div className="w-full bg-subtle rounded-full h-2 overflow-hidden border border-hairline">
              <div
                className="bg-[#991B1B] h-2 rounded-full transition-all duration-300"
                style={{ width: `${pNeg}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between text-xs text-ink-muted pt-3 border-t border-hairline">
        <span className="flex items-center gap-1.5">
          <Activity className="w-3.5 h-3.5 text-brand" />
          Modelo: <strong className="text-ink font-medium">{modelName}</strong>
        </span>
        <span>
          Umbral:{' '}
          <strong className="text-ink font-mono tabular-nums">{currentThreshold.toFixed(2)}</strong>
        </span>
      </div>
    </div>
  );
}
