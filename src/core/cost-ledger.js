// ==================== CORE: FULL TRANSPARENT COST ACCOUNTING LEDGER ====================
import { $, el, safeLS } from "./dom-utils.js";

export const COST_CATEGORIES = {
  tm:  { label: "🌐 ترجم لي (Translate Me)", calls: 0, inTok: 0, outTok: 0, usd: 0 },
  mc:  { label: "🎓 اشرح لي (Master Class)", calls: 0, inTok: 0, outTok: 0, usd: 0 },
  zt:  { label: "🫒 الزتونة (El-Zatouna)", calls: 0, inTok: 0, outTok: 0, usd: 0 },
  ex:  { label: "📝 اختبرني (Test Me)", calls: 0, inTok: 0, outTok: 0, usd: 0 },
  ask: { label: "💬 اسأل دكتورك (Ask Me)", calls: 0, inTok: 0, outTok: 0, usd: 0 },
  ocr: { label: "🔍 قراءة الصور والرسومات", calls: 0, inTok: 0, outTok: 0, usd: 0 }
};

let COST_LOG = [];
let ACTIVE_COST_CAT = "tm";
let currentJobCostGetter = () => 0;

export function setCurrentJobCostGetter(fn) {
  currentJobCostGetter = typeof fn === "function" ? fn : () => 0;
}

export function getActiveCostCategory() {
  return ACTIVE_COST_CAT;
}

export function setActiveCostCategory(cat) {
  if (COST_CATEGORIES[cat]) ACTIVE_COST_CAT = cat;
}

// Restore saved ledger from localStorage so user never loses track of spending
try {
  const savedLedger = JSON.parse(safeLS.get("mia-cost-ledger-v1") || "null");
  if (savedLedger?.cats) {
    for (const k of Object.keys(COST_CATEGORIES)) {
      if (savedLedger.cats[k]) Object.assign(COST_CATEGORIES[k], savedLedger.cats[k]);
    }
    if (Array.isArray(savedLedger.log)) COST_LOG = savedLedger.log.slice(0, 40);
  }
} catch {}

export function estimateModelCostUsd(model, inTok = 0, outTok = 0) {
  const m = String(model || "").toLowerCase();
  let inRate = 0.825, outRate = 4.125; // default Gemini 3.8 Flash per 1M tokens
  if (m.includes("gemini-4-carbon") || m.includes("gemini-4-argon")) { inRate = 4.00; outRate = 20.00; }
  else if (m.includes("gemini-4-neon")) { inRate = 3.00; outRate = 15.00; }
  else if (m.includes("gemini-4-hydrogen") || m.includes("gemini-4-helium") || m.includes("gemini-helium")) { inRate = 1.50; outRate = 7.50; }
  else if (m.includes("gemini-3.8-flash")) { inRate = 0.825; outRate = 4.125; }
  else if (m.includes("gemini-3.7-flash") || m.includes("gemini-3.6-flash")) { inRate = 0.75; outRate = 3.75; }
  else if (m.includes("gemini-3.5-flash-lite")) { inRate = 0.30; outRate = 2.50; }
  else if (m.includes("gemini-2.5-flash-lite")) { inRate = 0.10; outRate = 0.40; }
  else if (m.includes("gemini-3.1-flash-lite")) { inRate = 0.25; outRate = 1.50; }
  else if (m.includes("claude-haiku-4.5") || m.includes("claude-3.5-haiku")) { inRate = 0.80; outRate = 4.00; }
  else if (m.includes("gpt-4.1-mini") || m.includes("gpt-4o-mini")) { inRate = 0.40; outRate = 1.60; }
  else if (m.includes("flash-lite") || m.includes("nano")) { inRate = 0.15; outRate = 0.60; }
  return ((inTok * inRate) + (outTok * outRate)) / 1_000_000;
}

export function fmtUsd(v) {
  const n = Number(v) || 0;
  // Wrap in Unicode LTR Isolate (\u2066...\u2069) so $ NEVER flips to 0.0000$ inside Arabic RTL text!
  return "\u2066$" + (n < 0.01 && n > 0 ? n.toFixed(5) : n.toFixed(4)) + "\u2069";
}

export function fmtEgpHint(v) {
  const egp = (Number(v) || 0) * 50;
  if (egp <= 0) return "0 ج.م";
  if (egp < 1) return `${Math.max(1, Math.round(egp * 100))} قرش`;
  return `${egp.toFixed(2)} ج.م`;
}

export function getTotalSessionUsd() {
  return Object.values(COST_CATEGORIES).reduce((s, x) => s + (x.usd || 0), 0);
}

export function recordUsageCost({ cat, model, input = 0, output = 0, cost = 0, ms = 0 }) {
  const bucketKey = COST_CATEGORIES[cat] ? cat : ACTIVE_COST_CAT;
  const b = COST_CATEGORIES[bucketKey] || COST_CATEGORIES.tm;
  let usd = Number(cost) || 0;
  if (usd <= 0 && (input > 0 || output > 0)) {
    usd = estimateModelCostUsd(model, input, output);
  }
  b.calls += 1;
  b.inTok += Number(input) || 0;
  b.outTok += Number(output) || 0;
  b.usd += usd;

  COST_LOG.unshift({
    time: new Date().toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
    cat: b.label,
    model: String(model || "").split("/").pop(),
    inTok: Number(input) || 0,
    outTok: Number(output) || 0,
    usd,
    ms
  });
  if (COST_LOG.length > 40) COST_LOG.length = 40;

  try { safeLS.set("mia-cost-ledger-v1", JSON.stringify({ cats: COST_CATEGORIES, log: COST_LOG })); } catch {}
  refreshCostBadgesUI();
  return usd;
}

export function resetCostLedger() {
  for (const k of Object.keys(COST_CATEGORIES)) {
    COST_CATEGORIES[k].calls = 0;
    COST_CATEGORIES[k].inTok = 0;
    COST_CATEGORIES[k].outTok = 0;
    COST_CATEGORIES[k].usd = 0;
  }
  COST_LOG = [];
  safeLS.del("mia-cost-ledger-v1");
  refreshCostBadgesUI();
}

export function refreshCostBadgesUI() {
  const total = getTotalSessionUsd();
  if ($("#btn-cost-ledger")) $("#btn-cost-ledger").textContent = `💰 ${fmtUsd(total)} (${fmtEgpHint(total)})`;
  if ($("#dev-session-cost")) $("#dev-session-cost").textContent = `إجمالي الحساب المسجل: ${fmtUsd(total)} (~${fmtEgpHint(total)})`;
  if ($("#st-cost")) {
    const jobCost = currentJobCostGetter() || 0;
    const val = jobCost || COST_CATEGORIES.tm.usd;
    $("#st-cost").textContent = `💰 الترجمة: ${fmtUsd(val)} (~${fmtEgpHint(val)})`;
  }
  if ($("#mc-cost-pill")) $("#mc-cost-pill").textContent = `💰 الشرح: ${fmtUsd(COST_CATEGORIES.mc.usd)} (~${fmtEgpHint(COST_CATEGORIES.mc.usd)})`;
  if ($("#zt-cost-pill")) $("#zt-cost-pill").textContent = `💰 الزتونة: ${fmtUsd(COST_CATEGORIES.zt.usd)} (~${fmtEgpHint(COST_CATEGORIES.zt.usd)})`;
  if ($("#ex-cost-pill")) $("#ex-cost-pill").textContent = `💰 الامتحان: ${fmtUsd(COST_CATEGORIES.ex.usd)} (~${fmtEgpHint(COST_CATEGORIES.ex.usd)})`;
  if ($("#ask-cost-pill")) $("#ask-cost-pill").textContent = `💰 الشات: ${fmtUsd(COST_CATEGORIES.ask.usd)} (~${fmtEgpHint(COST_CATEGORIES.ask.usd)})`;
  if ($("#cost-modal") && !$("#cost-modal").hidden) renderCostModalContent();
}

export function renderCostModalContent() {
  const grid = $("#cost-summary-grid");
  if (!grid) return;
  grid.innerHTML = "";
  const total = getTotalSessionUsd();
  const totalCalls = Object.values(COST_CATEGORIES).reduce((s, x) => s + x.calls, 0);
  grid.append(el("div", { class: "cost-box", style: "border-color:var(--ok);background:#EAF8F1;" },
    el("span", { style: "color:var(--ok);", text: "💰 الإجمالي الكلي" }),
    el("b", { text: fmtUsd(total) }),
    el("small", { text: `${totalCalls} عملية · ~${(total * 50).toFixed(2)} ج.م` })
  ));
  for (const item of Object.values(COST_CATEGORIES)) {
    grid.append(el("div", { class: "cost-box" },
      el("span", { text: item.label }),
      el("b", { text: fmtUsd(item.usd) }),
      el("small", { text: `${item.calls} طلب · ${(item.inTok + item.outTok).toLocaleString()} توكن` })
    ));
  }

  const logBox = $("#cost-log-list");
  if (!logBox) return;
  logBox.innerHTML = "";
  if (!COST_LOG.length) {
    logBox.append(el("div", { class: "hint small", style: "text-align:center;padding:12px;", text: "لسه مفيش عمليات مسجلة — أي طلب ترجمة أو شرح أو امتحان أو شات هيظهر حسابه هنا بالثانية." }));
  } else {
    for (const row of COST_LOG) {
      logBox.append(el("div", { class: "cost-log-row" },
        el("span", { style: "font-weight:700;color:var(--navy);", text: `${row.time} · ${row.cat}` }),
        el("span", { style: "color:var(--muted);direction:ltr;", text: `${row.model} · ${(row.inTok + row.outTok).toLocaleString()} tok` }),
        el("b", { style: "color:var(--ok);direction:ltr;", text: fmtUsd(row.usd) })
      ));
    }
  }
}
