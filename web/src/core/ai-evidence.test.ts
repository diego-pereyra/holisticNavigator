import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { parseIndex, parseFact, type CatalogIndex, type RouteDetail } from "./catalog.ts";
import { buildEvidence, normalizeText, selectEvidenceEntries } from "./ai-evidence.ts";

function loadIndex(): CatalogIndex {
  return parseIndex(readFileSync("public/catalog/index.json", "utf8"));
}

function loadChapter(chapter: string): RouteDetail[] {
  const text = readFileSync(`public/catalog/facts/${chapter}.jsonl`, "utf8");
  const out: RouteDetail[] = [];
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    const d = parseFact(line);
    if (d) out.push(d);
  }
  return out;
}

test("normalizeText quita acentos y minúsculas", () => {
  assert.equal(normalizeText("Panamá a Miami según Cornell"), "panama a miami segun cornell");
});

test("selecciona AN98 para la pregunta de Panamá a Miami", () => {
  const index = loadIndex();
  const selected = selectEvidenceEntries(index, "¿Cuál es la mejor fecha para ir de Panamá a Miami según Cornell?", undefined, 3);
  assert.ok(selected.length > 0);
  assert.equal(selected[0]?.code, "AN98");
});

test("panama miami sin acentos también selecciona AN98", () => {
  const index = loadIndex();
  const selected = selectEvidenceEntries(index, "panama miami mejor fecha", undefined, 3);
  assert.equal(selected[0]?.code, "AN98");
});

test("la ruta seleccionada se incluye aunque no matchee el texto", () => {
  const index = loadIndex();
  const selected = selectEvidenceEntries(index, "¿cuándo conviene salir?", "AN98", 3);
  assert.equal(selected[0]?.code, "AN98");
});

test("sin coincidencia devuelve []", () => {
  const index = loadIndex();
  const selected = selectEvidenceEntries(index, "zzzz qqqq sin ruta", undefined, 3);
  assert.deepEqual(selected, []);
});

test("buildEvidence incluye bestMonths, stormMonths y waypoints de AN98", () => {
  const an = loadChapter("AN");
  const an98 = an.find((d) => d.code === "AN98");
  assert.ok(an98);
  const evidence = buildEvidence([an98!], "¿Cuál es la mejor fecha para ir de Panamá a Miami según Cornell?");
  assert.equal(evidence.length, 1);
  assert.equal(evidence[0]?.type, "catalogo");
  assert.equal(evidence[0]?.ref, "AN98");
  const excerpt = JSON.parse(evidence[0]!.excerpt ?? "{}") as Record<string, unknown>;
  const when = excerpt.when as Record<string, unknown>;
  assert.deepEqual(when.bestMonths, [3, 4, 12]);
  assert.deepEqual(when.stormMonths, [6, 7, 8, 9, 10, 11]);
  const start = excerpt.nearStartWp as Record<string, unknown>;
  const end = excerpt.nearEndWp as Record<string, unknown>;
  assert.equal(start.name, "Cristobal");
  assert.equal(end.name, "Miami");
  assert.equal(excerpt.code, "AN98");
});

test("buildEvidence incluye AN98 primero cuando viene en detalles", () => {
  const an = loadChapter("AN");
  const an98 = an.find((d) => d.code === "AN98");
  const an114 = an.find((d) => d.code === "AN114");
  assert.ok(an98);
  assert.ok(an114);
  const evidence = buildEvidence([an98!, an114!], "Panamá a Miami");
  assert.equal(evidence[0]?.ref, "AN98");
});
