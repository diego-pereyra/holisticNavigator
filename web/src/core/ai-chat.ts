// AI-CHAT.1 — lógica pura del hilo de chat de IA. Valida turnos guardados,
// recorta el historial y arma el contexto que ve el modelo. Sin DOM ni red.
import { parseRouteProposal } from "./route-proposal.ts";
import type { RouteProposal } from "./route-proposal.ts";

export const MAX_CHAT_TURNS = 20;
export const RECENT_CHAT_TURNS = 6;

export type ChatRole = "user" | "assistant";

export interface ChatTurn {
  role: ChatRole;
  text: string;
  at: number;
  proposal?: RouteProposal;
}

export interface ChatState {
  messages: ChatTurn[];
  activeRoute?: Record<string, unknown>;
  updatedAt: number;
}

export interface ChatPromptContext {
  previousProposal: RouteProposal | null;
  recent: Array<{ role: ChatRole; text: string }>;
  activeRoute?: Record<string, unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRole(value: unknown): value is ChatRole {
  return value === "user" || value === "assistant";
}

function normalizeTurn(value: unknown): ChatTurn | null {
  if (!isRecord(value)) return null;
  if (!isRole(value.role)) return null;
  if (typeof value.text !== "string") return null;
  if (typeof value.at !== "number" || !Number.isFinite(value.at)) return null;
  const turn: ChatTurn = { role: value.role, text: value.text, at: value.at };
  if (value.proposal !== undefined && value.proposal !== null) {
    const parsed = parseRouteProposal(value.proposal);
    if (parsed.ok) turn.proposal = parsed.proposal;
  }
  return turn;
}

export function normalizeChatHistory(value: unknown): ChatTurn[] {
  if (!Array.isArray(value)) return [];
  const turns: ChatTurn[] = [];
  for (const item of value) {
    const turn = normalizeTurn(item);
    if (turn) turns.push(turn);
  }
  turns.sort((a, b) => a.at - b.at);
  return turns.slice(-MAX_CHAT_TURNS);
}

export function appendChatTurn(history: ChatTurn[], turn: ChatTurn): ChatTurn[] {
  return normalizeChatHistory([...history, turn]);
}

export function latestProposal(history: ChatTurn[]): RouteProposal | null {
  for (let index = history.length - 1; index >= 0; index--) {
    const turn = history[index];
    if (!turn || turn.proposal === undefined) continue;
    const parsed = parseRouteProposal(turn.proposal);
    if (parsed.ok) return parsed.proposal;
  }
  return null;
}

export function normalizeChatState(value: unknown): ChatState {
  if (!isRecord(value)) return { messages: [], updatedAt: Date.now() };
  const state: ChatState = {
    messages: normalizeChatHistory(value.messages),
    updatedAt:
      typeof value.updatedAt === "number" && Number.isFinite(value.updatedAt)
        ? value.updatedAt
        : Date.now(),
  };
  if (isRecord(value.activeRoute)) state.activeRoute = value.activeRoute;
  return state;
}

export function chatPromptContext(state: ChatState): ChatPromptContext {
  const context: ChatPromptContext = {
    previousProposal: latestProposal(state.messages),
    recent: state.messages
      .slice(-RECENT_CHAT_TURNS)
      .map((turn) => ({ role: turn.role, text: turn.text })),
  };
  if (state.activeRoute !== undefined) {
    context.activeRoute = state.activeRoute;
    // AI-CHAT.1 — la ruta vigente sobreescribe lo que había en memoria: si la
    // propuesta anterior pertenece a otra ruta, no llega al modelo (se queda
    // anclado en la primera selección). Solo se conserva si es de esta ruta.
    const previous = context.previousProposal;
    if (previous && !proposalBelongsToRoute(previous, state.activeRoute)) {
      context.previousProposal = null;
      // Venía de otra ruta: los textos recientes de esa conversación vieja
      // también confunden al modelo; se cortan en el cambio de ruta.
      const previousBase = typeof previous.base === "string" ? previous.base : "";
      if (previousBase !== "") context.recent = [];
    }
  }
  return context;
}

// ¿La propuesta refiere a la ruta vigente? Compara la base (código de ruta o
// variante) con el código de la ruta en mano, tolerando la variante (AS23A vs
// AS23). Sin código no se puede decidir: se conserva.
function proposalBelongsToRoute(proposal: RouteProposal, activeRoute: Record<string, unknown>): boolean {
  const code = typeof activeRoute.code === "string" ? activeRoute.code : "";
  if (code === "") return true;
  const base = typeof proposal.base === "string" ? proposal.base : "";
  if (base === "") return false;
  return base.startsWith(code) || code.startsWith(base);
}

// AI-CHAT.1 — bloque legible de la ruta en mano para el modelo: origen,
// destino y waypoints en orden, con el estado (siguiendo/seleccionada/
// recordada). Tolerante a snapshots viejos sin origin/destination.
export function formatActiveRouteBlock(route: unknown): string {
  if (!isRecord(route)) return "";
  const lines: string[] = [];
  const title = typeof route.title === "string" ? route.title : "";
  const code = typeof route.code === "string" ? route.code : "";
  const state = typeof route.state === "string" ? route.state : "";
  lines.push(
    `Ruta en mano VIGENTE (viaje en velero)${title ? ` — ${title}` : ""}${code ? ` [${code}]` : ""}.` +
      " Esta ruta reemplaza cualquier ruta o propuesta mencionada antes en la conversación.",
  );
  const stateHint =
    state === "siguiendo"
      ? "la está navegando con GPS"
      : state === "seleccionada"
        ? "la está mirando en el mapa (todavía no la sigue)"
        : state === "recordada"
          ? "es la última ruta propia con la que trabajó (no la está mirando ahora)"
          : "";
  if (stateHint !== "") lines.push(`Estado: ${state} (${stateHint}).`);

  const waypoints = Array.isArray(route.waypoints) ? route.waypoints.filter(isRecord) : [];
  const endpoint = (value: unknown, fallback: Record<string, unknown> | undefined, label: string): string => {
    const point = isRecord(value) ? value : fallback;
    if (!point) return "";
    const name = typeof point.name === "string" && point.name !== "" ? point.name : "sin nombre";
    const lat = typeof point.lat === "number" ? point.lat : null;
    const lon = typeof point.lon === "number" ? point.lon : null;
    return lat !== null && lon !== null ? `${label}: ${name} (${lat}, ${lon})` : `${label}: ${name}`;
  };
  const originLine = endpoint(route.origin, waypoints[0], "Origen");
  const destinationLine = endpoint(route.destination, waypoints[waypoints.length - 1], "Destino");
  if (originLine !== "") lines.push(originLine);
  if (destinationLine !== "") lines.push(destinationLine);
  if (waypoints.length > 0) {
    const names = waypoints.map((wp, index) =>
      typeof wp.name === "string" && wp.name !== "" ? wp.name : `WP${index + 1}`,
    );
    const shown = names.slice(0, 12).join(" → ");
    lines.push(
      `Waypoints en orden: ${shown}${names.length > 12 ? ` (… ${names.length} en total)` : ""}.`,
    );
  }
  if (isRecord(route.nextWaypoint) && typeof route.remainingNm === "number") {
    const next = route.nextWaypoint;
    const nextName = typeof next.name === "string" && next.name !== "" ? next.name : "próximo punto";
    lines.push(`Próximo waypoint: ${nextName} (faltan ${route.remainingNm} nm).`);
  }
  return lines.join("\n");
}
