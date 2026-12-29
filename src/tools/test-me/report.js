// ==================== TEST ME — SUBMITTED SCORE RING REPORT & PRINT DOM ====================
import { $, el } from "../../core/dom-utils.js";
import { bidiHtml } from "../../core/text-bidi.js";
import { makeSpkBtn } from "../../core/speech.js";
import { store } from "../../core/storage.js";
import { setStage } from "../../core/studio-ui.js";
import { appState } from "../../state.js";
import { exTagMeta, formatSec } from "./engine.js";
import { buildExplainBox } from "./arena.js";

function applyReviewFilter(filter) {
  const mode = filter || "all";
  for (const card of document.querySelectorAll("#ex-output .q")) {
    const st = card.dataset.qstate;
    if (mode === "wrong") card.hidden = (st === "right");
    else if (mode === "right") card.hidden = (st !== "right");
    else card.hidden = false;
  }
  for (const fb of document.querySelectorAll("#ex-review-filters .studio-ghost-btn")) {
    fb.classList.toggle("active", fb.dataset.rf === mode);
  }
}

export function renderSubmittedExamReportAndList({ examState, slideImgMap, onRemedial }) {
  setStage("#view-ex", "studio");

  const qs = examState.questions;
  let correct = 0, wrong = 0, unanswered = 0;
  const weakMap = new Map();

  const out = $("#ex-output");
  out.innerHTML = "";

  qs.forEach((q, qi) => {
    const pickedOpt = examState.answers[qi];
    const isRight = pickedOpt === q.answer_index;
    if (pickedOpt === undefined) { unanswered++; weakMap.set(q.slide, (weakMap.get(q.slide) || 0) + 1); }
    else if (isRight) correct++;
    else { wrong++; weakMap.set(q.slide, (weakMap.get(q.slide) || 0) + 1); }

    const [tagTxt, tagCls] = exTagMeta(q.type);
    const isTf = q.type === "tf" || q.options.length === 2;
    const card = el("div", { class: "q", "data-qstate": isRight ? "right" : "wrong" },
      el("div", { class: "q-meta" },
        el("div", { class: "q-badges" },
          el("span", { text: `سؤال ${qi + 1}` }),
          el("span", { class: "q-tag " + tagCls, text: tagTxt }),
          el("span", { class: "q-tag", text: `Slide ${q.slide}` }),
          makeSpkBtn(q.stem, "اسمع السؤال")
        ),
        el("span", {
          style: `font-weight:800;color:${isRight ? "var(--ok)" : "var(--err)"};`,
          text: isRight ? "✓ صح" : (pickedOpt === undefined ? "⚠️ متروك" : "✕ غلط")
        })
      ),
      q.is_visual && slideImgMap.has(Number(q.slide))
        ? el("div", { style: "background:#F8FAFC;border:1px solid #CBD5E1;border-radius:10px;padding:6px;margin-bottom:8px;text-align:center;" },
            el("img", { src: slideImgMap.get(Number(q.slide)), style: "max-width:100%;max-height:190px;object-fit:contain;border-radius:6px;" })
          )
        : null,
      el("div", { class: "q-prompt", text: q.stem })
    );

    q.options.forEach((opt, oi) => {
      let cls = "opt";
      if (oi === q.answer_index) cls += " right";
      else if (oi === pickedOpt) cls += " wrong";
      card.append(el("button", { class: cls, type: "button", disabled: true },
        el("span", { class: "opt-ltr", text: isTf ? (oi === 0 ? "T" : "F") : "ABCD"[oi] }),
        el("span", { text: opt })
      ));
    });
    card.append(buildExplainBox(q, pickedOpt));
    out.append(card);
  });

  const elapsedSec = examState.elapsedSec || Math.max(1, Math.round((Date.now() - (examState.startTime || Date.now())) / 1000));
  const pct = Math.round((correct / qs.length) * 100);
  const ringColor = pct >= 85 ? "#059669" : pct >= 65 ? "#D97706" : "#E11D48";
  const [gradeTxt, gradeCls] = pct >= 85 ? ["ممتاز · جاهز للجنة 🏆", "hi"] : pct >= 65 ? ["جيد جداً · راجع أخطاءك 👍", "mid"] : ["يحتاج لتثبيت نقاط الضعف 💪", "lo"];
  const weakSlides = [...weakMap.entries()].sort((a, b) => a[0] - b[0]).map(([sl]) => sl);

  if (appState.picked?.job) {
    appState.picked.job.weakSlides = weakSlides;
    store.saveJob(appState.picked.job, true);
  }

  const r = 38;
  const circ = 2 * Math.PI * r;
  const dash = ((pct / 100) * circ).toFixed(1);
  const ringSvg = `<svg width="96" height="96" viewBox="0 0 96 96" style="transform:rotate(-90deg);flex-shrink:0;"><circle cx="48" cy="48" r="${r}" fill="none" stroke="#E2E8F0" stroke-width="8"/><circle cx="48" cy="48" r="${r}" fill="none" stroke="${ringColor}" stroke-width="8" stroke-linecap="round" stroke-dasharray="${dash} ${circ.toFixed(1)}"/></svg>`;

  const rep = $("#ex-report");
  rep.innerHTML = "";
  const rCard = el("div", { class: "ex-report", style: "border-radius:22px;padding:22px;" },
    el("div", { style: "display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:14px;" },
      el("div", { style: "display:flex;align-items:center;gap:16px;" },
        el("div", { style: "position:relative;width:96px;height:96px;display:flex;align-items:center;justify-content:center;" },
          el("div", { html: ringSvg }),
          el("div", { style: "position:absolute;font-size:21px;font-weight:800;color:var(--navy);", text: `${pct}%` })
        ),
        el("div", {},
          el("div", { style: "font-size:20px;font-weight:800;color:var(--navy);margin-bottom:4px;", text: `${correct} إجابة صحيحة من ${qs.length}` }),
          el("span", { class: "ex-grade-pill " + gradeCls, text: gradeTxt })
        )
      ),
      weakSlides.length
        ? el("button", {
            type: "button",
            class: "primary",
            style: "border-radius:99px;",
            text: `🎯 اختبرني في أخطائي فقط (${weakSlides.length} سلايد)`,
            onclick: () => onRemedial(weakSlides)
          })
        : null
    ),
    el("div", { class: "ex-rep-grid" },
      el("div", { class: "ex-rep-stat" }, el("b", { style: "color:var(--ok);", text: String(correct) }), el("span", { text: "صحيحة" })),
      el("div", { class: "ex-rep-stat" }, el("b", { style: "color:var(--err);", text: String(wrong + unanswered) }), el("span", { text: "خاطئة / متروكة" })),
      el("div", { class: "ex-rep-stat" }, el("b", { text: formatSec(elapsedSec) }), el("span", { text: "الوقت المستغرق" }))
    )
  );

  if (weakSlides.length) {
    rCard.append(el("div", { class: "ex-weak-box", style: "margin-top:12px;" },
      el("b", { text: "📌 السلايدات التي تحتاج لمراجعة:" }),
      el("div", { class: "ex-weak-slides" }, ...weakSlides.map(sl => el("span", { class: "ex-weak-pill", text: `Slide ${sl}` })))
    ));
  }

  rCard.append(el("div", { id: "ex-review-filters", style: "display:flex;gap:7px;flex-wrap:wrap;margin-top:14px;padding-top:12px;border-top:1px solid #E2ECF4;" },
    el("button", { type: "button", class: "studio-ghost-btn active", "data-rf": "all", text: `كل الأسئلة (${qs.length})`, onclick: () => applyReviewFilter("all") }),
    el("button", { type: "button", class: "studio-ghost-btn", "data-rf": "wrong", text: `✕ أخطائي فقط (${wrong + unanswered})`, onclick: () => applyReviewFilter("wrong") }),
    el("button", { type: "button", class: "studio-ghost-btn", "data-rf": "right", text: `✓ الإجابات الصحيحة (${correct})`, onclick: () => applyReviewFilter("right") })
  ));

  rep.append(rCard);
  rep.hidden = false;
}

export function triggerExamBuildDomOnly(examState) {
  const qs = examState.questions;
  if (!qs.length) return;
  const box = $("#ex-print-book");
  box.innerHTML = "";

  const sheet = el("div", { class: "exp-sheet" },
    el("div", { class: "exp-hdr" },
      el("div", {},
        el("div", { style: "font-size:9pt;font-weight:700;color:#0E9DB6;letter-spacing:1px;", text: "MEDICAL INTELLIGENCE ACADEMY · MIA STUDY · TEST ME" }),
        el("h1", { text: `امتحان: ${examState.title}` })
      ),
      el("div", { class: "exp-meta", text: `Slides ${examState.from}–${examState.to} · ${qs.length} Questions` })
    )
  );

  qs.forEach((q, qi) => {
    const isTf = q.type === "tf" || q.options.length === 2;
    sheet.append(el("div", { class: "exp-q" },
      el("div", { class: "exp-q-top" }, el("span", { text: `Q${String(qi + 1).padStart(2, "0")}` }), el("span", { text: `Slide ${q.slide}` })),
      el("div", { class: "exp-q-stem", text: q.stem }),
      el("div", { class: "exp-q-opts" }, ...q.options.map((o, oi) =>
        el("div", { text: isTf ? `○ ${o}` : `${"ABCD"[oi]}. ${o}` })
      ))
    ));
  });

  sheet.append(el("div", { class: "exp-hdr", style: "margin-top:16px;padding-top:10px;border-top:2px solid #0E9DB6;" },
    el("h1", { text: "نموذج الإجابة والتفسير (Answer Key)" }),
    el("div", { class: "exp-meta", text: `${qs.length} Questions` })
  ));
  qs.forEach((q, qi) => {
    const isTf = q.type === "tf" || q.options.length === 2;
    const ansLbl = isTf ? (q.options[q.answer_index] || "") : `${"ABCD"[q.answer_index]}. ${q.options[q.answer_index] || ""}`;
    sheet.append(el("div", { class: "exp-ans-row" },
      el("b", { style: "color:#0E9DB6;", text: `Q${String(qi + 1).padStart(2, "0")} (Slide ${q.slide}): ` }),
      el("b", { dir: "ltr", style: "color:#155E3A;", text: ansLbl }),
      q.why_right_ar ? el("div", { style: "color:#14324A;margin-top:1mm;", html: `<b>السبب: </b>${bidiHtml(q.why_right_ar)}` }) : null,
      q.why_wrong_ar ? el("div", { style: "color:#5E7487;margin-top:.5mm;font-size:9.3pt;", html: `<b>الباقي: </b>${bidiHtml(q.why_wrong_ar)}` }) : null
    ));
  });
  box.append(sheet);
}
