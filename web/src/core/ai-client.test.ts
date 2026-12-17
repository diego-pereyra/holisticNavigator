import test from "node:test";
import assert from "node:assert/strict";

import {
  AI_ENDPOINT,
  AiError,
  aiHealth,
  askRouteChat,
  askRouteProposal,
  deleteChatHistory,
  loadChatHistory,
  type AiClientOptions,
  type AiErrorCode,
} from "./ai-client.ts";
import type { RouteProposal } from "./route-proposal.ts";

function sampleProposal(): RouteProposal {
  return {
    version: 1,
    op: "new",
    base: null,
    origin: { name: "Salida", lat: -34.6, lon: -58.4 },
    destination: { name: "Llegada", lat: -35.0, lon: -57.0 },
    waypoints: [
      { name: "Salida", lat: -34.6, lon: -58.4, role: "origin", mandatory: true },
      { name: "Llegada", lat: -35.0, lon: -57.0, role: "destination", mandatory: true },
    ],
    sources: [{ type: "libro", ref: "AN12", label: "Derrotero" }],
  };
}

function sampleAnswer() {
  return {
    proposal: sampleProposal(),
    provider: "workers-ai",
    model: "modelo-prueba",
    warnings: ["sin viento cargado"],
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function fakeFetch(handler: (url: string, init?: RequestInit) => Promise<Response>): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) =>
    handler(String(input), init)) as unknown as typeof fetch;
}

function isAiError(code: AiErrorCode): (err: unknown) => boolean {
  return (err: unknown) => {
    assert.ok(err instanceof AiError, "debe ser AiError");
    assert.equal(err.code, code);
    return true;
  };
}

test("askRouteProposal envía POST y devuelve la propuesta validada", async () => {
  let capturedUrl = "";
  let capturedInit: RequestInit | undefined;
  const fetchImpl = fakeFetch(async (url, init) => {
    capturedUrl = url;
    capturedInit = init;
    return jsonResponse(sampleAnswer());
  });

  const answer = await askRouteProposal(
    { message: "andá a la costa", context: { boat: "AN12" } },
    { fetchImpl },
  );

  assert.equal(capturedUrl, `${AI_ENDPOINT}/v1/proposal`);
  assert.equal(capturedInit?.method, "POST");
  assert.equal(
    (capturedInit?.headers as Record<string, string>)["Content-Type"],
    "application/json",
  );

  const body = JSON.parse(String(capturedInit?.body));
  assert.deepEqual(body, {
    message: "andá a la costa",
    context: { boat: "AN12" },
    evidence: [],
  });

  assert.equal(answer.provider, "workers-ai");
  assert.equal(answer.model, "modelo-prueba");
  assert.deepEqual(answer.warnings, ["sin viento cargado"]);
  assert.equal(answer.proposal.waypoints.length, 2);
  assert.deepEqual(answer.proposal.sources, sampleProposal().sources);
});

test("askRouteProposal acepta un endpoint propio", async () => {
  const captured: string[] = [];
  const fetchImpl = fakeFetch(async (url) => {
    captured.push(url);
    return jsonResponse(sampleAnswer());
  });
  await askRouteProposal({ message: "hola" }, { fetchImpl, endpoint: "https://otro.test" });
  assert.deepEqual(captured, ["https://otro.test/v1/proposal"]);
});

test("propuesta inválida devuelve invalid_response", async () => {
  const fetchImpl = fakeFetch(async () => jsonResponse({ ...sampleAnswer(), proposal: { version: 2 } }));
  await assert.rejects(askRouteProposal({ message: "x" }, { fetchImpl }), isAiError("invalid_response"));
});

test("provider, model o warnings inválidos devuelven invalid_response", async () => {
  const badBodies = [
    { ...sampleAnswer(), provider: "otro" },
    { ...sampleAnswer(), model: 42 },
    { ...sampleAnswer(), warnings: "no-es-arreglo" },
    { ...sampleAnswer(), warnings: [1, 2] },
  ];
  for (const body of badBodies) {
    const fetchImpl = fakeFetch(async () => jsonResponse(body));
    await assert.rejects(
      askRouteProposal({ message: "x" }, { fetchImpl }),
      isAiError("invalid_response"),
    );
  }
});

test("traduce los errores HTTP a códigos", async () => {
  const cases: Array<[number, AiErrorCode]> = [
    [400, "invalid_request"],
    [413, "invalid_request"],
    [429, "rate_limited"],
    [502, "provider_unavailable"],
    [503, "provider_unavailable"],
    [504, "provider_unavailable"],
    [500, "provider_unavailable"],
  ];
  for (const [status, code] of cases) {
    const fetchImpl = fakeFetch(async () => jsonResponse({ error: "detalle interno" }, status));
    await assert.rejects(askRouteProposal({ message: "x" }, { fetchImpl }), (err: unknown) => {
      assert.ok(err instanceof AiError);
      assert.equal(err.code, code);
      assert.equal(err.status, status);
      assert.ok(!err.message.includes("detalle interno"));
      return true;
    });
  }
});

test("un fallo de red suelto reintenta y recupera", async () => {
  let calls = 0;
  const fetchImpl = fakeFetch(async () => {
    calls += 1;
    if (calls === 1) throw new TypeError("Failed to fetch");
    return jsonResponse({ ...sampleAnswer(), messages: [], activeRoute: null });
  });

  const answer = await askRouteChat(
    { deviceId: "device-12345678", conversationId: "conversation-12345678", message: "hola" },
    { fetchImpl },
  );

  assert.equal(calls, 2);
  assert.ok(answer.proposal);
});

test("error de red devuelve network", async () => {
  const fetchImpl = fakeFetch(async () => {
    throw new TypeError("falló la conexión");
  });
  await assert.rejects(
    askRouteProposal({ message: "x" }, { fetchImpl }),
    isAiError("network"),
  );
});

test("timeout aborta y devuelve network", async () => {
  let aborted = false;
  const fetchImpl = ((_url: string | URL | Request, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => {
        aborted = true;
        reject(new DOMException("abortado", "AbortError"));
      });
    })) as unknown as typeof fetch;

  const options: AiClientOptions = { fetchImpl, timeoutMs: 10 };
  await assert.rejects(askRouteProposal({ message: "x" }, options), (err: unknown) => {
    assert.ok(err instanceof AiError);
    assert.equal(err.code, "network");
    assert.equal(err.message, "El servidor de IA no respondió a tiempo.");
    return true;
  });
  assert.equal(aborted, true);
});

test("aiHealth devuelve los proveedores cuando está OK", async () => {
  let capturedUrl = "";
  let capturedInit: RequestInit | undefined;
  const fetchImpl = fakeFetch(async (url, init) => {
    capturedUrl = url;
    capturedInit = init;
    return jsonResponse({ ok: true, providers: { workersAi: true, nim: false } });
  });

  const health = await aiHealth({ fetchImpl });

  assert.equal(capturedUrl, `${AI_ENDPOINT}/health`);
  assert.equal(capturedInit?.method, "GET");
  assert.equal(health.ok, true);
  assert.deepEqual(health.providers, { workersAi: true, nim: false });
});

test("aiHealth cae a ok:false sin lanzar", async () => {
  const failing = fakeFetch(async () => {
    throw new TypeError("sin red");
  });
  assert.deepEqual(await aiHealth({ fetchImpl: failing }), {
    ok: false,
    providers: { workersAi: false, nim: false },
  });

  const down = fakeFetch(async () => jsonResponse({ ok: false }, 503));
  assert.deepEqual(await aiHealth({ fetchImpl: down }), {
    ok: false,
    providers: { workersAi: false, nim: false },
  });

  const malformed = fakeFetch(async () => jsonResponse({ ok: true, providers: { workersAi: "sí" } }));
  assert.deepEqual(await aiHealth({ fetchImpl: malformed }), {
    ok: false,
    providers: { workersAi: false, nim: false },
  });
});

test("askRouteChat envía POST con el hilo y devuelve turnos y ruta activa", async () => {
  let capturedUrl = "";
  let capturedInit: RequestInit | undefined;
  const fetchImpl = fakeFetch(async (url, init) => {
    capturedUrl = url;
    capturedInit = init;
    return jsonResponse({
      ...sampleAnswer(),
      messages: [
        { role: "user", text: "hola", at: 1 },
        { role: "assistant", text: "listo", at: 2, proposal: sampleProposal() },
      ],
      activeRoute: { code: "AN12" },
    });
  });

  const answer = await askRouteChat(
    {
      deviceId: "device-12345678",
      conversationId: "conversation-12345678",
      message: "hola",
      context: { month: "marzo" },
      evidence: [],
      activeRoute: { code: "AN12" },
    },
    { fetchImpl },
  );

  assert.equal(capturedUrl, `${AI_ENDPOINT}/v1/chat`);
  assert.equal(capturedInit?.method, "POST");
  const body = JSON.parse(String(capturedInit?.body)) as Record<string, unknown>;
  assert.equal(body.deviceId, "device-12345678");
  assert.equal(body.conversationId, "conversation-12345678");
  assert.equal(body.message, "hola");
  assert.deepEqual(body.context, { month: "marzo" });
  assert.deepEqual(body.activeRoute, { code: "AN12" });
  assert.equal(answer.messages.length, 2);
  assert.deepEqual(answer.activeRoute, { code: "AN12" });
  assert.deepEqual(answer.proposal, sampleProposal());
});

test("askRouteChat rechaza respuestas sin una propuesta válida", async () => {
  const invalid = fakeFetch(async () =>
    jsonResponse({ ...sampleAnswer(), proposal: { version: 99 }, messages: [] }),
  );
  await assert.rejects(
    askRouteChat(
      { deviceId: "device-12345678", conversationId: "conversation-12345678", message: "hola" },
      { fetchImpl: invalid },
    ),
    isAiError("invalid_response"),
  );
});

test("fetchImpl se invoca como función suelta, no como método (regresión: Illegal invocation)", async () => {
  let observedThis: unknown = "sin llamar";
  const fetchImpl = function (this: unknown) {
    observedThis = this;
    return Promise.resolve(jsonResponse({ ...sampleAnswer(), messages: [], activeRoute: null }));
  } as unknown as typeof fetch;

  await askRouteChat(
    { deviceId: "device-12345678", conversationId: "conversation-12345678", message: "hola" },
    { fetchImpl },
  );

  assert.equal(observedThis, undefined);
});

test("loadChatHistory pide GET con deviceId y conversationId", async () => {
  let capturedUrl = "";
  let capturedInit: RequestInit | undefined;
  const fetchImpl = fakeFetch(async (url, init) => {
    capturedUrl = url;
    capturedInit = init;
    return jsonResponse({
      messages: [{ role: "user", text: "hola", at: 1 }],
      proposal: sampleProposal(),
      activeRoute: { code: "AN12" },
    });
  });

  const history = await loadChatHistory("device-12345678", "conversation-12345678", { fetchImpl });

  assert.equal(capturedInit?.method, "GET");
  const parsed = new URL(capturedUrl);
  assert.equal(parsed.pathname, "/v1/chat");
  assert.equal(parsed.searchParams.get("deviceId"), "device-12345678");
  assert.equal(parsed.searchParams.get("conversationId"), "conversation-12345678");
  assert.equal(history.messages.length, 1);
  assert.deepEqual(history.proposal, sampleProposal());
  assert.deepEqual(history.activeRoute, { code: "AN12" });
});

test("loadChatHistory trata 404 como hilo vacío", async () => {
  const fetchImpl = fakeFetch(async () => jsonResponse({ error: "no existe" }, 404));
  assert.deepEqual(await loadChatHistory("device-12345678", "conversation-12345678", { fetchImpl }), {
    messages: [],
    proposal: null,
    activeRoute: null,
  });
});

test("deleteChatHistory manda DELETE y acepta 204 o 404", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const ok = fakeFetch(async (url, init) => {
    calls.push({ url, init });
    return new Response(null, { status: 204 });
  });
  await deleteChatHistory("device-12345678", "conversation-12345678", { fetchImpl: ok });
  assert.equal(calls[0]?.init?.method, "DELETE");
  const body = JSON.parse(String(calls[0]?.init?.body)) as Record<string, unknown>;
  assert.deepEqual(body, { deviceId: "device-12345678", conversationId: "conversation-12345678" });

  const missing = fakeFetch(async () => jsonResponse({ error: "no existe" }, 404));
  await deleteChatHistory("device-12345678", "conversation-12345678", { fetchImpl: missing });

  const failing = fakeFetch(async () => jsonResponse({ error: "boom" }, 500));
  await assert.rejects(
    deleteChatHistory("device-12345678", "conversation-12345678", { fetchImpl: failing }),
    isAiError("provider_unavailable"),
  );
});
