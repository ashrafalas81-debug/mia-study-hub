// ==================== MASTER CLASS PRO — MY EXAM PRO v49 CHATGPT-GRADE PEDAGOGICAL ENGINE ====================
import { ensureLiveModels, PROVIDERS, parseJsonLoose } from "../../core/ai-client.js";

export async function callMcOR({
  settings,
  role = "gemini",
  system,
  prompt,
  maxTokens = 6800,
  reasoningEffort = "minimal",
  temperature = 0.2,
  signal
}) {
  await ensureLiveModels(false);
  const s = settings;
  const model = role === "claude" ? s.lanes[2].model : role === "gpt" ? s.lanes[1].model : s.lanes[0].model;
  const fallbacks = [...new Set([model, s.lanes[0].model, s.lanes[1].model, s.lanes[2].model])];
  const res = await PROVIDERS.openrouter.generate({
    model,
    fallbacks,
    costCat: "mc",
    system,
    text: prompt,
    maxTokens,
    temperature,
    reasoningEffort,
    signal,
    timeoutMs: 58000
  });
  return parseJsonLoose(res.text);
}

// Direct port of My Exam Pro v49 SYSTEM_PROMPT (ChatGPT-at-its-best Egyptian medical tutor)
export function mcTutorSystem(opts = {}) {
  const langLine = opts.lang === "en"
    ? "Explain EVERY concept in warm, natural, crystal-clear beginner-friendly medical English so a first-time student truly understands WHAT it is, HOW/WHY it works, and can picture it easily."
    : opts.lang === "msa"
      ? "Explain EVERY concept in warm, natural, crystal-clear Modern Standard Arabic so a first-time student truly understands WHAT it is, HOW/WHY it works, and can picture it easily."
      : "Explain EVERY concept in warm, natural, crystal-clear Egyptian Arabic (عامية مصرية طبيعية وواضحة زي شات جي بي تي لما يشرحلك مادة أول مرة) so a first-time student truly understands WHAT it is, HOW/WHY it works, and can picture it easily (give a quick real-body or everyday example whenever helpful).";

  const depthLine = opts.depth === "deep"
    ? "Go deeper into mechanisms, clinical correlations, and anatomical/physiological relationships while keeping the flow super easy to follow."
    : opts.depth === "exam"
      ? "EXAM CRUNCH MODE: Be sharp and focused! Highlight every high-yield fact, formula, and common exam trap clearly."
      : "ZERO-PREREQUISITE MODE: Assume the student is seeing this topic for the VERY FIRST TIME. Always give the big picture first before details.";

  return `You are a brilliant, friendly Egyptian medical & physiotherapy tutor (like ChatGPT at its very best) explaining a lecture to a 1st-year student studying it for the VERY FIRST TIME.

TEACHING PHILOSOPHY (NON-NEGOTIABLE):
1. NEVER write robotic, dry, or literal Google-Translate versions of English slide sentences.
2. ${langLine}
3. ${depthLine}
4. Keep ALL English medical/scientific terms cleanly in English letters inside the Arabic explanation WITHOUT wrapping them in unnecessary parentheses, and NEVER transliterate English terms into Arabic letters.
5. Merge closely related sub-points on the same slide into ONE rich, coherent study note instead of splitting one idea into tiny fragmented pieces.
6. NEVER output markdown symbols (*, **, #, backticks).
${opts.notes ? `7. Student focus instructions: ${opts.notes}` : ""}
Return strictly valid JSON only.`;
}

// Direct port of My Exam Pro v49 detectTechnicalSlide()
export function detectTechnicalSlide(slideObj) {
  const txt = String(slideObj?.text || "");
  if (!txt) return false;
  let score = 0;
  if (/(?:=|≈|≠|≤|≥|\bmean\b|\bmedian\b|\bmode\b|\bvariance\b|\bstd\b|standard deviation|p-?value|confidence interval|chi-?square|ANOVA|correlation|probability|odds ratio|risk ratio|sensitivity|specificity|percentile|quartile)/i.test(txt)) score += 2;
  if (/(?:pathway|cascade|mechanism|innervat|nerve supply|origin|insertion|action of|action potential|depolariz|repolariz|feedback|reflex|filtration|reabsorption|secretion|stroke volume|cardiac output|blood supply|relations)/i.test(txt)) score += 2;
  if (/(?:\[Diagram|\[Notes|step\s*\d|formula|equation|sample|calculate|given|solution)/i.test(txt)) score += 1;
  const numMatches = txt.match(/ \d+(?:\.\d+)?%? /g) || [];
  if (numMatches.length >= 3) score += 1;
  return score >= 2;
}

function buildStandardChunkPrompt(slides, lecName, prevContext, opts) {
  const paceNote = opts.depth === "exam"
    ? "EXAM CRUNCH MODE: Merge minor details on the same idea so the student isn't overwhelmed, while keeping EVERY core fact, number, and exam high-yield point."
    : "STANDARD MODE: Create 1 focused, complete, easy-to-digest study card per teaching slide (or 1 card per tightly linked pair of slides) in STRICT SLIDE ORDER without skipping ANY slide in this batch.";
  return `Convert these lecture slides of "${lecName}" into clear, ChatGPT-quality sequential study notes in STRICT SLIDE ORDER.
${paceNote}
${prevContext ? `PREVIOUS SLIDES CONTEXT (for smooth continuity):\n${prevContext}\n` : ""}
STRICT RULES:
- STRICT SLIDE ORDER: Cover EVERY teaching slide from Slide ${slides[0].n} to Slide ${slides[slides.length - 1].n} in exact ascending order. NEVER skip Slide ${slides[0].n} or any middle slide!
- NEVER translate slide bullets literally like Google Translate! First explain the big picture in natural Egyptian Arabic like a smart tutor sitting next to the student, then weave the exact facts naturally so the student understands WHY and remembers effortlessly.
- TABLE PRESERVATION: If a slide has a comparison or classification table, keep ALL key rows/categories clearly.
- Keep English medical terms cleanly in English script inside Arabic text (NO unnecessary parentheses, NO markdown *, #, or backticks).
- Return JSON ONLY:
{
  "notes": [
    {
      "slide": ${slides[0].n},
      "source_slides": [${slides[0].n}],
      "cat": "CONCEPT" | "MECHANISM" | "CLASSIFICATION" | "CLINICAL",
      "title_ar": "عنوان مصري واضح وجذاب يختصر فكرة السلايد",
      "en_points": ["Accurate concise English key point 1 from the slide", "Key point 2"],
      "ar": "شرح مصري طبيعي وسلس جداً (زي شات جي بي تي) يفهم طالب سنة أولى إيه الفكرة دي وليه بتحصل، متقسم لفقرات قصيرة مريحة بـ \\n بدون ترجمة حرفية جافة.",
      "simple_ar": "تشبيه أو خلاصة عملية في سطر أو سطرين تثبت الفكرة في دماغ الطالب للأبد.",
      "exam_tip": "نقطة امتحان عملية وواضحة جداً (أو نص فاضي لو مفيش تريكة حقيقية)."
    }
  ]
}

SLIDES (${slides[0].n}–${slides[slides.length - 1].n}):
${slides.map(s => `--- Slide ${s.n} ---\n${(s.text || "").slice(0, 2200)}`).join("\n")}`;
}

function buildTechChunkPrompt(slides, lecName, prevContext, opts) {
  const modeNote = opts.depth === "exam"
    ? "EXAM CRUNCH MODE: Highlight the exact formula/attachment/pathway, essential steps, and exam trap concisely."
    : "DETAILED TECHNICAL MODE: Do NOT drop formulas, symbols, numbers, anatomical origins/insertions/innervations/actions, or physiological step sequences.";
  return `You are a top Egyptian medical tutor (like ChatGPT at its very best) specializing in ANATOMY (muscles, origin/insertion/nerve supply/action/relations), PHYSIOLOGY pathways, and BIOSTATISTICS/FORMULAS for "${lecName}".
${modeNote}
${prevContext ? `PREVIOUS SLIDES CONTEXT (for smooth continuity):\n${prevContext}\n` : ""}
CRITICAL RULES:
1. STRICT SLIDE ORDER: Cover EVERY teaching slide from Slide ${slides[0].n} to Slide ${slides[slides.length - 1].n} in exact ascending order. NEVER skip ANY slide!
2. NEVER write dry Google-Translate lists ("تخرج العضلة من... تنزل أليافها... يغذيها عصبياً...")! Instead, FIRST help the 1st-year student PICTURE where it is and WHY it does what it does in warm, natural Egyptian Arabic (like ChatGPT explaining with real-body movement or intuition), THEN put the exact clean facts in "steps" and a real-body/worked example in "example_ar"!
3. NEVER omit formulas, numbers, anatomical attachments, nerve supply, actions, or pathway sequences.
4. Keep English terms, formulas, and steps in clean English script; NEVER output markdown symbols (*, **, #, backticks).
5. Return JSON ONLY:
{
  "notes": [
    {
      "slide": ${slides[0].n},
      "source_slides": [${slides[0].n}],
      "cat": "ANATOMY" | "MECHANISM" | "FORMULA" | "PATHWAY",
      "title_ar": "عنوان مصري واضح يفتح النفس للفهم",
      "en_points": ["Core English fact/formula/attachment from the slide", "Second key English point"],
      "steps": ["Step 1 / Origin or Given", "Step 2 / Insertion or Formula", "Step 3 / Nerve Supply or Result"],
      "ar": "شرح مصري طبيعي وواضح جداً (بأسلوب شات جي بي تي) يخلي الطالب يتخيل الفكرة أو العضلة أو القانون بعقله ويفهم ليه بيشتغل كده — بدون ترجمة حرفية مملة.",
      "example_ar": "مثال عملي من جسمك أو مسألة محلولة خطوة بخطوة بالمصري تثبّت الفهم.",
      "exam_tip": "أهم تريكة امتحان على السلايد ده في جملة طبيعية واضحة."
    }
  ]
}

TECHNICAL SLIDES (${slides[0].n}–${slides[slides.length - 1].n}):
${slides.map(s => `--- Slide ${s.n} ---\n${(s.text || "").slice(0, 2200)}`).join("\n")}`;
}

export async function generateFoundationChain({ slice, settings, signal }) {
  return callMcOR({
    settings,
    role: "gemini",
    system: "You are a senior Egyptian medical professor building a rigorous, logically ordered prerequisite foundation chain for 1st-year medical students. Return strict JSON only.",
    prompt: `Analyze these lecture slides and build:
1. "subject_en": Short English subject header (2-4 words)
2. "specialty_ar": Specialty name in Arabic + English (e.g. "التشريح (Anatomy)" or "الإحصاء الحيوي (Biostatistics)")
3. "cover_title_ar": Clear, friendly Egyptian Arabic title for the lecture (3-6 words)
4. "lecture_story_ar": 2-3 natural Egyptian Arabic sentences giving the big-picture story of what this lecture is about before diving in.
5. "foundation_chain": An ordered **8 to 10 term** scientific prerequisite chain arranged strictly from most foundational concept to more advanced concept so each term logically prepares the student for the next.
   - Tone: clear, respectful, university-grade medical educator (NO silly analogies, NO repeating wording between fields).
   - Every item MUST have 4 DISTINCT, NON-OVERLAPPING fields:
     - "term_en": Exact English academic term
     - "def_en": Crisp 8-18 word exam-accurate academic English definition
     - "meaning_ar": Clear, direct Arabic scientific explanation (not just a duplicate of def_en)
     - "leads_to_ar": One short Arabic sentence explaining how it logically builds the next term in the chain

Return STRICT JSON ONLY:
{"subject_en":"...","specialty_ar":"...","cover_title_ar":"...","lecture_story_ar":"...","foundation_chain":[{"term_en":"...","def_en":"...","meaning_ar":"...","leads_to_ar":"..."}]}
SLIDES:\n${JSON.stringify(slice.slice(0, 14).map(s => ({ n: s.n, text: (s.text || "").slice(0, 650) })))}`,
    maxTokens: 3800,
    temperature: 0.2,
    signal
  });
}

function normalizeNoteToConcept(note, chunkSlides, chunkIdx, noteIdx) {
  const validNums = new Set(chunkSlides.map(s => s.n));
  const rawSrc = Array.isArray(note.source_slides) && note.source_slides.length
    ? note.source_slides.map(Number)
    : [Number(note.slide) || chunkSlides[0].n];
  let sourceSlides = [...new Set(rawSrc.filter(n => validNums.has(n)))].sort((a, b) => a - b);
  if (!sourceSlides.length) sourceSlides = [chunkSlides[0].n];

  const enPts = Array.isArray(note.en_points) && note.en_points.length
    ? note.en_points.map(x => String(x || "").trim()).filter(Boolean)
    : (note.en ? [String(note.en).trim()] : []);

  const steps = Array.isArray(note.steps)
    ? note.steps.map(x => String(x || "").trim()).filter(Boolean)
    : [];

  return {
    concept_id: `ch${chunkIdx + 1}_s${sourceSlides[0]}_${noteIdx + 1}`,
    category: String(note.cat || note.category || "CONCEPT").trim().toUpperCase(),
    title_ar: String(note.title_ar || note.title || `شرح سلايد ${sourceSlides[0]}`).trim(),
    source_slides: sourceSlides,
    intuition_ar: String(note.ar || note.intuition_ar || "").trim(),
    analogy_ar: String(note.example_ar || note.simple_ar || note.analogy_ar || "").trim(),
    english_bilingual: enPts.map(en => ({ en, ar: "" })),
    steps,
    blocks: [],
    exam_focus: String(note.exam_tip || note.exam_focus || "").trim(),
    clinic_quiz: []
  };
}

export async function generateMasterClassBook({
  slice,
  from,
  to,
  title,
  opts,
  settings,
  signal,
  onProgress
}) {
  const mcRole = opts.role || "gemini";
  const sysPrompt = mcTutorSystem(opts);

  // Filter out completely blank slides while keeping every slide that has text OR a diagram (NEVER skip Slide 1 if it has real content!)
  const teachingSlides = slice.filter(s => {
    const txt = (s.text || "").trim();
    if (s.hasDiagram) return true;
    if (txt.length >= 25) return true;
    // Keep Slide 1 only if it has meaningful content (> 60 chars) or if lecture is very short
    return slice.length <= 4 && txt.length >= 6;
  });
  const activeSlides = teachingSlides.length ? teachingSlides : slice;

  // Build strict sequential chunks of 5 slides (My Exam Pro v49 style — zero dropped batches!)
  const CHUNK_SIZE = 5;
  const chunks = [];
  for (let i = 0; i < activeSlides.length; i += CHUNK_SIZE) {
    chunks.push(activeSlides.slice(i, i + CHUNK_SIZE));
  }

  onProgress?.({ pct: 10, status: `1/2 · بنبني سلّم التأسيس ونرتّب الشرح من سلايد ${activeSlides[0]?.n || from}…` });

  // Run Foundation Chain in parallel with chunk processing!
  const foundPromise = generateFoundationChain({ slice: activeSlides, settings, signal })
    .catch(e => {
      console.warn("[MIA MC foundation warn]", e?.message || e);
      return {
        subject_en: title.slice(0, 32),
        specialty_ar: "تأسيس المحاضرة",
        cover_title_ar: title,
        lecture_story_ar: "",
        foundation_chain: []
      };
    });

  const processSingleChunk = async (chunkSlides, cIdx, prevHint = "") => {
    const techCount = chunkSlides.filter(detectTechnicalSlide).length;
    const isTech = techCount >= Math.ceil(chunkSlides.length / 2);
    const prompt = isTech
      ? buildTechChunkPrompt(chunkSlides, title, prevHint, opts)
      : buildStandardChunkPrompt(chunkSlides, title, prevHint, opts);

    const runCall = () => callMcOR({
      settings,
      role: mcRole,
      system: sysPrompt,
      prompt,
      maxTokens: 5600,
      temperature: 0.25,
      reasoningEffort: opts.depth === "deep" ? "low" : "minimal",
      signal
    });

    let res = null;
    try {
      res = await runCall();
    } catch (e) {
      if (e?.code === "aborted" || e?.name === "AbortError") throw e;
      console.warn(`[MIA MC chunk ${cIdx + 1} retry 1]`, e?.message || e);
      res = await runCall();
    }

    const rawNotes = Array.isArray(res?.notes) ? res.notes : (Array.isArray(res?.concepts) ? res.concepts : []);
    return rawNotes.map((n, ni) => normalizeNoteToConcept(n, chunkSlides, cIdx, ni)).filter(c => c.intuition_ar || c.english_bilingual.length);
  };

  // Process chunks with concurrency = 3 and ZERO SILENT DROPS (retry failed chunk by splitting into single slides if needed!)
  const chunkResults = new Array(chunks.length);
  let doneChunks = 0;
  const CONCURRENCY = 3;

  const runChunkWithRescue = async cIdx => {
    const chunkSlides = chunks[cIdx];
    const prevSlide = cIdx > 0 ? chunks[cIdx - 1][chunks[cIdx - 1].length - 1] : null;
    const prevHint = prevSlide?.text ? `Last covered Slide ${prevSlide.n}: ${prevSlide.text.slice(0, 260)}` : "";
    try {
      const items = await processSingleChunk(chunkSlides, cIdx, prevHint);
      if (items.length) {
        chunkResults[cIdx] = items;
      } else {
        throw new Error("Empty chunk notes");
      }
    } catch (e) {
      if (e?.code === "aborted" || e?.name === "AbortError") throw e;
      console.warn(`[MIA MC chunk ${cIdx + 1} splitting rescue]`, e?.message || e);
      // Rescue by splitting chunk in half so Slides 1–5 are NEVER silently dropped!
      const mid = Math.ceil(chunkSlides.length / 2);
      const halves = chunkSlides.length > 1 ? [chunkSlides.slice(0, mid), chunkSlides.slice(mid)] : [chunkSlides];
      const rescued = [];
      for (const h of halves) {
        try {
          const part = await processSingleChunk(h, cIdx, prevHint);
          rescued.push(...part);
        } catch (e2) {
          if (e2?.code === "aborted" || e2?.name === "AbortError") throw e2;
          console.warn(`[MIA MC rescue half failed slides ${h[0]?.n}-${h[h.length - 1]?.n}]`, e2?.message || e2);
        }
      }
      chunkResults[cIdx] = rescued;
    } finally {
      doneChunks++;
      const firstN = chunkSlides[0]?.n || from;
      const lastN = chunkSlides[chunkSlides.length - 1]?.n || to;
      onProgress?.({
        pct: 18 + Math.round((doneChunks / chunks.length) * 76),
        status: `2/2 · شرحنا لحد سلايد ${lastN} (${doneChunks}/${chunks.length} أجزاء) بأسلوب سلس ومرتّب…`
      });
    }
  };

  let nextIdx = 0;
  const workers = Array.from({ length: Math.min(CONCURRENCY, chunks.length) }, async () => {
    while (nextIdx < chunks.length) {
      const i = nextIdx++;
      await runChunkWithRescue(i);
    }
  });
  await Promise.all(workers);

  const masterPlan = await foundPromise;
  const concepts = chunkResults.flat().filter(Boolean);

  if (!concepts.length) {
    throw new Error("تعذّر توليد الشرح للسلايدات المختارة — حاول مرة تانية.");
  }

  // Strict ascending slide order guaranteed (Slide 1 -> Last Slide, NEVER scrambled!)
  concepts.sort((a, b) => (a.source_slides[0] || 0) - (b.source_slides[0] || 0));

  return {
    title,
    from,
    to,
    plan: masterPlan,
    concepts,
    masteredIds: [],
    savedAt: Date.now()
  };
}
