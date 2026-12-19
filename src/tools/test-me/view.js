// ==================== TOOL: TEST ME — ISOLATED 3-STAGE STUDIO, FULL-SCREEN ARENA & SCORE RING REPORT ====================
import { $, el, toast, DEFAULT_SETTINGS } from "../../core/dom-utils.js";
import { bidiHtml, shuffleOptionsSafe, norm } from "../../core/text-bidi.js";
import { speakEn, makeSpkBtn } from "../../core/speech.js";
import { safeTriggerPrint, exportFlowBlocksToDirectPdf } from "../../core/pdf-exporter.js";
import { store, openJobPdfDoc } from "../../core/storage.js";
import { requireApiAccess } from "../../core/ai-client.js";
import { renderPage } from "../../core/doc-extractor.js";
import { ensureSlidesReadyForTools, getSlideImageUrl } from "../../core/vision-ocr.js";
import { setStage, mountStudioLoader } from "../../core/studio-ui.js";
import { appState } from "../../state.js";
import { exDifficultyInstruction, exTypeInstruction, exTagMeta, formatSec, callExOR } from "./engine.js";

export function initTestMeTool(ctx) {
  let EXAM_STATE = {
    questions: [], answers: {}, flags: new Set(), curIdx: 0, submitted: false,
    feedback: "end", allowTr: true,
    timerId: null, startTime: 0, elapsedSec: 0, limitSec: 0, remSec: 0,
    title: "", from: 1, to: 1, isRemedial: false
  };
  let EXAM_REVIEW_FILTER = "all"; // "all" | "wrong" | "right"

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
      EXAM_STATE = {
        ...sess,
        flags: new Set(sess.flags || []),
        timerId: null
      };
      await warmExamSlideImages(EXAM_STATE.questions.filter(q => q.is_visual).map(q => q.slide));
      renderSubmittedExamReportAndList();
    } else {
      banner.hidden = true;
      if (savedRepBtn) savedRepBtn.hidden = true;
      setStage("#view-ex", "setup");
    }
  }

  if ($("#ex-new-exam-btn")) {
    $("#ex-new-exam-btn").onclick = () => setStage("#view-ex", "setup");
  }
  if ($("#ex-open-saved-report-btn")) {
    $("#ex-open-saved-report-btn").onclick = () => {
      if (EXAM_STATE.questions?.length && EXAM_STATE.submitted) setStage("#view-ex", "studio");
    };
  }

  // Bind 2 clean touch style cards (Exam w/ timer vs Instant Tutor)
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
    EXAM_STATE = {
      ...sess,
      flags: new Set(sess.flags || []),
      timerId: null
    };
    await warmExamSlideImages(EXAM_STATE.questions.filter(q => q.is_visual).map(q => q.slide));
    $("#ex-resume-banner").hidden = true;
    $("#ex-fs").hidden = false;
    document.body.style.overflow = "hidden";
    if (EXAM_STATE.limitSec > 0 && EXAM_STATE.remSec > 0) startExamCountdown();
    else $("#ex-fs-timer").hidden = true;
    renderFullscreenQuestion();
  };
  $("#ex-discard-btn").onclick = async () => {
    if (appState.picked?.job) {
      appState.picked.job.examSession = null;
      await store.saveJob(appState.picked.job, true);
    }
    $("#ex-resume-banner").hidden = true;
  };

  function stopExamTimer() {
    if (EXAM_STATE.timerId) { clearInterval(EXAM_STATE.timerId); EXAM_STATE.timerId = null; }
  }
  function closeExamFullscreen() {
    $("#ex-fs").hidden = true;
    $("#ex-map-drawer").hidden = true;
    document.body.style.overflow = "";
  }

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
          renderFullscreenQuestion();
        }
      }
    } else if (e.key === "ArrowLeft") {
      if (EXAM_STATE.curIdx < EXAM_STATE.questions.length - 1) {
        EXAM_STATE.curIdx++; persistExamState(); renderFullscreenQuestion();
      }
    } else if (e.key === "ArrowRight") {
      if (EXAM_STATE.curIdx > 0) {
        EXAM_STATE.curIdx--; persistExamState(); renderFullscreenQuestion();
      }
    } else if (k === "f") {
      if (EXAM_STATE.flags.has(EXAM_STATE.curIdx)) EXAM_STATE.flags.delete(EXAM_STATE.curIdx);
      else EXAM_STATE.flags.add(EXAM_STATE.curIdx);
      persistExamState();
      renderFullscreenQuestion();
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
  $("#ex-fs-map-btn").onclick = () => { renderExamMap(); $("#ex-map-drawer").hidden = false; };
  $("#ex-map-close").onclick = () => { $("#ex-map-drawer").hidden = true; };
  $("#ex-map-drawer").onclick = e => { if (e.target.id === "ex-map-drawer") $("#ex-map-drawer").hidden = true; };

  let EXAM_SLIDE_IMG_MAP = new Map();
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

    // ISOLATED STAGE 2: Setup vanishes 100%, Coral Loader appears ALONE!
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
      const settled = await Promise.allSettled(chunkJobs.map((job, idx) => callExOR({
        settings: ctx.getSettings(),
        role: job.isPractical ? "chat" : (idx % 2 ? "chat" : "quiz"),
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
      })));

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
      if (EXAM_STATE.limitSec > 0) startExamCountdown();
      else $("#ex-fs-timer").hidden = true;
      renderFullscreenQuestion();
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

  function startExamCountdown() {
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

  function buildExplainBox(q, pickedOpt) {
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

  function renderFullscreenQuestion() {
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

  $("#ex-fs-prev").onclick = () => {
    if (EXAM_STATE.curIdx > 0) { EXAM_STATE.curIdx--; persistExamState(); renderFullscreenQuestion(); }
  };
  $("#ex-fs-next").onclick = () => {
    if (EXAM_STATE.curIdx < EXAM_STATE.questions.length - 1) {
      EXAM_STATE.curIdx++; persistExamState(); renderFullscreenQuestion();
    } else {
      confirmAndSubmitExam();
    }
  };
  $("#ex-fs-submit").onclick = confirmAndSubmitExam;

  function confirmAndSubmitExam() {
    const unanswered = EXAM_STATE.questions.length - Object.keys(EXAM_STATE.answers).length;
    if (unanswered > 0 && !confirm(`يتبقى ${unanswered} سؤال بدون إجابة. هل تريد تسليم اللجنة الآن؟`)) return;
    finalizeExam();
  }

  async function finalizeExam() {
    if (EXAM_STATE.submitted) return;
    EXAM_STATE.submitted = true;
    EXAM_STATE.elapsedSec = Math.max(1, Math.round((Date.now() - (EXAM_STATE.startTime || Date.now())) / 1000));
    stopExamTimer();
    closeExamFullscreen();
    renderSubmittedExamReportAndList();
    await persistExamState();
  }

  function applyReviewFilter(filter) {
    EXAM_REVIEW_FILTER = filter || "all";
    for (const card of document.querySelectorAll("#ex-output .q")) {
      const st = card.dataset.qstate;
      if (EXAM_REVIEW_FILTER === "wrong") card.hidden = (st === "right");
      else if (EXAM_REVIEW_FILTER === "right") card.hidden = (st !== "right");
      else card.hidden = false;
    }
    for (const fb of document.querySelectorAll("#ex-review-filters .studio-ghost-btn")) {
      fb.classList.toggle("active", fb.dataset.rf === EXAM_REVIEW_FILTER);
    }
  }

  function renderSubmittedExamReportAndList() {
    // ISOLATED STAGE 3: Setup & Loader vanish 100% — Pure Results Studio!
    setStage("#view-ex", "studio");

    const qs = EXAM_STATE.questions;
    let correct = 0, wrong = 0, unanswered = 0;
    const weakMap = new Map();

    const out = $("#ex-output");
    out.innerHTML = "";

    qs.forEach((q, qi) => {
      const pickedOpt = EXAM_STATE.answers[qi];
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
        q.is_visual && EXAM_SLIDE_IMG_MAP.has(Number(q.slide))
          ? el("div", { style: "background:#F8FAFC;border:1px solid #CBD5E1;border-radius:10px;padding:6px;margin-bottom:8px;text-align:center;" },
              el("img", { src: EXAM_SLIDE_IMG_MAP.get(Number(q.slide)), style: "max-width:100%;max-height:190px;object-fit:contain;border-radius:6px;" })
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

    const elapsedSec = EXAM_STATE.elapsedSec || Math.max(1, Math.round((Date.now() - (EXAM_STATE.startTime || Date.now())) / 1000));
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
              onclick: () => startTestMe({ remedialSlides: weakSlides })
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
    EXAM_REVIEW_FILTER = "all";
  }

  function triggerExamBuildDomOnly() {
    const qs = EXAM_STATE.questions;
    if (!qs.length) return;
    const box = $("#ex-print-book");
    box.innerHTML = "";

    const sheet = el("div", { class: "exp-sheet" },
      el("div", { class: "exp-hdr" },
        el("div", {},
          el("div", { style: "font-size:9pt;font-weight:700;color:#0E9DB6;letter-spacing:1px;", text: "MEDICAL INTELLIGENCE ACADEMY · MIA STUDY · TEST ME" }),
          el("h1", { text: `امتحان: ${EXAM_STATE.title}` })
        ),
        el("div", { class: "exp-meta", text: `Slides ${EXAM_STATE.from}–${EXAM_STATE.to} · ${qs.length} Questions` })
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

  if ($("#ex-studio-pdf-btn")) {
    $("#ex-studio-pdf-btn").onclick = async e => {
      if (!EXAM_STATE.questions.length) return;
      triggerExamBuildDomOnly();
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
