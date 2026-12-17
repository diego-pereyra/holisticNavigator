// AI-BE.2 — cliente HTTP puro del front para el Worker `hn-ai`.
// Habla con el Worker de IA, valida la propuesta con el contrato de
// `route-proposal.ts` y traduce fallas a errores tipados. No usa el DOM, no
// persiste nada y nunca recibe ni expone la clave del proveedor.
import { parseRouteProposal } from "./route-proposal.ts";
import type { RouteProposal } from "./route-proposal.ts";
import { normalizeChatHistory } from "./ai-chat.ts";
import type { ChatTurn } from "./ai-chat.ts";

export const AI_ENDPOINT = "https://hn-ai.cerca-shopping.workers.dev";
export const AI_CONTRACT_VERSION = 1;

const DEFAULT_TIMEOUT_MS = 45_000;

const INVALID_RESPONSE = "La propuesta del servidor no es válida.";
const TIMEOUT_MESSAGE = "El servidor de IA no respondió a tiempo.";
const NETWORK_MESSAGE = "No pude hablar con el servidor de IA.";

export type AiProvider = "workers-ai" | "nim";

export type AiEvidenceType = "libro" | "catalogo" | "internet" | "pronostico" | "polar";

export interface AiEvidence {
  type: AiEvidenceType;
  ref: string;
  label?: string;
  excerpt?: string;
}

export interface AiAskInput {
  message: string;
  context?: Record<string, unknown>;
  evidence?: AiEvidence[];
}

export interface AiAnswer {
  proposal: RouteProposal;
  provider: AiProvider;
  model: string;
  warnings: string[];
}

export type AiChatMessage = ChatTurn;

export interface AiChatInput {
  deviceId: string;
  conversationId: string;
  message: string;
  context?: Record<string, unknown>;
  evidence?: AiEvidence[];
  activeRoute?: Record<string, unknown>;
}

export interface AiChatAnswer extends AiAnswer {
  messages: AiChatMessage[];
  activeRoute: Record<string, unknown> | null;
}

export interface AiChatHistory {
  messages: AiChatMessage[];
  proposal: RouteProposal | null;
  activeRoute: Record<string, unknown> | null;
}

export type AiErrorCode =
  | "invalid_request"
  | "rate_limited"
  | "provider_unavailable"
  | "invalid_response"
  | "network";

export class AiError extends Error {
  code: AiErrorCode;
  status?: number;

  constructor(code: AiErrorCode, message: string, status?: number) {
    super(message);
    this.name = "AiError";
    this.code = code;
    if (status !== undefined) this.status = status;
  }
}

export interface AiClientOptions {
  endpoint?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

interface ResolvedOptions {
  endpoint: string;
  fetchImpl: typeof fetch;
  timeoutMs: number;
}

function resolveOptions(options?: AiClientOptions): ResolvedOptions {
  return {
    endpoint: options?.endpoint ?? AI_ENDPOINT,
    fetchImpl: options?.fetchImpl ?? fetch,
    timeoutMs: options?.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  options: ResolvedOptions,
): Promise<Response> {
  const attempt = async (): Promise<Response> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs);
    const fetchImpl = options.fetchImpl;
    try {
      try {
        return await fetchImpl(url, { ...init, signal: controller.signal });
      } catch (err) {
        console.error("hn-ai: fallo de red", init.method, url, err);
        if (controller.signal.aborted) {
          throw new AiError("network", TIMEOUT_MESSAGE);
        }
        throw new AiError("network", NETWORK_MESSAGE);
      }
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    return await attempt();
  } catch (err) {
    // HTTP/3 (QUIC) y redes móviles sueltan conexiones ajenas al servicio:
    // un reintento por conexión nueva recupera la mayoría de los casos.
    if (err instanceof AiError && err.code === "network") {
      await new Promise((resolve) => setTimeout(resolve, 800));
      return await attempt();
    }
    throw err;
  }
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new AiError("invalid_response", INVALID_RESPONSE);
  }
}

function parseHistory(value: unknown): AiChatHistory {
  if (!isRecord(value)) throw new AiError("invalid_response", INVALID_RESPONSE);
  if (!Array.isArray(value.messages)) throw new AiError("invalid_response", INVALID_RESPONSE);
  const messages = normalizeChatHistory(value.messages);

  let proposal: RouteProposal | null = null;
  if (value.proposal !== undefined && value.proposal !== null) {
    const parsed = parseRouteProposal(value.proposal);
    if (!parsed.ok) throw new AiError("invalid_response", INVALID_RESPONSE);
    proposal = parsed.proposal;
  }

  let activeRoute: Record<string, unknown> | null = null;
  if (value.activeRoute !== undefined && value.activeRoute !== null) {
    if (!isRecord(value.activeRoute)) throw new AiError("invalid_response", INVALID_RESPONSE);
    activeRoute = value.activeRoute;
  }

  return { messages, proposal, activeRoute };
}

function httpError(status: number): AiError {
  if (status === 400 || status === 413) {
    return new AiError("invalid_request", "El pedido a la IA no es válido.", status);
  }
  if (status === 429) {
    return new AiError(
      "rate_limited",
      "Hiciste demasiadas consultas a la IA. Probá de nuevo en un rato.",
      status,
    );
  }
  return new AiError(
    "provider_unavailable",
    "El servicio de IA no está disponible en este momento.",
    status,
  );
}

export async function askRouteProposal(
  input: AiAskInput,
  options?: AiClientOptions,
): Promise<AiAnswer> {
  const { endpoint, fetchImpl, timeoutMs } = resolveOptions(options);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let response: Response;
    try {
      response = await fetchImpl(`${endpoint}/v1/proposal`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: input.message,
          context: input.context ?? {},
          evidence: input.evidence ?? [],
        }),
        signal: controller.signal,
      });
    } catch {
      if (controller.signal.aborted) {
        throw new AiError("network", TIMEOUT_MESSAGE);
      }
      throw new AiError("network", NETWORK_MESSAGE);
    }

    if (!response.ok) throw httpError(response.status);

    let data: unknown;
    try {
      data = await response.json();
    } catch {
      if (controller.signal.aborted) {
        throw new AiError("network", TIMEOUT_MESSAGE);
      }
      throw new AiError("invalid_response", INVALID_RESPONSE);
    }

    if (!isRecord(data)) throw new AiError("invalid_response", INVALID_RESPONSE);

    const parsed = parseRouteProposal(data.proposal);
    if (!parsed.ok) throw new AiError("invalid_response", INVALID_RESPONSE);

    const provider = data.provider;
    if (provider !== "workers-ai" && provider !== "nim") {
      throw new AiError("invalid_response", INVALID_RESPONSE);
    }
    if (typeof data.model !== "string") throw new AiError("invalid_response", INVALID_RESPONSE);

    const warnings = data.warnings;
    if (!Array.isArray(warnings) || !warnings.every((w) => typeof w === "string")) {
      throw new AiError("invalid_response", INVALID_RESPONSE);
    }

    return {
      proposal: parsed.proposal,
      provider,
      model: data.model,
      warnings: warnings as string[],
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function askRouteChat(
  input: AiChatInput,
  options?: AiClientOptions,
): Promise<AiChatAnswer> {
  const resolved = resolveOptions(options);
  const body: Record<string, unknown> = {
    deviceId: input.deviceId,
    conversationId: input.conversationId,
    message: input.message,
    context: input.context ?? {},
    evidence: input.evidence ?? [],
  };
  if (input.activeRoute !== undefined) body.activeRoute = input.activeRoute;

  const response = await fetchWithTimeout(
    `${resolved.endpoint}/v1/chat`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    resolved,
  );

  if (!response.ok) throw httpError(response.status);

  const data = await readJson(response);
  if (!isRecord(data)) throw new AiError("invalid_response", INVALID_RESPONSE);

  const parsed = parseRouteProposal(data.proposal);
  if (!parsed.ok) throw new AiError("invalid_response", INVALID_RESPONSE);

  const provider = data.provider;
  if (provider !== "workers-ai" && provider !== "nim") {
    throw new AiError("invalid_response", INVALID_RESPONSE);
  }
  if (typeof data.model !== "string") throw new AiError("invalid_response", INVALID_RESPONSE);
  if (
    !Array.isArray(data.warnings) ||
    !data.warnings.every((warning) => typeof warning === "string")
  ) {
    throw new AiError("invalid_response", INVALID_RESPONSE);
  }
  if (!Array.isArray(data.messages)) throw new AiError("invalid_response", INVALID_RESPONSE);

  let activeRoute: Record<string, unknown> | null = null;
  if (data.activeRoute !== undefined && data.activeRoute !== null) {
    if (!isRecord(data.activeRoute)) throw new AiError("invalid_response", INVALID_RESPONSE);
    activeRoute = data.activeRoute;
  }

  return {
    proposal: parsed.proposal,
    provider,
    model: data.model,
    warnings: data.warnings as string[],
    messages: normalizeChatHistory(data.messages),
    activeRoute,
  };
}

export async function loadChatHistory(
  deviceId: string,
  conversationId: string,
  options?: AiClientOptions,
): Promise<AiChatHistory> {
  const resolved = resolveOptions(options);
  const params = new URLSearchParams({ deviceId, conversationId });
  const response = await fetchWithTimeout(
    `${resolved.endpoint}/v1/chat?${params.toString()}`,
    { method: "GET" },
    resolved,
  );

  if (response.status === 404) return { messages: [], proposal: null, activeRoute: null };
  if (!response.ok) throw httpError(response.status);

  return parseHistory(await readJson(response));
}

export async function deleteChatHistory(
  deviceId: string,
  conversationId: string,
  options?: AiClientOptions,
): Promise<void> {
  const resolved = resolveOptions(options);
  const response = await fetchWithTimeout(
    `${resolved.endpoint}/v1/chat`,
    {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId, conversationId }),
    },
    resolved,
  );

  if (response.status === 404 || response.status === 204) return;
  if (!response.ok) throw httpError(response.status);
}

export async function aiHealth(
  options?: AiClientOptions,
): Promise<{ ok: boolean; providers: { workersAi: boolean; nim: boolean } }> {
  const fallback = { ok: false, providers: { workersAi: false, nim: false } };
  const { endpoint, fetchImpl, timeoutMs } = resolveOptions(options);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(`${endpoint}/health`, {
      method: "GET",
      signal: controller.signal,
    });
    if (!response.ok) return fallback;

    const data: unknown = await response.json();
    if (!isRecord(data) || data.ok !== true) return fallback;

    const providers = data.providers;
    if (
      !isRecord(providers) ||
      typeof providers.workersAi !== "boolean" ||
      typeof providers.nim !== "boolean"
    ) {
      return fallback;
    }

    return {
      ok: true,
      providers: { workersAi: providers.workersAi, nim: providers.nim },
    };
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}
