// ==================== TOOL: TEST ME — ORCHESTRATOR ====================
import { $, toast, DEFAULT_SETTINGS } from "../../core/dom-utils.js";
import { shuffleOptionsSafe, norm } from "../../core/text-bidi.js";
import { exportFlowBlocksToDirectPdf } from "../../core/pdf-exporter.js";
import { store, openJobPdfDoc } from "../../core/storage.js";
import { requireApiAccess } from "../../core/ai-client.js";
import { renderPage } from "../../core/doc-extractor.js";
import { ensureSlidesReadyForTools, getSlideImageUrl } from "../../core/vision-ocr.js";
import { setStage, mountStudioLoader } from "../../core/studio-ui.js";
import { appState } from "../../state.js";
import { exDifficultyInstruction, exTypeInstruction, callExOR } from "./engine.js";
import { createExamArena } from "./arena.js";
import { renderSubmittedExamReportAndList, triggerExamBuildDomOnly } from "./report.js";

function resolveAnswerIndex(q, baseOpts) {
  const raw = q?.answer_index !== undefined && q?.answer_index !== null ? q.answer_index : q?.answer;
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0 && raw < baseOpts.length) {
    return Math.floor(raw);
  }
  const str = String(raw ?? "").trim();
  if (/^\d+$/.test(str)) {
    const n = Number(str);
    if (n >= 0 && n < baseOpts.length) return n;
  }
  const ltrMatch = str.match(/^([A-Da-d])(?:\b|[.)\-:])/);
  if (ltrMatch) {
    const idx = "ABCD".indexOf(ltrMatch[1].toUpperCase());
    if (idx >= 0 && idx < baseOpts.length) return idx;
  }
  if (baseOpts.length === 2 && /^(true|false)$/i.test(str)) {
    return /^true$/i.test(str) ? 0 : 1;
  }
  const low = str.toLowerCase();
  if (low) {
    const txtIdx = baseOpts.findIndex(o => {
      const ol = String(o || "").toLowerCase();
      return ol === low || ol.includes(low) || (ol.length >= 4 && low.includes(ol));
    });
    if (txtIdx >= 0) return txtIdx;
  }
  return 0;
}

export function initTestMeTool(ctx) {
  let EXAM_STATE = {
    questions: [], answers: {}, flags: new Set(), curIdx: 0, submitted: false,
    feedback: "end", allowTr: true,
    timerId: null, startTime: 0, elapsedSec: 0, limitSec: 0, remSec: 0,
    title: "", from: 1, to: 1, isRemedial: false
  };
  let EXAM_SLIDE_IMG_MAP = new Map();

  async function persistExamState() {
    if (!appState.picked?.job || !EXAM_STATE.questions.length) return;
    appState.picked.job.examSession = {
      questions: EXAM_STATE.questions,
      answers: EXAM_STATE.answers,
      flags: [...EXAM_STATE.flags],
      curIdx: EXAM_STATE.curIdx,
      submitted: EXAM_STATE.submitted,
      feedback: EXAM_STATE.feedback,
      allowTr: EXAM_STATE.allowTr,
      startTime: EXAM_STATE.startTime,
      elapsedSec: EXAM_STATE.elapsedSec || 0,
      limitSec: EXAM_STATE.limitSec,
      remSec: EXAM_STATE.remSec,
      title: EXAM_STATE.title,
      from: EXAM_STATE.from,
      to: EXAM_STATE.to,
      isRemedial: EXAM_STATE.isRemedial
    };
    await store.saveJob(appState.picked.job, true);
  }

  function stopExamTimer() {
    if (EXAM_STATE.timerId) { clearInterval(EXAM_STATE.timerId); EXAM_STATE.timerId = null; }
  }
  function closeExamFullscreen() {
    $("#ex-fs").hidden = true;
    $("#ex-map-drawer").hidden = true;
    document.body.style.overflow = "";
  }

  async function finalizeExam() {
    if (EXAM_STATE.submitted) return;
    EXAM_STATE.submitted = true;
    EXAM_STATE.elapsedSec = Math.max(1, Math.round((Date.now() - (EXAM_STATE.startTime || Date.now())) / 1000));
    stopExamTimer();
    closeExamFullscreen();
    renderSubmittedExamReportAndList({
      examState: EXAM_STATE,
      slideImgMap: EXAM_SLIDE_IMG_MAP,
      onRemedial: weakSlides => startTestMe({ remedialSlides: weakSlides })
    });
    await persistExamState();
  }

  const arena = createExamArena({
    getState: () => EXAM_STATE,
    getSlideImgMap: () => EXAM_SLIDE_IMG_MAP,
    persistExamState,
    stopExamTimer,
    finalizeExam
  });

  async function warmExamSlideImages(slideNums) {
    EXAM_SLIDE_IMG_MAP = new Map();
    if (!appState.picked?.job || !slideNums?.length) return;
    const uniqueNums = [...new Set(slideNums.map(Number).filter(n => n >= 1))];
    if (!uniqueNums.length) return;
    let pdfDoc = null;
    if (appState.picked.fileKind === "pdf") {
      try { pdfDoc = await openJobPdfDoc(appState.picked.job.id); } catch {}
    }
    try {
      for (const sn of uniqueNums) {
        const u = await getSlideImageUrl(appState.picked.job.id, sn, pdfDoc);
        if (u) EXAM_SLIDE_IMG_MAP.set(sn, u);
      }
    } finally {
      if (pdfDoc) { try { await pdfDoc.destroy(); } catch {} }
    }
  }

  async function refreshExamResumeUI() {
    const sess = appState.picked?.job?.examSession;
    const banner = $("#ex-resume-banner");
    const savedRepBtn = $("#ex-open-saved-report-btn");
    if (sess && sess.questions?.length && !sess.submitted) {
      const ansCount = Object.keys(sess.answers || {}).length;
      $("#ex-resume-txt").textContent = `⚡ لديك امتحان محفوظ (${ansCount} من ${sess.questions.length} سؤال)`;
      banner.hidden = false;
      if (savedRepBtn) savedRepBtn.hidden = true;
      setStage("#view-ex", "setup");
    } else if (sess && sess.submitted && sess.questions?.length) {
      banner.hidden = true;
      if (savedRepBtn) savedRepBtn.hidden = false;
      EXAM_STATE = { ...sess, flags: new Set(sess.flags || []), timerId: null };
      await warmExamSlideImages(EXAM_STATE.questions.filter(q => q.is_visual).map(q => q.slide));
      renderSubmittedExamReportAndList({
        examState: EXAM_STATE,
        slideImgMap: EXAM_SLIDE_IMG_MAP,
        onRemedial: weakSlides => startTestMe({ remedialSlides: weakSlides })
      });
    } else {
      banner.hidden = true;
      if (savedRepBtn) savedRepBtn.hidden = true;
      setStage("#view-ex", "setup");
    }
  }

  if ($("#ex-new-exam-btn")) $("#ex-new-exam-btn").onclick = () => setStage("#view-ex", "setup");
  if ($("#ex-open-saved-report-btn")) {
    $("#ex-open-saved-report-btn").onclick = () => {
      if (EXAM_STATE.questions?.length && EXAM_STATE.submitted) setStage("#view-ex", "studio");
    };
  }

  for (const sc of document.querySelectorAll("#ex-style-cards .choice-card")) {
    sc.onclick = () => {
      document.querySelectorAll("#ex-style-cards .choice-card").forEach(b => b.classList.remove("active"));
      sc.classList.add("active");
      if ($("#ex-feedback")) $("#ex-feedback").value = sc.dataset.fb || "end";
      if ($("#ex-timer-mode")) {
        $("#ex-timer-mode").value = sc.dataset.tmr || "auto";
        if ($("#ex-custom-mins-wrap")) $("#ex-custom-mins-wrap").hidden = true;
      }
    };
  }

  $("#ex-resume-btn").onclick = async () => {
    const sess = appState.picked?.job?.examSession;
    if (!sess?.questions?.length) return;
    EXAM_STATE = { ...sess, flags: new Set(sess.flags || []), timerId: null };
    await warmExamSlideImages(EXAM_STATE.questions.filter(q => q.is_visual).map(q => q.slide));
    $("#ex-resume-banner").hidden = true;
    $("#ex-fs").hidden = false;
    document.body.style.overflow = "hidden";
    if (EXAM_STATE.limitSec > 0 && EXAM_STATE.remSec > 0) arena.startExamCountdown();
    else $("#ex-fs-timer").hidden = true;
    arena.renderFullscreenQuestion();
  };
  $("#ex-discard-btn").onclick = async () => {
    if (appState.picked?.job) {
      appState.picked.job.examSession = null;
      await store.saveJob(appState.picked.job, true);
    }
    $("#ex-resume-banner").hidden = true;
  };

  window.addEventListener("keydown", e => {
    if ($("#ex-fs").hidden || !$("#ex-map-drawer").hidden) return;
    if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
    const q = EXAM_STATE.questions[EXAM_STATE.curIdx];
    if (!q) return;
    const k = e.key.toLowerCase();
    if (["1", "2", "3", "4", "a", "b", "c", "d"].includes(k)) {
      const idx = "1234".includes(k) ? Number(k) - 1 : "abcd".indexOf(k);
      if (idx >= 0 && idx < q.options.length && !EXAM_STATE.submitted) {
        if (!(EXAM_STATE.feedback === "instant" && EXAM_STATE.answers[EXAM_STATE.curIdx] !== undefined)) {
          EXAM_STATE.answers[EXAM_STATE.curIdx] = idx;
          persistExamState();
          arena.renderFullscreenQuestion();
        }
      }
    } else if (e.key === "ArrowLeft") {
      if (EXAM_STATE.curIdx < EXAM_STATE.questions.length - 1) {
        EXAM_STATE.curIdx++; persistExamState(); arena.renderFullscreenQuestion();
      }
    } else if (e.key === "ArrowRight") {
      if (EXAM_STATE.curIdx > 0) {
        EXAM_STATE.curIdx--; persistExamState(); arena.renderFullscreenQuestion();
      }
    } else if (k === "f") {
      if (EXAM_STATE.flags.has(EXAM_STATE.curIdx)) EXAM_STATE.flags.delete(EXAM_STATE.curIdx);
      else EXAM_STATE.flags.add(EXAM_STATE.curIdx);
      persistExamState();
      arena.renderFullscreenQuestion();
    }
  });

  for (const ch of document.querySelectorAll("#ex-count-chips .ex-chip")) {
    ch.onclick = () => {
      document.querySelectorAll("#ex-count-chips .ex-chip").forEach(b => b.classList.remove("active"));
      ch.classList.add("active");
      $("#ex-count").value = ch.dataset.val;
    };
  }
  if ($("#ex-timer-mode")) {
    $("#ex-timer-mode").onchange = () => { $("#ex-custom-mins-wrap").hidden = $("#ex-timer-mode").value !== "custom"; };
  }
  if ($("#ex-cancel")) $("#ex-cancel").onclick = () => { appState.toolAbort?.abort(); };
  $("#ex-fs-exit").onclick = async () => {
    stopExamTimer();
    await persistExamState();
    closeExamFullscreen();
    refreshExamResumeUI();
    toast("تم حفظ إجاباتك — يمكنك الاستكمال في أي وقت");
  };
  $("#ex-fs-map-btn").onclick = () => { arena.renderExamMap(); $("#ex-map-drawer").hidden = false; };
  $("#ex-map-close").onclick = () => { $("#ex-map-drawer").hidden = true; };
  $("#ex-map-drawer").onclick = e => { if (e.target.id === "ex-map-drawer") $("#ex-map-drawer").hidden = true; };

  $("#ex-fs-prev").onclick = () => {
    if (EXAM_STATE.curIdx > 0) { EXAM_STATE.curIdx--; persistExamState(); arena.renderFullscreenQuestion(); }
  };
  $("#ex-fs-next").onclick = () => {
    if (EXAM_STATE.curIdx < EXAM_STATE.questions.length - 1) {
      EXAM_STATE.curIdx++; persistExamState(); arena.renderFullscreenQuestion();
    } else {
      arena.confirmAndSubmitExam();
    }
  };
  $("#ex-fs-submit").onclick = () => arena.confirmAndSubmitExam();

  async function startTestMe({ remedialSlides = null } = {}) {
    if (!appState.picked) return;
    if (!requireApiAccess()) return;

    let from = 1, to = appState.picked.pages, count = 10, targetNums = [];
    if (remedialSlides && remedialSlides.length) {
      targetNums = [...new Set(remedialSlides.map(Number))];
      from = Math.min(...targetNums);
      to = Math.max(...targetNums);
      count = Math.min(12, Math.max(5, targetNums.length * 2));
    } else {
      from = Math.max(1, parseInt($("#ex-from").value) || 1);
      to = Math.min(appState.picked.pages, parseInt($("#ex-to").value) || appState.picked.pages);
      if (from > to) { toast("رقم البداية أكبر من النهاية", "warn"); return; }
      for (let n = from; n <= to; n++) targetNums.push(n);
      count = parseInt($("#ex-count").value) || 10;
    }

    const diff = $("#ex-diff").value;
    const typeKey = remedialSlides ? "smart_mix" : $("#ex-type").value;
    const feedback = remedialSlides ? "instant" : $("#ex-feedback").value;
    const timerMode = remedialSlides ? "none" : $("#ex-timer-mode").value;
    const allowTr = $("#ex-allow-tr").checked;
    const reasoningEffort = /صعب/.test(diff) ? "low" : "minimal";

    stopExamTimer();
    appState.toolAbort = new AbortController();
    const sig = appState.toolAbort.signal;
    $("#ex-run").disabled = true;

    setStage("#view-ex", "loading");
    const loader = mountStudioLoader($("#ex-loader-mount"), {
      worldKey: "ex",
      title: remedialSlides ? "جاري تحضير أسئلة نقاط الضعف…" : `جاري تحضير امتحانك (${count} سؤال)…`,
      milestones: ["قراءة السلايدات", "صياغة الأسئلة والاختيارات", "فتح اللجنة التفاعلية"],
      onCancel: () => appState.toolAbort?.abort()
    });

    try {
      const allSlides = await ensureSlidesReadyForTools(targetNums, msg => {
        $("#ex-status").textContent = msg;
        loader?.update({ status: msg });
      }, { onlyMissingText: true });
      const targetSet = new Set(targetNums);
      const slice = allSlides.filter(s => targetSet.has(s.n));
      const diagSlice = slice.filter(s => s.hasDiagram);
      const nonEmptySlice = slice.filter(s => (s.text || "").trim().length >= 8 || s.hasDiagram);
      if (!nonEmptySlice.length) throw new Error("السلايدات المختارة مفيهاش محتوى كافي لتوليد أسئلة.");

      let practicalCount = 0;
      let practicalLabeledImages = [];
      let practicalSlidesTxt = "";
      if (diagSlice.length && (typeKey === "practical_images" || (typeKey === "smart_mix" && count >= 8))) {
        practicalCount = typeKey === "practical_images" ? Math.min(count, Math.max(4, diagSlice.length * 2)) : Math.min(3, diagSlice.length);
        const maxDiagPick = 6;
        const pickedDiagSlides = diagSlice.length <= maxDiagPick
          ? diagSlice.slice()
          : Array.from({ length: maxDiagPick }, (_, i) => diagSlice[Math.round(i * (diagSlice.length - 1) / (maxDiagPick - 1))]);
        let pdfDocTmp = null;
        if (appState.picked.fileKind === "pdf") { try { pdfDocTmp = await openJobPdfDoc(appState.picked.job?.id); } catch {} }
        try {
          for (const ds of pickedDiagSlides) {
            let imgRec = appState.picked.job ? await store.getImage(appState.picked.job.id, ds.n) : null;
            if (!imgRec && pdfDocTmp) {
              const r = await renderPage(pdfDocTmp, ds.n, DEFAULT_SETTINGS.modelImageEdge, 0.76);
              if (appState.picked.job) await store.putImage(appState.picked.job.id, ds.n, r);
              imgRec = { bytes: r.jpeg };
            }
            if (imgRec?.bytes) practicalLabeledImages.push({ slide: ds.n, bytes: imgRec.bytes });
          }
        } finally {
          if (pdfDocTmp) { try { await pdfDocTmp.destroy(); } catch {} }
        }
        if (!practicalLabeledImages.length) practicalCount = 0;
        else practicalSlidesTxt = pickedDiagSlides.map(s => `[Slide ${s.n}]\n${(s.text || "").slice(0, 1800)}`).join("\n\n");
      }

      const textQCount = Math.max(0, count - practicalCount);
      const totalChars = nonEmptySlice.reduce((a, s) => a + Math.min((s.text || "").length, 2600), 0);
      const chunkJobs = [];
      if (textQCount > 0) {
        const numChunks = Math.min(
          textQCount,
          Math.max(textQCount >= 16 ? 2 : 1, Math.min(4, Math.ceil(totalChars / 26000), Math.ceil(nonEmptySlice.length / 30)))
        );
        let qRem = textQCount;
        for (let i = 0; i < numChunks; i++) {
          const sStart = Math.floor((i * nonEmptySlice.length) / numChunks);
          const sEnd = Math.floor(((i + 1) * nonEmptySlice.length) / numChunks);
          const subSlides = nonEmptySlice.slice(sStart, sEnd);
          const qNum = i === numChunks - 1 ? qRem : Math.max(1, Math.round(qRem / (numChunks - i)));
          qRem -= qNum;
          if (subSlides.length && qNum > 0) {
            const txt = subSlides.map(s => `[Slide ${s.n}]\n${(s.text || "").slice(0, 2600)}`).join("\n\n").slice(0, 34000);
            chunkJobs.push({ c: qNum, txt, isPractical: false });
          }
        }
      }
      if (practicalCount > 0) {
        chunkJobs.push({ c: practicalCount, txt: practicalSlidesTxt, isPractical: true, imgs: practicalLabeledImages });
      }

      EXAM_STATE = {
        questions: [], answers: {}, flags: new Set(), curIdx: 0, submitted: false,
        feedback, allowTr, timerId: null, startTime: Date.now(), elapsedSec: 0, limitSec: 0, remSec: 0,
        title: appState.picked.title || appState.picked.name.replace(/\.(pdf|pptx|docx|txt)$/i, ""), from, to,
        isRemedial: !!remedialSlides
      };

      loader?.update({ pct: 42, status: `جاري صياغة ${count} سؤال بمستوى الكلية…`, activeMilestone: 1 });

      const diffRules = exDifficultyInstruction(diff);
      const runChunk = (job, idx, roleOverride = null) => callExOR({
        settings: ctx.getSettings(),
        role: roleOverride || (job.isPractical ? "chat" : (idx % 2 ? "chat" : "quiz")),
        labeledImages: job.imgs || [],
        reasoningEffort,
        maxTokens: Math.min(6400, 1600 + job.c * 350),
        signal: sig,
        system: `You are an elite 1st-year medical university professor creating an exam for Egyptian medical students.
Generate EXACTLY ${job.c} high-yield English exam questions grounded 100% STRICTLY in the provided lecture slides${job.isPractical ? " AND ATTACHED SLIDE DIAGRAMS/FIGURES" : ""}.
Question mix: ${job.isPractical ? "100% Visual Practical / Diagram-based 4-option MCQs (type MUST be 'practical' and is_visual MUST be true) asking the student to interpret the diagram, anatomical relation, arrow, pathway, or histological figure shown on that exact slide." : exTypeInstruction(typeKey)}
${diffRules}

CRITICAL QUALITY & SHUFFLE-SAFETY RULES (STRICT):
1. NEVER use "All of the above", "None of the above", "Both A and B", or any option that refers to option positions! Every option MUST be a standalone scientific choice of SIMILAR WORD LENGTH.
2. NEVER refer to option letters ("Option A", "Choice B") inside "why_right_ar" or "why_wrong_ar" — ALWAYS name the actual medical term instead!
3. NEVER transliterate English medical terms into Arabic letters! Keep ALL anatomical/physiological/biochemical terms in exact English script inside Arabic explanations.
4. "stem_ar": Crisp Egyptian Arabic translation of ONLY the question stem (keeping medical terms in English, zero spoilers!).
5. "hint_ar": 1 smart Egyptian sentence explaining WHAT concept the question is asking about — WITHOUT giving away the answer!
6. "why_right_ar": Clear conceptual explanation (1-2 sentences) of WHY the correct answer is right.
7. "why_wrong_ar": Crisp 1-2 lines explaining why the distractors are wrong by naming them in English.

Return ONLY valid JSON:
{
  "questions": [
    {
      "slide": 3,
      "type": "understanding" | "practical" | "case" | "trap" | "tf",
      "is_visual": ${job.isPractical ? "true" : "false"},
      "stem": "Clear English question stem",
      "stem_ar": "ترجمة السؤال مع إبقاء المصطلحات بالإنجليزي",
      "hint_ar": "السؤال هنا بيسألك عن ... ركّز على ...",
      "options": ["Standalone option 1", "Standalone option 2", "Standalone option 3", "Standalone option 4"],
      "answer_index": 0,
      "why_right_ar": "الشرح الفهمي مع المصطلحات بالإنجليزي",
      "why_wrong_ar": "ليه الاختيارات التانية غلط بذكر اسمها بالإنجليزي"
    }
  ]
}
NEVER include A./B./C./D. prefixes inside "options". For "tf", options MUST be ["True","False"].`,
        prompt: job.txt || "Analyze the attached medical slide images carefully."
      });

      const settled = await Promise.allSettled(chunkJobs.map((job, idx) => runChunk(job, idx)));

      // Automatic 1x chunk-failure rescue so questions never silently drop!
      for (let i = 0; i < settled.length; i++) {
        if (settled[i].status === "rejected" && !sig.aborted) {
          const reason = settled[i].reason;
          if (reason?.code === "aborted" || reason?.name === "AbortError") continue;
          loader?.update({ status: "إعادة محاولة سريعة لجزء من الأسئلة…" });
          try {
            const altRole = chunkJobs[i].isPractical ? "chat" : (i % 2 ? "quiz" : "chat");
            const rescued = await runChunk(chunkJobs[i], i, altRole);
            settled[i] = { status: "fulfilled", value: rescued };
          } catch {}
        }
      }

      const cleanOpt = o => String(o || "").replace(/^\s*[A-Da-d]\s*[\.\)\-:]\s*/, "").trim();
      const firstRejected = settled.find(r => r.status === "rejected");
      const rawQs = settled
        .filter(r => r.status === "fulfilled")
        .flatMap(r => r.value?.questions || [])
        .filter(q => q?.stem && Array.isArray(q.options) && q.options.length >= 2);
      if (!rawQs.length && firstRejected?.reason) throw firstRejected.reason;

      const seenStems = new Set();
      const qs = [];
      for (const q of rawQs) {
        const key = norm(q.stem).slice(0, 70);
        if (seenStems.has(key)) continue;
        seenStems.add(key);
        const isTf = q.type === "tf" || q.options.length === 2;
        const baseOpts = isTf ? ["True", "False"] : q.options.slice(0, 4).map(cleanOpt);
        const baseAns = resolveAnswerIndex(q, baseOpts);
        const sh = isTf ? { options: baseOpts, answer: baseAns } : shuffleOptionsSafe(baseOpts, baseAns);
        const isVis = Boolean(q.is_visual || q.type === "practical");

        qs.push({
          n: qs.length + 1,
          slide: Number(q.slide) || from,
          type: isTf ? "tf" : (isVis ? "practical" : (q.type || "understanding")),
          is_visual: isVis,
          stem: String(q.stem).trim(),
          stem_ar: String(q.stem_ar || "").trim(),
          hint_ar: String(q.hint_ar || "").trim(),
          options: sh.options,
          answer_index: sh.answer,
          why_right_ar: String(q.why_right_ar || q.why_ar || "").trim(),
          why_wrong_ar: String(q.why_wrong_ar || "").trim()
        });
      }

      if (!qs.length) throw new Error("تعذّر توليد الأسئلة — جرّب مرة أخرى.");
      EXAM_STATE.questions = qs;
      EXAM_STATE.startTime = Date.now();
      loader?.update({ pct: 90, status: "جاري فتح اللجنة…", activeMilestone: 2 });
      await warmExamSlideImages(qs.filter(q => q.is_visual).map(q => q.slide));

      if (timerMode === "auto") EXAM_STATE.limitSec = qs.length * 60;
      else if (timerMode === "custom") EXAM_STATE.limitSec = Math.max(1, parseInt($("#ex-custom-mins").value) || 15) * 60;
      else EXAM_STATE.limitSec = 0;
      EXAM_STATE.remSec = EXAM_STATE.limitSec;

      await persistExamState();
      loader?.stop();
      setStage("#view-ex", "setup");

      $("#ex-fs").hidden = false;
      document.body.style.overflow = "hidden";
      if (EXAM_STATE.limitSec > 0) arena.startExamCountdown();
      else $("#ex-fs-timer").hidden = true;
      arena.renderFullscreenQuestion();
    } catch (e) {
      loader?.stop();
      setStage("#view-ex", "setup");
      if (e.code !== "aborted" && e.name !== "AbortError") {
        toast(e.message || "تعذّر توليد الامتحان", "err");
      }
    } finally {
      $("#ex-run").disabled = false;
      appState.toolAbort = null;
    }
  }

  if ($("#ex-studio-pdf-btn")) {
    $("#ex-studio-pdf-btn").onclick = async e => {
      if (!EXAM_STATE.questions.length) return;
      triggerExamBuildDomOnly(EXAM_STATE);
      await exportFlowBlocksToDirectPdf({
        blocksSourceEl: $("#ex-print-book .exp-sheet"),
        footerBrand: "MIA Study · Test Me",
        fileName: `Exam_${EXAM_STATE.title || "TestMe"}.pdf`,
        btnEl: e.currentTarget
      });
    };
  }

  $("#ex-run").onclick = () => startTestMe();

  return { refreshExamResumeUI, startTestMe, stopExamTimer, closeExamFullscreen };
}
