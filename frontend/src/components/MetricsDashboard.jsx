import React, { useEffect, useState } from 'react';
import { BarChart3, AlertOctagon, CheckCircle2, TrendingUp, Info, RefreshCw, Search } from 'lucide-react';

export default function MetricsDashboard({ onShowFeedback, config, decisionThreshold }) {
  const [metricsData, setMetricsData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const fetchMetrics = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/metrics');
      if (!res.ok) {
        throw new Error(`Error ${res.status}: Imposible cargar reporte de métricas`);
      }
      const data = await res.json();
      setMetricsData(data);
    } catch (err) {
      const errorMsg = err.message || 'Error de conexión con el backend';
      setError(errorMsg);
      if (onShowFeedback) {
        onShowFeedback({
          type: 'error',
          title: 'Fallo al Cargar Métricas',
          message: 'No se pudo obtener el reporte de rendimiento del modelo.',
          details: errorMsg,
        });
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMetrics();
  }, []);

  if (loading) {
    return (
      <div className="bg-surface border border-hairline p-12 rounded-xl text-center py-16 space-y-2">
        <RefreshCw className="w-6 h-6 animate-spin text-brand mx-auto" />
        <p className="text-xs text-ink-muted">Cargando métricas del clasificador...</p>
      </div>
    );
  }

  if (error || !metricsData) {
    return (
      <div className="bg-surface border border-hairline p-8 rounded-xl text-center py-12 space-y-3">
        <AlertOctagon className="w-8 h-8 text-[#991B1B] mx-auto" />
        <h3 className="text-sm font-semibold text-ink">No se pudieron cargar las métricas</h3>
        <p className="text-xs text-ink-muted">{error}</p>
        <button
          type="button"
          onClick={fetchMetrics}
          className="h-9 px-4 bg-subtle hover:bg-[#E5E2D9] text-xs text-ink rounded-lg border border-hairline transition-colors"
        >
          Reintentar
        </button>
      </div>
    );
  }

  const { metrics, confusion_matrix, error_analysis_samples } = metricsData;
  const totalTest =
    confusion_matrix.true_negatives +
    confusion_matrix.false_positives +
    confusion_matrix.false_negatives +
    confusion_matrix.true_positives;
  const totalErrors = confusion_matrix.false_positives + confusion_matrix.false_negatives;
  const errorRate = totalTest > 0 ? ((totalErrors / totalTest) * 100).toFixed(2) : '0.00';

  const ngramRange = config?.ngram_range || [1, 2];
  const maxFeatures = config?.max_features ?? 5000;
  const randomState = config?.random_state ?? 42;
  const activeMorphology = config?.active_morphology || 'lemmatization';
  const currentThreshold = decisionThreshold ?? config?.decision_threshold ?? 0.5;

  return (
    <div className="space-y-6">
      <div className="sx-surface-card p-6 rounded-xl flex items-center justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-brand-tint text-brand border border-brand-border flex items-center justify-center">
            <BarChart3 className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-ink">Evaluación y Rendimiento del Clasificador</h2>
            <p className="text-xs text-ink-muted">
              Métricas calculadas sobre conjunto de prueba aislado ({totalTest} muestras)
            </p>
          </div>
        </div>
        <div className="text-xs px-3 py-1 rounded-lg bg-canvas border border-hairline text-ink-muted font-mono">
          Modelo: <span className="text-ink font-semibold">{metricsData.model_name}</span>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="sx-surface-card sx-surface-card-hover p-4 rounded-xl space-y-1">
          <span className="text-xs font-medium text-ink-muted">Exactitud (Accuracy)</span>
          <div className="text-2xl font-semibold text-[#14532D] font-mono tabular-nums">
            {(metrics.accuracy * 100).toFixed(2)}%
          </div>
          <p className="text-[11px] text-ink-muted">Conjunto de prueba {totalTest} muestras</p>
        </div>

        <div className="sx-surface-card sx-surface-card-hover p-4 rounded-xl space-y-1">
          <span className="text-xs font-medium text-ink-muted">F1-Score Macro</span>
          <div className="text-2xl font-semibold text-brand font-mono tabular-nums">
            {(metrics.f1_macro * 100).toFixed(2)}%
          </div>
          <p className="text-[11px] text-ink-muted">Promedio armónico balanceado</p>
        </div>

        <div className="sx-surface-card sx-surface-card-hover p-4 rounded-xl space-y-1">
          <span className="text-xs font-medium text-ink-muted">Precisión Macro</span>
          <div className="text-2xl font-semibold text-ink font-mono tabular-nums">
            {(metrics.precision_macro * 100).toFixed(2)}%
          </div>
          <p className="text-[11px] text-ink-muted">Exactitud por clase</p>
        </div>

        <div className="sx-surface-card sx-surface-card-hover p-4 rounded-xl space-y-1">
          <span className="text-xs font-medium text-ink-muted">Sensibilidad (Recall)</span>
          <div className="text-2xl font-semibold text-ink font-mono tabular-nums">
            {(metrics.recall_macro * 100).toFixed(2)}%
          </div>
          <p className="text-[11px] text-ink-muted">Cobertura de clases reales</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-surface border border-hairline p-6 rounded-xl space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-ink uppercase tracking-wider flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5 text-brand" />
              <span>Matriz de Confusión</span>
            </h3>
            <span className="text-xs text-ink-faint font-mono">N = {totalTest}</span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="p-4 rounded-lg bg-canvas border border-hairline text-center">
              <span className="text-[11px] text-ink-muted font-medium block">Verdaderos Negativos</span>
              <span className="text-2xl font-semibold text-ink my-1 block font-mono tabular-nums">
                {confusion_matrix.true_negatives}
              </span>
              <p className="text-[11px] text-ink-faint">Real: Negativo · Pred: Negativo</p>
            </div>

            <div className="p-4 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-center">
              <span className="text-[11px] text-[#991B1B] font-medium block">Falsos Positivos</span>
              <span className="text-2xl font-semibold text-[#991B1B] my-1 block font-mono tabular-nums">
                {confusion_matrix.false_positives}
              </span>
              <p className="text-[11px] text-[#991B1B]/80">Error Tipo I</p>
            </div>

            <div className="p-4 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] text-center">
              <span className="text-[11px] text-[#92400E] font-medium block">Falsos Negativos</span>
              <span className="text-2xl font-semibold text-[#92400E] my-1 block font-mono tabular-nums">
                {confusion_matrix.false_negatives}
              </span>
              <p className="text-[11px] text-[#92400E]/80">Error Tipo II</p>
            </div>

            <div className="p-4 rounded-lg bg-canvas border border-hairline text-center">
              <span className="text-[11px] text-ink-muted font-medium block">Verdaderos Positivos</span>
              <span className="text-2xl font-semibold text-ink my-1 block font-mono tabular-nums">
                {confusion_matrix.true_positives}
              </span>
              <p className="text-[11px] text-ink-faint">Real: Positivo · Pred: Positivo</p>
            </div>
          </div>

          <div className="text-xs text-ink-muted bg-canvas p-3 rounded-lg border border-hairline flex items-start gap-2">
            <Info className="w-4 h-4 text-brand flex-shrink-0 mt-0.5" />
            <span>
              Tasa de error global de <strong className="text-ink">{errorRate}%</strong> ({totalErrors} discrepancias en {totalTest} reseñas).
            </span>
          </div>
        </div>

        <div className="bg-surface border border-hairline p-6 rounded-xl space-y-4">
          <h3 className="text-xs font-semibold text-ink uppercase tracking-wider flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-brand" />
            <span>Desglose por Categoría</span>
          </h3>

          <div className="overflow-x-auto border border-hairline rounded-lg">
            <table className="w-full text-xs text-left">
              <thead className="text-[11px] text-ink-muted uppercase bg-subtle border-b border-hairline">
                <tr>
                  <th className="py-2 px-3">Categoría</th>
                  <th className="py-2 px-3 text-right">Precisión</th>
                  <th className="py-2 px-3 text-right">Recall</th>
                  <th className="py-2 px-3 text-right">F1-Score</th>
                  <th className="py-2 px-3 text-right">Muestras</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline font-mono tabular-nums">
                <tr>
                  <td className="py-2 px-3 font-sans font-medium text-[#991B1B]">Negativo</td>
                  <td className="py-2 px-3 text-right">{(metrics.classification_report.Negativo.precision * 100).toFixed(1)}%</td>
                  <td className="py-2 px-3 text-right">{(metrics.classification_report.Negativo.recall * 100).toFixed(1)}%</td>
                  <td className="py-2 px-3 text-right font-semibold text-ink">{(metrics.classification_report.Negativo['f1-score'] * 100).toFixed(1)}%</td>
                  <td className="py-2 px-3 text-right text-ink-faint">{metrics.classification_report.Negativo.support}</td>
                </tr>
                <tr>
                  <td className="py-2 px-3 font-sans font-medium text-[#166534]">Positivo</td>
                  <td className="py-2 px-3 text-right">{(metrics.classification_report.Positivo.precision * 100).toFixed(1)}%</td>
                  <td className="py-2 px-3 text-right">{(metrics.classification_report.Positivo.recall * 100).toFixed(1)}%</td>
                  <td className="py-2 px-3 text-right font-semibold text-ink">{(metrics.classification_report.Positivo['f1-score'] * 100).toFixed(1)}%</td>
                  <td className="py-2 px-3 text-right text-ink-faint">{metrics.classification_report.Positivo.support}</td>
                </tr>
                <tr className="bg-canvas font-sans">
                  <td className="py-2 px-3 font-semibold text-ink">Promedio Macro</td>
                  <td className="py-2 px-3 text-right font-mono">{(metrics.classification_report['macro avg'].precision * 100).toFixed(1)}%</td>
                  <td className="py-2 px-3 text-right font-mono">{(metrics.classification_report['macro avg'].recall * 100).toFixed(1)}%</td>
                  <td className="py-2 px-3 text-right font-mono font-semibold text-brand">{(metrics.classification_report['macro avg']['f1-score'] * 100).toFixed(1)}%</td>
                  <td className="py-2 px-3 text-right font-mono text-ink-faint">{metrics.classification_report['macro avg'].support}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="p-3 rounded-lg bg-canvas border border-hairline text-xs text-ink-muted space-y-1">
            <span className="font-semibold text-ink">Parámetros Centralizados (src/config.py):</span>
            <ul className="list-disc list-inside space-y-0.5 font-mono text-[11px]">
              <li>Rango n-gramas: ({ngramRange[0]}, {ngramRange[1]})</li>
              <li>Características máximas: {maxFeatures.toLocaleString('es-ES')}</li>
              <li>Semilla: RANDOM_STATE = {randomState}</li>
              <li>Morfología activa: {activeMorphology}</li>
              <li>Umbral de decisión: {currentThreshold.toFixed(2)}</li>
            </ul>
          </div>
        </div>
      </div>

      {error_analysis_samples && error_analysis_samples.length > 0 && (
        <div className="bg-surface border border-hairline p-6 rounded-xl space-y-4">
          <div className="flex items-center gap-2">
            <Search className="w-4 h-4 text-brand" />
            <div>
              <h3 className="text-xs font-semibold text-ink uppercase tracking-wider">
                Análisis Cualitativo de Errores
              </h3>
              <p className="text-xs text-ink-muted">
                Casos discrepantes documentados para diagnóstico semántico
              </p>
            </div>
          </div>

          <div className="space-y-2">
            {error_analysis_samples.map((item, idx) => (
              <div key={idx} className="p-4 rounded-lg bg-canvas border border-hairline space-y-2">
                <div className="flex items-center justify-between flex-wrap gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-subtle text-ink border border-hairline text-[11px] font-mono">
                      {item.error_type}
                    </span>
                    <span className="text-ink-faint">Muestra #{item.sample_index}</span>
                  </div>
                  <div className="flex items-center gap-4 text-ink-muted">
                    <span>Real: <strong className="text-[#166534]">{item.real_label}</strong></span>
                    <span>Predicción: <strong className="text-[#991B1B]">{item.predicted_label}</strong></span>
                    <span className="font-mono tabular-nums">P(Pos): {(item.predicted_probability * 100).toFixed(1)}%</span>
                  </div>
                </div>
                <p className="text-xs text-ink bg-surface p-3 rounded border border-hairline leading-relaxed">
                  "{item.text}"
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
