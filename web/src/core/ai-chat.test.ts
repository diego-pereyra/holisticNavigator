import test from "node:test";
import assert from "node:assert/strict";

import {
  MAX_CHAT_TURNS,
  RECENT_CHAT_TURNS,
  appendChatTurn,
  chatPromptContext,
  formatActiveRouteBlock,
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
  const proposal = { ...sampleProposal(), base: "AN12", op: "derive" as const };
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

test("chatPromptContext descarta previousProposal de otra ruta (la vigente sobreescribe)", () => {
  const vieja = { ...sampleProposal(), base: "AN94A", op: "derive" as const };
  const messages: ChatTurn[] = [
    turn(0),
    { role: "assistant", text: "de AN94", at: 1, proposal: vieja },
  ];
  const context = chatPromptContext({ messages, activeRoute: { code: "MIA-ruta3" }, updatedAt: 0 });
  assert.equal(context.previousProposal, null);
  assert.equal(context.recent.length, 0);
  assert.deepEqual(context.activeRoute, { code: "MIA-ruta3" });
});

test("chatPromptContext conserva previousProposal de la ruta vigente (variante incluida)", () => {
  const misma = { ...sampleProposal(), base: "MIA-ruta3", op: "derive" as const };
  const messages: ChatTurn[] = [
    turn(0),
    { role: "assistant", text: "a", at: 1, proposal: misma },
  ];
  const context = chatPromptContext({ messages, activeRoute: { code: "MIA-ruta3" }, updatedAt: 0 });
  assert.deepEqual(context.previousProposal, misma);

  const conVariante = { ...sampleProposal(), base: "AN12A", op: "derive" as const };
  const messagesVariante: ChatTurn[] = [
    turn(0),
    { role: "assistant", text: "a", at: 1, proposal: conVariante },
  ];
  const contextoCatalogo = chatPromptContext(
    { messages: messagesVariante, activeRoute: { code: "AN12" }, updatedAt: 0 },
  );
  assert.deepEqual(contextoCatalogo.previousProposal, conVariante);
});

test("formatActiveRouteBlock arma el bloque legible con origen, destino y waypoints", () => {
  const block = formatActiveRouteBlock({
    code: "MIA-ruta3",
    state: "seleccionada",
    title: "Ruta 3",
    origin: { name: "Montevideo", lat: -34.8861, lon: -56.2435 },
    destination: { name: "Porto Belo", lat: -27.3565, lon: -48.5263 },
    waypoints: [
      { name: "Montevideo", lat: -34.8861, lon: -56.2435 },
      { name: "Virada 1", lat: -32.2146, lon: -51.9524 },
      { name: "Porto Belo", lat: -27.3565, lon: -48.5263 },
    ],
  });
  assert.ok(block.includes("Ruta en mano VIGENTE"));
  assert.ok(block.includes("Ruta 3"));
  assert.ok(block.includes("[MIA-ruta3]"));
  assert.ok(block.includes("Origen: Montevideo (-34.8861, -56.2435)"));
  assert.ok(block.includes("Destino: Porto Belo (-27.3565, -48.5263)"));
  assert.ok(block.includes("Montevideo → Virada 1 → Porto Belo"));
  assert.ok(block.includes("la está mirando en el mapa"));
});

test("formatActiveRouteBlock cae a los waypoints si no hay origin/destination", () => {
  const block = formatActiveRouteBlock({
    code: "AN12",
    state: "siguiendo",
    title: "Europe to North America",
    waypoints: [
      { name: "Falmouth", lat: 50.15, lon: -5.05 },
      { name: "Halifax", lat: 44.65, lon: -63.57 },
    ],
    nextWaypoint: { name: "Halifax", lat: 44.65, lon: -63.57 },
    remainingNm: 123.4,
  });
  assert.ok(block.includes("Origen: Falmouth (50.15, -5.05)"));
  assert.ok(block.includes("Destino: Halifax (44.65, -63.57)"));
  assert.ok(block.includes("Próximo waypoint: Halifax (faltan 123.4 nm)"));
  assert.ok(block.includes("la está navegando"));
});

test("formatActiveRouteBlock devuelve vacío si no hay ruta", () => {
  assert.equal(formatActiveRouteBlock(null), "");
  assert.equal(formatActiveRouteBlock("basura"), "");
});
