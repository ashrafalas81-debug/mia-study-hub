// ==================== MASTER CLASS — CALM MOBILE-FIRST EDITORIAL READER (FUSION v15 + MY EXAM PRO v49) ====================
import { $, el, toast, safeLS } from "../../core/dom-utils.js";
import { escapeHtml, bidiHtml } from "../../core/text-bidi.js";
import { makeSpkBtn } from "../../core/speech.js";
import { safeTriggerPrint, exportFlowBlocksToDirectPdf } from "../../core/pdf-exporter.js";
import { store, openJobPdfDoc } from "../../core/storage.js";
import { requireApiAccess, PROVIDERS } from "../../core/ai-client.js";
import { ensureSlidesReadyForTools, getSlideImageUrl } from "../../core/vision-ocr.js";
import { setStage, mountStudioLoader } from "../../core/studio-ui.js";
import { appState, createToolAbortController } from "../../state.js";
import { generateFoundationChain, generateMasterClassBook } from "./engine.js";

const PREF_THEME = "mia-mc-theme";
const PREF_SIZE = "mia-mc-size";
const PREF_SHOW_SLIDE = "mia-mc-show-slide";

const SVG = {
  layers: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>`,
  bulb: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/></svg>`,
  arrowRight: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>`,
  arrowLeft: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>`,
  msg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`,
  note: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>`,
  check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
  zoomIn: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>`,
  close: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
  chevDown: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>`,
  bolt: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,
  pdf: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>`,
  sliders: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/></svg>`,
  mic: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>`,
  sparkles: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9L12 3z"/><path d="M19 16l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8.8-2z"/></svg>`
};

function ico(name, cls = "mc-ico") {
  return el("span", { class: cls, "aria-hidden": "true", html: SVG[name] || "" });
}

function getGroupCount(total) {
  if (total <= 14) return Math.min(2, Math.max(1, total));
  if (total <= 24) return 3;
  if (total <= 38) return 4;
  return 5;
}

function buildGroups(concepts) {
  const n = concepts.length;
  if (!n) return [];
  const gCount = getGroupCount(n);
  const base = Math.floor(n / gCount);
  const rem = n % gCount;
  const groups = [];
  let cursor = 0;
  for (let i = 0; i < gCount; i++) {
    const size = base + (i < rem ? 1 : 0);
    const items = concepts.slice(cursor, cursor + size).map((c, j) => ({ c, globalIdx: cursor + j }));
    const slides = items.flatMap(it => it.c.source_slides || []).map(Number).filter(Boolean);
    groups.push({
      title: `الجزء ${i + 1}`,
      items,
      minS: slides.length ? Math.min(...slides) : 1,
      maxS: slides.length ? Math.max(...slides) : 1
    });
    cursor += size;
  }
  return groups;
}

function cleanDisplayText(s) {
  return String(s ?? "")
    .replace(/⬅️|⬅/g, "←")
    .replace(/➡️|➡/g, "→")
    .replace(/⬇️|⬇/g, "")
    .replace(/\bfamous distractor\b/gi, "إجابة مضللة مشهورة")
    .trim();
}

function cleanPrintText(s) {
  return String(s ?? "")
    .replace(/⬅️|⬅/g, "←")
    .replace(/➡️|➡/g, "→")
    .replace(/⬇️|⬇/g, "")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/\bfamous distractor\b/gi, "إجابة مضللة مشهورة")
    .replace(/\s{2,}/g, " ")
    .trim();
}

// Wraps English terms with <bdi class="en-inline" dir="ltr" lang="en"> for the global word-lookup popover!
function formatMcProseHtml(raw) {
  const cleaned = cleanDisplayText(raw);
  const terms = [];
  const tok = cleaned.replace(/`([^`]+)`/g, (_, inner) => {
    const t = inner.trim();
    if (!t) return "";
    const id = terms.length;
    terms.push(`<bdi class="en-inline" dir="ltr" lang="en" data-speak="${escapeHtml(t)}">${escapeHtml(t)}</bdi>`);
    return `\uE000MT${id}\uE001`;
  }).replace(/`/g, "");
  const bolded = tok.replace(/\*\*([^*]+)\*\*/g, (_, inner) => `<strong>${inner}</strong>`);
  const html = bolded.split(/(<strong>|<\/strong>)/g).map(seg => {
    if (seg === "<strong>" || seg === "</strong>") return seg;
    return bidiHtml(seg).replace(/<bdi dir="ltr" lang="en">([^<]+)<\/bdi>/g, (_, en) => {
      const tr = en.trim();
      if (/^[A-Za-z][A-Za-z0-9\-\/\s]{1,42}$/.test(tr)) {
        return `<bdi class="en-inline" dir="ltr" lang="en" data-speak="${escapeHtml(tr)}">${escapeHtml(tr)}</bdi>`;
      }
      return `<bdi dir="ltr" lang="en">${escapeHtml(en)}</bdi>`;
    });
  }).join("");
  return html
    .replace(/\uE000MT(\d+)\uE001/g, (_, id) => terms[Number(id)] || "")
    .replace(/[\uE000\uE001]/g, "");
}

function renderMcProseBlocks(rawText) {
  const wrap = el("div", { class: "ar-explain" });
  const lines = String(rawText || "").split(/\r?\n+/).map(l => l.trim()).filter(Boolean);
  if (!lines.length) return wrap;
  const bullets = [];
  const flush = () => {
    if (!bullets.length) return;
    const ul = el("ul", { class: "ar-explain-list" });
    bullets.forEach(b => ul.append(el("li", { html: formatMcProseHtml(b) })));
    wrap.append(ul);
    bullets.length = 0;
  };
  for (const line of lines) {
    if (/^[-*•]\s+/.test(line)) bullets.push(line.replace(/^[-*•]\s+/, ""));
    else { flush(); wrap.append(el("p", { html: formatMcProseHtml(line) })); }
  }
  flush();
  return wrap;
}

// Enriched lecture context (outline + previous slide + next slide) mirroring My Exam Pro v49
function buildEnrichedAskContext(bookData, concept, activeSlideNum) {
  const allConcepts = bookData?.concepts || [];
  const outline = allConcepts.slice(0, 36).map(x => `S${(x.source_slides || [0])[0]}: ${x.title_ar || ""}`).join(" | ");
  const slides = appState.picked?.slides || [];
  const findSl = n => slides.find(s => Number(s.n) === Number(n));
  const curSl = findSl(activeSlideNum);
  const prevSl = activeSlideNum > 1 ? findSl(activeSlideNum - 1) : null;
  const nextSl = findSl(activeSlideNum + 1);
  const parts = [];
  if (outline) parts.push(`LECTURE OUTLINE (${bookData?.title || ""}): ${outline}`);
  if (prevSl?.text) parts.push(`PREVIOUS SLIDE (Slide ${prevSl.n}): ${prevSl.text.slice(0, 500)}`);
  if (curSl?.text) parts.push(`CURRENT SLIDE (Slide ${curSl.n}): ${curSl.text.slice(0, 700)}`);
  else if (concept?.intuition_ar) parts.push(`CURRENT CONCEPT: ${concept.intuition_ar.slice(0, 500)}`);
  if (nextSl?.text) parts.push(`NEXT SLIDE (Slide ${nextSl.n}): ${nextSl.text.slice(0, 500)}`);
  return parts.join("\n");
}

export function initMasterClassTool(ctx) {
  let CURRENT_MC_DATA = null;
  let MC_GROUPS = [];
  let MC_ACTIVE_GROUP = -1; // -1 = list, -2 = foundation, >=0 = group deck
  let MC_DECK_POS = 0;
  let MC_PDF_DOC = null;
  let MC_PDF_JOB_ID = null;
  const SLIDE_IMG_CACHE = new Map();
  let NOTE_SAVE_TIMER = null;
  let LAST_DIAG_MAP = new Map();

  // Active Voice-to-Notes dictation state (always stopped on card change / close)
  let noteRec = null;
  let noteRecActive = false;
  let noteRecTimer = null;
  let noteRecStartTs = 0;
  let noteRecCleanup = null;

  function stopNoteDictation() {
    noteRecActive = false;
    if (noteRecTimer) { clearInterval(noteRecTimer); noteRecTimer = null; }
    if (noteRec) {
      try { noteRec.onend = null; noteRec.stop(); } catch {}
      noteRec = null;
    }
    if (typeof noteRecCleanup === "function") {
      try { noteRecCleanup(); } catch {}
      noteRecCleanup = null;
    }
  }

  // Reading comfort preferences (persisted in localStorage)
  let mcTheme = safeLS.get(PREF_THEME) || "ivory";
  if (!["ivory", "sage", "slate"].includes(mcTheme)) mcTheme = "ivory";
  let mcSize = safeLS.get(PREF_SIZE) || "17.5px";
  if (!["16px", "17.5px", "19.5px"].includes(mcSize)) mcSize = "17.5px";
  let mcShowSlide = safeLS.get(PREF_SHOW_SLIDE) !== "0";

  // Persistent overlays
  const deckOverlay = el("div", { id: "mc-fs-deck", class: "mc-fs-deck no-print", hidden: true });
  const jumpModal = el("div", { id: "mc-jump-modal", class: "mc-jump-modal no-print", hidden: true });
  const aaPopover = el("div", { id: "mc-aa-pop", class: "mc-aa-pop no-print", hidden: true });
  const lightbox = el("div", { id: "mc-lightbox", class: "mc-lightbox no-print", hidden: true });
  document.body.append(deckOverlay, jumpModal, aaPopover, lightbox);

  function applyReaderPrefs() {
    deckOverlay.setAttribute("data-mc-theme", mcTheme);
    deckOverlay.style.setProperty("--mc-font-size", mcSize);
    deckOverlay.classList.toggle("hide-slides", !mcShowSlide);
  }
  applyReaderPrefs();

  // ==================== PINCH-TO-ZOOM LIGHTBOX ====================
  let lbScale = 1, lbTx = 0, lbTy = 0, lbImg = null, lbPill = null;
  let lbDrag = false, lbX0 = 0, lbY0 = 0, lbPinchD = 0, lbPinchS = 1, lbLastTap = 0;

  const setLbT = () => {
    if (lbImg) lbImg.style.transform = `translate3d(${lbTx}px,${lbTy}px,0) scale(${lbScale})`;
    if (lbPill) lbPill.textContent = `${Math.round(lbScale * 100)}%`;
  };
  const resetLb = () => { lbScale = 1; lbTx = 0; lbTy = 0; setLbT(); };
  const closeLb = () => { lightbox.hidden = true; lightbox.innerHTML = ""; lbImg = null; lbPill = null; };

  function openLightbox(src, title) {
    if (!src) return;
    lightbox.innerHTML = "";
    lbPill = el("span", { class: "mc-lb-pill", text: "100%" });
    const stage = el("div", { class: "mc-lb-stage" });
    lbImg = el("img", { src, alt: title || "Slide", draggable: "false" });
    stage.append(lbImg);

    const bar = el("div", { class: "mc-lb-bar" },
      el("span", { class: "mc-lb-title", text: title || "عرض السلايد" }),
      el("div", { class: "mc-lb-controls" },
        el("button", { type: "button", class: "mc-lb-btn", text: "−", onclick: () => { lbScale = Math.max(0.75, lbScale - 0.4); if (lbScale <= 1) { lbTx = 0; lbTy = 0; } setLbT(); } }),
        lbPill,
        el("button", { type: "button", class: "mc-lb-btn", text: "+", onclick: () => { lbScale = Math.min(4.5, lbScale + 0.4); setLbT(); } }),
        el("button", { type: "button", class: "mc-lb-btn", text: "1:1", onclick: resetLb }),
        el("button", { type: "button", class: "mc-lb-btn close", onclick: closeLb }, ico("close"))
      )
    );

    stage.addEventListener("wheel", e => {
      e.preventDefault();
      lbScale = Math.max(0.75, Math.min(4.5, lbScale + (e.deltaY < 0 ? 0.25 : -0.25)));
      if (lbScale <= 1) { lbTx = 0; lbTy = 0; }
      setLbT();
    }, { passive: false });
    stage.addEventListener("pointerdown", e => {
      if (lbScale > 1 && e.isPrimary) { lbDrag = true; lbX0 = e.clientX - lbTx; lbY0 = e.clientY - lbTy; stage.setPointerCapture?.(e.pointerId); }
    });
    stage.addEventListener("pointermove", e => { if (lbDrag) { lbTx = e.clientX - lbX0; lbTy = e.clientY - lbY0; setLbT(); } });
    stage.addEventListener("pointerup", () => { lbDrag = false; });
    stage.addEventListener("dblclick", () => { if (lbScale > 1.1) resetLb(); else { lbScale = 2.2; setLbT(); } });
    stage.addEventListener("touchstart", e => {
      if (e.touches.length === 2) {
        lbDrag = false;
        lbPinchD = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
        lbPinchS = lbScale;
      } else if (e.touches.length === 1) {
        const now = Date.now();
        if (now - lbLastTap < 280) { if (lbScale > 1.1) resetLb(); else { lbScale = 2.2; setLbT(); } }
        lbLastTap = now;
      }
    }, { passive: true });
    stage.addEventListener("touchmove", e => {
      if (e.touches.length === 2 && lbPinchD > 0) {
        e.preventDefault();
        const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
        lbScale = Math.max(0.75, Math.min(4.5, lbPinchS * (d / lbPinchD)));
        if (lbScale <= 1) { lbTx = 0; lbTy = 0; }
        setLbT();
      }
    }, { passive: false });
    stage.addEventListener("touchend", () => { lbPinchD = 0; }, { passive: true });

    lightbox.append(bar, stage);
    lightbox.hidden = false;
    resetLb();
  }

  // ==================== LAZY PERSISTENT PDF HANDLE & SLIDE CACHE ====================
  async function ensureMcPdfDoc() {
    const job = appState.picked?.job;
    if (!job || appState.picked?.fileKind !== "pdf") return null;
    if (MC_PDF_DOC && MC_PDF_JOB_ID === job.id) return MC_PDF_DOC;
    if (MC_PDF_DOC) { try { await MC_PDF_DOC.destroy(); } catch {} MC_PDF_DOC = null; }
    try { MC_PDF_DOC = await openJobPdfDoc(job.id); MC_PDF_JOB_ID = job.id; } catch { MC_PDF_DOC = null; }
    return MC_PDF_DOC;
  }

  async function loadSlideImg(slideNum) {
    const job = appState.picked?.job;
    if (!job || !slideNum) return null;
    const key = `${job.id}:${slideNum}`;
    if (SLIDE_IMG_CACHE.has(key)) return SLIDE_IMG_CACHE.get(key);
    const doc = await ensureMcPdfDoc();
    try {
      const url = await getSlideImageUrl(job.id, Number(slideNum), doc);
      if (url) SLIDE_IMG_CACHE.set(key, url);
      return url || null;
    } catch { return null; }
  }

  function prefetchSlides(nums = []) {
    for (const sn of nums) if (sn) loadSlideImg(sn).catch(() => {});
  }

  // Setup style pills
  for (const pill of document.querySelectorAll("#mc-style-pills .mc-style-pill")) {
    pill.onclick = () => {
      document.querySelectorAll("#mc-style-pills .mc-style-pill").forEach(b => b.classList.remove("active"));
      pill.classList.add("active");
      $("#mc-depth").value = pill.dataset.depth;
    };
  }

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
    if (isPdf && $("#mc-preview-wrap")) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }
  if ($("#mc-tab-interactive")) $("#mc-tab-interactive").onclick = () => switchMcDisplayMode("interactive");
  if ($("#mc-tab-pdf")) $("#mc-tab-pdf").onclick = () => switchMcDisplayMode("pdf");
  if ($("#mc-edit-setup")) $("#mc-edit-setup").onclick = () => { closeMcDeck(); setStage("#view-mc", "setup"); };
  if ($("#mc-open-saved-btn")) {
    $("#mc-open-saved-btn").onclick = async () => {
      const partKey = `${appState.range.from}-${appState.range.to}`;
      const saved = appState.picked?.job?.mcParts?.[partKey] || CURRENT_MC_DATA || appState.picked?.job?.mcData;
      if (saved?.concepts?.length) await displayMasterClassBook(saved);
    };
  }

  function persistBook(data) {
    if (!appState.picked?.job) return;
    appState.picked.job.mcData = data;
    const pk = `${data.from}-${data.to}`;
    if (appState.picked.job.mcParts?.[pk]) appState.picked.job.mcParts[pk] = data;
    return store.saveJob(appState.picked.job, true);
  }

  // ==================== SCIENTIFIC SEQUENTIAL FOUNDATION CHAIN ====================
  function renderFoundationChainDom(plan, { withAudio = true, forPdf = false } = {}) {
    const chain = Array.isArray(plan?.foundation_chain)
      ? plan.foundation_chain.filter(r => r && (r.term_en || r.def_en || r.meaning_ar || r.in_body_ar))
      : [];
    if (!chain.length) return null;

    const specLabel = plan?.specialty_ar || "تأسيس المحاضرة";
    const fmt = s => forPdf ? bidiHtml(cleanPrintText(s)) : formatMcProseHtml(s);
    const list = el("div", { class: "mc-found-list" });

    chain.forEach((row, idx) => {
      const stepColorCls = `mc-fstep-${idx % 6}`;
      const defEn = String(row.def_en || "").trim();
      const meaningAr = String(row.meaning_ar || row.in_body_ar || row.term_ar || "").trim();
      const legacySubAr = row.meaning_ar ? "" : String(row.term_ar || "").trim();
      const leadsToAr = String(row.leads_to_ar || row.link_next_ar || "").trim();

      const headLeft = el("div", { class: "mc-fcard-term-wrap" },
        el("span", { class: `mc-fstep-badge ${stepColorCls}`, text: String(idx + 1) }),
        el("span", { class: "mc-fterm-en", dir: "ltr", text: row.term_en || "" })
      );
      const head = el("div", { class: "mc-fcard-head" },
        headLeft,
        withAudio && row.term_en ? makeSpkBtn(row.term_en, "اسمع النطق") : null
      );

      const cardKids = [head];
      if (legacySubAr && legacySubAr !== meaningAr) {
        cardKids.push(el("div", { class: "mc-fterm-ar", html: fmt(legacySubAr) }));
      }
      if (defEn) {
        cardKids.push(el("div", { class: "mc-fcard-def-en", dir: "ltr", text: defEn }));
      }
      if (meaningAr) {
        cardKids.push(el("div", { class: "mc-fcard-ar", html: fmt(meaningAr) }));
      }
      if (leadsToAr) {
        cardKids.push(el("div", { class: "mc-fcard-link" },
          el("span", { class: "mc-fcard-arrow", text: "←" }),
          el("span", { html: fmt(leadsToAr) })
        ));
      }

      list.append(el("div", { class: "mc-fcard" }, ...cardKids));
    });

    return el("div", { class: "mc-found-wrap" },
      el("div", { class: "mc-found-banner" },
        el("h3", { text: "سلّم التأسيس العلمي المتسلسل" }),
        el("span", { text: specLabel }),
        el("p", { class: "mc-found-sub", text: `${chain.length} مصطلحات مرتّبة بالتسلسل المنطقي من الأساس إلى الأعمق` })
      ),
      list
    );
  }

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
        if (MC_ACTIVE_GROUP === -2) openFoundationReader(bookData);
        toast("✓ تم إضافة سلّم التأسيس");
      }
    } catch (e) {
      toast("تعذّر توليد جدول التأسيس: " + e.message, "warn");
      btnEl.disabled = false;
      btnEl.textContent = origTxt;
    }
  }

  function itemToText(x) {
    if (typeof x === "string") return x;
    if (!x || typeof x !== "object") return String(x ?? "");
    const h = x.head || x.title || x.name || x.label || x.step || x.en || "";
    const d = x.body || x.text || x.desc || x.description || x.details || x.ar || "";
    return (h && d) ? `${h}: ${d}` : (h || d || Object.values(x).filter(v => typeof v === "string").join(" — "));
  }
  const cleanNum = s => String(s || "").replace(/^\s*\d+\s*[\.\)\-–:]\s*/, "").trim();

  function renderVisualBlockDom(b, { forPdf = false } = {}) {
    if (!b) return null;
    const fmt = s => forPdf ? bidiHtml(cleanPrintText(s)) : formatMcProseHtml(s);
    const arrItems = b.items || b.cards || b.points || b.bullets || b.list || [];
    if (b.type === "comparison") {
      const lp = (b.left_points || b.left || []).slice(0, 5);
      const rp = (b.right_points || b.right || []).slice(0, 5);
      if (!lp.length && !rp.length) return null;
      return el("div", { class: "mc-card" },
        b.title ? el("div", { class: "mc-card-title", html: fmt(b.title) }) : null,
        el("div", { class: "mc-comp-grid" },
          el("div", { class: "mc-comp-box a" }, el("h5", { html: fmt(b.left_title || "النوع الأول") }), el("ul", {}, ...lp.map(pt => el("li", { html: fmt(itemToText(pt)) })))),
          el("div", { class: "mc-comp-box b" }, el("h5", { html: fmt(b.right_title || "النوع الثاني") }), el("ul", {}, ...rp.map(pt => el("li", { html: fmt(itemToText(pt)) }))))
        )
      );
    }
    if (b.type === "sequence") {
      const steps = (b.steps || arrItems).slice(0, 6);
      if (!steps.length) return null;
      return el("div", { class: "mc-card" },
        b.title ? el("div", { class: "mc-card-title", html: fmt(b.title) }) : null,
        el("div", { class: "mc-seq" }, ...steps.map((st, idx) =>
          el("div", { class: "mc-seq-row" }, el("span", { class: "mc-seq-num", text: String(idx + 1) }), el("div", { html: fmt(cleanNum(itemToText(st))) }))
        ))
      );
    }
    if (b.type === "cards" || (b.type === "list" && arrItems.length)) {
      if (!arrItems.length) return null;
      return el("div", { class: "mc-card" },
        b.title ? el("div", { class: "mc-card-title", html: fmt(b.title) }) : null,
        el("div", { class: "mc-mini-grid" }, ...arrItems.slice(0, 6).map((it, idx) => {
          const mh = typeof it === "string" ? "" : (it.head || it.title || it.name || it.label || it.en || "");
          const mb = typeof it === "string" ? it : (it.body || it.text || it.desc || it.description || it.details || it.ar || "");
          return el("div", { class: "mc-mini-card" + (idx % 2 === 1 ? " purple" : "") },
            mh ? el("div", { class: "mh", html: fmt(mh) }) : null,
            el("div", { class: "mb", html: fmt(mb || itemToText(it)) })
          );
        }))
      );
    }
    return null;
  }

  // ==================== CLEAN VERTICAL GROUPS LIST (ZERO STACKED CHROME) ====================
  function renderGroupsList(data) {
    hideLegacyMcChrome();
    const stage = $("#mc-interactive-stage");
    stage.innerHTML = "";
    MC_GROUPS = buildGroups(data.concepts || []);
    const masteredSet = new Set(data.masteredIds || []);
    const totalAll = (data.concepts || []).length;
    const totalDone = (data.concepts || []).filter((c, i) => masteredSet.has(c.concept_id || `c_${i}`)).length;

    const vlist = el("div", { class: "mc-vlist" });

    // Single compact header row
    vlist.append(el("div", { class: "mc-vhead" },
      el("div", { class: "mc-vhead-info" },
        el("h2", { text: data.plan?.cover_title_ar || data.title || "اشرح لي" }),
        el("span", { text: `سلايد ${data.from}–${data.to} · أنجزت ${totalDone} / ${totalAll}` })
      ),
      el("button", {
        type: "button", class: "mc-vghost-btn",
        onclick: () => setStage("#view-mc", "setup")
      }, ico("sliders", "mc-ico sm"), el("span", { text: "جزء آخر" }))
    ));

    // Row 0: Foundation Chain
    const hasFound = Array.isArray(data.plan?.foundation_chain) && data.plan.foundation_chain.length > 0;
    vlist.append(el("div", { class: "group-row foundation", onclick: () => openFoundationReader(data) },
      el("div", { class: "group-row-main" },
        el("b", { text: "سلّم التأسيس المتسلسل" }),
        el("span", { text: hasFound ? `${data.plan.foundation_chain.length} مصطلحات أساسية قبل البداية` : "اضغط لتوليد جدول المصطلحات الأساسية" })
      ),
      el("button", { type: "button", class: "group-row-btn soft" },
        el("span", { text: hasFound ? "افتح" : "توليد" }), ico("arrowLeft", "mc-ico sm")
      )
    ));

    // Rows 1..N: Sequential Parts
    MC_GROUPS.forEach((grp, gIdx) => {
      const doneInGrp = grp.items.filter(it => masteredSet.has(it.c.concept_id || `c_${it.globalIdx}`)).length;
      const isComplete = doneInGrp > 0 && doneInGrp === grp.items.length;
      const sRange = grp.minS === grp.maxS ? `S${grp.minS}` : `S${grp.minS}–S${grp.maxS}`;
      vlist.append(el("div", {
        class: "group-row" + (isComplete ? " done" : ""),
        onclick: () => openGroupReader(gIdx, 0)
      },
        el("div", { class: "group-row-main" },
          el("div", { class: "group-row-title" },
            el("b", { text: grp.title }),
            isComplete
              ? el("span", { class: "group-row-badge done", text: "مكتمل" })
              : (doneInGrp > 0 ? el("span", { class: "group-row-badge", text: `${doneInGrp}/${grp.items.length}` }) : null)
          ),
          el("span", { text: `${grp.items.length} نقطة · شرائح ${sRange}` })
        ),
        el("button", { type: "button", class: "group-row-btn" + (isComplete ? " ghost" : "") },
          el("span", { text: isComplete ? "مراجعة" : "ابدأ الآن" }), ico("arrowLeft", "mc-ico sm")
        )
      ));
    });

    // Bottom compact PDF export row
    vlist.append(el("div", { class: "group-row pdf-row" },
      el("div", { class: "group-row-main" },
        el("b", { text: "ملزمة المراجعة (PDF)" }),
        el("span", { text: "نسخة مرتبة جاهزة للحفظ أو الطباعة" })
      ),
      el("div", { class: "group-row-actions" },
        el("button", {
          type: "button", class: "mc-vghost-btn",
          onclick: e => { e.stopPropagation(); triggerMcPrintPdf(); }
        }, ico("pdf", "mc-ico sm"), el("span", { text: "طباعة نصية" })),
        el("button", {
          type: "button", class: "mc-vpri-btn",
          onclick: e => { e.stopPropagation(); triggerMcDirectPdf(); }
        }, el("span", { text: "تحميل PDF" }))
      )
    ));

    stage.append(vlist);
  }

  // ==================== READING SETTINGS POPOVER (Aa: THEME / FONT SIZE / SLIDE TOGGLE / PDF) ====================
  function closeAaPopover() { aaPopover.hidden = true; aaPopover.innerHTML = ""; }

  function toggleAaPopover(anchorBtn) {
    if (!aaPopover.hidden) { closeAaPopover(); return; }
    aaPopover.innerHTML = "";

    const themeRow = el("div", { class: "mc-aa-row" },
      el("span", { class: "mc-aa-lbl", text: "خلفية القراءة" }),
      el("div", { class: "mc-aa-swatches" },
        ...[
          ["ivory", "كريمي", "#f5f2eb"],
          ["sage", "أخضر", "#eef4f1"],
          ["slate", "أبيض", "#f1f5f9"]
        ].map(([k, lbl, hex]) => el("button", {
          type: "button",
          class: "mc-aa-swatch" + (mcTheme === k ? " on" : ""),
          onclick: () => {
            mcTheme = k; safeLS.set(PREF_THEME, k); applyReaderPrefs();
            closeAaPopover(); toggleAaPopover(anchorBtn);
          }
        }, el("i", { style: `background:${hex};` }), el("span", { text: lbl })))
      )
    );

    const sizeRow = el("div", { class: "mc-aa-row" },
      el("span", { class: "mc-aa-lbl", text: "حجم الخط" }),
      el("div", { class: "mc-aa-sizes" },
        ...[["16px", "عادي"], ["17.5px", "مريح"], ["19.5px", "كبير"]].map(([sz, lbl]) => el("button", {
          type: "button",
          class: "mc-aa-sz" + (mcSize === sz ? " on" : ""),
          text: lbl,
          onclick: () => {
            mcSize = sz; safeLS.set(PREF_SIZE, sz); applyReaderPrefs();
            closeAaPopover(); toggleAaPopover(anchorBtn);
          }
        }))
      )
    );

    const slideToggle = el("label", { class: "mc-aa-check" },
      el("input", {
        type: "checkbox",
        ...(mcShowSlide ? { checked: "checked" } : {}),
        onchange: e => {
          mcShowSlide = e.target.checked;
          safeLS.set(PREF_SHOW_SLIDE, mcShowSlide ? "1" : "0");
          applyReaderPrefs();
        }
      }),
      el("span", { text: "إظهار صورة السلايد الأصلية" })
    );

    const pdfRow = el("div", { class: "mc-aa-pdf-row" },
      el("button", { type: "button", class: "mc-aa-pdf-btn", text: "تحميل PDF", onclick: () => { closeAaPopover(); triggerMcDirectPdf(); } }),
      el("button", { type: "button", class: "mc-aa-pdf-btn ghost", text: "طباعة نصية", onclick: () => { closeAaPopover(); triggerMcPrintPdf(); } })
    );

    aaPopover.append(themeRow, sizeRow, slideToggle, pdfRow);
    const r = anchorBtn.getBoundingClientRect();
    const w = Math.min(280, window.innerWidth - 24);
    aaPopover.style.width = `${w}px`;
    aaPopover.style.top = `${Math.round(r.bottom + 8)}px`;
    aaPopover.style.left = `${Math.max(12, Math.min(window.innerWidth - w - 12, Math.round(r.left)))}px`;
    aaPopover.hidden = false;
  }

  document.addEventListener("click", e => {
    if (!aaPopover.hidden && !e.target.closest("#mc-aa-pop") && !e.target.closest(".fs-aa-btn")) {
      closeAaPopover();
    }
  });

  // ==================== FULLSCREEN CALM READER CONTROLS ====================
  function closeMcDeck() {
    stopNoteDictation();
    clearTimeout(NOTE_SAVE_TIMER);
    MC_ACTIVE_GROUP = -1;
    deckOverlay.hidden = true;
    deckOverlay.innerHTML = "";
    jumpModal.hidden = true;
    closeAaPopover();
    document.body.classList.remove("mc-in-fs-deck");
    if (CURRENT_MC_DATA) renderGroupsList(CURRENT_MC_DATA);
  }

  function openFoundationReader(data) {
    stopNoteDictation();
    MC_ACTIVE_GROUP = -2;
    applyReaderPrefs();
    document.body.classList.add("mc-in-fs-deck");
    deckOverlay.innerHTML = "";

    const aaBtn = el("button", { type: "button", class: "fs-aa-btn", text: "Aa", title: "إعدادات القراءة", onclick: () => toggleAaPopover(aaBtn) });
    const topBar = el("div", { class: "fs-bar" },
      el("div", { class: "fs-bar-inner" },
        el("button", { type: "button", class: "fs-back-btn", onclick: closeMcDeck }, ico("arrowRight", "mc-ico sm"), el("span", { text: "خروج" })),
        el("span", { class: "fs-jump-pill static", text: "سلّم التأسيس" }),
        aaBtn
      )
    );

    const card = el("article", { class: "ccard mc-found-card" });
    if (data.plan?.lecture_story_ar) {
      card.append(el("p", { class: "mc-story-lead", html: formatMcProseHtml(data.plan.lecture_story_ar) }));
    }
    const foundDom = renderFoundationChainDom(data.plan, { withAudio: true });
    if (foundDom) card.append(foundDom);
    else {
      const genBtn = el("button", {
        type: "button", class: "mc-vpri-btn", style: "width:100%;justify-content:center;padding:12px;",
        text: "توليد سلّم التأسيس المتسلسل",
        onclick: () => generateFoundationOnDemand(data, genBtn)
      });
      card.append(genBtn);
    }

    const foot = el("div", { class: "fs-foot" },
      el("div", { class: "fs-foot-inner" },
        el("button", { type: "button", class: "fs-nav-btn", onclick: closeMcDeck }, ico("arrowRight", "mc-ico sm"), el("span", { text: "القائمة" })),
        MC_GROUPS.length
          ? el("button", { type: "button", class: "fs-nav-btn primary", onclick: () => openGroupReader(0, 0) }, el("span", { text: "ابدأ الجزء 1" }), ico("arrowLeft", "mc-ico sm"))
          : el("span")
      )
    );

    deckOverlay.append(topBar, el("div", { class: "fs-body" }, card), foot);
    deckOverlay.hidden = false;
  }

  function openJumpModal(grp) {
    const masteredSet = new Set(CURRENT_MC_DATA?.masteredIds || []);
    const notesMap = CURRENT_MC_DATA?.studentNotes || {};
    jumpModal.innerHTML = "";
    const grid = el("div", { class: "mc-jump-grid" });
    grp.items.forEach((it, idx) => {
      const cid = it.c.concept_id || `c_${it.globalIdx}`;
      const sn = (it.c.source_slides || [])[0] || "";
      const hasNote = Boolean((notesMap[cid] || "").trim());
      grid.append(el("button", {
        type: "button",
        class: "mc-jump-cell" + (idx === MC_DECK_POS ? " cur" : "") + (masteredSet.has(cid) ? " done" : "") + (hasNote ? " has-note" : ""),
        onclick: () => { jumpModal.hidden = true; openGroupReader(MC_ACTIVE_GROUP, idx); }
      }, el("b", { text: String(idx + 1) }), sn ? el("small", { text: `S${sn}` }) : null));
    });
    jumpModal.append(el("div", { class: "mc-jump-sheet" },
      el("div", { class: "mc-jump-hdr" },
        el("b", { text: `انتقال سريع · ${grp.title}` }),
        el("button", { type: "button", class: "mc-jump-close", onclick: () => { jumpModal.hidden = true; } }, ico("close", "mc-ico sm"))
      ),
      grid
    ));
    jumpModal.onclick = e => { if (e.target === jumpModal) jumpModal.hidden = true; };
    jumpModal.hidden = false;
  }

  function openGroupReader(groupIdx, cardPos = 0) {
    if (!CURRENT_MC_DATA || !MC_GROUPS[groupIdx]) return;
    stopNoteDictation();
    MC_ACTIVE_GROUP = groupIdx;
    const grp = MC_GROUPS[groupIdx];
    MC_DECK_POS = Math.max(0, Math.min(grp.items.length - 1, cardPos));
    const entry = grp.items[MC_DECK_POS];
    const c = entry.c;
    const cid = c.concept_id || `c_${entry.globalIdx}`;

    const masteredSet = new Set(CURRENT_MC_DATA.masteredIds || []);
    CURRENT_MC_DATA.studentNotes ||= {};
    const existingNote = CURRENT_MC_DATA.studentNotes[cid] || "";

    const sNums = [...new Set((c.source_slides || []).map(Number).filter(Boolean))].sort((a, b) => a - b);
    let curSlideNum = sNums[0] || CURRENT_MC_DATA.from || 1;
    const slideTag = sNums.length > 1 ? `S${sNums[0]}–S${sNums[sNums.length - 1]}` : `Slide ${curSlideNum}`;

    applyReaderPrefs();
    document.body.classList.add("mc-in-fs-deck");
    deckOverlay.innerHTML = "";
    closeAaPopover();

    // 1 Slim Top Bar (48px)
    const aaBtn = el("button", { type: "button", class: "fs-aa-btn", text: "Aa", title: "خلفية القراءة وحجم الخط", onclick: () => toggleAaPopover(aaBtn) });
    const masterBtn = el("button", {
      type: "button",
      class: "fs-chk-btn" + (masteredSet.has(cid) ? " done" : ""),
      title: "علّم إني فهمتها",
      onclick: () => {
        if (masteredSet.has(cid)) masteredSet.delete(cid); else masteredSet.add(cid);
        const ok = masteredSet.has(cid);
        masterBtn.classList.toggle("done", ok);
        CURRENT_MC_DATA.masteredIds = [...masteredSet];
        persistBook(CURRENT_MC_DATA);
      }
    }, ico("check", "mc-ico sm"));

    const topBar = el("div", { class: "fs-bar" },
      el("div", { class: "fs-bar-inner" },
        el("button", { type: "button", class: "fs-back-btn", onclick: closeMcDeck }, ico("arrowRight", "mc-ico sm"), el("span", { text: "خروج" })),
        el("button", { type: "button", class: "fs-jump-pill", onclick: () => openJumpModal(grp) },
          el("span", { text: `${grp.title} · ${MC_DECK_POS + 1}/${grp.items.length}` }),
          ico("chevDown", "mc-ico sm")
        ),
        el("div", { class: "fs-right-tools" }, aaBtn, masterBtn)
      )
    );

    // Thin 3px Progress Bar
    const pct = Math.round(((MC_DECK_POS + 1) / grp.items.length) * 100);
    const progBar = el("div", { class: "bar" }, el("div", { class: "bar-fill", style: `width:${pct}%;` }));

    // 1 Calm Editorial Card (Lecture Fusion v15 paper styling + My Exam Pro v49 calm hierarchy)
    const lecShort = (CURRENT_MC_DATA.title || "المحاضرة").slice(0, 36);
    const ccard = el("article", { class: "ccard", "data-slide": String(curSlideNum) });

    ccard.append(el("div", { class: "ccard-head" },
      el("span", { class: "ccard-crumb", text: `${lecShort} · ${slideTag}` }),
      c.category ? el("span", { class: "ccard-badge", text: cleanPrintText(c.category) }) : null
    ));
    ccard.append(el("h2", { class: "k-term", html: formatMcProseHtml(c.title_ar || `الفكرة ${MC_DECK_POS + 1}`) }));

    // Split layout (2-col >= 860px, 1-col mobile)
    const layout = el("div", { class: "card-tri-layout has-slide" });

    // Col 1: Original Slide Viewer (for EVERY slide + Pinch-to-Zoom Lightbox)
    const slideLbl = el("span", { text: `Slide ${curSlideNum}` });
    const slideImgWrap = el("div", { class: "live-slide-img-wrap" },
      el("div", { class: "live-slide-loading", text: "جاري تحميل السلايد…" })
    );
    const slideSlot = el("div", { class: "live-slide-slot" },
      el("div", { class: "live-slide-bar" },
        slideLbl,
        el("button", {
          type: "button", class: "live-slide-zoom-btn",
          onclick: () => {
            const im = slideImgWrap.querySelector("img");
            if (im?.src) openLightbox(im.src, `Slide ${curSlideNum} — ${c.title_ar || ""}`);
          }
        }, ico("zoomIn", "mc-ico sm"), el("span", { text: "تكبير" }))
      ),
      slideImgWrap
    );

    const loadIntoSlot = async sn => {
      curSlideNum = sn;
      ccard.setAttribute("data-slide", String(sn));
      slideLbl.textContent = `Slide ${sn}`;
      const url = await loadSlideImg(sn);
      if (curSlideNum !== sn) return;
      slideImgWrap.innerHTML = "";
      if (url) {
        const im = el("img", { src: url, alt: `Slide ${sn}` });
        im.onclick = () => openLightbox(url, `Slide ${sn} — ${c.title_ar || ""}`);
        slideImgWrap.append(im);
      } else {
        slideImgWrap.append(el("div", { class: "live-slide-empty", text: `لا توجد صورة متاحة لـ Slide ${sn}` }));
      }
    };

    if (sNums.length > 1) {
      const tabs = el("div", { class: "live-slide-tabs" });
      sNums.forEach((sn, si) => {
        const b = el("button", {
          type: "button", class: "live-slide-tab" + (si === 0 ? " on" : ""), text: `S${sn}`,
          onclick: () => { tabs.querySelectorAll(".live-slide-tab").forEach(x => x.classList.remove("on")); b.classList.add("on"); loadIntoSlot(sn); }
        });
        tabs.append(b);
      });
      slideSlot.append(tabs);
    }
    loadIntoSlot(curSlideNum);
    prefetchSlides([...sNums.slice(1), ...((grp.items[MC_DECK_POS + 1]?.c?.source_slides || []).map(Number).filter(Boolean))]);

    // Col 2: Calm 3-Layer Reading Column (ZERO quiz boxes!)
    const textCol = el("div", { class: "card-text-col" });

    // Layer 1: Slide Core Points (English) — tappable/selectable for instant translation!
    const enPts = Array.isArray(c.english_bilingual) && c.english_bilingual.length
      ? c.english_bilingual.map(x => x.en).filter(Boolean)
      : (c.english_points || []).map(itemToText).filter(Boolean);
    if (enPts.length) {
      textCol.append(el("div", { class: "slide-en-box", dir: "ltr" },
        el("span", { class: "slide-en-label", text: "Slide Core Points" }),
        el("ul", {}, ...enPts.slice(0, 4).map(pt => el("li", { text: cleanDisplayText(pt) })))
      ));
    }

    // Layer 2: Calm ChatGPT-style Egyptian Arabic Explanation
    const paraBlock = (c.blocks || []).find(b => b.type === "paragraph");
    const intuitionTxt = c.intuition_ar || paraBlock?.text || paraBlock?.content || "";
    if (intuitionTxt) textCol.append(renderMcProseBlocks(intuitionTxt));

    // Structured technical steps (Anatomy Origin/Insertion/Nerve/Action, Physiology pathway, or Biostats formula steps)
    if (Array.isArray(c.steps) && c.steps.length) {
      textCol.append(el("div", { class: "mc-steps-box", dir: "ltr" },
        el("span", { class: "slide-en-label", text: "Key Steps / Breakdown" }),
        el("ol", { class: "mc-steps-list" }, ...c.steps.slice(0, 6).map(st => el("li", { text: cleanDisplayText(st) })))
      ));
    }

    // Optional comparison/sequence block ONLY when present (skip redundant mini-cards clutter!)
    const structBlocks = (c.blocks || []).filter(b => b && (b.type === "comparison" || b.type === "sequence"));
    if (structBlocks[0]) {
      const bDom = renderVisualBlockDom(structBlocks[0], { forPdf: false });
      if (bDom) textCol.append(bDom);
    }

    // Layer 3: Warm "ببساطة" box + optional 1-line exam clue
    if (c.analogy_ar) {
      textCol.append(el("div", { class: "simple-box" },
        el("div", { class: "simple-title" }, ico("bulb", "mc-ico sm"), el("span", { text: "ببساطة" })),
        el("p", { html: formatMcProseHtml(c.analogy_ar) })
      ));
    }
    if (c.exam_focus) {
      textCol.append(el("div", { class: "mc-exam-line" },
        el("span", { class: "mc-exam-pill" }, ico("bolt", "mc-ico sm"), el("span", { text: "نقطة امتحان" })),
        el("div", { class: "mc-exam-body", html: formatMcProseHtml(c.exam_focus) })
      ));
    }

    layout.append(slideSlot, textCol);
    ccard.append(layout);

    // Collapsible Student Notes Drawer (Voice Dictation + Optional Polish + Auto-save to IndexedDB + Included in PDF!)
    const noteStatus = el("span", { class: "mc-note-status", text: existingNote.trim() ? "محفوظة ✓" : "" });
    const noteArea = el("textarea", {
      class: "mc-note-area",
      rows: "3",
      placeholder: "سجّل بصوتك أو اكتب اللي فهمته من السلايد ده أو كلام الدكتور… (بتتحفظ تلقائياً وتنزل معاك في الـ PDF)"
    });
    noteArea.value = existingNote;

    const saveCurrentNote = () => {
      noteStatus.textContent = "جاري الحفظ…";
      clearTimeout(NOTE_SAVE_TIMER);
      NOTE_SAVE_TIMER = setTimeout(async () => {
        CURRENT_MC_DATA.studentNotes ||= {};
        CURRENT_MC_DATA.studentNotes[cid] = noteArea.value;
        await persistBook(CURRENT_MC_DATA);
        noteBtn.classList.toggle("has-note", Boolean(noteArea.value.trim()));
        noteStatus.textContent = noteArea.value.trim() ? "محفوظة ✓" : "";
      }, 420);
    };
    noteArea.addEventListener("input", saveCurrentNote);

    const micLabel = el("span", { text: "سجّل فهمك بصوتك" });
    const micTimerEl = el("span", { class: "mc-note-timer", hidden: true, text: "00:00" });
    const micBtn = el("button", { type: "button", class: "mc-note-mic-btn" },
      el("span", { class: "mc-note-dot", "aria-hidden": "true" }),
      ico("mic", "mc-ico sm"),
      micLabel,
      micTimerEl
    );

    const updateMicTimer = () => {
      if (!noteRecActive) return;
      const sec = Math.max(0, Math.floor((Date.now() - noteRecStartTs) / 1000));
      micTimerEl.textContent = `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
    };

    micBtn.onclick = () => {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) {
        toast("متصفحك لا يدعم الإملاء الصوتي — جرّب Chrome أو Edge أو Safari", "warn");
        return;
      }
      if (noteRecActive) {
        stopNoteDictation();
        saveCurrentNote();
        toast("تم إيقاف التسجيل وحفظ ملاحظتك");
        return;
      }
      stopNoteDictation();
      let accum = noteArea.value.trim() ? noteArea.value.trim() + "\n" : "";
      noteRecActive = true;
      noteRecStartTs = Date.now();
      micBtn.classList.add("recording");
      micLabel.textContent = "إيقاف التسجيل";
      micTimerEl.hidden = false;
      updateMicTimer();
      noteRecTimer = setInterval(updateMicTimer, 500);
      noteRecCleanup = () => {
        micBtn.classList.remove("recording");
        micLabel.textContent = "سجّل فهمك بصوتك";
        micTimerEl.hidden = true;
      };

      const spawn = () => {
        if (!noteRecActive) return;
        const rec = new SR();
        noteRec = rec;
        rec.lang = "ar-EG";
        rec.continuous = true;
        rec.interimResults = true;
        rec.maxAlternatives = 1;
        let sessionFinals = "";
        rec.onresult = e => {
          if (!noteRecActive) return;
          let finals = "", interim = "";
          for (let i = 0; i < e.results.length; i++) {
            const piece = e.results[i][0]?.transcript || "";
            if (e.results[i].isFinal) finals += piece + " ";
            else interim += piece;
          }
          sessionFinals = finals;
          noteArea.value = (accum + sessionFinals + interim).replace(/[ \t]+/g, " ").trimStart();
          noteArea.scrollTop = noteArea.scrollHeight;
          saveCurrentNote();
        };
        rec.onerror = ev => {
          if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
            stopNoteDictation();
            toast("يرجى السماح بصلاحية الميكروفون من المتصفح", "warn");
          }
        };
        rec.onend = () => {
          if (!noteRecActive) return;
          if (sessionFinals.trim()) {
            accum = (accum + sessionFinals).replace(/[ \t]+/g, " ").trim() + " ";
            sessionFinals = "";
          }
          setTimeout(() => {
            if (noteRecActive) {
              try { spawn(); } catch { stopNoteDictation(); }
            }
          }, 120);
        };
        try { rec.start(); } catch { stopNoteDictation(); }
      };
      spawn();
    };

    const polishBtn = el("button", { type: "button", class: "mc-note-polish-btn" },
      ico("sparkles", "mc-ico sm"),
      el("span", { text: "رتّب ملاحظتي" })
    );
    polishBtn.onclick = async () => {
      const raw = noteArea.value.trim();
      if (raw.length < 10) {
        toast("سجّل أو اكتب جملة قصيرة الأول علشان نرتّبها", "warn");
        return;
      }
      if (!requireApiAccess()) return;
      stopNoteDictation();
      polishBtn.disabled = true;
      const origLbl = polishBtn.querySelector("span:last-child");
      if (origLbl) origLbl.textContent = "جاري الترتيب…";
      try {
        const res = await PROVIDERS.openrouter.generate({
          model: "google/gemini-3.5-flash-lite",
          fallbacks: ["google/gemini-3.5-flash-lite", "google/gemini-3.8-flash"],
          costCat: "ask",
          system: "أنت مساعد مذاكرة لطلاب الطب. مهمتك فقط تنظيم وصياغة ملاحظة الطالب الصوتية في نقاط عربية واضحة ومختصرة جداً بدون حذف أي فكرة أو إضافة كلام من عندك. حافظ على المصطلحات الإنجليزية كما هي. أعد النقاط مباشرة بدون مقدمات.",
          text: `ملاحظة الطالب:\n${raw}`,
          maxTokens: 350,
          temperature: 0.2,
          reasoningEffort: "none",
          timeoutMs: 14000
        });
        const organized = String(res.text || "").trim();
        if (organized) {
          noteArea.value = organized;
          CURRENT_MC_DATA.studentNotes ||= {};
          CURRENT_MC_DATA.studentNotes[cid] = organized;
          await persistBook(CURRENT_MC_DATA);
          noteBtn.classList.add("has-note");
          noteStatus.textContent = "محفوظة ✓";
          toast("تم ترتيب ملاحظتك وحفظها");
        }
      } catch (e) {
        toast("تعذّر ترتيب الملاحظة الآن: " + (e.message || ""), "warn");
      } finally {
        polishBtn.disabled = false;
        if (origLbl) origLbl.textContent = "رتّب ملاحظتي";
      }
    };

    const noteDrawer = el("div", { class: "mc-note-drawer", hidden: true },
      el("div", { class: "mc-note-hdr" }, el("b", { text: "ملاحظاتي وفهمي للسلايد" }), noteStatus),
      el("div", { class: "mc-note-tools" }, micBtn, polishBtn),
      noteArea
    );
    ccard.append(noteDrawer);

    // Calm Card Footer — ONLY 2 buttons: [اسأل / بسّطهالي] + [ملاحظاتي]
    const noteBtn = el("button", {
      type: "button",
      class: "card-foot-btn" + (existingNote.trim() ? " has-note" : ""),
      onclick: () => {
        noteDrawer.hidden = !noteDrawer.hidden;
        if (!noteDrawer.hidden) noteArea.focus();
      }
    }, ico("note", "mc-ico sm"), el("span", { text: "ملاحظاتي" }), el("i", { class: "note-dot" }));

    const askBtn = el("button", {
      type: "button",
      class: "card-foot-btn primary",
      onclick: () => ctx.openInlineAsk({
        slideNum: curSlideNum,
        conceptTitle: c.title_ar || `Slide ${curSlideNum}`,
        contextSnippet: buildEnrichedAskContext(CURRENT_MC_DATA, c, curSlideNum),
        prefill: "",
        autoSend: false
      })
    }, ico("msg", "mc-ico sm"), el("span", { text: "اسأل / بسّطهالي" }));

    ccard.append(el("div", { class: "card-foot" }, askBtn, noteBtn));

    const body = el("div", { class: "fs-body" }, ccard);

    // 1 Sticky Glassmorphic Bottom Bar — ONLY 2 buttons: [→ السابق] & [التالي ←]
    const hasPrev = MC_DECK_POS > 0;
    const hasNext = MC_DECK_POS < grp.items.length - 1;
    const hasNextGrp = groupIdx < MC_GROUPS.length - 1;

    const foot = el("div", { class: "fs-foot" },
      el("div", { class: "fs-foot-inner" },
        el("button", {
          type: "button", class: "fs-nav-btn", disabled: !hasPrev,
          onclick: () => { if (hasPrev) openGroupReader(groupIdx, MC_DECK_POS - 1); }
        }, ico("arrowRight", "mc-ico sm"), el("span", { text: "السابق" })),
        hasNext
          ? el("button", {
              type: "button", class: "fs-nav-btn primary",
              onclick: () => openGroupReader(groupIdx, MC_DECK_POS + 1)
            }, el("span", { text: "التالي" }), ico("arrowLeft", "mc-ico sm"))
          : el("button", {
              type: "button", class: "fs-nav-btn primary",
              onclick: () => {
                if (!masteredSet.has(cid)) { masteredSet.add(cid); CURRENT_MC_DATA.masteredIds = [...masteredSet]; persistBook(CURRENT_MC_DATA); }
                if (hasNextGrp) openGroupReader(groupIdx + 1, 0);
                else closeMcDeck();
              }
            }, el("span", { text: hasNextGrp ? `الجزء ${groupIdx + 2}` : "إنهاء" }), ico("arrowLeft", "mc-ico sm"))
      )
    );

    // Deliberate touch swipe
    let sx = 0, sy = 0;
    body.addEventListener("touchstart", e => { if (e.touches.length === 1) { sx = e.touches[0].clientX; sy = e.touches[0].clientY; } }, { passive: true });
    body.addEventListener("touchend", e => {
      if (!e.changedTouches.length) return;
      const dx = e.changedTouches[0].clientX - sx;
      const dy = e.changedTouches[0].clientY - sy;
      if (Math.abs(dx) > 75 && Math.abs(dy) < 50) {
        if (dx > 0 && hasNext) openGroupReader(groupIdx, MC_DECK_POS + 1);
        else if (dx < 0 && hasPrev) openGroupReader(groupIdx, MC_DECK_POS - 1);
      }
    }, { passive: true });

    deckOverlay.append(topBar, progBar, body, foot);
    deckOverlay.hidden = false;
    body.scrollTop = 0;

    // Silent background context-aware term prefetch -> tapping any highlighted word opens in 0ms!
    try {
      const termList = [...ccard.querySelectorAll("bdi.en-inline")]
        .map(n => n.getAttribute("data-speak") || n.textContent || "")
        .filter(Boolean);
      const ctxSnap = `${c.title_ar || ""} — ${enPts.join(" | ")}`.slice(0, 240);
      if (termList.length && typeof window.__miaPrefetchTerms === "function") {
        setTimeout(() => window.__miaPrefetchTerms(termList, CURRENT_MC_DATA?.title || "", ctxSnap), 120);
      }
    } catch {}
  }

  document.addEventListener("keydown", e => {
    if (deckOverlay.hidden || !lightbox.hidden) return;
    if (e.target.matches?.("input, textarea, select")) return;
    if (e.key === "Escape") {
      if (!aaPopover.hidden) { closeAaPopover(); return; }
      if (!jumpModal.hidden) { jumpModal.hidden = true; return; }
      closeMcDeck();
      return;
    }
    if (MC_ACTIVE_GROUP < 0 || !MC_GROUPS[MC_ACTIVE_GROUP]) return;
    const grp = MC_GROUPS[MC_ACTIVE_GROUP];
    if (e.key === "ArrowLeft" && MC_DECK_POS < grp.items.length - 1) openGroupReader(MC_ACTIVE_GROUP, MC_DECK_POS + 1);
    else if (e.key === "ArrowRight" && MC_DECK_POS > 0) openGroupReader(MC_ACTIVE_GROUP, MC_DECK_POS - 1);
  });

  // ==================== FLOW A4 PDF HANDOUT (UNCHANGED QUALITY) ====================
  function resolveMcAnswerIndex(q, cleanOpts) {
    if (typeof q.answer_index === "number" && q.answer_index >= 0 && q.answer_index < cleanOpts.length) return q.answer_index;
    if (q.answer_en) {
      const m = String(q.answer_en).trim().match(/^([A-Da-d])\b/);
      if (m) { const i = "ABCD".indexOf(m[1].toUpperCase()); if (i >= 0 && i < cleanOpts.length) return i; }
      const f = cleanOpts.findIndex(o => String(q.answer_en).toLowerCase().includes(o.toLowerCase().slice(0, 18)));
      if (f >= 0) return f;
    }
    return 0;
  }

  async function renderMcBook(data, diagramUrlMap = new Map()) {
    const flowDoc = el("div", { class: "mc-flow-doc" });
    const subjectEn = (data.plan?.subject_en || data.title || "MASTER CLASS").slice(0, 36).toUpperCase();
    const fmt = s => bidiHtml(cleanPrintText(s));

    flowDoc.append(el("div", { class: "mc-doc-banner" },
      el("div", { class: "mc-doc-eyebrow" },
        el("span", { text: `MIA MASTER CLASS · SLIDES ${data.from}–${data.to}` }),
        el("span", { text: subjectEn })
      ),
      el("h1", { class: "mc-doc-title", html: fmt(data.plan?.cover_title_ar || data.title) }),
      el("p", { class: "mc-doc-sub", html: fmt(data.plan?.lecture_story_ar || "ملزمة مذاكرة منظمة من الصفر.") })
    ));

    const foundPdfDom = renderFoundationChainDom(data.plan, { withAudio: false, forPdf: true });
    if (foundPdfDom) flowDoc.append(foundPdfDom);

    const collectedQuizzes = [];
    (data.concepts || []).forEach((c, cIdx) => {
      const sNums = (c.source_slides || []).length ? c.source_slides : [data.from];
      const slideTag = sNums.length > 2 ? `SLIDES ${sNums[0]}–${sNums[sNums.length - 1]}` : sNums.length === 2 ? `SLIDE ${sNums[0]} & ${sNums[1]}` : `SLIDE ${sNums[0]}`;
      const q0 = (c.clinic_quiz || []).find(q => q?.question_en && Array.isArray(q.options_en) && q.options_en.length >= 2);
      if (q0) collectedQuizzes.push({ ...q0, slideTag, conceptNum: cIdx + 1 });

      flowDoc.append(el("div", { class: "mc-flow-sec-hdr" },
        el("div", { class: "mc-header-left" },
          el("div", { class: "mc-kicker", html: `<b>CONCEPT ${String(cIdx + 1).padStart(2, "0")} · ${escapeHtml(slideTag)}</b>` }),
          el("h2", { class: "mc-title-ar", html: fmt(c.title_ar || `الفكرة ${cIdx + 1}`) })
        ),
        el("div", { class: "mc-cat-pill", text: cleanPrintText(c.category || "CONCEPT") })
      ));

      if (c.intuition_ar || c.analogy_ar) {
        const pCard = el("div", { class: "mc-card" },
          el("div", { class: "mc-card-title", text: "الشرح الفهمي ببساطة" }),
          c.intuition_ar ? el("p", { class: "mc-p", html: fmt(c.intuition_ar) }) : null
        );
        if (c.analogy_ar) pCard.append(el("div", { class: "mc-pdf-analogy", html: `<b>ببساطة:</b> ${fmt(c.analogy_ar)}` }));
        flowDoc.append(pCard);
      }

      const diagSlides = sNums.filter(sn => diagramUrlMap.has(Number(sn))).slice(0, 2);
      if (diagSlides.length) {
        flowDoc.append(el("div", { class: "mc-diag-grid" }, ...diagSlides.map(sn =>
          el("div", { class: "mc-diag-item" },
            el("img", { src: diagramUrlMap.get(Number(sn)), alt: `Slide ${sn}` }),
            el("span", { class: "mc-diag-cap", text: `Figure · Slide ${sn}` })
          )
        )));
      }

      const biPts = Array.isArray(c.english_bilingual) ? c.english_bilingual : [];
      if (biPts.length) {
        flowDoc.append(el("div", { class: "mc-pdf-bi-wrap" },
          el("div", { class: "mc-pdf-bi-hdr" }, el("b", { text: "كلام السلايد بالإنجليزي ومعناه الطبي" }), el("span", { text: slideTag })),
          el("table", { class: "mc-pdf-bi-tbl" }, el("tbody", {}, ...biPts.slice(0, 5).map(pt =>
            el("tr", {}, el("td", { class: "ar-col", html: pt.ar ? fmt(pt.ar) : "—" }), el("td", { class: "en-col", text: pt.en || "" }))
          )))
        ));
      }

      if (Array.isArray(c.steps) && c.steps.length) {
        flowDoc.append(el("div", { class: "mc-card" },
          el("div", { class: "mc-card-title", text: "الخطوات والعناصر الأساسية" }),
          el("div", { class: "mc-seq" }, ...c.steps.slice(0, 6).map((st, idx) =>
            el("div", { class: "mc-seq-row" }, el("span", { class: "mc-seq-num", text: String(idx + 1) }), el("div", { html: fmt(st) }))
          ))
        ));
      }
      for (const b of (c.blocks || []).filter(x => x.type === "comparison" || x.type === "sequence").slice(0, 1)) {
        const bDom = renderVisualBlockDom(b, { forPdf: true });
        if (bDom) flowDoc.append(bDom);
      }
      if (c.exam_focus) {
        flowDoc.append(el("div", { class: "mc-exam-box", html: `<span class="mc-exam-tag">نقطة امتحان</span>${fmt(c.exam_focus)}` }));
      }
      const cid = c.concept_id || `c_${cIdx}`;
      const studentNote = String(data.studentNotes?.[cid] || "").trim();
      if (studentNote) {
        const noteLines = studentNote.split(/\r?\n+/).map(l => l.trim()).filter(Boolean);
        flowDoc.append(el("div", { class: "mc-pdf-student-note" },
          el("div", { class: "mc-pdf-note-hdr", text: "ملاحظتي وفهمي الخاص" }),
          el("div", { class: "mc-pdf-note-body" }, ...noteLines.map(ln => el("p", { html: fmt(ln) })))
        ));
      }
    });

    if (collectedQuizzes.length) {
      flowDoc.append(el("div", { class: "mc-flow-sec-hdr mc-quiz-sec-hdr" },
        el("div", { class: "mc-header-left" },
          el("div", { class: "mc-kicker", html: `<b>QUICK EXAM CHECK · ${collectedQuizzes.length} QUESTIONS</b>` }),
          el("h2", { class: "mc-title-ar", text: "اختبر فهمك لمفاتيح الامتحان" })
        ),
        el("div", { class: "mc-cat-pill", text: `SLIDES ${data.from}–${data.to}` })
      ));
      const ansSummary = [];
      collectedQuizzes.forEach((q, qi) => {
        const qNum = qi + 1;
        const cleanOpts = q.options_en.slice(0, 4).map(o => String(o || "").replace(/^\s*[A-Da-d]\s*[\.\)\-:]\s*/, "").trim());
        const ansIdx = resolveMcAnswerIndex(q, cleanOpts);
        ansSummary.push(`Q${qNum}: ${"ABCD"[ansIdx]} (${cleanOpts[ansIdx] || ""})`);
        flowDoc.append(el("div", { class: "mc-clinic-quiz" },
          el("div", { class: "mc-cq-hdr" }, el("b", { text: `سؤال الفكرة ${q.conceptNum}` }), el("span", { text: q.slideTag })),
          el("div", { class: "mc-cq-item", style: "margin-bottom:0;" },
            el("div", { class: "mc-cq-q", text: `Q${qNum}. ${q.question_en}` }),
            el("div", { class: "mc-cq-opts" }, ...cleanOpts.map((co, oi) => el("div", { html: `<b>${"ABCD"[oi]}.</b> ${escapeHtml(co)}` })))
          )
        ));
      });
      flowDoc.append(el("div", { class: "mc-card mc-ans-key-card" },
        el("div", { class: "mc-cq-key", html: `<b>Answer Key:</b> ${escapeHtml(ansSummary.join("   |   "))}` })
      ));
    }

    return flowDoc;
  }

  async function buildDiagramUrlMapForSlides(slideNums) {
    const map = new Map();
    if (!appState.picked?.job) return map;
    const pagesByN = new Map((appState.picked.analyzedPages || []).map(p => [p.n, p]));
    const diagNums = [...new Set(slideNums.map(Number))].filter(n => {
      const p = pagesByN.get(n);
      return p && (p.hasDiagram || p.slideType === "pure_image");
    });
    for (const sn of diagNums) {
      const u = await loadSlideImg(sn);
      if (u) map.set(sn, u);
    }
    return map;
  }

  async function syncMcPrintBook() {
    if (!CURRENT_MC_DATA) return;
    const flowDoc = await renderMcBook(CURRENT_MC_DATA, LAST_DIAG_MAP);
    const printBook = $("#mc-print-book");
    printBook.innerHTML = "";
    printBook.append(flowDoc.cloneNode(true));
    const stage = $("#mc-preview-stage");
    stage.innerHTML = "";
    stage.append(flowDoc);
  }

  async function displayMasterClassBook(bookData) {
    CURRENT_MC_DATA = bookData;
    setStage("#view-mc", "studio");

    if (MC_PDF_JOB_ID && appState.picked?.job?.id !== MC_PDF_JOB_ID) {
      if (MC_PDF_DOC) { try { await MC_PDF_DOC.destroy(); } catch {} MC_PDF_DOC = null; }
      MC_PDF_JOB_ID = null;
      SLIDE_IMG_CACHE.clear();
    }

    renderGroupsList(bookData);

    const allRefs = (bookData.concepts || []).flatMap(c => c.source_slides || []);
    LAST_DIAG_MAP = await buildDiagramUrlMapForSlides(allRefs);
    await syncMcPrintBook();

    $("#mc-preview-title").textContent = `ملزمة الـ PDF · سلايد ${bookData.from}–${bookData.to}`;
    $("#mc-download").disabled = false;
    if ($("#mc-direct-pdf")) $("#mc-direct-pdf").disabled = false;
    switchMcDisplayMode("interactive");
  }

  async function triggerMcPrintPdf() {
    await syncMcPrintBook();
    safeTriggerPrint({
      bodyClass: "printing-mc",
      styleId: "mc-portrait-page",
      pageCss: "@media print { @page { size: A4 portrait; margin: 12mm; } }",
      statusEl: $("#mc-dl-status"),
      statusMsg: ""
    });
  }

  async function triggerMcDirectPdf() {
    await syncMcPrintBook();
    exportFlowBlocksToDirectPdf({
      blocksSourceEl: $("#mc-print-book .mc-flow-doc") || $("#mc-print-book"),
      footerBrand: `MIA Study · Master Class (${appState.range.from}–${appState.range.to})`,
      fileName: `${appState.picked?.title || "Master_Class"}_${appState.range.from}-${appState.range.to}.pdf`,
      statusEl: $("#mc-dl-status"),
      btnEl: $("#mc-direct-pdf")
    });
  }

  if ($("#mc-cancel")) $("#mc-cancel").onclick = () => { appState.toolAbort?.abort(); };
  if ($("#mc-download")) $("#mc-download").onclick = triggerMcPrintPdf;
  if ($("#mc-preview-dl")) $("#mc-preview-dl").onclick = triggerMcPrintPdf;
  if ($("#mc-direct-pdf")) $("#mc-direct-pdf").onclick = triggerMcDirectPdf;
  if ($("#mc-hide-ans")) {
    $("#mc-hide-ans").onclick = e => {
      const h = $("#mc-preview-stage").classList.toggle("hide-answers");
      e.target.textContent = h ? "إظهار الإجابات" : "إخفاء الإجابات";
    };
  }

  $("#mc-run").onclick = async () => {
    if (!appState.picked) return;
    if (!requireApiAccess()) return;
    const from = Math.max(1, parseInt($("#mc-from").value, 10) || 1);
    const to = Math.min(appState.picked.pages, Math.max(from, parseInt($("#mc-to").value, 10) || appState.picked.pages));
    ctx.setRangeSelection(from, to);
    const targetNums = [];
    for (let n = from; n <= to; n++) targetNums.push(n);

    const mcRole = $("#mc-model")?.value || "gemini";
    const opts = { lang: $("#mc-lang").value, depth: $("#mc-depth").value, notes: ($("#mc-notes").value || "").trim(), role: mcRole };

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
      const allSlides = await ensureSlidesReadyForTools(targetNums, msg => {
        $("#mc-status").textContent = msg;
        loader?.update({ status: msg });
      }, { onlyMissingText: true });
      const slice = allSlides.slice(from - 1, to);
      if (!slice.some(s => (s.text || "").trim().length >= 8 || s.hasDiagram)) {
        throw new Error("تعذّر قراءة نصوص السلايدات المختارة — اتأكد من وضوح الملف.");
      }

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

  return { displayMasterClassBook, renderMcBook };
}
