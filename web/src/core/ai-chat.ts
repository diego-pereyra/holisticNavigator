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
  if (state.activeRoute !== undefined) context.activeRoute = state.activeRoute;
  return context;
}
