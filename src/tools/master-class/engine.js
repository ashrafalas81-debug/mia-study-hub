// ==================== MASTER CLASS: GENERATION ORCHESTRATOR (DOM-FREE) ====================
import { ensureLiveModels, PROVIDERS, parseJsonLoose } from "../../core/ai-client.js";
import {
  mcTutorSystem,
  detectTechnicalSlide,
  buildStandardChunkPrompt,
  buildTechChunkPrompt,
  buildFoundationChainPrompt
} from "./prompts.js";

export { mcTutorSystem, detectTechnicalSlide };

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

export async function generateFoundationChain({ slice, settings, signal }) {
  return callMcOR({
    settings,
    role: "gemini",
    system: "You are a friendly Egyptian senior med student (like ChatGPT at its best) giving a 1st-year student the essential English terms they need BEFORE reading Slide 1. Return strict JSON only.",
    prompt: buildFoundationChainPrompt(slice),
    maxTokens: 3200,
    temperature: 0.25,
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

  const sections = Array.isArray(note.sections)
    ? note.sections
        .filter(sec => sec && (sec.head || (Array.isArray(sec.points) && sec.points.length)))
        .map(sec => ({
          head: String(sec.head || "").trim(),
          points: Array.isArray(sec.points) ? sec.points.map(p => String(p || "").trim()).filter(Boolean) : []
        }))
        .filter(sec => sec.points.length > 0)
    : [];
  const summaryAr = String(note.summary_ar || "").trim();
  const intuitionFallback = String(note.ar || note.intuition_ar || "").trim();
  const compiledIntuition = intuitionFallback || [
    summaryAr,
    ...sections.map(sec => `${sec.head ? sec.head + ":\n" : ""}${sec.points.map(p => "- " + p).join("\n")}`)
  ].filter(Boolean).join("\n\n");

  return {
    concept_id: `ch${chunkIdx + 1}_s${sourceSlides[0]}_${noteIdx + 1}`,
    category: String(note.cat || note.category || "CONCEPT").trim().toUpperCase(),
    title_ar: String(note.title_ar || note.title || `شرح سلايد ${sourceSlides[0]}`).trim(),
    source_slides: sourceSlides,
    summary_ar: summaryAr,
    sections,
    intuition_ar: compiledIntuition,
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

  const teachingSlides = slice.filter(s => {
    const txt = (s.text || "").trim();
    if (s.hasDiagram) return true;
    if (txt.length >= 25) return true;
    return slice.length <= 4 && txt.length >= 6;
  });
  const activeSlides = teachingSlides.length ? teachingSlides : slice;

  const CHUNK_SIZE = 5;
  const chunks = [];
  for (let i = 0; i < activeSlides.length; i += CHUNK_SIZE) {
    chunks.push(activeSlides.slice(i, i + CHUNK_SIZE));
  }

  onProgress?.({ pct: 10, status: `1/2 · بنبني سلّم التأسيس ونرتّب الشرح من سلايد ${activeSlides[0]?.n || from}…` });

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
    return rawNotes.map((n, ni) => normalizeNoteToConcept(n, chunkSlides, cIdx, ni)).filter(c => c.sections?.length || c.intuition_ar || c.english_bilingual.length);
  };

  const chunkResults = new Array(chunks.length);
  let doneChunks = 0;
  const CONCURRENCY = 3;

  const runChunkWithRescue = async cIdx => {
    const chunkSlides = chunks[cIdx];
    const prevSlide = cIdx > 0 ? chunks[cIdx - 1][chunks[cIdx - 1].length - 1] : null;
    const prevHint = prevSlide?.text ? `Last covered Slide ${prevSlide.n}: ${prevSlide.text.slice(0, 260)}` : "";
    try {
      const items = await processSingleChunk(chunkSlides, cIdx, prevHint);
      if (items.length) chunkResults[cIdx] = items;
      else throw new Error("Empty chunk notes");
    } catch (e) {
      if (e?.code === "aborted" || e?.name === "AbortError") throw e;
      console.warn(`[MIA MC chunk ${cIdx + 1} splitting rescue]`, e?.message || e);
      const mid = Math.ceil(chunkSlides.length / 2);
      const halves = chunkSlides.length > 1 ? [chunkSlides.slice(0, mid), chunkSlides.slice(mid)] : [chunkSlides];
      const rescued = [];
      for (const h of halves) {
        try {
          rescued.push(...(await processSingleChunk(h, cIdx, prevHint)));
        } catch (e2) {
          if (e2?.code === "aborted" || e2?.name === "AbortError") throw e2;
          console.warn(`[MIA MC rescue half failed slides ${h[0]?.n}-${h[h.length - 1]?.n}]`, e2?.message || e2);
        }
      }
      chunkResults[cIdx] = rescued;
    } finally {
      doneChunks++;
      const lastN = chunkSlides[chunkSlides.length - 1]?.n || to;
      onProgress?.({
        pct: 18 + Math.round((doneChunks / chunks.length) * 76),
        status: `2/2 · شرحنا لحد سلايد ${lastN} (${doneChunks}/${chunks.length} أجزاء) بأسلوب سلس ومرتّب…`
      });
    }
  };

  let nextIdx = 0;
  const workers = Array.from({ length: Math.min(CONCURRENCY, chunks.length) }, async () => {
    while (nextIdx < chunks.length) await runChunkWithRescue(nextIdx++);
  });
  await Promise.all(workers);

  const masterPlan = await foundPromise;
  const concepts = chunkResults.flat().filter(Boolean);
  if (!concepts.length) throw new Error("تعذّر توليد الشرح للسلايدات المختارة — حاول مرة تانية.");
  concepts.sort((a, b) => (a.source_slides[0] || 0) - (b.source_slides[0] || 0));

  return { title, from, to, plan: masterPlan, concepts, masteredIds: [], savedAt: Date.now() };
}
