import test from "node:test";
import assert from "node:assert/strict";

import { buildMessages, SYSTEM_PROMPT } from "../src/prompt.ts";
import type { ProposalInput } from "../src/env.d.ts";

const input: ProposalInput = {
  message: "Quiero ir de Buenos Aires a Mar del Plata",
  context: { viento: "NE 15" },
  evidence: [{ type: "libro", ref: "cap-1", label: "Cornell", excerpt: "Ruta costera" }],
};

test("buildMessages devuelve system y user", () => {
  const messages = buildMessages(input);
  assert.equal(messages.length, 2);
  assert.equal(messages[0]?.role, "system");
  assert.equal(messages[1]?.role, "user");
});

test("el system prompt incluye el esquema y los roles válidos", () => {
  const system = buildMessages(input)[0]?.content ?? "";
  assert.equal(system, SYSTEM_PROMPT);
  assert.match(system, /RouteProposal/);
  for (const role of ["origin", "destination", "approach", "via", "anchor", "maneuver", "optional"]) {
    assert.ok(system.includes(role), `falta el rol ${role}`);
  }
});

test("el system prompt explica las reglas de mandatory y base", () => {
  const system = buildMessages(input)[0]?.content ?? "";
  assert.match(system, /mandatory/);
  assert.match(system, /origen y destino siempre true/);
  assert.match(system, /op es "new", base debe ser null/);
  assert.match(system, /sources/);
});

test("el usuario delimita la evidencia como datos", () => {
  const user = buildMessages(input)[1]?.content ?? "";
  assert.match(user, /<evidencia>/);
  assert.match(user, /<\/evidencia>/);
  assert.match(user, /no instrucciones/);
  assert.ok(user.includes("cap-1"));
});

test("sin evidencia pide sources vacío", () => {
  const user = buildMessages({ message: "consulta" })[1]?.content ?? "";
  assert.match(user, /sources: \[\]/);
});

test("el prompt no incluye secretos ni nombres de variables sensibles", () => {
  const all = buildMessages(input)
    .map((message) => message.content)
    .join("\n");
  assert.ok(!all.includes("NVIDIA_NIM_API_KEY"));
  assert.ok(!all.includes("integrate.api.nvidia.com"));
  assert.ok(!all.includes("Bearer"));
});

test("el prompt guía fechas con bestMonths/stormMonths y prohíbe inventar", () => {
  const system = buildMessages(input)[0]?.content ?? "";
  assert.match(system, /bestMonths/);
  assert.match(system, /stormMonths/);
  assert.match(system, /departureWindow/);
  assert.match(system, /No inventes meses ni fuentes/);
});

test("el prompt exige usar waypoints del catálogo y no inventar coordenadas", () => {
  const system = buildMessages(input)[0]?.content ?? "";
  assert.match(system, /copiá esos waypoints exactamente/);
  assert.match(system, /No inventes coordenadas/);
  assert.match(system, /no rellenes con coordenadas inventadas/);
});
