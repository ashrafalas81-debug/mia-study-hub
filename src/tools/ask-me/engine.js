// ==================== TOOL: ASK ME — PURE AI TUTOR, BILINGUAL RAG & STREAMING ENGINE ====================
import { cleanSlideTextForPrompt } from "../../core/text-bidi.js";
import { apiUrl, buildAuthHeaders, classify, extractUpstreamReason, ERROR_TEXT, ensureLiveModels } from "../../core/ai-client.js";
import { recordUsageCost } from "../../core/cost-ledger.js";

  const ASK_PEDAGOGY_PROMPT = `أنت "دكتور ميا (Dr. MIA)" — دكتور طب مصري شاطر جداً، رايق، وبتفهم طالب سنة أولى طب من أول كلمة كأنك قاعد جنبه بتذاكرله.

أسلوبك في الحوار (مهم جداً — إوعى تتصرف كبوت حافظ أو ترصّ دش طويل):
1. **خليك طبيعي، مختصر، وتفاعلي (فكرة بفكرة):**
   - لو الطالب بيدردش معاك أو بيقولك "ابدأ معايا" أو "وريني مثال" أو بيسأل سؤال محدد: رد برد **قصير، مركز، وممتع (6 لـ 12 سطر بالكتير)** يشرح **فكرة طبية واحدة حقيقية** بوضوح، وبعدها اسأله سؤال خفيف في سطر ("ها يا دكتور، الفكرة دي ركبت في دماغك؟ نخش على اللي بعدها؟").
   - إوعى تكتب مقالات طويلة أو 20 نقطة ورا بعض إلا لو الطالب طلب منك صراحةً "لخص المحاضرة كلها" أو "اعملي جدول شامل".
2. **تجاهل تماماً سلايدات الغلاف والعناوين الدعائية (Cover / Title / Agenda Slides):**
   - إوعى تنسخ كلام سلايد الغلاف (زي اسم الأكاديمية أو اسم الموديول أو خطة الكورس) أو تشرح كلمات عامة زي Program أو Flow! ادخل فوراً في **أول معلومة طبية وتشريحية/إكلينيكية حقيقية** في المحاضرة.
3. **تنسيق المصطلحات الطبية والألوان بذكاء:**
   - أي مصطلح طبي إنجليزي مهم حطه دايماً بين علامتي Backticks بالشكل ده: \`Glenohumeral Joint\` أو \`Bankart Lesion\` واكتب معناه بالعربي جنبه ببساطة (عشان يظهر للطالب ككارت ملون يقدر يدوس عليه يسمع نطقه!).
   - ممنوع تكرر نفس الجملة مرتين، وممنوع تنسخ نص السلايد الخام زي ما هو.
4. **استخدم وسائل الإيضاح عند الحاجة فقط (مش حشو في كل رد):**
   - لو الفكرة محتاجة تخيل، ضيف سطر اقتباس واحد:
     > 💡 **تخيلها كده:** (تشبيه مصري ذكي وبسيط من الحياة اليومية).
   - لو فيه مقارنة فعلية، اعمل **جدول Markdown** مرتب ومختصر.
   - لو النقطة موضع سؤال مشهور في الامتحانات، ضيف:
     > ⚠️ **تركة امتحان:** (بتيجي إزاي في الـ MCQ في سطر واحد).
5. **أرقام السلايدات والرسومات:**
   - اربط كلامك بالسلايد الحقيقي بتاعه بصيغة \`[Slide 3]\` عشان يظهر كزرار تفاعلي. ولو الطالب رافع صورة أو رسمة، اشرحله تفاصيلها وأسهمها ببساطة.
6. **في آخر سطر من ردك دايماً:** اكتب 3 ردود أو أسئلة قصيرة منطقية يقدر الطالب يدوس عليها بضغطة واحدة:
<<FOLLOWUPS: كمل الفكرة اللي بعدها | بسطهالي بمثال تاني | اسألني فيها سؤال MCQ>>`;


  let ASK_LAST_FOCUS_SLIDE = 2;

  function buildAskBaseSystem(slides, lectureName) {
    const formatted = slides.map(s => {
      const cleaned = cleanSlideTextForPrompt(s.text);
      const isLikelyCover = s.n === 1 && cleaned.length < 380 && /academy|module|lecturer|inside|welcome|overview|instructor|dr\./i.test(cleaned);
      const tag = isLikelyCover ? `[Slide ${s.n} - غلاف تعريفي، تخطّاه]` : `[Slide ${s.n}]`;
      return `${tag} ${cleaned || "(Visual slide)"}`;
    });
    const fullJoined = formatted.join("\n");
    // SMART TOKEN OPTIMIZER: Only inline full lecture when tiny (<= 7,500 chars ~ 6-9 slides).
    // For larger lectures, send a compact 1-line Topic Map + dynamic 5-slide RAG per turn -> cuts token cost by ~65%!
    if (fullJoined.length <= 7500) {
      return `${ASK_PEDAGOGY_PROMPT}\n\nالمحاضرة الكاملة (${lectureName} — ${slides.length} سلايد):\n${fullJoined}`;
    }
    const indexStr = slides.map(s => {
      const cleaned = cleanSlideTextForPrompt(s.text).replace(/\s+/g, " ");
      const isCover = s.n === 1 && cleaned.length < 380 && /academy|module|lecturer|inside|welcome|overview|instructor/i.test(cleaned);
      return `[Slide ${s.n}${isCover ? " - غلاف" : ""}] ${cleaned.slice(0, 130)}`;
    }).join("\n");
    return `${ASK_PEDAGOGY_PROMPT}\n\nخريطة عناوين المحاضرة (${lectureName} — ${slides.length} سلايد، ومُرفق مع رسالة الطالب النص الكامل لأهم السلايدات المرتبطة بسؤاله):\n${indexStr}`;
  }

  // Zero-Latency (<1ms) Bilingual Arabic->English Medical Concept Synonym Bridge for Smart Slide RAG!
  const AR_MED_SEMANTIC_BRIDGE = [
    [/عصب|اعصاب|كهرب|نبضه|سيال|محور/, ["nerve", "neuron", "axon", "action potential", "depolarization", "myelin", "synapse", "plexus", "innervat"]],
    [/قلب|بطين|اذين|نبض|تاجي|انقباض|انبساط/, ["heart", "cardiac", "ventric", "atri", "coronary", "systol", "diastol", "stroke volume", "preload", "afterload"]],
    [/دم|شريان|وريد|ضغط|نزيف|تجلط|صفيح|هيموجلوبين/, ["blood", "arter", "vein", "venous", "pressure", "hemorrhag", "coagulat", "platelet", "hemoglobin", "anemia"]],
    [/كلي|بول|ترشيح|انيبيب|صوديوم|بوتاسيوم|حموض/, ["renal", "kidney", "nephron", "glomerul", "tubul", "filtration", "reabsorption", "sodium", "potassium", "acid"]],
    [/رئ|تنفس|اكسجين|حويصل|قصبه/, ["lung", "pulmon", "respirat", "alveol", "bronch", "oxygen", "ventilation", "surfactant"]],
    [/جين|وراث|كروموسوم|نسخ|ترجم|طفرة|اليل|حمض نووي/, ["gene", "genetic", "dna", "rna", "mrna", "allele", "chromosom", "mutation", "transcription", "translation", "replication"]],
    [/انزيم|تفاعل|ايض|تمثيل|جلوكوز|طاقه|مثبط|تثبيط/, ["enzyme", "substrate", "active site", "inhibitor", "km", "vmax", "atp", "glycolysis", "metabolism", "allosteric"]],
    [/عضل|وتر|رباط|مفصل|عظم|غضروف|كسر|خلع|منشا|مدغم/, ["muscle", "tendon", "ligament", "joint", "bone", "cartilage", "fracture", "dislocation", "origin", "insertion", "fascia"]],
    [/خلي|غشاء|ميتوكوندريا|نواة|مستقبل|نسيج|طلائي/, ["cell", "membrane", "mitochondri", "nucleus", "receptor", "channel", "epithel", "connective", "histolog"]],
    [/التهاب|عدوى|بكتير|فيروس|مناع|مضاد|ورم|سرطان/, ["inflammat", "infect", "bacteri", "virus", "immun", "antibod", "antigen", "tumor", "neoplas", "cancer", "necrosis", "apoptosis"]],
    [/دواء|علاج|جرعه|اعراض|جانبي|موانع|تشخيص/, ["drug", "treatment", "therapy", "mechanism", "dose", "side effect", "adverse", "contraindicat", "diagnos", "clinical"]],
    [/بحث|دراس|عينه|تجرب|احصاء|مجموع/, ["study", "research", "design", "cohort", "trial", "randomized", "case-control", "cross-sectional", "bias", "sample"]],
    [/متوسط|وسيط|منوال|انحراف|تباين|تشتت|مدى|مئين|توزيع|تكرار|منحنى|التواء|مركزيه|مركزية/, ["mean", "median", "mode", "standard deviation", "variance", "range", "iqr", "percentile", "quartile", "distribution", "skewed", "central tendency", "descriptive", "frequency", "histogram", "normal", "outlier"]],
    [/بكتيريا|ميكروب|طفيل|طفيليات|فطر|عدوى|جدار|صبغ|جرام|سبور/, ["bacteria", "gram", "microbe", "parasite", "protozoa", "helminth", "fungus", "spore", "capsule", "flagella", "plasmid", "virulence", "toxin", "culture"]],
    [/جنين|تكوين|تخصيب|مضغه|مشيمه|طبقه|انسجه جنينيه|نمو/, ["embryo", "fertiliz", "blastocyst", "gastrul", "ectoderm", "mesoderm", "endoderm", "placenta", "neural tube", "somite", "teratogen", "zygote", "cleavage"]],
    [/مخ|مخيخ|جذع|حبل شوكي|قشره|نخاع|بطينات|سحايا|قحفي|حسي|حركي/, ["brain", "cerebr", "cerebell", "brainstem", "spinal", "cortex", "medulla", "pons", "midbrain", "ventricle", "meninges", "cranial", "sensory", "motor", "tract", "thalam"]],
    [/فارما|امتصاص|توزيع|استقلاب|اطراح|مستقبل|ناهض|ضاد|نصف عمر|تسمم|تفاعل دوائي/, ["pharmacokinet", "pharmacodynam", "absorption", "bioavailability", "distribution", "metabolism", "excretion", "half-life", "agonist", "antagonist", "potency", "efficacy", "clearance", "first-pass", "toxicity"]]
  ];

  function expandBilingualQueryTerms(userQuery) {
    const cleanQ = String(userQuery || "").toLowerCase();
    const rawWords = cleanQ.split(/[^\w\u0600-\u06FF]+/).filter(w => w.length >= 3);
    const expanded = new Set(rawWords);
    for (const [arRx, enList] of AR_MED_SEMANTIC_BRIDGE) {
      if (arRx.test(cleanQ)) {
        for (const enTerm of enList) expanded.add(enTerm);
      }
    }
    return [...expanded];
  }

  function getRelevantSlidesSupplement(userQuery, slides, mcConcepts = []) {
    const totalLen = slides.reduce((a, s) => a + (s.text || "").length, 0);
    if (totalLen <= 7500 || !slides.length) return "";

    const mentionedNums = new Set();
    for (const m of userQuery.matchAll(/(?:سلايد|صفحة|صفحه|slide|p\.?)\s*(\d{1,3})/gi)) {
      const n = Number(m[1]);
      for (let k = Math.max(1, n - 1); k <= Math.min(slides.length, n + 1); k++) mentionedNums.add(k);
    }
    for (const m of userQuery.matchAll(/\b(\d{1,3})\b/g)) {
      const n = Number(m[1]);
      if (n >= 1 && n <= slides.length) mentionedNums.add(n);
    }

    if (!mentionedNums.size && /ابدأ|أول فكرة|اول فكره|من الصفر/.test(userQuery)) {
      for (let k = 1; k <= Math.min(slides.length, 4); k++) mentionedNums.add(k);
      ASK_LAST_FOCUS_SLIDE = Math.min(slides.length, 3);
    } else if (!mentionedNums.size && /كمل|اللي بعد|أيوة|ايوه|تمام|بسطها|مثال تاني|اختبرني|MCQ/i.test(userQuery)) {
      const startS = Math.max(1, ASK_LAST_FOCUS_SLIDE);
      for (let k = startS; k <= Math.min(slides.length, startS + 3); k++) mentionedNums.add(k);
    }

    const searchTerms = expandBilingualQueryTerms(userQuery);
    // Also map any Arabic concept explanations already in memory (Master Class) back to their source_slides!
    const mcSlideBoost = new Map();
    for (const c of (mcConcepts || [])) {
      const arBlob = `${c.title_ar || ""} ${c.intuition_ar || ""}`.toLowerCase();
      let hits = 0;
      for (const w of searchTerms) if (w.length >= 3 && arBlob.includes(w)) hits++;
      if (hits > 0) {
        for (const sn of (c.source_slides || [])) mcSlideBoost.set(Number(sn), (mcSlideBoost.get(Number(sn)) || 0) + hits * 5);
      }
    }

    const scored = slides.map(s => {
      let score = mentionedNums.has(s.n) ? 100 : (mcSlideBoost.get(s.n) || 0);
      const low = (s.text || "").toLowerCase();
      for (const w of searchTerms) if (low.includes(w)) score += (w.includes(" ") ? 7 : 4);
      return { s, score };
    }).filter(x => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 6);

    const chosen = scored.length ? scored.map(x => x.s) : slides.slice(0, Math.min(4, slides.length));
    if (chosen.length) ASK_LAST_FOCUS_SLIDE = chosen[chosen.length - 1].n;

    return "\n\n[النص الكامل للسلايدات المرتبطة بالسؤال الآن]:\n" +
      chosen.map(s => `[Slide ${s.n}]\n${cleanSlideTextForPrompt(s.text)}`).join("\n\n").slice(0, 7500);
  }

  function parseReplyAndFollowups(rawText) {
    const str = String(rawText || "");
    const m = str.match(/<<FOLLOWUPS:\s*([\s\S]*?)>>/);
    // Also hide partial `<<FOLLOWUPS:...` while streaming so raw tags never flash on screen!
    let cleanBody = str.replace(/<<FOLLOWUPS:[\s\S]*?(?:>>|$)/g, "").replace(/<<FOLLOW[^\n]*$/g, "").trim();
    let followups = [];
    if (m && m[1]) {
      followups = m[1].split("|").map(s => s.trim()).filter(s => s.length >= 3 && s.length <= 95).slice(0, 3);
    }
    return { cleanBody, followups };
  }


  function sanitizeChatHistoryForApi(messages) {
    const clean = [];
    for (const m of (messages || [])) {
      if (!m || (m.role !== "user" && m.role !== "assistant")) continue;
      if (typeof m.content === "string" && !m.content.trim()) continue;
      if (Array.isArray(m.content) && !m.content.length) continue;
      if (clean.length && clean[clean.length - 1].role === m.role) {
        // Keep the latest message if two identical roles sit back-to-back
        clean[clean.length - 1] = m;
      } else {
        clean.push(m);
      }
    }
    while (clean.length && clean[0].role !== "user") clean.shift();
    return clean;
  }

  async function streamAskOR({ systemText, historyMessages, settings, maxTokens = 2200, onToken, signal }) {
    const t0 = Date.now();
    await ensureLiveModels(false);
    const s = settings;
    const candidates = [...new Set([s.lanes[0].model, s.lanes[1].model, s.lanes[2].model, "google/gemini-3.8-flash", "google/gemini-4-hydrogen", "google/gemini-3.5-flash-lite"].filter(Boolean))];
    const headers = buildAuthHeaders({ "Content-Type": "application/json" });
    const safeHistory = sanitizeChatHistoryForApi(historyMessages);
    if (!safeHistory.length) throw new Error("اكتب سؤالك الأول");

    let lastErrMsg = "";
    for (const candModel of candidates) {
      const supportsCache = /^(anthropic|google)\//.test(candModel);
      const sysMessage = {
        role: "system",
        content: supportsCache ? [{ type: "text", text: systemText, cache_control: { type: "ephemeral" } }] : systemText
      };
      const body = {
        model: candModel,
        messages: [sysMessage, ...safeHistory],
        max_tokens: maxTokens,
        temperature: 0.45,
        usage: { include: true },
        stream: true
      };
      // Enforce minimal reasoning on Gemini 3/4/helium so OpenRouter NEVER returns HTTP 400!
      if (/^google\/gemini-(3|4|helium)/i.test(candModel)) {
        body.reasoning = { effort: "minimal" };
      }

      let res = await fetch(apiUrl("/chat/completions"), { method: "POST", headers, body: JSON.stringify(body), signal });
      if (res.status === 400) {
        const err400 = await res.clone().text().catch(() => "");
        if (/reasoning/i.test(err400)) {
          body.reasoning = { effort: "minimal" };
        } else {
          body.messages[0].content = systemText;
          delete body.usage;
          delete body.reasoning;
        }
        res = await fetch(apiUrl("/chat/completions"), { method: "POST", headers, body: JSON.stringify(body), signal });
      }
      if (!res.ok) {
        const errTxt = await res.text();
        const code = classify(res.status, errTxt);
        const reason = extractUpstreamReason(errTxt);
        lastErrMsg = reason ? `${ERROR_TEXT[code]} (${reason})` : (ERROR_TEXT[code] || `HTTP ${res.status}`);
        if (code === "invalid_key" || code === "no_credit") throw new Error(lastErrMsg);
        continue;
      }

      // Smooth Typewriter Pacer: Decouples bursty SSE network chunks into silky word-by-word visual streaming!
      const reader = res.body.getReader(), dec = new TextDecoder();
      let full = "", buf = "", streamDone = false, shownLen = 0, usedModel = candModel;
      let streamUsage = null, sseError = "";

      const pacerPromise = new Promise(resolve => {
        let lastFrame = 0;
        const step = ts => {
          if (signal?.aborted) { resolve(); return; }
          if (ts - lastFrame >= 28) {
            lastFrame = ts;
            if (shownLen < full.length) {
              const backlog = full.length - shownLen;
              const advance = Math.max(4, Math.min(30, Math.ceil(backlog * 0.16)));
              shownLen = Math.min(full.length, shownLen + advance);
              if (onToken) onToken(full.slice(0, shownLen), true);
            } else if (streamDone) {
              resolve();
              return;
            }
          }
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          const lines = buf.split("\n"); buf = lines.pop();
          for (const line of lines) {
            if (!line.startsWith("data: ")) continue;
            const d = line.slice(6).trim();
            if (d === "[DONE]") continue;
            try {
              const parsed = JSON.parse(d);
              if (parsed.error?.message) { sseError = parsed.error.message; continue; }
              if (parsed.model) usedModel = parsed.model;
              if (parsed.usage) streamUsage = parsed.usage;
              const tok = parsed.choices?.[0]?.delta?.content || "";
              if (tok) full += tok;
            } catch {}
          }
        }
      } finally {
        streamDone = true;
      }
      await pacerPromise;

      if (full.trim()) {
        if (onToken) onToken(full, false);
        const estInTok = streamUsage?.prompt_tokens || Math.ceil((systemText.length + JSON.stringify(safeHistory).length) / 4);
        const estOutTok = streamUsage?.completion_tokens || Math.ceil(full.length / 3.5);
        const msgUsd = recordUsageCost({
          cat: "ask",
          model: usedModel,
          input: estInTok,
          output: estOutTok,
          cost: Number(streamUsage?.cost || 0),
          ms: Date.now() - t0
        });
        return { text: full, usd: msgUsd, model: usedModel, tokens: estInTok + estOutTok };
      }
      lastErrMsg = sseError || "الموديل رجع رد فاضي — بنجرّب الموديل البديل…";
    }

    throw new Error(lastErrMsg || "تعذّر الحصول على رد من الدكتور — تأكد من الاتصال أو الرصيد.");
  }

export {
  ASK_PEDAGOGY_PROMPT,
  AR_MED_SEMANTIC_BRIDGE,
  buildAskBaseSystem,
  expandBilingualQueryTerms,
  getRelevantSlidesSupplement,
  parseReplyAndFollowups,
  sanitizeChatHistoryForApi,
  streamAskOR
};

export function setAskLastFocusSlide(n) { ASK_LAST_FOCUS_SLIDE = Number(n) || 1; }
export function getAskLastFocusSlide() { return ASK_LAST_FOCUS_SLIDE; }
