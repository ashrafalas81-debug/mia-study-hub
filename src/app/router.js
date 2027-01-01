// ==================== APP: VIEW ROUTER, WORLD TRANSITIONS & HUB BADGES ====================
import { $ } from "../core/dom-utils.js";
import { setStage, setActiveWorld } from "../core/studio-ui.js";
import { appState, abortActiveTool } from "../state.js";

const VIEW_IDS = ["view-hub", "job", "library", "view-mc", "view-zt", "view-ex", "view-ask"];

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

export function createRouter({ getTestMeTool, getSmartPlanTool, refreshVocabAvailability, renderRecentLecturesOnGate }) {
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
  }

  function showView(v) {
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
    window.scrollTo(0, 0);
  }

  return { syncHubToolBadges, leaveAll, showView };
}
