# Informe Técnico: Agente Operativo Sentix-Hotel Ops

**Autor:** Javier Cruz | **Asignatura:** Tópicos y Programación Avanzada | **Modelo Base:** Clasificador Regresión Logística Sentix-Hotel (`commit dd0a3f2`)

---

## 1. Caso de Uso y Decisiones de Implementación

**Sentix-Hotel Ops** extiende el clasificador de sentimiento hotelero (**Regresión Logística + TF-IDF `(1, 2)`**, `95,75 %` de exactitud y `0,9575` de F1 Macro) hacia un agente operativo de calidad hotelera. El modelo de lenguaje decide ruta, herramientas y respuesta, mientras la clasificación recae exclusivamente en `models/sentix_pipeline.joblib` y las reglas financieras en código Python determinista.

| Dimensión | Decisión Implementada | Ubicación |
| :--- | :--- | :--- |
| **Canales de uso** | **Canal Huésped** (`/?portal=qr` desde **Gestión de QR**, `POST /api/webhooks/review`; oculta montos internos al huésped ante pausas HITL) y **Canal Gerencia** (**Flujo en Vivo**, **Gestión de Tickets**, `POST /api/agent/run`, `POST /api/agent/decision`, `PATCH /api/agent/tickets/{id}`). | `App.jsx`, `AgentWorkspace.jsx`, `TicketsWorkspace.jsx`, `MobileGuestView.jsx`, `api/main.py` |
| **Servicio ML real** | `classify_hotel_review` ejecuta en memoria `sentix_pipeline.joblib`. Si falla (`is_error=True`), detiene el ciclo en estado `error` sin inventar polaridad ni abrir tickets. | `src/agent/tools.py`, `src/config.py` |
| **Criterio de tickets y LLM** | `ClienteLLM` usa `openai/gpt-oss-120b` (Groq) con respaldo automático a `nvidia/nemotron-3.5-super-vl-120b-a12b` (NVIDIA NIM) ante HTTP `429` o error `5xx`. En reseñas negativas solo abre ticket ante una falla accionable, evitando tickets por opiniones subjetivas generales. | `src/agent/llm_client.py`, `src/agent/orchestrator.py`, `src/agent/tools.py` |
| **Límites y auditoría** | Valida `3` palabras mínimas (`MIN_WORD_COUNT`) y `5000` caracteres (`MAX_TEXT_LENGTH`), umbral de enrutamiento `0,60`, tope de `5` pasos, límite autónomo de `USD 15,00` y registro en `operations_store.json` y `audit_log.jsonl`. | `src/config.py`, `api/schemas.py`, `src/agent/approval.py`, `src/agent/store.py` |

---

## 2. Flujo de Ejecución y Patrones Agénticos Elegidos

```mermaid
flowchart TD
    IN["Solicitud: Formulario QR o Consola Gerencia"] --> VAL["Validacion (>= 3 palabras) y Enrutador LLM (umbral 0,60)"]

    subgraph P7["Patron 7 · Router y especialistas"]
        VAL -->|"atencion_resena"| R1["Especialista de Calidad"]
        VAL -->|"consulta_operativa"| R2["Especialista Operativo (sin ML)"]
        VAL -->|"aclaracion (< 0,60)"| R3["aclaracion_requerida"]
        VAL -->|"fuera_de_alcance"| R4["Rechazo limpio (0 herram.)"]
    end

    subgraph P1["Patron 1 · Tool use"]
        R1 --> ML["classify_hotel_review (Regresion Logistica real)"]
        ML -->|"Falla concreta"| TKT["create_operational_ticket (TKT-*)"]
        ML -->|"Positivo u opinion sin falla"| OK["Cierre empatico sin ticket"]
        ML -->|"is_error = True"| ERR["Estado error (sin tickets)"]
        R2 --> OPS["get_operations_summary + lookup_hotel_policy"]
    end

    subgraph P9["Patron 9 · Human in the loop"]
        TKT --> POL{"PoliticaAprobacion en Python"}
        POL -->|"<= USD 15 sin rechazo previo"| EXE["Notificar y registrar"]
        POL -->|"> USD 15, reembolso o rechazo previo"| CHK["Pausa durable CHK-* -> Flujo en Vivo o Tickets (25 s / Resolver luego)"]
    end

    OK --> FIN["Respuesta, estado operativo y audit_log.jsonl"]
    OPS --> FIN
    EXE --> FIN
    CHK --> FIN
```

*Figura 1. Flujo de decisión y coordinación de los tres patrones implementados.*

| Patrón Elegido | Por qué se eligió | Dónde interviene |
| :--- | :--- | :--- |
| **Patrón 1 · Tool use** | Conecta al agente con el **Clasificador Regresión Logística**, el desglose PLN, las políticas del hotel y los tickets mediante JSON Schema estrictos y aislamiento de errores (`is_error=True`). | `src/agent/tools.py` (6 herramientas) y `src/agent/orchestrator.py`. |
| **Patrón 7 · Router y especialistas** | Separa reseñas, consultas gerenciales, pedidos vagos (`< 0,60`) y temas fuera de alcance, restringiendo qué herramientas ve cada especialista. | `src/agent/router.py` (`Enrutador`, `RouteDecision`) y `src/agent/orchestrator.py`. |
| **Patrón 9 · Human in the loop** | Mantiene el control financiero en código Python determinista con pausa durable (`CHK-*`), resolución inmediata o diferida (`Resolver luego` / `25 s` hacia **Gestión de Tickets**) y bloqueo anti-evasión (`_has_prior_rejection`). | `src/agent/approval.py`, `src/agent/store.py`, `POST /api/agent/decision`, `AgentWorkspace.jsx` y `TicketsWorkspace.jsx`. |

---

## 3. Pruebas Reproducibles (`tests/test_agent.py`)

La suite ejecutada con `python -m pytest tests/ -v` aprueba **38 pruebas** (26 de PLN/ML y 12 del agente IA con `models/sentix_pipeline.joblib` real, `ScriptedLLMClient` y `httpx.MockTransport`).

| Caso | Entrada | Resultado Esperado | Resultado Observado | Registro de Ejecución |
| :--- | :--- | :--- | :--- | :--- |
| **1. Válida con modelo ML** | QR (Hab. 210): *"Excelente estadía, habitación impecable, personal atento y desayuno delicioso."* | Clasificar `Positivo`, consultar fidelización y cerrar sin ticket. | Estado `completada`, `Positivo`, `created_ticket = None`. | `atencion_resena` -> `classify_hotel_review` -> `lookup_hotel_policy`. |
| **1B. Negativa subjetiva sin falla** | QR (Hab. 205): *"No me gustó el hotel para nada, esperaba otro ambiente."* | Clasificar `Negativo` y responder sin abrir ticket operativo. | `Negativo`, `created_ticket = None`, `open_tickets = 0`. | `atencion_resena` -> `classify_hotel_review` -> cierre sin ticket. |
| **2A. Queja + HITL + ciclo de tickets** | QR (Hab. 304/308) por humedad/aire roto y bono `USD 50`; `PATCH` de ticket. | Abrir ticket, pausar `CHK-*`, aprobar/ajustar y actualizar estado. | Pausa `esperando_aprobacion` -> ajuste USD -> `completada` sin estados en espera; estado `pendiente` / `resuelto` / `abierto`. | `classify_hotel_review` -> `create_operational_ticket` -> `CHK-*` -> `decision_humana` -> `ticket_status`. |
| **2B. Ruta alternativa sin ML** | Consola: *"¿Qué tickets operativos tenemos abiertos y cuál es la política de compensaciones?"* | Consultar operación y reglas sin invocar el modelo ML. | `route = "consulta_operativa"`, `ml_classification = None`, estado `completada`. | `consulta_operativa` -> `get_operations_summary` + `lookup_hotel_policy`. |
| **2C. Rechazo HITL anti-evasión** | Reembolso `USD 45` rechazado (Hab. 405); nuevo intento por `USD 10`. | Bloquear fragmentación tras rechazo previo. | Estado `completada` (`rechazada`); `PoliticaAprobacion` exige `APPROVE` ante `USD 10`. | Pausa -> `decision_humana` (`rechazada`) -> retira `issue_guest_compensation`. |
| **3. Incompleta y corte QR** | Consola: *"ayuda hotel"* / *"Revisa la queja del huésped por favor"*. QR: `"Hola"`. | Pedir aclaración sin herramientas; rechazar `< 3` pal. en QR. | Consola: `aclaracion_requerida` (`0` y `1` llamadas LLM). QR: HTTP `422`. | Validación temprana / umbral `0,60` / `WebhookReviewRequest`. |
| **4. Fuera de alcance** | Consola: *"Dame una receta paso a paso para hacer lasaña"*. | Rechazar limpiamente sin activar herramientas. | `status = "fuera_de_alcance"`, `llm_calls = 1`. | `Enrutador` (`fuera_de_alcance`) -> respuesta directa. |
| **5. Fallo del servicio ML** | Reseña con `simulate_ml_failure = True`. | Capturar fallo sin inventar sentimiento ni crear tickets. | `status = "error"`, `ml_classification = None`, `created_ticket = None`. | `classify_hotel_review` -> evento con `is_error = True`. |
| **Failover LLM (HTTP 429)** | Primario simulado con HTTP `429` vía `httpx.MockTransport`. | Conmutar al endpoint de respaldo NVIDIA NIM. | Respuesta completada con `nvidia/nemotron-3.5-super-vl-120b-a12b`. | Registro de respaldo en `ClienteLLM.completar()`. |
