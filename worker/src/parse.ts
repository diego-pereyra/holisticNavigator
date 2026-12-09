// AI-BE.1 — extracción de JSON desde la salida del modelo, normalización y
// validación contra el contrato RouteProposal v1 del front.
import { parseRouteProposal } from "../../web/src/core/route-proposal.ts";
import type { RouteProposal } from "../../web/src/core/route-proposal.ts";
import type { Evidence } from "./env.d.ts";

export interface ParsedProposal {
  ok: true;
  proposal: RouteProposal;
  warnings: string[];
}

export interface ParseFailure {
  ok: false;
  error: string;
  warnings: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function extractJson(
  text: unknown,
): { ok: true; value: unknown } | { ok: false; error: string } {
  if (typeof text !== "string") return { ok: false, error: "respuesta vacía" };
  const trimmed = text.trim();
  if (trimmed === "") return { ok: false, error: "respuesta vacía" };

  try {
    return { ok: true, value: JSON.parse(trimmed) };
  } catch {
    // seguimos con las estrategias de extracción
  }

  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenced) {
    const inner = (fenced[1] ?? "").trim();
    if (inner !== "") {
      try {
        return { ok: true, value: JSON.parse(inner) };
      } catch {
        // seguimos con el recorte por llaves
      }
    }
  }

  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start !== -1 && end > start) {
    try {
      return { ok: true, value: JSON.parse(trimmed.slice(start, end + 1)) };
    } catch {
      // cayó abajo
    }
  }

  return { ok: false, error: "JSON inválido" };
}

function filterSources(
  value: unknown,
  refs: Set<string>,
  warnings: string[],
  context: string,
): unknown {
  if (!Array.isArray(value)) return value;
  const kept: unknown[] = [];
  for (const source of value) {
    if (isRecord(source) && typeof source.ref === "string") {
      const ref = source.ref.trim();
      if (ref !== "" && !refs.has(ref)) {
        warnings.push(`se descartó una fuente de ${context} con ref no provista`);
        continue;
      }
    }
    kept.push(source);
  }
  return kept;
}

export function normalizeProposal(
  raw: unknown,
  evidence: Evidence[],
  warnings: string[],
): unknown {
  if (!isRecord(raw)) return raw;

  const normalized: Record<string, unknown> = { ...raw };

  if (normalized.sources === undefined || normalized.sources === null) {
    normalized.sources = [];
  }

  if (normalized.op === "new") {
    normalized.base = null;
  }

  const refs = new Set(evidence.map((item) => item.ref.trim()));
  normalized.sources = filterSources(normalized.sources, refs, warnings, "la propuesta");

  if (Array.isArray(normalized.waypoints)) {
    normalized.waypoints = normalized.waypoints.map((waypoint, index) => {
      if (!isRecord(waypoint)) return waypoint;
      if (waypoint.sources === undefined) return waypoint;
      return {
        ...waypoint,
        sources: filterSources(waypoint.sources, refs, warnings, `el waypoint ${index + 1}`),
      };
    });
  }

  return normalized;
}

export function parseModelProposal(text: unknown, evidence: Evidence[]): ParsedProposal | ParseFailure {
  const warnings: string[] = [];
  const extracted = extractJson(text);
  if (!extracted.ok) return { ok: false, error: extracted.error, warnings };

  const normalized = normalizeProposal(extracted.value, evidence, warnings);
  const parsed = parseRouteProposal(normalized);
  if (!parsed.ok) {
    return { ok: false, error: parsed.errors.join("; "), warnings };
  }

  return { ok: true, proposal: parsed.proposal, warnings };
}
