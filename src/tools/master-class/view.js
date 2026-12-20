// ==================== MASTER CLASS PRO 4.0 — MY EXAM PRO v49 GROUPS + FULLSCREEN FOCUS DECK ====================
import { $, el, toast } from "../../core/dom-utils.js";
import { escapeHtml, bidiHtml } from "../../core/text-bidi.js";
import { makeSpkBtn, speakEn } from "../../core/speech.js";
import { safeTriggerPrint, exportFlowBlocksToDirectPdf } from "../../core/pdf-exporter.js";
import { store, openJobPdfDoc } from "../../core/storage.js";
import { requireApiAccess } from "../../core/ai-client.js";
import { ensureSlidesReadyForTools, getSlideImageUrl } from "../../core/vision-ocr.js";
import { setStage, mountStudioLoader } from "../../core/studio-ui.js";
import { appState, createToolAbortController } from "../../state.js";
import { generateFoundationChain, generateMasterClassBook } from "./engine.js";

// ==================== UNIFIED CRISP SVG ICON SET (1.9px stroke, round caps) ====================
const SVG_ICONS = {
  layers: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>`,
  bolt: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,
  bulb: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/></svg>`,
  arrowRight: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>`,
  arrowLeft: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>`,
  msg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`,
  checkCircle: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>`,
  zoomIn: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>`,
  close: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
  chevronDown: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>`,
  link: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>`,
  sparkles: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9L12 3z"/><path d="M19 16l.8 2 .8.8-2 .8-.8 2-.8-2-2-.8 2-.8.8-2z"/></svg>`
};

function icoSpan(name, cls = "mc-ico") {
  return el("span", { class: cls, "aria-hidden": "true", html: SVG_ICONS[name] || "" });
}

function getGroupCount(totalConcepts) {
  if (totalConcepts <= 14) return Math.min(2, Math.max(1, totalConcepts));
  if (totalConcepts <= 24) return 3;
  if (totalConcepts <= 38) return 4;
  return 5;
}

function buildGroupsFromConcepts(concepts) {
  const n = concepts.length;
  if (!n) return [];
  const gCount = getGroupCount(n);
  const baseSize = Math.floor(n / gCount);
  const rem = n % gCount;
  const groups = [];
  let cursor = 0;
  for (let i = 0; i < gCount; i++) {
    const size = baseSize + (i < rem ? 1 : 0);
    const items = concepts.slice(cursor, cursor + size).map((c, localIdx) => ({ c, globalIdx: cursor + localIdx }));
    const allSlides = items.flatMap(it => it.c.source_slides || []).map(Number).filter(Boolean);
    const minS = allSlides.length ? Math.min(...allSlides) : 1;
    const maxS = allSlides.length ? Math.max(...allSlides) : minS;
    groups.push({
      id: `g_${i + 1}`,
      title: `الجزء ${i + 1}`,
      items,
      minS,
      maxS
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

// Formats Arabic prose with clean clickable <bdi class="en-inline" dir="ltr"> pills for English medical terms
function formatMcProseHtml(raw) {
  const cleaned = cleanDisplayText(raw);
  const medTerms = [];
  const tokenized = cleaned.replace(/`([^`]+)`/g, (_, inner) => {
    const t = inner.trim();
    if (!t) return "";
    const id = medTerms.length;
    medTerms.push(`<bdi class="en-inline" dir="ltr" lang="en" data-speak="${escapeHtml(t)}" title="اضغط لسماع النطق الطبي">${escapeHtml(t)}</bdi>`);
    return `\uE000EN${id}\uE001`;
  });
  const bolded = tokenized.replace(/\*\*([^*]+)\*\*/g, (_, inner) => `<strong>${inner}</strong>`);
  const parts = bolded.split(/(<strong>|<\/strong>)/g);
  const html = parts.map(p => {
    if (p === "<strong>" || p === "</strong>") return p;
    return bidiHtml(p).replace(/<bdi dir="ltr" lang="en">([^<]+)<\/bdi>/g, (_, en) => {
      const trimmed = en.trim();
      if (/^[A-Za-z][A-Za-z0-9\-\/\s]{1,42}$/.test(trimmed)) {
        return `<bdi class="en-inline" dir="ltr" lang="en" data-speak="${escapeHtml(trimmed)}" title="اضغط لسماع النطق الطبي">${escapeHtml(trimmed)}</bdi>`;
      }
      return `<bdi dir="ltr" lang="en">${escapeHtml(en)}</bdi>`;
    });
  }).join("");
  return html.replace(/\uE000EN(\d+)\uE001/g, (_, id) => medTerms[Number(id)] || "");
}

function renderMcProseBlocks(rawText) {
  const wrap = el("div", { class: "ar-explain" });
  const lines = String(rawText || "").split(/\r?\n+/).map(l => l.trim()).filter(Boolean);
  if (!lines.length) return wrap;
  const bullets = [];
  const flushBullets = () => {
    if (!bullets.length) return;
    const ul = el("ul", { class: "ar-explain-list" });
    bullets.forEach(b => ul.append(el("li", { html: formatMcProseHtml(b) })));
    wrap.append(ul);
    bullets.length = 0;
  };
  for (const line of lines) {
    if (/^[-*•]\s+/.test(line)) {
      bullets.push(line.replace(/^[-*•]\s+/, ""));
    } else {
      flushBullets();
      wrap.append(el("p", { html: formatMcProseHtml(line) }));
    }
  }
  flushBullets();
  return wrap;
}

export function initMasterClassTool(ctx) {
  let CURRENT_MC_DATA = null;
  let MC_GROUPS = [];
  let MC_ACTIVE_GROUP_IDX = -1; // -1 = Groups Overview, -2 = Foundation View, >=0 = Group Deck
  let MC_DECK_POS = 0;
  let MC_PDF_DOC = null;
  let MC_PDF_JOB_ID = null;
  const SLIDE_IMG_CACHE = new Map(); // `${jobId}:${slideNum}` -> url

  // Mount persistent overlays once
  const deckOverlay = el("div", { id: "mc-fs-deck", class: "mc-fs-deck no-print", hidden: true });
  const jumpModal = el("div", { id: "mc-jump-modal", class: "mc-jump-modal no-print", hidden: true });
  const lightbox = el("div", { id: "mc-lightbox", class: "mc-lightbox no-print", hidden: true });
  document.body.append(deckOverlay, jumpModal, lightbox);

  // ==================== PINCH-TO-ZOOM LIGHTBOX ====================
  let lbScale = 1, lbTx = 0, lbTy = 0, lbImg = null, lbScalePill = null;
  let lbDragging = false, lbStartX = 0, lbStartY = 0, lbPinchDist = 0, lbPinchStartScale = 1, lbLastTap = 0;

  function applyLbTransform() {
    if (!lbImg) return;
    lbImg.style.transform = `translate3d(${lbTx}px, ${lbTy}px, 0) scale(${lbScale})`;
    if (lbScalePill) lbScalePill.textContent = `${Math.round(lbScale * 100)}%`;
  }
  function resetLb() { lbScale = 1; lbTx = 0; lbTy = 0; applyLbTransform(); }
  function closeLightbox() { lightbox.hidden = true; lightbox.innerHTML = ""; lbImg = null; lbScalePill = null; }

  function openLightbox(src, titleText) {
    if (!src) return;
    lightbox.innerHTML = "";
    lbScale = 1; lbTx = 0; lbTy = 0;
    lbScalePill = el("span", { class: "mc-lb-pill", text: "100%" });
    const stage = el("div", { class: "mc-lb-stage" });
    lbImg = el("img", { src, alt: titleText || "Slide preview", draggable: "false" });
    stage.append(lbImg);

    const bar = el("div", { class: "mc-lb-bar" },
      el("span", { class: "mc-lb-title", text: titleText || "عرض السلايد" }),
      el("div", { class: "mc-lb-controls" },
        el("button", { type: "button", class: "mc-lb-btn", text: "−", title: "تصغير", onclick: () => { lbScale = Math.max(0.75, lbScale - 0.4); if (lbScale <= 1) { lbTx = 0; lbTy = 0; } applyLbTransform(); } }),
        lbScalePill,
        el("button", { type: "button", class: "mc-lb-btn", text: "+", title: "تكبير", onclick: () => { lbScale = Math.min(4.5, lbScale + 0.4); applyLbTransform(); } }),
        el("button", { type: "button", class: "mc-lb-btn", text: "1:1", title: "إعادة ضبط", onclick: resetLb }),
        el("button", { type: "button", class: "mc-lb-btn close", title: "إغلاق", onclick: closeLightbox }, icoSpan("close"))
      )
    );

    stage.addEventListener("wheel", e => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.25 : -0.25;
      lbScale = Math.max(0.75, Math.min(4.5, lbScale + delta));
      if (lbScale <= 1) { lbTx = 0; lbTy = 0; }
      applyLbTransform();
    }, { passive: false });

    stage.addEventListener("pointerdown", e => {
      if (e.target.closest("button")) return;
      if (lbScale > 1 && e.isPrimary) {
        lbDragging = true;
        lbStartX = e.clientX - lbTx;
        lbStartY = e.clientY - lbTy;
        stage.setPointerCapture?.(e.pointerId);
      }
    });
    stage.addEventListener("pointermove", e => {
      if (!lbDragging) return;
      lbTx = e.clientX - lbStartX;
      lbTy = e.clientY - lbStartY;
      applyLbTransform();
    });
    stage.addEventListener("pointerup", () => { lbDragging = false; });
    stage.addEventListener("dblclick", () => {
      if (lbScale > 1.1) resetLb();
      else { lbScale = 2.2; applyLbTransform(); }
    });

    stage.addEventListener("touchstart", e => {
      if (e.touches.length === 2) {
        lbDragging = false;
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        lbPinchDist = Math.hypot(dx, dy);
        lbPinchStartScale = lbScale;
      } else if (e.touches.length === 1) {
        const now = Date.now();
        if (now - lbLastTap < 280) {
          if (lbScale > 1.1) resetLb();
          else { lbScale = 2.2; applyLbTransform(); }
        }
        lbLastTap = now;
      }
    }, { passive: true });
    stage.addEventListener("touchmove", e => {
      if (e.touches.length === 2 && lbPinchDist > 0) {
        e.preventDefault();
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.hypot(dx, dy);
        lbScale = Math.max(0.75, Math.min(4.5, lbPinchStartScale * (dist / lbPinchDist)));
        if (lbScale <= 1) { lbTx = 0; lbTy = 0; }
        applyLbTransform();
      }
    }, { passive: false });
    stage.addEventListener("touchend", () => { lbPinchDist = 0; }, { passive: true });

    lightbox.append(bar, stage);
    lightbox.hidden = false;
    resetLb();
  }

  // ==================== PERSISTENT LAZY PDF HANDLE & ZERO-LAG SLIDE CACHE ====================
  async function ensureMcPdfDoc() {
    const job = appState.picked?.job;
    if (!job || appState.picked?.fileKind !== "pdf") return null;
    if (MC_PDF_DOC && MC_PDF_JOB_ID === job.id) return MC_PDF_DOC;
    if (MC_PDF_DOC) {
      try { await MC_PDF_DOC.destroy(); } catch {}
      MC_PDF_DOC = null;
    }
    try {
      MC_PDF_DOC = await openJobPdfDoc(job.id);
      MC_PDF_JOB_ID = job.id;
    } catch {
      MC_PDF_DOC = null;
    }
    return MC_PDF_DOC;
  }

  async function loadSlideImageCached(slideNum) {
    const job = appState.picked?.job;
    if (!job || !slideNum) return null;
    const key = `${job.id}:${slideNum}`;
    if (SLIDE_IMG_CACHE.has(key)) return SLIDE_IMG_CACHE.get(key);
    const doc = await ensureMcPdfDoc();
    try {
      const url = await getSlideImageUrl(job.id, Number(slideNum), doc);
      if (url) SLIDE_IMG_CACHE.set(key, url);
      return url || null;
    } catch {
      return null;
    }
  }

  function prefetchSlides(slideNums = []) {
    for (const sn of slideNums) {
      if (sn) loadSlideImageCached(sn).catch(() => {});
    }
  }

  // Style pills on Setup card
  for (const pill of document.querySelectorAll("#mc-style-pills .mc-style-pill")) {
    pill.onclick = () => {
      document.querySelectorAll("#mc-style-pills .mc-style-pill").forEach(b => b.classList.remove("active"));
      pill.classList.add("active");
      $("#mc-depth").value = pill.dataset.depth;
    };
  }

  // Top Bar tab wiring (keep existing IDs intact!)
  function switchMcDisplayMode(mode) {
    const isPdf = mode === "pdf";
    $("#mc-tab-interactive")?.classList.toggle("active", !isPdf);
    $("#mc-tab-pdf")?.classList.toggle("active", isPdf);
    $("#mc-preview-wrap").hidden = !isPdf;
    $("#mc-interactive-stage").hidden = isPdf;
    if ($("#mc-deck-dots")) $("#mc-deck-dots").hidden = true;
    if ($("#mc-deck-nav")) $("#mc-deck-nav").hidden = true;
  }
  if ($("#mc-tab-interactive")) $("#mc-tab-interactive").onclick = () => switchMcDisplayMode("interactive");
  if ($("#mc-tab-pdf")) $("#mc-tab-pdf").onclick = () => switchMcDisplayMode("pdf");
  if ($("#mc-toggle-all-cards")) $("#mc-toggle-all-cards").hidden = true; // Groups + Focus Deck replaces noisy "all mode"
  if ($("#mc-edit-setup")) {
    $("#mc-edit-setup").onclick = () => { closeMcDeck(); setStage("#view-mc", "setup"); };
  }
  if ($("#mc-open-saved-btn")) {
    $("#mc-open-saved-btn").onclick = async () => {
      const partKey = `${appState.range.from}-${appState.range.to}`;
      const saved = appState.picked?.job?.mcParts?.[partKey] || CURRENT_MC_DATA || appState.picked?.job?.mcData;
      if (saved?.concepts?.length) await displayMasterClassBook(saved);
    };
  }

  // ==================== FOUNDATION CHAIN TABLE ====================
  function renderFoundationChainDom(plan, { withAudio = true, forPdf = false } = {}) {
    const chain = Array.isArray(plan?.foundation_chain) ? plan.foundation_chain.filter(r => r && (r.term_en || r.in_body_ar)) : [];
    if (!chain.length) return null;

    const specLabel = plan?.specialty_ar || "أساسيات المحاضرة";
    const fmt = s => bidiHtml(forPdf ? cleanPrintText(s) : cleanDisplayText(s));
    const tbody = el("tbody");
    chain.forEach((row, idx) => {
      const stepColorCls = `mc-fstep-${idx % 6}`;
      const termCell = el("td", { style: "width:24%;" },
        el("div", { style: "display:flex;align-items:center;gap:4px;flex-wrap:wrap;" },
          el("span", { class: `mc-fstep-badge ${stepColorCls}`, text: String(idx + 1) }),
          el("span", { class: "mc-fterm-en", text: row.term_en || "" }),
          withAudio && row.term_en ? makeSpkBtn(row.term_en, "اسمع النطق") : null
        ),
        row.term_ar ? el("span", { class: "mc-fterm-ar", html: fmt(row.term_ar) }) : null
      );
      const bodyCell = el("td", { style: "width:42%;", html: fmt(row.in_body_ar || "") });
      const linkCell = el("td", { class: "mc-flink-cell", style: "width:34%;", html: fmt(row.link_next_ar || "") });
      tbody.append(el("tr", {}, termCell, bodyCell, linkCell));
    });

    return el("div", { class: "mc-found-wrap" },
      el("div", { class: "mc-found-banner" },
        el("h3", { text: "سلّم التأسيس المتسلسل قبل المحاضرة" }),
        el("span", { text: specLabel })
      ),
      el("div", { style: "overflow-x:auto;" },
        el("table", { class: "mc-found-tbl" },
          el("thead", {},
            el("tr", {},
              el("th", { text: "المصطلح" }),
              el("th", { text: "معناه ببساطة" }),
              el("th", { text: "علاقته بالمحاضرة" })
            )
          ),
          tbody
        )
      )
    );
  }

  async function generateFoundationOnDemand(bookData, btnEl) {
    if (!requireApiAccess() || !appState.picked) return;
    const origTxt = btnEl.textContent;
    btnEl.disabled = true;
    btnEl.textContent = "بنبني سلّم التأسيس…";
    try {
      const allSlides = await ensureSlidesReadyForTools();
      const slice = allSlides.slice((bookData.from || 1) - 1, bookData.to || allSlides.length);
      const res = await generateFoundationChain({ slice, settings: ctx.getSettings() });
      if (Array.isArray(res?.foundation_chain) && res.foundation_chain.length) {
        bookData.plan = bookData.plan || {};
        bookData.plan.specialty_ar = res.specialty_ar || bookData.plan.specialty_ar;
        bookData.plan.foundation_chain = res.foundation_chain;
        if (appState.picked.job) {
          appState.picked.job.mcData = bookData;
          if (appState.picked.job.mcParts?.[`${bookData.from}-${bookData.to}`]) {
            appState.picked.job.mcParts[`${bookData.from}-${bookData.to}`] = bookData;
          }
          await store.saveJob(appState.picked.job, true);
        }
        renderGroupsOverview(bookData);
        if (MC_ACTIVE_GROUP_IDX === -2) openFoundationScreen(bookData);
        toast("✓ تم إضافة سلّم التأسيس");
      }
    } catch (e) {
      toast("تعذّر توليد جدول التأسيس: " + e.message, "warn");
      btnEl.disabled = false;
      btnEl.textContent = origTxt;
    }
  }

  // ==================== VISUAL ORGANIZER BLOCKS (TABLE / STEPS / CARDS) ====================
  function renderVisualBlockDom(b, itemToText, cleanNum, { forPdf = false } = {}) {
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
    if (b.type === "paragraph") {
      const txt = b.text || b.content || itemToText(arrItems[0]);
      if (!txt) return null;
      return el("div", { class: "mc-card" },
        b.title ? el("div", { class: "mc-card-title", html: fmt(b.title) }) : null,
        el("p", { class: "mc-p", html: fmt(txt) })
      );
    }
    return null;
  }

  function itemToTextHelper(x) {
    if (typeof x === "string") return x;
    if (!x || typeof x !== "object") return String(x ?? "");
    const h = x.head || x.title || x.name || x.label || x.step || x.en || "";
    const d = x.body || x.text || x.desc || x.description || x.details || x.ar || "";
    return (h && d) ? `${h}: ${d}` : (h || d || Object.values(x).filter(v => typeof v === "string").join(" — "));
  }
  const cleanNumHelper = s => String(s || "").replace(/^\s*\d+\s*[\.\)\-–:]\s*/, "").trim();

  function saveMasteredSet(data, masteredSet) {
    data.masteredIds = [...masteredSet];
    if (appState.picked?.job) {
      appState.picked.job.mcData = data;
      const pk = `${data.from}-${data.to}`;
      if (appState.picked.job.mcParts?.[pk]) appState.picked.job.mcParts[pk] = data;
      store.saveJob(appState.picked.job, true);
    }
  }

  // ==================== 2.1 GROUPS OVERVIEW SCREEN ====================
  function renderGroupsOverview(data) {
    const stage = $("#mc-interactive-stage");
    stage.innerHTML = "";
    MC_GROUPS = buildGroupsFromConcepts(data.concepts || []);
    const masteredSet = new Set(data.masteredIds || []);
    const totalDone = (data.concepts || []).filter((c, i) => masteredSet.has(c.concept_id || `c_${i}`)).length;
    const totalAll = (data.concepts || []).length;

    if ($("#mc-deck-counter")) {
      $("#mc-deck-counter").textContent = `${totalDone} / ${totalAll} فكرة متقنة`;
    }

    const headerBanner = el("div", { class: "mc-groups-head" },
      el("div", { class: "mc-groups-title-row" },
        icoSpan("layers", "mc-grp-head-ico"),
        el("div", {},
          el("h3", { text: data.plan?.cover_title_ar || data.title || "اشرح لي المحاضرة" }),
          el("p", { text: `سلايد ${data.from}–${data.to} · ${totalAll} أفكار متسلسلة في ${MC_GROUPS.length} أجزاء` })
        )
      ),
      totalAll > 0 ? el("div", { class: "mc-groups-prog" },
        el("div", { class: "mc-groups-prog-fill", style: `width:${Math.round((totalDone / totalAll) * 100)}%;` })
      ) : null
    );
    stage.append(headerBanner);

    const grid = el("div", { class: "mc-groups-grid" });

    // Card 0: Foundation Chain
    const hasFound = Array.isArray(data.plan?.foundation_chain) && data.plan.foundation_chain.length > 0;
    const foundCard = el("button", {
      type: "button",
      class: "group-card foundation",
      onclick: () => openFoundationScreen(data)
    },
      el("div", { class: "group-card-top" },
        el("span", { class: "group-card-ico" }, icoSpan("layers")),
        el("span", { class: "group-badge foundation", text: hasFound ? `${data.plan.foundation_chain.length} مصطلحات` : "اختياري" })
      ),
      el("b", { class: "group-card-title", text: "سلّم التأسيس المتسلسل" }),
      el("span", { class: "group-card-sub", text: hasFound ? "الأساسيات المرتبة من الأبسط للأعقد قبل ما تبدأ" : "تجهيز جدول المصطلحات الأساسية للمحاضرة" }),
      el("span", { class: "group-card-cta" },
        el("span", { text: hasFound ? "افتح التأسيس" : "توليد التأسيس" }),
        icoSpan("arrowLeft")
      )
    );
    grid.append(foundCard);

    // Sequential Part Cards (الجزء 1..N)
    MC_GROUPS.forEach((grp, gIdx) => {
      const doneInGrp = grp.items.filter(it => masteredSet.has(it.c.concept_id || `c_${it.globalIdx}`)).length;
      const isComplete = doneInGrp > 0 && doneInGrp === grp.items.length;
      const slideTxt = grp.minS === grp.maxS ? `S${grp.minS}` : `S${grp.minS}–S${grp.maxS}`;
      const card = el("button", {
        type: "button",
        class: "group-card" + (isComplete ? " done" : ""),
        onclick: () => openGroupDeck(gIdx, 0)
      },
        el("div", { class: "group-card-top" },
          el("span", { class: "group-card-num", text: String(gIdx + 1) }),
          isComplete
            ? el("span", { class: "group-badge done" }, icoSpan("checkCircle"), el("span", { text: "مكتمل" }))
            : el("span", { class: "group-badge", text: `${doneInGrp} / ${grp.items.length}` })
        ),
        el("b", { class: "group-card-title", text: grp.title }),
        el("span", { class: "group-card-sub", text: `${grp.items.length} أفكار · شرائح ${slideTxt}` }),
        el("span", { class: "group-card-cta" },
          el("span", { text: isComplete ? "مراجعة" : (doneInGrp > 0 ? "كمّل الآن" : "ابدأ الآن") }),
          icoSpan("arrowLeft")
        )
      );
      grid.append(card);
    });

    stage.append(grid);
  }

  // ==================== FULLSCREEN DECK CONTROLS ====================
  function closeMcDeck() {
    MC_ACTIVE_GROUP_IDX = -1;
    deckOverlay.hidden = true;
    deckOverlay.innerHTML = "";
    jumpModal.hidden = true;
    jumpModal.innerHTML = "";
    document.body.classList.remove("mc-in-fs-deck");
    if (CURRENT_MC_DATA) renderGroupsOverview(CURRENT_MC_DATA);
  }

  function openFoundationScreen(data) {
    MC_ACTIVE_GROUP_IDX = -2;
    deckOverlay.innerHTML = "";
    document.body.classList.add("mc-in-fs-deck");

    const topBar = el("div", { class: "fs-bar" },
      el("div", { class: "fs-bar-inner" },
        el("button", { type: "button", class: "fs-back-btn", onclick: closeMcDeck },
          icoSpan("arrowRight"),
          el("span", { text: "رجوع للمجموعات" })
        ),
        el("span", { class: "fs-jump-pill static", text: "سلّم التأسيس المتسلسل" }),
        el("span", { style: "width:1px;" })
      )
    );

    const body = el("div", { class: "fs-body" });
    const inner = el("div", { class: "ccard mc-found-deck-card" });

    const storyTxt = data.plan?.lecture_story_ar || "نمشي في المحاضرة فكرة بفكرة بهدوء ومن الصفر.";
    inner.append(el("div", { class: "mc-story-overview" },
      el("h3", { text: data.plan?.cover_title_ar || data.title || "خريطة المحاضرة" }),
      el("p", { style: "margin:0;font-size:15px;line-height:1.75;color:var(--text);", html: formatMcProseHtml(storyTxt) })
    ));

    const foundDom = renderFoundationChainDom(data.plan, { withAudio: true });
    if (foundDom) {
      inner.append(foundDom);
    } else {
      const genBtn = el("button", {
        type: "button", class: "primary",
        style: "width:100%;margin-top:10px;",
        onclick: () => generateFoundationOnDemand(data, genBtn)
      }, icoSpan("layers"), el("span", { text: "توليد سلّم التأسيس المتسلسل للمحاضرة" }));
      inner.append(genBtn);
    }

    body.append(inner);

    const foot = el("div", { class: "fs-foot" },
      el("div", { class: "fs-foot-inner" },
        el("button", { type: "button", class: "fs-nav-btn", onclick: closeMcDeck },
          icoSpan("arrowRight"), el("span", { text: "المجموعات" })
        ),
        el("span", { class: "fs-foot-pos", text: "البداية" }),
        MC_GROUPS.length
          ? el("button", { type: "button", class: "fs-nav-btn primary", onclick: () => openGroupDeck(0, 0) },
              el("span", { text: "ابدأ الجزء 1" }), icoSpan("arrowLeft")
            )
          : el("span")
      )
    );

    deckOverlay.append(topBar, body, foot);
    deckOverlay.hidden = false;
  }

  function openJumpModal(grp) {
    const masteredSet = new Set(CURRENT_MC_DATA?.masteredIds || []);
    jumpModal.innerHTML = "";
    const grid = el("div", { class: "mc-jump-grid" });
    grp.items.forEach((it, idx) => {
      const cid = it.c.concept_id || `c_${it.globalIdx}`;
      const sn = (it.c.source_slides || [])[0] || "";
      const isCur = idx === MC_DECK_POS;
      const isDone = masteredSet.has(cid);
      grid.append(el("button", {
        type: "button",
        class: "mc-jump-cell" + (isCur ? " cur" : "") + (isDone ? " done" : ""),
        onclick: () => { jumpModal.hidden = true; openGroupDeck(MC_ACTIVE_GROUP_IDX, idx); }
      },
        el("b", { text: String(idx + 1) }),
        sn ? el("small", { text: `S${sn}` }) : null
      ));
    });

    const sheet = el("div", { class: "mc-jump-sheet" },
      el("div", { class: "mc-jump-hdr" },
        el("b", { text: `الانتقال السريع · ${grp.title}` }),
        el("button", { type: "button", class: "mc-jump-close", onclick: () => { jumpModal.hidden = true; } }, icoSpan("close"))
      ),
      grid
    );
    jumpModal.append(sheet);
    jumpModal.onclick = e => { if (e.target === jumpModal) jumpModal.hidden = true; };
    jumpModal.hidden = false;
  }

  // ==================== 2.2 FULLSCREEN 2-COLUMN EDITORIAL CARD DECK ====================
  function openGroupDeck(groupIdx, cardPos = 0) {
    if (!CURRENT_MC_DATA || !MC_GROUPS[groupIdx]) return;
    MC_ACTIVE_GROUP_IDX = groupIdx;
    const grp = MC_GROUPS[groupIdx];
    MC_DECK_POS = Math.max(0, Math.min(grp.items.length - 1, cardPos));
    const entry = grp.items[MC_DECK_POS];
    const c = entry.c;
    const cid = c.concept_id || `c_${entry.globalIdx}`;
    const masteredSet = new Set(CURRENT_MC_DATA.masteredIds || []);
    const isMastered = masteredSet.has(cid);

    const sNums = [...new Set((c.source_slides || []).map(Number).filter(Boolean))].sort((a, b) => a - b);
    const activeSlideNum = sNums[0] || CURRENT_MC_DATA.from || 1;
    const slideTag = sNums.length > 1 ? `S${sNums[0]}–S${sNums[sNums.length - 1]}` : `Slide ${activeSlideNum}`;

    document.body.classList.add("mc-in-fs-deck");
    deckOverlay.innerHTML = "";

    // Top Focus Bar
    const masterBtn = el("button", {
      type: "button",
      class: "fs-master-btn" + (isMastered ? " done" : ""),
      onclick: () => {
        if (masteredSet.has(cid)) masteredSet.delete(cid);
        else masteredSet.add(cid);
        const nowDone = masteredSet.has(cid);
        masterBtn.classList.toggle("done", nowDone);
        masterBtn.innerHTML = "";
        masterBtn.append(icoSpan("checkCircle"), el("span", { text: nowDone ? "فهمتها" : "علّم فهمتها" }));
        saveMasteredSet(CURRENT_MC_DATA, masteredSet);
      }
    }, icoSpan("checkCircle"), el("span", { text: isMastered ? "فهمتها" : "علّم فهمتها" }));

    const topBar = el("div", { class: "fs-bar" },
      el("div", { class: "fs-bar-inner" },
        el("button", { type: "button", class: "fs-back-btn", onclick: closeMcDeck },
          icoSpan("arrowRight"),
          el("span", { text: "رجوع للمجموعات" })
        ),
        el("button", {
          type: "button",
          class: "fs-jump-pill",
          onclick: () => openJumpModal(grp)
        },
          el("span", { text: `${grp.title} · ${MC_DECK_POS + 1} / ${grp.items.length}` }),
          icoSpan("chevronDown", "mc-ico sm")
        ),
        masterBtn
      )
    );

    // Thin Progress Bar
    const pct = Math.round(((MC_DECK_POS + 1) / grp.items.length) * 100);
    const progBar = el("div", { class: "bar" }, el("div", { class: "bar-fill", style: `width:${pct}%;` }));

    // Main Editorial Card (.ccard)
    const lecTitleShort = (CURRENT_MC_DATA.title || "المحاضرة").slice(0, 42);
    const ccard = el("article", { class: "ccard step-enter" });

    ccard.append(el("div", { class: "ccard-head" },
      el("span", { class: "ccard-crumb", text: `${lecTitleShort} · ${slideTag}` }),
      el("span", { class: "ccard-badge", text: c.category || "مهم للامتحان" })
    ));
    ccard.append(el("h2", { class: "ccard-title", html: formatMcProseHtml(c.title_ar || `الفكرة ${MC_DECK_POS + 1}`) }));

    // 2-Column Split Layout (Slide Viewer on Right/Top + Deep Explanation on Left/Bottom)
    const layout = el("div", { class: "card-tri-layout has-slide" });

    // Column 1: Original Slide Viewer (.live-slide-slot) — ALWAYS loaded for EVERY slide!
    let curSlideNum = activeSlideNum;
    const slideLabelEl = el("span", { text: `السلايد الأصلية · Slide ${curSlideNum}` });
    const slideImgBox = el("div", { class: "live-slide-img-wrap" },
      el("div", { class: "live-slide-loading", text: "جاري تحميل السلايد…" })
    );
    const slideSlot = el("div", { class: "live-slide-slot" },
      el("div", { class: "live-slide-bar" },
        slideLabelEl,
        el("button", {
          type: "button",
          class: "live-slide-zoom-btn",
          onclick: () => {
            const img = slideImgBox.querySelector("img");
            if (img?.src) openLightbox(img.src, `Slide ${curSlideNum} — ${c.title_ar || ""}`);
          }
        }, icoSpan("zoomIn", "mc-ico sm"), el("span", { text: "اضغط للتكبير" }))
      ),
      slideImgBox
    );

    const showSlideInSlot = async (sn) => {
      curSlideNum = sn;
      slideLabelEl.textContent = `السلايد الأصلية · Slide ${sn}`;
      const url = await loadSlideImageCached(sn);
      if (curSlideNum !== sn) return;
      slideImgBox.innerHTML = "";
      if (url) {
        const im = el("img", { src: url, alt: `Slide ${sn}` });
        im.onclick = () => openLightbox(url, `Slide ${sn} — ${c.title_ar || ""}`);
        slideImgBox.append(im);
      } else {
        slideImgBox.append(el("div", { class: "live-slide-empty", text: `تعذّر عرض صورة Slide ${sn} — النص مشروح بالكامل بجانبها.` }));
      }
    };

    if (sNums.length > 1) {
      const switchRow = el("div", { class: "live-slide-tabs" });
      sNums.forEach((sn, si) => {
        const tBtn = el("button", {
          type: "button",
          class: "live-slide-tab" + (si === 0 ? " on" : ""),
          text: `S${sn}`,
          onclick: () => {
            switchRow.querySelectorAll(".live-slide-tab").forEach(b => b.classList.remove("on"));
            tBtn.classList.add("on");
            showSlideInSlot(sn);
          }
        });
        switchRow.append(tBtn);
      });
      slideSlot.append(switchRow);
    }
    showSlideInSlot(curSlideNum);

    // Prefetch next slide(s) for 0ms lag!
    const nextItem = grp.items[MC_DECK_POS + 1]?.c;
    const toPrefetch = [...sNums.slice(1), ...((nextItem?.source_slides || []).map(Number).filter(Boolean))];
    prefetchSlides(toPrefetch);

    // Column 2: Deep, Detailed Egyptian Arabic Explanation (NO robotic literal English box clutter!)
    const explainCol = el("div", { class: "mc-explain-col" });
    const paraBlock = (c.blocks || []).find(b => b.type === "paragraph");
    const intuitionTxt = c.intuition_ar || paraBlock?.text || paraBlock?.content || "";
    if (intuitionTxt) {
      explainCol.append(renderMcProseBlocks(intuitionTxt));
    } else if (Array.isArray(c.english_bilingual) && c.english_bilingual.length) {
      explainCol.append(renderMcProseBlocks(c.english_bilingual.map(x => `${x.ar || ""} \`${x.en || ""}\``).join("\n")));
    }

    if (c.analogy_ar) {
      explainCol.append(el("div", { class: "key-line" },
        icoSpan("bulb", "mc-key-ico"),
        el("div", { html: `<b>تشبيه يقرّبها:</b> ${formatMcProseHtml(c.analogy_ar)}` })
      ));
    }

    const structBlocks = (c.blocks || []).filter(b => b && b.type !== "paragraph");
    for (const b of structBlocks.slice(0, 1)) {
      const bDom = renderVisualBlockDom(b, itemToTextHelper, cleanNumHelper, { forPdf: false });
      if (bDom) explainCol.append(bDom);
    }

    if (c.exam_focus) {
      explainCol.append(el("div", { class: "ep-trap-row" },
        icoSpan("bolt", "mc-trap-ico"),
        el("div", { html: `<b>مفتاح الامتحان:</b> ${formatMcProseHtml(c.exam_focus)}` })
      ));
    }

    layout.append(slideSlot, explainCol);
    ccard.append(layout);

    // Click handler for <bdi class="en-inline" data-speak="..."> inside card!
    ccard.addEventListener("click", e => {
      const term = e.target.closest("bdi.en-inline[data-speak]");
      if (term) speakEn(term.getAttribute("data-speak"), e);
    });

    // Card Footer: 3 Quick Action Buttons wired directly to ctx.openInlineAsk
    const cardFoot = el("div", { class: "ccard-actions" },
      el("button", {
        type: "button", class: "ccard-act-btn",
        onclick: () => ctx.openInlineAsk({
          slideNum: curSlideNum,
          conceptTitle: c.title_ar,
          contextSnippet: intuitionTxt,
          prefill: "بسّطلي السلايد ده بمثال سهل من الحياة اليومية",
          autoSend: true
        })
      }, icoSpan("sparkles", "mc-ico sm"), el("span", { text: "بسّطهالي أكتر" })),
      el("button", {
        type: "button", class: "ccard-act-btn",
        onclick: () => ctx.openInlineAsk({
          slideNum: curSlideNum,
          conceptTitle: c.title_ar,
          contextSnippet: intuitionTxt,
          prefill: "اربطلي المعلومة دي بالسلايد اللي قبلها واللي بعدها في المحاضرة",
          autoSend: true
        })
      }, icoSpan("link", "mc-ico sm"), el("span", { text: "اربطها باللي قبلها" })),
      el("button", {
        type: "button", class: "ccard-act-btn primary-soft",
        onclick: () => ctx.openInlineAsk({
          slideNum: curSlideNum,
          conceptTitle: c.title_ar,
          contextSnippet: intuitionTxt,
          prefill: "",
          autoSend: false
        })
      }, icoSpan("msg", "mc-ico sm"), el("span", { text: "اسأل دكتورك" }))
    );
    ccard.append(cardFoot);

    const body = el("div", { class: "fs-body" }, ccard);

    // Sticky Glassmorphic Bottom Navigation Footer (.fs-foot)
    const hasPrev = MC_DECK_POS > 0;
    const hasNext = MC_DECK_POS < grp.items.length - 1;
    const hasNextGrp = groupIdx < MC_GROUPS.length - 1;

    const foot = el("div", { class: "fs-foot" },
      el("div", { class: "fs-foot-inner" },
        el("button", {
          type: "button",
          class: "fs-nav-btn",
          disabled: !hasPrev,
          onclick: () => { if (hasPrev) openGroupDeck(groupIdx, MC_DECK_POS - 1); }
        }, icoSpan("arrowRight"), el("span", { text: "السابق" })),
        el("button", {
          type: "button",
          class: "fs-foot-pos-btn",
          onclick: () => openJumpModal(grp),
          text: `${MC_DECK_POS + 1} / ${grp.items.length}`
        }),
        hasNext
          ? el("button", {
              type: "button", class: "fs-nav-btn primary",
              onclick: () => openGroupDeck(groupIdx, MC_DECK_POS + 1)
            }, el("span", { text: "التالي" }), icoSpan("arrowLeft"))
          : el("button", {
              type: "button", class: "fs-nav-btn primary",
              onclick: () => {
                if (!masteredSet.has(cid)) { masteredSet.add(cid); saveMasteredSet(CURRENT_MC_DATA, masteredSet); }
                if (hasNextGrp) openGroupDeck(groupIdx + 1, 0);
                else closeMcDeck();
              }
            }, el("span", { text: hasNextGrp ? `الجزء ${groupIdx + 2}` : "إنهاء الجزء" }), icoSpan("arrowLeft"))
      )
    );

    // Deliberate Touch Swipe (ignore vertical scroll)
    let touchX0 = 0, touchY0 = 0;
    body.addEventListener("touchstart", e => {
      if (e.touches.length !== 1) return;
      touchX0 = e.touches[0].clientX;
      touchY0 = e.touches[0].clientY;
    }, { passive: true });
    body.addEventListener("touchend", e => {
      if (!e.changedTouches.length) return;
      const dx = e.changedTouches[0].clientX - touchX0;
      const dy = e.changedTouches[0].clientY - touchY0;
      if (Math.abs(dx) > 70 && Math.abs(dy) < 50) {
        // RTL: swipe right = next, swipe left = prev
        if (dx > 0 && hasNext) openGroupDeck(groupIdx, MC_DECK_POS + 1);
        else if (dx < 0 && hasPrev) openGroupDeck(groupIdx, MC_DECK_POS - 1);
      }
    }, { passive: true });

    deckOverlay.append(topBar, progBar, body, foot);
    deckOverlay.hidden = false;
    body.scrollTop = 0;
  }

  // Keyboard Arrow Navigation inside Focus Deck
  document.addEventListener("keydown", e => {
    if (deckOverlay.hidden || !lightbox.hidden) return;
    if (e.key === "Escape") {
      if (!jumpModal.hidden) { jumpModal.hidden = true; return; }
      closeMcDeck();
      return;
    }
    if (MC_ACTIVE_GROUP_IDX < 0 || !MC_GROUPS[MC_ACTIVE_GROUP_IDX]) return;
    const grp = MC_GROUPS[MC_ACTIVE_GROUP_IDX];
    if (e.target.matches("input, textarea, select")) return;
    if (e.key === "ArrowLeft" && MC_DECK_POS < grp.items.length - 1) openGroupDeck(MC_ACTIVE_GROUP_IDX, MC_DECK_POS + 1);
    else if (e.key === "ArrowRight" && MC_DECK_POS > 0) openGroupDeck(MC_ACTIVE_GROUP_IDX, MC_DECK_POS - 1);
  });

  // ==================== 2.3 FLOW A4 PDF HANDOUT BUILDER ====================
  function resolveMcAnswerIndex(q, cleanOpts) {
    if (typeof q.answer_index === "number" && q.answer_index >= 0 && q.answer_index < cleanOpts.length) return q.answer_index;
    if (q.answer_en) {
      const m = String(q.answer_en).trim().match(/^([A-Da-d])\b/);
      if (m) {
        const idx = "ABCD".indexOf(m[1].toUpperCase());
        if (idx >= 0 && idx < cleanOpts.length) return idx;
      }
      const found = cleanOpts.findIndex(o => String(q.answer_en).toLowerCase().includes(o.toLowerCase().slice(0, 18)));
      if (found >= 0) return found;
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
    if (foundPdfDom) {
      flowDoc.append(foundPdfDom);
    } else if ((data.concepts || []).length) {
      flowDoc.append(el("div", { class: "mc-card" },
        el("div", { class: "mc-card-title", text: `خريطة أفكار الملزمة (سلايد ${data.from}–${data.to})` }),
        el("div", { class: "mc-seq" }, ...(data.concepts || []).map((c, idx) =>
          el("div", { class: "mc-seq-row" },
            el("span", { class: "mc-seq-num", text: String(idx + 1) }),
            el("div", { html: `<b>${fmt(c.title_ar || "")}</b> <span style="color:#64748B;font-size:12px;">(Slides ${(c.source_slides || []).join(", ")})</span>` })
          )
        ))
      ));
    }

    const collectedQuizzes = [];
    (data.concepts || []).forEach((c, cIdx) => {
      const sNums = (c.source_slides || []).length ? c.source_slides : [data.from];
      const slideTag = sNums.length > 2 ? `SLIDES ${sNums[0]}–${sNums[sNums.length - 1]}` : sNums.length === 2 ? `SLIDE ${sNums[0]} & ${sNums[1]}` : `SLIDE ${sNums[0]}`;
      const cleanCat = `CONCEPT ${String(cIdx + 1).padStart(2, "0")} · ${slideTag}`;

      const q0 = (c.clinic_quiz || []).find(q => q?.question_en && Array.isArray(q.options_en) && q.options_en.length >= 2);
      if (q0) collectedQuizzes.push({ ...q0, slideTag, conceptNum: cIdx + 1 });

      flowDoc.append(el("div", { class: "mc-flow-sec-hdr" },
        el("div", { class: "mc-header-left" },
          el("div", { class: "mc-kicker", html: `<b>${escapeHtml(cleanCat)}</b>` }),
          el("h2", { class: "mc-title-ar", html: fmt(c.title_ar || `الفكرة ${cIdx + 1}`) })
        ),
        el("div", { class: "mc-cat-pill", text: cleanPrintText(c.category || "CONCEPT") })
      ));

      if (c.intuition_ar || c.analogy_ar) {
        const pCard = el("div", { class: "mc-card" },
          el("div", { class: "mc-card-title", text: "الشرح الفهمي ببساطة" }),
          c.intuition_ar ? el("p", { class: "mc-p", html: fmt(c.intuition_ar) }) : null
        );
        if (c.analogy_ar) {
          pCard.append(el("div", { class: "mc-pdf-analogy", html: `<b>تشبيه يقرّب الفكرة:</b> ${fmt(c.analogy_ar)}` }));
        }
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

      const biPts = Array.isArray(c.english_bilingual) && c.english_bilingual.length
        ? c.english_bilingual
        : (c.english_points || []).map(pt => ({ en: itemToTextHelper(pt), ar: "" }));
      if (biPts.length) {
        const biRows = biPts.slice(0, 5).map(pt =>
          el("tr", {},
            el("td", { class: "ar-col", html: pt.ar ? fmt(pt.ar) : "—" }),
            el("td", { class: "en-col", text: pt.en || "" })
          )
        );
        flowDoc.append(el("div", { class: "mc-pdf-bi-wrap" },
          el("div", { class: "mc-pdf-bi-hdr" },
            el("b", { text: "كلام السلايد بالإنجليزي ومعناه الطبي" }),
            el("span", { text: slideTag })
          ),
          el("table", { class: "mc-pdf-bi-tbl" }, el("tbody", {}, ...biRows))
        ));
      }

      const blocksToRender = c.intuition_ar ? (c.blocks || []).filter(b => b.type !== "paragraph") : (c.blocks || []);
      for (const b of blocksToRender.slice(0, 1)) {
        const bDom = renderVisualBlockDom(b, itemToTextHelper, cleanNumHelper, { forPdf: true });
        if (bDom) flowDoc.append(bDom);
      }

      if (c.exam_focus) {
        flowDoc.append(el("div", {
          class: "mc-exam-box",
          html: `<span class="mc-exam-tag">مفتاح حل السؤال</span>${fmt(c.exam_focus)}`
        }));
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
    if (!diagNums.length) return map;
    for (const sn of diagNums) {
      const u = await loadSlideImageCached(sn);
      if (u) map.set(sn, u);
    }
    return map;
  }

  async function displayMasterClassBook(bookData) {
    CURRENT_MC_DATA = bookData;
    setStage("#view-mc", "studio");

    // Cleanly reset PDF handle if user switched lecture
    if (MC_PDF_JOB_ID && appState.picked?.job?.id !== MC_PDF_JOB_ID) {
      if (MC_PDF_DOC) { try { await MC_PDF_DOC.destroy(); } catch {} MC_PDF_DOC = null; }
      MC_PDF_JOB_ID = null;
      SLIDE_IMG_CACHE.clear();
    }

    renderGroupsOverview(bookData);

    // Pre-warm PDF preview book in background
    const allReferencedSlides = (bookData.concepts || []).flatMap(c => c.source_slides || []);
    const diagMap = await buildDiagramUrlMapForSlides(allReferencedSlides);
    const flowDoc = await renderMcBook(bookData, diagMap);
    const printBook = $("#mc-print-book");
    printBook.innerHTML = "";
    printBook.append(flowDoc.cloneNode(true));

    const stage = $("#mc-preview-stage");
    stage.innerHTML = "";
    stage.append(flowDoc);

    const nConcepts = (bookData.concepts || []).length;
    $("#mc-preview-title").textContent = `ملزمة الـ PDF · سلايد ${bookData.from}–${bookData.to} (${nConcepts} أفكار · تنسيق A4 متصل)`;
    $("#mc-download").disabled = false;
    if ($("#mc-direct-pdf")) $("#mc-direct-pdf").disabled = false;
    switchMcDisplayMode("interactive");
  }

  function triggerMcPrintPdf() {
    safeTriggerPrint({
      bodyClass: "printing-mc",
      styleId: "mc-portrait-page",
      pageCss: "@media print { @page { size: A4 portrait; margin: 12mm; } }",
      statusEl: $("#mc-dl-status"),
      statusMsg: ""
    });
  }

  if ($("#mc-cancel")) $("#mc-cancel").onclick = () => { appState.toolAbort?.abort(); };
  if ($("#mc-download")) $("#mc-download").onclick = triggerMcPrintPdf;
  if ($("#mc-preview-dl")) $("#mc-preview-dl").onclick = triggerMcPrintPdf;
  if ($("#mc-direct-pdf")) {
    $("#mc-direct-pdf").onclick = () => exportFlowBlocksToDirectPdf({
      blocksSourceEl: $("#mc-print-book .mc-flow-doc") || $("#mc-print-book"),
      footerBrand: `MIA Study · Master Class (${appState.range.from}–${appState.range.to})`,
      fileName: `${appState.picked?.title || "Master_Class"}_${appState.range.from}-${appState.range.to}.pdf`,
      statusEl: $("#mc-dl-status"),
      btnEl: $("#mc-direct-pdf")
    });
  }
  if ($("#mc-hide-ans")) {
    $("#mc-hide-ans").onclick = e => {
      const hiddenNow = $("#mc-preview-stage").classList.toggle("hide-answers");
      e.target.textContent = hiddenNow ? "إظهار الإجابات" : "إخفاء الإجابات";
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
    const sig = ac.signal;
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
        slice,
        from,
        to,
        title: appState.picked.title || appState.picked.name.replace(/\.(pdf|pptx)$/i, ""),
        opts,
        settings: ctx.getSettings(),
        signal: sig,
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
      if (e.code !== "aborted" && e.name !== "AbortError") {
        toast(e.message || "تعذّر توليد الشرح", "err");
      }
    } finally {
      $("#mc-run").disabled = false;
    }
  };

  return { displayMasterClassBook, renderMcBook };
}
