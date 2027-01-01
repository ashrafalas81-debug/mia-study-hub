// ==================== APP: BOOTSTRAP ENTRY POINT (WIRES CORE, SHELL & ALL 5 TOOLS) ====================
import { $, toast, isInAppWebView } from "../core/dom-utils.js";
import { prewarmSpeechVoices } from "../core/speech.js";
import { refreshCostBadgesUI, setCurrentJobCostGetter } from "../core/cost-ledger.js";
import { store, setPdfContextGetter } from "../core/storage.js";
import { hasApiAccess, ensureLiveModels } from "../core/ai-client.js";
import { configureVisionOcr } from "../core/vision-ocr.js";
import { setStage, initAdminStealthMode, initWorldSwitcher } from "../core/studio-ui.js";
import { initWordLookup } from "../core/word-lookup.js";
import { appState, createToolAbortController, abortActiveTool } from "../state.js";

import { initTranslateMeTool } from "../tools/translate-me/view.js";
import { initMasterClassTool } from "../tools/master-class/view.js";
import { initSmartPlanTool } from "../tools/smart-plan/view.js";
import { initTestMeTool } from "../tools/test-me/view.js";
import { initAskMeTool } from "../tools/ask-me/view.js";

import { loadKeys, saveKeys, getSettings, loadAdv, initSettingsUI } from "./settings.js";
import { refreshVocabAvailability, initVocabModalUI } from "./vocab-modal.js";
import { createRangeSplitter } from "./range-splitter.js";
import { createRouter } from "./router.js";
import { createLibraryUI } from "./library.js";
import { createUploadController } from "./upload.js";

if (window.pdfjsLib) {
  window.pdfjsLib.GlobalWorkerOptions.workerSrc =
    "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
}

setCurrentJobCostGetter(() => (appState.current?.job?.usage || []).reduce((a, u) => a + (Number(u.cost) || 0), 0));
setPdfContextGetter(() => ({ picked: appState.picked, current: appState.current }));
configureVisionOcr({ getPicked: () => appState.picked, getSettings });

if (isInAppWebView() && $("#webview-banner")) $("#webview-banner").hidden = false;
if ($("#btn-copy-link")) {
  $("#btn-copy-link").onclick = async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      toast("✓ تم نسخ الرابط — افتح Chrome أو Safari واعمل لصق (Paste)");
    } catch {
      toast("اضغط الثلاث نقاط (⋮) أعلى الشاشة واختار «فتح في المتصفح / Open in Browser»", "warn", 5000);
    }
  };
}

let translateMeTool, masterClassTool, smartPlanTool, testMeTool, askMeTool;

// 1. Wire shell controllers
let libraryUI;
const router = createRouter({
  getTestMeTool: () => testMeTool,
  getSmartPlanTool: () => smartPlanTool,
  getMasterClassTool: () => masterClassTool,
  refreshVocabAvailability,
  renderRecentLecturesOnGate: () => libraryUI?.renderRecentLecturesOnGate()
});

const rangeSplitter = createRangeSplitter({
  onTmRangeChange: () => { if (appState.current?.job) translateMeTool?.updateHead(); }
});

const upload = createUploadController({
  initRangeSplitter: rangeSplitter.initRangeSplitter,
  refreshLibraryBadge: () => libraryUI?.refreshLibraryBadge(),
  syncHubToolBadges: router.syncHubToolBadges,
  getAskMeTool: () => askMeTool
});

libraryUI = createLibraryUI({
  activateLectureWorkspace: upload.activateLectureWorkspace,
  showView: router.showView
});

// 2. Initialize UI bindings
initSettingsUI();
initVocabModalUI();
upload.bindUploadEvents();

const dropEl = $("#drop");
$("#btn-back-hub").onclick = () => { router.leaveAll(); router.showView("view-hub", { restoreScroll: true }); };
$("#go-library").onclick = () => { router.leaveAll(); libraryUI.renderLibrary(); router.showView("library"); };
if ($("#btn-gate-all-lib")) {
  $("#btn-gate-all-lib").onclick = () => { router.leaveAll(); libraryUI.renderLibrary(); router.showView("library"); };
}
$("#new-lecture").onclick = () => {
  router.leaveAll();
  appState.picked = null;
  dropEl.classList.remove("has-file");
  $("#file-info").textContent = "اضغط للاختيار أو اسحب الملف — بيدعم لحد 1000 صفحة وصور السلايدات";
  if ($("#paste-trigger-wrap")) $("#paste-trigger-wrap").hidden = false;
  router.showView("view-hub");
};
if ($("#btn-change-lecture")) {
  $("#btn-change-lecture").onclick = () => {
    appState.picked = null;
    dropEl.classList.remove("has-file");
    $("#file-info").textContent = "اضغط للاختيار أو اسحب الملف — بيدعم لحد 1000 صفحة وصور السلايدات";
    $("#file").value = "";
    if ($("#paste-trigger-wrap")) $("#paste-trigger-wrap").hidden = false;
    setStage("#view-hub", "gate");
    libraryUI.renderRecentLecturesOnGate();
  };
}

// 3. Wire all 5 standalone tool modules + global word lookup
askMeTool = initAskMeTool({ getSettings, leaveAll: router.leaveAll, showView: router.showView });
initWordLookup({ getPicked: () => appState.picked, openInlineAsk: opts => askMeTool.openInlineAskDrawer(opts) });
testMeTool = initTestMeTool({ getSettings });
translateMeTool = initTranslateMeTool({
  getSettings,
  leaveAll: router.leaveAll,
  showView: router.showView,
  setRangeSelection: rangeSplitter.setRangeSelection,
  syncAllRangeUIs: rangeSplitter.syncAllRangeUIs,
  refreshVocabAvailability,
  openInlineAsk: opts => askMeTool.openInlineAskDrawer(opts),
  invalidateAskCache: () => askMeTool.invalidateSlideCache()
});
masterClassTool = initMasterClassTool({
  getSettings,
  setRangeSelection: rangeSplitter.setRangeSelection,
  syncAllRangeUIs: rangeSplitter.syncAllRangeUIs,
  openInlineAsk: opts => askMeTool.openInlineAskDrawer(opts)
});
smartPlanTool = initSmartPlanTool({
  getPicked: () => appState.picked,
  getRangeState: () => appState.range,
  setRangeSelection: rangeSplitter.setRangeSelection,
  getSettings,
  leaveAll: router.leaveAll,
  showView: router.showView,
  syncAllRangeUIs: rangeSplitter.syncAllRangeUIs,
  syncHubToolBadges: router.syncHubToolBadges,
  openInlineAsk: opts => askMeTool.openInlineAskDrawer(opts),
  abortActiveTool,
  createToolAbortController
});

// 4. Hub tool launchers
$("#hub-go-tm").onclick = async () => {
  if (!appState.picked) { router.showView("view-hub"); return; }
  saveKeys();
  const job = appState.picked.job;
  job.readDiagrams = $("#opt-read-diagrams").checked;
  await store.saveJob(job, true);
  await translateMeTool.openJob(job, false);
};

$("#hub-go-mc").onclick = async () => {
  if (!appState.picked) { router.showView("view-hub"); return; }
  router.leaveAll();
  router.showView("view-mc");
  await rangeSplitter.syncAllRangeUIs();
  const partKey = `${appState.range.from}-${appState.range.to}`;
  const savedPart = appState.picked.job?.mcParts?.[partKey] || appState.picked.job?.mcData;
  if (savedPart?.concepts?.length) {
    $("#mc-saved-pill").hidden = false;
    await masterClassTool.displayMasterClassBook(savedPart);
  } else {
    $("#mc-saved-pill").hidden = true;
    setStage("#view-mc", "setup");
  }
};

if ($("#hub-go-zt")) $("#hub-go-zt").onclick = () => smartPlanTool.openSmartView();
if ($("#mc-jump-zt")) $("#mc-jump-zt").onclick = () => smartPlanTool.openSmartView();

$("#hub-go-ex").onclick = () => {
  if (!appState.picked) { router.showView("view-hub"); return; }
  router.leaveAll();
  router.showView("view-ex");
  testMeTool.refreshExamResumeUI();
};

$("#hub-go-ask").onclick = async () => {
  if (!appState.picked) { router.showView("view-hub"); return; }
  router.leaveAll();
  router.showView("view-ask");
  await askMeTool.openOrRestoreAskChat();
};

// 5. Stealth admin mode, world switcher & startup boot
initAdminStealthMode({ brandEl: $("#brand-trigger") });
initWorldSwitcher();

prewarmSpeechVoices();
loadKeys();
loadAdv();
refreshCostBadgesUI();
libraryUI.refreshLibraryBadge();
window.addEventListener("load", async () => {
  if (hasApiAccess()) ensureLiveModels(false).catch(() => {});
  // Seamlessly restore the student's exact lecture & tool if they refreshed or switched apps on mobile/iPad
  const last = router.readLastSession();
  if (last?.jobId) {
    try {
      const savedJob = await store.getJob(last.jobId);
      if (savedJob) {
        await upload.activateLectureWorkspace(savedJob);
        if (last.view === "job") $("#hub-go-tm")?.click();
        else if (last.view === "view-mc") $("#hub-go-mc")?.click();
        else if (last.view === "view-zt") $("#hub-go-zt")?.click();
        else if (last.view === "view-ex") $("#hub-go-ex")?.click();
        else if (last.view === "view-ask") $("#hub-go-ask")?.click();
        else router.showView("view-hub");
      }
    } catch {}
  }
});
