// ==================== MASTER CLASS: THIN TOOL ORCHESTRATOR ====================
import { $, el, toast } from "../../core/dom-utils.js";
import { store, openJobPdfDoc } from "../../core/storage.js";
import { requireApiAccess } from "../../core/ai-client.js";
import { ensureSlidesReadyForTools, getSlideImageUrl } from "../../core/vision-ocr.js";
import { setStage, mountStudioLoader } from "../../core/studio-ui.js";
import { appState, createToolAbortController } from "../../state.js";

import { generateFoundationChain, generateMasterClassBook } from "./engine.js";
import { ico, buildGroups } from "./format.js";
import { createMcLightbox } from "./lightbox.js";
import { createVoiceNoteController } from "./voice-notes.js";
import { createMcReader } from "./reader.js";
import {
  renderMcBook,
  buildDiagramUrlMapForSlides,
  syncMcPrintBookDom,
  triggerMcPrintPdf,
  triggerMcDirectPdf
} from "./pdf.js";

export function initMasterClassTool(ctx) {
  const state = {
    bookData: null,
    groups: [],
    activeGroup: -1, // -1 = list, -2 = foundation, >=0 = group deck
    deckPos: 0
  };
  let mcPdfDoc = null;
  let mcPdfJobId = null;
  const slideImgCache = new Map();
  let lastDiagMap = new Map();

  const deckOverlay = el("div", { id: "mc-fs-deck", class: "mc-fs-deck no-print", hidden: true });
  const jumpModal = el("div", { id: "mc-jump-modal", class: "mc-jump-modal no-print", hidden: true });
  const aaPopover = el("div", { id: "mc-aa-pop", class: "mc-aa-pop no-print", hidden: true });
  const lightboxEl = el("div", { id: "mc-lightbox", class: "mc-lightbox no-print", hidden: true });
  document.body.append(deckOverlay, jumpModal, aaPopover, lightboxEl);

  const lightbox = createMcLightbox(lightboxEl);

  function persistBook(data) {
    if (!appState.picked?.job) return;
    appState.picked.job.mcData = data;
    const pk = `${data.from}-${data.to}`;
    if (appState.picked.job.mcParts?.[pk]) appState.picked.job.mcParts[pk] = data;
    return store.saveJob(appState.picked.job, true);
  }

  async function ensureMcPdfDoc() {
    const job = appState.picked?.job;
    if (!job || appState.picked?.fileKind !== "pdf") return null;
    if (mcPdfDoc && mcPdfJobId === job.id) return mcPdfDoc;
    if (mcPdfDoc) { try { await mcPdfDoc.destroy(); } catch {} mcPdfDoc = null; }
    try { mcPdfDoc = await openJobPdfDoc(job.id); mcPdfJobId = job.id; } catch { mcPdfDoc = null; }
    return mcPdfDoc;
  }

  async function loadSlideImg(slideNum) {
    const job = appState.picked?.job;
    if (!job || !slideNum) return null;
    const key = `${job.id}:${slideNum}`;
    if (slideImgCache.has(key)) return slideImgCache.get(key);
    const doc = await ensureMcPdfDoc();
    try {
      const url = await getSlideImageUrl(job.id, Number(slideNum), doc);
      if (url) slideImgCache.set(key, url);
      return url || null;
    } catch { return null; }
  }

  const prefetchSlides = (nums = []) => { for (const sn of nums) if (sn) loadSlideImg(sn).catch(() => {}); };
  const syncPrint = () => syncMcPrintBookDom(state.bookData, lastDiagMap);
  const voiceNotes = createVoiceNoteController({ persistBook });

  let reader;
  async function generateFoundationOnDemand(bookData, btnEl) {
    if (!requireApiAccess() || !appState.picked) return;
    const origTxt = btnEl.textContent;
    btnEl.disabled = true;
    btnEl.textContent = "بنجهّز سلّم التأسيس…";
    try {
      const allSlides = await ensureSlidesReadyForTools();
      const slice = allSlides.slice((bookData.from || 1) - 1, bookData.to || allSlides.length);
      const res = await generateFoundationChain({ slice, settings: ctx.getSettings() });
      if (Array.isArray(res?.foundation_chain) && res.foundation_chain.length) {
        bookData.plan = bookData.plan || {};
        bookData.plan.specialty_ar = res.specialty_ar || bookData.plan.specialty_ar;
        bookData.plan.foundation_chain = res.foundation_chain;
        await persistBook(bookData);
        renderGroupsList(bookData);
        if (state.activeGroup === -2) reader.openFoundationReader(bookData);
        toast("✓ تم إضافة سلّم التأسيس");
      }
    } catch (e) {
      toast("تعذّر توليد جدول التأسيس: " + e.message, "warn");
      btnEl.disabled = false;
      btnEl.textContent = origTxt;
    }
  }

  reader = createMcReader({
    deckOverlay, jumpModal, aaPopover, lightbox, voiceNotes,
    loadSlideImg, prefetchSlides, persistBook,
    openInlineAsk: ctx.openInlineAsk,
    onTriggerPrintPdf: () => triggerMcPrintPdf(syncPrint),
    onTriggerDirectPdf: () => triggerMcDirectPdf(syncPrint),
    onGenerateFoundationOnDemand: generateFoundationOnDemand,
    onCloseDeck: () => { if (state.bookData) renderGroupsList(state.bookData); },
    getState: () => state
  });

  function hideLegacyMcChrome() {
    if ($("#mc-view-bar")) $("#mc-view-bar").hidden = true;
    if ($("#mc-deck-dots")) $("#mc-deck-dots").hidden = true;
    if ($("#mc-deck-nav")) $("#mc-deck-nav").hidden = true;
  }

  function switchMcDisplayMode(mode) {
    const isPdf = mode === "pdf";
    hideLegacyMcChrome();
    $("#mc-preview-wrap").hidden = !isPdf;
    $("#mc-interactive-stage").hidden = isPdf;
    if ($("#mc-tab-interactive")) $("#mc-tab-interactive").classList.toggle("active", !isPdf);
    if ($("#mc-tab-pdf")) $("#mc-tab-pdf").classList.toggle("active", isPdf);
    if (isPdf && $("#mc-preview-wrap")) window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function renderGroupsList(data) {
    hideLegacyMcChrome();
    const stage = $("#mc-interactive-stage");
    stage.innerHTML = "";
    state.groups = buildGroups(data.concepts || []);
    const masteredSet = new Set(data.masteredIds || []);
    const totalAll = (data.concepts || []).length;
    const totalDone = (data.concepts || []).filter((c, i) => masteredSet.has(c.concept_id || `c_${i}`)).length;

    const vlist = el("div", { class: "mc-vlist" },
      el("div", { class: "mc-vhead" },
        el("div", { class: "mc-vhead-info" },
          el("h2", { text: data.plan?.cover_title_ar || data.title || "اشرح لي" }),
          el("span", { text: `سلايد ${data.from}–${data.to} · أنجزت ${totalDone} / ${totalAll}` })
        ),
        el("button", { type: "button", class: "mc-vghost-btn", onclick: () => setStage("#view-mc", "setup") }, ico("sliders", "mc-ico sm"), el("span", { text: "جزء آخر" }))
      )
    );

    const hasFound = Array.isArray(data.plan?.foundation_chain) && data.plan.foundation_chain.length > 0;
    vlist.append(el("div", { class: "group-row foundation", onclick: () => reader.openFoundationReader(data) },
      el("div", { class: "group-row-main" },
        el("b", { text: "سلّم التأسيس المتسلسل" }),
        el("span", { text: hasFound ? `${data.plan.foundation_chain.length} مصطلحات أساسية قبل البداية` : "اضغط لتوليد جدول المصطلحات الأساسية" })
      ),
      el("button", { type: "button", class: "group-row-btn soft" }, el("span", { text: hasFound ? "افتح" : "توليد" }), ico("arrowLeft", "mc-ico sm"))
    ));

    state.groups.forEach((grp, gIdx) => {
      const doneInGrp = grp.items.filter(it => masteredSet.has(it.c.concept_id || `c_${it.globalIdx}`)).length;
      const isComplete = doneInGrp > 0 && doneInGrp === grp.items.length;
      const sRange = grp.minS === grp.maxS ? `S${grp.minS}` : `S${grp.minS}–S${grp.maxS}`;
      const savedPos = (data.lastGroup === gIdx && Number.isFinite(data.lastDeckPos) && data.lastDeckPos > 0 && data.lastDeckPos < grp.items.length) ? data.lastDeckPos : 0;
      vlist.append(el("div", { class: "group-row" + (isComplete ? " done" : ""), onclick: () => reader.openGroupReader(gIdx, savedPos) },
        el("div", { class: "group-row-main" },
          el("div", { class: "group-row-title" },
            el("b", { text: grp.title }),
            isComplete ? el("span", { class: "group-row-badge done", text: "مكتمل" })
              : (savedPos > 0 ? el("span", { class: "group-row-badge", text: `توقفت عند #${savedPos + 1}` })
                : (doneInGrp > 0 ? el("span", { class: "group-row-badge", text: `${doneInGrp}/${grp.items.length}` }) : null))
          ),
          el("span", { text: `${grp.items.length} نقطة · شرائح ${sRange}` })
        ),
        el("button", { type: "button", class: "group-row-btn" + (isComplete ? " ghost" : "") }, el("span", { text: isComplete ? "مراجعة" : (savedPos > 0 ? "استكمال" : "ابدأ الآن") }), ico("arrowLeft", "mc-ico sm"))
      ));
    });

    vlist.append(el("div", { class: "group-row pdf-row" },
      el("div", { class: "group-row-main" },
        el("b", { text: "ملزمة المراجعة (PDF)" }),
        el("span", { text: "نسخة مرتبة جاهزة للحفظ أو الطباعة" })
      ),
      el("div", { class: "group-row-actions" },
        el("button", { type: "button", class: "mc-vghost-btn", onclick: e => { e.stopPropagation(); triggerMcPrintPdf(syncPrint); } }, ico("pdf", "mc-ico sm"), el("span", { text: "طباعة نصية" })),
        el("button", { type: "button", class: "mc-vpri-btn", onclick: e => { e.stopPropagation(); triggerMcDirectPdf(syncPrint); } }, el("span", { text: "تحميل PDF" }))
      )
    ));
    stage.append(vlist);
  }

  async function displayMasterClassBook(bookData) {
    state.bookData = bookData;
    setStage("#view-mc", "studio");
    if (mcPdfJobId && appState.picked?.job?.id !== mcPdfJobId) {
      if (mcPdfDoc) { try { await mcPdfDoc.destroy(); } catch {} mcPdfDoc = null; }
      mcPdfJobId = null;
      slideImgCache.clear();
    }
    renderGroupsList(bookData);
    lastDiagMap = await buildDiagramUrlMapForSlides((bookData.concepts || []).flatMap(c => c.source_slides || []), loadSlideImg);
    await syncPrint();
    $("#mc-preview-title").textContent = `ملزمة الـ PDF · سلايد ${bookData.from}–${bookData.to}`;
    $("#mc-download").disabled = false;
    if ($("#mc-direct-pdf")) $("#mc-direct-pdf").disabled = false;
    switchMcDisplayMode("interactive");
  }

  // Bind setup & mode controls
  for (const pill of document.querySelectorAll("#mc-style-pills .mc-style-pill")) {
    pill.onclick = () => {
      document.querySelectorAll("#mc-style-pills .mc-style-pill").forEach(b => b.classList.remove("active"));
      pill.classList.add("active");
      $("#mc-depth").value = pill.dataset.depth;
    };
  }
  if ($("#mc-tab-interactive")) $("#mc-tab-interactive").onclick = () => switchMcDisplayMode("interactive");
  if ($("#mc-tab-pdf")) $("#mc-tab-pdf").onclick = () => switchMcDisplayMode("pdf");
  if ($("#mc-edit-setup")) $("#mc-edit-setup").onclick = () => { reader.closeMcDeck(); setStage("#view-mc", "setup"); };
  if ($("#mc-open-saved-btn")) {
    $("#mc-open-saved-btn").onclick = async () => {
      const partKey = `${appState.range.from}-${appState.range.to}`;
      const saved = appState.picked?.job?.mcParts?.[partKey] || state.bookData || appState.picked?.job?.mcData;
      if (saved?.concepts?.length) await displayMasterClassBook(saved);
    };
  }
  if ($("#mc-cancel")) $("#mc-cancel").onclick = () => { appState.toolAbort?.abort(); };
  if ($("#mc-download")) $("#mc-download").onclick = () => triggerMcPrintPdf(syncPrint);
  if ($("#mc-preview-dl")) $("#mc-preview-dl").onclick = () => triggerMcPrintPdf(syncPrint);
  if ($("#mc-direct-pdf")) $("#mc-direct-pdf").onclick = () => triggerMcDirectPdf(syncPrint);
  if ($("#mc-hide-ans")) {
    $("#mc-hide-ans").onclick = e => {
      const h = $("#mc-preview-stage").classList.toggle("hide-answers");
      e.target.textContent = h ? "إظهار الإجابات" : "إخفاء الإجابات";
    };
  }

  $("#mc-run").onclick = async () => {
    if (!appState.picked || !requireApiAccess()) return;
    const from = Math.max(1, parseInt($("#mc-from").value, 10) || 1);
    const to = Math.min(appState.picked.pages, Math.max(from, parseInt($("#mc-to").value, 10) || appState.picked.pages));
    ctx.setRangeSelection(from, to);
    const targetNums = Array.from({ length: to - from + 1 }, (_, i) => from + i);
    const opts = { lang: $("#mc-lang").value, depth: $("#mc-depth").value, notes: ($("#mc-notes").value || "").trim(), role: $("#mc-model")?.value || "gemini" };

    const ac = createToolAbortController();
    $("#mc-run").disabled = true;
    setStage("#view-mc", "loading");
    const loader = mountStudioLoader($("#mc-loader-mount"), {
      worldKey: "mc",
      title: `جاري تحضير شرح السلايدات (${from}–${to})…`,
      milestones: ["قراءة السلايدات", "بناء سلّم التأسيس", "تجهيز بطاقات الشرح"],
      onCancel: () => ac.abort()
    });

    try {
      const allSlides = await ensureSlidesReadyForTools(targetNums, msg => { $("#mc-status").textContent = msg; loader?.update({ status: msg }); }, { onlyMissingText: true });
      const slice = allSlides.slice(from - 1, to);
      if (!slice.some(s => (s.text || "").trim().length >= 8 || s.hasDiagram)) throw new Error("تعذّر قراءة نصوص السلايدات المختارة — اتأكد من وضوح الملف.");
      const bookData = await generateMasterClassBook({
        slice, from, to,
        title: appState.picked.title || appState.picked.name.replace(/\.(pdf|pptx)$/i, ""),
        opts, settings: ctx.getSettings(), signal: ac.signal,
        onProgress: ({ pct, status }) => {
          if (typeof pct === "number") $("#mc-bar").style.width = `${pct}%`;
          if (status) $("#mc-status").textContent = status;
          loader?.update({ pct, status });
        }
      });
      if (appState.picked.job) {
        appState.picked.job.mcParts = appState.picked.job.mcParts || {};
        appState.picked.job.mcParts[`${from}-${to}`] = bookData;
        appState.picked.job.mcData = bookData;
        await store.saveJob(appState.picked.job, true);
        $("#mc-saved-pill").hidden = false;
      }
      loader?.stop();
      await ctx.syncAllRangeUIs();
      await displayMasterClassBook(bookData);
    } catch (e) {
      loader?.stop();
      setStage("#view-mc", "setup");
      if (e.code !== "aborted" && e.name !== "AbortError") toast(e.message || "تعذّر توليد الشرح", "err");
    } finally {
      $("#mc-run").disabled = false;
    }
  };

  return { displayMasterClassBook, renderMcBook, closeDeck: () => reader.closeMcDeck() };
}
