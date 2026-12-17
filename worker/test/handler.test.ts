import test from "node:test";
import assert from "node:assert/strict";

import { handleRequest, extractWorkersAiText } from "../src/index.ts";
import type { Env } from "../src/env.d.ts";
import {
  CHAT_CONVERSATION,
  CHAT_DEVICE,
  baseEnv,
  chatDeleteRequest,
  chatGetRequest,
  chatRequest,
  memoryKv,
  proposalRequest,
  validProposal,
  validProposalJson,
} from "./helpers.ts";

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

test("POST /v1/chat guarda el hilo con TTL de 1 hora y GET lo devuelve", async () => {
  const kv = memoryKv();
  const env = baseEnv({ AI_CHAT: kv });
  const response = await handleRequest(
    chatRequest({ deviceId: CHAT_DEVICE, conversationId: CHAT_CONVERSATION, message: "ir a la costa" }),
    env,
    { workersAi: async () => validProposalJson() },
  );
  assert.equal(response.status, 200);
  const body = (await response.json()) as Record<string, unknown>;
  assert.equal(body.provider, "workers-ai");
  assert.ok(body.proposal);
  const messages = body.messages as Array<Record<string, unknown>>;
  assert.equal(messages.length, 2);
  assert.equal(messages[0]?.role, "user");
  assert.equal(messages[1]?.role, "assistant");
  assert.ok(messages[1]?.proposal);

  assert.equal(kv.lastPutOptions?.expirationTtl, 3600);
  const keys = [...kv.map.keys()];
  assert.equal(keys.length, 1);
  assert.match(keys[0] ?? "", /^chat:[a-f0-9]{64}:conversation-12345678$/);
  assert.ok(!(keys[0] ?? "").includes(CHAT_DEVICE), "no guarda el deviceId en claro");

  const read = await handleRequest(chatGetRequest(), env);
  assert.equal(read.status, 200);
  const readBody = (await read.json()) as Record<string, unknown>;
  assert.equal((readBody.messages as unknown[]).length, 2);
  assert.ok(readBody.proposal);
});

test("GET /v1/chat sin hilo devuelve vacío", async () => {
  const response = await handleRequest(chatGetRequest(), baseEnv({ AI_CHAT: memoryKv() }));
  assert.equal(response.status, 200);
  const body = (await response.json()) as Record<string, unknown>;
  assert.deepEqual(body.messages, []);
  assert.equal(body.proposal, null);
});

test("DELETE /v1/chat borra la clave y responde 204", async () => {
  const kv = memoryKv();
  const env = baseEnv({ AI_CHAT: kv });
  await handleRequest(
    chatRequest({ deviceId: CHAT_DEVICE, conversationId: CHAT_CONVERSATION, message: "hola" }),
    env,
    { workersAi: async () => validProposalJson() },
  );
  assert.equal(kv.map.size, 1);

  const response = await handleRequest(
    chatDeleteRequest({ deviceId: CHAT_DEVICE, conversationId: CHAT_CONVERSATION }),
    env,
  );
  assert.equal(response.status, 204);
  assert.equal(kv.map.size, 0);
});

test("la segunda consulta ve la propuesta anterior y conserva el snapshot de ruta activa", async () => {
  const kv = memoryKv();
  const env = baseEnv({ AI_CHAT: kv });
  let captured: Array<{ role: string; content: string }> = [];
  let calls = 0;

  await handleRequest(
    chatRequest({
      deviceId: CHAT_DEVICE,
      conversationId: CHAT_CONVERSATION,
      message: "primera",
      context: { activeRoute: { code: "AN12", variant: "AN12A" } },
    }),
    env,
    {
      workersAi: async (messages) => {
        calls += 1;
        captured = messages;
        return validProposalJson({ explanation: "primera propuesta" });
      },
    },
  );
  assert.equal(calls, 1);
  const firstContext = captured[1]?.content ?? "";
  assert.ok(firstContext.includes('"previousProposal":null'));
  assert.ok(firstContext.includes('"code":"AN12"'));

  await handleRequest(
    chatRequest({
      deviceId: CHAT_DEVICE,
      conversationId: CHAT_CONVERSATION,
      message: "segunda",
      context: { activeRoute: { code: "OTRA" } },
    }),
    env,
    {
      workersAi: async (messages) => {
        calls += 1;
        captured = messages;
        return validProposalJson({ explanation: "segunda propuesta" });
      },
    },
  );
  assert.equal(calls, 2);
  const secondContext = captured[1]?.content ?? "";
  // La propuesta del turno 1 es de AN12 y la ruta vigente ahora es OTRA: no
  // llega al modelo (la vigente sobreescribe lo que había en memoria).
  assert.ok(!secondContext.includes('"previousProposal":{"version":1'));
  assert.ok(secondContext.includes('"activeRouteBlock"'), "arma el bloque legible de la ruta vigente");
  assert.ok(secondContext.includes('"code":"OTRA"'), "acepta el snapshot actualizado de la ruta activa");

  await handleRequest(
    chatRequest({
      deviceId: CHAT_DEVICE,
      conversationId: CHAT_CONVERSATION,
      message: "tercera",
    }),
    env,
    {
      workersAi: async (messages) => {
        calls += 1;
        captured = messages;
        return validProposalJson({ explanation: "tercera propuesta" });
      },
    },
  );
  assert.equal(calls, 3);
  const thirdContext = captured[1]?.content ?? "";
  assert.ok(thirdContext.includes('"code":"OTRA"'), "sin snapshot nuevo conserva el guardado");
  assert.ok(thirdContext.includes('"recent"'));
  assert.ok(secondContext.includes('"role":"user"'));
});

test("sin AI_CHAT el chat funciona y avisa historial no disponible", async () => {
  const response = await handleRequest(
    chatRequest({ deviceId: CHAT_DEVICE, conversationId: CHAT_CONVERSATION, message: "hola" }),
    baseEnv(),
    { workersAi: async () => validProposalJson() },
  );
  assert.equal(response.status, 200);
  const body = (await response.json()) as Record<string, unknown>;
  assert.ok((body.warnings as string[]).includes("historial no disponible"));
  assert.equal((body.messages as unknown[]).length, 2);
});

test("respuesta informativa sin waypoints se rescata como placeholder", async () => {
  const kv = memoryKv();
  const env = baseEnv({ AI_CHAT: kv });
  const informativa = JSON.stringify({
    version: 1,
    op: "new",
    base: null,
    origin: null,
    destination: null,
    waypoints: [],
    sources: [],
    explanation: "No hay una ruta activa: seguí una del libro o creá una.",
  });
  const response = await handleRequest(
    chatRequest({
      deviceId: CHAT_DEVICE,
      conversationId: CHAT_CONVERSATION,
      message: "que ruta es esta?",
      context: { position: { lat: -34.9, lon: -56.2 }, month: "diciembre" },
    }),
    env,
    { workersAi: async () => informativa },
  );
  assert.equal(response.status, 200);
  const body = (await response.json()) as Record<string, unknown>;
  const proposal = body.proposal as Record<string, unknown>;
  assert.equal((proposal.waypoints as unknown[]).length, 2);
  assert.equal(proposal.explanation, "No hay una ruta activa: seguí una del libro o creá una.");
  assert.equal(proposal.base, null);
  assert.ok((body.warnings as string[]).includes("respuesta informativa sin ruta"));
  const origin = proposal.origin as Record<string, unknown>;
  assert.equal(origin.lat, -34.9);
  assert.equal(origin.name, "Posición actual");
});

test("el hilo se recorta a 20 turnos", async () => {
  const kv = memoryKv();
  const env = baseEnv({ AI_CHAT: kv });
  let body: Record<string, unknown> = {};
  for (let i = 0; i < 11; i++) {
    const response = await handleRequest(
      chatRequest({
        deviceId: CHAT_DEVICE,
        conversationId: CHAT_CONVERSATION,
        message: `vuelta ${i + 1}`,
      }),
      env,
      { workersAi: async () => validProposalJson() },
    );
    body = (await response.json()) as Record<string, unknown>;
  }
  assert.equal((body.messages as unknown[]).length, 20);
});

test("POST /v1/chat valida deviceId y conversationId", async () => {
  const response = await handleRequest(
    chatRequest({ deviceId: "corto", conversationId: CHAT_CONVERSATION, message: "hola" }),
    baseEnv(),
    { workersAi: async () => validProposalJson() },
  );
  assert.equal(response.status, 400);
  const body = (await response.json()) as Record<string, unknown>;
  assert.equal(body.error, "invalid_request");
});

test("CORS: el preflight permite DELETE", async () => {
  const response = await handleRequest(
    new Request("https://hn-ai.example/v1/chat", {
      method: "OPTIONS",
      headers: { Origin: ALLOWED_ORIGIN },
    }),
    baseEnv(),
  );
  assert.equal(response.status, 204);
  assert.match(response.headers.get("access-control-allow-methods") ?? "", /DELETE/);
});
