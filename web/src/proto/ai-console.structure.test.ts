import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// AI-FE.3 — guardia de estructura del modo "servidor real" opt-in. La consola
// abre en demo; el modo real se apoya en `window.hnAiReal` y nunca persiste.
const html = readFileSync(new URL("../../public/proto/ai-console.html", import.meta.url), "utf8");

test("AI-FE.3 la consola carga el bundle real como módulo", () => {
  assert.ok(
    html.includes('<script type="module" src="../ai-console-real.js"></script>'),
    "referencia el bundle ai-console-real.js como módulo",
  );
});

test("AI-FE.3 el toggle Demo/Real existe y arranca en demo", () => {
  assert.ok(html.includes('id="mode-toggle"'), "existe #mode-toggle");
  assert.match(html, /id="mode-toggle"[^>]*>Modo: demo</, "el toggle arranca en Modo: demo");
  assert.ok(
    html.indexOf('id="mode-toggle"') < html.indexOf('id="net-toggle"'),
    "el toggle precede a Simular sin red",
  );
});

test("AI-FE.3 el modo real usa el cliente expuesto en window", () => {
  assert.ok(html.includes("window.hnAiReal"), "consulta window.hnAiReal");
  assert.ok(html.includes("ask({ message:"), "envía el texto con ask");
  assert.ok(html.includes("Descargar GPX"), "ofrece descargar GPX");
});

test("AI-FE.3 no persiste la conversación", () => {
  assert.ok(!html.includes("localStorage"), "no usa localStorage");
});
