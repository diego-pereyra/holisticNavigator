ADELANTE

TAREA ÚNICA: AI-DATA.2 — Completar el round-trip de `RouteProposal` (fuentes, extremos y explicación).

Contexto: AI-DATA.1 implementó `RouteProposal`, validación, `proposalToOwnRoute`, `proposalToGpx`
y `parseProposalGpx`. Quedó incompleto: el contrato declara `sources` a nivel propuesta, pero la
interfaz no lo tiene ni lo serializa; `origin`, `destination` y `explanation` tampoco sobreviven
al GPX. Completar eso sin tocar Worker ni UI. AI-FE.2 sigue en validación.

Archivos:
- `web/src/core/route-proposal.ts`
- `web/src/core/route-proposal.test.ts`
- No tocar `web/src/ui/`, `web/public/proto/`, `AGENTS.md`, `docs/` ni `queue/`.

Cambios:
1. Agregar `sources: ProposalSource[]` obligatorio a `RouteProposal` (puede ser arreglo vacío).
2. Validar `sources` a nivel propuesta con la misma función que las fuentes de waypoint.
3. Serializar en `proposalToGpx`, dentro de `<hn:proposal>`:
   - `<hn:origin name="..." lat="..." lon="..."/>` si existe;
   - `<hn:destination .../>` si existe;
   - `<hn:sources>` con `<hn:source type="..." ref="..." label="..."/>` repetibles;
   - `<hn:explanation>texto escapado</hn:explanation>` si existe.
4. Parsear esos campos en `parseProposalGpx` y devolverlos en `RouteProposal`.
5. Actualizar tests: propuesta completa con `sources`; round-trip conserva `sources`, `origin`,
   `destination` y `explanation`. Actualizar `minimalProposal`/`sampleProposal` con `sources`.
6. No romper `proposalToOwnRoute` ni el round-trip de `ownRouteToGpx`.

Criterio de aceptación:
- `bash scripts/build-web.sh` OK.
- `cd web && npm test` (278 actuales + ajustes; E13.1 ~60 s, timeout amplio).
- `tsc --noEmit` si el repo lo permite.

Commit: `AI-DATA.2: completar RouteProposal`.

Al terminar: `npm test` en `web/`, build, commit, `git push origin main` y escribir
`Status:done` como última línea de este archivo.

Status:done
