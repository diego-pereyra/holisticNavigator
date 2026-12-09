import type { Env } from "../src/env.d.ts";

export function validProposal(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    version: 1,
    op: "new",
    base: null,
    origin: { name: "Salida", lat: -34.6, lon: -58.4 },
    destination: { name: "Llegada", lat: -35, lon: -57 },
    waypoints: [
      { name: "Salida", lat: -34.6, lon: -58.4, role: "origin", mandatory: true },
      { name: "Llegada", lat: -35, lon: -57, role: "destination", mandatory: true },
    ],
    sources: [],
    explanation: "Salida directa con viento del sudeste.",
    ...overrides,
  };
}

export function validProposalJson(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify(validProposal(overrides));
}

export function baseEnv(overrides: Partial<Env> = {}): Env {
  const env: Env = {
    AI: {
      run: async () => {
        throw new Error("el binding AI no debería llamarse en este test");
      },
    },
    AI_RATE_LIMITER: {
      limit: async () => ({ success: true }),
    },
    ALLOWED_ORIGINS: "https://diego-pereyra.github.io,http://localhost:8087",
    WORKERS_AI_MODEL: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    NIM_BASE_URL: "https://integrate.api.nvidia.com/v1",
    NIM_MODEL: "moonshotai/kimi-k3.1-pro",
  };
  return { ...env, ...overrides };
}

export function proposalRequest(
  body: unknown,
  headers: Record<string, string> = {},
): Request {
  return new Request("https://hn-ai.example/v1/proposal", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}
