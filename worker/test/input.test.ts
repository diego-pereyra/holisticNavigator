import test from "node:test";
import assert from "node:assert/strict";

import { validateInput } from "../src/index.ts";

function evidenceItem(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { type: "libro", ref: "cap-1", ...overrides };
}

test("rechaza mensaje vacío", () => {
  const result = validateInput({ message: "   " });
  assert.equal(result.ok, false);
});

test("rechaza mensaje demasiado largo", () => {
  const result = validateInput({ message: "x".repeat(4001) });
  assert.equal(result.ok, false);
});

test("acepta mensaje en el límite", () => {
  const result = validateInput({ message: "x".repeat(4000) });
  assert.equal(result.ok, true);
});

test("rechaza cuerpo que no es objeto", () => {
  const result = validateInput("hola");
  assert.equal(result.ok, false);
});

test("rechaza más de 20 ítems de evidencia", () => {
  const evidence = Array.from({ length: 21 }, (_, i) => evidenceItem({ ref: `ref-${i}` }));
  const result = validateInput({ message: "consulta", evidence });
  assert.equal(result.ok, false);
});

test("rechaza type de evidencia inválido", () => {
  const result = validateInput({ message: "consulta", evidence: [evidenceItem({ type: "otro" })] });
  assert.equal(result.ok, false);
});

test("rechaza ref vacía", () => {
  const result = validateInput({ message: "consulta", evidence: [evidenceItem({ ref: "  " })] });
  assert.equal(result.ok, false);
});

test("rechaza ref demasiado larga", () => {
  const result = validateInput({
    message: "consulta",
    evidence: [evidenceItem({ ref: "r".repeat(201) })],
  });
  assert.equal(result.ok, false);
});

test("rechaza excerpt demasiado largo", () => {
  const result = validateInput({
    message: "consulta",
    evidence: [evidenceItem({ excerpt: "e".repeat(4001) })],
  });
  assert.equal(result.ok, false);
});

test("rechaza label demasiado largo", () => {
  const result = validateInput({
    message: "consulta",
    evidence: [evidenceItem({ label: "l".repeat(201) })],
  });
  assert.equal(result.ok, false);
});

test("rechaza contexto que no es objeto", () => {
  const result = validateInput({ message: "consulta", context: [1, 2, 3] });
  assert.equal(result.ok, false);
});

test("acepta una entrada válida y normaliza la evidencia", () => {
  const result = validateInput({
    message: "  ir a Mar del Plata  ",
    context: { viento: "NE 15" },
    evidence: [evidenceItem({ ref: "  cap-1  ", label: "Cornell" })],
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.value.message, "ir a Mar del Plata");
  assert.equal(result.value.evidence?.length, 1);
  assert.equal(result.value.evidence?.[0]?.ref, "cap-1");
  assert.equal(result.value.evidence?.[0]?.label, "Cornell");
});
