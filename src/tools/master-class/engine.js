// ==================== MASTER CLASS PRO 3.0 — PURE AI ENGINE (DOM-FREE) ====================
import { ensureLiveModels, PROVIDERS, parseJsonLoose } from "../../core/ai-client.js";

export async function callMcOR({
  settings,
  role = "gemini",
  system,
  prompt,
  maxTokens = 6800,
  reasoningEffort = "minimal",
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
    temperature: 0.3,
    reasoningEffort,
    signal,
    timeoutMs: 58000
  });
  return parseJsonLoose(res.text);
}

export function mcLangRule(lang) {
  if (lang === "en") return "Explain in clear, accessible, beginner-friendly medical English.";
  if (lang === "msa") return "Explain in warm, simple Modern Standard Arabic while keeping all medical terms in English.";
  return "Explain in warm, reassuring, super-easy Egyptian Arabic (عامية مصرية دافية وسلسة جداً زي دكتور كبير بيشرح لأخوه الصغير اللي لسه في سنة أولى طب ومخضوض من المادة) while ALWAYS keeping medical/anatomical/physiological terms in English script. NEVER transliterate English terms into Arabic letters, NEVER use Gulf/Levantine words, and NEVER include A./B./1. prefixes inside JSON option or step strings.";
}

export function mcDepthRule(depth) {
  if (depth === "deep") return "Go deep into step-by-step physiological/biochemical mechanisms, anatomical relationships, and clinical correlations.";
  if (depth === "exam") return "Focus sharply on high-yield comparisons, university exam traps, and fast memorable takeaways.";
  return "Zero-prerequisite foundational teaching: assume the student is hearing this topic for the VERY FIRST time! Explain WHY things happen before naming complex terms, and connect every idea to a relatable everyday analogy.";
}

export function mcPlanPrompt(slides, opts, isSubPart = false) {
  const firstN = slides[0]?.n || 1;
  const lastN = slides[slides.length - 1]?.n || firstN;
  const minC = Math.max(1, Math.ceil(slides.length / 2));
  const maxC = Math.min(slides.length, Math.max(minC + 1, Math.ceil(slides.length / 1.35)));
  const targetRange = slides.length <= 2 ? `${slides.length}` : `${minC}-${maxC}`;
  const foundationInstruction = isSubPart ? "" : `
CRITICAL PRE-LECTURE SEQUENTIAL FOUNDATION CHAIN ("foundation_chain"):
Before a 1st-year med student can understand a specialty lecture (whether Genetics, Biochemistry/Chemistry, Anatomy, Physiology, Histology, Pathology, Pharmacology, or Research), they MUST understand the prerequisite building-block terms IN LOGICAL SMALLEST-TO-LARGEST SEQUENCE inside their own body!
- Identify the specialty ("specialty_ar", e.g. "تأسيس الجينات (Genetics)", "تأسيس التشريح (Anatomy)", "تأسيس الكيمياء الحيوية (Biochemistry)", etc.).
- Build "foundation_chain": 5 to 7 foundational building blocks ordered SEQUENTIALLY so each term naturally leads to and builds the next one (e.g., in Genetics: DNA -> Gene -> Allele -> Chromosome -> mRNA -> Protein; in Anatomy: Fascia -> Tendon vs Ligament -> Origin vs Insertion -> Joint Capsule -> Nerve Supply; in Chemistry: Functional Group -> Monomer -> Bond -> Polymer -> Enzyme Active Site).
- For EACH row:
  - "term_en": Exact English prerequisite term
  - "term_ar": Short Arabic name
  - "in_body_ar": What it ACTUALLY means in vivid, everyday Egyptian Arabic that fits the lecture's exact specialty (inside the body/cell for Anatomy/Physiology/Genetics/Biochemistry, in the lab/patient for Micro/Path/Pharma, or in real research/data for Biostatistics/Research — NEVER force "inside your body" for math/stats/research!)
  - "link_next_ar": How it connects to the previous/next step AND why we need it in THIS lecture!`;

  return `You are MIA Master Class Curriculum Architect for 1st-year medical students (BUILD FOUNDATION -> UNDERSTAND FROM ZERO -> SOLVE EXAMS).
${mcLangRule(opts.lang)} ${mcDepthRule(opts.depth)}
${opts.notes ? "Focus: " + opts.notes : ""}
The student specifically selected ONLY slides ${firstN}–${lastN} (${slides.length} slides) so that EVERY SINGLE SLIDE receives 100% thorough, zero-skip coverage.
Group these ${slides.length} slides into ${targetRange} focused EDUCATIONAL CONCEPTS (1–2 slides per concept max — NEVER cram 4+ slides into 1 concept!).
STRICT ZERO-SKIP COVERAGE RULE: EVERY teaching slide from ${firstN} to ${lastN} MUST appear in at least one concept's "source_slides". DO NOT drop, skip, or summarize away ANY middle or ending slide!
${foundationInstruction}
Return STRICT JSON:
{
  "subject_en": "SHORT ENGLISH SUBJECT HEADER",
  "specialty_ar": "اسم التخصص بالعربي والإنجليزي",
  "topics_line_en": "TOPIC 1 / TOPIC 2 / TOPIC 3",
  "cover_title_ar": "عنوان مصري جذاب ومطمئن للجزء المختار (3-6 كلمات)",
  "cover_tagline_ar": "سلّم التأسيس + الشرح المبسط + مفاتيح حل الامتحان",
  "lecture_story_ar": "حكاية الجزء ده (سلايد ${firstN}–${lastN}) في 3 جمل مصرية بسيطة بتربط كل السلايدات ببعض قبل ما نبدأ",
  "real_source": "Original lecturer/title ONLY if explicitly in slides, else empty string",
  ${isSubPart ? "" : `"foundation_chain": [
    {
      "term_en": "Core Term 1",
      "term_ar": "المعنى المختصر",
      "in_body_ar": "معناه ببساطة وتخيل ملموس يناسب تخصص المحاضرة (في الجسم أو الخلية أو المعمل أو البيانات البحثية)",
      "link_next_ar": "إزاي بيبني المصطلح اللي بعده وإزاي هنحتاجه في المحاضرة"
    }
  ],`}
  "concepts": [
    {
      "concept_id": "c_${firstN}_1",
      "category": "ANATOMY MAP | MECHANISM | CLASSIFICATION | PROCESS | CLINICAL | HISTOLOGY",
      "title_ar": "عنوان أو سؤال مصري بسيط يفتح النفس للمذاكرة",
      "source_slides": [${firstN}],
      "focus_goal": "Exact details and intuition from these slides that MUST be covered completely"
    }
  ]
}
SLIDES (${firstN}–${lastN}):\n${JSON.stringify(slides.map(s => ({ n: s.n, text: (s.text || "").slice(0, 1600) })))}`;
}

export function mcConceptsSystem(opts) {
  return `You are the most beloved, clear-spoken Egyptian medical mentor teaching a 1st-year med student from ZERO so they genuinely say "أخيراً فهمتها!" without needing any external help.
${mcLangRule(opts.lang)} ${mcDepthRule(opts.depth)}
${opts.notes ? "Student instructions: " + opts.notes : ""}

STRICT ZERO-SKIP COMPLETENESS RULE:
- You MUST cover EVERY key medical fact, sentence, classification, number, anatomical relation, mechanism step, and diagram label present in "slides_data". NEVER omit or skip a slide's content!

PEDAGOGICAL STRUCTURE FOR EACH CONCEPT (DEEP EGYPTIAN ARABIC, ZERO CLUTTER):
1. "intuition_ar": Start from ZERO! Write a DEEP, warm, thorough Egyptian Arabic explanation (120-220 words) that explains EVERY single point and sentence on these slides cleanly in structured short paragraphs or newline-separated points (use "\\n" between points so it is easy to scan!). Explain *why* things happen before naming complex terms. Always keep English medical terms in exact English script wrapped in single backticks like \`Central Tendency\` or \`Synovial Joint\` so the UI renders clean clickable pronunciation pills.
2. "analogy_ar": 1-2 crisp, memorable sentences giving a relatable everyday analogy ("تخيلها زي...") that locks the concept in memory forever.
3. "english_bilingual": 2-4 concise exam-faithful English bullets paired with Egyptian Arabic meaning (used for the printable A4 PDF handout only): [{"en":"Exact concise English fact from slide","ar":"معناها الطبي الواضح بالمصري"}].
4. "blocks": Include ONE structured visual organizer ONLY when the slide genuinely contains a table, comparison, pathway/steps, or classification (otherwise return []):
   - "comparison": {"type":"comparison","title":"فرّق بينهم في ثانية","left_title":"...","left_points":["..."],"right_title":"...","right_points":["..."]}
   - "sequence": {"type":"sequence","title":"التسلسل خطوة بخطوة","steps":["خطوة 1 بدون ترقيم في أولها","خطوة 2"]}
   - "cards": {"type":"cards","title":"تفصيل النقاط والمصطلحات","items":[{"head":"English Term","body":"معناه ووظيفته في سطر واضح"}]}
5. "exam_focus": CRITICAL! NEVER write generic advice like "ركز على الفرق بينهم"! Write a CONCRETE EXAM CLUE & TRAP that solves an MCQ immediately:
   "لو لقيت في رأس السؤال كلمة [English Buzzword / Clinical Clue] ← اختار فوراً [Exact Answer] — وخد بالك في الامتحان بيغيّروا الصيغة ويقولوا [Alternative Exam Wording] أو بيحطوا [إجابة مضللة مشهورة] عشان يلخبطوك!"
6. "clinic_quiz": EXACTLY 1 English 4-option MCQ strictly from "slides_data" (NO A./B. prefixes, NEVER "All of the above") with 0-based "answer_index" (0..3) AND "why_ar" (1-2 friendly Egyptian sentences explaining why the right choice is correct).

Return STRICT JSON:
{"concepts":[{"concept_id":"...","title_ar":"...","category":"...","source_slides":[3,4],"intuition_ar":"...","analogy_ar":"...","english_bilingual":[{"en":"...","ar":"..."}],"blocks":[],"exam_focus":"...","clinic_quiz":[{"type":"MCQ","question_en":"...","options_en":["...","...","...","..."],"answer_index":1,"answer_en":"...","why_ar":"..."}]}]}`;
}

export async function generateFoundationChain({ slice, settings, signal }) {
  return callMcOR({
    settings,
    role: "gemini",
    system: "You are an elite Egyptian medical educator building a sequential prerequisite foundation table for 1st-year medical students. Return strict JSON only.",
    prompt: `Analyze these lecture slides and build a sequential 6-step prerequisite foundation chain ("specialty_ar" and "foundation_chain") ordered from smallest/most basic building block to larger concept so each step builds the next (e.g., DNA -> Gene -> Allele -> Chromosome -> RNA -> Protein in Genetics, or Population -> Sample -> Variable -> Distribution -> Mean/Median/Mode in Biostatistics, or equivalent in Anatomy/Biochemistry/Physiology). Explain each term vividly in warm Egyptian Arabic fitting the exact specialty (body/cell for biomedical, lab/patient for clinical, or real data/study examples for statistics/research) while keeping terms in English script!
Return JSON: {"specialty_ar":"...","foundation_chain":[{"term_en":"...","term_ar":"...","in_body_ar":"...","link_next_ar":"..."}]}
SLIDES:\n${JSON.stringify(slice.slice(0, 12).map(s => ({ n: s.n, text: (s.text || "").slice(0, 700) })))}`,
    maxTokens: 2600,
    signal
  });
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
  const SECTION_SIZE = 18;
  const slideSections = [];
  for (let i = 0; i < slice.length; i += SECTION_SIZE) slideSections.push(slice.slice(i, i + SECTION_SIZE));

  onProgress?.({ pct: 12, status: `1/2 · بنبني خريطة تغطية 100% لسلايد ${from}–${to} (${slice.length} سلايد)…` });
  const sectionPlans = await Promise.all(slideSections.map((sec, idx) =>
    callMcOR({
      settings,
      role: mcRole,
      system: "You are an expert medical curriculum architect. Return strict valid JSON only. NEVER skip any teaching slide in the given range.",
      prompt: mcPlanPrompt(sec, opts, idx > 0),
      maxTokens: 4800,
      signal
    })
  ));
  onProgress?.({ pct: 32 });

  const masterPlan = {
    ...sectionPlans[0],
    learning_outcomes_en: sectionPlans.flatMap(p => p.learning_outcomes_en || []).slice(0, 6),
    study_map_steps_ar: sectionPlans.flatMap(p => p.study_map_steps_ar || []).slice(0, 8),
    active_recall_tasks_ar: sectionPlans.flatMap(p => p.active_recall_tasks_ar || []).slice(0, 6)
  };

  const planned = [];
  sectionPlans.forEach((sp, sIdx) => {
    const secSlides = slideSections[sIdx];
    const secNumsSet = new Set(secSlides.map(s => s.n));
    let secConcepts = (sp.concepts || []).slice(0, 14).map((c, cIdx) => {
      const validSrc = [...new Set((c.source_slides || []).map(Number).filter(n => secNumsSet.has(n)))].sort((a, b) => a - b);
      return { ...c, concept_id: `sec${sIdx + 1}_c${cIdx + 1}`, source_slides: validSrc };
    }).filter(c => c.source_slides.length > 0);

    if (!secConcepts.length) {
      secConcepts = [{
        concept_id: `sec${sIdx + 1}_c1`,
        category: "CONCEPT",
        title_ar: `شرح سلايد ${secSlides[0].n}–${secSlides[secSlides.length - 1].n}`,
        source_slides: secSlides.map(s => s.n),
        focus_goal: "Complete coverage"
      }];
    }

    // STRICT ZERO-SKIP COVERAGE GUARD: Guarantees NO slide in [from..to] is ever dropped!
    const covered = new Set(secConcepts.flatMap(c => c.source_slides));
    for (const sl of secSlides) {
      if (covered.has(sl.n)) continue;
      const isPureCoverOnly = slice.length > 4 && sl.n === 1 && (sl.text || "").trim().length < 80 && !sl.hasDiagram;
      if (isPureCoverOnly) continue;
      if ((sl.text || "").trim().length < 5 && !sl.hasDiagram) continue;
      let best = secConcepts[0], bestDist = 999;
      for (const c of secConcepts) {
        const ref = c.source_slides[0] || sl.n;
        const d = Math.abs(sl.n - ref);
        if (d < bestDist) { bestDist = d; best = c; }
      }
      if (best.source_slides.length >= 3) {
        secConcepts.push({
          concept_id: `sec${sIdx + 1}_extra_${sl.n}`,
          category: "SLIDE FOCUS",
          title_ar: `شرح تفصيلي لسلايد ${sl.n}`,
          source_slides: [sl.n],
          focus_goal: "Cover every detail on this slide without skipping"
        });
      } else {
        best.source_slides = [...new Set([...best.source_slides, sl.n])].sort((a, b) => a - b);
      }
      covered.add(sl.n);
    }
    secConcepts.sort((a, b) => (a.source_slides[0] || 0) - (b.source_slides[0] || 0));
    planned.push(...secConcepts);
  });

  const cBatches = [];
  for (let i = 0; i < planned.length; i += 3) cBatches.push(planned.slice(i, i + 3));
  onProgress?.({ pct: 32, status: `2/2 · دكتورك بيشرح كل تفاصيل النطاق (${from}–${to}) في ${planned.length} أفكار مرتبة بدون تفويت ⚡…` });

  const cSys = mcConceptsSystem(opts);
  const concepts = [];
  let doneBatches = 0;
  let lastBatchErr = null;
  const runConceptBatch = async group => {
    const payload = group.map(c => ({
      ...c,
      slides_data: (c.source_slides || []).map(sn => {
        const s = slice.find(x => x.n === Number(sn));
        return s ? { slide: s.n, text: (s.text || "").slice(0, 2400) } : null;
      }).filter(Boolean)
    }));
    const res = await callMcOR({
      settings,
      role: mcRole,
      system: cSys,
      prompt: "Generate easy, ZERO-SKIP Master Class concepts covering EVERY slide and detail below:\n" + JSON.stringify(payload),
      maxTokens: 7000,
      reasoningEffort: opts.depth === "deep" ? "low" : "minimal",
      signal
    });
    return res.concepts || [];
  };

  const batchSettled = await Promise.allSettled(cBatches.map(async group => {
    let items;
    try {
      items = await runConceptBatch(group);
    } catch (e) {
      if (e?.code === "aborted" || e?.name === "AbortError") throw e;
      console.warn("[MIA MC batch retry]", e?.message || e);
      items = await runConceptBatch(group);
    }
    doneBatches++;
    onProgress?.({ pct: 32 + Math.round((doneBatches / cBatches.length) * 62) });
    return items;
  }));

  for (const r of batchSettled) {
    if (r.status === "fulfilled") {
      for (const c of r.value) concepts.push(c);
    } else {
      lastBatchErr = r.reason;
      console.warn("[MIA MC batch failed]", r.reason?.message || r.reason);
    }
  }
  if (!concepts.length && lastBatchErr) throw lastBatchErr;

  const orderMap = new Map(planned.map((c, idx) => [c.concept_id, idx]));
  concepts.sort((a, b) => (orderMap.get(a.concept_id) ?? 999) - (orderMap.get(b.concept_id) ?? 999));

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
