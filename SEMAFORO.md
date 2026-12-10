ADELANTE

TAREA ÚNICA: AI-FE.5 — Smoke del panel IA y guardia de doble creación.

Contexto: AI-FE.4 ya está deployado (`ec28b74`), la pestaña “IA” existe y Pages quedó verde
(`48558731062`). Falta que el smoke de browser real en CI abra esa pestaña y falle si el panel no
monta. Además, “Crear ruta” debe deshabilitarse al primer clic para que un doble toque no cree
dos rutas propias.

Archivos permitidos:
- `web/smoke.mjs`: abrir la pestaña IA y verificar el panel.
- `web/src/ui/app.ts`: deshabilitar “Crear ruta” al primer clic.
- `web/src/ui/ia.structure.test.ts`: guardia de la deshabilitación.
- `SEMAFORO.md`: solo `Status:done` al final.
- No tocar `web/public/proto/`, `worker/`, `docs/`, `AGENTS.md`, `queue/`, ni cambios ajenos
  (`.opencode/`, `BLOCKERS.md`, `sponsors/`).

Smoke (`web/smoke.mjs`):
- Antes de `page.goto`, interceptar SOLO `https://hn-ai.cerca-shopping.workers.dev/health` con
  `page.route(...)` y responder 200:
  `{"ok":true,"service":"hn-ai","contract":1,"providers":{"workersAi":true,"nim":true}}`.
  Esto evita depender de red/rate limit; el Worker real ya se verifica en `deploy-worker.yml`.
- Después de confirmar que la app montó, hacer clic en el botón de pestaña con texto exacto `IA`.
- Esperar `.hn-ia-input` con `state: "attached"` (la hoja puede seguir en `peek`; no hace falta
  expandirla).
- Verificar que `.hn-ia-intro` contiene “no la aplico sin tu confirmación”.
- Esperar a que `.hn-ia-health` contenga “Workers AI sí” (la respuesta mockeada resuelve).
- Si algo falla, agregarlo a `problems` con mensajes claros; el smoke debe seguir cerrando el
  browser y fallando con `SMOKE FAIL`.
- Mantener el screenshot `smoke.png` al final.
- No hacer clic en “Consultar”: no se llama a `/v1/proposal` en CI.

UI:
- En `iaResultCard`, el handler de “Crear ruta” debe poner `crear.disabled = true` antes de llamar
  `createOwnFromProposal(...)`, para que un segundo clic no cree otra ruta.
- No cambiar el resto del flujo.

Test de estructura:
- En `web/src/ui/ia.structure.test.ts`, agregar una aserción de que el handler de “Crear ruta”
  incluye `crear.disabled = true` antes de `createOwnFromProposal`.

Tests/aceptación:
- `cd web && npm test` verde.
- `source scripts/env.sh && bash scripts/build-web.sh` OK.
- `bash scripts/budget.sh` OK.
- `npx tsc --noEmit -p web/tsconfig.json` OK.
- Commit `AI-FE.5: smoke del panel IA`, push a `origin/main`.
- Verificar que el run de `Deploy to GitHub Pages` para el commit quede `completed success`;
  el smoke tiene que pasar en CI.

Al terminar: tests, build, commit, push, verificar CI y escribir `Status:done` como última línea
de este archivo.

Status:done
