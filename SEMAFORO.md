ADELANTE

TAREA ÚNICA: AI-FE.4 — Panel IA dentro de la app real.

Contexto: el Worker `hn-ai` está deployado (`/health` con `workersAi:true` y `nim:true`), el
cliente puro `web/src/core/ai-client.ts` ya existe y la consola demo ya tiene modo real opt-in.
Falta llevar la IA a la app: una pestaña “IA” en la hoja, consultar el Worker, mostrar la
propuesta y crear una ruta propia **solo con confirmación explícita**. No se toca la consola
demo ni el Worker.

Archivos permitidos:
- `web/src/ui/app.ts`: pestaña `ia`, `renderIa`, ruteo en `renderSheet`, imports.
- `web/src/ui/routes-own.ts`: `createOwnFromProposal` (usa `proposalToOwnRoute`).
- `web/src/core/route-proposal.ts`: corregir el atributo `to` duplicado en `proposalToGpx`.
- `web/src/core/route-proposal.test.ts`: test del GPX válido.
- `web/src/ui/ia.structure.test.ts` (nuevo, si aporta): guardia de estructura.
- `web/public/app.css`: estilos del panel IA.
- `SEMAFORO.md`: solo `Status:done` al final.
- No tocar `web/public/proto/`, `worker/`, `docs/`, `AGENTS.md`, `queue/`, ni cambios ajenos
  (`.opencode/`, `BLOCKERS.md`, `sponsors/`).

Bug obligatorio en `proposalToGpx`:
- En el bloque de `departureWindow.to` se hace `windowAttrs.push(...)` dos veces. Dejar una sola
  y agregar un test que verifique que `<hn:departureWindow ...>` tiene exactamente un `to="..."`
  y que el GPX sigue haciendo round-trip con `parseProposalGpx`.

UI:
- `type TabName` incluye `"ia"`.
- En `renderSheet`, la pestaña `ia` se renderiza **antes** de los estados de catálogo
  (`loading`/`failed`), porque la IA no depende del catálogo.
- En `names` agregar `{ id: "ia", label: "IA" }` al final (después de Travesía).
- `renderIa(ui, body, cleanup)`:
  - Intro breve: “Pedí una travesía. Preparo una propuesta; no la aplico sin tu confirmación.”
  - Estado de conexión: usa `aiHealth()` al montar; muestra “Workers AI sí/no · NIM sí/no” o
    “Servidor IA sin respuesta”. Si `navigator.onLine === false`, muestra “Sin conexión”.
  - Campo de texto (textarea o input) con placeholder de ejemplo y botón “Consultar”.
  - Al consultar:
    - No consultar si el texto está vacío o si ya hay una consulta en curso.
    - Deshabilitar campo y botón; mostrar “Consultando…”.
    - Construir `context` con posición actual (`{lat, lon}` o `null`), mes (`MONTH_NAME`) y ruta
      seleccionada (`{code, title}` si existe).
    - Construir `evidence`: si hay ruta del catálogo seleccionada, un único
      `{type:"catalogo", ref: code, label: title}`; si no, `[]`.
    - Llamar `askRouteProposal({message, context, evidence})`.
    - En error, mostrar mensaje claro en español rioplatense según `AiError.code`; nunca romper
      la app. `network`/`provider_unavailable`/`rate_limited`/`invalid_request`/`invalid_response`.
    - Al salir de la pestaña, ignorar respuestas tardías (`cleanup` con flag `alive`).
  - Resultado:
    - Proveedor y modelo.
    - Waypoints: nombre, rol, `lat, lon` con 4 decimales, obligatorio/opcional.
    - Fuentes: `tipo · ref` o `tipo · label (ref)`.
    - `explanation` y `warnings` si existen.
    - Botón “Crear ruta” (primario): llama `createOwnFromProposal(ownCtx(ui), proposal)`, cambia
      a la pestaña “Rutas” y deja abierta la ficha de la ruta nueva. Aclarar que la ruta original
      no se modifica.
    - Botón “Descargar GPX”: `proposalToGpx(proposal)` + `downloadText("propuesta-ia.gpx",
      "application/gpx+xml", gpx)`.
    - Botón “Descartar”: limpia el resultado.
  - No persistir prompts, respuestas ni conversación. No `localStorage`.

`createOwnFromProposal(ctx, proposal)` en `web/src/ui/routes-own.ts`:
- Importa `proposalToOwnRoute` y `type RouteProposal`.
- Crea con `newId()`, agrega a `ownRoutes`, guarda con `saveOwnRoute(ctx.store, r)` y llama
  `openOwnEditor(ctx, r)`. Devuelve la ruta.

Estilos:
- Agregar en `web/public/app.css` clases acotadas `.hn-ia...` usando variables existentes
  (`--hn-panel-2`, `--hn-line`, `--hn-muted`, `--hn-accent`, `--hn-error`). El textarea no debe
  romper el ancho de la hoja. Los botones usan `hn-btn`/`hn-btn-primary`.

Tests/aceptación:
- `cd web && npm test` verde.
- `source scripts/env.sh && bash scripts/build-web.sh` OK.
- `bash scripts/budget.sh` OK si aplica.
- `npx tsc --noEmit -p web/tsconfig.json` si está disponible.
- Test de estructura: existe la pestaña `ia`, `renderIa`, `createOwnFromProposal`, y `renderIa`
  usa `askRouteProposal` sin `fetch(` directo.
- No browser headless.

Commit: `AI-FE.4: panel IA en la app`.

Al terminar: tests, build, commit, `git push origin main` y escribir `Status:done` como última
línea de este archivo.

Status:done
