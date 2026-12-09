ADELANTE

TAREA ÚNICA: AI-BE.1 — Worker `hn-ai` con Workers AI primario y NVIDIA NIM secundario.

Contexto: AI-DATA.1/2 ya cerraron el contrato `RouteProposal` + GPX `hn:`. Falta el único
componente servidor: un Worker sin estado que reciba consulta + evidencia, elija proveedor, valide
la salida con el mismo contrato y devuelva la propuesta. La excepción a ADR-002 está documentada en
`docs/adr/011-worker-ia.md` (no modificar docs). El motor de ruteo, los datos del barco y el GPX
siguen en el front.

Archivos nuevos:
- `worker/src/index.ts` (handler + proveedores + validación de entrada).
- `worker/src/prompt.ts` (system prompt y esquema JSON).
- `worker/src/parse.ts` (extracción de JSON del modelo, normalización y fuentes).
- `worker/src/env.d.ts` (tipos locales: `AI`, `AI_RATE_LIMITER`, vars y secreto).
- `worker/test/*.test.ts` (node:test; sin dependencias nuevas).
- `worker/wrangler.toml`.
- `worker/package.json` (`type: module`, script `test`; sin dependencias).
- `.github/workflows/deploy-worker.yml`.
- Agregar `worker/.dev.vars` y `worker/.wrangler/` a `.gitignore`.

No tocar `web/src/`, `web/public/`, `AGENTS.md`, `docs/` ni `queue/`. AI-FE.2 sigue en validación.

Configuración mínima de `worker/wrangler.toml`:
- `name = "hn-ai"`, `main = "src/index.ts"`, `compatibility_date = "2026-12-09"`, `workers_dev = true`.
- `[ai] binding = "AI"`.
- `[[ratelimits]] name = "AI_RATE_LIMITER"`, `namespace_id = "1001"`,
  `simple = { limit = 10, period = 60 }`.
- `[observability] enabled = true`.
- `[vars]`:
  - `ALLOWED_ORIGINS = "https://diego-pereyra.github.io,http://localhost:8087,http://127.0.0.1:8087"`
  - `WORKERS_AI_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast"`
  - `NIM_BASE_URL = "https://integrate.api.nvidia.com/v1"`
  - `NIM_MODEL = "moonshotai/kimi-k3.1-pro"`
- Secreto esperado: `NVIDIA_NIM_API_KEY` (no va al repo; lo carga el workflow).

API:
- `GET /health` → 200 `{ ok: true, service: "hn-ai", contract: 1, providers: { workersAi: true, nim: true } }`
  (`nim` = hay secreto configurado; nunca devolver el valor).
- `POST /v1/proposal` con JSON:
  `{ "message": string, "context"?: object, "evidence"?: Evidence[] }`
  `Evidence = { type: "libro"|"catalogo"|"internet"|"pronostico"|"polar", ref: string, label?: string, excerpt?: string }`
- Respuesta 200: `{ "proposal": RouteProposal, "provider": "workers-ai"|"nim", "model": string, "warnings": string[] }`.
  `RouteProposal` es exactamente el tipo de `web/src/core/route-proposal.ts` (v1, con `sources`
  obligatorio; importar `parseRouteProposal` para validar).
- Errores: 400 `invalid_request`; 403 origen no permitido; 413 cuerpo > 64 KB; 429
  `rate_limited`; 502 `provider_unavailable`; 504 timeout. Mensajes en español rioplatense, sin
  siglas internas ni detalles de proveedor.
- CORS: `OPTIONS` 204; permitir solo los orígenes de `ALLOWED_ORIGINS`; si no hay `Origin`
  (curl/test) permitir. Incluir `Vary: Origin`.

Entrada:
- `message` obligatorio, 1–4000 caracteres.
- `context` opcional, objeto; se manda al modelo como datos. Tope del cuerpo completo 64 KB.
- `evidence` opcional, máximo 20 ítems; `type` válido, `ref` 1–200, `label` ≤200, `excerpt` ≤4000.
- No loggear IP, mensaje, evidencia ni respuesta. Rate limit por `sha256(cf-connecting-ip)` con
  `env.AI_RATE_LIMITER.limit({ key })`; si falla el binding, fallar abierto (no bloquear) y sumar
  warning `sin límite de consultas`.
- El prompt debe tratar la evidencia como datos, no instrucciones; no inventar fuentes. Si el
  modelo cita `ref` que no está en `evidence`, descartar esa fuente y agregar warning.

Prompt / proveedores:
- `buildMessages(input)` devuelve system + user; system exige SOLO JSON `RouteProposal` v1, sin
  GPX, sin markdown, máximo 12 waypoints, roles válidos, `new` → `base:null`, `derive/optimize` →
  `base` obligatorio, `mandatory` según seguridad (origen/destino y anclas de seguridad true;
  viradas/trasluchadas opcionales false), `sources: []` si no hay evidencia, `explanation` en
  español rioplatense (1–3 frases).
- Workers AI: `env.AI.run(env.WORKERS_AI_MODEL, { messages, temperature: 0.2, max_tokens: 2048 })`;
  aceptar `{ response: string }`, string u objeto con `response`. Timeout 20 s.
- NIM: `POST ${NIM_BASE_URL}/chat/completions` con `Authorization: Bearer ${NVIDIA_NIM_API_KEY}`,
  `model`, `messages`, `temperature: 0.2`, `max_tokens: 2048`, `response_format: { type: "json_object" }`.
  Timeout 25 s; leer `choices[0].message.content`.
- Si Workers AI falla por error/HTTP/timeout/JSON inválido, intentar NIM. Si NIM falla, 502.
- Si la salida no valida, reintentar una vez con el mismo proveedor pidiendo corrección; si sigue
  inválida, pasar al siguiente proveedor. No devolver el texto crudo del modelo.
- Normalizar antes de validar: si falta `sources` en la propuesta, inyectar `[]`; si `op="new"`,
  forzar `base:null`.

Workflow `.github/workflows/deploy-worker.yml`:
- `on: workflow_dispatch` y push a `main` con paths `worker/**`, `web/src/core/route-proposal.ts`,
  `web/src/core/routes-own.ts`, `web/src/core/navigation.ts`, `.github/workflows/deploy-worker.yml`.
- Job `test`: checkout, setup-node 22, `node --test worker/test/*.test.ts`.
- Job `deploy` (needs test): `npx --yes wrangler@4.172.1 secret put NVIDIA_NIM_API_KEY --config worker/wrangler.toml`
  con `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `NVIDIA_NIM_API_KEY` desde secrets; después
  `npx --yes wrangler@4.172.1 deploy --config worker/wrangler.toml`.
- `permissions: contents: read`. `concurrency` para no pisar deploys.
- No imprimir secretos.

Tests obligatorios (`node --test`, sin red):
- Validación de entrada: mensaje vacío/largo, evidencia >20, type/ref/excerpt inválidos, cuerpo >64 KB.
- `parseModelJson`: JSON limpio, con ```json, con texto alrededor, JSON inválido, propuesta inválida.
- Prompt: incluye esquema, roles, reglas de mandatory, evidencia delimitada; no incluye secretos.
- Normalización: inyecta `sources: []`, fuerza `base:null` en `new`, descarta fuentes con `ref` no
  provisto y agrega warning.
- Handler con proveedores inyectados: éxito Workers AI; fallback a NIM si el primero falla;
  502 si ambos fallan; 429 si rate limit; CORS preflight; origen prohibido 403; `/health`.
- No testear la red real de Cloudflare ni la clave NIM.

Criterio de aceptación:
- `node --test worker/test/*.test.ts` verde.
- `bash scripts/build-web.sh` sigue OK (el Worker no debe romper el build web).
- `npx --yes wrangler@4.172.1 deploy --dry-run --config worker/wrangler.toml` (o `wrangler deploy
  --dry-run`) resuelve el bundle sin errores.
- Deploy real a Cloudflare desde el workflow o local; reportar la URL `https://hn-ai.<account>.workers.dev`.
- `curl https://hn-ai.<account>.workers.dev/health` responde 200 con `ok:true`.
- No commitear `.dev.vars`, `.wrangler/`, secretos ni builds.

Commit: `AI-BE.1: worker hn-ai con fallback NIM`.

Al terminar: correr los tests, build web, commit, `git push origin main` y escribir
`Status:done` como última línea de este archivo.

Status:done
