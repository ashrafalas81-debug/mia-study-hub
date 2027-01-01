// ==================== CORE: DEDICATED PER-TOOL INTERNAL BOTTOM SUB-NAVIGATION DOCK ====================
// Replaces the noisy 5-tool switcher with crisp internal action icons belonging ONLY to the active tool!
import { $, el } from "./dom-utils.js";
import { ICONS } from "./icons.js";

const TOOL_DOCK_CONFIG = {
  tm: [
    { id: "slides", label: "السلايدات", icon: "slides", click: () => $("#tm-tab-slides")?.click() },
    { id: "quiz",   label: "الاختبار",  icon: "quiz",   click: () => $("#tm-tab-quiz")?.click() },
    { id: "vocab",  label: "القاموس",   icon: "vocab",  click: () => $("#btn-tm-vocab")?.click() },
    { id: "pdf",    label: "PDF",       icon: "pdf",    click: () => $("#btn-tm-direct-pdf")?.click() },
    { id: "range",  label: "جزء آخر",   icon: "range",  click: () => $("#tm-edit-setup")?.click() }
  ],
  mc: [
    { id: "cards",  label: "البطاقات",   icon: "cards",     click: () => $("#mc-tab-interactive")?.click() },
    { id: "all",    label: "عرض متصل",  icon: "scrollAll", click: () => $("#mc-toggle-all-cards")?.click() },
    { id: "pdf",    label: "الملزمة",    icon: "pdf",       click: () => $("#mc-direct-pdf")?.click() },
    { id: "range",  label: "جزء آخر",   icon: "range",     click: () => $("#mc-edit-setup")?.click() }
  ],
  zt: [
    { id: "map",    label: "الخريطة",   icon: "map",   click: () => $("#sm-back-map-trigger")?.click() || $("#zt-open-saved-btn")?.click() },
    { id: "start",  label: "ابدأ",      icon: "play",  click: () => $("#sm-start-session-btn")?.click() },
    { id: "pdf",    label: "PDF",       icon: "pdf",   click: () => $("#sm-pdf-trigger")?.click() },
    { id: "range",  label: "جزء آخر",   icon: "range", click: () => $("#sm-edit-range-trigger")?.click() }
  ],
  ex: [
    { id: "setup",  label: "امتحان جديد", icon: "range",  click: () => $("#ex-new-exam-btn")?.click() },
    { id: "report", label: "النتيجة",     icon: "report", click: () => $("#ex-open-saved-report-btn")?.click() },
    { id: "pdf",    label: "PDF",         icon: "pdf",    click: () => $("#ex-studio-pdf-btn")?.click() }
  ],
  ask: [
    { id: "slides", label: "السلايدات",   icon: "slides", click: () => $("#ask-toggle-slides")?.click() },
    { id: "attach", label: "أرفق سلايد",  icon: "cards",  click: () => $("#ask-attach-slide-btn")?.click() },
    { id: "reset",  label: "محادثة جديدة", icon: "plus",   click: () => $("#ask-reset")?.click() },
    { id: "fs",     label: "شاشة كاملة",  icon: "expand", click: () => $("#ask-fs-toggle")?.click() }
  ]
};

export function renderToolInternalDock(worldKey = "hub", activeId = "") {
  const dock = $("#mobile-world-dock");
  if (!dock) return;

  const items = TOOL_DOCK_CONFIG[worldKey];
  if (!items || worldKey === "hub") {
    dock.hidden = true;
    dock.innerHTML = "";
    return;
  }

  // Only show dock inside studio / ask workspaces (not on setup/loading cards!)
  const viewMap = { tm: "#job", mc: "#view-mc", zt: "#view-zt", ex: "#view-ex", ask: "#view-ask" };
  const root = $(viewMap[worldKey]);
  const stage = root?.dataset?.activeStage;
  const shouldShow = worldKey === "ask" || stage === "studio";

  if (!shouldShow) {
    dock.hidden = true;
    return;
  }

  dock.innerHTML = "";
  for (const it of items) {
    const btn = el("button", {
      type: "button",
      class: "ws-pill tool-sub-pill" + (activeId === it.id ? " active" : ""),
      "data-sub": it.id,
      onclick: () => {
        for (const b of dock.querySelectorAll(".tool-sub-pill")) {
          b.classList.toggle("active", b === btn);
        }
        it.click();
      }
    },
      el("span", { class: "ws-ico", html: ICONS[it.icon] || "" }),
      el("span", { class: "ws-txt", text: it.label })
    );
    dock.append(btn);
  }
  dock.hidden = false;
}
