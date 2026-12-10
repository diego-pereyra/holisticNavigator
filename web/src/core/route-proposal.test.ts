import test from "node:test";
import assert from "node:assert/strict";

import {
  parseProposalGpx,
  parseRouteProposal,
  proposalToGpx,
  proposalToOwnRoute,
  type RouteProposal,
} from "./route-proposal.ts";
import {
  addWaypoint,
  newOwnRoute,
  ownRouteToGpx,
  setMandatory,
  totalNm,
} from "./routes-own.ts";

function sampleProposal(): RouteProposal {
  return {
    version: 1,
    op: "derive",
    base: "AN12",
    origin: { name: "Salida", lat: -34.6, lon: -58.4 },
    destination: { name: "Llegada", lat: -35.0, lon: -57.0 },
    departureWindow: { from: "2026-12-10T06:00:00Z", to: "2026-12-10T12:00:00Z" },
    arrivalDeadline: "2026-12-11T18:00:00Z",
    waypoints: [
      {
        name: "Salida & <puerto>",
        lat: -34.6,
        lon: -58.4,
        role: "origin",
        mandatory: true,
        sources: [{ type: "libro", ref: "AN12", label: "Derrotero" }],
      },
      { name: "Paso", lat: -34.8, lon: -58.0, role: "via", mandatory: false },
      {
        name: "Llegada",
        lat: -35.0,
        lon: -57.0,
        role: "destination",
        mandatory: true,
        sources: [{ type: "internet", ref: "https://ejemplo.test" }],
      },
    ],
    constraints: { maxWindKn: 20, maxWaveM: 1.5, maxBoatSpeedKn: 6 },
    sources: [
      { type: "libro", ref: "AN12", label: "Derrotero Río de la Plata" },
      { type: "internet", ref: "https://ejemplo.test/ruta" },
    ],
    explanation: "Ruta costera <segura> & directa",
  };
}

function minimalProposal(): RouteProposal {
  return {
    version: 1,
    op: "new",
    base: null,
    waypoints: [
      { name: "A", lat: 0, lon: 0, role: "origin", mandatory: true },
      { name: "B", lat: 0, lon: 1, role: "destination", mandatory: true },
    ],
    sources: [],
  };
}

function asRaw(value: RouteProposal, patch: Record<string, unknown>): unknown {
  return { ...value, ...patch };
}

test("AI-DATA.2 acepta una propuesta válida completa", () => {
  const result = parseRouteProposal(sampleProposal());
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.proposal.op, "derive");
  assert.equal(result.proposal.base, "AN12");
  assert.equal(result.proposal.waypoints.length, 3);
  assert.deepEqual(result.proposal.waypoints.map((w) => w.mandatory), [true, false, true]);
  assert.deepEqual(result.proposal.waypoints.map((w) => w.role), ["origin", "via", "destination"]);
  assert.equal(result.proposal.arrivalDeadline, "2026-12-11T18:00:00Z");
  assert.deepEqual(result.proposal.constraints, { maxWindKn: 20, maxWaveM: 1.5, maxBoatSpeedKn: 6 });
  assert.deepEqual(result.proposal.origin, { name: "Salida", lat: -34.6, lon: -58.4 });
  assert.deepEqual(result.proposal.destination, { name: "Llegada", lat: -35.0, lon: -57.0 });
  assert.deepEqual(result.proposal.sources, [
    { type: "libro", ref: "AN12", label: "Derrotero Río de la Plata" },
    { type: "internet", ref: "https://ejemplo.test/ruta" },
  ]);
  assert.equal(result.proposal.explanation, "Ruta costera <segura> & directa");
});

test("AI-DATA.1 acepta JSON en texto y waypoints sin extremos obligatorios", () => {
  const proposal = minimalProposal();
  const result = parseRouteProposal(JSON.stringify(proposal));
  assert.equal(result.ok, true);
  assert.equal(parseRouteProposal("no es json").ok, false);

  const noMandatory = minimalProposal();
  noMandatory.waypoints = noMandatory.waypoints.map((w) => ({ ...w, mandatory: false }));
  assert.equal(parseRouteProposal(noMandatory).ok, true);
});

test("AI-DATA.1 rechaza versión distinta de 1", () => {
  const result = parseRouteProposal(asRaw(sampleProposal(), { version: 2 }));
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.ok(result.errors.some((e) => e.includes("version")));
});

test("AI-DATA.1 rechaza op inválido", () => {
  const result = parseRouteProposal(asRaw(sampleProposal(), { op: "replan" }));
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.ok(result.errors.some((e) => e.includes("op")));
});

test("AI-DATA.1 exige base en derive y optimize", () => {
  for (const op of ["derive", "optimize"] as const) {
    const result = parseRouteProposal(asRaw(sampleProposal(), { op, base: null }));
    assert.equal(result.ok, false, `op ${op} sin base debe fallar`);
    if (result.ok) continue;
    assert.ok(result.errors.some((e) => e.includes("base")));
  }
  // `new` no necesita base.
  assert.equal(parseRouteProposal(asRaw(minimalProposal(), { base: null })).ok, true);
});

test("AI-DATA.1 rechaza menos de 2 waypoints", () => {
  const result = parseRouteProposal(asRaw(minimalProposal(), { waypoints: [minimalProposal().waypoints[0]] }));
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.ok(result.errors.some((e) => e.includes("2 waypoints")));
});

test("AI-DATA.1 rechaza coordenadas no finitas o fuera de rango", () => {
  for (const patch of [{ lat: Number.NaN }, { lat: 100 }, { lon: 200 }, { lat: "0" }]) {
    const proposal = minimalProposal();
    proposal.waypoints = proposal.waypoints.map((w, i) => (i === 0 ? { ...w, ...patch } : w));
    assert.equal(parseRouteProposal(proposal).ok, false, `parche ${JSON.stringify(patch)}`);
  }
});

test("AI-DATA.1 rechaza nombre vacío, role inválido y mandatory no booleano", () => {
  const emptyName = minimalProposal();
  emptyName.waypoints = emptyName.waypoints.map((w, i) => (i === 0 ? { ...w, name: "   " } : w));
  assert.equal(parseRouteProposal(emptyName).ok, false);

  const badRole = minimalProposal();
  // @ts-expect-error role deliberadamente inválido
  badRole.waypoints = badRole.waypoints.map((w, i) => (i === 0 ? { ...w, role: "capitan" } : w));
  assert.equal(parseRouteProposal(badRole).ok, false);

  const badMandatory = minimalProposal();
  // @ts-expect-error mandatory deliberadamente no booleano
  badMandatory.waypoints = badMandatory.waypoints.map((w, i) => (i === 0 ? { ...w, mandatory: "si" } : w));
  assert.equal(parseRouteProposal(badMandatory).ok, false);
});

test("AI-DATA.2 rechaza fuentes mal formadas en waypoints y propuesta", () => {
  const notArray = minimalProposal();
  // @ts-expect-error sources deliberadamente inválidas
  notArray.waypoints = notArray.waypoints.map((w, i) => (i === 0 ? { ...w, sources: "libro" } : w));
  assert.equal(parseRouteProposal(notArray).ok, false);

  const badType = minimalProposal();
  // @ts-expect-error tipo de fuente inválido
  badType.waypoints = badType.waypoints.map((w, i) =>
    i === 0 ? { ...w, sources: [{ type: "revista", ref: "x" }] } : w,
  );
  assert.equal(parseRouteProposal(badType).ok, false);

  const emptyRef = minimalProposal();
  emptyRef.waypoints = emptyRef.waypoints.map((w, i) =>
    i === 0 ? { ...w, sources: [{ type: "libro", ref: "   " }] } : w,
  );
  assert.equal(parseRouteProposal(emptyRef).ok, false);

  const missingProposalSources = minimalProposal();
  // @ts-expect-error sources de propuesta deliberadamente ausentes
  delete missingProposalSources.sources;
  const missing = parseRouteProposal(missingProposalSources);
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.ok(missing.errors.some((e) => e.includes("sources")));

  const badProposalSource = asRaw(minimalProposal(), { sources: [{ type: "libro", ref: " " }] });
  assert.equal(parseRouteProposal(badProposalSource).ok, false);
});

test("AI-DATA.1 crea una ruta propia MIA-* conservando mandatory y distancia", () => {
  const proposal = sampleProposal();
  const route = proposalToOwnRoute(proposal, "MIA-abc123", 1_000);
  assert.equal(route.id, "MIA-abc123");
  assert.equal(route.createdAt, 1_000);
  assert.equal(route.updatedAt, 1_000);
  assert.equal(route.name, "Salida → Llegada");
  assert.deepEqual(route.waypoints.map((w) => w.mandatory), [true, false, true]);
  assert.deepEqual(route.waypoints.map((w) => w.name), ["Salida & <puerto>", "Paso", "Llegada"]);
  assert.ok(route.distanceNm > 0);
  assert.ok(Math.abs(route.distanceNm - totalNm(route)) < 1e-9, "distancia recalculada");
  // Los waypoints de la ruta no comparten objeto con la propuesta.
  assert.notEqual(route.waypoints[0], proposal.waypoints[0]);
});

test("AI-DATA.1 crear una ruta propia no toca rutas existentes", () => {
  const existing = addWaypoint(newOwnRoute("MIA-vieja", "Existente", 1), 10, 10);
  const snapshot = JSON.stringify(existing);
  proposalToOwnRoute(sampleProposal(), "MIA-nueva", 2);
  assert.equal(JSON.stringify(existing), snapshot);

  const fallback = proposalToOwnRoute(minimalProposal(), "MIA-min", 3);
  assert.equal(fallback.name, "Propuesta IA");
});

test("AI-DATA.2 exporta GPX 1.1 con namespace y extensiones hn:", () => {
  const gpx = proposalToGpx(sampleProposal());
  assert.ok(gpx.includes('xmlns:hn="https://holisticnavigator.app/ns/1"'));
  assert.ok(gpx.includes('<hn:proposal version="1" op="derive" base="AN12">'));
  assert.ok(gpx.includes("<hn:mandatory>true</hn:mandatory>"));
  assert.ok(gpx.includes("<hn:mandatory>false</hn:mandatory>"));
  assert.ok(gpx.includes("<hn:role>origin</hn:role>"));
  assert.ok(gpx.includes('<hn:source type="libro" ref="AN12" label="Derrotero"/>'));
  assert.ok(gpx.includes("<hn:arrivalDeadline>2026-12-11T18:00:00Z</hn:arrivalDeadline>"));
  assert.ok(gpx.includes('maxWindKn="20"'));
  assert.ok(gpx.includes('from="2026-12-10T06:00:00Z"'));
  assert.ok(gpx.includes('<hn:origin name="Salida" lat="-34.6" lon="-58.4"/>'));
  assert.ok(gpx.includes('<hn:destination name="Llegada" lat="-35" lon="-57"/>'));
  assert.ok(gpx.includes('<hn:source type="libro" ref="AN12" label="Derrotero Río de la Plata"/>'));
  assert.ok(gpx.includes('<hn:source type="internet" ref="https://ejemplo.test/ruta"/>'));
  assert.ok(gpx.includes("<hn:explanation>Ruta costera &lt;segura&gt; &amp; directa</hn:explanation>"));
  // Escape XML del nombre.
  assert.ok(gpx.includes("<name>Salida &amp; &lt;puerto&gt;</name>"));
});

test("AI-DATA.2 el GPX de departureWindow tiene un solo atributo to", () => {
  const gpx = proposalToGpx(sampleProposal());
  const windowTag = /<hn:departureWindow\b[^>]*?\/?>/.exec(gpx);
  assert.ok(windowTag, "hay <hn:departureWindow>");
  const tag = windowTag[0];
  assert.equal((tag.match(/\bto="/g) ?? []).length, 1, "un solo to");
  assert.equal((tag.match(/\bfrom="/g) ?? []).length, 1, "un solo from");

  const back = parseProposalGpx(gpx);
  assert.ok(back !== null);
  assert.deepEqual(back.departureWindow, sampleProposal().departureWindow);
});

test("AI-DATA.1 GPX sin extensiones hn: nace con waypoints obligatorios", () => {
  const external =
    '<?xml version="1.0"?>' +
    '<gpx version="1.1" creator="Otra app"><rte><name>Externa</name>' +
    '<rtept lat="0" lon="0"><name>A</name></rtept>' +
    '<rtept lat="0" lon="1"><name>B</name></rtept>' +
    "</rte></gpx>";
  const parsed = parseProposalGpx(external);
  assert.ok(parsed !== null);
  assert.equal(parsed.op, "new");
  assert.equal(parsed.base, null);
  assert.deepEqual(parsed.waypoints.map((w) => w.mandatory), [true, true]);
  assert.deepEqual(parsed.waypoints.map((w) => w.role), ["via", "via"]);
});

test("AI-DATA.2 round-trip proposalToGpx -> parseProposalGpx", () => {
  const proposal = sampleProposal();
  const back = parseProposalGpx(proposalToGpx(proposal));
  assert.ok(back !== null);
  assert.equal(back.op, proposal.op);
  assert.equal(back.base, proposal.base);
  assert.deepEqual(back.origin, proposal.origin);
  assert.deepEqual(back.destination, proposal.destination);
  assert.deepEqual(back.waypoints, proposal.waypoints);
  assert.equal(back.arrivalDeadline, proposal.arrivalDeadline);
  assert.deepEqual(back.constraints, proposal.constraints);
  assert.deepEqual(back.departureWindow, proposal.departureWindow);
  assert.deepEqual(back.sources, proposal.sources);
  assert.equal(back.explanation, proposal.explanation);
});

test("AI-DATA.1 ownRouteToGpx -> parseProposalGpx conserva mandatory", () => {
  let route = newOwnRoute("MIA-r1", "Propia", 1);
  route = addWaypoint(route, 0, 0, "A");
  route = addWaypoint(route, 0, 1, "B");
  route = addWaypoint(route, 0, 2, "C");
  route = setMandatory(route, 1, false);

  const gpx = ownRouteToGpx(route);
  assert.ok(gpx.includes('xmlns:hn="https://holisticnavigator.app/ns/1"'));
  const back = parseProposalGpx(gpx);
  assert.ok(back !== null);
  assert.deepEqual(back.waypoints.map((w) => w.mandatory), [true, false, true]);
  assert.deepEqual(back.waypoints.map((w) => w.name), ["A", "B", "C"]);
});

test("AI-DATA.1 parseProposalGpx rechaza GPX inválidos", () => {
  assert.equal(parseProposalGpx("no es xml"), null);
  assert.equal(
    parseProposalGpx('<gpx><rte><rtept lat="0" lon="0"><name>A</name></rtept></rte></gpx>'),
    null,
    "menos de 2 waypoints",
  );

  const gpx = proposalToGpx(sampleProposal());
  const v2 = gpx.replace('<hn:proposal version="1"', '<hn:proposal version="2"');
  assert.equal(parseProposalGpx(v2), null, "versión distinta de 1");
});
