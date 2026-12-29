// ==================== SMART PLAN: PURE AI BLUEPRINT & CHECKPOINT ENGINE (ZERO DOM!) ====================
import { escapeHtml, bidiHtml, cleanSlideTextForPrompt, shuffleOptionsSafe } from "../../core/text-bidi.js";
import { ensureLiveModels, parseJsonLoose, PROVIDERS } from "../../core/ai-client.js";

export const SMART_CATS = {
  term:    { key: "term",    label: "مصطلحات وتعريفات", short: "مصطلحات",  icon: "🔤", color: "#0284C7", bg: "#E0F2FE" },
  compare: { key: "compare", label: "مقارنات وتشابهات", short: "مقارنات",  icon: "⚖️", color: "#6366F1", bg: "#EEF2FF" },
  cause:   { key: "cause",   label: "سبب ونتيجة وآليات", short: "سبب ونتيجة", icon: "🔗", color: "#D97706", bg: "#FEF3C7" },
  exam:    { key: "exam",    label: "نقاط وتريكات امتحان", short: "نقاط امتحان", icon: "🎯", color: "#E11D48", bg: "#FFE4E6" }
};

export const SMART_CAT_ORDER = ["term", "compare", "cause", "exam"];

export function stripSmartMarkers(raw) {
  return String(raw || "")
    .replace(/\bCODE\d+\b/g, "")
    .replace(/\[\[|\]\]|\{\{|\}\}|\(\(|\)\)|<<|>>/g, "")
    .replace(/[`*_]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// Formats Egyptian Arabic + inline English medical terms cleanly for both interactive UI (clickable lookup!) and PDF
export function formatSmartHtml(raw, { forPdf = false } = {}) {
  let txt = String(raw || "")
    .replace(/\bCODE\d+\b/g, "")
    .replace(/\[\[([^\[\]]+)\]\]/g, "`$1`")
    .replace(/\{\{([^{}]+)\}\}/g, "**$1**")
    .replace(/\(\(([^()]+)\)\)/g, "$1")
    .replace(/<<([^<>]+)>>/g, "$1")
    .replace(/\[\[|\]\]|\{\{|\}\}|\(\(|\)\)|<<|>>/g, "")
    .trim();

  const renderTerm = term => {
    const clean = stripSmartMarkers(term).replace(/^[.,;:]+|[.,;:]+$/g, "").trim();
    if (!clean) return "";
    if (forPdf) {
      return `<bdi class="zt-pdf-en" dir="ltr">${escapeHtml(clean)}</bdi>`;
    }
    return `<bdi class="sm-en-term" dir="ltr" lang="en">${escapeHtml(clean)}</bdi>`;
  };

  const renderBold = seg => seg.split(/(\*\*[^*]+\*\*)/g).map(bp => {
    if (bp.length > 4 && bp.startsWith("**") && bp.endsWith("**")) {
      const inner = bp.slice(2, -2).trim();
      if (!inner) return "";
      const sub = inner.split(/(`[^`]+`)/g).map(sp =>
        (sp.startsWith("`") && sp.endsWith("`")) ? renderTerm(sp.slice(1, -1)) : bidiHtml(sp)
      ).join("");
      return forPdf ? `<span class="zt-pdf-hl">${sub}</span>` : `<strong class="sm-hl">${sub}</strong>`;
    }
    return bidiHtml(bp.replace(/\*\*/g, ""));
  }).join("");

  let html = txt.split(/(`[^`]+`)/g).map(p => {
    if (p.length >= 2 && p.startsWith("`") && p.endsWith("`")) return renderTerm(p.slice(1, -1));
    return renderBold(p);
  }).join("");

  html = html.replace(/\.\s*،/g, "،");
  if (forPdf) {
    html = html.replace(/⬅️|⬅|➡️|➡|->|=>/g, `<span class="zt-pdf-arr">&#x200F;←&#x200F;</span>`);
  }
  return html;
}

export function isNonTeachingSlide(sl) {
  const t = cleanSlideTextForPrompt(sl?.text || "").trim();
  if (!t || t.length < 18) return true;
  const low = t.toLowerCase();
  const lines = t.split(/\n+/).map(l => l.trim()).filter(Boolean);
  const wordCount = t.split(/\s+/).filter(Boolean).length;
  if (/(intended learning objectives|\bilo\b|\bilos\b|learning outcomes|course objectives|table of contents|references|bibliography|thank you|any questions)/i.test(low) && wordCount < 90) {
    return true;
  }
  if (wordCount <= 9 && lines.length <= 3) return true;
  return false;
}

function buildSmartChunkPrompt(slides, chunkIdx, totalChunks, lectureTitle) {
  const teachingSlides = slides.filter(s => !isNonTeachingSlide(s));
  const activeSlides = teachingSlides.length ? teachingSlides : slides;
  const firstN = activeSlides[0]?.n || slides[0]?.n || 1;
  const lastN = activeSlides[activeSlides.length - 1]?.n || slides[activeSlides.length - 1]?.n || firstN;
  const minItems = Math.max(4, Math.round(activeSlides.length * 1.0));
  const maxItems = Math.max(minItems + 4, Math.round(activeSlides.length * 1.8));

  return `You are an elite 1st-year Egyptian medical study strategist building a "SMART Lecture Mastery Plan (خطة تقفيل المحاضرة)".

LECTURE: "${lectureTitle || "Medical Lecture"}"${totalChunks > 1 ? ` — Part ${chunkIdx + 1}/${totalChunks}` : ""} (Slides ${firstN}–${lastN}).

GOAL:
Turn these slides into a crystal-clear, strictly sequenced mastery blueprint of ${minItems} to ${maxItems} focused knowledge items ("items") so a 1st-year medical student truly UNDERSTANDS, TESTS themselves on every single item, remembers exam traps, and connects ideas together.

STRICT RULES:
1. LOGICAL SCIENTIFIC PROGRESSION:
   - Order items sequentially from foundational definitions -> mechanisms / cause-effect -> comparisons -> clinical & exam traps.
   - Skip cover slides, ILOs, references, and fluff. Cover 100% of real medical facts.
2. LANGUAGE & MEDICAL TERMINOLOGY (VERY IMPORTANT):
   - Write explanations in clear, friendly, crisp Egyptian Arabic (عامية مصرية منظمة ومفهومة فوراً لطالب سنة أولى طب).
   - Keep ALL medical/anatomical/physiological/biochemical terms in exact English script wrapped in single backticks: e.g. \`Sympathetic\`, \`Beta-1 receptor\`, \`Mitral stenosis\`.
   - NEVER use awkward classical Arabic translations (no "العضلة الحرقفية القطنية", no transliterated English).
3. EXACT 4 CATEGORIES ("cat"):
   - "term"    -> core definitions & medical terms
   - "compare" -> differences, contrasts, similar items students confuse
   - "cause"   -> cause & effect, mechanism, pathway, "if X happens -> Y results"
   - "exam"    -> high-yield exam facts, numbers, exceptions, clinical traps
4. EACH ITEM MUST INCLUDE:
   - "slide": exact source slide number (integer)
   - "cat": "term" | "compare" | "cause" | "exam"
   - "title_ar": crisp 3–7 word Egyptian title
   - "explain_points": array of 2 to 3 SHORT, crystal-clear bullet sentences (max ~18 words each)
   - "trick_ar": 1 sharp Egyptian sentence giving the exam trick / buzzword / mnemonic
   - "quiz": a fast 3-option micro-check MCQ directly testing THIS item:
     - "q": crisp question (Egyptian Arabic with English medical terms in backticks)
     - "options": EXACTLY 3 standalone short choices (NO "All of the above", NO A/B/C prefixes!)
     - "answer": integer 0, 1, or 2
     - "why_ar": 1 short line explaining why the answer is right
5. SYNTHESIS CHECKPOINTS ("checkpoints"):
   - Every ~5 items, include a relational spoken-recall question connecting the previous 5 items together.
   - "after_count": integer (e.g., 5, 10, 15...)
   - "question_ar": direct relational question in Egyptian Arabic asking the student to explain the connection in their own words
   - "key_points": 2 to 3 short facts a great answer should mention

Return STRICT JSON ONLY:
{
  "overview_ar": "خريطة سريعة للمحاضرة في جملتين بالمصري بتفهم الطالب الصورة الكبيرة قبل ما يبدأ",
  "items": [
    {
      "slide": ${firstN},
      "cat": "term",
      "title_ar": "عنوان المعلومة",
      "explain_points": ["نقطة بسيطة 1", "نقطة بسيطة 2"],
      "trick_ar": "لو السؤال قالك كذا اعرف إن الإجابة \`Term\`",
      "quiz": {
        "q": "سؤال سريع على المعلومة؟",
        "options": ["اختيار 1", "اختيار 2", "اختيار 3"],
        "answer": 0,
        "why_ar": "عشان كذا"
      }
    }
  ],
  "checkpoints": [
    {
      "after_count": 5,
      "question_ar": "اشرحلي بصوتك إزاي الـ 5 معلومات اللي فاتوا بيرتبطوا ببعض؟",
      "key_points": ["نقطة ربط 1", "نقطة ربط 2"]
    }
  ]
}

SLIDES (${firstN}–${lastN}):
${JSON.stringify(activeSlides.map(s => ({ n: s.n, text: cleanSlideTextForPrompt(s.text || "").slice(0, 1850) })))}`;
}

function normalizeQuiz(rawQuiz, fallbackTitle) {
  if (!rawQuiz || typeof rawQuiz !== "object") return null;
  const qText = String(rawQuiz.q || rawQuiz.question || "").trim();
  const rawOpts = Array.isArray(rawQuiz.options) ? rawQuiz.options.map(o => stripSmartMarkers(o).replace(/^[A-Da-d1-4]\s*[.):\-]\s*/, "").trim()).filter(Boolean) : [];
  if (!qText || rawOpts.length < 2) return null;
  const opts = rawOpts.slice(0, 3);
  let ansIdx = Number.isFinite(Number(rawQuiz.answer)) ? Math.floor(Number(rawQuiz.answer)) : 0;
  if (ansIdx < 0 || ansIdx >= opts.length) ansIdx = 0;
  const sh = shuffleOptionsSafe(opts, ansIdx);
  return {
    q: qText,
    options: sh.options,
    answer: sh.answer,
    why_ar: String(rawQuiz.why_ar || rawQuiz.explain || `راجع نقطة: ${fallbackTitle}`).trim()
  };
}

function buildFallbackCheckpoint(recentItems, afterCount) {
  const titles = recentItems.map(it => stripSmartMarkers(it.title_ar)).filter(Boolean).slice(0, 5);
  return {
    after_count: afterCount,
    question_ar: `بصوتك أو في سطرين، اشرحلي إيه العلاقة بين: (${titles.slice(0, 3).join(" ← ")}) وإيه أهم تريكاية امتحان فيهم؟`,
    key_points: titles.slice(0, 3)
  };
}

export async function generateSmartPlan({ slidesSlice, from, to, title, settings, signal, onProgress = () => {} }) {
  await ensureLiveModels(false);
  const fastModel = settings.lanes[0].model;
  const fallbacks = [...new Set([fastModel, settings.lanes[1].model, settings.lanes[2].model])];

  const chunks = [];
  if (slidesSlice.length <= 12) {
    chunks.push(slidesSlice);
  } else {
    const numChunks = slidesSlice.length <= 24 ? 2 : Math.ceil(slidesSlice.length / 12);
    const perChunk = Math.ceil(slidesSlice.length / numChunks);
    for (let i = 0; i < slidesSlice.length; i += perChunk) chunks.push(slidesSlice.slice(i, i + perChunk));
  }

  let doneChunks = 0;
  onProgress({ pct: 20, text: `⚡ جاري تحليل وبناء خريطة المحاضرة (${from}–${to})…` });

  const runChunk = async (ch, idx) => {
    const prompt = buildSmartChunkPrompt(ch, idx, chunks.length, title);
    const res = await PROVIDERS.openrouter.generate({
      model: fastModel,
      fallbacks,
      costCat: "zt",
      system: "You are a SMART medical study planner. Return strictly valid JSON only.",
      text: prompt,
      maxTokens: 6500,
      temperature: 0.25,
      reasoningEffort: "minimal",
      signal,
      timeoutMs: 65000
    });
    return parseJsonLoose(res.text);
  };

  let lastChunkErr = null;
  const settledChunks = await Promise.allSettled(chunks.map(async (ch, idx) => {
    let parsed;
    try {
      parsed = await runChunk(ch, idx);
    } catch (e) {
      if (e?.code === "aborted" || e?.name === "AbortError") throw e;
      console.warn("[MIA SMART chunk retry]", e?.message || e);
      parsed = await runChunk(ch, idx);
    }
    doneChunks++;
    onProgress({
      pct: Math.round(20 + (doneChunks / chunks.length) * 70),
      text: chunks.length > 1 ? `⚡ تم تجهيز جزء ${doneChunks} من ${chunks.length}…` : `⚡ جاري ترتيب الأسئلة ومحطات الربط الصوتي…`
    });
    return parsed;
  }));

  const chunkResults = settledChunks.map(r => {
    if (r.status === "fulfilled") return r.value;
    lastChunkErr = r.reason;
    console.warn("[MIA SMART chunk failed]", r.reason?.message || r.reason);
    return null;
  });
  if (chunkResults.every(r => !r) && lastChunkErr) throw lastChunkErr;

  const overviews = [];
  const items = [];
  const seenTitles = new Set();
  const aiCheckpoints = [];

  for (let cIdx = 0; cIdx < chunkResults.length; cIdx++) {
    const parsed = chunkResults[cIdx] || {};
    const chSlides = chunks[cIdx];
    const baseOffset = items.length;
    if (parsed.overview_ar) {
      const ov = String(parsed.overview_ar).trim();
      if (ov) overviews.push(ov);
    }

    for (const ri of (Array.isArray(parsed.items) ? parsed.items : [])) {
      const tAr = stripSmartMarkers(ri?.title_ar || "");
      const pts = Array.isArray(ri?.explain_points)
        ? ri.explain_points.map(p => String(p || "").trim()).filter(p => p.length >= 4).slice(0, 3)
        : (ri?.explain_ar ? [String(ri.explain_ar).trim()] : []);
      if (!tAr || !pts.length) continue;

      const fp = tAr.toLowerCase().replace(/[،.,:;!؟\s]+/g, "").slice(0, 50);
      if (seenTitles.has(fp)) continue;
      seenTitles.add(fp);

      const cat = SMART_CATS[ri?.cat] ? ri.cat : "term";
      const slideN = Number(ri?.slide);
      const safeSlide = (Number.isFinite(slideN) && slideN >= from && slideN <= to) ? Math.floor(slideN) : (chSlides[0]?.n || from);
      const num = items.length + 1;
      items.push({
        id: `sm_${from}_${to}_${num}`,
        num,
        slide: safeSlide,
        cat,
        title_ar: tAr,
        explain_points: pts,
        trick_ar: String(ri?.trick_ar || "").trim(),
        quiz: normalizeQuiz(ri?.quiz, tAr)
      });
    }

    for (const cp of (Array.isArray(parsed.checkpoints) ? parsed.checkpoints : [])) {
      const qAr = String(cp?.question_ar || "").trim();
      if (qAr.length < 10) continue;
      const localAfter = Math.max(1, parseInt(cp?.after_count, 10) || 5);
      aiCheckpoints.push({
        after_count: baseOffset + localAfter,
        question_ar: qAr,
        key_points: Array.isArray(cp?.key_points) ? cp.key_points.map(x => String(x || "").trim()).filter(Boolean).slice(0, 4) : []
      });
    }
  }

  if (!items.length) throw new Error("تعذّر استخراج خطة التقفيل — جرّب مرة تانية.");

  const counts = { total: items.length, term: 0, compare: 0, cause: 0, exam: 0 };
  for (const it of items) {
    counts[it.cat] = (counts[it.cat] || 0) + 1;
  }

  // Guarantee a synthesis checkpoint every 5 items (or 1 final checkpoint if lecture has 3-4 items)
  const targetSlots = [];
  if (items.length >= 5) {
    for (let k = 5; k <= items.length; k += 5) targetSlots.push(k);
  } else if (items.length >= 3) {
    targetSlots.push(items.length);
  }

  const checkpoints = targetSlots.map(slot => {
    const match = aiCheckpoints.find(cp => Math.abs(cp.after_count - slot) <= 2);
    if (match) {
      return { after_count: slot, question_ar: match.question_ar, key_points: match.key_points };
    }
    const recent = items.slice(Math.max(0, slot - 5), slot);
    return buildFallbackCheckpoint(recent, slot);
  });

  return {
    version: 2,
    title: title || "محاضرة طبية",
    from,
    to,
    createdAt: Date.now(),
    overview_ar: overviews.slice(0, 2).join(" "),
    counts,
    items,
    checkpoints
  };
}

// Fast ~2s Voice/Text Synthesis Evaluator (NO response_format to prevent gemini-2.5-flash-lite loops!)
export async function evaluateSmartCheckpoint({ checkpoint, recentItems = [], studentAnswer, signal }) {
  const ans = String(studentAnswer || "").trim();
  if (ans.length < 4) {
    throw new Error("اكتب أو سجّل إجابة قصيرة الأول علشان نقيّم فهمك.");
  }

  const contextSummary = recentItems
    .map(it => `- ${it.title_ar}: ${(it.explain_points || []).join(" | ")}`)
    .join("\n");
  const expected = (checkpoint?.key_points || []).join(" · ");

  const prompt = `You are a supportive Egyptian 1st-year medical tutor evaluating a student's quick spoken/written recall answer.

CHECKPOINT QUESTION: ${checkpoint?.question_ar || ""}
KEY POINTS EXPECTED: ${expected || "Connecting the concepts accurately"}
RECENT ITEMS COVERED:
${contextSummary}

STUDENT ANSWER:
"""${ans}"""

Evaluate fairly and concisely in friendly Egyptian Arabic (keep English medical terms in exact English script wrapped in single backticks).
Return ONLY valid JSON:
{
  "score": 85,
  "verdict_ar": "ممتاز يا دكتور!" or "فهمك حلو، محتاج تظبيط بسيط" or "قريب، تعال نثبّت النقطة",
  "nailed_ar": "جملة واحدة بتقول إيه اللي الطالب جابه صح",
  "missed_ar": "جملة واحدة بتقول إيه النقطة المهمة اللي نسيها أو محتاج يربطها (لو ممتاز، اكتب تريكاية زيادة)",
  "golden_line_ar": "جملة ذهبية واحدة تلخّص الربط عشان تفضل في دماغه يوم الامتحان"
}`;

  const res = await PROVIDERS.openrouter.generate({
    model: "google/gemini-2.5-flash-lite",
    fallbacks: ["google/gemini-2.5-flash-lite", "google/gemini-3.8-flash"],
    costCat: "zt",
    system: "Return strictly valid JSON only. Concise Egyptian Arabic feedback.",
    text: prompt,
    maxTokens: 420,
    temperature: 0.2,
    signal,
    timeoutMs: 18000
  });

  const parsed = parseJsonLoose(res.text);
  const rawScore = Number(parsed?.score);
  const score = Number.isFinite(rawScore) ? Math.max(0, Math.min(100, Math.round(rawScore))) : 70;
  return {
    score,
    verdict_ar: String(parsed?.verdict_ar || (score >= 80 ? "ممتاز يا دكتور!" : score >= 50 ? "فهمك حلو — ثبّت الباقي!" : "بداية كويسة — راجع الخلاصة")).trim(),
    nailed_ar: String(parsed?.nailed_ar || "وضحت الفكرة الأساسية بشكل كويس.").trim(),
    missed_ar: String(parsed?.missed_ar || "راجع ربط المصطلحات ببعضها في الجملة الذهبية تحت.").trim(),
    golden_line_ar: String(parsed?.golden_line_ar || expected || "").trim()
  };
}
