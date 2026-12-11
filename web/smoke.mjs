// Smoke test de browser real (CI): abre la app construida y falla si no arranca.
// Uso: node web/smoke.mjs http://localhost:8087/holisticNavigator/
// Requiere `playwright` instalado (solo en CI: npm i --no-save playwright).
import { chromium } from "playwright";

const url = process.argv[2] ?? "http://localhost:8087/";
const problems = [];
const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
page.on("console", (m) => { if (m.type() === "error") problems.push(`console.error: ${m.text()}`); });
page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
page.on("requestfailed", (r) => problems.push(`request failed: ${r.url()} ${r.failure()?.errorText ?? ""}`));
page.on("response", (r) => { if (r.status() >= 400) problems.push(`HTTP ${r.status()}: ${r.url()}`); });

await page.route("https://hn-ai.cerca-shopping.workers.dev/health", (route) =>
  route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ ok: true, service: "hn-ai", contract: 1, providers: { workersAi: true, nim: true } }),
  }),
);

await page.route(/\/v1\/chat(\?.*)?$/, (route) => {
  if (route.request().method() !== "GET") return route.continue();
  return route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ messages: [], proposal: null, activeRoute: null }),
  });
});

await page.goto(url, { waitUntil: "load" });
const ok = await page.waitForSelector("#hn-loading.done", { timeout: 15_000, state: "attached" }).then(() => true, () => false);
if (!ok) problems.push("la pantalla de carga sigue visible a los 15 s: " + (await page.textContent("#hn-loading").catch(() => "")));
if (!(await page.$(".hn-context"))) problems.push("no existe .hn-context (la UI no se montó)");

if (ok) {
  const iaTab = page.getByRole("button", { name: "IA", exact: true });
  const clicked = await iaTab.click({ timeout: 5_000 }).then(() => true, () => false);
  if (!clicked) {
    problems.push("no se pudo hacer clic en la pestaña IA");
  } else {
    const input = await page.waitForSelector(".hn-ia-input", { state: "attached", timeout: 5_000 }).then(() => true, () => false);
    if (!input) {
      problems.push("no apareció .hn-ia-input al abrir la pestaña IA");
    } else {
      const intro = await page.textContent(".hn-ia-intro").catch(() => "");
      if (!intro?.includes("no la aplico sin tu confirmación")) {
        problems.push("el intro de IA no contiene el texto esperado");
      }
      const healthOk = await page
        .waitForFunction(() => document.querySelector(".hn-ia-health")?.textContent?.includes("Workers AI sí") ?? false, { timeout: 5_000 })
        .then(() => true, () => false);
      if (!healthOk) {
        const health = await page.textContent(".hn-ia-health").catch(() => "");
        problems.push(`el estado de IA no llegó a Workers AI sí: ${health ?? ""}`);
      }
    }
  }
}

await page.screenshot({ path: "smoke.png" }).catch(() => undefined);
await browser.close();

if (problems.length > 0) {
  console.error("SMOKE FAIL\n" + problems.map((p) => " - " + p).join("\n"));
  process.exit(1);
}
console.log("SMOKE OK: mapa y UI montados, panel IA visible");
