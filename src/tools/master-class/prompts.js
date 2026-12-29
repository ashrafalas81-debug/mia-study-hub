// ==================== MASTER CLASS: PEDAGOGICAL PROMPTS & TECHNICAL SLIDE DETECTOR ====================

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
4b. ABSOLUTELY FORBIDDEN: formal/classical Arabic medical translations (فصحى القواميس) like "العضلة الحرقفية القطنية", "المدور الصغير", "الارتفاق", "المنشأ والمغرز", "المئينات", "التفرطح", "حاجز عضلي وتري مقبب". Egyptian medical students study in English and NEVER use those words. Always keep the exact English medical/anatomical term (Iliopsoas, Lesser trochanter, Origin, Insertion, Diaphragm, Percentiles) and explain what it is and what it does in warm, natural everyday Egyptian Arabic.
4c. CHATGPT TEACHING FLOW: Write like ChatGPT at its best explaining to a close friend in 1st-year medicine. Start with 1 clear big-picture sentence so the student immediately gets the point, then flow naturally in 2-3 short connected paragraphs (2-3 lines each) using friendly Egyptian connectors (يعني، عشان كده، تخيلها كده، خد بالك). NEVER dump robotic fragmented bullet lists or literal translations of the slide.
5. Merge closely related sub-points on the same slide into ONE rich, coherent study note instead of splitting one idea into tiny fragmented pieces.
6. NEVER output markdown symbols (*, **, #, backticks).
${opts.notes ? `7. Student focus instructions: ${opts.notes}` : ""}
Return strictly valid JSON only.`;
}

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

export function buildStandardChunkPrompt(slides, lecName, prevContext, opts) {
  const paceNote = opts.depth === "exam"
    ? "EXAM CRUNCH MODE: Merge minor details on the same idea so the student isn't overwhelmed, while keeping EVERY core fact, number, and exam high-yield point."
    : "STANDARD MODE: Create 1 focused, complete, easy-to-digest study card per teaching slide (or 1 card per tightly linked pair of slides) in STRICT SLIDE ORDER without skipping ANY slide in this batch.";
  return `Convert these lecture slides of "${lecName}" into clear, ChatGPT-quality sequential study notes in STRICT SLIDE ORDER.
${paceNote}
${prevContext ? `PREVIOUS SLIDES CONTEXT (for smooth continuity):\n${prevContext}\n` : ""}
STRICT RULES:
- STRICT SLIDE ORDER: Cover EVERY teaching slide from Slide ${slides[0].n} to Slide ${slides[slides.length - 1].n} in exact ascending order. NEVER skip Slide ${slides[0].n} or any middle slide!
- NEVER translate slide bullets literally like Google Translate! First explain the big picture in natural Egyptian Arabic like ChatGPT sitting next to the student (2-3 short connected paragraphs using يعني، عشان كده، تخيلها كده، خد بالك — NOT fragmented robotic bullets), and NEVER translate medical terms into formal classical Arabic dictionary names (ممنوع: العضلة الحرقفية القطنية، المدور الصغير، الارتفاق، المئينات).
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

export function buildTechChunkPrompt(slides, lecName, prevContext, opts) {
  const modeNote = opts.depth === "exam"
    ? "EXAM CRUNCH MODE: Highlight the exact formula/attachment/pathway, essential steps, and exam trap concisely."
    : "DETAILED TECHNICAL MODE: Do NOT drop formulas, symbols, numbers, anatomical origins/insertions/innervations/actions, or physiological step sequences.";
  return `You are a top Egyptian medical tutor (like ChatGPT at its very best) specializing in ANATOMY (muscles, origin/insertion/nerve supply/action/relations), PHYSIOLOGY pathways, and BIOSTATISTICS/FORMULAS for "${lecName}".
${modeNote}
${prevContext ? `PREVIOUS SLIDES CONTEXT (for smooth continuity):\n${prevContext}\n` : ""}
CRITICAL RULES:
1. STRICT SLIDE ORDER: Cover EVERY teaching slide from Slide ${slides[0].n} to Slide ${slides[slides.length - 1].n} in exact ascending order. NEVER skip ANY slide!
2. NEVER write dry Google-Translate lists ("تخرج العضلة من... تنزل أليافها... يغذيها عصبياً...") and NEVER use classical Arabic dictionary medical names (ممنوع نهائياً: العضلة الحرقفية القطنية، المدور الصغير، الارتفاق، المنشأ والمغرز)! Keep exact English medical terms (Iliopsoas, Lesser trochanter, Origin, Insertion, Femoral nerve, Flexion), FIRST help the 1st-year student PICTURE where it is and WHY it does what it does in warm connected Egyptian paragraphs (big picture first, then how/why), THEN put the exact clean English exam facts in "steps" (e.g. Origin: ..., Insertion: ..., Nerve supply: ..., Action: ...) and 1 memorable real-body/worked example in "example_ar"!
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

export function buildFoundationChainPrompt(slice) {
  return `Analyze these lecture slides and build:
1. "subject_en": Short English subject header (2-4 words)
2. "specialty_ar": Specialty name in Arabic + English (e.g. "التشريح (Anatomy)" or "الإحصاء الحيوي (Biostatistics)")
3. "cover_title_ar": Clear, friendly Egyptian Arabic title for the lecture (3-6 words)
4. "lecture_story_ar": 2-3 natural Egyptian Arabic sentences giving the big-picture story of what this lecture is about before diving in.
5. "foundation_chain": An ordered **5 to 7 term** prerequisite chain of the MOST essential English terms a 1st-year student actually needs BEFORE Slide 1, ordered from basic to more advanced.
   - Tone: clear, warm, natural everyday spoken Egyptian Arabic — like a friend explaining quickly (NO stiff classical Arabic, NO "حاجز عضلي وتري مقبب", NO "إجراء إدخال إبرة عبر جدار الصدر", NO formal dictionary medical names like العضلة الحرقفية القطنية or المدور الصغير or الارتفاق!).
   - Every item MUST have 4 DISTINCT, NON-OVERLAPPING fields:
     - "term_en": Exact English term as written in the slides
     - "def_en": Short, clear English definition (5-12 words)
     - "meaning_ar": Simple everyday spoken Egyptian explanation of what it is or does (e.g. "دي الإبرة اللي الدكتور بيدخلها بين الضلوع عشان يسحب ميه متجمعة حوالين الرئة" — keep English medical terms in English letters!)
     - "leads_to_ar": One short Egyptian sentence explaining why you need this term to understand the next one

Return STRICT JSON ONLY:
{"subject_en":"...","specialty_ar":"...","cover_title_ar":"...","lecture_story_ar":"...","foundation_chain":[{"term_en":"...","def_en":"...","meaning_ar":"...","leads_to_ar":"..."}]}
SLIDES:\n${JSON.stringify(slice.slice(0, 14).map(s => ({ n: s.n, text: (s.text || "").slice(0, 650) })))}`;
}
