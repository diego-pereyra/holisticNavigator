// AI-FE.3 — entry del modo "servidor real" de la consola IA.
// Expone el cliente puro en `window` para que la consola (HTML clásico) lo use
// sólo cuando la persona interactúa. Sin DOM, sin estado, sin secretos.
import { AI_ENDPOINT, aiHealth, askRouteProposal } from "../core/ai-client.ts";
import { proposalToGpx } from "../core/route-proposal.ts";

export interface HnAiReal {
  endpoint: string;
  ask: typeof askRouteProposal;
  health: typeof aiHealth;
  gpx: typeof proposalToGpx;
}

declare global {
  interface Window {
    hnAiReal?: HnAiReal;
  }
}

window.hnAiReal = {
  endpoint: AI_ENDPOINT,
  ask: askRouteProposal,
  health: aiHealth,
  gpx: proposalToGpx,
};
