ADELANTE

TAREA ÚNICA: AI-CHAT.1b — Typecheck limpio del chat.

Contexto: BUG-NAV.1 se cerró con tests/build/CI verdes, pero la revisión del arquitecto encontró
dos errores preexistentes de `tsc` en `web/src/ui/app.ts`, herederos de AI-CHAT.1. La aceptación
de AI-CHAT.1 exigía `npx tsc --noEmit -p web/tsconfig.json` verde y no lo está. Son errores de
tipado, no de comportamiento:

- `src/ui/app.ts(2536,11): error TS6133: 'active' is declared but its value is never read.`
- `src/ui/app.ts(2773,37): error TS2345: ... activeRoute?: {} ... no es asignable a
  Record<string, unknown> | undefined`.

Archivos permitidos:
- `web/src/ui/app.ts` (únicamente las dos correcciones de tipado).
- `SEMAFORO.md`: solo `Status:done` al final.
- No tocar `AGENTS.md`, `docs/`, `queue/`, `BLOCKERS.md`, `.opencode/`, `sponsors/`, ni cambios
  ajenos. No tocar `web/src/core/navigation.ts` ni repetir BUG-NAV.1.

Correcciones:
1. En `renderActive`, quitar la declaración `const active = ui.active();` si no se usa, o usarla
   solo si es necesaria para preservar el comportamiento actual. No cambiar la lógica de la tarjeta.
2. En `consultar`, el objeto enviado a `askRouteChat` debe tipar `activeRoute` como
   `Record<string, unknown>`. `context.activeRoute` sale de `Record<string, unknown>` y por eso
   se infiere `{}`. Usar una variable local tipada (p. ej. `activeRouteForAi`) asignada desde
   `snapshot` o `rememberedRoute`, y pasarla en el spread; mantener exactamente el comportamiento
   actual: el snapshot vigente manda, si no hay snapshot usa el recordado, si no hay ninguno no
   manda la clave. No cambiar prompts, mensajes, claves ni la UI.

Aceptación:
- `cd web && npx tsc --noEmit -p tsconfig.json` termina sin errores (ejecutar `source scripts/env.sh`
  antes; el `npx` de la raíz es un shim roto, usar el de `web/`).
- `cd web && npm test`, `bash scripts/build-web.sh`, `bash scripts/budget.sh` verdes.
- `git diff` del commit toca solo `web/src/ui/app.ts` y `SEMAFORO.md`.
- Commit `AI-CHAT.1b: typecheck limpio del chat`, push a `origin/main`, `Deploy to GitHub Pages`
  en success.
- Escribir `Status:done` como última línea de este archivo y parar (el hook no está corriendo).

Al terminar: tests, build, commit, push, verificar CI y escribir `Status:done` como última línea
de este archivo.

Status: ready
