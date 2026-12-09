// AI-DATA.1 — contrato puro de propuesta de ruta entre la IA y el front.
// La IA entrega una `RouteProposal` (JSON) con waypoints y metadatos; acá se
// valida, se convierte a ruta propia y se serializa a GPX 1.1 con extensiones
// `hn:`. Nada de acá toca rutas existentes ni geometría completa.
import { newOwnRoute, replaceWaypoints } from "./routes-own.ts";
import type { OwnRoute } from "./routes-own.ts";

export type ProposalOp = "new" | "derive" | "optimize";

export type WaypointRole =
  | "origin"
  | "destination"
  | "approach"
  | "via"
  | "anchor"
  | "maneuver"
  | "optional";

export type ProposalSourceType = "libro" | "catalogo" | "internet" | "pronostico" | "polar";

export interface ProposalSource {
  type: ProposalSourceType;
  ref: string;
  label?: string;
}

export interface ProposalWaypoint {
  name: string;
  lat: number;
  lon: number;
  role: WaypointRole;
  mandatory: boolean;
  sources?: ProposalSource[];
}

export interface ProposalEndpoint {
  name: string;
  lat: number;
  lon: number;
}

export interface DepartureWindow {
  from?: string;
  to?: string;
}

export interface ProposalConstraints {
  maxWindKn?: number;
  maxWaveM?: number;
  maxBoatSpeedKn?: number;
}

export interface RouteProposal {
  version: 1;
  op: ProposalOp;
  base: string | null;
  origin?: ProposalEndpoint;
  destination?: ProposalEndpoint;
  departureWindow?: DepartureWindow;
  arrivalDeadline?: string;
  waypoints: ProposalWaypoint[];
  constraints?: ProposalConstraints;
  sources: ProposalSource[];
  explanation?: string;
}

const OPS: readonly ProposalOp[] = ["new", "derive", "optimize"];

const ROLES: readonly WaypointRole[] = [
  "origin",
  "destination",
  "approach",
  "via",
  "anchor",
  "maneuver",
  "optional",
];

const SOURCE_TYPES: readonly ProposalSourceType[] = [
  "libro",
  "catalogo",
  "internet",
  "pronostico",
  "polar",
];

const NS = "https://holisticnavigator.app/ns/1";

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isOp(v: unknown): v is ProposalOp {
  return typeof v === "string" && (OPS as readonly string[]).includes(v);
}

function isRole(v: unknown): v is WaypointRole {
  return typeof v === "string" && (ROLES as readonly string[]).includes(v);
}

function isSourceType(v: unknown): v is ProposalSourceType {
  return typeof v === "string" && (SOURCE_TYPES as readonly string[]).includes(v);
}

function inRange(v: unknown, min: number, max: number): v is number {
  return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
}

function readEndpoint(v: unknown, field: string, errors: string[]): ProposalEndpoint | undefined {
  if (v === undefined || v === null) return undefined;
  if (!isRecord(v)) {
    errors.push(`${field}: debe ser un objeto con name, lat y lon`);
    return undefined;
  }
  let ok = true;
  if (typeof v.name !== "string" || v.name.trim() === "") {
    errors.push(`${field}: nombre vacío`);
    ok = false;
  }
  if (!inRange(v.lat, -90, 90)) {
    errors.push(`${field}: latitud inválida`);
    ok = false;
  }
  if (!inRange(v.lon, -180, 180)) {
    errors.push(`${field}: longitud inválida`);
    ok = false;
  }
  if (!ok) return undefined;
  return { name: (v.name as string).trim(), lat: v.lat as number, lon: v.lon as number };
}

function readSource(v: unknown, index: number, errors: string[], context = "fuente"): ProposalSource | null {
  const where = `${context} ${index + 1}`;
  if (!isRecord(v)) {
    errors.push(`${where}: debe ser un objeto`);
    return null;
  }
  let ok = true;
  if (!isSourceType(v.type)) {
    errors.push(`${where}: tipo inválido`);
    ok = false;
  }
  if (typeof v.ref !== "string" || v.ref.trim() === "") {
    errors.push(`${where}: ref vacía`);
    ok = false;
  }
  if (v.label !== undefined && typeof v.label !== "string") {
    errors.push(`${where}: label inválida`);
    ok = false;
  }
  if (!ok) return null;
  const source: ProposalSource = { type: v.type as ProposalSourceType, ref: (v.ref as string).trim() };
  if (v.label !== undefined) source.label = v.label as string;
  return source;
}

function readSources(v: unknown, errors: string[], context = "fuente"): ProposalSource[] | null {
  if (!Array.isArray(v)) {
    errors.push(`${context}s: debe ser un arreglo`);
    return null;
  }
  const sources: ProposalSource[] = [];
  let ok = true;
  v.forEach((s, i) => {
    const parsed = readSource(s, i, errors, context);
    if (parsed) sources.push(parsed);
    else ok = false;
  });
  return ok ? sources : null;
}

function readWaypoint(v: unknown, index: number, errors: string[]): ProposalWaypoint | null {
  const where = `waypoint ${index + 1}`;
  if (!isRecord(v)) {
    errors.push(`${where}: debe ser un objeto`);
    return null;
  }
  let ok = true;
  if (typeof v.name !== "string" || v.name.trim() === "") {
    errors.push(`${where}: nombre vacío`);
    ok = false;
  }
  if (!inRange(v.lat, -90, 90)) {
    errors.push(`${where}: latitud inválida`);
    ok = false;
  }
  if (!inRange(v.lon, -180, 180)) {
    errors.push(`${where}: longitud inválida`);
    ok = false;
  }
  if (!isRole(v.role)) {
    errors.push(`${where}: role inválido`);
    ok = false;
  }
  if (typeof v.mandatory !== "boolean") {
    errors.push(`${where}: mandatory debe ser booleano`);
    ok = false;
  }
  let sources: ProposalSource[] | undefined;
  if (v.sources !== undefined) {
    const parsedSources = readSources(v.sources, errors, "fuente");
    if (parsedSources === null) ok = false;
    else sources = parsedSources;
  }
  if (!ok) return null;
  const waypoint: ProposalWaypoint = {
    name: (v.name as string).trim(),
    lat: v.lat as number,
    lon: v.lon as number,
    role: v.role as WaypointRole,
    mandatory: v.mandatory as boolean,
  };
  if (sources !== undefined) waypoint.sources = sources;
  return waypoint;
}

export function parseRouteProposal(
  input: unknown,
): { ok: true; proposal: RouteProposal } | { ok: false; errors: string[] } {
  let raw: unknown = input;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return { ok: false, errors: ["JSON inválido"] };
    }
  }
  if (!isRecord(raw)) return { ok: false, errors: ["la propuesta debe ser un objeto"] };

  const errors: string[] = [];

  if (raw.version !== 1) errors.push("version debe ser 1");

  const op = isOp(raw.op) ? raw.op : null;
  if (op === null) errors.push("op inválido: usá new, derive u optimize");

  const rawBase = raw.base;
  if (rawBase !== undefined && rawBase !== null && typeof rawBase !== "string") {
    errors.push("base debe ser texto o nulo");
  }
  const base = typeof rawBase === "string" && rawBase.trim() !== "" ? rawBase.trim() : null;
  if ((op === "derive" || op === "optimize") && base === null) {
    errors.push(`base es obligatorio para op "${op}"`);
  }

  const origin = readEndpoint(raw.origin, "origin", errors);
  const destination = readEndpoint(raw.destination, "destination", errors);

  let departureWindow: DepartureWindow | undefined;
  if (raw.departureWindow !== undefined && raw.departureWindow !== null) {
    if (!isRecord(raw.departureWindow)) {
      errors.push("departureWindow debe ser un objeto");
    } else {
      const window: DepartureWindow = {};
      let ok = true;
      if (raw.departureWindow.from !== undefined) {
        if (typeof raw.departureWindow.from !== "string") {
          errors.push("departureWindow.from debe ser texto");
          ok = false;
        } else {
          window.from = raw.departureWindow.from;
        }
      }
      if (raw.departureWindow.to !== undefined) {
        if (typeof raw.departureWindow.to !== "string") {
          errors.push("departureWindow.to debe ser texto");
          ok = false;
        } else {
          window.to = raw.departureWindow.to;
        }
      }
      if (ok) departureWindow = window;
    }
  }

  let arrivalDeadline: string | undefined;
  if (raw.arrivalDeadline !== undefined && raw.arrivalDeadline !== null) {
    if (typeof raw.arrivalDeadline !== "string" || raw.arrivalDeadline.trim() === "") {
      errors.push("arrivalDeadline debe ser texto");
    } else {
      arrivalDeadline = raw.arrivalDeadline;
    }
  }

  let constraints: ProposalConstraints | undefined;
  if (raw.constraints !== undefined && raw.constraints !== null) {
    if (!isRecord(raw.constraints)) {
      errors.push("constraints debe ser un objeto");
    } else {
      const parsed: ProposalConstraints = {};
      let ok = true;
      for (const key of ["maxWindKn", "maxWaveM", "maxBoatSpeedKn"] as const) {
        const value = raw.constraints[key];
        if (value === undefined) continue;
        if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
          errors.push(`constraints.${key} inválido`);
          ok = false;
        } else {
          parsed[key] = value;
        }
      }
      if (ok) constraints = parsed;
    }
  }

  const waypoints: ProposalWaypoint[] = [];
  if (!Array.isArray(raw.waypoints)) {
    errors.push("waypoints debe ser un arreglo");
  } else {
    if (raw.waypoints.length < 2) errors.push("se requieren al menos 2 waypoints");
    raw.waypoints.forEach((w, i) => {
      const parsed = readWaypoint(w, i, errors);
      if (parsed) waypoints.push(parsed);
    });
  }

  let sources: ProposalSource[] | null = [];
  if (raw.sources === undefined || raw.sources === null) {
    errors.push("sources es obligatorio (puede ser [])");
    sources = null;
  } else {
    sources = readSources(raw.sources, errors, "fuente de propuesta");
  }

  let explanation: string | undefined;
  if (raw.explanation !== undefined && raw.explanation !== null) {
    if (typeof raw.explanation !== "string") errors.push("explanation debe ser texto");
    else explanation = raw.explanation;
  }

  if (errors.length > 0 || sources === null) return { ok: false, errors };

  const proposal: RouteProposal = { version: 1, op: op as ProposalOp, base, waypoints, sources };
  if (origin) proposal.origin = origin;
  if (destination) proposal.destination = destination;
  if (departureWindow) proposal.departureWindow = departureWindow;
  if (arrivalDeadline !== undefined) proposal.arrivalDeadline = arrivalDeadline;
  if (constraints) proposal.constraints = constraints;
  if (explanation !== undefined) proposal.explanation = explanation;
  return { ok: true, proposal };
}

// Convierte una propuesta ya validada en una ruta propia nueva. El id `MIA-*`
// lo provee el caller; los waypoints son independientes y la distancia se
// recalcula. No toca ninguna ruta existente.
export function proposalToOwnRoute(proposal: RouteProposal, id: string, now = Date.now()): OwnRoute {
  const from = proposal.origin?.name;
  const to = proposal.destination?.name;
  const name = from && to ? `${from} → ${to}` : "Propuesta IA";
  const route = newOwnRoute(id, name, now);
  return replaceWaypoints(
    route,
    proposal.waypoints.map((w) => ({ name: w.name, lat: w.lat, lon: w.lon, mandatory: w.mandatory })),
    now,
  );
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function unescapeXml(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function readAttr(attrs: string, key: string): string | null {
  const match = new RegExp(`\\b${key}\\s*=\\s*"([^"]*)"`).exec(attrs);
  return match ? unescapeXml(match[1] ?? "") : null;
}

function readNumberAttr(attrs: string, key: string): number | null {
  const raw = readAttr(attrs, key);
  if (raw === null || raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function endpointTag(tag: "origin" | "destination", endpoint?: ProposalEndpoint): string | null {
  if (!endpoint) return null;
  return `        <hn:${tag} name="${escapeXml(endpoint.name)}" lat="${endpoint.lat}" lon="${endpoint.lon}"/>`;
}

function parseEndpointTag(body: string, tag: "origin" | "destination", errors: string[]): ProposalEndpoint | undefined {
  const m = new RegExp(`<hn:${tag}\\b([^>]*?)\\/?>(?:[\\s\\S]*?<\\/${tag}>)?`, "i").exec(body);
  if (!m) return undefined;
  const attrs = m[1] ?? "";
  const name = readAttr(attrs, "name");
  const lat = readNumberAttr(attrs, "lat");
  const lon = readNumberAttr(attrs, "lon");
  if (name === null || name.trim() === "" || lat === null || lon === null) {
    errors.push(`${tag} inválido en GPX`);
    return undefined;
  }
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    errors.push(`${tag} fuera de rango en GPX`);
    return undefined;
  }
  return { name: name.trim(), lat, lon };
}

export function proposalToGpx(proposal: RouteProposal): string {
  const parts: string[] = [];
  parts.push('<?xml version="1.0" encoding="UTF-8"?>');
  parts.push(
    '<gpx version="1.1" creator="Holistic Navigator" ' +
      `xmlns="http://www.topografix.com/GPX/1/1" xmlns:hn="${NS}">`,
  );
  parts.push("  <rte>");
  parts.push("    <extensions>");
  const proposalAttrs = [`version="1"`, `op="${escapeXml(proposal.op)}"`];
  if (proposal.base !== null) proposalAttrs.push(`base="${escapeXml(proposal.base)}"`);
  parts.push(`      <hn:proposal ${proposalAttrs.join(" ")}>`);

  if (proposal.departureWindow) {
    const windowAttrs: string[] = [];
    if (proposal.departureWindow.from !== undefined) {
      windowAttrs.push(`from="${escapeXml(proposal.departureWindow.from)}"`);
    }
    if (proposal.departureWindow.to !== undefined) {
      windowAttrs.push(`to="${escapeXml(proposal.departureWindow.to)}"`);
    }
    parts.push(`        <hn:departureWindow${windowAttrs.length > 0 ? " " + windowAttrs.join(" ") : ""}/>`);
  }
  if (proposal.arrivalDeadline !== undefined) {
    parts.push(`        <hn:arrivalDeadline>${escapeXml(proposal.arrivalDeadline)}</hn:arrivalDeadline>`);
  }
  if (proposal.constraints) {
    const constraintAttrs: string[] = [];
    if (proposal.constraints.maxWindKn !== undefined) {
      constraintAttrs.push(`maxWindKn="${proposal.constraints.maxWindKn}"`);
    }
    if (proposal.constraints.maxWaveM !== undefined) {
      constraintAttrs.push(`maxWaveM="${proposal.constraints.maxWaveM}"`);
    }
    if (proposal.constraints.maxBoatSpeedKn !== undefined) {
      constraintAttrs.push(`maxBoatSpeedKn="${proposal.constraints.maxBoatSpeedKn}"`);
    }
    parts.push(
      `        <hn:constraints${constraintAttrs.length > 0 ? " " + constraintAttrs.join(" ") : ""}/>`,
    );
  }
  const originTag = endpointTag("origin", proposal.origin);
  if (originTag) parts.push(originTag);
  const destinationTag = endpointTag("destination", proposal.destination);
  if (destinationTag) parts.push(destinationTag);
  parts.push("        <hn:sources>");
  for (const source of proposal.sources) {
    const sourceAttrs = [`type="${escapeXml(source.type)}"`, `ref="${escapeXml(source.ref)}"`];
    if (source.label !== undefined) sourceAttrs.push(`label="${escapeXml(source.label)}"`);
    parts.push(`          <hn:source ${sourceAttrs.join(" ")}/>`);
  }
  parts.push("        </hn:sources>");
  if (proposal.explanation !== undefined) {
    parts.push(`        <hn:explanation>${escapeXml(proposal.explanation)}</hn:explanation>`);
  }
  parts.push("      </hn:proposal>");
  parts.push("    </extensions>");

  for (const waypoint of proposal.waypoints) {
    parts.push(`    <rtept lat="${waypoint.lat}" lon="${waypoint.lon}">`);
    parts.push(`      <name>${escapeXml(waypoint.name)}</name>`);
    parts.push("      <extensions>");
    parts.push(`        <hn:mandatory>${waypoint.mandatory ? "true" : "false"}</hn:mandatory>`);
    parts.push(`        <hn:role>${escapeXml(waypoint.role)}</hn:role>`);
    for (const source of waypoint.sources ?? []) {
      const sourceAttrs = [`type="${escapeXml(source.type)}"`, `ref="${escapeXml(source.ref)}"`];
      if (source.label !== undefined) sourceAttrs.push(`label="${escapeXml(source.label)}"`);
      parts.push(`        <hn:source ${sourceAttrs.join(" ")}/>`);
    }
    parts.push("      </extensions>");
    parts.push("    </rtept>");
  }

  parts.push("  </rte>");
  parts.push("</gpx>");
  return parts.join("\n") + "\n";
}

// Lee un GPX con `<rte>/<rtept>` y las extensiones `hn:`. Si faltan las
// extensiones (GPX de otra app), los waypoints nacen obligatorios.
export function parseProposalGpx(xml: string): RouteProposal | null {
  const rte = /<rte\b[^>]*>([\s\S]*?)<\/rte>/i.exec(xml);
  if (!rte) return null;
  const body = rte[1] ?? "";

  let op: ProposalOp = "new";
  let base: string | null = null;
  let origin: ProposalEndpoint | undefined;
  let destination: ProposalEndpoint | undefined;
  let departureWindow: DepartureWindow | undefined;
  let arrivalDeadline: string | undefined;
  let constraints: ProposalConstraints | undefined;
  const sources: ProposalSource[] = [];
  let explanation: string | undefined;

  const prop = /<hn:proposal\b([^>]*?)(?:\/>|>([\s\S]*?)<\/hn:proposal>)/i.exec(body);
  if (prop) {
    const attrs = prop[1] ?? "";
    const children = prop[2] ?? "";
    const version = readAttr(attrs, "version");
    if (version !== null && version.trim() !== "1") return null;
    const opRaw = readAttr(attrs, "op");
    if (opRaw !== null) {
      if (!isOp(opRaw)) return null;
      op = opRaw;
    }
    const baseRaw = readAttr(attrs, "base");
    if (baseRaw !== null && baseRaw.trim() !== "") base = baseRaw;

    const windowTag = /<hn:departureWindow\b([^>]*?)\/?>/i.exec(children);
    if (windowTag) {
      const from = readAttr(windowTag[1] ?? "", "from");
      const to = readAttr(windowTag[1] ?? "", "to");
      if (from !== null || to !== null) {
        const window: DepartureWindow = {};
        if (from !== null) window.from = from;
        if (to !== null) window.to = to;
        departureWindow = window;
      }
    }

    const deadlineTag = /<hn:arrivalDeadline>([\s\S]*?)<\/hn:arrivalDeadline>/i.exec(children);
    if (deadlineTag) {
      const value = unescapeXml(deadlineTag[1] ?? "").trim();
      if (value !== "") arrivalDeadline = value;
    }

    const constraintsTag = /<hn:constraints\b([^>]*?)\/?>/i.exec(children);
    if (constraintsTag) {
      const attrsText = constraintsTag[1] ?? "";
      const parsed: ProposalConstraints = {};
      const wind = readNumberAttr(attrsText, "maxWindKn");
      const wave = readNumberAttr(attrsText, "maxWaveM");
      const speed = readNumberAttr(attrsText, "maxBoatSpeedKn");
      if (wind !== null) parsed.maxWindKn = wind;
      if (wave !== null) parsed.maxWaveM = wave;
      if (speed !== null) parsed.maxBoatSpeedKn = speed;
      if (
        parsed.maxWindKn !== undefined ||
        parsed.maxWaveM !== undefined ||
        parsed.maxBoatSpeedKn !== undefined
      ) {
        constraints = parsed;
      }
    }

    const endpointErrors: string[] = [];
    origin = parseEndpointTag(children, "origin", endpointErrors);
    destination = parseEndpointTag(children, "destination", endpointErrors);
    if (endpointErrors.length > 0) return null;

    const sourceRe = /<hn:source\b([^>]*?)\/?>/gi;
    let sourceMatch: RegExpExecArray | null;
    while ((sourceMatch = sourceRe.exec(children)) !== null) {
      const sourceAttrs = sourceMatch[1] ?? "";
      const typeRaw = readAttr(sourceAttrs, "type");
      const ref = readAttr(sourceAttrs, "ref");
      const label = readAttr(sourceAttrs, "label");
      if (typeRaw === null || !isSourceType(typeRaw) || ref === null || ref.trim() === "") return null;
      const source: ProposalSource = { type: typeRaw, ref: ref.trim() };
      if (label !== null) source.label = label;
      sources.push(source);
    }

    const explanationTag = /<hn:explanation>([\s\S]*?)<\/hn:explanation>/i.exec(children);
    if (explanationTag) explanation = unescapeXml(explanationTag[1] ?? "");
  }

  const waypoints: ProposalWaypoint[] = [];
  const rteptRe = /<rtept\b([^>]*?)(?:\/>|>([\s\S]*?)<\/rtept>)/gi;
  let match: RegExpExecArray | null;
  while ((match = rteptRe.exec(body)) !== null) {
    const attrs = match[1] ?? "";
    const inner = match[2] ?? "";
    const latRaw = readAttr(attrs, "lat");
    const lonRaw = readAttr(attrs, "lon");
    if (latRaw === null || lonRaw === null) continue;
    const lat = Number(latRaw);
    const lon = Number(lonRaw);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) continue;

    const nameTag = /<name>([\s\S]*?)<\/name>/i.exec(inner);
    let name = nameTag ? unescapeXml(nameTag[1] ?? "").trim() : "";
    if (name === "") name = `WP${waypoints.length + 1}`;

    const mandatoryTag = /<hn:mandatory>\s*(true|false)\s*<\/hn:mandatory>/i.exec(inner);
    const mandatory = mandatoryTag ? (mandatoryTag[1] ?? "").toLowerCase() === "true" : true;

    const roleTag = /<hn:role>([\s\S]*?)<\/hn:role>/i.exec(inner);
    const roleRaw = roleTag ? unescapeXml(roleTag[1] ?? "").trim() : "via";
    const role = isRole(roleRaw) ? roleRaw : "via";

    const waypointSources: ProposalSource[] = [];
    const waypointSourceRe = /<hn:source\b([^>]*?)\/?>/gi;
    let waypointSourceMatch: RegExpExecArray | null;
    while ((waypointSourceMatch = waypointSourceRe.exec(inner)) !== null) {
      const sourceAttrs = waypointSourceMatch[1] ?? "";
      const typeRaw = readAttr(sourceAttrs, "type");
      const ref = readAttr(sourceAttrs, "ref");
      const label = readAttr(sourceAttrs, "label");
      if (typeRaw === null || !isSourceType(typeRaw) || ref === null || ref.trim() === "") continue;
      const source: ProposalSource = { type: typeRaw, ref: ref.trim() };
      if (label !== null) source.label = label;
      waypointSources.push(source);
    }

    const waypoint: ProposalWaypoint = { name, lat, lon, role, mandatory };
    if (waypointSources.length > 0) waypoint.sources = waypointSources;
    waypoints.push(waypoint);
  }

  if (waypoints.length < 2) return null;

  const proposal: RouteProposal = { version: 1, op, base, waypoints, sources };
  if (origin) proposal.origin = origin;
  if (destination) proposal.destination = destination;
  if (departureWindow) proposal.departureWindow = departureWindow;
  if (arrivalDeadline !== undefined) proposal.arrivalDeadline = arrivalDeadline;
  if (constraints) proposal.constraints = constraints;
  if (explanation !== undefined) proposal.explanation = explanation;
  return proposal;
}
