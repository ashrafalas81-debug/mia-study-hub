// ==================== TRANSLATE ME — ISOLATED 3-STAGE INTERACTIVE SLIDE READER + A4 BOOK BUILDER ====================
import { $, el, hasAr, CACHE_VER, DEFAULT_SETTINGS, sha256, toast } from "../../core/dom-utils.js";
import { bidiHtml } from "../../core/text-bidi.js";
import { makeSpkBtn } from "../../core/speech.js";
import { safeTriggerPrint, downloadPagesAsDirectPdf } from "../../core/pdf-exporter.js";
import { refreshCostBadgesUI } from "../../core/cost-ledger.js";
import { store, openJobPdfDoc } from "../../core/storage.js";
import { requireApiAccess, ensureLiveModels, ProviderError, ERROR_TEXT } from "../../core/ai-client.js";
import { runPool } from "../../core/worker-pool.js";
import { analyzeDocument, ensureLazyBookDiagramsChecked, renderPage, renderSyntheticSlideCard } from "../../core/doc-extractor.js";
import { ensureSlidesReadyForTools, getSlideImageUrl } from "../../core/vision-ocr.js";
import { setStage, mountStudioLoader } from "../../core/studio-ui.js";
import { appState } from "../../state.js";
import { planBatches, translateBatch, recoverMissing, TYPE_LABEL, makeSmartQuiz } from "./engine.js";

export function initTranslateMeTool(ctx) {
  let TM_STUDIO_SLIDES = [];
  let TM_STUDIO_QUIZ = [];
  let TM_CUR_IDX = 0;
  let TM_STUDIO_TAB = "slides"; // "slides" | "quiz"
  let activeLoader = null;

  const fmt = ms => {
    const s = Math.round(ms / 1000);
    return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
  };

  function updateHead() {
    const j = appState.current?.job;
    if (!j) return;
    const p = appState.current.lastProgress;
    const total = p?.total || j.pages?.length || j.pageCount || 0;
    const done = p?.done ?? j.doneCount ?? 0;
    if (p) j.doneCount = Math.max(j.doneCount || 0, done);
    const pct = total ? Math.round((100 * done) / total) : 0;
    if ($("#bar")) $("#bar").style.width = total ? (100 * done / total).toFixed(1) + "%" : "0";
    if ($("#st-count")) $("#st-count").textContent = `${done} / ${total} سلايد`;
    if ($("#job-stage")) $("#job-stage").textContent = j.stage || "";
    activeLoader?.update({ pct: Math.max(8, Math.min(92, pct)), status: `تمت ترجمة ${done} من ${total} سلايد…` });
    const ready = (j.doneCount || done) > 0;
    if ($("#download")) $("#download").disabled = !ready;
    if ($("#btn-tm-direct-pdf")) $("#btn-tm-direct-pdf").disabled = !ready;
    if ($("#btn-preview")) $("#btn-preview").disabled = !ready;
    if ($("#btn-tm-vocab")) $("#btn-tm-vocab").disabled = !ready;
    if (j.timing?.totalMs && $("#st-time")) $("#st-time").textContent = fmt(j.timing.totalMs);
    refreshCostBadgesUI();
  }

  async function renderInteractiveSlideCard(idx) {
    const stage = $("#tm-reader-stage");
    if (!stage || !TM_STUDIO_SLIDES.length) return;
    TM_CUR_IDX = Math.max(0, Math.min(TM_STUDIO_SLIDES.length - 1, idx));
    const item = TM_STUDIO_SLIDES[TM_CUR_IDX];
    const { page, slide } = item;
    const job = appState.current.job;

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
          onclick: () => ctx.openInlineAsk({ slideNum: page.n, conceptTitle: titleAr })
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

    if ($("#tm-deck-counter")) $("#tm-deck-counter").textContent = `سلايد ${page.n} (${TM_CUR_IDX + 1} من ${TM_STUDIO_SLIDES.length})`;
    if ($("#tm-nav-pos")) $("#tm-nav-pos").textContent = `${TM_CUR_IDX + 1} / ${TM_STUDIO_SLIDES.length}`;
    if ($("#tm-prev-slide")) $("#tm-prev-slide").disabled = (TM_CUR_IDX === 0);
    if ($("#tm-next-slide")) $("#tm-next-slide").disabled = (TM_CUR_IDX >= TM_STUDIO_SLIDES.length - 1);
    for (const dBtn of document.querySelectorAll("#tm-deck-dots .deck-dot-pill")) {
      dBtn.classList.toggle("active", Number(dBtn.dataset.idx) === TM_CUR_IDX);
    }
  }

  function renderInteractiveQuizTab() {
    const stage = $("#tm-reader-stage");
    if (!stage) return;
    stage.innerHTML = "";
    if (!TM_STUDIO_QUIZ.length) {
      stage.append(el("div", { class: "tm-reader-card", style: "text-align:center;padding:30px;" },
        el("p", { class: "hint", text: "لا توجد أسئلة مصطلحات محفوظة لهذا الجزء بعد." })
      ));
      return;
    }

    const wrap = el("div", { style: "display:flex;flex-direction:column;gap:12px;" });
    TM_STUDIO_QUIZ.forEach((q, qi) => {
      const card = el("div", { class: "tm-reader-card" },
        el("div", { style: "display:flex;justify-content:space-between;align-items:center;font-size:12px;font-weight:800;color:#0284C7;margin-bottom:6px;" },
          el("span", { text: `سؤال ${qi + 1} من ${TM_STUDIO_QUIZ.length} · Slide ${q.slide || 1}` }),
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
    if ($("#tm-deck-counter")) $("#tm-deck-counter").textContent = `أسئلة المصطلحات (${TM_STUDIO_QUIZ.length})`;
  }

  function switchTmStudioTab(tab) {
    TM_STUDIO_TAB = tab === "quiz" ? "quiz" : "slides";
    $("#tm-tab-slides")?.classList.toggle("active", TM_STUDIO_TAB === "slides");
    $("#tm-tab-quiz")?.classList.toggle("active", TM_STUDIO_TAB === "quiz");
    $("#preview-wrap").hidden = true;
    const isSlides = TM_STUDIO_TAB === "slides";
    if ($("#tm-deck-dots")) $("#tm-deck-dots").hidden = !isSlides;
    if ($("#tm-deck-nav")) $("#tm-deck-nav").hidden = !isSlides || TM_STUDIO_SLIDES.length <= 1;
    if (isSlides) renderInteractiveSlideCard(TM_CUR_IDX);
    else renderInteractiveQuizTab();
  }

  async function openTranslateStudio() {
    const job = appState.current?.job;
    if (!job) return;
    const allSlides = await store.allSlides(job.id);
    const byN = new Map(allSlides.map(s => [s.n, s]));
    const allPages = job.pages || [];
    const rf = appState.range.from || 1;
    const rt = appState.range.to || allPages.length;

    let pagesInRange = allPages.filter(p => p.n >= rf && p.n <= rt && byN.get(p.n)?.done);
    if (!pagesInRange.length) {
      pagesInRange = allPages.filter(p => byN.get(p.n)?.done);
    }
    if (!pagesInRange.length) {
      setStage("#job", "setup");
      return;
    }

    TM_STUDIO_SLIDES = pagesInRange.map(p => ({ page: p, slide: byN.get(p.n) }));
    const rangeKey = `${rf}-${rt}`;
    TM_STUDIO_QUIZ = job.quizzesByRange?.[rangeKey] || job.quiz || [];
    if ($("#tm-tab-quiz")) $("#tm-tab-quiz").hidden = TM_STUDIO_QUIZ.length === 0;

    const dotsBox = $("#tm-deck-dots");
    if (dotsBox) {
      dotsBox.innerHTML = "";
      TM_STUDIO_SLIDES.forEach((it, idx) => {
        dotsBox.append(el("button", {
          type: "button",
          class: "deck-dot-pill" + (idx === 0 ? " active" : ""),
          "data-idx": String(idx),
          text: `سلايد ${it.page.n}`,
          onclick: () => {
            renderInteractiveSlideCard(idx);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }
        }));
      });
    }

    setStage("#job", "studio");
    updateHead();
    TM_CUR_IDX = 0;
    switchTmStudioTab("slides");
  }

  async function openJob(job, start = false) {
    ctx.leaveAll();
    job.pages ||= await store.getPages(job.id);
    appState.current = { job, ctl: null, lastProgress: null, startTime: 0, startDone: 0 };
    ctx.showView("job");
    $("#job-title").textContent = job.title;
    $("#job-sub").textContent = `اختر الجزء المطلوب ترجمته من إجمالي ${job.pageCount || job.pages?.length || "?"} سلايد`;
    $("#job-error").hidden = true;
    $("#preview-wrap").hidden = true;
    $("#dl-status").textContent = "";

    await ctx.syncAllRangeUIs();
    updateHead();
    ctx.refreshVocabAvailability();

    const doneSet = new Set(await store.doneSlides(job.id));
    const rf = appState.range.from || 1;
    const rt = appState.range.to || (job.pages?.length || 1);
    let allRangeDone = rt >= rf;
    for (let n = rf; n <= rt; n++) {
      if (!doneSet.has(n)) { allRangeDone = false; break; }
    }

    if ($("#tm-open-existing-btn")) $("#tm-open-existing-btn").hidden = !(doneSet.size > 0);
    const resumable = ["paused", "partial", "failed"].includes(job.state) && !allRangeDone;
    $("#resume").hidden = !resumable;

    if (start) {
      runCurrent();
    } else if (allRangeDone && doneSet.size > 0) {
      await openTranslateStudio();
    } else {
      setStage("#job", "setup");
    }
  }

  async function runCurrent() {
    if (!requireApiAccess()) return;
    const job = appState.current.job;
    const isPdfJob = (job.fileKind || "pdf") === "pdf";
    const file = isPdfJob
      ? (appState.picked?.id === job.id && (appState.picked.fileBlob || appState.picked.bytes) ? (appState.picked.fileBlob || appState.picked.bytes) : await store.getFile(job.id))
      : null;
    if (isPdfJob && !file) {
      setStage("#job", "setup");
      $("#job-error").textContent = "الملف الأصلي غير موجود — ارفعه مرة أخرى.";
      $("#job-error").hidden = false;
      return;
    }

    const maxPageLim = job.pages?.length || job.pageCount || DEFAULT_SETTINGS.maxPages;
    const rangeFrom = Math.max(1, parseInt($("#tm-from")?.value, 10) || appState.range.from || 1);
    const rangeTo = Math.min(maxPageLim, Math.max(rangeFrom, parseInt($("#tm-to")?.value, 10) || appState.range.to || maxPageLim));
    ctx.setRangeSelection(rangeFrom, rangeTo);

    const ctl = new AbortController(); appState.current.ctl = ctl;
    let wakeLock = null;
    try { wakeLock = await navigator.wakeLock?.request("screen"); } catch {}
    $("#job-error").hidden = true;
    $("#tm-start-range").disabled = true;

    const t0 = Date.now();
    appState.current.startTime = t0;
    const rangeTotal = rangeTo - rangeFrom + 1;

    // ISOLATED STAGE 2: Setup vanishes 100%, Sapphire Loader appears ALONE!
    setStage("#job", "loading");
    activeLoader = mountStudioLoader($("#tm-loader-mount"), {
      worldKey: "tm",
      title: `جاري ترجمة السلايدات (${rangeFrom}–${rangeTo})…`,
      milestones: ["قراءة السلايدات والرسومات", "الترجمة الطبية سطراً بسطر", "تجهيز القاموس والأسئلة"],
      onCancel: () => ctl.abort()
    });

    const initDoneSet = new Set(await store.doneSlides(job.id));
    let doneInRangeInit = 0;
    for (let n = rangeFrom; n <= rangeTo; n++) if (initDoneSet.has(n)) doneInRangeInit++;
    appState.current.startDone = doneInRangeInit;
    appState.current.lastProgress = { done: doneInRangeInit, total: rangeTotal };

    let doc = null;
    try {
      await ensureLiveModels(false);

      const s = ctx.getSettings();
      const lanes = s.lanes.map(l => ({ ...l, id: l.id + ":" + l.model, accepts: t => !t.vision || l.vision !== false }));
      const textFallbacks = lanes.filter(l => !l.vision).map(l => l.model);

      if (isPdfJob) doc = await openJobPdfDoc(job.id);
      job.pages ||= await store.getPages(job.id);
      if (!job.pages && doc) {
        job.pages = await analyzeDocument(doc, n => activeLoader?.update({ status: `قراءة الصفحات… ${n} / ${doc.numPages}` }));
        await store.putPages(job.id, job.pages);
      }

      const rangePages = job.pages.filter(p => p.n >= rangeFrom && p.n <= rangeTo);
      if (doc) await ensureLazyBookDiagramsChecked(doc, rangePages);

      if (!isPdfJob && job.fileKind !== "images") {
        for (const p of rangePages) {
          const hasImg = await store.getImage(job.id, p.n);
          if (!hasImg) {
            const cardImg = await renderSyntheticSlideCard(p.n, job.pages.length, p.segments || [], [], job.fileKind.toUpperCase());
            await store.putImage(job.id, p.n, cardImg);
          }
        }
      }

      const pureVisualNoSegs = rangePages.filter(p => p.slideType === "pure_image" && (!p.segments || !p.segments.length));
      if (pureVisualNoSegs.length && appState.picked?.id === job.id) {
        await ensureSlidesReadyForTools(pureVisualNoSegs.map(p => p.n), msg => activeLoader?.update({ status: msg }));
        job.pages = appState.picked.analyzedPages;
      }

      const freshRangePages = job.pages.filter(p => p.n >= rangeFrom && p.n <= rangeTo);

      const renderImagesPromise = (async () => {
        if (!doc) return;
        for (const p of freshRangePages) {
          if (ctl.signal.aborted || appState.current?.job?.id !== job.id) break;
          const existing = await store.getImage(job.id, p.n);
          if (!existing || existing.width < s.imageLongEdge * 0.85) {
            try {
              const big = await renderPage(doc, p.n, s.imageLongEdge, 0.78);
              await store.putImage(job.id, p.n, big);
            } catch {}
          }
        }
      })();

      const done = new Set(await store.doneSlides(job.id));
      const todo = freshRangePages.filter(p => !done.has(p.n));
      const readDiag = job.readDiagrams !== false;
      const batches = planBatches(todo, readDiag);
      const countDoneInRange = () => freshRangePages.filter(p => done.has(p.n)).length;

      const results = await runPool(
        batches.map(b => ({ batch: b, vision: b.some(p => p.needsVision) })),
        lanes,
        async (task, lane) => {
          const { batch } = task, images = {};
          await Promise.all(batch.map(async p => {
            if (p.needsVision && !task.forceTextOnly && lane.vision !== false) {
              if (doc) {
                const sm = await renderPage(doc, p.n, s.modelImageEdge, s.modelImageQuality);
                images[p.n] = sm.jpeg;
              } else {
                const storedImg = await store.getImage(job.id, p.n);
                if (storedImg?.bytes) images[p.n] = storedImg.bytes;
              }
            }
          }));

          const cacheKeys = await Promise.all(batch.map(async p => sha256([
            CACHE_VER, JSON.stringify(p.segments.map(x => [x.id, x.en])),
            p.needsVision && images[p.n] ? await sha256(images[p.n]) : ""
          ].join("|"))));
          const cachedList = await Promise.all(cacheKeys.map(ck => store.getCache(ck)));
          const needBatch = batch.filter((p, i) => !cachedList[i]);

          let fresh = {}, usage = null;
          if (needBatch.length) {
            const fb = lane.vision ? [lane.model] : textFallbacks;
            ({ results: fresh, usage } = await translateBatch({ batch: needBatch, images, route: lane, fallbacks: fb, signal: ctl.signal, lectureTitle: job.title }));
            if (usage) job.usage.push(usage);
          }

          for (const [i, p] of batch.entries()) {
            let r = cachedList[i] ? { ...cachedList[i], fromCache: true } : fresh[p.n];
            if (!r) throw new ProviderError("bad_output", ERROR_TEXT.bad_output);
            if (!r.fromCache && r.missing?.length) {
              try {
                const { result: rr, usage: u2 } = await recoverMissing({ page: p, missing: r.missing, route: lane, fallbacks: textFallbacks, signal: ctl.signal, lectureTitle: job.title });
                if (u2) job.usage.push(u2);
                Object.assign(r.rows, rr.rows);
                r.missing = r.missing.filter(id => !rr.rows[id]);
              } catch (e) { if (e.code === "aborted") throw e; }
            }
            if (!r.fromCache && !r.missing?.length) await store.putCache(cacheKeys[i], r);
            if (p.needsVision && !p.ocrText && (r.idea || r.terms?.length)) {
              const termSummary = (r.terms || []).map(t => `${t.en}: ${t.ar}`).join(" | ");
              p.ocrText = [r.idea || "", termSummary].filter(Boolean).join("\n").trim();
            }
            const slide = { n: p.n, segments: p.segments, needsVision: p.needsVision, done: true, title_ar: r.title_ar, rows: r.rows, terms: r.terms, idea: r.idea, model: lane.model };
            await store.putSlide(job.id, slide);
            done.add(p.n);
          }
          appState.current.lastProgress = { done: countDoneInRange(), total: freshRangePages.length };
          job.doneCount = done.size;
          updateHead();
          await store.saveJob(job, true);
          return batch.map(p => p.n);
        },
        {
          signal: ctl.signal,
          maxAttempts: 3,
          onEvent: e => {
            if (e.type === "split") activeLoader?.update({ status: "جاري تقسيم السلايدات الصعبة وإعادة المحاولة بسرعة…" });
            else if (e.type === "retry") activeLoader?.update({ status: "إعادة محاولة سريعة تلقائياً…" });
          }
        }
      );

      const failed = results.filter(r => r && r.error);
      if (ctl.signal.aborted) {
        job.state = "paused";
        activeLoader?.stop(); activeLoader = null;
        if (done.size > 0) await openTranslateStudio();
        else setStage("#job", "setup");
      } else {
        activeLoader?.update({ pct: 94, status: "جاري تجهيز قاموس المصطلحات والأسئلة…", activeMilestone: 2 });
        const allStoredSlides = await store.allSlides(job.id);
        const rangeSlides = allStoredSlides.filter(sl => sl.n >= rangeFrom && sl.n <= rangeTo);
        renderImagesPromise.catch(() => {});
        const qs = await makeSmartQuiz(rangeSlides, lanes, ctl.signal).catch(() => []);
        job.quiz = qs;
        job.quizzesByRange = job.quizzesByRange || {};
        job.quizzesByRange[`${rangeFrom}-${rangeTo}`] = qs;
        job.doneCount = done.size;
        job.state = failed.length ? "partial" : (done.size >= job.pages.length ? "complete" : "partial");
        job.timing.totalMs = Date.now() - t0;

        await store.putPages(job.id, job.pages);
        if (appState.picked?.id === job.id) {
          appState.picked.analyzedPages = job.pages;
          ctx.invalidateAskCache?.();
        }
        await store.saveJob(job, true);
        await ctx.syncAllRangeUIs();
        await ctx.refreshVocabAvailability();
        activeLoader?.stop(); activeLoader = null;

        if (done.size > 0) {
          await openTranslateStudio();
        } else {
          setStage("#job", "setup");
          if (failed.length) {
            $("#job-error").textContent = failed[0].error?.message || "تعذّر إكمال الترجمة حالياً — حاول مرة أخرى.";
            $("#job-error").hidden = false;
          }
        }
      }
    } catch (e) {
      job.state = "failed";
      activeLoader?.stop(); activeLoader = null;
      setStage("#job", "setup");
      $("#job-error").textContent = e.message || "حدثت مشكلة في الاتصال";
      $("#job-error").hidden = false;
      await store.saveJob(job, true);
    } finally {
      activeLoader?.stop(); activeLoader = null;
      if (doc) { try { await doc.destroy(); } catch {} }
      try { await wakeLock?.release(); } catch {}
      $("#tm-start-range").disabled = false;
      $("#resume").hidden = job.state === "complete";
      updateHead();
    }
  }

  if ($("#pause")) $("#pause").onclick = () => { appState.current?.ctl?.abort(); };
  if ($("#resume")) $("#resume").onclick = () => runCurrent();
  if ($("#tm-start-range")) $("#tm-start-range").onclick = () => runCurrent();
  if ($("#tm-edit-setup")) $("#tm-edit-setup").onclick = () => setStage("#job", "setup");
  if ($("#tm-open-existing-btn")) $("#tm-open-existing-btn").onclick = () => openTranslateStudio();
  if ($("#tm-tab-slides")) $("#tm-tab-slides").onclick = () => switchTmStudioTab("slides");
  if ($("#tm-tab-quiz")) $("#tm-tab-quiz").onclick = () => switchTmStudioTab("quiz");
  if ($("#tm-prev-slide")) {
    $("#tm-prev-slide").onclick = () => {
      if (TM_CUR_IDX > 0) { renderInteractiveSlideCard(TM_CUR_IDX - 1); window.scrollTo({ top: 0, behavior: "smooth" }); }
    };
  }
  if ($("#tm-next-slide")) {
    $("#tm-next-slide").onclick = () => {
      if (TM_CUR_IDX < TM_STUDIO_SLIDES.length - 1) { renderInteractiveSlideCard(TM_CUR_IDX + 1); window.scrollTo({ top: 0, behavior: "smooth" }); }
    };
  }

  // ==================== A4 LANDSCAPE PDF BOOK BUILDER ====================
  async function buildBookElement(targetContainer, { withAudioButtons = false } = {}) {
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
        if (withAudioButtons && slideNum) {
          rightHead.append(el("button", {
            type: "button",
            class: "tm-ask-slide-btn no-print",
            text: `🩺 اسأل دكتورك في سلايد ${slideNum}`,
            onclick: e => {
              e.stopPropagation();
              ctx.openInlineAsk({ slideNum, conceptTitle: titleAr || `Slide ${slideNum}` });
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

  async function openPreview() {
    const btn = $("#btn-preview"), wrap = $("#preview-wrap"), stage = $("#preview-stage");
    if (!btn || !wrap || !stage) return;
    btn.disabled = true;
    try {
      const temp = document.createElement("div");
      const totalPgs = await buildBookElement(temp, { withAudioButtons: true });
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

  async function triggerPrintPdf() {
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

  if ($("#btn-preview")) $("#btn-preview").onclick = openPreview;
  if ($("#preview-close-btn")) $("#preview-close-btn").onclick = () => { $("#preview-wrap").hidden = true; };
  if ($("#download")) $("#download").onclick = triggerPrintPdf;
  if ($("#preview-dl-btn")) $("#preview-dl-btn").onclick = triggerPrintPdf;
  if ($("#btn-tm-direct-pdf")) {
    $("#btn-tm-direct-pdf").onclick = async () => {
      const btn = $("#btn-tm-direct-pdf"), st = $("#dl-status");
      const pb = $("#print-book");
      await buildBookElement(pb, { withAudioButtons: false });
      await downloadPagesAsDirectPdf({
        pagesContainer: pb,
        orientation: "landscape",
        fileName: `${appState.current?.job?.title || "Translate_Me"}_Slides_${appState.range.from}-${appState.range.to}.pdf`,
        statusEl: st,
        btnEl: btn
      });
    };
  }
  if ($("#btn-tm-ask")) $("#btn-tm-ask").onclick = () => ctx.openInlineAsk({ slideNum: TM_STUDIO_SLIDES[TM_CUR_IDX]?.page?.n || appState.range.from || 1 });

  return { openJob, updateHead, runCurrent };
}
