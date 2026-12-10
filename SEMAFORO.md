ADELANTE

TAREA ÚNICA: AI-FE.6 — Evidencia de rutas cercanas y mejor fecha.

Contexto: AI-FE.5 ya está deployado. El panel IA manda solo la ruta seleccionada y una evidencia
mínima, así que “¿cuál es la mejor fecha para ir de Panamá a Miami según Cornell?” no usa la ficha
AN98 ni sus meses. La cercanía de rutas ya existe (`resolveContext`/`nearestOnTrack`); lo que falta
es armar el paquete con las rutas del catálogo que corresponden a la pregunta y con los dos
waypoints de cada ruta que se aproximan a salida y llegada. La IA no debe inventar waypoints: si
hay ruta del catálogo, usa sus waypoints exactos y cita la fuente.

Archivos permitidos:
- `web/src/core/ai-evidence.ts` (nuevo) y `web/src/core/ai-evidence.test.ts` (nuevo).
- `web/src/platform/catalog.ts`: si hace falta, cargar facts de varias rutas sin repetir fetch.
- `web/src/ui/app.ts`: armar evidencia antes de `askRouteProposal` y mostrarla en el estado.
- `worker/src/prompt.ts` y `worker/test/prompt.test.ts`: reglas de fechas y waypoints.
- `SEMAFORO.md`: solo `Status:done` al final.
- No tocar `docs/`, `AGENTS.md`, `queue/`, `BLOCKERS.md`, `.opencode/`, `sponsors/`,
  `web/public/proto/`, ni cambios ajenos. No implementar BUG-NAV.1 ni AI-ROUTE.1.

Retrieval (`ai-evidence.ts`, lógica pura):
- Normalizar texto a minúsculas y sin acentos. Puntuar entradas del índice por coincidencia en
  `code`, `title`, `from`, `to`, `region` y `searchNames`.
- `selectEvidenceEntries(index, message, selectedCode?, limit = 3)`: devuelve hasta 3 entradas
  ordenadas. La ruta seleccionada va primero si existe. Para “Panamá a Miami”, AN98 debe quedar
  primero; si la dirección no es clara, incluir también AN114 pero detrás.
- `buildEvidence(details, message, selectedCode?)`: devuelve `AiEvidence[]` con `type:"catalogo"`,
  `ref` = código, `label` = título y `excerpt` JSON compacto. El excerpt debe incluir:
  `code`, `title`, `from`, `to`, `when` (`bestEs`, `bestMonths`, `stormsEs`, `stormMonths`,
  `zones`), `tip`, `chapterTip`, y `nearStartWp`/`nearEndWp` con los dos waypoints de la variante
  más cercanos a las coordenadas de salida y llegada. Para obtener esas coordenadas, usar el primer
  y último waypoint de la variante de referencia; si el tramo entre ambos es más chico que la ruta
  completa, incluir solo los waypoints de ese tramo. No incluir todos los waypoints de todas las
  variantes si no hacen falta.
- No inventar datos: si no hay coincidencia, devolver `[]` y dejar que el Worker responda sin
  fuentes.

UI (`app.ts`):
- En `consultar`, antes de llamar a `askRouteProposal`, seleccionar entradas y cargar sus facts con
  `loadFact` (o el helper de `platform/catalog.ts`). Armar `evidence` con `buildEvidence`.
- Poner en `status` un texto breve con las rutas consideradas, por ejemplo
  `Rutas consideradas: AN98, AN114`, antes de `Consultando…`.
- Mantener el resto del flujo y el contrato `AiAskInput` sin cambios. No llamar a `/v1/proposal`
  en tests.

Prompt del Worker:
- Agregar reglas explícitas: para preguntas de mejor fecha, usar `when.bestMonths`,
  `when.stormMonths` y los textos `bestEs`/`stormsEs` de la evidencia; devolver
  `departureWindow` coherente y citar la ruta. No inventar meses ni fuentes.
- Si la evidencia trae waypoints de una ruta del catálogo, copiarlos exactamente, usar
  `op:"derive"` y `base` = id de variante (o código de ruta si no hay variante). No inventar
  coordenadas ni cruzar tierra: elegir una variante del catálogo.
- Si no hay waypoints en la evidencia, devolver `op:"new"` con origen y destino y explicar que
  falta una ruta cargada; no rellenar con coordenadas inventadas.

Tests/aceptación:
- `ai-evidence.test.ts` con `web/public/catalog/index.json` y `web/public/catalog/facts/AN.jsonl`:
  “¿Cuál es la mejor fecha para ir de Panamá a Miami según Cornell?” incluye AN98; el excerpt
  contiene `bestMonths`, `stormMonths`, `Cristobal` y `Miami`; “panama miami” funciona sin
  acentos; la ruta seleccionada se incluye; sin coincidencia devuelve `[]`.
- `worker/test/prompt.test.ts`: el prompt menciona `bestMonths`/`stormMonths`, prohíbe inventar
  coordenadas y pide usar los waypoints del catálogo.
- `cd web && npm test` verde; `cd worker && npm test` verde.
- `source scripts/env.sh && bash scripts/build-web.sh` OK; `bash scripts/budget.sh` OK;
  `npx tsc --noEmit -p web/tsconfig.json` OK.
- Commit `AI-FE.6: evidencia de rutas cercanas`, push a `origin/main`.
- Verificar que `deploy-worker` y `Deploy to GitHub Pages` queden `completed success` para el
  commit.

Al terminar: tests, build, commit, push, verificar CI y escribir `Status:done` como última línea
de este archivo.

Status:done
