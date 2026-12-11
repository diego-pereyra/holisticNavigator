// AI-ROUTE.1 — hidratación marina de la propuesta de la IA.
// Puro: sin DOM, sin red. Si la propuesta trae una base del catálogo, reemplaza
// los waypoints del LLM por la geometría exacta de esa variante. Si no, valida
// cada tramo con la máscara de tierra y, cuando cruza tierra, busca la variante
// del catálogo más cercana a origen/destino. Nunca inventa geometría nueva.
import { haversineNm } from "./navigation.ts";
import type { RouteDetail, RouteVariant, Waypoint } from "./catalog.ts";
import type { ProposalWaypoint, RouteProposal } from "./route-proposal.ts";
import type { Landmask } from "./routing/landmask.ts";

export interface HydrateResult {
  proposal: RouteProposal | null;
  warnings: string[];
}

interface Point {
  lat: number;
  lon: number;
}

interface VariantPick {
  variant: RouteVariant;
  reversed: boolean;
}

// Máximo que aceptamos entre los extremos de la propuesta y los de una variante
// del catálogo para considerarla una vuelta marina razonable.
const MATCH_RADIUS_NM = 300;
// Muestreo de cada tramo: un punto cada ~10 nm.
const SAMPLE_STEP_NM = 10;
// Margen costero al validar: 0,5 nm.
const SHORE_MARGIN_NM = 0.5;

function keyOf(value: string | null): string {
  return value === null ? "" : value.trim().toUpperCase();
}

function detailIndex(details: RouteDetail[]): {
  variants: Map<string, RouteVariant>;
  routes: Map<string, RouteDetail>;
} {
  const variants = new Map<string, RouteVariant>();
  const routes = new Map<string, RouteDetail>();
  for (const detail of details) {
    if (detail.code !== "") routes.set(keyOf(detail.code), detail);
    for (const variant of detail.variants) {
      if (variant.id !== "") variants.set(keyOf(variant.id), variant);
    }
  }
  return { variants, routes };
}

function proposalFrom(proposal: RouteProposal): Point | null {
  if (proposal.origin) return { lat: proposal.origin.lat, lon: proposal.origin.lon };
  const first = proposal.waypoints[0];
  return first ? { lat: first.lat, lon: first.lon } : null;
}

function proposalTo(proposal: RouteProposal): Point | null {
  if (proposal.destination) return { lat: proposal.destination.lat, lon: proposal.destination.lon };
  const last = proposal.waypoints[proposal.waypoints.length - 1];
  return last ? { lat: last.lat, lon: last.lon } : null;
}

function endpointCost(variant: RouteVariant, from: Point, to: Point): { cost: number; reversed: boolean } {
  const waypoints = variant.waypoints;
  if (waypoints.length < 2) return { cost: Number.POSITIVE_INFINITY, reversed: false };
  const first = waypoints[0]!;
  const last = waypoints[waypoints.length - 1]!;
  const direct =
    haversineNm(from.lat, from.lon, first.lat, first.lon) +
    haversineNm(to.lat, to.lon, last.lat, last.lon);
  const reversed =
    haversineNm(from.lat, from.lon, last.lat, last.lon) +
    haversineNm(to.lat, to.lon, first.lat, first.lon);
  return direct <= reversed
    ? { cost: direct, reversed: false }
    : { cost: reversed, reversed: true };
}

function pickVariant(
  variants: RouteVariant[],
  from: Point | null,
  to: Point | null,
  radiusNm: number,
): VariantPick | null {
  if (variants.length === 0) return null;
  if (!from || !to) return { variant: variants[0]!, reversed: false };

  let best: VariantPick | null = null;
  let bestCost = Number.POSITIVE_INFINITY;
  for (const variant of variants) {
    const { cost, reversed } = endpointCost(variant, from, to);
    if (cost < bestCost) {
      bestCost = cost;
      best = { variant, reversed };
    }
  }
  if (!best || bestCost > radiusNm) return null;
  return best;
}

function waypointsFromVariant(variant: RouteVariant, reversed: boolean): ProposalWaypoint[] {
  const source: Waypoint[] = reversed ? [...variant.waypoints].reverse() : variant.waypoints;
  const total = source.length;
  return source.map((waypoint, index) => ({
    name: waypoint.name,
    lat: waypoint.lat,
    lon: waypoint.lon,
    role: index === 0 ? "origin" : index === total - 1 ? "destination" : "via",
    mandatory: true,
  }));
}

// Reemplaza la geometría del LLM por la de la variante, conservando ventana,
// restricciones, fuentes y explicación. El resultado siempre se marca como
// derivado de la variante para que la ficha sea honesta sobre su origen.
function hydrateFromVariant(
  proposal: RouteProposal,
  variant: RouteVariant,
  reversed: boolean,
  warnings: string[],
): HydrateResult {
  const waypoints = waypointsFromVariant(variant, reversed);
  const first = waypoints[0]!;
  const last = waypoints[waypoints.length - 1]!;
  const hydrated: RouteProposal = {
    ...proposal,
    version: 1,
    op: "derive",
    base: variant.id,
    waypoints,
    origin: { name: first.name, lat: first.lat, lon: first.lon },
    destination: { name: last.name, lat: last.lat, lon: last.lon },
    sources: proposal.sources,
  };
  return { proposal: hydrated, warnings };
}

function legCrossesLand(a: ProposalWaypoint, b: ProposalWaypoint, landmask: Landmask): boolean {
  const distance = haversineNm(a.lat, a.lon, b.lat, b.lon);
  const steps = Math.max(1, Math.ceil(distance / SAMPLE_STEP_NM));
  for (let step = 0; step <= steps; step++) {
    const t = step / steps;
    const lat = a.lat + (b.lat - a.lat) * t;
    const lon = a.lon + (b.lon - a.lon) * t;
    if (landmask.isLandWithMargin(lat, lon, SHORE_MARGIN_NM)) return true;
  }
  return false;
}

function crossesLand(waypoints: ProposalWaypoint[], landmask: Landmask): boolean {
  for (let i = 0; i + 1 < waypoints.length; i++) {
    if (legCrossesLand(waypoints[i]!, waypoints[i + 1]!, landmask)) return true;
  }
  return false;
}

export function hydrateProposal(
  proposal: RouteProposal,
  details: RouteDetail[],
  landmask?: Landmask,
): HydrateResult {
  if (proposal.waypoints.length < 2) {
    return {
      proposal: null,
      warnings: ["La propuesta no tiene al menos dos waypoints para armar una ruta."],
    };
  }

  const { variants, routes } = detailIndex(details);
  const warnings: string[] = [];
  const from = proposalFrom(proposal);
  const to = proposalTo(proposal);
  const baseKey = keyOf(proposal.base);

  if (baseKey !== "") {
    const variant = variants.get(baseKey);
    if (variant) {
      return hydrateFromVariant(proposal, variant, false, [
        `Reemplacé los waypoints de la IA por los de la ruta ${variant.id} del catálogo.`,
      ]);
    }
    const route = routes.get(baseKey);
    if (route) {
      const pick = pickVariant(route.variants, from, to, Number.POSITIVE_INFINITY);
      if (pick) {
        return hydrateFromVariant(proposal, pick.variant, pick.reversed, [
          `Reemplacé los waypoints de la IA por los de la ruta ${pick.variant.id} del catálogo.`,
        ]);
      }
    }
    warnings.push(`No encontré la ruta base "${proposal.base ?? baseKey}" en el catálogo.`);
  }

  if (!landmask) return { proposal, warnings };

  if (!crossesLand(proposal.waypoints, landmask)) return { proposal, warnings };

  const allVariants: RouteVariant[] = [];
  for (const detail of details) {
    for (const variant of detail.variants) allVariants.push(variant);
  }
  const pick = pickVariant(allVariants, from, to, MATCH_RADIUS_NM);
  if (pick) {
    return hydrateFromVariant(proposal, pick.variant, pick.reversed, [
      ...warnings,
      `Ajusté la propuesta a la ruta ${pick.variant.id} para no cruzar tierra.`,
    ]);
  }

  return {
    proposal: null,
    warnings: [
      ...warnings,
      "La propuesta cruza tierra y no encontré una ruta del catálogo cercana. No creo una ruta que cruce tierra: elegí una ruta del catálogo o reformulá la consulta.",
    ],
  };
}

// AI-CHAT.1 — largo total de la propuesta en millas náuticas: suma de los
// tramos entre waypoints consecutivos.
export function proposalLengthNm(proposal: RouteProposal): number {
  const points = proposal.waypoints;
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    total += haversineNm(a.lat, a.lon, b.lat, b.lon);
  }
  return total;
}

// Una "propuesta" de menos de 1 nm en total no es una ruta: es la forma que
// tiene el modelo de contestar una consulta informativa (origen y destino en
// el mismo punto). La UI no la muestra como ruta.
export const PLACEHOLDER_ROUTE_NM = 1;

export function isPlaceholderProposal(proposal: RouteProposal): boolean {
  return proposalLengthNm(proposal) < PLACEHOLDER_ROUTE_NM;
}
