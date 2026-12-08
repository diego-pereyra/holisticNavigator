const body = document.body;
const frame = document.getElementById("map");
const panel = document.getElementById("panel");
const hud = document.getElementById("hud");
const hudWp = document.getElementById("hud-wp");
const hudDistance = document.getElementById("hud-distance");
const hudBearing = document.getElementById("hud-bearing");
const detailText = document.getElementById("detail-text");
const diff = document.getElementById("diff");
const editbar = document.getElementById("editbar");
const moveWp = document.getElementById("move-wp");
const detailsToggle = document.getElementById("details-toggle");
const detailsBody = document.getElementById("details-body");
const total = document.getElementById("total");
const toast = document.getElementById("toast");
const collapse = document.getElementById("collapse");
const expand = document.getElementById("expand");
const railOpen = document.getElementById("rail-open");
const wpSelect = document.getElementById("wp-select");
const wpCount = document.getElementById("wp-count");

const WPS = {
  1: { distance: "0,0 nm", bearing: "salida" },
  2: { distance: "18,6 nm", bearing: "rumbo 041°" },
  3: { distance: "12,4 nm", bearing: "rumbo 026°" },
  4: { distance: "31,8 nm", bearing: "rumbo 018°" },
  5: { distance: "47,2 nm", bearing: "rumbo 012°" },
  6: { distance: "22,1 nm", bearing: "rumbo 009°" },
  7: { distance: "16,7 nm", bearing: "rumbo 352°" },
  8: { distance: "9,4 nm", bearing: "rumbo 344°" }
};

let selectedWp = 3;
let editing = false;
let originalTotal = "1254 nm";
let toastTimer = 0;

function showToast(text) {
  toast.textContent = text;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.hidden = true;
  }, 2600);
}

function hideAppChrome() {
  try {
    const doc = frame.contentDocument;
    if (!doc || !doc.head) return;
    if (doc.getElementById("ux-m-hide")) return;
    const style = doc.createElement("style");
    style.id = "ux-m-hide";
    style.textContent = `
      #hn-ui, #hn-error, #hn-loading, .hn-update, .hn-alarm,
      .hn-sheet, .hn-context, .hn-wx-stack, .hn-wx-bar,
      .hn-mob, .hn-scale-note, .hn-undo, .hn-fixband, .hn-measure,
      .hn-point-actions, .hn-toast { display: none !important; }
      body { background: #dbe9ec; }
    `;
    doc.head.append(style);
  } catch (error) {
    showToast("El mapa todavía está cargando");
  }
}

function setVariant(variant) {
  body.dataset.variant = variant;
  localStorage.setItem("ux-m-variant", variant);
  panel.classList.remove("panel-collapsed", "panel-min", "panel-expanded");
  for (const button of document.querySelectorAll("button[data-variant]")) {
    button.classList.toggle("on", button.dataset.variant === variant);
  }
  showToast(variant === "A" ? "Variante A · inspector lateral" : "Variante B · tarjeta inferior");
}

function selectWp(index) {
  selectedWp = index;
  const wp = WPS[index];
  wpSelect.value = String(index);
  wpCount.textContent = `${index} de 8`;
  hudWp.textContent = `Costa ${index}`;
  hudDistance.textContent = wp.distance;
  hudBearing.textContent = wp.bearing;
  hud.hidden = false;
  detailText.textContent = `Costa ${index} · tramo seleccionado. El mapa queda visible y el cambio se muestra en el HUD.`;
  if (body.dataset.variant === "B") panel.classList.add("panel-min");
}

function startEdit() {
  editing = true;
  editbar.hidden = false;
  moveWp.hidden = false;
  diff.hidden = true;
  showToast("Modo edición · mové el waypoint y mirá el preview");
}

function moveSelected() {
  if (!editing) return;
  diff.hidden = false;
  const km = 16;
  const next = Number(total.textContent.replace(/[^\d]/g, "")) - km;
  total.textContent = `${next} nm`;
  detailText.textContent = `Costa ${selectedWp} movido 5 nm. El tramo y el total cambian en el mapa antes de aplicar.`;
  showToast("Preview: 1254 → 1238 nm");
}

function applyEdit() {
  editing = false;
  editbar.hidden = true;
  moveWp.hidden = true;
  diff.hidden = false;
  showToast("Cambio aplicado · deshacer disponible 8 s");
}

function cancelEdit() {
  editing = false;
  editbar.hidden = true;
  moveWp.hidden = true;
  diff.hidden = true;
  total.textContent = originalTotal;
  detailText.textContent = `Costa ${selectedWp} · tramo seleccionado. El mapa queda visible y el cambio se muestra en el HUD.`;
  showToast("Edición cancelada");
}

for (const button of document.querySelectorAll("button[data-variant]")) {
  button.addEventListener("click", () => setVariant(button.dataset.variant));
}

wpSelect.addEventListener("change", () => selectWp(Number(wpSelect.value)));

document.getElementById("edit").addEventListener("click", startEdit);
moveWp.addEventListener("click", moveSelected);
document.getElementById("apply").addEventListener("click", applyEdit);
document.getElementById("cancel").addEventListener("click", cancelEdit);
document.getElementById("simulate").addEventListener("click", () => {
  showToast("Simulación: el barco avanza y el HUD se actualiza");
  selectWp(selectedWp);
});

detailsToggle.addEventListener("click", () => {
  const open = detailsToggle.getAttribute("aria-expanded") === "true";
  detailsToggle.setAttribute("aria-expanded", String(!open));
  detailsBody.hidden = open;
});

collapse.addEventListener("click", () => {
  if (body.dataset.variant === "A") panel.classList.add("panel-collapsed");
  else panel.classList.add("panel-min");
});

expand.addEventListener("click", () => {
  if (body.dataset.variant === "B" && panel.classList.contains("panel-expanded")) {
    panel.classList.remove("panel-expanded");
    panel.classList.add("panel-min");
    return;
  }
  panel.classList.add("panel-expanded");
  panel.classList.remove("panel-min");
});

railOpen.addEventListener("click", () => panel.classList.remove("panel-collapsed"));

frame.addEventListener("load", () => {
  hideAppChrome();
  setTimeout(hideAppChrome, 1200);
  setTimeout(hideAppChrome, 4000);
});

let startX = 0;
let startY = 0;
panel.addEventListener("touchstart", (event) => {
  startX = event.touches[0].clientX;
  startY = event.touches[0].clientY;
}, { passive: true });

panel.addEventListener("touchend", (event) => {
  const dx = event.changedTouches[0].clientX - startX;
  const dy = event.changedTouches[0].clientY - startY;
  if (body.dataset.variant === "A" && dy > 70) panel.classList.add("panel-collapsed");
  if (body.dataset.variant === "B" && dy < -70) panel.classList.add("panel-expanded");
}, { passive: true });

const queryVariant = new URLSearchParams(location.search).get("variant");
const savedVariant = queryVariant || localStorage.getItem("ux-m-variant");
setVariant(savedVariant === "B" ? "B" : "A");
selectWp(3);
