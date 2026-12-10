import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// AI-FE.4 — guardia de estructura del panel IA. La app corre en el navegador
// (smoke test en CI); acá se protege el reparto: pestaña propia, consulta por el
// cliente puro y creación de ruta solo con confirmación explícita.
const app = readFileSync(new URL("./app.ts", import.meta.url), "utf8");
const own = readFileSync(new URL("./routes-own.ts", import.meta.url), "utf8");

function functionBody(src: string, name: string): string {
  const re = new RegExp(`function ${name}\\([\\s\\S]*?\\n}`);
  const match = re.exec(src);
  assert.ok(match, `no existe ${name}`);
  return match[0];
}

test("AI-FE.4 la hoja tiene una pestaña IA al final", () => {
  assert.match(app, /type TabName =[^;]*"ia"/);
  assert.ok(app.includes('{ id: "ia", label: "IA" }'), "names incluye la pestaña IA");
});

test("AI-FE.4 renderIa consulta por el cliente puro, sin fetch directo", () => {
  const ia = functionBody(app, "renderIa");
  assert.ok(ia.includes("askRouteProposal"), "usa askRouteProposal");
  assert.ok(!ia.includes("fetch("), "no llama a fetch directamente");
  assert.ok(!ia.includes("localStorage"), "no persiste la conversación");
  assert.ok(
    app.includes("createOwnFromProposal(ownCtx(ui), proposal)"),
    "crear ruta es explícito",
  );
});

test("AI-FE.5 crear ruta se deshabilita antes de crear", () => {
  const card = functionBody(app, "iaResultCard");
  const disabled = card.indexOf("crear.disabled = true");
  const create = card.indexOf("createOwnFromProposal(ownCtx(ui), proposal)");
  assert.ok(disabled >= 0, "deshabilita el botón Crear ruta");
  assert.ok(create >= 0, "crea la ruta propia");
  assert.ok(disabled < create, "deshabilita antes de crear");
});

test("AI-FE.4 la IA se rutea antes de los estados del catálogo", () => {
  const sheet = functionBody(app, "renderSheet");
  const ia = sheet.indexOf('tab === "ia"');
  const loading = sheet.indexOf('catalog === "loading"');
  const failed = sheet.indexOf('catalog === "failed"');
  assert.ok(ia >= 0, "renderSheet rutea la pestaña ia");
  assert.ok(loading >= 0 && failed >= 0, "renderSheet conserva loading/failed");
  assert.ok(ia < loading && ia < failed, "ia va antes que loading/failed");
});

test("AI-FE.4 createOwnFromProposal crea y abre una ruta propia", () => {
  const body = functionBody(own, "createOwnFromProposal");
  assert.ok(body.includes("proposalToOwnRoute"), "usa proposalToOwnRoute");
  assert.ok(body.includes("saveOwnRoute"), "guarda la ruta");
  assert.ok(body.includes("openOwnEditor"), "abre la ficha de la ruta nueva");
});
