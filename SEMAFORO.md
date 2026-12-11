ADELANTE

TAREA ÚNICA: AI-CHAT.1 — Chat de IA con historial anónimo y ruta activa.

Contexto: AI-FE.6 deja la evidencia y AI-ROUTE.1 la propuesta marina. Falta que la IA sea una
conversación: varias vueltas refinan una propuesta y la conversación termina cuando el navegante
la aplica como ruta. El hilo debe sobrevivir a recargas en el mismo dispositivo (anónimo) y, al
abrir una conversación nueva, la ruta activa y la posición actual son el punto de partida. El
arquitecto ya escribió `docs/adr/012-chat-ia-anonimo.md` y creó el namespace KV `hn-ai-chat`
(id `aa449d78a5084c838a8c38cb4b450c46`). No edites `docs/`.

Archivos permitidos:
- `worker/wrangler.toml` (binding KV), `worker/src/env.d.ts`, `worker/src/index.ts`,
  `worker/src/prompt.ts`, `worker/test/helpers.ts`, `worker/test/handler.test.ts`.
- `web/src/platform/store.ts` (solo claves nuevas), `web/src/core/ai-chat.ts` (nuevo),
  `web/src/core/ai-chat.test.ts` (nuevo), `web/src/core/ai-client.ts`,
  `web/src/core/ai-client.test.ts`, `web/src/ui/app.ts`, `web/public/app.css`, `web/smoke.mjs`.
- `SEMAFORO.md`: solo `Status:done` al final.
- No tocar `AGENTS.md`, `docs/`, `queue/`, `BLOCKERS.md`, `.opencode/`, `sponsors/`, ni cambios
  ajenos. No implementar BUG-NAV.1.

Contrato (Worker + front):
- `ChatTurn = { role: "user" | "assistant"; text: string; at: number; proposal?: RouteProposal }`.
- `POST /v1/chat` con `{ deviceId, conversationId, message, context?, evidence? }`:
  - valida `deviceId` y `conversationId` (8–128 chars, `[A-Za-z0-9_-]`);
  - mantiene el mismo rate limit por IP hasheada que `/v1/proposal`;
  - lee el hilo de KV con clave `chat:<sha256(deviceId)>:<conversationId>`;
  - inyecta en el contexto del modelo `chat.previousProposal` (última propuesta guardada) y
    `chat.recent` (últimos turnos, solo rol y texto), además del `context` del front;
  - al empezar una conversación nueva (hilo vacío), guarda como snapshot la ruta activa que venga
    en `context.activeRoute`; en las vueltas siguientes usa ese snapshot y **no** vuelve a pedir
    ni aceptar una ruta activa nueva;
  - inyecta en el contexto del modelo `chat.previousProposal`, `chat.recent` (últimos 6 turnos,
    solo rol y texto) y `chat.activeRoute` (snapshot inicial, si existe);
  - genera una `RouteProposal` completa; si falla, no escribe nada y devuelve el error actual;
  - si genera, guarda el turno del usuario y el del asistente (texto = `explanation` y la
    propuesta) con TTL corto de **1 hora** y máximo 20 turnos;
  - devuelve `{ proposal, provider, model, warnings, messages, activeRoute }`, con `messages` =
    hilo completo ya guardado (o solo los dos turnos nuevos si no hay KV).
- `GET /v1/chat?deviceId=...&conversationId=...` devuelve `{ messages, proposal, activeRoute }`
  con `proposal` = última propuesta del hilo, o `{ messages: [], proposal: null }` si no hay hilo.
- `DELETE /v1/chat` con `{ deviceId, conversationId }` borra la clave y responde 204.
- `AI_CHAT` es un binding **opcional**. Si falta o falla, el chat sigue generando y avisa
  “historial no disponible”; nunca rompe la consulta.
- CORS: `Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS`.
- El endpoint `/v1/proposal` sigue existiendo y sin estado para compatibilidad.
- No se guardan IP, evidencia completa, posición ni UUID en claro. No se guarda nada fuera del
  hilo de chat.

Lógica compartida (`web/src/core/ai-chat.ts`, pura, sin DOM):
- `MAX_CHAT_TURNS = 20`.
- `normalizeChatHistory(value)`: valida turnos, descarta inválidos, ordena por `at` y recorta a 20.
- `appendChatTurn(history, turn)`: agrega y recorta.
- `latestProposal(history)`: última propuesta válida o `null`.
- `ChatState = { messages: ChatTurn[]; activeRoute?: Record<string, unknown>; updatedAt: number }`.
- `normalizeChatState(value)`: valida `messages` y `activeRoute`, recorta a 20 y descarta basura.
- `chatPromptContext(state)`: `{ previousProposal, recent, activeRoute }` para el Worker; `recent`
  son los últimos 6 turnos.
- Usar `parseRouteProposal` para validar propuestas guardadas. El Worker puede importar este
  módulo puro (ya comparte `route-proposal.ts`).

Cliente (`ai-client.ts`):
- `AiChatMessage`/`AiChatAnswer` tipados; `AiChatAnswer` suma `messages`.
- `askRouteChat(input, options?)`: POST a `/v1/chat`, valida propuesta y mensajes, mismos errores
  tipados y timeout. El input puede incluir `activeRoute` para la primera consulta.
- `loadChatHistory(deviceId, conversationId, options?)`: GET; 404 o KV ausente devuelve vacío;
  devuelve `{ messages, proposal, activeRoute }`.
- `deleteChatHistory(deviceId, conversationId, options?)`: DELETE; 404/204 se aceptan.
- Tests con `fetchImpl` falso: POST manda IDs y devuelve mensajes; GET/DELETE; respuesta inválida.

UI (`app.ts`, `app.css`):
- Claves nuevas en `KEYS`: `aiDevice` = `hn.aiDevice`, `aiConversation` = `hn.aiConversation`.
- Al abrir IA: obtener/crear `deviceId` y `conversationId` en `ui.store` con
  `crypto.randomUUID()`; cargar el hilo online y renderizarlo. Si no hay red, mostrar el formulario
  y avisar que el historial no está disponible.
- Cambiar de pestaña y volver a IA **no** pierde la conversación: se recarga del hilo online (o de
  una copia en memoria de la sesión si la red falla). Solo “Aplicar ruta” o “Borrar historial”
  terminan la conversación.
- Hilo visible: `.hn-ia-chat`, `.hn-ia-msg`, `.hn-ia-msg-user`, `.hn-ia-msg-assistant`; el último
  turno del asistente muestra la tarjeta de propuesta actual (reutilizar `iaResultCard`). Las
  propuestas viejas no ofrecen “Aplicar”.
- Tarjeta de ruta activa arriba del hilo si `ui.active()`: código, próximo waypoint, faltan nm y
  posición. La **primera** consulta de una conversación nueva incluye `context.activeRoute` con
  código, variante, capítulo, posición, próximo waypoint (`activeNav`), `remainingNm` y los
  waypoints restantes desde el próximo (máx. 24; sin posición, todos, máx. 24). Las consultas
  siguientes de la misma conversación no lo reenvían: el Worker usa el snapshot guardado.
- Botón “Aplicar ruta” en la propuesta actual: crear la ruta propia, dejarla activa
  (`followOwn`/equivalente), borrar el hilo online, borrar `hn.aiConversation`, generar una
  conversación nueva, cambiar a la vista de la ruta activa. El hilo no se borra en cada vuelta:
  solo al aplicar o con “Borrar historial”.
- Botón “Borrar historial” visible cuando hay turnos: `deleteChatHistory`, limpiar el hilo y
  crear conversación nueva; no toca la ruta activa ni la posición. Es el único borrado manual.
- Mantener “Descargar GPX” con la propuesta hidratada. Si `hydrateProposal` devuelve `null`, no
  mostrar “Aplicar ruta” ni GPX.
- No romper el flujo actual de evidencia, hidratación, avisos ni `loadLandmask` una sola vez.

Tests/aceptación:
- Worker: POST guarda y devuelve turnos; segunda consulta incluye la propuesta anterior en el
  contexto del modelo y no reemplaza el snapshot de ruta activa; GET devuelve; DELETE borra; sin
  `AI_CHAT` funciona y avisa; TTL de 1 hora y tope de 20; CORS con DELETE.
- `ai-chat.test.ts`: normalización, recorte, última propuesta, contexto.
- `ai-client.test.ts`: POST/GET/DELETE y errores.
- `web/smoke.mjs`: mockear `GET /v1/chat` con hilo vacío para que el smoke no dependa del deploy
  del Worker; seguir verificando `.hn-ia-input`, intro y “Workers AI sí”.
- `cd web && npm test` verde; `node --test worker/test/*.test.ts` verde;
  `bash scripts/build-web.sh`; `bash scripts/budget.sh`; `npx tsc --noEmit -p web/tsconfig.json`.
- Commit `AI-CHAT.1: chat con historial anónimo y ruta activa`, push a `origin/main`.
- Verificar `Deploy to GitHub Pages` y `deploy-worker` en success. Si el token de CI no puede
  desplegar el binding KV, anotar en `BLOCKERS.md` qué permiso falta y no inventar alternativas.

Al terminar: tests, build, commit, push, verificar CI y escribir `Status:done` como última línea
de este archivo.

Status:done
