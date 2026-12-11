import test from "node:test";
import assert from "node:assert/strict";

import {
  MAX_CHAT_TURNS,
  RECENT_CHAT_TURNS,
  appendChatTurn,
  chatPromptContext,
  latestProposal,
  normalizeChatHistory,
  normalizeChatState,
  type ChatTurn,
} from "./ai-chat.ts";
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

function turn(at: number, overrides: Partial<ChatTurn> = {}): ChatTurn {
  return { role: "user", text: `turno ${at}`, at, ...overrides };
}

test("normalizeChatHistory descarta turnos inválidos y ordena por fecha", () => {
  const history = normalizeChatHistory([
    { role: "assistant", text: "b", at: 2 },
    { role: "user", text: "a", at: 1 },
    { role: "otro", text: "x", at: 3 },
    { role: "user", text: 42, at: 4 },
    { role: "user", text: "sin fecha" },
    null,
    "no es turno",
  ]);
  assert.deepEqual(
    history.map((item) => item.text),
    ["a", "b"],
  );
});

test("normalizeChatHistory conserva solo la propuesta válida", () => {
  const proposal = sampleProposal();
  const history = normalizeChatHistory([
    turn(1, { role: "assistant", text: "ok", proposal }),
    turn(2, { role: "assistant", text: "rota", proposal: { version: 99 } }),
  ]);
  assert.equal(history.length, 2);
  assert.deepEqual(history[0]?.proposal, proposal);
  assert.equal(history[1]?.proposal, undefined);
});

test("normalizeChatHistory recorta a MAX_CHAT_TURNS", () => {
  const many = Array.from({ length: MAX_CHAT_TURNS + 8 }, (_, index) => turn(index));
  const history = normalizeChatHistory(many);
  assert.equal(history.length, MAX_CHAT_TURNS);
  assert.equal(history[0]?.at, 8);
});

test("appendChatTurn agrega y recorta", () => {
  const history = Array.from({ length: MAX_CHAT_TURNS }, (_, index) => turn(index));
  const next = appendChatTurn(history, turn(MAX_CHAT_TURNS));
  assert.equal(next.length, MAX_CHAT_TURNS);
  assert.equal(next.at(-1)?.at, MAX_CHAT_TURNS);
});

test("latestProposal devuelve la propuesta más reciente", () => {
  const first = sampleProposal();
  const second = { ...sampleProposal(), base: "AN12" };
  const history = [
    turn(1, { role: "assistant", text: "a", proposal: first }),
    turn(2, { role: "user", text: "b" }),
    turn(3, { role: "assistant", text: "c", proposal: second }),
  ];
  assert.deepEqual(latestProposal(history), second);
  assert.equal(latestProposal([turn(1)]), null);
});

test("normalizeChatState tolera basura y conserva activeRoute", () => {
  const vacio = normalizeChatState(null);
  assert.deepEqual(vacio.messages, []);
  assert.equal(typeof vacio.updatedAt, "number");

  const estado = normalizeChatState({
    messages: [turn(1, { role: "user", text: "hola" })],
    activeRoute: { code: "AN12" },
    updatedAt: 123,
  });
  assert.equal(estado.messages.length, 1);
  assert.deepEqual(estado.activeRoute, { code: "AN12" });
  assert.equal(estado.updatedAt, 123);
});

test("chatPromptContext arma previousProposal, últimos turnos y ruta activa", () => {
  const proposal = sampleProposal();
  const messages = Array.from({ length: RECENT_CHAT_TURNS + 4 }, (_, index) =>
    turn(index, {
      role: index % 2 === 0 ? "user" : "assistant",
      text: `m${index}`,
      ...(index === RECENT_CHAT_TURNS + 2 ? { proposal } : {}),
    }),
  );
  const context = chatPromptContext({ messages, activeRoute: { code: "AN12" }, updatedAt: 0 });
  assert.equal(context.recent.length, RECENT_CHAT_TURNS);
  assert.equal(context.recent.at(-1)?.text, `m${RECENT_CHAT_TURNS + 3}`);
  assert.deepEqual(context.previousProposal, proposal);
  assert.deepEqual(context.activeRoute, { code: "AN12" });

  const sinRuta = chatPromptContext({ messages: [], updatedAt: 0 });
  assert.equal(sinRuta.previousProposal, null);
  assert.equal(sinRuta.recent.length, 0);
  assert.equal(sinRuta.activeRoute, undefined);
});
