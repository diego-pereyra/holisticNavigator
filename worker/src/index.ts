// AI-BE.1 — Worker `hn-ai`: recibe consulta + evidencia, elige proveedor
// (Workers AI primario, NVIDIA NIM secundario), valida la salida con el mismo
// contrato RouteProposal v1 del front y devuelve la propuesta. Sin estado.
import type { RouteProposal } from "../../web/src/core/route-proposal.ts";
import {
  appendChatTurn,
  chatPromptContext,
  formatActiveRouteBlock,
  latestProposal,
  normalizeChatState,
  type ChatState,
  type ChatTurn,
} from "../../web/src/core/ai-chat.ts";
import { buildMessages, type ModelMessage } from "./prompt.ts";
import { extractJson, parseModelProposal } from "./parse.ts";
import type { Env, Evidence, EvidenceType, ProposalInput } from "./env.d.ts";

const MAX_BODY_BYTES = 64 * 1024;
const MAX_MESSAGE_CHARS = 4000;
const MAX_EVIDENCE_ITEMS = 20;
const MAX_REF_CHARS = 200;
const MAX_LABEL_CHARS = 200;
const MAX_EXCERPT_CHARS = 4000;
const WORKERS_AI_TIMEOUT_MS = 20_000;
const NIM_TIMEOUT_MS = 25_000;
const CHAT_TTL_SECONDS = 3600;
const CHAT_ID_RE = /^[A-Za-z0-9_-]{8,128}$/;
const CHAT_UNAVAILABLE = "historial no disponible";

const EVIDENCE_TYPES: readonly EvidenceType[] = [
  "libro",
  "catalogo",
  "internet",
  "pronostico",
  "polar",
];

export type ValidationResult =
  | { ok: true; value: ProposalInput }
  | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isEvidenceType(value: unknown): value is EvidenceType {
  return typeof value === "string" && (EVIDENCE_TYPES as readonly string[]).includes(value);
}

export function validateInput(raw: unknown): ValidationResult {
  if (!isRecord(raw)) return { ok: false, error: "el cuerpo debe ser un objeto JSON" };

  const message = raw.message;
  if (typeof message !== "string") {
    return { ok: false, error: "la consulta es obligatoria" };
  }
  if (message.length > MAX_MESSAGE_CHARS) {
    return { ok: false, error: "la consulta supera los 4000 caracteres" };
  }
  if (message.trim() === "") {
    return { ok: false, error: "la consulta está vacía" };
  }

  let context: Record<string, unknown> | undefined;
  if (raw.context !== undefined && raw.context !== null) {
    if (!isRecord(raw.context)) {
      return { ok: false, error: "el contexto debe ser un objeto" };
    }
    context = raw.context;
  }

  const evidence: Evidence[] = [];
  if (raw.evidence !== undefined && raw.evidence !== null) {
    if (!Array.isArray(raw.evidence)) {
      return { ok: false, error: "la evidencia debe ser un arreglo" };
    }
    if (raw.evidence.length > MAX_EVIDENCE_ITEMS) {
      return { ok: false, error: "la evidencia supera los 20 ítems" };
    }
    for (let index = 0; index < raw.evidence.length; index++) {
      const item = raw.evidence[index];
      const where = `la evidencia ${index + 1}`;
      if (!isRecord(item)) return { ok: false, error: `${where} debe ser un objeto` };
      if (!isEvidenceType(item.type)) {
        return { ok: false, error: `${where} tiene un type inválido` };
      }
      if (typeof item.ref !== "string") {
        return { ok: false, error: `${where} necesita un ref` };
      }
      const ref = item.ref.trim();
      if (ref.length < 1 || ref.length > MAX_REF_CHARS) {
        return { ok: false, error: `${where} tiene un ref inválido` };
      }
      let label: string | undefined;
      if (item.label !== undefined) {
        if (typeof item.label !== "string" || item.label.length > MAX_LABEL_CHARS) {
          return { ok: false, error: `${where} tiene un label inválido` };
        }
        label = item.label;
      }
      let excerpt: string | undefined;
      if (item.excerpt !== undefined) {
        if (typeof item.excerpt !== "string" || item.excerpt.length > MAX_EXCERPT_CHARS) {
          return { ok: false, error: `${where} tiene un excerpt inválido` };
        }
        excerpt = item.excerpt;
      }
      const parsed: Evidence = { type: item.type, ref };
      if (label !== undefined) parsed.label = label;
      if (excerpt !== undefined) parsed.excerpt = excerpt;
      evidence.push(parsed);
    }
  }

  const value: ProposalInput = { message: message.trim() };
  if (context !== undefined) value.context = context;
  if (evidence.length > 0) value.evidence = evidence;
  return { ok: true, value };
}

export interface ChatInput {
  deviceId: string;
  conversationId: string;
  message: string;
  context?: Record<string, unknown>;
  evidence?: Evidence[];
}

export type ChatValidationResult =
  | { ok: true; value: ChatInput }
  | { ok: false; error: string };

function validChatId(value: unknown): value is string {
  return typeof value === "string" && CHAT_ID_RE.test(value);
}

export function validateChatInput(raw: unknown): ChatValidationResult {
  if (!isRecord(raw)) return { ok: false, error: "el cuerpo debe ser un objeto JSON" };
  if (!validChatId(raw.deviceId)) {
    return { ok: false, error: "deviceId inválido (8–128 caracteres [A-Za-z0-9_-])" };
  }
  if (!validChatId(raw.conversationId)) {
    return { ok: false, error: "conversationId inválido (8–128 caracteres [A-Za-z0-9_-])" };
  }
  const base = validateInput(raw);
  if (!base.ok) return base;
  return {
    ok: true,
    value: {
      deviceId: raw.deviceId,
      conversationId: raw.conversationId,
      ...base.value,
    },
  };
}

class TimeoutError extends Error {
  constructor() {
    super("timeout");
    this.name = "TimeoutError";
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new TimeoutError()), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export type ProviderFn = (messages: ModelMessage[], env: Env) => Promise<string>;

export interface ProviderDeps {
  workersAi?: ProviderFn;
  nim?: ProviderFn;
}

async function runWorkersAi(messages: ModelMessage[], env: Env): Promise<string> {
  const result = await withTimeout(
    env.AI.run(env.WORKERS_AI_MODEL, {
      messages,
      temperature: 0.2,
      max_tokens: 2048,
    }),
    WORKERS_AI_TIMEOUT_MS,
  );

  return extractWorkersAiText(result);
}

export function extractWorkersAiText(result: unknown): string {
  if (typeof result === "string") return result;
  if (!isRecord(result)) throw new Error("el proveedor devolvió una respuesta vacía");

  // Formato estilo chat completion: choices[0].message.content.
  if (Array.isArray(result.choices)) {
    const choice = result.choices[0];
    if (isRecord(choice) && isRecord(choice.message)) {
      const content = choice.message.content;
      if (typeof content === "string" && content.trim() !== "") return content;
      if (isRecord(content)) return JSON.stringify(content);
    }
  }

  // Formato texto/JSON directo en `response` (string u objeto ya parseado).
  const response = result.response;
  if (typeof response === "string" && response.trim() !== "") return response;
  if (isRecord(response) || Array.isArray(response)) return JSON.stringify(response);

  throw new Error("el proveedor devolvió una respuesta vacía");
}

async function runNim(messages: ModelMessage[], env: Env): Promise<string> {
  const key = env.NVIDIA_NIM_API_KEY;
  if (key === undefined || key.trim() === "") {
    throw new Error("el proveedor no está configurado");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), NIM_TIMEOUT_MS);
  try {
    const base = env.NIM_BASE_URL.replace(/\/+$/, "");
    const response = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model: env.NIM_MODEL,
        messages,
        temperature: 0.2,
        max_tokens: 2048,
        response_format: { type: "json_object" },
      }),
      signal: controller.signal,
    });

    if (!response.ok) throw new Error("el proveedor respondió con error");

    const data: unknown = await response.json();
    if (!isRecord(data) || !Array.isArray(data.choices)) {
      throw new Error("el proveedor devolvió una respuesta inválida");
    }
    const choice = data.choices[0];
    const content =
      isRecord(choice) && isRecord(choice.message) ? choice.message.content : undefined;
    if (typeof content !== "string") {
      throw new Error("el proveedor devolvió una respuesta vacía");
    }
    return content;
  } catch (error) {
    if (controller.signal.aborted) throw new TimeoutError();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function correctionMessages(messages: ModelMessage[], previous: string): ModelMessage[] {
  return [
    ...messages,
    { role: "assistant", content: previous },
    {
      role: "user",
      content:
        "La respuesta anterior no es un RouteProposal v1 válido. Devolvé únicamente el JSON corregido, sin markdown ni texto adicional, respetando el esquema.",
    },
  ];
}

interface GenerationOk {
  ok: true;
  proposal: RouteProposal;
  provider: "workers-ai" | "nim";
  model: string;
  warnings: string[];
}

interface GenerationFailure {
  ok: false;
  timedOut: boolean;
}

function salvageInformational(text: string, input: ProposalInput): RouteProposal | null {
  const extracted = extractJson(text);
  if (!extracted.ok) return null;
  const value = extracted.value;
  if (!isRecord(value)) return null;
  if (value.version !== 1) return null;
  if (Array.isArray(value.waypoints) && value.waypoints.length > 0) return null;
  if (typeof value.explanation !== "string" || value.explanation.trim() === "") return null;

  const context = isRecord(input.context) ? input.context : {};
  const position = isRecord(context.position) ? context.position : {};
  const lat = typeof position.lat === "number" ? position.lat : 0;
  const lon = typeof position.lon === "number" ? position.lon : 0;

  const endpoint = (
    raw: unknown,
    label: "origin" | "destination",
  ): { name: string; lat: number; lon: number; role: "origin" | "destination"; mandatory: true } => {
    if (
      isRecord(raw) &&
      typeof raw.name === "string" &&
      raw.name.trim() !== "" &&
      typeof raw.lat === "number" &&
      typeof raw.lon === "number"
    ) {
      return { name: raw.name, lat: raw.lat, lon: raw.lon, role: label, mandatory: true };
    }
    return { name: "Posición actual", lat, lon, role: label, mandatory: true };
  };

  const origin = endpoint(value.origin, "origin");
  const destination = endpoint(value.destination, "destination");
  return {
    version: 1,
    op: "new",
    base: null,
    origin,
    destination,
    waypoints: [origin, destination],
    sources: [],
    explanation: value.explanation,
  };
}

async function generate(
  input: ProposalInput,
  env: Env,
  deps: ProviderDeps,
): Promise<GenerationOk | GenerationFailure> {
  const evidence: Evidence[] = input.evidence ?? [];
  const providers = [
    {
      name: "workers-ai" as const,
      model: env.WORKERS_AI_MODEL,
      run: deps.workersAi ?? runWorkersAi,
      enabled: true,
    },
    {
      name: "nim" as const,
      model: env.NIM_MODEL,
      run: deps.nim ?? runNim,
      enabled: typeof env.NVIDIA_NIM_API_KEY === "string" && env.NVIDIA_NIM_API_KEY.trim() !== "",
    },
  ];

  let lastTimedOut = false;

  for (const provider of providers) {
    if (!provider.enabled) continue;
    let messages = buildMessages(input);

    for (let attempt = 0; attempt < 2; attempt++) {
      let text: string;
      try {
        text = await provider.run(messages, env);
        lastTimedOut = false;
      } catch (error) {
        lastTimedOut = error instanceof TimeoutError;
        console.error(
          "hn-ai: proveedor " + provider.name + " falló",
          error instanceof Error ? error.message : String(error),
        );
        break;
      }

      const parsed = parseModelProposal(text, evidence);
      if (parsed.ok) {
        return {
          ok: true,
          proposal: parsed.proposal,
          provider: provider.name,
          model: provider.model,
          warnings: parsed.warnings,
        };
      }

      console.error(
        "hn-ai: " + provider.name + " devolvió texto no parseable",
        text.slice(0, 400),
      );

      // Respuesta informativa sin ruta: el modelo contesta con waypoints
      // vacíos (el contrato pide 2). Si el resto del JSON es válido, se
      // rescata como placeholder — el front no lo muestra como ruta.
      const salvaged = salvageInformational(text, input);
      if (salvaged) {
        return {
          ok: true,
          proposal: salvaged,
          provider: provider.name,
          model: provider.model,
          warnings: [...parsed.warnings, "respuesta informativa sin ruta"],
        };
      }

      messages = correctionMessages(messages, text);
      lastTimedOut = false;
    }
  }

  return { ok: false, timedOut: lastTimedOut };
}

function parseAllowedOrigins(value: string | undefined): Set<string> {
  if (typeof value !== "string") return new Set();
  return new Set(
    value
      .split(",")
      .map((origin) => origin.trim())
      .filter((origin) => origin !== ""),
  );
}

function baseCorsHeaders(origin: string | null, allowed: Set<string>): Headers {
  const headers = new Headers();
  headers.set("Vary", "Origin");
  if (origin !== null && allowed.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
  }
  return headers;
}

function jsonResponse(body: unknown, status: number, headers: Headers): Response {
  const out = new Headers(headers);
  out.set("Content-Type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(body), { status, headers: out });
}

function jsonError(status: number, code: string, message: string, headers: Headers): Response {
  return jsonResponse({ error: code, message }, status, headers);
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

type JsonBodyResult = { ok: true; value: unknown } | { ok: false; response: Response };

async function readJsonBody(request: Request, headers: Headers): Promise<JsonBodyResult> {
  const declaredLength = request.headers.get("content-length");
  if (declaredLength !== null && Number(declaredLength) > MAX_BODY_BYTES) {
    return {
      ok: false,
      response: jsonError(413, "payload_too_large", "La consulta es demasiado grande.", headers),
    };
  }

  let buffer: ArrayBuffer;
  try {
    buffer = await request.arrayBuffer();
  } catch {
    return {
      ok: false,
      response: jsonError(400, "invalid_request", "No se pudo leer la consulta.", headers),
    };
  }

  if (buffer.byteLength > MAX_BODY_BYTES) {
    return {
      ok: false,
      response: jsonError(413, "payload_too_large", "La consulta es demasiado grande.", headers),
    };
  }
  if (buffer.byteLength === 0) {
    return {
      ok: false,
      response: jsonError(400, "invalid_request", "La consulta está vacía.", headers),
    };
  }

  try {
    return { ok: true, value: JSON.parse(new TextDecoder().decode(buffer)) };
  } catch {
    return {
      ok: false,
      response: jsonError(400, "invalid_request", "El cuerpo no es JSON válido.", headers),
    };
  }
}

async function withinRateLimit(
  request: Request,
  env: Env,
  warnings: string[],
): Promise<boolean> {
  const limiter = env.AI_RATE_LIMITER;
  if (limiter === undefined) {
    warnings.push("sin límite de consultas");
    return true;
  }

  const ip = request.headers.get("cf-connecting-ip");
  if (ip === null || ip.trim() === "") return true;

  try {
    const key = await sha256Hex(ip);
    const result = await limiter.limit({ key });
    return result.success !== false;
  } catch {
    warnings.push("sin límite de consultas");
    return true;
  }
}

async function handleProposal(
  request: Request,
  env: Env,
  deps: ProviderDeps,
  headers: Headers,
): Promise<Response> {
  const body = await readJsonBody(request, headers);
  if (!body.ok) return body.response;

  const validation = validateInput(body.value);
  if (!validation.ok) {
    return jsonError(400, "invalid_request", validation.error, headers);
  }

  const warnings: string[] = [];
  const allowed = await withinRateLimit(request, env, warnings);
  if (!allowed) {
    return jsonError(
      429,
      "rate_limited",
      "Hiciste muchas consultas seguidas; esperá un momento y volvé a intentar.",
      headers,
    );
  }

  const generated = await generate(validation.value, env, deps);
  if (!generated.ok) {
    if (generated.timedOut) {
      return jsonError(
        504,
        "timeout",
        "El servicio de IA tardó demasiado. Probá de nuevo en un momento.",
        headers,
      );
    }
    return jsonError(
      502,
      "provider_unavailable",
      "El servicio de IA no está disponible en este momento.",
      headers,
    );
  }

  return jsonResponse(
    {
      proposal: generated.proposal,
      provider: generated.provider,
      model: generated.model,
      warnings: [...warnings, ...generated.warnings],
    },
    200,
    headers,
  );
}

async function chatKey(deviceId: string, conversationId: string): Promise<string> {
  return `chat:${await sha256Hex(deviceId)}:${conversationId}`;
}

async function readChatState(
  env: Env,
  key: string,
  warnings: string[],
): Promise<ChatState | null> {
  const kv = env.AI_CHAT;
  if (kv === undefined) return null;
  try {
    const raw = await kv.get(key);
    if (raw === null) return null;
    try {
      return normalizeChatState(JSON.parse(raw));
    } catch {
      return null;
    }
  } catch {
    warnings.push(CHAT_UNAVAILABLE);
    return null;
  }
}

async function writeChatState(
  env: Env,
  key: string,
  state: ChatState,
  warnings: string[],
): Promise<boolean> {
  const kv = env.AI_CHAT;
  if (kv === undefined) return false;
  try {
    await kv.put(key, JSON.stringify(state), { expirationTtl: CHAT_TTL_SECONDS });
    return true;
  } catch {
    warnings.push(CHAT_UNAVAILABLE);
    return false;
  }
}

async function handleChat(
  request: Request,
  env: Env,
  deps: ProviderDeps,
  headers: Headers,
): Promise<Response> {
  const body = await readJsonBody(request, headers);
  if (!body.ok) return body.response;

  const validation = validateChatInput(body.value);
  if (!validation.ok) {
    return jsonError(400, "invalid_request", validation.error, headers);
  }
  const input = validation.value;

  const warnings: string[] = [];
  if (env.AI_CHAT === undefined) warnings.push(CHAT_UNAVAILABLE);

  const allowed = await withinRateLimit(request, env, warnings);
  if (!allowed) {
    return jsonError(
      429,
      "rate_limited",
      "Hiciste muchas consultas seguidas; esperá un momento y volvé a intentar.",
      headers,
    );
  }

  const key = await chatKey(input.deviceId, input.conversationId);
  const stored = await readChatState(env, key, warnings);
  const history = stored?.messages ?? [];

  // La ruta activa se actualiza con el snapshot más reciente que traiga cada
  // consulta (el front manda la ruta vigente en cada turno); si no viene, se
  // conserva el guardado.
  const requestedActive = isRecord(input.context?.activeRoute)
    ? input.context.activeRoute
    : undefined;
  const activeRoute = requestedActive ?? stored?.activeRoute;

  const chatState: ChatState = {
    messages: history,
    updatedAt: stored?.updatedAt ?? Date.now(),
  };
  if (activeRoute !== undefined) chatState.activeRoute = activeRoute;

  const modelContext: Record<string, unknown> = { ...(input.context ?? {}) };
  if (activeRoute !== undefined) {
    modelContext.activeRoute = activeRoute;
    modelContext.activeRouteBlock = formatActiveRouteBlock(activeRoute);
  }
  modelContext.chat = chatPromptContext(chatState);

  const generated = await generate(
    {
      message: input.message,
      context: modelContext,
      evidence: input.evidence ?? [],
    },
    env,
    deps,
  );
  if (!generated.ok) {
    if (generated.timedOut) {
      return jsonError(
        504,
        "timeout",
        "El servicio de IA tardó demasiado. Probá de nuevo en un momento.",
        headers,
      );
    }
    return jsonError(
      502,
      "provider_unavailable",
      "El servicio de IA no está disponible en este momento.",
      headers,
    );
  }

  const now = Date.now();
  const userTurn: ChatTurn = { role: "user", text: input.message, at: now };
  const assistantTurn: ChatTurn = {
    role: "assistant",
    text: generated.proposal.explanation ?? "",
    at: now + 1,
    proposal: generated.proposal,
  };
  const nextMessages = appendChatTurn(appendChatTurn(history, userTurn), assistantTurn);
  const nextState: ChatState = { messages: nextMessages, updatedAt: now };
  if (activeRoute !== undefined) nextState.activeRoute = activeRoute;

  const persisted = await writeChatState(env, key, nextState, warnings);

  return jsonResponse(
    {
      proposal: generated.proposal,
      provider: generated.provider,
      model: generated.model,
      warnings: [...warnings, ...generated.warnings],
      messages: persisted ? nextMessages : [userTurn, assistantTurn],
      activeRoute: activeRoute ?? null,
    },
    200,
    headers,
  );
}

async function handleChatRead(env: Env, url: URL, headers: Headers): Promise<Response> {
  const deviceId = url.searchParams.get("deviceId");
  const conversationId = url.searchParams.get("conversationId");
  if (!validChatId(deviceId) || !validChatId(conversationId)) {
    return jsonError(
      400,
      "invalid_request",
      "deviceId y conversationId son obligatorios (8–128 caracteres [A-Za-z0-9_-]).",
      headers,
    );
  }

  const warnings: string[] = [];
  const key = await chatKey(deviceId, conversationId);
  const state = await readChatState(env, key, warnings);
  const messages = state?.messages ?? [];

  return jsonResponse(
    {
      messages,
      proposal: latestProposal(messages),
      activeRoute: state?.activeRoute ?? null,
    },
    200,
    headers,
  );
}

async function handleChatDelete(
  request: Request,
  env: Env,
  headers: Headers,
): Promise<Response> {
  const body = await readJsonBody(request, headers);
  if (!body.ok) return body.response;
  if (!isRecord(body.value)) {
    return jsonError(400, "invalid_request", "el cuerpo debe ser un objeto JSON", headers);
  }
  const deviceId = body.value.deviceId;
  const conversationId = body.value.conversationId;
  if (!validChatId(deviceId) || !validChatId(conversationId)) {
    return jsonError(
      400,
      "invalid_request",
      "deviceId y conversationId son obligatorios (8–128 caracteres [A-Za-z0-9_-]).",
      headers,
    );
  }

  const kv = env.AI_CHAT;
  if (kv !== undefined) {
    try {
      const key = await chatKey(deviceId, conversationId);
      await kv.delete(key);
    } catch {
      // Sin historial disponible: el borrado igual responde 204.
    }
  }

  return new Response(null, { status: 204, headers });
}

export async function handleRequest(
  request: Request,
  env: Env,
  deps: ProviderDeps = {},
): Promise<Response> {
  const origin = request.headers.get("Origin");
  const allowed = parseAllowedOrigins(env.ALLOWED_ORIGINS);
  const headers = baseCorsHeaders(origin, allowed);

  if (origin !== null && !allowed.has(origin)) {
    return jsonError(403, "forbidden", "Origen no permitido.", headers);
  }

  if (request.method === "OPTIONS") {
    headers.set("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Content-Type");
    headers.set("Access-Control-Max-Age", "86400");
    return new Response(null, { status: 204, headers });
  }

  const url = new URL(request.url);

  if (request.method === "GET" && url.pathname === "/health") {
    return jsonResponse(
      {
        ok: true,
        service: "hn-ai",
        contract: 1,
        providers: {
          workersAi: true,
          nim:
            typeof env.NVIDIA_NIM_API_KEY === "string" &&
            env.NVIDIA_NIM_API_KEY.trim() !== "",
        },
      },
      200,
      headers,
    );
  }

  if (request.method === "POST" && url.pathname === "/v1/proposal") {
    return handleProposal(request, env, deps, headers);
  }

  if (url.pathname === "/v1/chat") {
    if (request.method === "POST") return handleChat(request, env, deps, headers);
    if (request.method === "GET") return handleChatRead(env, url, headers);
    if (request.method === "DELETE") return handleChatDelete(request, env, headers);
  }

  return jsonError(404, "not_found", "Recurso no encontrado.", headers);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      return await handleRequest(request, env);
    } catch (error) {
      // Sin CORS la respuesta ni siquiera llega al front y el navegador la
      // muestra como falla de red ("No pude hablar con el servidor de IA").
      const origin = request.headers.get("Origin");
      const headers = baseCorsHeaders(origin, parseAllowedOrigins(env.ALLOWED_ORIGINS));
      headers.set("Content-Type", "application/json; charset=utf-8");
      const message = error instanceof Error ? error.message : String(error);
      console.error("hn-ai: excepción no manejada", message);
      return jsonResponse(
        { error: "internal", message: "El servicio de IA tuvo un problema. Probá de nuevo." },
        500,
        headers,
      );
    }
  },
};
