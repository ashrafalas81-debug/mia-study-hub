// ==================== TRANSLATE ME — INTERACTIVE SLIDE READER & QUIZ TAB ====================
import { $, el, hasAr } from "../../core/dom-utils.js";
import { bidiHtml } from "../../core/text-bidi.js";
import { makeSpkBtn } from "../../core/speech.js";
import { openJobPdfDoc } from "../../core/storage.js";
import { getSlideImageUrl } from "../../core/vision-ocr.js";
import { TYPE_LABEL } from "./engine.js";

export async function renderInteractiveSlideCard({ slides, curIdx, job, openInlineAsk }) {
  const stage = $("#tm-reader-stage");
  if (!stage || !slides.length) return curIdx;
  const idx = Math.max(0, Math.min(slides.length - 1, curIdx));
  const { page, slide } = slides[idx];

  stage.innerHTML = "";
  let imgUrl = await getSlideImageUrl(job.id, page.n);
  if (!imgUrl && (job.fileKind || "pdf") === "pdf") {
    let tmpDoc = null;
    try {
      tmpDoc = await openJobPdfDoc(job.id);
      if (tmpDoc) imgUrl = await getSlideImageUrl(job.id, page.n, tmpDoc);
    } catch (e) {
      console.warn("[MIA TM img]", e?.message || e);
    } finally {
      if (tmpDoc) { try { await tmpDoc.destroy(); } catch {} }
    }
  }

  const titleSeg = slide.segments.find(x => x.kind === "title" && x.en.length <= 90)
    || slide.segments.find(x => x.kind === "label" && x.en.length <= 65)
    || (slide.segments[0] && slide.segments[0].en.length <= 65 ? slide.segments[0] : null);
  const titleEn = titleSeg ? titleSeg.en : `Slide ${page.n}`;
  const titleAr = slide.title_ar || (titleSeg && slide.rows?.[titleSeg.id]?.ar ? slide.rows[titleSeg.id].ar : `سلايد ${page.n}`);
  const bodySegs = titleSeg ? slide.segments.filter(x => x !== titleSeg) : slide.segments.slice();

  const rightCard = el("div", { class: "tm-reader-card step-enter" },
    el("div", { style: "display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:4px;" },
      el("h3", { class: "tm-slide-title-ar", html: bidiHtml(titleAr) }),
      el("button", {
        type: "button",
        class: "studio-ghost-btn",
        style: "flex-shrink:0;font-size:12px;",
        text: "🩺 بسّطهالي",
        onclick: () => openInlineAsk({ slideNum: page.n, conceptTitle: titleAr })
      })
    ),
    el("div", { class: "tm-slide-title-en", text: titleEn })
  );

  if (!bodySegs.length) {
    rightCard.append(el("div", { class: "tm-line-item" },
      el("div", { class: "tm-line-ar", text: "سلايد بصري / تشريحي — شرح بياناته ومصطلحاته بالأسفل." })
    ));
  } else {
    for (const seg of bodySegs) {
      const r = slide.rows?.[seg.id];
      const lineBox = el("div", { class: "tm-line-item" },
        el("div", { class: "tm-line-en" },
          el("span", { style: "flex:1;", text: seg.en }),
          makeSpkBtn(seg.en, "اسمع الجملة بالإنجليزي")
        )
      );
      if (r?.ar) {
        lineBox.append(el("div", { class: "tm-line-ar", html: bidiHtml(r.ar) }));
        if (r.note) lineBox.append(el("div", { class: "tm-line-note", html: "💡 " + bidiHtml(r.note) }));
      }
      rightCard.append(lineBox);
    }
  }

  if (slide.terms?.length) {
    rightCard.append(el("div", { class: "tm-terms-wrap" },
      el("b", { style: "font-size:13.5px;color:var(--navy);", text: "🔤 أهم مصطلحات السلايد ونطقها" }),
      el("div", { class: "tm-terms-grid" }, ...slide.terms.map(t =>
        el("div", { class: "tm-term-chip" },
          el("span", { class: "tm-term-ar", html: bidiHtml(t.ar) }),
          el("span", { class: "tm-term-en" },
            el("span", { text: t.en }),
            makeSpkBtn(t.en)
          )
        )
      ))
    ));
  }

  const leftBox = el("div", { class: "tm-img-box step-enter" });
  if (imgUrl) {
    const im = el("img", { src: imgUrl, alt: `Slide ${page.n}`, title: "اضغط لتكبير السلايد" });
    im.onclick = () => im.classList.toggle("zoomed");
    leftBox.append(im);
  }
  if (slide.idea) {
    leftBox.append(el("div", { class: "tm-idea-box" },
      el("b", { style: "display:block;margin-bottom:4px;", text: "💡 الفكرة ببساطة" }),
      el("span", { html: bidiHtml(slide.idea) })
    ));
  }

  stage.append(el("div", { class: "tm-reader-grid" }, rightCard, leftBox));

  if ($("#tm-deck-counter")) $("#tm-deck-counter").textContent = `سلايد ${page.n} (${idx + 1} من ${slides.length})`;
  if ($("#tm-nav-pos")) $("#tm-nav-pos").textContent = `${idx + 1} / ${slides.length}`;
  if ($("#tm-prev-slide")) $("#tm-prev-slide").disabled = (idx === 0);
  if ($("#tm-next-slide")) $("#tm-next-slide").disabled = (idx >= slides.length - 1);
  for (const dBtn of document.querySelectorAll("#tm-deck-dots .deck-dot-pill")) {
    dBtn.classList.toggle("active", Number(dBtn.dataset.idx) === idx);
  }
  return idx;
}

export function renderInteractiveQuizTab(quiz) {
  const stage = $("#tm-reader-stage");
  if (!stage) return;
  stage.innerHTML = "";
  if (!quiz.length) {
    stage.append(el("div", { class: "tm-reader-card", style: "text-align:center;padding:30px;" },
      el("p", { class: "hint", text: "لا توجد أسئلة مصطلحات محفوظة لهذا الجزء بعد." })
    ));
    return;
  }

  const wrap = el("div", { style: "display:flex;flex-direction:column;gap:12px;" });
  quiz.forEach((q, qi) => {
    const card = el("div", { class: "tm-reader-card" },
      el("div", { style: "display:flex;justify-content:space-between;align-items:center;font-size:12px;font-weight:800;color:#0284C7;margin-bottom:6px;" },
        el("span", { text: `سؤال ${qi + 1} من ${quiz.length} · Slide ${q.slide || 1}` }),
        el("span", { text: TYPE_LABEL[q.type] || "EN ↔ AR" })
      ),
      el("div", {
        dir: hasAr(q.prompt) ? "rtl" : "ltr",
        style: `font-size:16px;font-weight:800;color:var(--navy);margin-bottom:10px;text-align:${hasAr(q.prompt) ? "right" : "left"};`,
        text: q.prompt
      })
    );

    const explainBox = el("div", { class: "explain", hidden: true, style: "margin-top:8px;" });
    const optBtns = [];
    (q.options || []).forEach((optTxt, oi) => {
      const b = el("button", {
        type: "button",
        class: "opt",
        dir: hasAr(optTxt) ? "rtl" : "ltr",
        style: "margin:5px 0;padding:9px 12px;min-height:42px;width:100%;",
        onclick: () => {
          optBtns.forEach((btn, bi) => {
            btn.classList.remove("selected", "right", "wrong");
            if (bi === q.answer) btn.classList.add("right");
            else if (bi === oi) btn.classList.add("wrong");
          });
          const ok = oi === q.answer;
          explainBox.className = "explain " + (ok ? "is-ok" : "is-bad");
          explainBox.innerHTML = (ok ? "<b>✓ إجابة صحيحة!</b> " : "<b>✕ راجع المعنى:</b> ") + (q.explain ? bidiHtml(q.explain) : "");
          explainBox.hidden = false;
        }
      },
        el("span", { class: "opt-ltr", text: "ABCD"[oi] || "•" }),
        el("span", { style: "flex:1;", text: optTxt })
      );
      optBtns.push(b);
      card.append(b);
    });
    card.append(explainBox);
    wrap.append(card);
  });
  stage.append(wrap);
  if ($("#tm-deck-counter")) $("#tm-deck-counter").textContent = `أسئلة المصطلحات (${quiz.length})`;
}
