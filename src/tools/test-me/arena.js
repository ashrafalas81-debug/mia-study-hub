// ==================== TEST ME — FULLSCREEN EXAM ARENA, TIMER & MAP ====================
import { $, el, toast } from "../../core/dom-utils.js";
import { bidiHtml } from "../../core/text-bidi.js";
import { speakEn, makeSpkBtn } from "../../core/speech.js";
import { confirmModal } from "../../core/confirm-modal.js";
import { exTagMeta, formatSec } from "./engine.js";

export function buildExplainBox(q, pickedOpt) {
  const isUnans = pickedOpt === undefined;
  const ok = !isUnans && pickedOpt === q.answer_index;
  const box = el("div", { class: "explain " + (ok ? "is-ok" : "is-bad") });
  const headTxt = isUnans
    ? `⚠️ لم يتم الحل — الإجابة الصحيحة: `
    : ok ? `✓ إجابة صحيحة (Slide ${q.slide})` : `✕ إجابة خاطئة (Slide ${q.slide}) — الصح: `;
  const head = el("div", { style: "font-weight:700;" }, headTxt);
  if (!ok) {
    const ansTxt = q.options[q.answer_index] || "";
    head.append(el("bdi", { dir: "ltr", lang: "en", style: "font-weight:700;", text: ansTxt }));
  }
  box.append(head);
  if (q.why_right_ar) {
    box.append(el("div", { class: "ex-why-row", html: `<span class="ex-why-lbl">✅ السبب: </span>${bidiHtml(q.why_right_ar)}` }));
  }
  if (q.why_wrong_ar) {
    box.append(el("div", { class: "ex-why-row", html: `<span class="ex-why-lbl">❌ الباقي: </span>${bidiHtml(q.why_wrong_ar)}` }));
  }
  return box;
}

export function createExamArena({ getState, getSlideImgMap, persistExamState, stopExamTimer, finalizeExam }) {
  function startExamCountdown() {
    const EXAM_STATE = getState();
    const tEl = $("#ex-fs-timer");
    tEl.hidden = false;
    tEl.classList.remove("urgent");
    tEl.textContent = "⏱️ " + formatSec(EXAM_STATE.remSec);
    EXAM_STATE.timerId = setInterval(() => {
      EXAM_STATE.remSec--;
      tEl.textContent = "⏱️ " + formatSec(EXAM_STATE.remSec);
      if (EXAM_STATE.remSec % 10 === 0) persistExamState();
      if (EXAM_STATE.remSec <= 60) tEl.classList.add("urgent");
      if (EXAM_STATE.remSec <= 0) {
        stopExamTimer();
        toast("⏰ انتهى الوقت! تم تسليم اللجنة تلقائياً", "warn", 4000);
        finalizeExam();
      }
    }, 1000);
  }

  function renderFullscreenQuestion() {
    const EXAM_STATE = getState();
    const EXAM_SLIDE_IMG_MAP = getSlideImgMap();
    const qs = EXAM_STATE.questions;
    const qi = EXAM_STATE.curIdx;
    const q = qs[qi];
    if (!q) return;

    const ansCount = Object.keys(EXAM_STATE.answers).length;
    $("#ex-fs-counter").textContent = `سؤال ${qi + 1} / ${qs.length}`;
    $("#ex-fs-prog-fill").style.width = `${((qi + 1) / qs.length) * 100}%`;
    $("#ex-fs-map-btn").textContent = `الأسئلة (${ansCount}/${qs.length})`;
    $("#ex-fs-prev").disabled = qi === 0;
    const isLast = qi === qs.length - 1;
    $("#ex-fs-next").textContent = isLast ? "تسليم اللجنة ✓" : "السؤال التالي ←";

    const card = $("#ex-fs-card");
    card.innerHTML = "";
    const [tagTxt, tagCls] = exTagMeta(q.type);
    const isTf = q.type === "tf" || q.options.length === 2;
    const isFlagged = EXAM_STATE.flags.has(qi);

    const flagBtn = el("button", {
      type: "button",
      class: "ex-tr-btn" + (isFlagged ? " flag-active" : ""),
      text: isFlagged ? "🚩 للمراجعة" : "🚩 علّم للمراجعة",
      onclick: () => {
        if (EXAM_STATE.flags.has(qi)) EXAM_STATE.flags.delete(qi);
        else EXAM_STATE.flags.add(qi);
        persistExamState();
        renderFullscreenQuestion();
      }
    });

    card.append(
      el("div", { class: "q-meta" },
        el("div", { class: "q-badges" },
          el("span", { text: `سؤال ${qi + 1}` }),
          el("span", { class: "q-tag " + tagCls, text: tagTxt }),
          el("span", { class: "q-tag", text: `Slide ${q.slide}` })
        ),
        flagBtn
      )
    );

    if (q.is_visual && EXAM_SLIDE_IMG_MAP.has(Number(q.slide))) {
      const figImg = el("img", {
        src: EXAM_SLIDE_IMG_MAP.get(Number(q.slide)),
        alt: `Slide ${q.slide}`,
        style: "width:100%;max-height:240px;object-fit:contain;border-radius:8px;cursor:zoom-in;background:#fff;"
      });
      figImg.onclick = () => {
        figImg.style.maxHeight = figImg.style.maxHeight === "none" ? "240px" : "none";
      };
      card.append(el("div", {
        style: "background:#F8FAFC;border:1.5px solid #CBD5E1;border-radius:12px;padding:8px;margin-bottom:10px;text-align:center;"
      }, figImg));
    }

    card.append(el("div", { class: "q-prompt", text: q.stem }));

    if (EXAM_STATE.allowTr) {
      const stemArBox = q.stem_ar ? el("div", { class: "ex-stem-ar", hidden: true, html: `<b>🌐 الترجمة: </b>${bidiHtml(q.stem_ar)}` }) : null;
      const hintArBox = q.hint_ar ? el("div", { class: "ex-hint-ar", hidden: true, html: `<b>💡 توضيح: </b>${bidiHtml(q.hint_ar)}` }) : null;
      const hRow = el("div", { class: "ex-helpers" });
      hRow.append(el("button", {
        type: "button", class: "ex-tr-btn", text: "🔊 النطق",
        onclick: e => speakEn(q.stem, e)
      }));
      if (stemArBox) {
        const bTr = el("button", { type: "button", class: "ex-tr-btn", text: "🌐 ترجم السؤال", onclick: () => {
          stemArBox.hidden = !stemArBox.hidden;
          bTr.textContent = stemArBox.hidden ? "🌐 ترجم السؤال" : "إخفاء الترجمة";
        }});
        hRow.append(bTr);
      }
      if (hintArBox) {
        const bHt = el("button", { type: "button", class: "ex-tr-btn hint-btn", text: "💡 فهمني السؤال", onclick: () => {
          hintArBox.hidden = !hintArBox.hidden;
          bHt.textContent = hintArBox.hidden ? "💡 فهمني السؤال" : "إخفاء التوضيح";
        }});
        hRow.append(bHt);
      }
      card.append(hRow, stemArBox, hintArBox);
    }

    const pickedOpt = EXAM_STATE.answers[qi];
    const showInstant = EXAM_STATE.feedback === "instant" && pickedOpt !== undefined;

    q.options.forEach((opt, oi) => {
      let cls = "opt";
      if (showInstant) {
        if (oi === q.answer_index) cls += " right";
        else if (oi === pickedOpt) cls += " wrong";
      } else if (oi === pickedOpt) {
        cls += " selected";
      }
      const b = el("button", {
        class: cls, type: "button", disabled: showInstant,
        onclick: () => {
          if (EXAM_STATE.submitted) return;
          if (EXAM_STATE.feedback === "instant" && EXAM_STATE.answers[qi] !== undefined) return;
          EXAM_STATE.answers[qi] = oi;
          persistExamState();
          renderFullscreenQuestion();
        }
      },
        el("span", { class: "opt-ltr", text: isTf ? (oi === 0 ? "T" : "F") : "ABCD"[oi] }),
        el("span", { style: "flex:1;", text: opt }),
        !isTf ? makeSpkBtn(opt, "اسمع الاختيار") : null
      );
      card.append(b);
    });

    if (showInstant) card.append(buildExplainBox(q, pickedOpt));
    $(".ex-fs-body").scrollTop = 0;
  }

  function renderExamMap() {
    const EXAM_STATE = getState();
    const grid = $("#ex-map-grid");
    grid.innerHTML = "";
    EXAM_STATE.questions.forEach((q, qi) => {
      const ans = EXAM_STATE.answers[qi];
      let cls = "ex-map-dot";
      if (qi === EXAM_STATE.curIdx) cls += " cur";
      if (EXAM_STATE.flags.has(qi)) cls += " flagged";
      if (ans !== undefined) {
        if (EXAM_STATE.feedback === "instant") cls += (ans === q.answer_index ? " ok" : " bad");
        else cls += " ans";
      }
      grid.append(el("button", {
        type: "button", class: cls, text: String(qi + 1),
        onclick: () => {
          EXAM_STATE.curIdx = qi;
          persistExamState();
          $("#ex-map-drawer").hidden = true;
          renderFullscreenQuestion();
        }
      }));
    });
  }

  async function confirmAndSubmitExam() {
    const EXAM_STATE = getState();
    const unanswered = EXAM_STATE.questions.length - Object.keys(EXAM_STATE.answers).length;
    if (unanswered > 0) {
      const ok = await confirmModal({
        title: "تسليم اللجنة الآن؟",
        message: `يتبقى ${unanswered} سؤال بدون إجابة. هل تريد تسليم اللجنة وعرض النتيجة الآن؟`,
        confirmText: "تسليم اللجنة",
        cancelText: "الرجوع للأسئلة",
        danger: false
      });
      if (!ok) return;
    }
    finalizeExam();
  }

  return { startExamCountdown, renderFullscreenQuestion, renderExamMap, confirmAndSubmitExam };
}
