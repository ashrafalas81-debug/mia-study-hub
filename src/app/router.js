// ==================== APP: VIEW ROUTER, HISTORY SYNC, SCROLL RESTORE & WORLD TRANSITIONS ====================
import { $, safeSS } from "../core/dom-utils.js";
import { setStage, setActiveWorld } from "../core/studio-ui.js";
import { appState, abortActiveTool } from "../state.js";

const VIEW_IDS = ["view-hub", "job", "library", "view-mc", "view-zt", "view-ex", "view-ask"];
const SESSION_KEY = "mia-last-session-v1";

const VIEW_TITLES = {
  "view-hub": "استوديو المحاضرات",
  "job": "ترجم لي",
  "library": "محاضراتي",
  "view-mc": "اشرح لي",
  "view-zt": "تقفيل المحاضرة · SMART",
  "view-ex": "اختبرني",
  "view-ask": "دكتور المادة"
};

const VIEW_WORLD_MAP = {
  "view-hub": "hub",
  "library": "hub",
  "job": "tm",
  "view-mc": "mc",
  "view-zt": "zt",
  "view-ex": "ex",
  "view-ask": "ask"
};

export function createRouter({
  getTestMeTool,
  getSmartPlanTool,
  getMasterClassTool,
  refreshVocabAvailability,
  renderRecentLecturesOnGate
}) {
  let currentView = "view-hub";
  const scrollByView = new Map();

  // Seed initial history state so the very first Back tap never exits the app
  try {
    if (!history.state || !history.state.miaView) {
      history.replaceState({ miaView: "view-hub" }, "", location.pathname + location.search);
    }
  } catch {}

  function persistSession(v) {
    try {
      safeSS.set(SESSION_KEY, JSON.stringify({
        jobId: appState.picked?.id || null,
        view: v || currentView
      }));
    } catch {}
  }

  function readLastSession() {
    try {
      const raw = safeSS.get(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  }

  async function syncHubToolBadges() {
    const j = appState.picked?.job;
    $("#badge-tm").hidden = !(j && j.doneCount > 0);
    if (j && j.doneCount > 0) {
      $("#badge-tm").textContent = j.state === "complete" ? "✓ الكتاب جاهز" : `⚡ ${j.doneCount}/${j.pageCount}`;
    }
    $("#badge-mc").hidden = !(j?.mcData?.concepts?.length);
    if ($("#badge-zt")) $("#badge-zt").hidden = !(j?.smartData?.items?.length);
    $("#badge-ex").hidden = !(j?.examSession?.questions?.length || j?.weakSlides?.length);
    if (j?.examSession?.questions?.length && !j.examSession.submitted) {
      $("#badge-ex").textContent = "⚡ استكمال لجنة";
    } else if (j?.examSession?.submitted) {
      $("#badge-ex").textContent = "✓ امتحان سابق";
    }
    $("#badge-ask").hidden = !(j?.chatHistory?.length > 1);
    await refreshVocabAvailability();
  }

  function leaveAll() {
    appState.current?.ctl?.abort();
    if (appState.current?.timer) clearInterval(appState.current.timer);
    abortActiveTool();
    const ex = getTestMeTool?.();
    ex?.stopExamTimer();
    ex?.closeExamFullscreen();
    getSmartPlanTool?.()?.stopActiveSession?.();
    getMasterClassTool?.()?.closeDeck?.();
  }

  function showView(v, { fromPop = false, restoreScroll = true } = {}) {
    if (!VIEW_IDS.includes(v)) v = "view-hub";

    // Remember scroll position of the view we are leaving
    if (currentView && currentView !== v) {
      scrollByView.set(currentView, window.scrollY || 0);
    }

    // Push browser history entry so hardware/browser Back navigates cleanly inside the app!
    if (!fromPop && v !== currentView) {
      try {
        history.pushState({ miaView: v }, "", location.pathname + location.search);
      } catch {}
    }

    currentView = v;
    for (const x of VIEW_IDS) $("#" + x).hidden = x !== v;
    document.body.classList.toggle("in-ask-mode", v === "view-ask");
    if (v !== "view-ask") document.body.classList.remove("ask-fullscreen");
    setActiveWorld(VIEW_WORLD_MAP[v] || "hub");
    $("#btn-back-hub").hidden = (v === "view-hub");
    $("#top-subtitle").textContent = VIEW_TITLES[v] || "";
    const activeStage = $("#" + v)?.dataset?.activeStage;
    const allowInlineAsk = (v === "job" || v === "view-mc" || v === "view-zt") && !!appState.picked && activeStage === "studio";
    if ($("#fab-inline-ask")) $("#fab-inline-ask").hidden = !allowInlineAsk;
    if (!allowInlineAsk && $("#inline-ask-drawer")) $("#inline-ask-drawer").hidden = true;
    if (v === "view-hub") {
      setStage("#view-hub", appState.picked ? "gallery" : "gate");
      if (appState.picked) syncHubToolBadges();
      else renderRecentLecturesOnGate?.();
    }

    persistSession(v);

    const savedY = restoreScroll ? (scrollByView.get(v) || 0) : 0;
    requestAnimationFrame(() => window.scrollTo(0, savedY));
  }

  // Handle Browser / Phone / iPad Swipe-Back smoothly without losing the active lecture or exiting!
  window.addEventListener("popstate", e => {
    // 1. If an overlay or fullscreen mode is open, close it cleanly first and re-anchor current view
    if ($("#inline-ask-drawer") && !$("#inline-ask-drawer").hidden) {
      $("#iask-close")?.click();
      try { history.pushState({ miaView: currentView }, "", location.pathname + location.search); } catch {}
      return;
    }
    if (document.body.classList.contains("ask-fullscreen")) {
      document.body.classList.remove("ask-fullscreen");
      const lbl = $("#ask-fs-toggle span");
      if (lbl) lbl.textContent = "ملء الشاشة";
      try { history.pushState({ miaView: currentView }, "", location.pathname + location.search); } catch {}
      return;
    }
    if ($("#mc-fs-deck") && !$("#mc-fs-deck").hidden) {
      getMasterClassTool?.()?.closeDeck?.();
      try { history.pushState({ miaView: currentView }, "", location.pathname + location.search); } catch {}
      return;
    }

    const target = e.state?.miaView || "view-hub";
    if (target !== currentView) {
      leaveAll();
      // If trying to pop back into a tool when no lecture is loaded, land safely on hub
      const safeTarget = (target !== "view-hub" && target !== "library" && !appState.picked) ? "view-hub" : target;
      showView(safeTarget, { fromPop: true, restoreScroll: true });
    }
  });

  return {
    syncHubToolBadges,
    leaveAll,
    showView,
    persistSession,
    readLastSession,
    getCurrentView: () => currentView
  };
}
