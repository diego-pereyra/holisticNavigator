ADELANTE

TAREA ÚNICA: AI-BE.2 — Cliente HTTP puro del front para el Worker `hn-ai`.

Contexto: AI-BE.1 dejó el Worker `https://hn-ai.cerca-shopping.workers.dev` con `/health` OK
(`workersAi:true`, `nim:true`) y `POST /v1/proposal` devolviendo `RouteProposal` v1. Falta el
cliente que el front usará para hablar con ese Worker. Esta tarea es **solo lógica pura** en
`web/src/core/`: sin UI, sin tocar la consola demo, sin Worker y sin dependencias nuevas.

Archivos:
- Nuevo `web/src/core/ai-client.ts`.
- Nuevo `web/src/core/ai-client.test.ts`.
- No tocar `web/src/ui/`, `web/public/proto/`, `worker/`, `AGENTS.md`, `docs/` ni `queue/`.
- AI-FE.2 sigue en validación: no modificar la consola.

Contrato del cliente:
- `export const AI_ENDPOINT = "https://hn-ai.cerca-shopping.workers.dev";`
- `export const AI_CONTRACT_VERSION = 1;`
- `export type AiProvider = "workers-ai" | "nim";`
- `export type AiEvidenceType = "libro" | "catalogo" | "internet" | "pronostico" | "polar";`
- `export interface AiEvidence { type: AiEvidenceType; ref: string; label?: string; excerpt?: string }`
- `export interface AiAskInput { message: string; context?: Record<string, unknown>; evidence?: AiEvidence[] }`
- `export interface AiAnswer { proposal: RouteProposal; provider: AiProvider; model: string; warnings: string[] }`
- `export type AiErrorCode = "invalid_request" | "rate_limited" | "provider_unavailable" | "invalid_response" | "network";`
- `export class AiError extends Error { code: AiErrorCode; status?: number }`
- `export async function askRouteProposal(input: AiAskInput, options?: AiClientOptions): Promise<AiAnswer>`
- `export async function aiHealth(options?: AiClientOptions): Promise<{ ok: boolean; providers: { workersAi: boolean; nim: boolean } }>`
- `AiClientOptions = { endpoint?: string; fetchImpl?: typeof fetch; timeoutMs?: number }`
  (por defecto `AI_ENDPOINT`, `fetch`, 45_000 ms).

Comportamiento:
- `askRouteProposal` hace `POST ${endpoint}/v1/proposal` con `Content-Type: application/json`,
  body `{ message, context: context ?? {}, evidence: evidence ?? [] }`.
- Valida la respuesta con `parseRouteProposal` importado de `./route-proposal.ts`; si no valida,
  `AiError("invalid_response", "La propuesta del servidor no es válida.")`.
- Exige `provider` `"workers-ai" | "nim"`, `model` string y `warnings` arreglo de strings; si no,
  `invalid_response`.
- Traduce errores HTTP: 400 `invalid_request`, 413 `invalid_request`, 429 `rate_limited`,
  502/503/504 `provider_unavailable`, otros `provider_unavailable`. Mensajes en español
  rioplatense, sin siglas internas. No incluir cuerpo crudo del servidor.
- Timeout con `AbortController` y `setTimeout`; al vencer aborta y lanza `AiError("network",
  "El servidor de IA no respondió a tiempo.")`. Limpiar siempre el timer (`finally`).
- Error de red/`fetch` rechazado: `AiError("network", "No pude hablar con el servidor de IA.")`.
- No loggear ni exponer la clave NIM (el front no la tiene).
- `aiHealth` hace `GET ${endpoint}/health`, exige 200 y `{ ok: true, providers: { workersAi, nim } }`;
  si falla devuelve `{ ok: false, providers: { workersAi: false, nim: false } }` (no lanza).
- No persistir nada, no usar `localStorage`, no tocar el DOM.

Tests obligatorios (`node:test`, con `fetchImpl` inyectado, sin red):
- Éxito: respuesta válida con `RouteProposal` y `sources`; verifica método, URL, headers y body.
- Propuesta inválida → `invalid_response`.
- `provider`/`model`/`warnings` inválidos → `invalid_response`.
- 400, 429, 502 y error de red → códigos correctos.
- Timeout: `fetchImpl` que nunca resuelve y `timeoutMs` corto → `network`; verificar que aborta.
- `aiHealth` OK y caído.
- No usa dependencias nuevas ni `node:test` con red.

Criterio de aceptación:
- `cd web && npm test` verde (278 base + nuevos; E13.1 ~60 s, timeout amplio).
- `source scripts/env.sh && bash scripts/build-web.sh` OK.
- `npx tsc --noEmit -p web/tsconfig.json` si está disponible; si no, build.
- Ningún cambio fuera de `web/src/core/ai-client.ts` y `web/src/core/ai-client.test.ts` y este
  `SEMAFORO.md` (solo `Status:done` al final).

Commit: `AI-BE.2: cliente HTTP del Worker de IA`.

Al terminar: tests, build, commit, `git push origin main` y escribir `Status:done` como última
línea de este archivo.

Status:done
