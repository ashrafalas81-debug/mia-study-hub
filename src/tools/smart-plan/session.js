// ==================== SMART PLAN: FOCUSED MICRO-LOOP SESSION RUNNER ====================
import { el, toast } from "../../core/dom-utils.js";
import { openJobPdfDoc } from "../../core/storage.js";
import { getSlideImageUrl } from "../../core/vision-ocr.js";
import { SMART_CATS, formatSmartHtml, stripSmartMarkers } from "./engine.js";
import { createCheckpointRenderer } from "./checkpoint.js";
import { getDailyStats, recordItemMastered, addReviewItem, removeReviewItem } from "./streak.js";

function fmtTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export function createSmartSessionRunner({ ctx, onExitToMap, onSaveProgress, onOpenPdf }) {
  let rootEl = null;
  let planData = null;
  let queue = [];
  let curIdx = 0;
  let secondsPerItem = 120;
  let categoryFilter = "all";
  let isDailyReview = false;
  let itemTimerId = null;
  let itemRemSec = 0;
  let sessionStartTs = 0;
  let results = { answered: 0, correct: 0, wrongItems: [], bookmarkedIds: new Set() };
  let pendingCheckpoint = null;

  const checkpointRenderer = createCheckpointRenderer({
    onComplete: () => {
      pendingCheckpoint = null;
      advanceAfterCheckpoint();
    },
    onSkip: () => {
      pendingCheckpoint = null;
      advanceAfterCheckpoint();
    }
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
    if (isDailyReview || categoryFilter !== "all") return null;
    const completedCount = idx + 1;
    const cps = planData?.checkpoints || [];
    const match = cps.find(c => c.after_count === completedCount);
    if (match) return match;
    if (completedCount % 5 === 0 && completedCount < queue.length) {
      const titles = queue.slice(Math.max(0, completedCount - 5), completedCount).map(x => stripSmartMarkers(x.title_ar));
      return {
        after_count: completedCount,
        question_ar: `بصوتك أو في سطرين، إزاي الـ 5 معلومات دول بيرتبطوا ببعض (${titles.slice(0, 3).join(" ← ")})؟`,
        key_points: titles.slice(0, 3)
      };
    }
    return null;
  }

  function goNext() {
    stopItemTimer();
    if (categoryFilter === "all" && !isDailyReview) {
      onSaveProgress?.({ lastIdx: Math.min(queue.length - 1, curIdx + 1) });
    }
    const cp = shouldTriggerCheckpointAfter(curIdx);
    if (cp) {
      pendingCheckpoint = cp;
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
      el("button", {
        type: "button",
        class: "studio-ghost-btn",
        text: "→ الخريطة",
        onclick: () => { stop(); onExitToMap?.(); }
      }),
      el("div", { class: "sm-focus-prog-wrap" },
        el("div", { class: "sm-focus-prog-lbl", text: `محطة ربط بعد ${curIdx + 1} من ${queue.length} معلومات` }),
        el("div", { class: "sm-prog-track" }, el("div", { class: "sm-prog-fill", style: `width:${pct}%` }))
      ),
      el("span", { class: "sm-timer-pill", text: "🎙️ تثبيت" })
    );

    const cpMount = el("div", {});
    rootEl.append(el("div", { class: "sm-focus-shell" }, topBar, cpMount));

    const recent = queue.slice(Math.max(0, curIdx - 4), curIdx + 1);
    checkpointRenderer.renderCheckpointCard(cpMount, {
      checkpoint: cp,
      recentItems: recent,
      indexLabel: `محطة ${cpNum}`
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
      title: "اضغط لتكبير السلايد"
    });
    im.onclick = () => im.classList.toggle("zoomed");
    slotEl.innerHTML = "";
    slotEl.append(im);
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
      title: "ثبّت المعلومة للمراجعة بكرة",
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
      el("button", {
        type: "button",
        class: "studio-ghost-btn",
        text: "→ الخريطة",
        onclick: () => { stop(); onExitToMap?.(); }
      }),
      el("div", { class: "sm-focus-prog-wrap" },
        el("div", { class: "sm-focus-prog-lbl", text: `${isDailyReview ? "مراجعة اليوم · " : ""}معلومة ${curIdx + 1} من ${queue.length}` }),
        el("div", { class: "sm-prog-track" }, el("div", { class: "sm-prog-fill", style: `width:${pct}%` }))
      ),
      timerPill
    );

    const thumbSlot = el("div", { class: "sm-thumb-slot", hidden: true });
    const askBtn = el("button", {
      type: "button",
      class: "tm-ask-slide-btn",
      text: "🩺 بسّطهالي",
      onclick: () => ctx.openInlineAsk({
        slideNum: item.slide,
        conceptTitle: item.title_ar,
        contextSnippet: (item.explain_points || []).join(" · "),
        prefill: `بسّطلي النقطة دي بمثال سهل: «${stripSmartMarkers(item.title_ar)}»`,
        autoSend: true
      })
    });

    const pointsList = el("ul", { class: "sm-points-list" },
      ...(item.explain_points || []).map(pt => el("li", { html: formatSmartHtml(pt) }))
    );

    const revealMount = el("div", { class: "sm-reveal-mount" });
    const nextLabel = shouldTriggerCheckpointAfter(curIdx)
      ? "🎙️ محطة الربط الصوتي ←"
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

    const quizBox = el("div", { class: "sm-quiz-box" });
    const skipLink = el("button", {
      type: "button",
      class: "sm-skip-link",
      text: "أظهر تريكاية الامتحان مباشرة ▾",
      onclick: () => {
        recordItemMastered();
        skipLink.hidden = true;
        showTrickAndNext("");
      }
    });

    if (item.quiz?.q && Array.isArray(item.quiz.options) && item.quiz.options.length >= 2) {
      quizBox.append(
        el("div", { class: "sm-quiz-hdr", text: "⚡ اختبر فهمك فوراً" }),
        el("div", { class: "sm-quiz-q", html: formatSmartHtml(item.quiz.q) })
      );
      const optBtns = [];
      let answeredThis = false;
      item.quiz.options.forEach((optTxt, oi) => {
        const b = el("button", {
          type: "button",
          class: "sm-opt-btn",
          onclick: () => {
            if (answeredThis) return;
            answeredThis = true;
            stopItemTimer();
            skipLink.hidden = true;
            results.answered += 1;
            const ok = oi === item.quiz.answer;
            optBtns.forEach((ob, bi) => {
              ob.disabled = true;
              if (bi === item.quiz.answer) ob.classList.add("right");
              else if (bi === oi) ob.classList.add("wrong");
            });
            recordItemMastered();
            if (ok) {
              results.correct += 1;
              if (isDailyReview) removeReviewItem(item.id);
              showTrickAndNext(`<b>✓ برافو!</b> ${formatSmartHtml(item.quiz.why_ar || "")}`, false);
            } else {
              if (!results.wrongItems.some(w => w.id === item.id)) results.wrongItems.push(item);
              addReviewItem(item, planData?.title || item.lectureTitle);
              showTrickAndNext(`<b>✕ ركّز فيها — اتضافت لمراجعة اليوم:</b> ${formatSmartHtml(item.quiz.why_ar || "")}`, true);
            }
          }
        },
          el("span", { class: "sm-opt-ltr", text: "ABC"[oi] || "•" }),
          el("span", { style: "flex:1;", html: formatSmartHtml(optTxt) })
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
      pointsList,
      thumbSlot,
      quizBox,
      skipLink,
      revealMount
    );

    rootEl.innerHTML = "";
    rootEl.append(el("div", { class: "sm-focus-shell" }, topBar, card));

    // Lazy slide diagram preview if this slide has a diagram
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
                type: "button",
                class: "sm-start-btn",
                text: `🎯 راجع أخطائي فقط (${results.wrongItems.length})`,
                onclick: () => {
                  const retryItems = results.wrongItems.slice();
                  start({
                    container: rootEl,
                    planData: { ...planData, items: retryItems, checkpoints: [] },
                    categoryFilter: "all",
                    secondsPerItem,
                    startIndex: 0,
                    isDailyReview: true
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

  function start({ container, planData: pd, categoryFilter: cat = "all", secondsPerItem: secs = 120, startIndex = 0, isDailyReview: daily = false }) {
    stop();
    rootEl = container;
    planData = pd;
    categoryFilter = cat || "all";
    secondsPerItem = Math.max(0, Number(secs) || 0);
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
    pendingCheckpoint = null;
    renderCurrentItem();
  }

  return { start, stop };
}
