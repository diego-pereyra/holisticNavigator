// AI-BE.2 — cliente HTTP puro del front para el Worker `hn-ai`.
// Habla con el Worker de IA, valida la propuesta con el contrato de
// `route-proposal.ts` y traduce fallas a errores tipados. No usa el DOM, no
// persiste nada y nunca recibe ni expone la clave del proveedor.
import { parseRouteProposal } from "./route-proposal.ts";
import type { RouteProposal } from "./route-proposal.ts";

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
