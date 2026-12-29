// ==================== TRANSLATE ME — A4 LANDSCAPE PDF BOOK BUILDER & PREVIEW ====================
import { $, el, hasAr } from "../../core/dom-utils.js";
import { bidiHtml } from "../../core/text-bidi.js";
import { makeSpkBtn } from "../../core/speech.js";
import { safeTriggerPrint } from "../../core/pdf-exporter.js";
import { store } from "../../core/storage.js";
import { getSlideImageUrl } from "../../core/vision-ocr.js";
import { appState } from "../../state.js";
import { TYPE_LABEL } from "./engine.js";

export async function buildBookElement(targetContainer, { withAudioButtons = false, openInlineAsk } = {}) {
  targetContainer.innerHTML = "";
  const job = appState.current.job;
  const slides = await store.allSlides(job.id);
  const byN = new Map(slides.map(s => [s.n, s]));
  const allPages = job.pages || [];
  const exportAllDone = $("#tm-export-all-done")?.checked;
  const rangeFrom = appState.range.from || 1;
  const rangeTo = appState.range.to || allPages.length;
  let pages = exportAllDone
    ? allPages.filter(p => byN.get(p.n)?.done)
    : allPages.filter(p => p.n >= rangeFrom && p.n <= rangeTo && byN.get(p.n)?.done);
  if (!pages.length) pages = allPages.filter(p => byN.get(p.n)?.done);
  const totalSlides = pages.length || allPages.length;
  const rangeKey = `${rangeFrom}-${rangeTo}`;
  const quiz = (!exportAllDone && job.quizzesByRange?.[rangeKey]) ? job.quizzesByRange[rangeKey] : (job.quiz || []);
  const isPartBook = !exportAllDone && (rangeFrom > 1 || rangeTo < allPages.length);
  const shortTitle = (job.title.slice(0, 36) + (isPartBook ? ` (SLIDES ${rangeFrom}-${rangeTo})` : "")).toUpperCase();
  let pageNo = 0;

  const mkPage = ({ pill, titleAr, titleEn, isCover = false, slideNum = null }) => {
    pageNo++;
    const pg = el("section", { class: "p-page" + (isCover ? " p-cover" : "") }, el("div", { class: "p-grad" }));
    if (!isCover) {
      const rightHead = el("div", { style: "display:flex;align-items:center;gap:6px;" });
      if (withAudioButtons && slideNum && openInlineAsk) {
        rightHead.append(el("button", {
          type: "button",
          class: "tm-ask-slide-btn no-print",
          text: `🩺 اسأل دكتورك في سلايد ${slideNum}`,
          onclick: e => {
            e.stopPropagation();
            openInlineAsk({ slideNum, conceptTitle: titleAr || `Slide ${slideNum}` });
          }
        }));
      }
      rightHead.append(el("div", { class: "p-pill", text: pill || "STUDY GUIDE" }));
      pg.append(el("div", { class: "p-head" },
        el("div", { class: "p-head-brand" }, "MIA STUDY", el("span", { text: "TRANSLATE ME / " + shortTitle })),
        rightHead
      ));
      if (titleAr || titleEn) {
        pg.append(el("div", { class: "p-subhead" },
          el("h3", { class: "p-subhead-ar", text: titleAr || "" }),
          el("div", { class: "p-subhead-en", text: titleEn || "" })
        ));
      }
    }
    return pg;
  };
  const addFoot = (pg, rightLabel = "COMPLETE") => {
    pg.append(el("div", { class: "p-foot" },
      el("span", { text: "MEDICAL INTELLIGENCE ACADEMY · MIA STUDY" }),
      el("span", { text: rightLabel + " · " + pageNo })
    ));
    targetContainer.append(pg);
  };

  // 1. COVER PAGE
  {
    const cov = mkPage({ isCover: true });
    cov.append(el("div", { class: "p-cover-body" },
      el("div", {},
        el("div", { class: "p-cover-eyebrow", text: "MEDICAL INTELLIGENCE ACADEMY // 1ST-YEAR MED EDITION" }),
        el("div", { class: "p-cover-title-en", text: "TRANSLATE ME" }),
        el("div", { class: "p-cover-lec", text: job.title })
      ),
      el("div", {},
        el("h2", { class: "p-cover-ar-h", text: "افهم الإنجليزي الطبي سطر بسطر … من غير ما تتوه في المصطلحات" }),
        el("p", { class: "p-cover-ar-p", text: "شرح طبي بالمصري + السلايد الأصلي كامل برسوماته + تفكيك أصول المصطلحات اللاتينية + أسئلة في الاتجاهين." }),
        el("div", { class: "p-cover-stats" },
          el("div", { class: "p-stat-box" }, el("div", { class: "p-stat-num", text: String(totalSlides) }), el("div", { class: "p-stat-lbl", text: "ORIGINAL SLIDES" })),
          el("div", { class: "p-stat-box" }, el("div", { class: "p-stat-num", text: String(quiz.length) }), el("div", { class: "p-stat-lbl", text: "TRANSLATION QUESTIONS" })),
          el("div", { class: "p-stat-box" }, el("div", { class: "p-stat-num", text: "2-WAY" }), el("div", { class: "p-stat-lbl", text: "ENGLISH ↔ ARABIC" }))
        )
      ),
      el("div", { class: "p-cover-foot" },
        el("span", { text: shortTitle + " · COMPLETE SOURCE-BASED EDITION" }),
        el("span", { text: new Date().toISOString().slice(0, 10) })
      )
    ));
    targetContainer.append(cov);
  }

  // 2. SLIDE PAGES
  for (const p of pages) {
    const s = byN.get(p.n) || { n: p.n, segments: p.segments || [], done: false, rows: {}, terms: [] };
    const imgUrl = await getSlideImageUrl(job.id, p.n);

    const titleSeg = s.segments.find(x => x.kind === "title" && x.en.length <= 90)
      || s.segments.find(x => x.kind === "label" && x.en.length <= 65)
      || (s.segments[0] && s.segments[0].en.length <= 65 ? s.segments[0] : null);
    const titleEn = titleSeg ? titleSeg.en.slice(0, 62) : `Slide ${p.n}`;
    const titleAr = s.title_ar || (titleSeg && s.rows?.[titleSeg.id]?.ar ? s.rows[titleSeg.id].ar.slice(0, 72) : `سلايد ${p.n}`);
    const segs = titleSeg ? s.segments.filter(x => x !== titleSeg) : s.segments.slice();

    const hasTerms = (s.terms || []).length > 0;
    const segWeight = seg => {
      const r = s.rows?.[seg.id];
      if (seg.kind === "label" || seg.kind === "title") return 0.45;
      const chars = seg.en.length + (r?.ar?.length || 0) + (r?.note?.length || 0);
      return Math.max(0.85, chars / 175) + (r?.note ? 0.42 : 0);
    };

    const pageChunks = [];
    if (!segs.length) {
      pageChunks.push([]);
    } else {
      let cur = [], curW = 0;
      const MAX_W = hasTerms ? 4.8 : 5.6;
      for (const seg of segs) {
        const w = segWeight(seg);
        if (cur.length && (curW + w > MAX_W || cur.length >= 7)) {
          pageChunks.push(cur);
          cur = []; curW = 0;
        }
        cur.push(seg); curW += w;
      }
      if (cur.length) pageChunks.push(cur);
    }

    for (let partIdx = 0; partIdx < pageChunks.length; partIdx++) {
      const chunk = pageChunks[partIdx];
      const isLastPart = partIdx === pageChunks.length - 1;
      const partTag = pageChunks.length > 1 ? ` · (${partIdx + 1}/${pageChunks.length})` : "";
      const chunkChars = chunk.reduce((acc, seg) => acc + seg.en.length + (s.rows?.[seg.id]?.ar?.length || 0), 0);
      const density = (chunk.length >= 5 || chunkChars > 520) ? "dens-med" : "";

      const pg = mkPage({
        pill: `SLIDE ${String(p.n).padStart(2, "0")} / ${String(totalSlides).padStart(2, "0")}${partTag}`,
        titleAr: titleAr + (partIdx > 0 ? " (تكملة)" : ""),
        titleEn,
        slideNum: p.n
      });
      if (density) pg.classList.add(density);

      const rowsWrap = el("div", { class: "p-rows" });
      if (!chunk.length) {
        rowsWrap.append(
          el("div", { class: "p-row" },
            el("div", { class: "p-row-en" }, el("span", { class: "p-badge-en", text: "EN" }), el("span", { text: "Visual / Anatomical Slide" })),
            el("div", { class: "p-row-ar" }, el("span", { class: "p-badge-ar", text: "المعنى" }), el("span", { text: "سلايد بصري توضيحي — راجع الفكرة والمصطلحات." }))
          )
        );
      } else {
        for (const seg of chunk) {
          const r = s.rows?.[seg.id];
          if (seg.kind === "label" || seg.kind === "title") {
            rowsWrap.append(el("div", { class: "p-row-lbl" },
              el("span", { class: "la", text: r?.ar || seg.en }),
              el("span", { class: "le", text: seg.en.slice(0, 50) })
            ));
            continue;
          }
          const rowEl = el("div", { class: "p-row" },
            el("div", { class: "p-row-en" }, el("span", { class: "p-badge-en", text: "EN" }), el("span", { text: seg.en }))
          );
          if (r?.ar) {
            rowEl.append(el("div", { class: "p-row-ar" }, el("span", { class: "p-badge-ar", text: "المعنى" }), el("span", { html: bidiHtml(r.ar) })));
            if (r.note) rowEl.append(el("div", { class: "p-row-note", html: "💡 ببساطة: " + bidiHtml(r.note) }));
          }
          rowsWrap.append(rowEl);
        }
      }

      const rightCol = el("div", { class: "p-col-right" },
        el("div", { class: "p-card p-card-grow" },
          el("div", { class: "p-card-hdr" }, el("b", { text: "كل جملة إنجليزي ومعناها الطبي بالمصري" }), el("span", { text: "LINE-BY-LINE" })),
          rowsWrap
        )
      );

      if (isLastPart && s.terms?.length) {
        rightCol.append(el("div", { class: "p-card p-decoder" },
          el("div", { class: "p-card-hdr" }, el("b", { text: "English Decoder · المصطلحات وأصولها" }), el("span", { text: "KEY TERMS" })),
          el("div", { class: "p-dec-grid" }, ...s.terms.slice(0, 6).map(t =>
            el("div", { class: "p-dec-item" },
              el("span", { class: "p-dec-ar", html: bidiHtml(t.ar) }),
              el("span", { class: "p-dec-en" },
                el("span", { text: t.en }),
                withAudioButtons ? makeSpkBtn(t.en) : null
              )
            )
          ))
        ));
      }

      const leftCol = el("div", { class: "p-col-left" });
      if (imgUrl) {
        leftCol.append(el("div", { class: "p-card p-img-card" },
          el("div", { class: "p-card-hdr" }, el("b", { text: "السلايد الأصلي" }), el("span", { text: `SLIDE ${String(p.n).padStart(2, "0")}` })),
          el("img", { class: "p-src-img", src: imgUrl })
        ));
      }
      if (isLastPart && s.idea) {
        leftCol.append(el("div", { class: "p-idea" }, el("b", { text: "الفكرة ببساطة" }), el("span", { html: bidiHtml(s.idea) })));
      }

      pg.append(el("div", { class: "p-body-slide" }, rightCol, leftCol));
      addFoot(pg, `SLIDE ${String(p.n).padStart(2, "0")}/${String(totalSlides).padStart(2, "0")}${partTag}`);
    }
  }

  // 3. TRANSLATION CHECK QUIZ & ANSWER KEY
  for (let i = 0; i < quiz.length; ) {
    const peek4 = quiz.slice(i, i + 4);
    const peek6 = quiz.slice(i, i + 6);
    const isVeryLong = peek4.some(q => q.prompt.length > 125 || q.options.some(o => o.length > 95));
    const isMediumLong = peek6.some(q => q.prompt.length > 75 || q.options.some(o => o.length > 42));
    const perPage = isVeryLong ? 2 : isMediumLong ? 4 : 6;
    const gridCls = perPage === 2 ? " grid-1x2" : perPage === 4 ? " grid-2x2" : "";
    const chunk = quiz.slice(i, i + perPage);
    const pg = mkPage({
      pill: `QUESTIONS ${String(i + 1).padStart(2, "0")}-${String(i + chunk.length).padStart(2, "0")} / ${quiz.length}`,
      titleAr: "اختبر نفسك في المصطلحات والترجمة",
      titleEn: "Translation Check"
    });
    pg.append(el("div", { class: "p-quiz-grid" + gridCls }, ...chunk.map(q => {
      const oneCol = q.options.some(o => o.length > 32);
      return el("div", { class: "p-q-card" },
        el("div", { class: "p-q-meta" }, el("span", { text: `Q${String(q.n).padStart(2, "0")}` }), el("span", { text: TYPE_LABEL[q.type] || "EN → AR" })),
        el("div", { class: "p-q-prompt", dir: hasAr(q.prompt) ? "rtl" : "ltr", text: q.prompt }),
        el("div", { class: "p-q-opts" + (oneCol ? " one-col" : "") }, ...q.options.map((o, idx) =>
          el("div", { class: "p-q-opt", dir: hasAr(o) ? "rtl" : "ltr", text: "ABCD"[idx] + ". " + o })
        ))
      );
    })));
    addFoot(pg, "ANSWERS AT END");
    i += chunk.length;
  }

  for (let i = 0; i < quiz.length; i += 12) {
    const chunk = quiz.slice(i, i + 12);
    const pg = mkPage({
      pill: `ANSWERS ${String(i + 1).padStart(2, "0")}-${String(i + chunk.length).padStart(2, "0")} / ${quiz.length}`,
      titleAr: "نموذج الإجابات والتفسير",
      titleEn: "Answers & Explanations"
    });
    pg.append(el("div", { class: "p-ans-grid" }, ...chunk.map(q =>
      el("div", { class: "p-ans-row" },
        el("b", { text: `Q${String(q.n).padStart(2, "0")} · ${"ABCD"[q.answer]} — ` }),
        el("span", { style: "font-weight:700;color:#092D44;", text: (q.options[q.answer] || "") + " " }),
        q.explain ? el("div", { style: "color:#5E7487;font-size:9.2pt;margin-top:.5mm;", html: bidiHtml(q.explain) }) : null
      )
    )));
    addFoot(pg, "MIA STUDY");
  }
  return pageNo;
}

export async function openPreview({ openInlineAsk } = {}) {
  const btn = $("#btn-preview"), wrap = $("#preview-wrap"), stage = $("#preview-stage");
  if (!btn || !wrap || !stage) return;
  btn.disabled = true;
  try {
    const temp = document.createElement("div");
    const totalPgs = await buildBookElement(temp, { withAudioButtons: true, openInlineAsk });
    stage.innerHTML = "";
    $("#preview-title").textContent = `معاينة الكتاب (${totalPgs} صفحة A4)`;
    wrap.hidden = false;

    const frameW = Math.min(780, stage.clientWidth || (window.innerWidth - 56));
    const scale = frameW / 1122.5;
    for (const pg of [...temp.children]) {
      const frame = el("div", { class: "p-page-frame" });
      const sc = el("div", { class: "p-page-scale" }, pg);
      sc.style.transform = `scale(${scale})`;
      frame.append(sc);
      requestAnimationFrame(() => {
        const naturalH = Math.max(793.7, pg.scrollHeight || 793.7);
        frame.style.aspectRatio = "auto";
        frame.style.height = Math.ceil(naturalH * scale) + "px";
      });
      stage.append(frame);
    }
    wrap.scrollIntoView({ behavior: "smooth" });
  } finally {
    btn.disabled = false;
  }
}

export async function triggerPrintPdf() {
  const btn = $("#download"), st = $("#dl-status");
  if (btn) btn.disabled = true;
  try {
    await buildBookElement($("#print-book"), { withAudioButtons: false });
    await new Promise(r => setTimeout(r, 200));
    safeTriggerPrint({
      bodyClass: "printing-tm",
      styleId: "tm-landscape-page",
      pageCss: "@media print { @page { size: A4 landscape; margin: 0; } }",
      statusEl: st,
      statusMsg: ""
    });
  } finally {
    if (btn) btn.disabled = false;
  }
}
