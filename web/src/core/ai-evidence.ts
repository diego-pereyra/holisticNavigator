// AI-FE.6 — selección de evidencia del catálogo para el Worker de IA.
// Puro: sin DOM, sin fetch. Normaliza texto, puntúa rutas candidatas y arma
// excerpts compactos con meses/waypoints reales para que la IA no invente.
import type { CatalogIndex, IndexEntry, RouteDetail, RouteVariant, RouteWhen, Waypoint } from "./catalog.ts";
import type { AiEvidence } from "./ai-client.ts";

export interface EvidenceWp {
  name: string;
  lat: number;
  lon: number;
}

interface EvidenceWhen {
  bestEs: string;
  bestMonths: number[];
  stormsEs: string;
  stormMonths: number[];
  zones: { label: string; months: number[] }[];
}

export interface EvidenceExcerpt {
  code: string;
  title: string;
  from: string;
  to: string;
  when: EvidenceWhen;
  tip: string;
  chapterTip: string;
  nearStartWp: EvidenceWp | null;
  nearEndWp: EvidenceWp | null;
  waypoints?: EvidenceWp[];
  variantId?: string;
}

export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function tokens(text: string): string[] {
  const n = normalizeText(text);
  return n === "" ? [] : n.split(" ").filter((t) => t.length >= 2);
}

function includesToken(haystack: string, needle: string): boolean {
  if (needle === "") return false;
  // Match by token boundary to avoid "an" matching everywhere.
  const h = ` ${haystack} `;
  const n = ` ${needle} `;
  return h.includes(n);
}

function fieldScore(haystack: string, qTokens: string[], qNorm: string): number {
  let score = 0;
  for (const t of qTokens) {
    if (includesToken(haystack, t)) score += 2;
  }
  if (qNorm.length >= 3 && haystack.includes(qNorm)) score += 3;
  return score;
}

export function scoreEntry(entry: IndexEntry, message: string): number {
  const qNorm = normalizeText(message);
  const qTokens = tokens(message);
  if (qNorm === "") return 0;

  const code = normalizeText(entry.code);
  const title = normalizeText(entry.title);
  const from = normalizeText(entry.from);
  const to = normalizeText(entry.to);
  const region = normalizeText(entry.region);
  const names = normalizeText(entry.searchNames.join(" "));

  let score = 0;
  // Code exact/strong match.
  if (code !== "" && (includesToken(` ${qNorm} `, code) || qTokens.includes(code))) score += 20;
  score += fieldScore(title, qTokens, qNorm) * 2;
  score += fieldScore(from, qTokens, qNorm) * 2;
  score += fieldScore(to, qTokens, qNorm) * 2;
  score += fieldScore(region, qTokens, qNorm);
  score += fieldScore(names, qTokens, qNorm);

  // Direction bonus: "from ... to ..." in message matches entry from/to.
  const fromHit = from !== "" && qTokens.some((t) => includesToken(from, t) || includesToken(t, from.length >= 4 ? from : ""));
  const toHit = to !== "" && qTokens.some((t) => includesToken(to, t) || includesToken(t, to.length >= 4 ? to : ""));
  if (fromHit) score += 4;
  if (toHit) score += 4;

  if (fromHit && toHit) {
    score += 6;
  }

  // Directional hint: compare order of place tokens in query vs route.
  // Use from/to fields; if not found in query, fall back to title edges.
  const fromPos = firstTokenPos(qNorm, from);
  const toPos = firstTokenPos(qNorm, to);
  if (fromPos >= 0 && toPos >= 0) {
    if (fromPos < toPos) score += 6; // query order matches route direction
    else if (toPos < fromPos) score -= 2; // opposite direction
  } else {
    // Fallback: compare earliest from/to field tokens against title halves.
    const q = qNorm;
    const fromTokens = tokens(from).filter((x) => x.length >= 3);
    const toTokens = tokens(to).filter((x) => x.length >= 3);
    const titleTokens = tokens(title);
    const half = Math.ceil(titleTokens.length / 2);
    const titleFrom = titleTokens.slice(0, half).join(" ");
    const titleTo = titleTokens.slice(half).join(" ");
    const qFromPos = firstTokenPosFromList(q, [...fromTokens, ...tokens(titleFrom)]);
    const qToPos = firstTokenPosFromList(q, [...toTokens, ...tokens(titleTo)]);
    if (qFromPos >= 0 && qToPos >= 0) {
      if (qFromPos < qToPos) score += 5;
      else if (qToPos < qFromPos) score -= 2;
    }
  }

  return score;
}

function firstTokenPos(qNorm: string, fieldNorm: string): number {
  return firstTokenPosFromList(qNorm, tokens(fieldNorm).filter((t) => t.length >= 3));
}

function firstTokenPosFromList(qNorm: string, toks: string[]): number {
  let best = -1;
  for (const t of toks) {
    if (t.length < 3) continue;
    const p = qNorm.indexOf(t);
    if (p >= 0 && (best < 0 || p < best)) best = p;
  }
  return best;
}

export function selectEvidenceEntries(
  index: CatalogIndex,
  message: string,
  selectedCode?: string,
  limit = 3,
): IndexEntry[] {
  const scored = index.routes
    .map((entry) => ({ entry, score: scoreEntry(entry, message) }))
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.entry.code.localeCompare(b.entry.code));

  const out: IndexEntry[] = [];
  const seen = new Set<string>();
  const push = (e: IndexEntry): void => {
    if (seen.has(e.code) || out.length >= limit) return;
    seen.add(e.code);
    out.push(e);
  };

  if (selectedCode) {
    const sel = index.routes.find((r) => r.code === selectedCode);
    if (sel) push(sel);
  }
  for (const s of scored) push(s.entry);
  return out;
}

function wpToEvidence(wp: Waypoint): EvidenceWp {
  return { name: wp.name, lat: wp.lat, lon: wp.lon };
}

function distSq(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const dLat = a.lat - b.lat;
  // rough lon scaling not needed for nearby comparison on same route; keep simple
  const dLon = (a.lon - b.lon) * Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180));
  return dLat * dLat + dLon * dLon;
}

function closestIndex(wps: Waypoint[], target: { lat: number; lon: number }): number {
  let best = 0;
  let bestD = Number.POSITIVE_INFINITY;
  for (let i = 0; i < wps.length; i++) {
    const d = distSq(wps[i]!, target);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

function referenceVariant(detail: RouteDetail): RouteVariant | null {
  if (detail.variants.length === 0) return null;
  // Prefer the variant whose from/to matches the route's from/to, else first.
  const from = normalizeText(detail.from);
  const to = normalizeText(detail.to);
  const match = detail.variants.find((v) => {
    const vf = normalizeText(v.from);
    const vt = normalizeText(v.to);
    return (from === "" || vf.includes(from) || from.includes(vf)) &&
      (to === "" || vt.includes(to) || to.includes(vt));
  });
  return match ?? detail.variants[0] ?? null;
}

function pickDirection(detail: RouteDetail, message: string): { start: EvidenceWp; end: EvidenceWp; variant: RouteVariant } | null {
  const variant = referenceVariant(detail);
  if (!variant || variant.waypoints.length < 2) return null;
  const first = variant.waypoints[0]!;
  const last = variant.waypoints[variant.waypoints.length - 1]!;

  const qNorm = normalizeText(message);
  const fromNorm = normalizeText(detail.from);
  const toNorm = normalizeText(detail.to);
  const fromPos = firstTokenPos(qNorm, fromNorm);
  const toPos = firstTokenPos(qNorm, toNorm);

  // Default: route's declared direction (first->last).
  let start = wpToEvidence(first);
  let end = wpToEvidence(last);

  // If message mentions both and in reverse order relative to entry, swap.
  if (fromPos >= 0 && toPos >= 0 && toPos < fromPos) {
    start = wpToEvidence(last);
    end = wpToEvidence(first);
  }
  // If only destination mentioned first, still keep declared direction; no guessing.
  return { start, end, variant };
}

function compactWhen(when: RouteWhen): EvidenceWhen {
  return {
    bestEs: when.bestEs,
    bestMonths: when.bestMonths,
    stormsEs: when.stormsEs,
    stormMonths: when.stormMonths,
    zones: (when.zones ?? []).map((z) => ({ label: z.label, months: z.months })),
  };
}

export function buildEvidence(
  details: RouteDetail[],
  message: string,
  selectedCode?: string,
): AiEvidence[] {
  const out: AiEvidence[] = [];
  const seen = new Set<string>();

  const ordered: RouteDetail[] = [];
  if (selectedCode) {
    const sel = details.find((d) => d.code === selectedCode);
    if (sel) ordered.push(sel);
  }
  // Keep the incoming order for the rest (caller should pass selectedEntries order).
  for (const d of details) {
    if (!ordered.some((x) => x.code === d.code)) ordered.push(d);
  }

  for (const detail of ordered) {
    if (seen.has(detail.code)) continue;
    seen.add(detail.code);

    const dir = pickDirection(detail, message);
    let nearStartWp: EvidenceWp | null = null;
    let nearEndWp: EvidenceWp | null = null;
    let segmentWps: EvidenceWp[] | undefined;
    let variantId: string | undefined;

    if (dir) {
      variantId = dir.variant.id;
      const wps = dir.variant.waypoints;
      const startIdx = closestIndex(wps, dir.start);
      const endIdx = closestIndex(wps, dir.end);
      const lo = Math.min(startIdx, endIdx);
      const hi = Math.max(startIdx, endIdx);
      nearStartWp = wpToEvidence(wps[startIdx]!);
      nearEndWp = wpToEvidence(wps[endIdx]!);
      // Include only the segment between them when smaller than full route.
      const segment = wps.slice(lo, hi + 1).map(wpToEvidence);
      if (segment.length > 0 && segment.length < wps.length) {
        segmentWps = segment;
      } else if (wps.length <= 12) {
        // Small route: include full variant waypoints for exactness.
        segmentWps = wps.map(wpToEvidence);
      } else {
        // Large full route: keep just the two ends plus the explicit segment ends.
        // Still provide the two endpoints so the model has exact coords.
        segmentWps = [wpToEvidence(wps[lo]!), wpToEvidence(wps[hi]!)];
      }
    }

    const excerpt: EvidenceExcerpt = {
      code: detail.code,
      title: detail.title,
      from: detail.from,
      to: detail.to,
      when: compactWhen(detail.whenInfo),
      tip: detail.tip ?? "",
      chapterTip: detail.chapterTip ?? "",
      nearStartWp,
      nearEndWp,
    };
    if (segmentWps && segmentWps.length > 0) excerpt.waypoints = segmentWps;
    if (variantId) excerpt.variantId = variantId;

    out.push({
      type: "catalogo",
      ref: detail.code,
      label: detail.title,
      excerpt: JSON.stringify(excerpt),
    });
  }

  return out;
}
