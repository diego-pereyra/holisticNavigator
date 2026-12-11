import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { parseFact, type RouteDetail, type RouteVariant } from "./catalog.ts";
import { decodeLandmask, LANDMASK_BYTES, type Landmask } from "./routing/landmask.ts";
import { hydrateProposal, isPlaceholderProposal, proposalLengthNm } from "./ai-route.ts";
import type { RouteProposal } from "./route-proposal.ts";

function loadChapter(chapter: string): RouteDetail[] {
  const text = readFileSync(`public/catalog/facts/${chapter}.jsonl`, "utf8");
  const out: RouteDetail[] = [];
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    const detail = parseFact(line);
    if (detail) out.push(detail);
  }
  return out;
}

function landmask(): Landmask {
  const bytes = readFileSync("public/basemap/land.bits");
  assert.equal(bytes.byteLength, LANDMASK_BYTES);
  return decodeLandmask(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
}

function variantOf(details: RouteDetail[], id: string): RouteVariant {
  for (const detail of details) {
    const variant = detail.variants.find((v) => v.id === id);
    if (variant) return variant;
  }
  assert.fail(`No encontré la variante ${id}`);
}

function inventedProposal(base: string | null): RouteProposal {
  return {
    version: 1,
    op: base ? "derive" : "new",
    base,
    departureWindow: { from: "2026-03-01T06:00:00Z", to: "2026-03-10T18:00:00Z" },
    constraints: { maxWindKn: 18, maxWaveM: 1.5 },
    sources: [
      { type: "libro", ref: "AN98", label: "Atlantic Crossing Guide" },
      { type: "pronostico", ref: "grib-2026-03-01" },
    ],
    explanation: "Vuelta marina sugerida por la IA.",
    waypoints: [
      { name: "Inventado 1", lat: 0, lon: 0, role: "origin", mandatory: true },
      { name: "Inventado 2", lat: 1, lon: 1, role: "via", mandatory: true },
      { name: "Inventado 3", lat: 2, lon: 2, role: "destination", mandatory: true },
    ],
  };
}

test("base AN98A reemplaza los waypoints inventados por los reales de la variante", () => {
  const details = loadChapter("AN");
  const expected = variantOf(details, "AN98A");
  const input = inventedProposal("AN98A");

  const result = hydrateProposal(input, details);

  assert.ok(result.proposal);
  assert.equal(result.proposal.op, "derive");
  assert.equal(result.proposal.base, "AN98A");
  assert.equal(result.proposal.waypoints.length, expected.waypoints.length);
  assert.equal(result.proposal.waypoints[0]!.name, expected.waypoints[0]!.name);
  assert.equal(result.proposal.waypoints[0]!.lat, expected.waypoints[0]!.lat);
  assert.equal(result.proposal.waypoints[0]!.lon, expected.waypoints[0]!.lon);
  assert.equal(result.proposal.waypoints[0]!.role, "origin");
  const last = result.proposal.waypoints[result.proposal.waypoints.length - 1]!;
  const expectedLast = expected.waypoints[expected.waypoints.length - 1]!;
  assert.equal(last.name, expectedLast.name);
  assert.equal(last.lat, expectedLast.lat);
  assert.equal(last.lon, expectedLast.lon);
  assert.equal(last.role, "destination");
  for (const middle of result.proposal.waypoints.slice(1, -1)) {
    assert.equal(middle.role, "via");
  }
  assert.ok(result.proposal.waypoints.every((w) => w.mandatory));
  assert.ok(result.warnings.some((w) => w.includes("AN98A")));
});

test("base AN98 (código de ruta) usa una variante del catálogo", () => {
  const details = loadChapter("AN");
  const input = inventedProposal("AN98");

  const result = hydrateProposal(input, details);

  assert.ok(result.proposal);
  assert.equal(result.proposal.op, "derive");
  assert.match(result.proposal.base ?? "", /^AN98[AB]$/);
  const chosen = variantOf(details, result.proposal.base ?? "");
  assert.equal(result.proposal.waypoints.length, chosen.waypoints.length);
  assert.equal(result.proposal.waypoints[0]!.name, chosen.waypoints[0]!.name);
  assert.equal(result.proposal.waypoints[0]!.lat, chosen.waypoints[0]!.lat);
  assert.ok(result.warnings.length > 0);
});

test("propuesta nueva segura sin base se conserva", () => {
  const details = loadChapter("AN");
  const input: RouteProposal = {
    version: 1,
    op: "new",
    base: null,
    sources: [{ type: "catalogo", ref: "AN98" }],
    explanation: "Travesía de océano abierto.",
    waypoints: [
      { name: "A", lat: 30, lon: -40, role: "origin", mandatory: true },
      { name: "B", lat: 35, lon: -45, role: "via", mandatory: true },
      { name: "C", lat: 40, lon: -50, role: "destination", mandatory: true },
    ],
  };

  const result = hydrateProposal(input, details, landmask());

  assert.ok(result.proposal);
  assert.deepEqual(result.proposal.waypoints, input.waypoints);
  assert.equal(result.proposal.base, null);
});

test("propuesta nueva que cruza tierra se ajusta a una variante del catálogo", () => {
  const details = loadChapter("AN");
  const input: RouteProposal = {
    version: 1,
    op: "new",
    base: null,
    departureWindow: { from: "2026-03-01", to: "2026-03-12" },
    sources: [{ type: "pronostico", ref: "grib-2026-03-01" }],
    explanation: "Cristóbal a Miami en línea recta.",
    origin: { name: "Cristobal", lat: 9.4, lon: -79.9 },
    destination: { name: "Miami", lat: 25.77, lon: -80.13 },
    waypoints: [
      { name: "Cristobal", lat: 9.4, lon: -79.9, role: "origin", mandatory: true },
      { name: "Miami", lat: 25.77, lon: -80.13, role: "destination", mandatory: true },
    ],
  };

  const result = hydrateProposal(input, details, landmask());

  assert.ok(result.proposal);
  assert.equal(result.proposal.op, "derive");
  assert.equal(result.proposal.base, "AN98A");
  assert.ok(result.warnings.some((w) => w.includes("AN98A") && w.includes("no cruzar tierra")));
  const expected = variantOf(details, "AN98A");
  assert.equal(result.proposal.waypoints.length, expected.waypoints.length);
  assert.equal(result.proposal.waypoints[0]!.name, expected.waypoints[0]!.name);
  assert.deepEqual(result.proposal.departureWindow, input.departureWindow);
  assert.deepEqual(result.proposal.sources, input.sources);
  assert.deepEqual(result.proposal.constraints, input.constraints);
  assert.equal(result.proposal.explanation, input.explanation);
});

test("propuesta nueva que cruza tierra lejos del catálogo se rechaza con aviso", () => {
  const details = loadChapter("AN");
  const input: RouteProposal = {
    version: 1,
    op: "new",
    base: null,
    sources: [],
    waypoints: [
      { name: "África oeste", lat: 20, lon: 0, role: "origin", mandatory: true },
      { name: "África centro", lat: 25, lon: 15, role: "destination", mandatory: true },
    ],
  };

  const result = hydrateProposal(input, details, landmask());

  assert.equal(result.proposal, null);
  assert.ok(result.warnings.some((w) => w.toLowerCase().includes("cruza tierra")));
});

test("hidratación no pierde ventana, fuentes ni explicación", () => {
  const details = loadChapter("AN");
  const input = inventedProposal("AN98A");

  const result = hydrateProposal(input, details, landmask());

  assert.ok(result.proposal);
  assert.deepEqual(result.proposal.departureWindow, input.departureWindow);
  assert.deepEqual(result.proposal.sources, input.sources);
  assert.deepEqual(result.proposal.constraints, input.constraints);
  assert.equal(result.proposal.explanation, input.explanation);
});

test("proposalLengthNm e isPlaceholderProposal detectan la propuesta degenerada", () => {
  const placeholder: RouteProposal = {
    version: 1,
    op: "new",
    base: null,
    sources: [],
    waypoints: [
      { name: "Position actual", lat: -34.9, lon: -56.2, role: "origin", mandatory: true },
      { name: "Destino desconocido", lat: -34.9, lon: -56.2, role: "destination", mandatory: true },
    ],
  };
  assert.equal(proposalLengthNm(placeholder), 0);
  assert.ok(isPlaceholderProposal(placeholder));

  const real: RouteProposal = {
    version: 1,
    op: "new",
    base: null,
    sources: [],
    waypoints: [
      { name: "Montevideo", lat: -34.9, lon: -56.2, role: "origin", mandatory: true },
      { name: "Buenos Aires", lat: -34.6, lon: -58.4, role: "destination", mandatory: true },
    ],
  };
  assert.ok(proposalLengthNm(real) > 100);
  assert.ok(!isPlaceholderProposal(real));
});
