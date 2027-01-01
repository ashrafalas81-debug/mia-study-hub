// ==================== TRANSLATE ME — ORCHESTRATOR ====================
import { $, el, CACHE_VER, DEFAULT_SETTINGS, sha256 } from "../../core/dom-utils.js";
import { downloadPagesAsDirectPdf } from "../../core/pdf-exporter.js";
import { refreshCostBadgesUI } from "../../core/cost-ledger.js";
import { store, openJobPdfDoc } from "../../core/storage.js";
import { requireApiAccess, ensureLiveModels, ProviderError, ERROR_TEXT } from "../../core/ai-client.js";
import { runPool } from "../../core/worker-pool.js";
import { analyzeDocument, ensureLazyBookDiagramsChecked, renderPage, renderSyntheticSlideCard } from "../../core/doc-extractor.js";
import { ensureSlidesReadyForTools } from "../../core/vision-ocr.js";
import { setStage, mountStudioLoader } from "../../core/studio-ui.js";
import { appState } from "../../state.js";
import { planBatches, translateBatch, recoverMissing, makeSmartQuiz } from "./engine.js";
import { renderInteractiveSlideCard, renderInteractiveQuizTab } from "./reader.js";
import { buildBookElement, openPreview, triggerPrintPdf } from "./pdf.js";

export function initTranslateMeTool(ctx) {
  let TM_STUDIO_SLIDES = [];
  let TM_STUDIO_QUIZ = [];
  let TM_CUR_IDX = 0;
  let TM_STUDIO_TAB = "slides";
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

  async function showSlide(idx) {
    TM_CUR_IDX = await renderInteractiveSlideCard({
      slides: TM_STUDIO_SLIDES,
      curIdx: idx,
      job: appState.current.job,
      openInlineAsk: ctx.openInlineAsk
    });
    if (appState.current?.job) {
      appState.current.job.tmLastIdx = TM_CUR_IDX;
      appState.current.job.tmLastTab = TM_STUDIO_TAB;
      store.saveJob(appState.current.job, true).catch(() => {});
    }
  }

  function switchTmStudioTab(tab) {
    TM_STUDIO_TAB = tab === "quiz" ? "quiz" : "slides";
    if (appState.current?.job) {
      appState.current.job.tmLastTab = TM_STUDIO_TAB;
      store.saveJob(appState.current.job, true).catch(() => {});
    }
    $("#tm-tab-slides")?.classList.toggle("active", TM_STUDIO_TAB === "slides");
    $("#tm-tab-quiz")?.classList.toggle("active", TM_STUDIO_TAB === "quiz");
    $("#preview-wrap").hidden = true;
    const isSlides = TM_STUDIO_TAB === "slides";
    if ($("#tm-deck-dots")) $("#tm-deck-dots").hidden = !isSlides;
    if ($("#tm-deck-nav")) $("#tm-deck-nav").hidden = !isSlides || TM_STUDIO_SLIDES.length <= 1;
    if (isSlides) showSlide(TM_CUR_IDX);
    else renderInteractiveQuizTab(TM_STUDIO_QUIZ);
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
            showSlide(idx);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }
        }));
      });
    }

    setStage("#job", "studio");
    updateHead();
    const savedIdx = Number(job.tmLastIdx);
    TM_CUR_IDX = Number.isFinite(savedIdx) ? Math.max(0, Math.min(TM_STUDIO_SLIDES.length - 1, savedIdx)) : 0;
    const savedTab = job.tmLastTab === "quiz" && TM_STUDIO_QUIZ.length > 0 ? "quiz" : "slides";
    switchTmStudioTab(savedTab);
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
      if (TM_CUR_IDX > 0) { showSlide(TM_CUR_IDX - 1); window.scrollTo({ top: 0, behavior: "smooth" }); }
    };
  }
  if ($("#tm-next-slide")) {
    $("#tm-next-slide").onclick = () => {
      if (TM_CUR_IDX < TM_STUDIO_SLIDES.length - 1) { showSlide(TM_CUR_IDX + 1); window.scrollTo({ top: 0, behavior: "smooth" }); }
    };
  }

  if ($("#btn-preview")) $("#btn-preview").onclick = () => openPreview({ openInlineAsk: ctx.openInlineAsk });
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
