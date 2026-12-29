// ==================== SMART PLAN v3.0: BILINGUAL STRUCTURED FOCUS SESSION ====================
import { el, toast } from "../../core/dom-utils.js";
import { speakEn, makeSpkBtn } from "../../core/speech.js";
import { openJobPdfDoc } from "../../core/storage.js";
import { getSlideImageUrl } from "../../core/vision-ocr.js";
import { SMART_CATS, formatSmartHtml, stripSmartMarkers } from "./engine.js";
import { createCheckpointRenderer } from "./checkpoint.js";
import { getDailyStats, recordItemMastered, addReviewItem, removeReviewItem } from "./streak.js";

function fmtTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

function buildEnglishFactBlock(item) {
  const wrap = el("div", { class: `sm-en-block cat-${item.cat || "term"}` });

  // 1. Comparison Table (side-by-side when structured compare data exists)
  if (item.cat === "compare" && item.compare?.rows?.length) {
    const tbl = el("table", { class: "sm-cmp-tbl", dir: "ltr" },
      el("thead", {}, el("tr", {},
        el("th", { text: "Feature" }),
        el("th", { text: item.compare.a }),
        el("th", { text: item.compare.b })
      )),
      el("tbody", {}, ...item.compare.rows.map(r =>
        el("tr", {},
          el("td", { class: "sm-cmp-asp", text: r.aspect || "—" }),
          el("td", { text: r.a || "—" }),
          el("td", { text: r.b || "—" })
        )
      ))
    );
    wrap.append(
      el("div", { class: "sm-en-block-hdr" },
        el("span", { text: `⚖️ Comparison: ${item.compare.a} vs ${item.compare.b}` }),
        item.en_fact ? makeSpkBtn(item.en_fact, "اسمع النطق بالإنجليزي") : null
      ),
      tbl
    );
    return wrap;
  }

  // 2. Cause → Mechanism → Result visual flow
  if (item.cat === "cause" && item.flow?.cause && item.flow?.result) {
    const steps = el("div", { class: "sm-flow-chain", dir: "ltr" },
      el("div", { class: "sm-flow-step c" }, el("small", { text: "CAUSE" }), el("span", { text: item.flow.cause })),
      item.flow.mechanism ? el("div", { class: "sm-flow-arrow", text: "→" }) : null,
      item.flow.mechanism ? el("div", { class: "sm-flow-step m" }, el("small", { text: "HOW" }), el("span", { text: item.flow.mechanism })) : null,
      el("div", { class: "sm-flow-arrow", text: "→" }),
      el("div", { class: "sm-flow-step r" }, el("small", { text: "RESULT" }), el("span", { text: item.flow.result }))
    );
    wrap.append(
      el("div", { class: "sm-en-block-hdr" },
        el("span", { text: "🔗 Cause & Effect (English)" }),
        item.en_fact ? makeSpkBtn(item.en_fact, "اسمع النطق بالإنجليزي") : null
      ),
      item.en_fact ? el("div", { class: "sm-en-fact-txt", dir: "ltr", lang: "en", text: item.en_fact }) : null,
      steps
    );
    return wrap;
  }

  // 3. Term / Exam Fact clear English block
  const hdrTxt = item.cat === "exam"
    ? "🎯 High-Yield Exam Fact (English)"
    : item.cat === "compare"
      ? "⚖️ Key Difference (English)"
      : "📖 Core Fact (English)";

  const txt = item.en_fact || "";
  if (!txt) return null;
  wrap.append(
    el("div", { class: "sm-en-block-hdr" },
      el("span", { text: hdrTxt }),
      makeSpkBtn(txt, "اسمع الجملة بالإنجليزي")
    ),
    el("div", { class: "sm-en-fact-txt", dir: "ltr", lang: "en", text: txt })
  );
  return wrap;
}

export function createSmartSessionRunner({ ctx, onExitToMap, onSaveProgress, onOpenPdf }) {
  let rootEl = null;
  let planData = null;
  let queue = [];
  let curIdx = 0;
  let secondsPerItem = 120;
  let enableCheckpoints = true;
  let categoryFilter = "all";
  let isDailyReview = false;
  let itemTimerId = null;
  let itemRemSec = 0;
  let sessionStartTs = 0;
  let results = { answered: 0, correct: 0, wrongItems: [], bookmarkedIds: new Set() };

  const checkpointRenderer = createCheckpointRenderer({
    onComplete: () => advanceAfterCheckpoint(),
    onSkip: () => advanceAfterCheckpoint()
  });

  function stopItemTimer() {
    if (itemTimerId) { clearInterval(itemTimerId); itemTimerId = null; }
  }

  function stop() {
    stopItemTimer();
    checkpointRenderer.stopAll();
  }

  function advanceAfterCheckpoint() {
    curIdx++;
    if (curIdx >= queue.length) renderCompletion();
    else renderCurrentItem();
  }

  function shouldTriggerCheckpointAfter(idx) {
    if (!enableCheckpoints || isDailyReview || categoryFilter !== "all") return null;
    const completedCount = idx + 1;
    if (completedCount >= queue.length) return null;
    const cps = planData?.checkpoints || [];
    return cps.find(c => c.after_count === completedCount) || null;
  }

  function goNext() {
    stopItemTimer();
    if (categoryFilter === "all" && !isDailyReview) {
      onSaveProgress?.({ lastIdx: Math.min(queue.length - 1, curIdx + 1) });
    }
    const cp = shouldTriggerCheckpointAfter(curIdx);
    if (cp) {
      renderCheckpointView(cp);
      return;
    }
    curIdx++;
    if (curIdx >= queue.length) renderCompletion();
    else renderCurrentItem();
  }

  function renderCheckpointView(cp) {
    if (!rootEl) return;
    stopItemTimer();
    rootEl.innerHTML = "";
    const pct = Math.round(((curIdx + 1) / queue.length) * 100);
    const cpNum = Math.max(1, Math.ceil((curIdx + 1) / 5));

    const topBar = el("div", { class: "sm-focus-top" },
      el("button", { type: "button", class: "studio-ghost-btn", text: "→ الخريطة", onclick: () => { stop(); onExitToMap?.(); } }),
      el("div", { class: "sm-focus-prog-wrap" },
        el("div", { class: "sm-focus-prog-lbl", text: `وقفة مراجعة بعد ${curIdx + 1} من ${queue.length}` }),
        el("div", { class: "sm-prog-track" }, el("div", { class: "sm-prog-fill", style: `width:${pct}%` }))
      ),
      el("span", { class: "sm-timer-pill", text: "🧠 مراجعة" })
    );

    const cpMount = el("div", {});
    rootEl.append(el("div", { class: "sm-focus-shell" }, topBar, cpMount));

    const recent = queue.slice(Math.max(0, curIdx - 4), curIdx + 1);
    checkpointRenderer.renderCheckpointCard(cpMount, {
      checkpoint: cp,
      recentItems: recent,
      indexLabel: `وقفة ${cpNum}`
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function loadSlideThumb(jobId, slideNum, fileKind, slotEl) {
    if (!jobId || !slideNum || !slotEl) return;
    let imgUrl = await getSlideImageUrl(jobId, slideNum);
    if (!imgUrl && (fileKind || "pdf") === "pdf") {
      let tmpDoc = null;
      try {
        tmpDoc = await openJobPdfDoc(jobId);
        if (tmpDoc) imgUrl = await getSlideImageUrl(jobId, slideNum, tmpDoc);
      } catch {} finally {
        if (tmpDoc) { try { await tmpDoc.destroy(); } catch {} }
      }
    }
    if (!imgUrl || !slotEl.isConnected) return;
    const im = el("img", {
      src: imgUrl,
      alt: `Slide ${slideNum}`,
      class: "sm-slide-thumb",
      title: "اضغط لتكبير السلايد بملء الشاشة"
    });
    const zoomHint = el("span", { class: "sm-thumb-hint", text: `Slide ${slideNum} · اضغط للتكبير 🔍` });
    im.onclick = () => {
      const zoomed = im.classList.toggle("zoomed");
      zoomHint.textContent = zoomed ? "اضغط للتصغير" : `Slide ${slideNum} · اضغط للتكبير 🔍`;
    };
    slotEl.innerHTML = "";
    slotEl.append(im, zoomHint);
    slotEl.hidden = false;
  }

  function renderCurrentItem() {
    if (!rootEl) return;
    stop();
    const item = queue[curIdx];
    if (!item) { renderCompletion(); return; }

    const catMeta = SMART_CATS[item.cat] || SMART_CATS.term;
    const pct = Math.round(((curIdx + 1) / queue.length) * 100);
    const isBookmarked = results.bookmarkedIds.has(item.id);

    const timerPill = el("span", {
      class: "sm-timer-pill",
      hidden: secondsPerItem <= 0,
      text: `⏱️ ${fmtTime(secondsPerItem)}`
    });

    const bookmarkBtn = el("button", {
      type: "button",
      class: "sm-bm-btn" + (isBookmarked ? " active" : ""),
      text: isBookmarked ? "📌 مثبّتة" : "📌 راجعها بكرة",
      onclick: () => {
        if (results.bookmarkedIds.has(item.id)) {
          results.bookmarkedIds.delete(item.id);
          removeReviewItem(item.id);
          bookmarkBtn.classList.remove("active");
          bookmarkBtn.textContent = "📌 راجعها بكرة";
        } else {
          results.bookmarkedIds.add(item.id);
          addReviewItem(item, planData?.title || item.lectureTitle);
          bookmarkBtn.classList.add("active");
          bookmarkBtn.textContent = "📌 مثبّتة";
          toast("📌 اتضافت لقائمة مراجعة اليوم");
        }
      }
    });

    const topBar = el("div", { class: "sm-focus-top" },
      el("button", { type: "button", class: "studio-ghost-btn", text: "→ الخريطة", onclick: () => { stop(); onExitToMap?.(); } }),
      el("div", { class: "sm-focus-prog-wrap" },
        el("div", { class: "sm-focus-prog-lbl", text: `${isDailyReview ? "مراجعة اليوم · " : ""}معلومة ${curIdx + 1} من ${queue.length}` }),
        el("div", { class: "sm-prog-track" }, el("div", { class: "sm-prog-fill", style: `width:${pct}%` }))
      ),
      timerPill
    );

    const askBtn = el("button", {
      type: "button",
      class: "tm-ask-slide-btn",
      text: "🩺 بسّطهالي",
      onclick: () => ctx.openInlineAsk({
        slideNum: item.slide,
        conceptTitle: item.title_ar,
        contextSnippet: [item.en_fact || "", item.explain_ar || ""].join(" — "),
        prefill: `بسّطلي النقطة دي بمثال سهل: «${stripSmartMarkers(item.title_ar)}»`,
        autoSend: true
      })
    });

    // STEP 1: Structured English-First Fact Block (Definition / Comparison Table / Cause-Effect Flow / Exam Fact)
    const enBlock = buildEnglishFactBlock(item);

    // STEP 2: Plain Egyptian Explanation + Key Terms Glossary Pills
    const explainText = item.explain_ar || (Array.isArray(item.explain_points) ? item.explain_points.join(" · ") : "");
    const explainBlock = explainText
      ? el("div", { class: "sm-explain-block" },
          el("div", { class: "sm-explain-lbl", text: "💡 الشرح بالمصري البسيط" }),
          el("div", { class: "sm-explain-txt", html: formatSmartHtml(explainText) })
        )
      : null;

    const termsBlock = item.key_terms?.length
      ? el("div", { class: "sm-terms-grid" }, ...item.key_terms.map(t =>
          el("div", { class: "sm-term-pill" },
            el("span", { class: "sm-term-en", dir: "ltr", lang: "en" },
              el("span", { class: "sm-en-term", text: t.en }),
              makeSpkBtn(t.en, "اسمع النطق")
            ),
            el("span", { class: "sm-term-ar", text: t.ar })
          )
        ))
      : null;

    // STEP 3: Readable Slide Image (full-width expandable!)
    const thumbSlot = el("div", { class: "sm-thumb-slot", hidden: true });

    // STEP 4: "How will you be asked about this in the exam?" (ENGLISH MCQ!)
    const revealMount = el("div", { class: "sm-reveal-mount" });
    const nextLabel = shouldTriggerCheckpointAfter(curIdx)
      ? "🧠 وقفة مراجعة سريعة ←"
      : (curIdx >= queue.length - 1 ? "إنهاء الخطة وعرض النتيجة 🏆" : "المعلومة التالية ←");

    const showTrickAndNext = (whyHtml = "", isWrong = false) => {
      if (revealMount.dataset.shown === "1") return;
      revealMount.dataset.shown = "1";
      revealMount.innerHTML = "";
      if (whyHtml) {
        revealMount.append(el("div", { class: "sm-why-box " + (isWrong ? "bad" : "ok"), html: whyHtml }));
      }
      if (item.trick_ar) {
        revealMount.append(el("div", {
          class: "sm-trick-box",
          html: `<b>🎯 تريكاية الامتحان:</b> ${formatSmartHtml(item.trick_ar)}`
        }));
      }
      revealMount.append(el("button", {
        type: "button",
        class: "sm-start-btn",
        style: "margin-top:12px;",
        text: nextLabel,
        onclick: goNext
      }));
    };

    const qData = item.quiz;
    const qStem = qData?.q_en || qData?.q || "";
    const qOpts = qData?.options_en || qData?.options || [];
    const quizBox = el("div", { class: "sm-quiz-box" });
    const skipLink = el("button", {
      type: "button",
      class: "sm-skip-link",
      text: "أظهر الإجابة والتريكاية مباشرة ▾",
      onclick: () => {
        recordItemMastered();
        skipLink.hidden = true;
        showTrickAndNext("");
      }
    });

    if (qStem && qOpts.length >= 2) {
      const arTrBox = qData?.q_ar
        ? el("div", { class: "sm-quiz-qar", hidden: true, html: `<b>🌐 الترجمة:</b> ${formatSmartHtml(qData.q_ar)}` })
        : null;
      const trBtn = arTrBox
        ? el("button", {
            type: "button", class: "sm-q-tr-btn", text: "🌐 ترجم السؤال",
            onclick: () => {
              arTrBox.hidden = !arTrBox.hidden;
              trBtn.textContent = arTrBox.hidden ? "🌐 ترجم السؤال" : "إخفاء الترجمة";
            }
          })
        : null;

      quizBox.append(
        el("div", { class: "sm-quiz-hdr-row" },
          el("span", { class: "sm-quiz-hdr", text: "🎯 هتتسأل عنها إزاي في الامتحان؟" }),
          el("div", { style: "display:flex;align-items:center;gap:6px;" },
            trBtn,
            makeSpkBtn(qStem, "اسمع السؤال بالإنجليزي")
          )
        ),
        el("div", { class: "sm-quiz-q", dir: "ltr", lang: "en", text: qStem }),
        arTrBox
      );

      const optBtns = [];
      let answeredThis = false;
      qOpts.forEach((optTxt, oi) => {
        const b = el("button", {
          type: "button",
          class: "sm-opt-btn",
          dir: "ltr",
          onclick: () => {
            if (answeredThis) return;
            answeredThis = true;
            stopItemTimer();
            skipLink.hidden = true;
            results.answered += 1;
            const ok = oi === qData.answer;
            optBtns.forEach((ob, bi) => {
              ob.disabled = true;
              if (bi === qData.answer) ob.classList.add("right");
              else if (bi === oi) ob.classList.add("wrong");
            });
            recordItemMastered();
            if (ok) {
              results.correct += 1;
              if (isDailyReview) removeReviewItem(item.id);
              showTrickAndNext(`<b>✓ إجابة صح!</b> ${formatSmartHtml(qData.why_ar || "")}`, false);
            } else {
              if (!results.wrongItems.some(w => w.id === item.id)) results.wrongItems.push(item);
              addReviewItem(item, planData?.title || item.lectureTitle);
              showTrickAndNext(`<b>✕ الإجابة الصح: <bdi dir="ltr">${stripSmartMarkers(qOpts[qData.answer] || "")}</bdi></b> — ${formatSmartHtml(qData.why_ar || "")}`, true);
            }
          }
        },
          el("span", { class: "sm-opt-ltr", text: "ABC"[oi] || "•" }),
          el("span", { style: "flex:1;", lang: "en", text: optTxt })
        );
        optBtns.push(b);
        quizBox.append(b);
      });
    } else {
      showTrickAndNext("");
      skipLink.hidden = true;
    }

    const card = el("div", { class: "sm-item-card step-enter" },
      el("div", { class: "sm-item-top" },
        el("div", { style: "display:flex;align-items:center;gap:6px;flex-wrap:wrap;" },
          el("span", { class: "sm-cat-pill", style: `color:${catMeta.color};background:${catMeta.bg};`, text: `${catMeta.icon} ${catMeta.short}` }),
          el("span", { class: "sm-slide-pill", dir: "ltr", text: `Slide ${item.slide}` })
        ),
        el("div", { style: "display:flex;align-items:center;gap:6px;" }, bookmarkBtn, askBtn)
      ),
      el("h3", { class: "sm-item-title", html: formatSmartHtml(item.title_ar) }),
      enBlock,
      explainBlock,
      termsBlock,
      thumbSlot,
      quizBox,
      skipLink,
      revealMount
    );

    rootEl.innerHTML = "";
    rootEl.append(el("div", { class: "sm-focus-shell" }, topBar, card));

    // Lazy load readable slide image when slide exists & has diagram/content
    const picked = ctx.getPicked?.();
    const slideMeta = picked?.analyzedPages?.[item.slide - 1] || picked?.job?.pages?.[item.slide - 1];
    if (picked?.job?.id && (slideMeta?.hasDiagram || slideMeta?.slideType === "pure_image")) {
      loadSlideThumb(picked.job.id, item.slide, picked.fileKind || picked.job.fileKind, thumbSlot);
    }

    // Start countdown timer if enabled
    if (secondsPerItem > 0) {
      itemRemSec = secondsPerItem;
      timerPill.textContent = `⏱️ ${fmtTime(itemRemSec)}`;
      timerPill.classList.remove("warn", "done");
      itemTimerId = setInterval(() => {
        itemRemSec--;
        if (itemRemSec <= 0) {
          stopItemTimer();
          timerPill.textContent = "اختبر نفسك الآن!";
          timerPill.classList.remove("warn");
          timerPill.classList.add("done");
        } else {
          timerPill.textContent = `⏱️ ${fmtTime(itemRemSec)}`;
          if (itemRemSec <= 15) timerPill.classList.add("warn");
        }
      }, 1000);
    }

    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function renderCompletion() {
    stop();
    if (!rootEl) return;
    if (categoryFilter === "all" && !isDailyReview) onSaveProgress?.({ lastIdx: 0, completedAt: Date.now() });
    const elapsedSec = Math.max(1, Math.round((Date.now() - sessionStartTs) / 1000));
    const acc = results.answered > 0 ? Math.round((results.correct / results.answered) * 100) : 100;
    const stats = getDailyStats();

    const wrongList = results.wrongItems.length
      ? el("div", { class: "sm-done-weak" },
          el("b", { text: `📌 نقط تحتاج تثبيت (${results.wrongItems.length}) — اتضافت تلقائياً لمراجعة اليوم:` }),
          el("div", { class: "sm-cp-chips" }, ...results.wrongItems.map(it =>
            el("span", { class: "sm-cp-chip", text: `${SMART_CATS[it.cat]?.icon || "•"} ${stripSmartMarkers(it.title_ar)}` })
          ))
        )
      : null;

    rootEl.innerHTML = "";
    rootEl.append(
      el("div", { class: "sm-done-card step-enter" },
        el("div", { class: "sm-done-ico", text: acc >= 80 ? "🏆" : "💪" }),
        el("h2", { class: "sm-done-title", text: isDailyReview ? "خلّصت مراجعة اليوم!" : `قفّلت ${queue.length} من ${queue.length} معلومة!` }),
        el("p", { class: "sm-done-sub", text: `في ${fmtTime(elapsedSec)} فقط · دقة إجاباتك ${acc}%` }),
        el("div", { class: "sm-done-stats" },
          el("div", { class: "sm-done-stat" }, el("b", { text: `${acc}%` }), el("span", { text: "دقة الفهم" })),
          el("div", { class: "sm-done-stat" }, el("b", { text: fmtTime(elapsedSec) }), el("span", { text: "الوقت" })),
          el("div", { class: "sm-done-stat" }, el("b", { text: `🔥 ${stats.streak}` }), el("span", { text: "أيام متتالية" }))
        ),
        wrongList,
        el("div", { class: "sm-done-actions" },
          results.wrongItems.length
            ? el("button", {
                type: "button", class: "sm-start-btn",
                text: `🎯 راجع أخطائي فقط (${results.wrongItems.length})`,
                onclick: () => {
                  const retryItems = results.wrongItems.slice();
                  start({
                    container: rootEl,
                    planData: { ...planData, items: retryItems, checkpoints: [] },
                    categoryFilter: "all",
                    secondsPerItem,
                    startIndex: 0,
                    isDailyReview: true,
                    enableCheckpoints: false
                  });
                }
              })
            : null,
          !isDailyReview
            ? el("button", { type: "button", class: "secondary", text: "📥 تحميل الخطة PDF", onclick: () => onOpenPdf?.() })
            : null,
          el("button", { type: "button", class: "secondary", text: "← الرجوع لخريطة المحاضرة", onclick: () => onExitToMap?.() })
        )
      )
    );
  }

  function start({
    container, planData: pd, categoryFilter: cat = "all",
    secondsPerItem: secs = 120, startIndex = 0,
    isDailyReview: daily = false, enableCheckpoints: cpOn = true
  }) {
    stop();
    rootEl = container;
    planData = pd;
    categoryFilter = cat || "all";
    secondsPerItem = Math.max(0, Number(secs) || 0);
    enableCheckpoints = Boolean(cpOn);
    isDailyReview = Boolean(daily);
    queue = (categoryFilter === "all" ? (pd?.items || []) : (pd?.items || []).filter(i => i.cat === categoryFilter)).slice();
    if (!queue.length) {
      toast("مفيش معلومات في النوع ده حالياً", "warn");
      onExitToMap?.();
      return;
    }
    curIdx = Math.max(0, Math.min(queue.length - 1, Number(startIndex) || 0));
    sessionStartTs = Date.now();
    results = { answered: 0, correct: 0, wrongItems: [], bookmarkedIds: new Set() };
    renderCurrentItem();
  }

  return { start, stop };
}
