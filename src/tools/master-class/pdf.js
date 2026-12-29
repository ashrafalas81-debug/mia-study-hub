// ==================== MASTER CLASS: A4 FLOW PDF HANDOUT BUILDER & EXPORTER ====================
import { $, el } from "../../core/dom-utils.js";
import { escapeHtml, bidiHtml } from "../../core/text-bidi.js";
import { safeTriggerPrint, exportFlowBlocksToDirectPdf } from "../../core/pdf-exporter.js";
import { appState } from "../../state.js";
import { cleanPrintText } from "./format.js";
import { renderFoundationChainDom, renderVisualBlockDom } from "./foundation.js";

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

export async function renderMcBook(data, diagramUrlMap = new Map()) {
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

    if (c.summary_ar || (Array.isArray(c.sections) && c.sections.length) || c.intuition_ar || c.analogy_ar) {
      const pCard = el("div", { class: "mc-card" },
        el("div", { class: "mc-card-title", text: "الشرح الفهمي ببساطة" })
      );
      if (c.summary_ar) pCard.append(el("p", { class: "mc-lead-line", style: "margin-bottom:8px;", html: fmt(c.summary_ar) }));
      if (Array.isArray(c.sections) && c.sections.length) {
        for (const sec of c.sections) {
          const blk = el("div", { style: "margin-bottom:8px;" });
          if (sec.head) blk.append(el("div", { style: "font-weight:700;color:#1E1B4B;font-size:13.8px;margin-bottom:3px;", html: fmt(sec.head) }));
          blk.append(el("ul", { style: "margin:0;padding-right:18px;font-size:13.6px;line-height:1.62;color:#1E293B;" },
            ...(sec.points || []).map(pt => el("li", { html: fmt(pt) }))
          ));
          pCard.append(blk);
        }
      } else if (c.intuition_ar) {
        pCard.append(el("p", { class: "mc-p", html: fmt(c.intuition_ar) }));
      }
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

export async function buildDiagramUrlMapForSlides(slideNums, loadSlideImg) {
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

export async function syncMcPrintBookDom(bookData, diagMap) {
  if (!bookData) return;
  const flowDoc = await renderMcBook(bookData, diagMap);
  const printBook = $("#mc-print-book");
  printBook.innerHTML = "";
  printBook.append(flowDoc.cloneNode(true));
  const stage = $("#mc-preview-stage");
  stage.innerHTML = "";
  stage.append(flowDoc);
}

export async function triggerMcPrintPdf(syncFn) {
  await syncFn();
  safeTriggerPrint({
    bodyClass: "printing-mc",
    styleId: "mc-portrait-page",
    pageCss: "@media print { @page { size: A4 portrait; margin: 12mm; } }",
    statusEl: $("#mc-dl-status"),
    statusMsg: ""
  });
}

export async function triggerMcDirectPdf(syncFn) {
  await syncFn();
  exportFlowBlocksToDirectPdf({
    blocksSourceEl: $("#mc-print-book .mc-flow-doc") || $("#mc-print-book"),
    footerBrand: `MIA Study · Master Class (${appState.range.from}–${appState.range.to})`,
    fileName: `${appState.picked?.title || "Master_Class"}_${appState.range.from}-${appState.range.to}.pdf`,
    statusEl: $("#mc-dl-status"),
    btnEl: $("#mc-direct-pdf")
  });
}
