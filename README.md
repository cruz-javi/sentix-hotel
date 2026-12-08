# Sentix-Hotel & Sentix-Hotel Ops
### Plataforma de Análisis de Sentimiento en Reseñas Hoteleras y Agente Operativo de Calidad

Proyecto Integrador para **Tópicos y Programación Avanzada**, compuesto por dos etapas integradas en una arquitectura desacoplada sin frameworks agénticos externos:

1. **Sentix-Hotel · Clasificador Regresión Logística (PLN + ML):** clasificador binario (*Positivo* / *Negativo*) en reseñas hoteleras en español mediante `TextPreprocessor` (`src/nlp/`), TF-IDF `(1, 2)` y `LogisticRegression(C=5.0)` (`95,75%` de accuracy y `0,9575` de F1-Score Macro sobre 894 reseñas de prueba).
2. **Sentix-Hotel Ops · Agente Operativo:** asistente operativo que reutiliza el modelo serializado `models/sentix_pipeline.joblib` como herramienta obligatoria dentro de un orquestador propio con **3 patrones agénticos** (**Router y Especialistas**, **Tool Use** y **Human in the Loop**), conectando un **Formulario QR para Huéspedes** (`/?portal=qr`) con el monitor **Flujo en Vivo** y la vista **Gestión de Tickets**.

---

## 1. Documentación Oficial y Entregables

Los entregables documentales se encuentran organizados en [`docs/presentaciones/`](docs/presentaciones/):

* **Informe Técnico del Agente IA (Markdown):** [`docs/presentaciones/informe_agente_ia.md`](docs/presentaciones/informe_agente_ia.md) (Decisiones técnicas, flujo de ejecución, justificación de patrones y matriz de pruebas reproducibles).
* **Informe Técnico del Agente IA (PDF):** [`docs/presentaciones/informe_agente_ia.pdf`](docs/presentaciones/informe_agente_ia.pdf) (Versión maquetada para evaluación).
* **Informe Técnico de Clasificación PLN/ML:** [`docs/presentaciones/informe_tecnico.md`](docs/presentaciones/informe_tecnico.md) (Problema, EDA, decisiones de PLN, comparativa de modelos y arquitectura del clasificador).
* **Diapositivas Interactivas:** [`docs/presentaciones/diapositivas_presentacion.html`](docs/presentaciones/diapositivas_presentacion.html) y [`docs/presentaciones/Sentix-Hotel · Presentación.pdf`](docs/presentaciones/Sentix-Hotel%20%C2%B7%20Presentaci%C3%B3n.pdf).
* **Pitch Ejecutivo del Agente (PowerPoint):** [`docs/presentaciones/Sentix_Hotel_Ops.pptx`](docs/presentaciones/Sentix_Hotel_Ops.pptx) (6 diapositivas con notas para defensa oral de 2 minutos).
* **Guía Práctica de Pruebas por Canal (QR vs Consola):** [`docs/outputs/guia_pruebas_agente_ia.md`](docs/outputs/guia_pruebas_agente_ia.md) (Criterios de entrada y 2 ejemplos listos para probar por caso).
* **Registro de Aportes:** [`CONTRIBUCIONES.md`](CONTRIBUCIONES.md)
* **Notebook de EDA y Experimentos:** [`notebooks/01_eda_exploratorio.ipynb`](notebooks/01_eda_exploratorio.ipynb)

---

## 2. Arquitectura del Sistema

### 2.1 Núcleo PLN y Clasificador Regresión Logística

* **Capa de Datos (`data/`):** corpus balanceado de reseñas hoteleras en español (`data/raw/hotel_reviews_es.csv`) con particiones estratificadas `80/20` (`RANDOM_STATE = 42`).
* **Pipeline PLN (`src/nlp/`):** normalización conservando tildes y `ñ`, tokenización léxica, retención estratégica de negaciones (`no, nunca, jamás, tampoco, sin, nada, nadie, ni`) y lematización con spaCy (`es_core_news_sm`).
* **Artefacto Serializado (`models/sentix_pipeline.joblib`):** cargado en memoria por la API FastAPI y consumido directamente tanto por los endpoints REST clásicos como por el agente operativo.
* **Configuración Centralizada (`src/config.py`):** rangos de n-gramas, límites de entrada (`MIN_WORD_COUNT = 3`, `MAX_TEXT_LENGTH = 5000`), palabras de negación y umbral de decisión (`DEFAULT_DECISION_THRESHOLD = 0.50`).

### 2.2 Incremento Agéntico · Sentix-Hotel Ops

Implementado íntegramente en Python + Pydantic v2 + `httpx` dentro de `src/agent/` sin frameworks de caja negra:

* **Cliente LLM con Respaldo Automático (`src/agent/llm_client.py`):** primitiva `completar()` y `estructurado()` sobre HTTP OpenAI-compatible. Usa **Groq** (`openai/gpt-oss-120b`) como proveedor primario gratuito y conmuta automáticamente a **NVIDIA NIM** (`nvidia/nemotron-3.5-super-vl-120b-a12b`) ante cuotas HTTP `429` o fallos `5xx`/red.
* **Patrón 07 · Router y Especialistas (`src/agent/router.py`):** `Enrutador` tipado (`RouteDecision`) sobre 4 rutas cerradas (`atencion_resena`, `consulta_operativa`, `aclaracion`, `fuera_de_alcance`) con umbral de confianza `DEFAULT_ROUTER_THRESHOLD = 0.60`.
* **Patrón 01 · Tool Use (`src/agent/tools.py`):** 6 herramientas con JSON Schema estricto y permisos segregados por especialista (`REVIEW_SPECIALIST_TOOLS` vs `OPERATIONS_SPECIALIST_TOOLS`):
  * `classify_hotel_review`: inferencia real sobre `models/sentix_pipeline.joblib` (captura errores con `is_error=True` ante fallos del servicio ML).
  * `inspect_nlp_breakdown`: explica normalización, negaciones y lemas en casos limítrofes.
  * `lookup_hotel_policy`: consulta protocolos y límites reales en `data/hotel_policies.json`.
  * `create_operational_ticket`: registra tickets operativos en el área responsable (`Mantenimiento`, `Limpieza`, `Recepción`, `Alimentos`, `General`).
  * `issue_guest_compensation`: registra o eleva compensaciones (`bono`, `reembolso`, `descuento`, `cortesia`).
  * `get_operations_summary`: consulta en vivo Inbox QR, tickets, compensaciones, pausas y métricas reales del modelo.
* **Patrón 09 · Human in the Loop (`src/agent/approval.py`):** `PoliticaAprobacion` determinista en Python fuera del prompt. Pausa en checkpoint durable (`CHK-*`) toda compensación mayor a `USD 15.0` (`auto_notify_limit_usd` en `data/hotel_policies.json`), todo `reembolso` o cualquier caso con rechazo gerencial previo, bloqueando en código la evasión por montos fragmentados.
* **Orquestador y Persistencia (`src/agent/orchestrator.py`, `src/agent/store.py`):** límite de `DEFAULT_MAX_STEPS = 5` pasos por ejecución y almacenamiento local en `data/runtime/operations_store.json` y bitácora `data/runtime/audit_log.jsonl`.

---

## 3. Configuración y Puesta en Marcha

### 3.1 Configurar Variables de Entorno para el Agente (`.env`)

El repositorio incluye la plantilla [`.env.example`](.env.example). Antes de usar las funciones agénticas en vivo, crea `.env` en la raíz (este archivo permanece ignorado por Git):

```powershell
Copy-Item .env.example .env
```

Completa tu clave gratuita en `.env`:

```env
LLM_API_KEY=tu_clave_de_groq
LLM_BASE_URL=https://api.groq.com/openai/v1
LLM_MODEL=openai/gpt-oss-120b
LLM_FAST_MODEL=openai/gpt-oss-120b
LLM_TIMEOUT_SECONDS=30

# Respaldo automático opcional ante HTTP 429 o caída del primario
LLM_FALLBACK_API_KEY=tu_clave_de_nvidia_nim
LLM_FALLBACK_BASE_URL=https://integrate.api.nvidia.com/v1
LLM_FALLBACK_MODEL=nvidia/nemotron-3.5-super-vl-120b-a12b
```

### 3.2 Arranque del Sistema Completo

#### Opción A: Arranque Rápido en Windows (Recomendado)
Verifica entorno virtual, dependencias, modelo de spaCy, compilación del frontend y levanta FastAPI sirviendo la aplicación web unificada:

```powershell
# Arranque estándar local (127.0.0.1:8000)
powershell -ExecutionPolicy Bypass -File .\start.ps1

# Para escanear el QR desde un teléfono conectado al mismo Wi-Fi (-Lan expone 0.0.0.0:8000):
powershell -ExecutionPolicy Bypass -File .\start.ps1 -Lan

# Para recompilar el frontend React tras editar vistas y arrancar:
powershell -ExecutionPolicy Bypass -File .\start.ps1 -RebuildFrontend -Lan
```

#### Opción B: Arranque Manual con Entorno Virtual

```powershell
.\.venv\Scripts\Activate.ps1
python run.py
```

#### Opción C: Contenedores Docker

```bash
docker compose up --build
```

* **Interfaz Web Completa:** [http://127.0.0.1:8000](http://127.0.0.1:8000)

---

## 4. Interfaz Web (`frontend/`)

Compilada en React + Vite + Tailwind CSS bajo paleta clara minimalista 60-30-10 en escala de 8px, iconografía Lucide SVG y modal unificado de feedback, centrada en el agente operativo:

1. **Flujo en Vivo (Vista principal):** monitor en tiempo real sincronizado cada `1,5 s` con las reseñas recibidas desde el formulario QR móvil, mostrando ruta, clasificación con Regresión Logística, herramientas, respuesta y traza paso a paso. Incluye botón **Mostrar/Ocultar consola** (sin botones atajo, manteniendo únicamente el selector **`Simular fallo ML (Caso 5)`** en consola para demostración) y control directo **Human in the Loop** con opción **`Resolver luego`** (y paso automático tras `25 s` de inactividad hacia **Gestión de Tickets** preservando la pausa duradera en disco). En el formulario del huésped (`/?portal=qr`) nunca se exponen montos internos ni sugerencias de reembolso en USD.
2. **Gestión de Tickets:** bandeja dedicada al seguimiento operativo (`abierto`, `pendiente`, `resuelto`), registro de notas, **aprobación/ajuste/rechazo HITL diferido** directamente dentro de cada ticket, historial de Inbox QR, compensaciones y bitácora JSONL.
3. **Gestión de QR:** generador de código QR SVG real e imprimible (genérico del hotel o por habitación), detector de IP Wi-Fi local y URL configurable del servidor, junto con la vista móvil aislada para huéspedes en `/?portal=qr` con validación mínima de palabras (`MIN_WORD_COUNT = 3`).
4. **Regresión Logística:** vista del clasificador base (*Clasificador en Vivo*, *Pipeline PLN*, *Métricas del Modelo* y *Lote CSV*).

---

## 5. Endpoints de la API REST (`api/main.py`)

### Endpoints de Clasificación Regresión Logística, PLN y Configuración

| Método | Endpoint | Descripción |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Estado del servicio y confirmación del modelo ML cargado en memoria. |
| `GET` | `/api/network-info` | Detecta direcciones IPv4 LAN activas y puerto para generar códigos QR en Wi-Fi. |
| `POST` | `/api/predict` | Clasificación individual de polaridad y probabilidades estimadas. |
| `POST` | `/api/predict-batch` | Clasificación masiva por lote validada elemento a elemento. |
| `POST` | `/api/nlp-steps` | Desglose paso a paso de las fases de PLN aplicadas al texto. |
| `GET` | `/api/metrics` | Reporte completo de métricas del modelo entrenado. |
| `GET` | `/api/config` | Parámetros activos del pipeline (`src/config.py`). |
| `PUT` | `/api/config/threshold` | Actualización en caliente del umbral de decisión del clasificador. |

### Endpoints del Agente Operativo · Sentix-Hotel Ops

| Método | Endpoint | Descripción |
| :--- | :--- | :--- |
| `POST` | `/api/webhooks/review` | Recibe reseñas desde el Portal QR (mínimo 3 palabras), registra en Inbox y ejecuta el agente. |
| `POST` | `/api/agent/run` | Ejecuta el orquestador sobre consultas gerenciales o reseñas del Inbox. |
| `POST` | `/api/agent/decision` | Resuelve una pausa HITL (`aprobar` con monto opcional o `rechazar`) y reanuda. |
| `PATCH` | `/api/agent/tickets/{ticket_id}` | Actualiza el estado operativo de un ticket (`abierto`, `pendiente`, `resuelto`) y su nota de gestión. |
| `GET` | `/api/agent/operations` | Retorna Inbox, tickets (con HITL diferido enlazado), ejecuciones recientes en vivo, compensaciones, checkpoints, políticas y logs JSONL. |
| `POST` | `/api/agent/reset` | Reinicia el estado operativo de demostración en `data/runtime/`. |

---

## 6. Pruebas Automatizadas, Escenarios Reproducibles y Auditoría

El proyecto cuenta con **38 pruebas automatizadas** en `tests/` (`tests/test_api.py`, `tests/test_models.py`, `tests/test_nlp.py` y `tests/test_agent.py`):

```bash
# 1. Ejecutar las 38 pruebas completas (26 de PLN/ML + 12 del agente IA)
python -m pytest tests/ -v

# 2. Auditar coherencia entre sentix_pipeline.joblib, src/config.py y métricas
python -m src.models.verify_artifact

# 3. Reentrenar el pipeline completo desde data/raw/hotel_reviews_es.csv
python -m src.models.train

# 4. Ejecutar benchmark comparativo de modelos y técnicas PLN
python -m src.models.benchmark
```

En `tests/test_agent.py` se validan de forma reproducible y sin costo de API los escenarios clave: reseña positiva válida por QR usando `models/sentix_pipeline.joblib`, rechazo de reseñas QR con menos de 3 palabras (`422`), queja severa con pausa HITL y corrección de monto, ciclo de vida de tickets (`pendiente`, `resuelto`, `abierto`) con compensación HITL diferida enlazada al ticket, rechazo HITL con bloqueo anti-evasión, ruta alternativa operativa sin invocar ML, entradas incompletas (`< 3` palabras y confianza `< 0.60`), rechazo limpio fuera de alcance, fallo simulado del servicio ML con captura en traza y conmutación automática ante HTTP `429`.

---

## 7. Estructura del Repositorio

```text
proyecto1/
├── api/                         # Backend REST en FastAPI y contratos Pydantic
├── data/
│   ├── raw/                     # Dataset crudo (hotel_reviews_es.csv)
│   ├── processed/               # Particiones train/test estratificadas
│   ├── hotel_policies.json      # Políticas reales y límite autónomo USD 15.0
│   └── runtime/                 # Estado operativo en ejecución (ignorado en Git)
├── docs/
│   ├── outputs/                 # Análisis y guía práctica de casos (QR vs Consola)
│   └── presentaciones/          # Informes técnicos y diapositivas del proyecto
│       ├── Sentix_Hotel_Ops.pptx
│       ├── informe_agente_ia.md
│       ├── informe_agente_ia.pdf
│       ├── informe_tecnico.md
│       ├── diapositivas_presentacion.html
│       └── Sentix-Hotel · Presentación.pdf
├── frontend/                    # React 18 + Vite + Tailwind CSS
│   └── src/components/          # Flujo en Vivo, TicketsWorkspace, GuestQrPortal y Regresión Logística
├── models/                      # sentix_pipeline.joblib y metrics_report.json
├── notebooks/                   # Jupyter Notebook de EDA ejecutado
├── src/
│   ├── config.py                # Hiperparámetros y configuración centralizada
│   ├── nlp/                     # Normalización, tokenización, stopwords y lemas
│   ├── models/                  # Entrenamiento, auditoría y benchmark
│   └── agent/                   # Orquestador, Router, Tool Use, HITL, LLM y Store
├── tests/                       # 38 pruebas automatizadas (Pytest)
├── .env.example                 # Plantilla pública de variables LLM
├── CONTRIBUCIONES.md            # Trazabilidad de aportes
├── Dockerfile                   # Empaquetado multi-etapa
├── docker-compose.yml           # Orquestación de servicio
├── requirements.txt             # Dependencias principales
├── requirements.lock.txt        # Dependencias transitivas fijadas
├── run.py                       # Lanzador de servidor unificado
├── start.ps1                    # Arranque automatizado en Windows
└── README.md                    # Documentación general del proyecto
```
