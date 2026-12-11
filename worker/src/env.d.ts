// AI-BE.1 — tipos locales del Worker `hn-ai`.
// Solo tipos: el runtime lo aporta Cloudflare (Workers AI, rate limit) y el
// contrato RouteProposal vive en web/src/core/route-proposal.ts.

export type EvidenceType = "libro" | "catalogo" | "internet" | "pronostico" | "polar";

export interface Evidence {
  type: EvidenceType;
  ref: string;
  label?: string;
  excerpt?: string;
}

export interface ProposalInput {
  message: string;
  context?: Record<string, unknown>;
  evidence?: Evidence[];
}

export interface AiBinding {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

export interface RateLimiterBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface KvChatBinding {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface Env {
  AI: AiBinding;
  AI_RATE_LIMITER?: RateLimiterBinding;
  AI_CHAT?: KvChatBinding;
  ALLOWED_ORIGINS: string;
  WORKERS_AI_MODEL: string;
  NIM_BASE_URL: string;
  NIM_MODEL: string;
  NVIDIA_NIM_API_KEY?: string;
}
