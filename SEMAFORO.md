ADELANTE

TAREA ÚNICA: AI-DATA.1 — Contrato `RouteProposal` + GPX con extensiones `hn:`.

Contexto: antes del Worker hace falta fijar el formato de intercambio entre la IA y el front.
El GPX actual pierde `mandatory`; la IA no debe generar geometría completa ni XML a mano. Esta
tarea implementa solo el contrato puro y la conversión/validación, sin Worker ni UI. AI-FE.2
sigue en validación y no se toca.

Archivos:
- Nuevo `web/src/core/route-proposal.ts`.
- Nuevo `web/src/core/route-proposal.test.ts`.
- Modificar `web/src/core/routes-own.ts` solo para que `ownRouteToGpx` exporte `hn:mandatory`.
- Modificar `web/src/core/routes-own.test.ts` si hace falta.
- No tocar `web/src/ui/`, `web/src/main.ts`, `web/public/proto/`, `AGENTS.md`, `docs/` ni `queue/`.

Contrato `RouteProposal` (versión 1):
- `version: 1`
- `op: "new" | "derive" | "optimize"`
- `base: string | null` (código/variante de ruta base; obligatorio para `derive`/`optimize`)
- `origin?`, `destination?` con `name`, `lat`, `lon`
- `departureWindow?: { from?: string; to?: string }`
- `arrivalDeadline?: string`
- `waypoints: { name, lat, lon, role, mandatory, sources? }[]`
- `role: "origin" | "destination" | "approach" | "via" | "anchor" | "maneuver" | "optional"`
- `constraints?: { maxWindKn?: number; maxWaveM?: number; maxBoatSpeedKn?: number }`
- `sources: { type: "libro" | "catalogo" | "internet" | "pronostico" | "polar"; ref: string; label?: string }[]`
- `explanation?: string`

Validación pura:
- `parseRouteProposal(input: unknown): { ok: true; proposal } | { ok: false; errors: string[] }`.
- Rechazar versión distinta de 1, `op` inválido, base faltante en `derive/optimize`, menos de
  2 waypoints, coordenadas no finitas/fuera de rango, nombre vacío, `role` inválido, `mandatory`
  no booleano y fuentes mal formadas.
- Aceptar waypoints opcionales y obligatorios; no exigir que el primero/último sea obligatorio.

Conversión:
- `proposalToOwnRoute(proposal, id, now?)`: crea una `OwnRoute` nueva con los waypoints y el
  flag `mandatory` del contrato; recalcula distancia. No toca ninguna ruta existente.
- `proposalToGpx(proposal)`: GPX 1.1 con `<rte>`/`<rtept>` y extensiones:
  - namespace `xmlns:hn="https://holisticnavigator.app/ns/1"`;
  - por waypoint: `<hn:mandatory>`, `<hn:role>` y `<hn:source>` repetible;
  - a nivel ruta: `<hn:proposal version="1" op="..." base="...">` con deadline/ventana/constraints
    como texto simple.
- `parseProposalGpx(xml): RouteProposal | null`: lee `<rte>`/`<rtept>` y las extensiones `hn:`;
  si faltan extensiones, todos los waypoints nacen obligatorios (compatible con GPX de otras apps).
- `ownRouteToGpx`: agregar `xmlns:hn` y `<extensions><hn:mandatory>true|false</hn:mandatory></extensions>`
  en cada `<rtept>`. Mantener `<name>` y coordenadas como están.
- Round-trip: `proposalToGpx` → `parseProposalGpx` conserva op, base, waypoints, mandatory, role,
  sources, deadline y constraints. `ownRouteToGpx` → `parseProposalGpx` conserva mandatory.

Tests obligatorios:
- Rechazos de validación (cada caso).
- `proposalToOwnRoute` crea `MIA-*`, conserva mandatory y calcula distancia.
- GPX con y sin extensiones; escape XML; round-trip de propuesta.
- `ownRouteToGpx` conserva mandatory true/false y no rompe el test E11.4 existente.
- No dependencias nuevas.

Criterio de aceptación:
- `bash scripts/build-web.sh` OK.
- `cd web && npm test` 262/262 + tests nuevos (puede subir el total).
- `npx tsc --noEmit` si el repo lo permite; si no, build ya valida.

Commit: `AI-DATA.1: contrato RouteProposal y GPX hn`.

Al terminar: `npm test` en `web/`, build, commit, `git push origin main` y escribir
`Status:done` como última línea de este archivo.

Status:done
