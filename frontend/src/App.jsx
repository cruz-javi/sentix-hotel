import React, { useEffect, useRef, useState } from 'react';
import Navbar from './components/Navbar';
import ReviewInput from './components/ReviewInput';
import SentimentResult from './components/SentimentResult';
import NlpPipelineView from './components/NlpPipelineView';
import MetricsDashboard from './components/MetricsDashboard';
import BatchAnalysis from './components/BatchAnalysis';
import GuestQrPortal from './components/GuestQrPortal';
import AgentWorkspace from './components/AgentWorkspace';
import TicketsWorkspace from './components/TicketsWorkspace';
import MobileGuestView from './components/MobileGuestView';
import FeedbackModal from './components/FeedbackModal';
import { MessageSquare, Layers, BarChart3, UploadCloud } from 'lucide-react';

const THEME_STORAGE_KEY = 'sentix_ui_theme';
const DEFERRED_HITL_STORAGE_KEY = 'sentix_deferred_checkpoints';

export default function App() {
  const [activeTheme, setActiveTheme] = useState(() => {
    try {
      return localStorage.getItem(THEME_STORAGE_KEY) || 'botanical';
    } catch {
      return 'botanical';
    }
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', activeTheme);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, activeTheme);
    } catch {
      // Ignora almacenamiento restringido en modo privado
    }
  }, [activeTheme]);

  // Ruta dedicada para huéspedes que escanean el QR desde un teléfono móvil (?portal=qr)
  const searchParams = new URLSearchParams(window.location.search);
  const isMobileQrMode = searchParams.get('portal') === 'qr';
  const initialQrRoom = searchParams.get('room') || '';

  if (isMobileQrMode) {
    return <MobileGuestView initialRoom={initialQrRoom} />;
  }

  const [activeView, setActiveView] = useState('agent'); // 'agent' | 'tickets' | 'qr-portal' | 'ml-lab'
  const [mlSubTab, setMlSubTab] = useState('live'); // 'live' | 'pipeline' | 'metrics' | 'batch'
  const [operations, setOperations] = useState(null);
  const [liveSync, setLiveSync] = useState(true);
  const [showConsole, setShowConsole] = useState(true);
  const [agentLoading, setAgentLoading] = useState(false);
  const [decisionLoading, setDecisionLoading] = useState(false);

  const [reviewText, setReviewText] = useState('');
  const [predictResult, setPredictResult] = useState(null);
  const [nlpSteps, setNlpSteps] = useState(null);
  const [loading, setLoading] = useState(false);
  const [runtimeConfig, setRuntimeConfig] = useState(null);
  const [decisionThreshold, setDecisionThreshold] = useState(null);
  const [lastAgentResult, setLastAgentResult] = useState(null);
  const [deferredCheckpointIds, setDeferredCheckpointIds] = useState(() => {
    try {
      const saved = localStorage.getItem(DEFERRED_HITL_STORAGE_KEY);
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const lastSyncedExecutionIdRef = useRef(null);

  useEffect(() => {
    try {
      localStorage.setItem(DEFERRED_HITL_STORAGE_KEY, JSON.stringify(deferredCheckpointIds));
    } catch {
      // Ignora almacenamiento restringido en modo privado
    }
  }, [deferredCheckpointIds]);

  const handleDeferCheckpoint = (checkpointId) => {
    if (!checkpointId) return;
    setDeferredCheckpointIds((prev) =>
      prev.includes(checkpointId) ? prev : [...prev, checkpointId]
    );
  };

  const handleRestoreCheckpoint = (checkpointId) => {
    if (!checkpointId) return;
    setDeferredCheckpointIds((prev) => prev.filter((id) => id !== checkpointId));
  };

  const fetchOperations = async () => {
    try {
      const res = await fetch('/api/agent/operations');
      if (!res.ok) return;
      const data = await res.json();
      setOperations(data);

      const latest = data?.latest_execution;
      if (latest?.execution_id && latest.execution_id !== lastSyncedExecutionIdRef.current) {
        lastSyncedExecutionIdRef.current = latest.execution_id;
        setLastAgentResult(latest);
      } else if (latest) {
        const liveIds = new Set(
          (data?.pending_approvals || []).map((cp) => cp.checkpoint_id)
        );
        setLastAgentResult((prev) => {
          if (
            prev?.status === 'esperando_aprobacion' &&
            prev?.pending_checkpoint?.checkpoint_id &&
            !liveIds.has(prev.pending_checkpoint.checkpoint_id)
          ) {
            return latest;
          }
          return prev;
        });
      }
    } catch {
      // Mantiene usable el workspace ante fallos transitorios de polling
    }
  };

  useEffect(() => {
    fetchOperations();
  }, []);

  useEffect(() => {
    if (!liveSync) return;
    const timerId = setInterval(() => {
      fetchOperations();
    }, 1500);
    return () => clearInterval(timerId);
  }, [liveSync]);

  const executeAgentCall = async ({
    message,
    isGuestReview = false,
    roomNumber = null,
    reviewId = null,
    simulateMlFailure = false,
  }) => {
    const cleaned = (message || '').trim();
    if (!cleaned) {
      handleShowFeedback({
        type: 'warning',
        title: 'Solicitud Requerida',
        message: 'Escribe una consulta de gerencia o instrucción para enviar al agente.',
      });
      return;
    }

    setAgentLoading(true);
    try {
      const res = await fetch('/api/agent/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: cleaned,
          source_channel: reviewId ? 'Inbox Operativo' : 'Consola Gerencia',
          review_id: reviewId,
          room_number: roomNumber || null,
          is_guest_review: isGuestReview,
          simulate_ml_failure: Boolean(simulateMlFailure),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || `Error HTTP ${res.status}`);
      }
      setDeferredCheckpointIds((prev) =>
        prev.filter((id) => id !== checkpointOverride.checkpoint_id)
      );
      setLastAgentResult(data);
      await fetchOperations();
    } catch (err) {
      handleShowFeedback({
        type: 'error',
        title: 'Error en Agente Operativo',
        message: err.message || 'No fue posible ejecutar la solicitud en el backend.',
      });
    } finally {
      setAgentLoading(false);
    }
  };

  const handleHumanDecision = async (decision, checkpointOverride = null, overrideValues = null) => {
    if (!checkpointOverride) return;

    const rawAmount =
      overrideValues?.amountUsd !== undefined ? String(overrideValues.amountUsd) : '';
    const rawNote =
      overrideValues?.reviewerNote !== undefined ? String(overrideValues.reviewerNote) : '';
    const numericAmount = rawAmount.trim() !== '' ? Number(rawAmount) : undefined;

    if (
      decision === 'aprobar' &&
      numericAmount !== undefined &&
      (Number.isNaN(numericAmount) || numericAmount < 0)
    ) {
      handleShowFeedback({
        type: 'warning',
        title: 'Monto Inválido',
        message: 'Ingresa un monto numérico válido mayor o igual a 0.',
      });
      return;
    }

    setDecisionLoading(true);
    try {
      const res = await fetch('/api/agent/decision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          checkpoint_id: checkpointOverride.checkpoint_id,
          decision,
          updated_amount_usd: decision === 'aprobar' ? numericAmount : undefined,
          reviewer_note: rawNote.trim(),
          reviewed_by: 'Gerencia',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || `Error HTTP ${res.status}`);
      }
      setDeferredCheckpointIds((prev) =>
        prev.filter((id) => id !== checkpointOverride.checkpoint_id)
      );
      setLastAgentResult(data);
      await fetchOperations();
      handleShowFeedback({
        type: decision === 'aprobar' ? 'success' : 'info',
        title: decision === 'aprobar' ? 'Compensación Aprobada' : 'Compensación Rechazada',
        message: `El punto de control ${checkpointOverride.checkpoint_id} quedó resuelto en bitácora.`,
      });
    } catch (err) {
      handleShowFeedback({
        type: 'error',
        title: 'Error al Resolver Aprobación',
        message: err.message || 'No fue posible reanudar el punto de control.',
      });
    } finally {
      setDecisionLoading(false);
    }
  };

  const handleResetDemo = async () => {
    try {
      const res = await fetch('/api/agent/reset', { method: 'POST' });
      if (!res.ok) throw new Error('No se pudo reiniciar la bandeja.');
      lastSyncedExecutionIdRef.current = null;
      setLastAgentResult(null);
      setDeferredCheckpointIds([]);
      await fetchOperations();
      handleShowFeedback({
        type: 'info',
        title: 'Estado Operativo Reiniciado',
        message: 'Bandeja Inbox, tickets, aprobaciones pendientes y bitácora quedaron en cero.',
      });
    } catch (err) {
      handleShowFeedback({
        type: 'error',
        title: 'Error al Reiniciar',
        message: err.message || 'No se pudo limpiar el estado operativo.',
      });
    }
  };

  const handleReprocessReview = async (reviewItem) => {
    setActiveView('agent');
    await executeAgentCall({
      message: reviewItem.review_text,
      reviewId: reviewItem.review_id,
      roomNumber: reviewItem.room_number,
      isGuestReview: true,
    });
  };

  const handleViewExecution = (executionItem) => {
    setLastAgentResult(executionItem);
    setActiveView('agent');
  };

  useEffect(() => {
    let isMounted = true;

    async function fetchRuntimeConfig() {
      try {
        const response = await fetch('/api/config');
        if (!response.ok) return;
        const data = await response.json();
        if (isMounted) {
          setRuntimeConfig(data);
          setDecisionThreshold(data.decision_threshold);
        }
      } catch {
        // Mantiene valores por defecto si el servidor aún está iniciando
      }
    }

    fetchRuntimeConfig();
    return () => {
      isMounted = false;
    };
  }, []);

  async function updateDecisionThreshold(newThreshold) {
    try {
      const response = await fetch('/api/config/threshold', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ new_threshold: newThreshold }),
      });
      if (!response.ok) return;
      const data = await response.json();
      setDecisionThreshold(data.decision_threshold);
      return data;
    } catch (error) {
      handleShowFeedback({
        type: 'error',
        title: 'Error al actualizar umbral',
        message: 'No se pudo actualizar el umbral de decisión en el servidor.',
        details: error.message,
      });
    }
  }

  const [feedbackModal, setFeedbackModal] = useState({
    isOpen: false,
    type: 'info',
    title: '',
    message: '',
    details: null,
  });

  const handleShowFeedback = ({ type = 'info', title, message, details = null }) => {
    setFeedbackModal({
      isOpen: true,
      type,
      title,
      message,
      details,
    });
  };

  const handleCloseFeedback = () => {
    setFeedbackModal((prev) => ({ ...prev, isOpen: false }));
  };

  const handleAnalyze = async () => {
    const trimmed = reviewText.trim();
    const minWords = runtimeConfig?.min_word_count ?? 3;
    const wordCount = trimmed ? trimmed.split(/\s+/).length : 0;

    if (!trimmed) {
      handleShowFeedback({
        type: 'warning',
        title: 'Texto Requerido',
        message: 'Introduce una reseña antes de solicitar la clasificación de sentimiento.',
      });
      return;
    }

    if (wordCount < minWords) {
      handleShowFeedback({
        type: 'warning',
        title: 'Texto Insuficiente',
        message: `La reseña debe contener al menos ${minWords} palabras para ser clasificada por el modelo.`,
      });
      return;
    }

    setLoading(true);
    try {
      const [resPredict, resNlp] = await Promise.all([
        fetch('/api/predict', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: trimmed }),
        }),
        fetch('/api/nlp-steps', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: trimmed }),
        }),
      ]);

      if (!resPredict.ok) {
        const errorJson = await resPredict.json().catch(() => ({}));
        throw new Error(errorJson.detail || `Error en la solicitud HTTP ${resPredict.status}`);
      }

      const predictData = await resPredict.json();
      setPredictResult(predictData);

      if (resNlp.ok) {
        const nlpData = await resNlp.json();
        setNlpSteps(nlpData);
      }
    } catch (err) {
      handleShowFeedback({
        type: 'error',
        title: 'Error de Clasificación',
        message: err.message || 'No fue posible completar la inferencia con el backend.',
      });
    } finally {
      setLoading(false);
    }
  };

  const mlSubTabs = [
    { id: 'live', label: 'Clasificador en Vivo', icon: MessageSquare },
    { id: 'pipeline', label: 'Pipeline PLN', icon: Layers },
    { id: 'metrics', label: 'Métricas del Modelo', icon: BarChart3 },
    { id: 'batch', label: 'Lote CSV', icon: UploadCloud },
  ];

  return (
    <div className="min-h-screen bg-canvas text-ink flex flex-col font-sans">
      <Navbar
        activeView={activeView}
        onSelectView={setActiveView}
        pendingHitlCount={operations?.counts?.pending_approvals || 0}
        openTicketsCount={operations?.counts?.open_tickets || 0}
        activeTheme={activeTheme}
        onChangeTheme={setActiveTheme}
      />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        {activeView === 'agent' && (
          <div key="view-agent" className="sx-view-enter">
            <AgentWorkspace
              operations={operations}
              agentResult={lastAgentResult}
              onSelectExecution={setLastAgentResult}
              onRunAgent={executeAgentCall}
              onHumanDecision={handleHumanDecision}
              onRefresh={fetchOperations}
              onReset={handleResetDemo}
              onShowFeedback={handleShowFeedback}
              onOpenQrPortal={() => setActiveView('qr-portal')}
              onOpenTickets={() => setActiveView('tickets')}
              deferredCheckpointIds={deferredCheckpointIds}
              onDeferCheckpoint={handleDeferCheckpoint}
              onRestoreCheckpoint={handleRestoreCheckpoint}
              showConsole={showConsole}
              onToggleConsole={() => setShowConsole((prev) => !prev)}
              liveSync={liveSync}
              onToggleLiveSync={() => setLiveSync((prev) => !prev)}
              loading={agentLoading}
              decisionLoading={decisionLoading}
            />
          </div>
        )}

        {activeView === 'tickets' && (
          <div key="view-tickets" className="sx-view-enter">
            <TicketsWorkspace
              operations={operations}
              loading={agentLoading}
              decisionLoading={decisionLoading}
              onRefresh={fetchOperations}
              onReset={handleResetDemo}
              onHumanDecision={handleHumanDecision}
              onReprocessReview={handleReprocessReview}
              onViewExecution={handleViewExecution}
              onShowFeedback={handleShowFeedback}
            />
          </div>
        )}

        {activeView === 'qr-portal' && (
          <div key="view-qr" className="sx-view-enter">
            <GuestQrPortal
              onShowFeedback={handleShowFeedback}
              onOpenWorkspace={() => setActiveView('agent')}
            />
          </div>
        )}

        {activeView === 'ml-lab' && (
          <div key="view-ml" className="sx-view-enter space-y-6">
            <div className="sx-surface-card rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-ink">
                  Clasificador Regresión Logística
                </h2>
                <p className="text-xs text-ink-muted">
                  Inspección directa del pipeline TF-IDF + Regresión Logística utilizado como herramienta por Sentix-Hotel Ops
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-subtle border border-hairline">
                {mlSubTabs.map((tab) => {
                  const Icon = tab.icon;
                  const active = mlSubTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setMlSubTab(tab.id)}
                      className={`h-8 px-3 rounded-md text-xs font-medium transition-all flex items-center gap-1.5 whitespace-nowrap sx-press ${
                        active
                          ? 'bg-surface text-ink border border-hairline shadow-sm font-semibold'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {mlSubTab === 'live' && (
              <div key="sub-live" className="sx-view-enter space-y-6">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  <div className="lg:col-span-7">
                    <ReviewInput
                      text={reviewText}
                      setText={setReviewText}
                      onAnalyze={handleAnalyze}
                      loading={loading}
                      config={runtimeConfig}
                    />
                  </div>
                  <div className="lg:col-span-5 h-full">
                    <SentimentResult
                      result={predictResult}
                      config={runtimeConfig}
                      decisionThreshold={decisionThreshold}
                      updateDecisionThreshold={updateDecisionThreshold}
                    />
                  </div>
                </div>

                {nlpSteps && (
                  <NlpPipelineView nlpSteps={nlpSteps} loading={loading} config={runtimeConfig} />
                )}
              </div>
            )}

            {mlSubTab === 'pipeline' && (
              <div key="sub-pipeline" className="sx-view-enter">
                <NlpPipelineView nlpSteps={nlpSteps} loading={loading} config={runtimeConfig} />
              </div>
            )}

            {mlSubTab === 'metrics' && (
              <div key="sub-metrics" className="sx-view-enter">
                <MetricsDashboard
                  onShowFeedback={handleShowFeedback}
                  config={runtimeConfig}
                  decisionThreshold={decisionThreshold}
                />
              </div>
            )}

            {mlSubTab === 'batch' && (
              <div key="sub-batch" className="sx-view-enter">
                <BatchAnalysis onShowFeedback={handleShowFeedback} />
              </div>
            )}
          </div>
        )}
      </main>

      <FeedbackModal
        isOpen={feedbackModal.isOpen}
        onClose={handleCloseFeedback}
        type={feedbackModal.type}
        title={feedbackModal.title}
        message={feedbackModal.message}
        details={feedbackModal.details}
      />

      <footer className="no-print border-t border-hairline py-4 text-xs text-ink-muted bg-surface">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-2">
          <span className="font-medium text-ink">
            Sentix-Hotel Ops · Calidad Hotelera
          </span>
          <span className="font-mono text-[11px] text-ink-faint">
            TF-IDF + Regresión Logística · Router + Tool Use + HITL
          </span>
        </div>
      </footer>
    </div>
  );
}
