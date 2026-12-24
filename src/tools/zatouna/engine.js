// ==================== TOOL: EL-ZATOUNA — PURE AI & FORMATTING ENGINE (ZERO DOM!) ====================
import { escapeHtml, bidiHtml, cleanSlideTextForPrompt } from "../../core/text-bidi.js";
import { ensureLiveModels, parseJsonLoose, PROVIDERS } from "../../core/ai-client.js";

export const ZT_ROLE_META = {
  def:     { label: "أساس وتعريف", cls: "def" },
  cause:   { label: "ميكانيزم وسبب", cls: "cause" },
  result:  { label: "نتيجة وأثر", cls: "result" },
  compare: { label: "تفريقة ومقارنة", cls: "compare" },
  exam:    { label: "موضع سؤال", cls: "exam" }
};

// Bulletproof sanitizer: strips ANY leaked [[ ]], {{ }}, (( )), << >>, backticks, or markdown markers
export function stripZtMarkers(raw) {
  return String(raw || "")
    .replace(/\bCODE\d+\b/g, "")
    .replace(/\[\[|\]\]|\{\{|\}\}|\(\(|\)\)|<<|>>/g, "")
    .replace(/[`*_]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// Recursive Bulletproof Rich Formatter (ZERO raw brackets, per-word PDF highlighter, strict BiDi isolation!)
export function formatZatounaHtml(raw, { forPdf = false } = {}) {
  let txt = String(raw || "")
    .replace(/\bCODE\d+\b/g, "")
    .replace(/\[\[([^\[\]]+)\]\]/g, "`$1`")
    .replace(/\{\{([^{}]+)\}\}/g, "**$1**")
    .replace(/\(\(([^()]+)\)\)/g, "$1")
    .replace(/<<([^<>]+)>>/g, "$1")
    .replace(/\[\[([^\[\]]+)\]\]/g, "`$1`")
    .replace(/\{\{([^{}]+)\}\}/g, "**$1**")
    .replace(/\[\[|\]\]|\{\{|\}\}|\(\(|\)\)|<<|>>/g, "")
    .trim();

  const renderTerm = term => {
    const clean = stripZtMarkers(term).replace(/^[.,;:]+|[.,;:]+$/g, "").trim();
    if (!clean) return "";
    if (forPdf) {
      return `<bdi class="zt-pdf-en" dir="ltr">${escapeHtml(clean)}</bdi>`;
    }
    return `<code class="med-term" dir="ltr" data-speak="${escapeHtml(clean)}" title="اضغط لسماع النطق الطبي">${escapeHtml(clean)}</code>`;
  };

  // Per-word inline-block highlight for PDF (100% immune to html2canvas multi-line RTL bounding-box wipeout!)
  const wrapHighlight = inner => {
    if (!forPdf) {
      const sub = inner.split(/(`[^`]+`)/g).map(sp =>
        (sp.startsWith("`") && sp.endsWith("`")) ? renderTerm(sp.slice(1, -1)) : bidiHtml(sp)
      ).join("");
      return `<mark class="zt-hl-key">${sub}</mark>`;
    }
    return inner.split(/(`[^`]+`)/g).map(sp => {
      if (sp.startsWith("`") && sp.endsWith("`")) return renderTerm(sp.slice(1, -1));
      return sp.split(/(\s+)/).map(tok => {
        if (!tok) return "";
        if (/^\s+$/.test(tok)) return " ";
        return `<span class="zt-pdf-hl">${bidiHtml(tok)}</span>`;
      }).join("");
    }).join("");
  };

  const renderPlainAndBold = seg => {
    const boldParts = seg.split(/(\*\*[^*]+\*\*)/g);
    return boldParts.map(bp => {
      if (bp.length > 4 && bp.startsWith("**") && bp.endsWith("**")) {
        const inner = bp.slice(2, -2).trim();
        return inner ? wrapHighlight(inner) : "";
      }
      return bidiHtml(bp.replace(/\*\*/g, ""));
    }).join("");
  };

  const parts = txt.split(/(`[^`]+`)/g);
  let html = parts.map(p => {
    if (p.length >= 2 && p.startsWith("`") && p.endsWith("`")) return renderTerm(p.slice(1, -1));
    return renderPlainAndBold(p);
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

export function normalizeZatounaSections(ztData) {
  if (Array.isArray(ztData?.sections) && ztData.sections.length) {
    return ztData.sections.filter(sec => Array.isArray(sec?.nodes) && sec.nodes.length);
  }
  if (Array.isArray(ztData?.nodes) && ztData.nodes.length) {
    return [{ section_title: "زتونة المحاضرة المتسلسلة", nodes: ztData.nodes }];
  }
  return [];
}

export function buildZatounaChunkPrompt(slides, chunkIdx, totalChunks, lectureTitle) {
  const teachingSlides = slides.filter(s => !isNonTeachingSlide(s));
  const activeSlides = teachingSlides.length ? teachingSlides : slides;
  const firstN = activeSlides[0]?.n || slides[0]?.n || 1;
  const lastN = activeSlides[activeSlides.length - 1]?.n || slides[slides.length - 1]?.n || firstN;
  const targetMin = Math.max(4, Math.round(activeSlides.length * 1.1));
  const targetMax = Math.max(targetMin + 4, Math.round(activeSlides.length * 1.9));

  return `You are "El-Zatouna (الزتونة)" — the smartest, clearest Egyptian medical senior writing an A+ exam-ready summary sheet for a 1st-year medical student.

LECTURE: "${lectureTitle || "Medical Lecture"}"${totalChunks > 1 ? ` — Part ${chunkIdx + 1}/${totalChunks}` : ""} (Teaching Slides ${firstN}–${lastN}).

WHAT MAKES YOUR SUMMARY BRILLIANT (READ CAREFULLY):
1. GROUP INTO LOGICAL THEMATIC STATIONS ("sections"):
   - Organize the lecture into 3 to 6 logical chapters/stations (e.g., "١. تعريف وتصنيف المفاصل", "٢. المفاصل الليفية الثابتة (Fibrous)", "٣. المفاصل الغضروفية (Cartilaginous)", "٤. المفاصل الزلالية (Synovial) وتركيبها وحركاتها").
   - NEVER dump 35 fragmented one-line bullets! Merge closely related details of the SAME sub-concept into ONE rich, crystal-clear, connected sentence.
   - Aim for ${targetMin} to ${targetMax} well-crafted, high-density, connected numbered points total across all sections.
2. NATURAL 1ST-YEAR FLOW ("جمل مترابطة بتشرح بعضها ببساطة"):
   - Write in smooth, natural, crystal-clear Egyptian Arabic that a 1st-year med student understands immediately on first read.
   - Make each numbered point flow logically from the previous one.
   - When introducing a tough Latin/Greek term (like Gomphosis, Synchondrosis, Retinacula, Aponeurosis), add a quick 2–4 word plain Egyptian intuition so the student truly UNDERSTANDS, not just memorizes!
3. ZERO SKIPPING, ZERO JUNK, ZERO REPETITION:
   - Cover 100% of real medical facts, classifications, anatomical structures, examples, numbers, mechanisms, and clinical points from the teaching slides.
   - STRICTLY SKIP cover slides, ILO / Learning Objectives, titles, and diagram-label-only slides.
   - NEVER repeat the same fact twice in two different points!
4. CLEAN, RESTRAINED FORMATTING (ONLY 2 SIMPLE MARKERS — NEVER USE [[ ]], {{ }}, (( )), OR << >>!):
   - Wrap English medical terms in single backticks: \`Fibrous joints\`, \`Ossification\`, \`Hinge joint\`.
   - Wrap ONLY the 1–2 MOST decisive Arabic key facts/numbers in double asterisks: **مبيسمحش بأي حركة**, **حالة مرضية**, **محور أفقي**.
   - NEVER over-highlight! At least 75% of each sentence MUST remain calm plain text.
   - DO NOT put any markdown or backticks inside "section_title", "item_a", or "item_b".
5. OPTIONAL CAUSE->EFFECT & EXAM CLUE SUB-LINES (ONLY WHEN TRULY GENUINE!):
   - "cause_effect": Leave empty "" for normal definitions/classifications! Fill ONLY when there is a REAL cause/mechanism leading to a consequence.
   - "exam_tip": Leave empty "" unless there is a REAL high-yield MCQ trap or buzzword.
6. SHARP CONTRASTS TABLE ("contrasts"):
   - Extract 3 to 6 crisp side-by-side comparison pairs of easily confused terms from these slides.
   - CRITICAL RTL RULE FOR "exam_clue_ar": ALWAYS write in clear Arabic FIRST, then the English keyword in backticks, e.g. "لو السؤال قالك التصاق قوي ← اختار \`Palms & Soles\`؛ ولو سائب ← اختار \`Dorsum\`" (NEVER chain multiple English phrases with arrows!).

Return STRICT JSON ONLY:
{
  "thread_summary_ar": "خريطة المحاضرة في سطرين واضحين بالمصري بتربط الصورة الكبيرة كلها قبل ما الطالب يقرأ النقط",
  "sections": [
    {
      "section_title": "عنوان المحطة الواضح بالمصري",
      "nodes": [
        {
          "role": "def | cause | result | compare | exam",
          "slides": [${firstN}],
          "statement_ar": "جملة مصرية مترابطة فيها المصطلح بـ \`English\` والكلمة المحورية فقط بـ **highlight**.",
          "cause_effect": "",
          "exam_tip": ""
        }
      ]
    }
  ],
  "contrasts": [
    {
      "item_a": "Term A",
      "item_b": "Term B",
      "key_diff_ar": "الفرق الجوهري الحاسم بالمصري",
      "exam_clue_ar": "لو قالك كذا ← اختار \`Term A\`؛ ولو قالك كذا ← اختار \`Term B\`"
    }
  ]
}

TEACHING SLIDES (${firstN}–${lastN}):
${JSON.stringify(activeSlides.map(s => ({ n: s.n, text: cleanSlideTextForPrompt(s.text || "").slice(0, 1900) })))}`;
}

// Pure Reusable Generator (can be called directly from ANY React/Next.js/Node app!)
export async function generateZatounaData({ slidesSlice, from, to, title, settings, signal, onProgress = () => {} }) {
  await ensureLiveModels(false);
  const fastModel = settings.lanes[0].model;
  const fallbacks = [...new Set([fastModel, settings.lanes[1].model, settings.lanes[2].model])];

  // Parallel Speed Chunking: <=10 slides -> 1 call; 11..24 -> 2 parallel calls (~2x faster!); >24 -> ~14-slide parallel chunks!
  const chunks = [];
  if (slidesSlice.length <= 10) {
    chunks.push(slidesSlice);
  } else {
    const numChunks = slidesSlice.length <= 24 ? 2 : Math.ceil(slidesSlice.length / 14);
    const perChunk = Math.ceil(slidesSlice.length / numChunks);
    for (let i = 0; i < slidesSlice.length; i += perChunk) chunks.push(slidesSlice.slice(i, i + perChunk));
  }

  let doneChunks = 0;
  onProgress({ pct: 25, text: `🫒 جاري تنظيم وربط سلايد ${from}–${to} في محطات وجمل ذكية مترابطة…` });

  const runChunk = async (ch, idx) => {
    const prompt = buildZatounaChunkPrompt(ch, idx, chunks.length, title);
    const res = await PROVIDERS.openrouter.generate({
      model: fastModel,
      fallbacks,
      costCat: "zt",
      system: "You are El-Zatouna Medical Educator. Output strictly valid JSON only. Never use [[ ]], {{ }}, (( )), or << >> markers.",
      text: prompt,
      maxTokens: 6400,
      temperature: 0.25,
      reasoningEffort: "minimal",
      signal,
      timeoutMs: 62000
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
      console.warn("[MIA ZT chunk retry]", e?.message || e);
      parsed = await runChunk(ch, idx);
    }
    doneChunks++;
    onProgress({
      pct: Math.round(25 + (doneChunks / chunks.length) * 68),
      text: chunks.length > 1 ? `🫒 تم تنظيم جزء ${doneChunks}/${chunks.length}…` : `🫒 تم استخراج وتنسيق الزتونة…`
    });
    return parsed;
  }));

  const chunkResults = settledChunks.map(r => {
    if (r.status === "fulfilled") return r.value;
    lastChunkErr = r.reason;
    console.warn("[MIA ZT chunk failed]", r.reason?.message || r.reason);
    return null;
  });
  if (chunkResults.every(r => !r) && lastChunkErr) throw lastChunkErr;

  const seenFingerprints = new Set();
  const mergedSections = [];
  const flatNodes = [];
  const mergedContrasts = [];
  const seenContrasts = new Set();
  const summaries = [];
  let globalNum = 0;

  for (let cIdx = 0; cIdx < chunkResults.length; cIdx++) {
    const parsed = chunkResults[cIdx] || {};
    const chSlides = chunks[cIdx];
    if (parsed.thread_summary_ar) {
      const cleanSum = String(parsed.thread_summary_ar).trim();
      if (cleanSum) summaries.push(cleanSum);
    }

    const rawSecs = Array.isArray(parsed.sections) && parsed.sections.length
      ? parsed.sections
      : (Array.isArray(parsed.nodes) ? [{ section_title: "زتونة المحاضرة المتسلسلة", nodes: parsed.nodes }] : []);

    for (const rs of rawSecs) {
      const secTitle = stripZtMarkers(rs?.section_title || `محطة ${mergedSections.length + 1}`);
      const cleanSecNodes = [];
      for (const rn of (Array.isArray(rs?.nodes) ? rs.nodes : [])) {
        const stmt = String(rn?.statement_ar || "").trim();
        if (stmt.length < 14) continue;
        const fp = stripZtMarkers(stmt).replace(/[،.,:;!؟\s]+/g, "").toLowerCase().slice(0, 80);
        if (seenFingerprints.has(fp)) continue;
        seenFingerprints.add(fp);

        const validRole = ZT_ROLE_META[rn?.role] ? rn.role : "def";
        const slArr = Array.isArray(rn?.slides) && rn.slides.length
          ? rn.slides.map(Number).filter(n => n >= from && n <= to)
          : [chSlides[0]?.n || from];

        globalNum++;
        const nodeObj = {
          num: globalNum,
          role: validRole,
          slides: [...new Set(slArr)],
          statement_ar: stmt,
          cause_effect: String(rn?.cause_effect || "").trim(),
          exam_tip: String(rn?.exam_tip || "").trim()
        };
        cleanSecNodes.push(nodeObj);
        flatNodes.push(nodeObj);
      }
      if (cleanSecNodes.length) {
        mergedSections.push({ section_title: secTitle, nodes: cleanSecNodes });
      }
    }

    for (const rc of (Array.isArray(parsed.contrasts) ? parsed.contrasts : [])) {
      const a = stripZtMarkers(rc?.item_a);
      const b = stripZtMarkers(rc?.item_b);
      if (!a || !b) continue;
      const cKey = `${a.toLowerCase()}|${b.toLowerCase()}`;
      if (seenContrasts.has(cKey)) continue;
      seenContrasts.add(cKey);
      mergedContrasts.push({
        item_a: a,
        item_b: b,
        key_diff_ar: String(rc.key_diff_ar || "").trim(),
        exam_clue_ar: String(rc.exam_clue_ar || "").trim()
      });
    }
  }

  if (!flatNodes.length) throw new Error("لم يتم استخراج جمل الزتونة — جرّب مرة تانية.");

  return {
    title: title || "محاضرة طبية",
    from,
    to,
    createdAt: Date.now(),
    threadSummary: summaries.join(" "),
    sections: mergedSections,
    nodes: flatNodes,
    contrasts: mergedContrasts
  };
}
