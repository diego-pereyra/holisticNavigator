ADELANTE

TAREA ÚNICA: AI-ROUTE.1 — Propuesta marina sin cruzar tierra.

Contexto: AI-FE.6 deja la evidencia y la mejor fecha. Falta que la propuesta de la IA no trace una
recta sobre tierra: el navegante pide una vuelta marina basada en las rutas que ya tiene cargadas.
La IA no debe calcular waypoints nuevos; el front debe hidratar la propuesta con la geometría del
catálogo y validar el resultado con la máscara de tierra.

Archivos permitidos:
- `web/src/core/ai-route.ts` (nuevo) y `web/src/core/ai-route.test.ts` (nuevo).
- `web/src/core/route-proposal.ts` y `web/src/core/route-proposal.test.ts` si hace falta preservar
  fuentes al convertir.
- `web/src/ui/app.ts`: hidratar/validar la respuesta antes de mostrarla y crear la ruta.
- `SEMAFORO.md`: solo `Status:done` al final.
- No tocar `docs/`, `AGENTS.md`, `queue/`, `BLOCKERS.md`, `.opencode/`, `sponsors/`, ni cambios
  ajenos. No implementar BUG-NAV.1.

Lógica (`ai-route.ts`, pura):
- `hydrateProposal(proposal, details, landmask?)` devuelve `{ proposal, warnings }`.
- Si `proposal.base` coincide con el id de una variante (p. ej. `AN98A`) o con un código de ruta,
  reemplazar los waypoints del LLM por los waypoints exactos de esa variante del catálogo. Conservar
  `departureWindow`, `constraints`, `sources` y `explanation`; ajustar `op:"derive"` y `base` al id
  de la variante. Agregar un aviso si hubo reemplazo.
- Si no hay `base` o no coincide, validar cada tramo con la máscara de tierra: muestrear el tramo
  cada ~10 nm y rechazar si algún punto cae en tierra o a menos de 0,5 nm de la costa.
- Si el tramo cruza tierra, buscar la variante del catálogo cuyos extremos estén más cerca del
  origen y destino de la propuesta; usar sus waypoints y avisar “Ajusté la propuesta a la ruta
  AN98A para no cruzar tierra”. Si no hay ninguna variante razonable, devolver `proposal: null` y
  un aviso claro: no se crea una ruta que cruce tierra.
- No cargar red dentro de la lógica pura. El DOM/`loadLandmask` queda en la UI.

UI (`app.ts`):
- Después de `askRouteProposal`, llamar a `hydrateProposal` con los facts ya cargados para la
  evidencia. Cargar la máscara una sola vez (`loadLandmask`) si hay una propuesta sin base.
- Mostrar los avisos de hidratación junto a los avisos del servidor.
- Si `proposal` es `null`, no mostrar “Crear ruta” ni “Descargar GPX”; mostrar el motivo y sugerir
  elegir una ruta del catálogo.
- “Crear ruta” y “Descargar GPX” usan la propuesta hidratada, no la cruda del LLM.

Tests/aceptación:
- `ai-route.test.ts`:
  - propuesta con `base:"AN98A"` y waypoints inventados → usa los waypoints reales de AN98A;
  - propuesta `new` con un tramo que cruza tierra → se reemplaza por una variante del catálogo o
    se rechaza con aviso;
  - propuesta segura sin base → se conserva;
  - no se pierden `departureWindow`, `sources` ni `explanation`.
- `cd web && npm test` verde; `bash scripts/build-web.sh`; `bash scripts/budget.sh`;
  `npx tsc --noEmit -p web/tsconfig.json`.
- Commit `AI-ROUTE.1: propuesta marina sin cruzar tierra`, push a `origin/main`.
- Verificar `Deploy to GitHub Pages` en success.

Al terminar: tests, build, commit, push, verificar CI y escribir `Status:done` como última línea
de este archivo.

Status: ready
Status:done
