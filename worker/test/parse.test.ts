import test from "node:test";
import assert from "node:assert/strict";

import {
  extractJson,
  normalizeProposal,
  parseModelProposal,
} from "../src/parse.ts";
import type { Evidence } from "../src/env.d.ts";
import { validProposal, validProposalJson } from "./helpers.ts";

const evidence: Evidence[] = [{ type: "libro", ref: "cap-1" }];

test("extractJson lee JSON limpio", () => {
  const result = extractJson(validProposalJson());
  assert.equal(result.ok, true);
});

test("extractJson lee un bloque ```json", () => {
  const text = "```json\n" + validProposalJson() + "\n```";
  const result = extractJson(text);
  assert.equal(result.ok, true);
});

test("extractJson recorta texto alrededor", () => {
  const text = "Claro, acá está la propuesta:\n" + validProposalJson() + "\nEspero que sirva.";
  const result = extractJson(text);
  assert.equal(result.ok, true);
});

test("extractJson rechaza JSON inválido", () => {
  const result = extractJson("no es json {roto");
  assert.equal(result.ok, false);
});

test("parseModelProposal rechaza una propuesta inválida", () => {
  const result = parseModelProposal(JSON.stringify({ version: 1, op: "new" }), []);
  assert.equal(result.ok, false);
});

test("normaliza inyectando sources vacío", () => {
  const raw = validProposal();
  delete raw.sources;
  const warnings: string[] = [];
  const normalized = normalizeProposal(raw, [], warnings) as Record<string, unknown>;
  assert.deepEqual(normalized.sources, []);
});

test("normaliza forzando base null cuando op es new", () => {
  const warnings: string[] = [];
  const normalized = normalizeProposal(
    validProposal({ op: "new", base: "AN12" }),
    [],
    warnings,
  ) as Record<string, unknown>;
  assert.equal(normalized.base, null);
});

test("descarta fuentes con ref no provista y agrega warning", () => {
  const warnings: string[] = [];
  const raw = validProposal({
    sources: [
      { type: "libro", ref: "cap-1" },
      { type: "internet", ref: "inventada" },
    ],
  });
  const normalized = normalizeProposal(raw, evidence, warnings) as Record<string, unknown>;
  const sources = normalized.sources as Array<Record<string, unknown>>;
  assert.equal(sources.length, 1);
  assert.equal(sources[0]?.ref, "cap-1");
  assert.equal(warnings.length, 1);

  const parsed = parseModelProposal(JSON.stringify(raw), evidence);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.proposal.sources.length, 1);
  assert.ok(parsed.warnings.length >= 1);
});

test("parseModelProposal acepta una propuesta válida", () => {
  const parsed = parseModelProposal(validProposalJson(), evidence);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.proposal.version, 1);
  assert.equal(parsed.proposal.op, "new");
  assert.equal(parsed.proposal.base, null);
});
