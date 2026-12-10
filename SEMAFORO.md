ADELANTE

TAREA ÚNICA: AI-FE.3 — Modo “servidor real” opt-in en la consola IA.

Contexto: el Worker `https://hn-ai.cerca-shopping.workers.dev` ya está deployado y el CI carga
el secreto NIM (`/health` da `workersAi:true` y `nim:true`). El cliente puro
`web/src/core/ai-client.ts` ya existe y tiene tests. La consola `web/public/proto/ai-console.html`
sigue siendo una demo simulada. Esta tarea agrega un modo real **sin cambiar el modo demo por
defecto**; la demo visual que se está validando debe quedar intacta al abrir la consola.

Objetivo:
- La consola abre en modo **Demo** como hoy.
- Un botón en la cabecera permite pasar a **Servidor real** y volver a Demo.
- En modo real, el texto que escribe la persona se envía con `askRouteProposal` al Worker.
- La respuesta se muestra en el chat con waypoints, fuentes, explicación y avisos.
- Se puede descargar la propuesta como GPX con `proposalToGpx` (sin guardar nada).
- Si el Worker falla, se muestra un mensaje claro; nunca se rompe la consola.
- El modo real consulta `aiHealth` al entrar y muestra si Workers AI / NIM están disponibles.

Archivos permitidos:
- Nuevo `web/src/proto/ai-console-real.ts` (entry que expone el cliente en `window`).
- Nuevo test de estructura `web/src/proto/ai-console.structure.test.ts` (si aporta).
- `web/public/proto/ai-console.html` (solo lo necesario para el modo real).
- `scripts/build-web.sh` (bundle del entry).
- `SEMAFORO.md` (solo `Status:done` al final).
- No tocar `web/src/core/ai-client.ts`, `web/src/ui/`, `worker/`, `docs/`, `AGENTS.md`, `queue/`
  ni los cambios ajenos (`.opencode/`, `BLOCKERS.md`, `sponsors/`).

Diseño concreto:
- `web/src/proto/ai-console-real.ts`:
  - Importa `AI_ENDPOINT`, `askRouteProposal`, `aiHealth` desde `../core/ai-client.ts`.
  - Importa `proposalToGpx` desde `../core/route-proposal.ts`.
  - Expone `window.hnAiReal = { endpoint: AI_ENDPOINT, ask: askRouteProposal, health: aiHealth, gpx: proposalToGpx }`.
  - Sin DOM, sin estado, sin secretos.
- `scripts/build-web.sh`: agregar
  `"$ESBUILD" web/src/proto/ai-console-real.ts --bundle --minify --format=esm --target=es2020 --outfile=web/dist/ai-console-real.js`.
- `ai-console.html`:
  - Cargar `<script type="module" src="../ai-console-real.js"></script>`.
  - Agregar botón `#mode-toggle` en `.head-actions`, antes de “Simular sin red”, con texto
    “Modo: demo”. Al pasar a real: “Modo: servidor real”; el `eyebrow` pasa a “Capa IA · servidor
    real” y el chip de demo a “servidor real”. Volver a demo restaura todo.
  - Mantener el flujo demo existente sin cambios de comportamiento.
  - En modo real, `resetConversation` muestra una intro distinta y sin escenarios simulados.
  - En modo real, `sendTyped`:
    - Bloquea el composer y el botón mientras consulta.
    - Agrega el mensaje del usuario.
    - Agrega una burbuja “Consultando el servidor real…”.
    - Llama `window.hnAiReal.ask({ message: text, evidence: [] })`.
    - Si responde: reemplaza la burbuja por el resultado.
    - Si falla: reemplaza por un mensaje de error en español rioplatense, según `error.code`.
    - Siempre libera composer/botón.
  - Resultado real:
    - Título “Propuesta del servidor real”.
    - `provider` y `model` visibles.
    - Lista de waypoints: nombre, rol, `lat, lon` con 4 decimales, “obligatorio”/“opcional”.
    - Fuentes: chips `tipo · ref` (si `label`, `tipo · label (ref)`).
    - `explanation` como párrafo.
    - `warnings` como nota.
    - Botón “Descargar GPX” que usa `window.hnAiReal.gpx(answer.proposal)` y descarga
      `propuesta-hn.gpx` con `Blob`/`URL.createObjectURL`; botón “Descartar” que quita la tarjeta.
  - Health: al entrar a real, llamar `window.hnAiReal.health()` y mostrar
    “Servidor real · Workers AI sí/no · NIM sí/no”. Si falla, “Servidor real sin respuesta”.
  - Offline: en modo real, “Simular sin red” sigue apagando la consola; al volver, no consultar
    automáticamente.
  - No persistir nada, no usar `localStorage`, no guardar conversación.
- Test de estructura (si se agrega): leer el HTML y verificar que existe `#mode-toggle`, que
  referencia `../ai-console-real.js` y que el modo por defecto dice “Modo: demo”.

Criterio de aceptación:
- `cd web && npm test` verde.
- `source scripts/env.sh && bash scripts/build-web.sh` OK y existe `web/dist/ai-console-real.js`.
- `npx tsc --noEmit -p web/tsconfig.json` si está disponible.
- Probar a mano en local si se puede: abrir `web/dist/proto/ai-console.html`, verificar que abre
  en Demo, pasar a Servidor real, consultar “La Paloma → Porto Belo, 2 waypoints” y descargar GPX.
  No usar browser headless.
- La demo original no cambia al abrir la consola.

Commit: `AI-FE.3: modo servidor real en la consola IA`.

Al terminar: tests, build, commit, `git push origin main` y escribir `Status:done` como última
línea de este archivo.

Status:done
