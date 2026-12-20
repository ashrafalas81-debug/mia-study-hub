// ==================== TOOL: EL-ZATOUNA v2 — 3-TAB PARALLEL AI ENGINE (ITEMS + TRICKS + CONFUSION KILLER) ====================
import { escapeHtml, bidiHtml, cleanSlideTextForPrompt } from "../../core/text-bidi.js";
import { ensureLiveModels, parseJsonLoose, PROVIDERS } from "../../core/ai-client.js";

export const ZT_ROLE_META = {
  def:     { label: "أساس وتعريف", cls: "def" },
  cause:   { label: "ميكانيزم وسبب", cls: "cause" },
  result:  { label: "نتيجة وأثر", cls: "result" },
  compare: { label: "تفريقة ومقارنة", cls: "compare" },
  exam:    { label: "موضع سؤال", cls: "exam" }
};

export function stripZtMarkers(raw) {
  return String(raw || "")
    .replace(/\bCODE\d+\b/g, "")
    .replace(/\[\[|\]\]|\{\{|\}\}|\(\(|\)\)|<<|>>/g, "")
    .replace(/[`*_]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function hasNewZatounaSchema(ztData) {
  return Boolean(
    ztData &&
    ((Array.isArray(ztData.items) && ztData.items.length > 0) ||
     (Array.isArray(ztData.tricks) && ztData.tricks.length > 0) ||
     (Array.isArray(ztData.sets) && ztData.sets.length > 0))
  );
}

// Formats Arabic prose with clean clickable <bdi class="en-inline" dir="ltr"> terms (safe for Web & PDF!)
export function formatZatounaHtml(raw, { forPdf = false } = {}) {
  let txt = String(raw || "")
    .replace(/\bCODE\d+\b/g, "")
    .replace(/\[\[([^\[\]]+)\]\]/g, "`$1`")
    .replace(/\{\{([^{}]+)\}\}/g, "**$1**")
    .replace(/\[\[|\]\]|\{\{|\}\}|\(\(|\)\)|<<|>>/g, "")
    .replace(/⬅️|⬅/g, "←")
    .replace(/➡️|➡/g, "→")
    .trim();

  const medTerms = [];
  const renderTerm = term => {
    const clean = stripZtMarkers(term).replace(/^[.,;:]+|[.,;:]+$/g, "").trim();
    if (!clean) return "";
    if (forPdf) {
      return `<bdi class="zt-pdf-en" dir="ltr">${escapeHtml(clean)}</bdi>`;
    }
    return `<bdi class="en-inline" dir="ltr" lang="en" data-speak="${escapeHtml(clean)}" title="اضغط لسماع النطق الطبي">${escapeHtml(clean)}</bdi>`;
  };

  const tokenized = txt.replace(/`([^`]+)`/g, (_, inner) => {
    const id = medTerms.length;
    medTerms.push(renderTerm(inner));
    return `\uE000ZT${id}\uE001`;
  });

  const bolded = tokenized.replace(/\*\*([^*]+)\*\*/g, (_, inner) => {
    return forPdf ? `<b>${inner}</b>` : `<strong>${inner}</strong>`;
  });

  const parts = bolded.split(/(<strong>|<\/strong>|<b>|<\/b>)/g);
  let html = parts.map(p => {
    if (p === "<strong>" || p === "</strong>" || p === "<b>" || p === "</b>") return p;
    return bidiHtml(p).replace(/<bdi dir="ltr" lang="en">([^<]+)<\/bdi>/g, (_, en) => {
      const trimmed = en.trim();
      if (!forPdf && /^[A-Za-z][A-Za-z0-9\-\/\s]{1,42}$/.test(trimmed)) {
        return `<bdi class="en-inline" dir="ltr" lang="en" data-speak="${escapeHtml(trimmed)}" title="اضغط لسماع النطق الطبي">${escapeHtml(trimmed)}</bdi>`;
      }
      return `<bdi dir="ltr" lang="en">${escapeHtml(en)}</bdi>`;
    });
  }).join("");

  html = html.replace(/\uE000ZT(\d+)\uE001/g, (_, id) => medTerms[Number(id)] || "");
  if (forPdf) {
    html = html.replace(/->|=>/g, `<span class="zt-pdf-arr">&#x200F;←&#x200F;</span>`);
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

// Keep backward-compatible helper for any legacy saved data
export function normalizeZatounaSections(ztData) {
  if (Array.isArray(ztData?.sections) && ztData.sections.length) {
    return ztData.sections.filter(sec => Array.isArray(sec?.nodes) && sec.nodes.length);
  }
  if (Array.isArray(ztData?.nodes) && ztData.nodes.length) {
    return [{ section_title: "زتونة المحاضرة المتسلسلة", nodes: ztData.nodes }];
  }
  return [];
}

function buildItemsAndTricksPrompt(activeSlides, from, to, title) {
  const slidePayload = activeSlides.map(s => ({
    n: s.n,
    text: cleanSlideTextForPrompt(s.text || "").slice(0, 1400)
  }));
  const targetItems = Math.min(18, Math.max(12, Math.round(activeSlides.length * 1.1)));
  const targetTricks = Math.min(12, Math.max(8, Math.round(activeSlides.length * 0.7)));

  return `You are "El-Zatouna (الزتونة)" — an elite Egyptian medical educator building a razor-sharp 3-tab exam mastery hub for a 1st-year medical student.

LECTURE: "${title || "Medical Lecture"}" (Slides ${from}–${to}).

Generate TWO comprehensive sections from the teaching slides below (skip cover/ILO/references slides):

1. "items" (EXACTLY ${targetItems} high-yield MCQ trigger cards covering the entire lecture range):
   - "cue": Exact English MCQ trigger phrase / clinical presentation / stem keyword.
   - "ans": Exact English answer + short Arabic meaning (e.g. "Arithmetic mean — المتوسط الحسابي").
   - "explain": 2 to 3 CLEAR, detailed Egyptian Arabic sentences explaining the exact mechanism/reason so the student deeply understands *why* this is the right answer. Wrap English medical terms in single backticks \`Term\`.
   - "slide": Exact integer slide number (${from}..${to}).

2. "tricks" (EXACTLY ${targetTricks} professor-trap & look-alike cards):
   - "title": Clear English concept/trap title.
   - "concept": 2 to 3 clear Egyptian Arabic sentences explaining the actual medical concept simply first (never cryptic!).
   - "trap": How professors twist the wording in MCQs + the exact right answer.
   - "vs": Contrast with the closest look-alike concept that students confuse it with.
   - "slide": Exact integer slide number (${from}..${to}).

Return STRICT JSON ONLY:
{
  "summary": "ملخص خريطة المحاضرة في سطرين بالمصري الواضح",
  "items": [
    {"cue": "...", "ans": "...", "explain": "...", "slide": ${from}}
  ],
  "tricks": [
    {"title": "...", "concept": "...", "trap": "...", "vs": "...", "slide": ${from}}
  ]
}

TEACHING SLIDES:
${JSON.stringify(slidePayload)}`;
}

function buildSortingSetsPrompt(activeSlides, from, to, title) {
  const slidePayload = activeSlides.map(s => ({
    n: s.n,
    text: cleanSlideTextForPrompt(s.text || "").slice(0, 1300)
  }));

  return `You are "El-Zatouna Confusion Killer" — designing an interactive rapid sorting game ("افصل المتشابهات") for a 1st-year medical student.

LECTURE: "${title || "Medical Lecture"}" (Slides ${from}–${to}).

Generate 3 to 4 easily confused comparison groups ("sets") strictly from the lecture slides below:
- "groupTitle": Clear Arabic + English title of the confused group (e.g. "مقاييس النزعة المركزية (Mean vs Median vs Mode)").
- "options": 3 or 4 short English category names (exact terms students confuse).
- "drills": 6 to 8 distinguishing clues per group:
  - "clue": A concise clinical feature, exam phrasing, or property (Arabic with English keywords in backticks, or clear English clue).
  - "ans": 0-based integer index into "options" (0..options.length-1).
  - "why": 1 to 2 crisp Egyptian Arabic sentences explaining *why* it belongs to that option.

Return STRICT JSON ONLY:
{
  "sets": [
    {
      "groupTitle": "...",
      "options": ["Option 1", "Option 2", "Option 3"],
      "drills": [
        {"clue": "...", "ans": 0, "why": "..."}
      ]
    }
  ]
}

TEACHING SLIDES:
${JSON.stringify(slidePayload)}`;
}

function sanitizeItems(rawItems, from, to) {
  if (!Array.isArray(rawItems)) return [];
  const seen = new Set();
  const out = [];
  for (const it of rawItems) {
    const cue = stripZtMarkers(it?.cue || "");
    const ans = stripZtMarkers(it?.ans || "");
    const explain = String(it?.explain || "").trim();
    if (!cue || !ans) continue;
    const key = cue.toLowerCase().slice(0, 60);
    if (seen.has(key)) continue;
    seen.add(key);
    const sn = Math.max(from, Math.min(to, Number(it?.slide) || from));
    out.push({ cue, ans, explain, slide: sn });
  }
  return out;
}

function sanitizeTricks(rawTricks, from, to) {
  if (!Array.isArray(rawTricks)) return [];
  const seen = new Set();
  const out = [];
  for (const tr of rawTricks) {
    const title = stripZtMarkers(tr?.title || "");
    const concept = String(tr?.concept || "").trim();
    const trap = String(tr?.trap || "").trim();
    const vs = String(tr?.vs || "").trim();
    if (!title || (!concept && !trap)) continue;
    const key = title.toLowerCase().slice(0, 60);
    if (seen.has(key)) continue;
    seen.add(key);
    const sn = Math.max(from, Math.min(to, Number(tr?.slide) || from));
    out.push({ title, concept, trap, vs, slide: sn });
  }
  return out;
}

function sanitizeSets(rawSets) {
  if (!Array.isArray(rawSets)) return [];
  const out = [];
  for (const st of rawSets) {
    const groupTitle = stripZtMarkers(st?.groupTitle || "");
    const options = Array.isArray(st?.options) ? st.options.map(o => stripZtMarkers(o)).filter(Boolean).slice(0, 4) : [];
    if (options.length < 2) continue;
    const drills = [];
    for (const dr of (Array.isArray(st?.drills) ? st.drills : [])) {
      const clue = String(dr?.clue || "").trim();
      const ans = Number(dr?.ans);
      const why = String(dr?.why || "").trim();
      if (!clue || !Number.isInteger(ans) || ans < 0 || ans >= options.length) continue;
      drills.push({ clue, ans, why });
    }
    if (drills.length >= 2) {
      out.push({ groupTitle: groupTitle || options.join(" vs "), options, drills });
    }
  }
  return out;
}

// Fast 2-Batch Parallel Generator (Batch A: items + tricks | Batch B: sets game)
export async function generateZatounaData({ slidesSlice, from, to, title, settings, signal, onProgress = () => {} }) {
  await ensureLiveModels(false);
  const fastModel = settings.lanes[0].model;
  const fallbacks = [...new Set([fastModel, settings.lanes[1].model, settings.lanes[2].model])];

  const teachingSlides = slidesSlice.filter(s => !isNonTeachingSlide(s));
  const activeSlides = teachingSlides.length ? teachingSlides : slidesSlice;

  onProgress({ pct: 18, text: `جاري تجهيز شفرات الأسئلة وتريكات الدكاترة ولعبة التفريقات (${from}–${to})…` });

  const callJson = async (prompt, maxTokens) => {
    const res = await PROVIDERS.openrouter.generate({
      model: fastModel,
      fallbacks,
      costCat: "zt",
      system: "You are El-Zatouna Medical Educator. Output strictly valid JSON only.",
      text: prompt,
      maxTokens,
      temperature: 0.25,
      reasoningEffort: "minimal",
      signal,
      timeoutMs: 62000
    });
    return parseJsonLoose(res.text);
  };

  const runWithRetry = async (fn, label) => {
    try {
      return await fn();
    } catch (e) {
      if (e?.code === "aborted" || e?.name === "AbortError") throw e;
      console.warn(`[MIA ZT ${label} retry]`, e?.message || e);
      return await fn();
    }
  };

  let doneCount = 0;
  const [resA, resB] = await Promise.allSettled([
    runWithRetry(() => callJson(buildItemsAndTricksPrompt(activeSlides, from, to, title), 6800), "items_tricks")
      .then(v => { doneCount++; onProgress({ pct: doneCount === 1 ? 58 : 92, text: doneCount === 1 ? "تم تجهيز شفرات الأسئلة والتريكات…" : "اكتمل بناء الزتونة!" }); return v; }),
    runWithRetry(() => callJson(buildSortingSetsPrompt(activeSlides, from, to, title), 4800), "sets")
      .then(v => { doneCount++; onProgress({ pct: doneCount === 1 ? 58 : 92, text: doneCount === 1 ? "تم تجهيز لعبة افصل المتشابهات…" : "اكتمل بناء الزتونة!" }); return v; })
  ]);

  const dataA = resA.status === "fulfilled" ? resA.value : null;
  const dataB = resB.status === "fulfilled" ? resB.value : null;

  if (!dataA && !dataB) {
    throw (resA.reason || resB.reason || new Error("تعذّر توليد الزتونة — جرّب مرة أخرى."));
  }

  const items = sanitizeItems(dataA?.items, from, to);
  const tricks = sanitizeTricks(dataA?.tricks, from, to);
  const sets = sanitizeSets(dataB?.sets);

  if (!items.length && !tricks.length && !sets.length) {
    throw new Error("لم يتم استخراج محتوى الزتونة — جرّب مرة تانية.");
  }

  return {
    schemaVersion: 2,
    title: title || "محاضرة طبية",
    from,
    to,
    createdAt: Date.now(),
    threadSummary: String(dataA?.summary || "").trim(),
    items,
    tricks,
    sets
  };
}
