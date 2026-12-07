import React, { useState } from 'react';
import { Upload, FileText, CheckCircle2, AlertTriangle, Download, Loader2, Sparkles, Filter } from 'lucide-react';

const SAMPLE_BATCH = [
  'El hotel es maravilloso, las habitaciones tienen vista al mar y el servicio es de primera.',
  'Pésima experiencia, la habitación estaba sucia, no había agua caliente y el trato fue grosero.',
  'La comida del restaurante buffet estaba deliciosa, mucha variedad y los camareros muy amables.',
  'No me gustó para nada, aire acondicionado descompuesto, mucho ruido y no nos dieron solución.',
  'Excelente ubicación cerca de la playa, piscina limpia y camas muy cómodas.',
  'El wifi nunca funcionó, el baño tenía olor desagradable y el check-in demoró más de una hora.',
  'Desayuno espectacular, personal atento y las instalaciones impecables. Volveremos sin dudarlo.',
  'No lo recomiendo, cobran por todo y la atención al cliente deja muchísimo que desear.',
  'Instalaciones modernas, gimnasio bien equipado y un ambiente muy tranquilo para descansar.',
  'La habitación no coincidía con las fotos, sábanas manchadas y no hubo disculpas del encargado.',
];

export default function BatchAnalysis({ onShowFeedback }) {
  const [inputText, setInputText] = useState('');
  const [loading, setLoading] = useState(false);
  const [batchResult, setBatchResult] = useState(null);
  const [filter, setFilter] = useState('all');

  const handleFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result;
      if (typeof content === 'string') {
        const lines = content
          .split('\n')
          .map((line) => line.replace(/^"|"$/g, '').trim())
          .filter((line) => line.length > 5 && !line.toLowerCase().startsWith('review') && !line.toLowerCase().startsWith('texto'));
        setInputText(lines.join('\n'));
        onShowFeedback?.({
          type: 'info',
          title: 'Archivo Cargado',
          message: `Se extrajeron ${lines.length} reseñas válidas del archivo.`,
        });
      }
    };
    reader.readAsText(file);
  };

  const handleLoadSamples = () => {
    setInputText(SAMPLE_BATCH.join('\n'));
  };

  const handleRunBatch = async () => {
    const lines = inputText
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 3);

    if (lines.length === 0) {
      onShowFeedback?.({
        type: 'warning',
        title: 'Texto Insuficiente',
        message: 'Ingresa al menos una reseña por línea antes de ejecutar el análisis.',
      });
      return;
    }

    if (lines.length > 500) {
      onShowFeedback?.({
        type: 'warning',
        title: 'Límite Excedido',
        message: 'El procesador en lote admite hasta 500 reseñas por ejecución.',
      });
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/predict-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ texts: lines }),
      });

      if (!res.ok) {
        const errorData = await res.json();
        throw new Error(errorData.detail || `Error de servidor HTTP ${res.status}`);
      }

      const data = await res.json();
      setBatchResult(data);
      onShowFeedback?.({
        type: 'success',
        title: 'Procesamiento Exitoso',
        message: `Se clasificaron ${data.total_reviews} reseñas (${data.positive_count} positivas, ${data.negative_count} negativas).`,
      });
    } catch (err) {
      onShowFeedback?.({
        type: 'error',
        title: 'Error de Inferencia por Lote',
        message: err.message || 'No se pudo comunicar con el servidor para la predicción en lote.',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleDownloadCsv = () => {
    if (!batchResult) return;
    const header = 'id,texto,sentimiento,probabilidad_positiva,probabilidad_negativa\n';
    const rows = batchResult.results
      .map(
        (item) =>
          `${item.index},"${item.text.replace(/"/g, '""')}",${item.sentiment_label},${item.probability_positive},${item.probability_negative}`
      )
      .join('\n');

    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `sentix_predicciones_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const filteredResults = batchResult
    ? batchResult.results.filter((item) => {
        if (filter === 'positive') return item.sentiment_class === 1;
        if (filter === 'negative') return item.sentiment_class === 0;
        return true;
      })
    : [];

  return (
    <div className="space-y-6">
      <div className="sx-surface-card p-6 rounded-xl space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3 border-b border-hairline pb-4">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-brand-tint text-brand border border-brand-border flex items-center justify-center">
              <Upload className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-ink">Clasificación Masiva por Lote</h2>
              <p className="text-xs text-ink-muted">
                Procesamiento vectorial por lotes mediante archivo CSV o pegado multilínea
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLoadSamples}
            className="h-8 text-xs px-3 rounded-lg bg-canvas hover:bg-subtle text-ink border border-hairline transition-colors flex items-center gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5 text-brand" />
            <span>Cargar 10 Muestras</span>
          </button>
        </div>

        <div className="space-y-3">
          <textarea
            rows={5}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder="Ingrese una reseña por línea..."
            className="w-full sx-input-field rounded-lg p-3 text-xs font-mono leading-relaxed"
          />

          <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
            <label className="cursor-pointer h-10 text-xs px-4 rounded-lg sx-btn-secondary flex items-center gap-2">
              <FileText className="w-3.5 h-3.5 text-brand" />
              <span>Importar Archivo (.csv, .txt)</span>
              <input type="file" accept=".csv,.txt" onChange={handleFileUpload} className="hidden" />
            </label>

            <button
              type="button"
              onClick={handleRunBatch}
              disabled={loading}
              className="h-10 w-full sm:w-auto px-5 sx-btn-primary font-medium text-xs rounded-lg flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {loading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Procesando Lote...</span>
                </>
              ) : (
                <span>Ejecutar Clasificación Masiva</span>
              )}
            </button>
          </div>
        </div>
      </div>

      {batchResult && (
        <div className="bg-surface border border-hairline p-6 rounded-xl space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <h3 className="text-sm font-semibold text-ink">Distribución del Lote Procesado</h3>
              <p className="text-xs text-ink-muted">
                Total evaluado: <strong className="text-ink font-mono">{batchResult.total_reviews}</strong> registros
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadCsv}
              className="h-9 text-xs px-3 rounded-lg bg-canvas hover:bg-subtle text-ink border border-hairline transition-colors flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5 text-brand" />
              <span>Exportar CSV</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-4 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] flex items-center justify-between">
              <div>
                <span className="text-xs text-[#166534] font-medium">Favorables</span>
                <p className="text-xl font-semibold text-[#166534] font-mono tabular-nums">{batchResult.positive_count}</p>
              </div>
              <span className="text-sm font-semibold text-[#166534] font-mono tabular-nums">
                {(batchResult.positive_ratio * 100).toFixed(1)}%
              </span>
            </div>

            <div className="p-4 rounded-lg bg-[#FEF2F2] border border-[#FECACA] flex items-center justify-between">
              <div>
                <span className="text-xs text-[#991B1B] font-medium">Desfavorables</span>
                <p className="text-xl font-semibold text-[#991B1B] font-mono tabular-nums">{batchResult.negative_count}</p>
              </div>
              <span className="text-sm font-semibold text-[#991B1B] font-mono tabular-nums">
                {(batchResult.negative_ratio * 100).toFixed(1)}%
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="text-ink-muted flex items-center gap-1">
              <Filter className="w-3 h-3" /> Filtrar:
            </span>
            {[
              { id: 'all', label: `Todas (${batchResult.results.length})` },
              { id: 'positive', label: `Positivas (${batchResult.positive_count})` },
              { id: 'negative', label: `Negativas (${batchResult.negative_count})` },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                className={`h-8 px-3 rounded-lg border transition-colors ${
                  filter === item.id
                    ? 'bg-brand-tint border-brand text-brand font-medium'
                    : 'bg-canvas border-hairline text-ink-muted hover:text-ink'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="overflow-x-auto max-h-80 rounded-lg border border-hairline">
            <table className="w-full text-xs text-left">
              <thead className="text-[11px] text-ink-muted uppercase bg-subtle border-b border-hairline sticky top-0">
                <tr>
                  <th className="py-2 px-3">#</th>
                  <th className="py-2 px-3">Texto</th>
                  <th className="py-2 px-3">Predicción</th>
                  <th className="py-2 px-3 text-right">Confianza</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline bg-surface">
                {filteredResults.map((item) => (
                  <tr key={item.index} className="hover:bg-canvas transition-colors">
                    <td className="py-2 px-3 font-mono text-ink-faint">{item.index}</td>
                    <td className="py-2 px-3 text-ink max-w-md truncate">{item.text}</td>
                    <td className="py-2 px-3">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium ${
                          item.sentiment_class === 1
                            ? 'bg-[#F0FDF4] text-[#166534] border-[#BBF7D0]'
                            : 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]'
                        }`}
                      >
                        {item.sentiment_class === 1 ? (
                          <CheckCircle2 className="w-3 h-3" />
                        ) : (
                          <AlertTriangle className="w-3 h-3" />
                        )}
                        {item.sentiment_label}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right font-mono text-ink tabular-nums">
                      {(item.confidence * 100).toFixed(1)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
