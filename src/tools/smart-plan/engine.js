// ==================== SMART PLAN v3.0: ATOMIC BILINGUAL ENGINE (ZERO DOM!) ====================
import { escapeHtml, bidiHtml, cleanSlideTextForPrompt, shuffleOptionsSafe } from "../../core/text-bidi.js";
import { ensureLiveModels, parseJsonLoose, PROVIDERS } from "../../core/ai-client.js";

export const SMART_CATS = {
  term:    { key: "term",    label: "تعريفات ومصطلحات", short: "مصطلح وتعريف", icon: "🔤", color: "#0284C7", bg: "#E0F2FE" },
  compare: { key: "compare", label: "مقارنات وتشابهات", short: "مقارنة",        icon: "⚖️", color: "#6366F1", bg: "#EEF2FF" },
  cause:   { key: "cause",   label: "سبب ونتيجة وآليات", short: "سبب ونتيجة",   icon: "🔗", color: "#D97706", bg: "#FEF3C7" },
  exam:    { key: "exam",    label: "نقاط وتريكات امتحان", short: "نقطة امتحان",  icon: "🎯", color: "#E11D48", bg: "#FFE4E6" }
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

// Formats Egyptian Arabic + inline English medical terms cleanly (clickable via global word-lookup.js!)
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
  if (wordCount <= 8 && lines.length <= 2) return true;
  return false;
}

function buildSmartChunkPrompt(slides, chunkIdx, totalChunks, lectureTitle) {
  const teachingSlides = slides.filter(s => !isNonTeachingSlide(s));
  const activeSlides = teachingSlides.length ? teachingSlides : slides;
  const firstN = activeSlides[0]?.n || slides[0]?.n || 1;
  const lastN = activeSlides[activeSlides.length - 1]?.n || slides[activeSlides.length - 1]?.n || firstN;

  return `You are a world-class 1st-year Egyptian medical professor building a **SMART v3 Atomic Study Deck** for students whose EXAMS ARE IN ENGLISH.

LECTURE: "${lectureTitle || "Medical Lecture"}"${totalChunks > 1 ? ` — Part ${chunkIdx + 1}/${totalChunks}` : ""} (Slides ${firstN}–${lastN}).

CRITICAL EXTRACTION RULE (ZERO COMPRESSION / MULTIPLE ITEMS PER SLIDE!):
- Do NOT squeeze a rich slide into just 1 card!
- If a slide has 2, 3, or 4 distinct medical facts (e.g., an experiment/theory AND a definition of Gene AND a definition of Allele), extract **EACH DISTINCT FACT as its OWN separate atomic item**!
- Only skip fluff slides (title, objectives, references, thank you). Extract EVERY real testable definition, comparison, mechanism/cause-effect, number, exception, and clinical correlation from these slides.

EXACT PEDAGOGICAL STRUCTURE FOR EVERY ITEM ("items"):
Each item teaches ONE atomic concept in the EXACT order a 1st-year med student understands best:
1. **FIRST — The Core Fact in CLEAR ENGLISH** (exact medical wording the student will see in the exam!):
   - If "cat" = "term": fill "en_fact" with the exact English term & concise English definition.
   - If "cat" = "compare": fill "en_fact" with a 1-line English summary AND fill "compare" with { "a": "Term A", "b": "Term B", "rows": [{ "aspect": "Feature", "a": "Value for A", "b": "Value for B" }] } (2–4 crisp rows!).
   - If "cat" = "cause": fill "en_fact" with the concise English cause-effect statement AND fill "flow" with { "cause": "Short English/Arabic trigger", "mechanism": "How it works", "result": "Final outcome" }.
   - If "cat" = "exam": fill "en_fact" with the exact high-yield English exam fact / number / exception / trap.
2. **SECOND — Plain Egyptian Arabic Explanation ("explain_ar") + Key Terms Glossary ("key_terms")**:
   - "explain_ar": 1 to 2 short, super-clear sentences in natural Egyptian Arabic explaining what the English fact actually means (NO robotic classical Arabic! NO fake words! Keep English medical terms in exact English wrapped in single backticks: e.g. \`Germ-plasm\`, \`Allele\`).
   - "key_terms": array of 1 to 3 essential English terms from this item with short 2–5 word Egyptian meanings: [{ "en": "Term", "ar": "معناه ببساطة" }].
3. **THIRD — Real ENGLISH Exam Question ("quiz")** ("How will you be asked about this in the exam?"):
   - "q_en": Crisp, realistic **ENGLISH** medical MCQ stem (just like an Egyptian university exam!).
   - "q_ar": Short natural Egyptian Arabic translation of "q_en" (keeping medical terms in English, NO spoilers).
   - "options_en": EXACTLY 3 standalone **ENGLISH** choices of similar length (NO "All of the above", NO A/B/C prefixes!).
   - "answer": integer 0, 1, or 2.
   - "why_ar": 1 crisp Egyptian line explaining WHY the right option is correct (name the actual English term, never say "Option A").
   - "trick_ar": 1 sharp Egyptian sentence giving the exam buzzword / trap / memory hook.

CHECKPOINT RULE ("checkpoints") — NO FAKE CONNECTIONS!
- For every group of ~5 items, create 1 **realistic, natural recall prompt** focusing on **ONE genuine core concept OR ONE real comparison** from those last 5 items!
- **STRICTLY FORBIDDEN**: NEVER invent a weird/forced connection between two unrelated topics (e.g., NEVER ask "how does Weismann's mice tail experiment lead to Codominance?"!).
- Example of a GOOD checkpoint: "Compare between \`Gene\` and \`Allele\` with one example" OR "What did \`Weismann\` prove by cutting mice tails for 22 generations?".
- Include "after_count" (integer, e.g., 5, 10), "question_ar" (short natural question), "model_answer_ar" (crisp 2-line model answer the student can reveal in 1 click!), and "key_points" (2–3 short points).

Return STRICT JSON ONLY:
{
  "overview_ar": "خريطة سريعة واضحة في جملتين بالمصري بتلخص المواضيع الأساسية في الجزء ده",
  "items": [
    {
      "slide": ${firstN},
      "cat": "term",
      "title_ar": "عنوان واضح ومختصر",
      "en_fact": "Clear concise English definition / fact directly from the slide.",
      "compare": null,
      "flow": null,
      "explain_ar": "شرح مصري بسيط جداً ومباشر فيه المصطلحات بـ \`English\`.",
      "key_terms": [{ "en": "Term", "ar": "معناه البسيط" }],
      "trick_ar": "لو شفت كلمة \`Keyword\` في السؤال اختار \`Answer\`.",
      "quiz": {
        "q_en": "Which of the following best describes ...?",
        "q_ar": "أي من الآتي يصف ...؟",
        "options_en": ["English option 1", "English option 2", "English option 3"],
        "answer": 0,
        "why_ar": "عشان \`Correct Term\` بيعمل كذا."
      }
    }
  ],
  "checkpoints": [
    {
      "after_count": 5,
      "question_ar": "بأسلوبك في سطرين: إيه الفرق الجوهري بين \`Term A\` و \`Term B\`؟",
      "model_answer_ar": "الإجابة النموذجية المختصرة في سطرين عشان الطالب يراجع نفسه فوراً.",
      "key_points": ["نقطة 1", "نقطة 2"]
    }
  ]
}

SLIDES (${firstN}–${lastN}):
${JSON.stringify(activeSlides.map(s => ({ n: s.n, text: cleanSlideTextForPrompt(s.text || "").slice(0, 2200) })))}`;
}

function normalizeQuiz(rawQuiz, fallbackTitle) {
  if (!rawQuiz || typeof rawQuiz !== "object") return null;
  const qEn = String(rawQuiz.q_en || rawQuiz.q || rawQuiz.question || "").trim();
  const qAr = String(rawQuiz.q_ar || "").trim();
  const rawArr = Array.isArray(rawQuiz.options_en) ? rawQuiz.options_en : (Array.isArray(rawQuiz.options) ? rawQuiz.options : []);
  const opts = rawArr
    .map(o => stripSmartMarkers(o).replace(/^[A-Da-d1-4]\s*[.):\-]\s*/, "").trim())
    .filter(Boolean)
    .slice(0, 3);
  if (!qEn || opts.length < 2) return null;
  let ansIdx = Number.isFinite(Number(rawQuiz.answer)) ? Math.floor(Number(rawQuiz.answer)) : 0;
  if (ansIdx < 0 || ansIdx >= opts.length) ansIdx = 0;
  const sh = shuffleOptionsSafe(opts, ansIdx);
  return {
    q_en: qEn,
    q_ar: qAr,
    options_en: sh.options,
    answer: sh.answer,
    why_ar: String(rawQuiz.why_ar || rawQuiz.explain || `راجع: ${fallbackTitle}`).trim()
  };
}

function normalizeCompare(rawCmp) {
  if (!rawCmp || typeof rawCmp !== "object") return null;
  const a = stripSmartMarkers(rawCmp.a || "");
  const b = stripSmartMarkers(rawCmp.b || "");
  const rows = Array.isArray(rawCmp.rows)
    ? rawCmp.rows
        .map(r => ({
          aspect: stripSmartMarkers(r?.aspect || ""),
          a: String(r?.a || "").trim(),
          b: String(r?.b || "").trim()
        }))
        .filter(r => r.a || r.b)
        .slice(0, 5)
    : [];
  if (!a || !b || !rows.length) return null;
  return { a, b, rows };
}

function normalizeFlow(rawFlow) {
  if (!rawFlow || typeof rawFlow !== "object") return null;
  const cause = String(rawFlow.cause || "").trim();
  const mechanism = String(rawFlow.mechanism || "").trim();
  const result = String(rawFlow.result || "").trim();
  if (!cause || !result) return null;
  return { cause, mechanism, result };
}

function normalizeKeyTerms(rawTerms) {
  if (!Array.isArray(rawTerms)) return [];
  return rawTerms
    .map(t => ({ en: stripSmartMarkers(t?.en || ""), ar: String(t?.ar || "").trim() }))
    .filter(t => t.en && t.ar)
    .slice(0, 4);
}

// Honest fallback checkpoint: picks ONE real concept/comparison (NEVER forces fake links between unrelated slides!)
function buildHonestFallbackCheckpoint(recentItems, afterCount) {
  const bestCmp = recentItems.find(it => it.cat === "compare" && it.compare);
  if (bestCmp) {
    return {
      after_count: afterCount,
      question_ar: `من غير ما تبص: إيه الفرق الجوهري بين \`${bestCmp.compare.a}\` و \`${bestCmp.compare.b}\`؟`,
      model_answer_ar: bestCmp.explain_ar || bestCmp.en_fact || "",
      key_points: bestCmp.compare.rows.slice(0, 3).map(r => `${r.aspect}: ${r.a} vs ${r.b}`)
    };
  }
  const bestCause = recentItems.find(it => it.cat === "cause" && it.flow) || recentItems[recentItems.length - 1];
  return {
    after_count: afterCount,
    question_ar: `راجع في ثواني: اشرح بأسلوبك «${stripSmartMarkers(bestCause?.title_ar || "أهم فكرة فاتت")}»؟`,
    model_answer_ar: bestCause?.explain_ar || bestCause?.en_fact || "",
    key_points: [bestCause?.en_fact || "", bestCause?.trick_ar || ""].filter(Boolean)
  };
}

export async function generateSmartPlan({ slidesSlice, from, to, title, settings, signal, onProgress = () => {} }) {
  await ensureLiveModels(false);
  const fastModel = settings.lanes[0].model;
  const fallbacks = [...new Set([fastModel, settings.lanes[1].model, settings.lanes[2].model])];

  // Focused 6-7 slide parallel chunks so the AI extracts EVERY atomic fact per slide without compressing!
  const chunks = [];
  if (slidesSlice.length <= 7) {
    chunks.push(slidesSlice);
  } else {
    const perChunk = slidesSlice.length <= 16 ? Math.ceil(slidesSlice.length / 2) : 7;
    for (let i = 0; i < slidesSlice.length; i += perChunk) chunks.push(slidesSlice.slice(i, i + perChunk));
  }

  let doneChunks = 0;
  onProgress({ pct: 15, text: `⚡ بنفحص كل سلايد بعمق لاستخراج كل معلومة (${from}–${to})…` });

  const runChunk = async (ch, idx) => {
    const prompt = buildSmartChunkPrompt(ch, idx, chunks.length, title);
    const res = await PROVIDERS.openrouter.generate({
      model: fastModel,
      fallbacks,
      costCat: "zt",
      system: "You are a 1st-year medical professor building an atomic English-first SMART study deck. Output strictly valid JSON only.",
      text: prompt,
      maxTokens: 7800,
      temperature: 0.22,
      reasoningEffort: "minimal",
      signal,
      timeoutMs: 70000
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
      console.warn("[MIA SMART v3 chunk retry]", e?.message || e);
      parsed = await runChunk(ch, idx);
    }
    doneChunks++;
    onProgress({
      pct: Math.round(15 + (doneChunks / chunks.length) * 78),
      text: chunks.length > 1 ? `⚡ تم فحص دفعة ${doneChunks} من ${chunks.length} بدقة كاملة…` : `⚡ بنرتّب الأسئلة الإنجليزي والشرح…`
    });
    return parsed;
  }));

  const chunkResults = settledChunks.map(r => {
    if (r.status === "fulfilled") return r.value;
    lastChunkErr = r.reason;
    console.warn("[MIA SMART v3 chunk failed]", r.reason?.message || r.reason);
    return null;
  });
  if (chunkResults.every(r => !r) && lastChunkErr) throw lastChunkErr;

  const overviews = [];
  const items = [];
  const seenKeys = new Set();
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
      const enFact = String(ri?.en_fact || "").trim();
      const explainAr = String(ri?.explain_ar || (Array.isArray(ri?.explain_points) ? ri.explain_points.join(" ") : "")).trim();
      if (!tAr && !enFact) continue;
      if (!enFact && !explainAr) continue;

      const slideN = Number(ri?.slide);
      const safeSlide = (Number.isFinite(slideN) && slideN >= from && slideN <= to) ? Math.floor(slideN) : (chSlides[0]?.n || from);
      const dedupeKey = `${safeSlide}|${(enFact || tAr).toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, "").slice(0, 48)}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      const cat = SMART_CATS[ri?.cat] ? ri.cat : "term";
      const num = items.length + 1;
      items.push({
        id: `sm3_${from}_${to}_${num}`,
        num,
        slide: safeSlide,
        cat,
        title_ar: tAr || enFact.slice(0, 48),
        en_fact: enFact,
        compare: cat === "compare" ? normalizeCompare(ri?.compare) : null,
        flow: cat === "cause" ? normalizeFlow(ri?.flow) : null,
        explain_ar: explainAr,
        key_terms: normalizeKeyTerms(ri?.key_terms),
        trick_ar: String(ri?.trick_ar || "").trim(),
        quiz: normalizeQuiz(ri?.quiz, tAr || enFact)
      });
    }

    for (const cp of (Array.isArray(parsed.checkpoints) ? parsed.checkpoints : [])) {
      const qAr = String(cp?.question_ar || "").trim();
      if (qAr.length < 10) continue;
      const localAfter = Math.max(1, parseInt(cp?.after_count, 10) || 5);
      aiCheckpoints.push({
        after_count: baseOffset + localAfter,
        question_ar: qAr,
        model_answer_ar: String(cp?.model_answer_ar || "").trim(),
        key_points: Array.isArray(cp?.key_points) ? cp.key_points.map(x => String(x || "").trim()).filter(Boolean).slice(0, 4) : []
      });
    }
  }

  if (!items.length) throw new Error("تعذّر استخراج خطة التقفيل — جرّب مرة تانية.");

  const counts = { total: items.length, term: 0, compare: 0, cause: 0, exam: 0 };
  for (const it of items) {
    counts[it.cat] = (counts[it.cat] || 0) + 1;
  }

  const targetSlots = [];
  if (items.length >= 6) {
    for (let k = 5; k < items.length; k += 5) targetSlots.push(k);
  }

  const checkpoints = targetSlots.map(slot => {
    const match = aiCheckpoints.find(cp => Math.abs(cp.after_count - slot) <= 2);
    const recent = items.slice(Math.max(0, slot - 5), slot);
    if (match) {
      return {
        after_count: slot,
        question_ar: match.question_ar,
        model_answer_ar: match.model_answer_ar || recent[recent.length - 1]?.explain_ar || "",
        key_points: match.key_points
      };
    }
    return buildHonestFallbackCheckpoint(recent, slot);
  });

  // Coverage stats so the student sees real slide coverage honestly!
  const coveredSlides = new Set(items.map(it => it.slide)).size;

  return {
    version: 3,
    title: title || "محاضرة طبية",
    from,
    to,
    createdAt: Date.now(),
    overview_ar: overviews.slice(0, 2).join(" "),
    coveredSlides,
    counts,
    items,
    checkpoints
  };
}

// Fast ~2s Voice/Text Recall Evaluator (NO response_format to prevent gemini-2.5-flash-lite loops!)
export async function evaluateSmartCheckpoint({ checkpoint, recentItems = [], studentAnswer, signal }) {
  const ans = String(studentAnswer || "").trim();
  if (ans.length < 4) {
    throw new Error("اكتب أو سجّل إجابة قصيرة الأول علشان نقيّمها.");
  }

  const expected = checkpoint?.model_answer_ar || (checkpoint?.key_points || []).join(" · ");
  const prompt = `You are a friendly 1st-year Egyptian medical tutor evaluating a quick recall answer.

QUESTION: ${checkpoint?.question_ar || ""}
MODEL ANSWER: ${expected}
STUDENT ANSWER: """${ans}"""

Evaluate fairly and briefly in Egyptian Arabic (keep English medical terms in exact English wrapped in single backticks).
Return ONLY valid JSON:
{
  "score": 85,
  "verdict_ar": "ممتاز!" or "قريب جداً!" or "راجع الإجابة تحت",
  "nailed_ar": "سطر واحد: إيه اللي قلته صح",
  "missed_ar": "سطر واحد: النقطة اللي ناقصة أو تريكاية زيادة",
  "golden_line_ar": "الخلاصة في جملة واحدة"
}`;

  const res = await PROVIDERS.openrouter.generate({
    model: "google/gemini-2.5-flash-lite",
    fallbacks: ["google/gemini-2.5-flash-lite", "google/gemini-3.8-flash"],
    costCat: "zt",
    system: "Return strictly valid JSON only. Concise Egyptian Arabic.",
    text: prompt,
    maxTokens: 380,
    temperature: 0.2,
    signal,
    timeoutMs: 18000
  });

  const parsed = parseJsonLoose(res.text);
  const rawScore = Number(parsed?.score);
  const score = Number.isFinite(rawScore) ? Math.max(0, Math.min(100, Math.round(rawScore))) : 70;
  return {
    score,
    verdict_ar: String(parsed?.verdict_ar || (score >= 80 ? "ممتاز يا دكتور!" : score >= 50 ? "قريب جداً!" : "راجع الإجابة النموذجية")).trim(),
    nailed_ar: String(parsed?.nailed_ar || "فهمك للفكرة الأساسية صح.").trim(),
    missed_ar: String(parsed?.missed_ar || "راجع السطر الذهبي للتثبيت.").trim(),
    golden_line_ar: String(parsed?.golden_line_ar || expected || "").trim()
  };
}
