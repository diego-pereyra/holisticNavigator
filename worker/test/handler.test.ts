import test from "node:test";
import assert from "node:assert/strict";

import { handleRequest, extractWorkersAiText } from "../src/index.ts";
import type { Env } from "../src/env.d.ts";
import { baseEnv, proposalRequest, validProposal, validProposalJson } from "./helpers.ts";

const ALLOWED_ORIGIN = "http://localhost:8087";

test("/health responde 200 y marca NIM según el secreto", async () => {
  const sinNim = await handleRequest(new Request("https://hn-ai.example/health"), baseEnv());
  assert.equal(sinNim.status, 200);
  const sinNimBody = (await sinNim.json()) as Record<string, unknown>;
  assert.equal(sinNimBody.ok, true);
  assert.equal(sinNimBody.service, "hn-ai");
  assert.equal(sinNimBody.contract, 1);
  assert.deepEqual(sinNimBody.providers, { workersAi: true, nim: false });

  const conNim = await handleRequest(
    new Request("https://hn-ai.example/health"),
    baseEnv({ NVIDIA_NIM_API_KEY: "super-secreto" }),
  );
  const texto = await conNim.clone().text();
  const conNimBody = (await conNim.json()) as Record<string, unknown>;
  assert.deepEqual(conNimBody.providers, { workersAi: true, nim: true });
  assert.ok(!texto.includes("super-secreto"));
});

test("éxito con Workers AI", async () => {
  let llamadas = 0;
  const response = await handleRequest(
    proposalRequest({ message: "ir a Mar del Plata" }),
    baseEnv(),
    {
      workersAi: async () => {
        llamadas += 1;
        return validProposalJson();
      },
    },
  );
  assert.equal(response.status, 200);
  const body = (await response.json()) as Record<string, unknown>;
  assert.equal(body.provider, "workers-ai");
  assert.equal(body.model, "@cf/meta/llama-3.3-70b-instruct-fp8-fast");
  assert.ok(body.proposal);
  assert.deepEqual(body.warnings, []);
  assert.equal(llamadas, 1);
});

test("reintenta una vez con el mismo proveedor si la salida no valida", async () => {
  let llamadas = 0;
  const response = await handleRequest(
    proposalRequest({ message: "ir a Mar del Plata" }),
    baseEnv(),
    {
      workersAi: async () => {
        llamadas += 1;
        return llamadas === 1 ? "esto no es json" : validProposalJson();
      },
    },
  );
  assert.equal(response.status, 200);
  assert.equal(llamadas, 2);
});

test("Workers AI: acepta respuesta estilo chat completion con response objeto", async () => {
  const response = await handleRequest(
    proposalRequest({ message: "ir a Mar del Plata" }),
    baseEnv({
      AI: {
        run: async () => ({
          object: "chat.completion",
          choices: [{ message: { role: "assistant", content: validProposalJson() } }],
          response: validProposal(),
        }),
      },
    }),
  );
  assert.equal(response.status, 200);
  const body = (await response.json()) as Record<string, unknown>;
  assert.equal(body.provider, "workers-ai");
  const proposal = body.proposal as Record<string, unknown>;
  assert.equal(proposal.version, 1);
  assert.ok(Array.isArray(proposal.sources));
});

test("extractWorkersAiText normaliza las formas reales del modelo", () => {
  assert.equal(extractWorkersAiText("texto"), "texto");
  assert.equal(extractWorkersAiText({ response: "texto" }), "texto");
  assert.equal(extractWorkersAiText({ response: { a: 1 } }), JSON.stringify({ a: 1 }));
  assert.equal(
    extractWorkersAiText({ choices: [{ message: { content: '{"x":1}' } }] }),
    '{"x":1}',
  );
  assert.equal(
    extractWorkersAiText({ choices: [{ message: { content: { x: 1 } } }] }),
    JSON.stringify({ x: 1 }),
  );
  assert.throws(() => extractWorkersAiText({}), /vacía/);
});

test("fallback a NIM si Workers AI falla", async () => {
  const response = await handleRequest(
    proposalRequest({ message: "ir a Mar del Plata" }),
    baseEnv({ NVIDIA_NIM_API_KEY: "clave-de-prueba" }),
    {
      workersAi: async () => {
        throw new Error("falló Workers AI");
      },
      nim: async () => validProposalJson(),
    },
  );
  assert.equal(response.status, 200);
  const body = (await response.json()) as Record<string, unknown>;
  assert.equal(body.provider, "nim");
  assert.equal(body.model, "moonshotai/kimi-k3.1-pro");
});

test("502 si ambos proveedores fallan", async () => {
  const response = await handleRequest(
    proposalRequest({ message: "ir a Mar del Plata" }),
    baseEnv({ NVIDIA_NIM_API_KEY: "clave-de-prueba" }),
    {
      workersAi: async () => {
        throw new Error("falló Workers AI");
      },
      nim: async () => {
        throw new Error("falló NIM");
      },
    },
  );
  assert.equal(response.status, 502);
  const body = (await response.json()) as Record<string, unknown>;
  assert.equal(body.error, "provider_unavailable");
});

test("400 con cuerpo JSON inválido", async () => {
  const response = await handleRequest(
    new Request("https://hn-ai.example/v1/proposal", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{roto",
    }),
    baseEnv(),
  );
  assert.equal(response.status, 400);
  const body = (await response.json()) as Record<string, unknown>;
  assert.equal(body.error, "invalid_request");
});

test("400 con consulta inválida", async () => {
  const response = await handleRequest(proposalRequest({ message: "  " }), baseEnv(), {
    workersAi: async () => validProposalJson(),
  });
  assert.equal(response.status, 400);
});

test("413 si el cuerpo supera 64 KB", async () => {
  const response = await handleRequest(
    proposalRequest({ message: "x".repeat(70_000) }),
    baseEnv(),
    { workersAi: async () => validProposalJson() },
  );
  assert.equal(response.status, 413);
});

test("429 si el rate limit bloquea", async () => {
  let llamadas = 0;
  const response = await handleRequest(
    proposalRequest({ message: "consulta" }, { "cf-connecting-ip": "203.0.113.7" }),
    baseEnv({ AI_RATE_LIMITER: { limit: async () => ({ success: false }) } }),
    {
      workersAi: async () => {
        llamadas += 1;
        return validProposalJson();
      },
    },
  );
  assert.equal(response.status, 429);
  assert.equal(llamadas, 0);
  const body = (await response.json()) as Record<string, unknown>;
  assert.equal(body.error, "rate_limited");
});

test("si falla el binding de rate limit, falla abierto y avisa", async () => {
  const response = await handleRequest(
    proposalRequest({ message: "consulta" }, { "cf-connecting-ip": "203.0.113.7" }),
    baseEnv({
      AI_RATE_LIMITER: {
        limit: async () => {
          throw new Error("binding roto");
        },
      },
    }),
    { workersAi: async () => validProposalJson() },
  );
  assert.equal(response.status, 200);
  const body = (await response.json()) as Record<string, unknown>;
  assert.ok((body.warnings as string[]).includes("sin límite de consultas"));
});

test("CORS: preflight permitido devuelve 204 con encabezados", async () => {
  const response = await handleRequest(
    new Request("https://hn-ai.example/v1/proposal", {
      method: "OPTIONS",
      headers: { Origin: ALLOWED_ORIGIN },
    }),
    baseEnv(),
  );
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), ALLOWED_ORIGIN);
  assert.equal(response.headers.get("vary"), "Origin");
  assert.match(response.headers.get("access-control-allow-methods") ?? "", /POST/);
});

test("CORS: origen prohibido devuelve 403", async () => {
  const response = await handleRequest(
    new Request("https://hn-ai.example/health", {
      headers: { Origin: "https://malicioso.example" },
    }),
    baseEnv(),
  );
  assert.equal(response.status, 403);
  assert.equal(response.headers.get("access-control-allow-origin"), null);
});

test("CORS: sin Origin se permite (curl/test)", async () => {
  const response = await handleRequest(
    new Request("https://hn-ai.example/health"),
    baseEnv(),
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("vary"), "Origin");
});

function envConNim(): Env {
  return baseEnv({ NVIDIA_NIM_API_KEY: "clave-de-prueba" });
}

test("health con NIM configurado no expone la clave", async () => {
  const response = await handleRequest(new Request("https://hn-ai.example/health"), envConNim());
  const texto = await response.text();
  assert.ok(!texto.includes("clave-de-prueba"));
});
