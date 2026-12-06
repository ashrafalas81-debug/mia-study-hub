// ==================== TRANSLATE ME — PURE AI TRANSLATION & SMART QUIZ ENGINE (DOM-FREE) ====================
import { hasAr } from "../../core/dom-utils.js";
import { norm, stripEcho, shuffleOptionsSafe } from "../../core/text-bidi.js";
import { PROVIDERS, parseJsonLoose } from "../../core/ai-client.js";

export const TRANSLATE_SYSTEM = `You are a beloved Egyptian medical faculty professor explaining an English lecture slide to 1st-year medical students (طالب سنة أولى طب لسه خارج من ثانوية عامة واللغه عنده ضعيفة).
Explain the REAL medical meaning in warm, natural Egyptian Arabic (عامية مصرية صميمة زي دكتور شاطر في المدرج) — NEVER literal Google Translate or dry MSA.

VOICE & 1ST-YEAR MEDICINE GUARDRAILS (STRICT):
- 100% Egyptian Arabic ONLY. NEVER use Gulf/Levantine words ("هذي/هذول/ما بتوصل/جوا/برا") -> use ("دي/دول/مش بتوصل/جوه/بره").
- NEVER transliterate English medical terms into Arabic letters (NO "الأكشن بوتنشال" or "الإبيثيليوم" or "الفيمورال نيرف"). Keep key English terms in parentheses after their clear Arabic meaning, e.g. "جهد الفعل العصبي (action potential)". NEVER output empty "()".
- BANNED LITERAL TRANSLATION TRAPS ACROSS 1ST-YEAR SUBJECTS:
  * Anatomy: proximal/distal != قريب/بعيد مطلق -> الأقرب لبداية الطرف أو الجذع (proximal) والأبعد باتجاه الأطراف (distal) | superficial/deep -> سطحي قريب من الجلد / عميق لجوه | medial/lateral -> ناحية خط النص / لبره بعيد عن خط النص | lumen -> تجويف الوعاء أو الأنبوب | capsule -> كبسولة المفصل أو العضو (NEVER المحفظة).
  * Physiology: action potential != الإمكانية العملية -> جهد الفعل أو الإشارة الكهربية في العصب/العضلة | resting membrane potential -> كهرباء غشاء الخلية وقت الراحة | homeostasis -> الاتزان الداخلي الثابت للجسم | positive/negative feedback -> التغذية الراجعة السلبية/الإيجابية لتنظيم الجسم.
  * Biochemistry & Genetics: gene expression != تعبير الوجه -> التعبير الجيني (إن الجين يشتغل ويصنّع بروتين) | transcription -> نسخ شفرة الـ DNA لـ mRNA | translation -> ترجمة الـ mRNA لتصنيع بروتين | substrate -> المادة المتفاعلة اللي بيمسك فيها الإنزيم.
  * Histology & Pathology: tunica media != الإعلام -> الطبقة الوسطى العضلية لجدار الوعاء (tunica media) | stroma/parenchyma -> النسيج الداعم (stroma) والخلايا الوظيفية الأساسية للعضو (parenchyma) | culture -> مزرعة بكتيرية/خلوية (مش ثقافة!).

IMAGE & DIAGRAM READING:
- If an image is attached, read ALL important labels, arrows, pathways, and visual relationships on the diagram! Explain them clearly in "i" (idea) and include key diagram labels in "d" (terms). If the slide has no text segments (visual/scanned slide), add clear breakdown items in "d" and "i".

MEDICAL TERMINOLOGY ROOT DECODER:
- In "d" (terms): pick 4-6 important English terms. Whenever a term has a classic Latin/Greek prefix/suffix (like peri-, endo-, myo-, osteo-, hema-, -itis, -lysis, -pathy, -blast, -clast), briefly note the root clue inside the Arabic meaning so the 1st-year student learns how words are built (e.g., "التهاب غشاء التامور المحيط بالقلب — peri=حول، card=قلب، itis=التهاب").

Return ONLY valid compact JSON (no markdown fences):
{"slides":[{"s":1,"t":"عنوان السلايد بالمصري","r":[["p1s1","المعنى الطبي الحقيقي بالمصري"],["p1s2","الشرح بالمصري","ملاحظة قصيرة لو ضروري بس"]],"d":[["English term","معناه الواضح + أصل الكلمة لو مفيد"]],"i":"الفكرة ببساطة وملخص الرسمة لو موجودة."}]}
Include an entry in "r" for EVERY segment "id" provided.`;

export function planBatches(pages, readDiagrams = true) {
  const batches = [];
  let cur = [], curIsVision = false;
  const flush = () => { if (cur.length) batches.push(cur); cur = []; };
  for (let idx = 0; idx < pages.length; idx++) {
    const p = pages[idx];
    const isVis = p.slideType === "pure_image" || (readDiagrams && p.slideType === "diagram_text");
    p.needsVision = isVis;
    if (cur.length && isVis !== curIsVision) flush();
    curIsVision = isVis;
    const size = cur.reduce((s, x) => s + (x.chars || 0), 0);
    const maxS = isVis ? 2 : 4;
    const maxC = isVis ? 1400 : 2200;
    if (cur.length >= maxS || (cur.length > 0 && size + (p.chars || 0) > maxC)) flush();
    cur.push(p);
  }
  flush();
  return batches;
}

export function validateSlide(page, raw) {
  const rows = {}, missing = [];
  const rawRows = raw?.r || raw?.rows || raw?.translations || raw?.segments || [];
  if (Array.isArray(rawRows)) {
    for (const r of rawRows) {
      if (Array.isArray(r)) {
        const id = String(r[0] || "").trim();
        const ar = String(r[1] || "").trim();
        const note = String(r[2] || "").trim();
        if (id && ar && hasAr(ar)) rows[id] = { ar, note };
      } else if (r && typeof r === "object") {
        const id = String(r.id || r.seg_id || "").trim();
        const ar = String(r.ar || r.translation || r.meaning || "").trim();
        if (id && ar && hasAr(ar)) rows[id] = { ar, note: String(r.note || "").trim() };
      }
    }
  } else if (rawRows && typeof rawRows === "object") {
    for (const [id, val] of Object.entries(rawRows)) {
      const ar = typeof val === "string" ? val.trim() : String(val?.ar || "").trim();
      if (ar && hasAr(ar)) rows[id] = { ar, note: typeof val === "object" ? String(val?.note || "").trim() : "" };
    }
  }
  for (const s of page.segments) {
    const row = rows[s.id];
    if (!row) { missing.push(s.id); continue; }
    if (s.kind === "label" || s.kind === "title") row.ar = stripEcho(row.ar, s.en);
  }
  const seen = new Set(), terms = [];
  for (const t of raw?.d || raw?.terms || raw?.decoder || []) {
    const en = Array.isArray(t) ? String(t[0] || "").trim() : String(t?.en || "").trim();
    const ar = Array.isArray(t) ? String(t[1] || "").trim() : String(t?.ar || "").trim();
    if (!en || !ar || !hasAr(ar) || en.length > 80) continue;
    const k = norm(en); if (seen.has(k)) continue; seen.add(k);
    terms.push({ en, ar });
  }
  return {
    title_ar: String(raw?.t || raw?.title_ar || "").trim(),
    rows, missing, terms: terms.slice(0, 6),
    idea: String(raw?.i || raw?.idea || "").trim()
  };
}

export function buildUserPrompt(batch, { lectureTitle } = {}) {
  const payload = {
    lecture: lectureTitle || "",
    slides: batch.map(p => ({
      slide: p.n,
      image_attached: !!p.withImage,
      segments: p.segments.map(s => ({ id: s.id, text: s.en, kind: s.kind }))
    }))
  };
  return "Translate ALL slides and EVERY segment id below. Return ONLY valid JSON {\"slides\":[...]}.\n" + JSON.stringify(payload);
}

export async function translateBatch({ batch, images = {}, route, fallbacks = [], signal, lectureTitle }) {
  const withImage = batch.map(p => ({ ...p, withImage: !!images[p.n] }));
  const labeledImages = withImage.filter(p => p.withImage).map(p => ({ slide: p.n, bytes: images[p.n] }));
  const est = withImage.reduce((s, p) => s + p.segments.length, 0);
  const maxTokens = Math.min(9000, 1800 + est * 220 + labeledImages.length * 900);
  const res = await PROVIDERS.openrouter.generate({
    model: route.model, fallbacks,
    system: TRANSLATE_SYSTEM,
    text: buildUserPrompt(withImage, { lectureTitle }),
    labeledImages, maxTokens, signal
  });
  const json = parseJsonLoose(res.text);
  const list = Array.isArray(json.slides) ? json.slides : Array.isArray(json) ? json : [json];
  const out = {};
  for (const p of batch) {
    const raw = list.find(s => Number(s?.s ?? s?.slide) === p.n) || (batch.length === 1 ? list[0] : null);
    out[p.n] = validateSlide(p, raw || {});
  }
  return { results: out, usage: res.usage };
}

export async function recoverMissing({ page, missing, route, fallbacks = [], signal, lectureTitle }) {
  const sub = { ...page, segments: page.segments.filter(s => missing.includes(s.id)), withImage: false };
  const res = await PROVIDERS.openrouter.generate({
    model: route.model, fallbacks,
    system: TRANSLATE_SYSTEM,
    text: buildUserPrompt([sub], { lectureTitle }) + "\nTranslate ONLY these missing segment ids accurately.",
    labeledImages: [], maxTokens: 1500 + missing.length * 220, signal
  });
  const json = parseJsonLoose(res.text);
  const raw = (json.slides || [json])[0] || {};
  return { result: validateSlide(sub, raw), usage: res.usage };
}

export const TYPE_LABEL = {
  en_ar: "EN → AR", ar_en: "AR → EN",
  sent_en_ar: "EN → AR", sent_ar_en: "AR → EN",
  tf_en_ar: "TRUE/FALSE · EN → AR", tf_ar_en: "TRUE/FALSE · AR → EN",
  tf: "TRUE / FALSE", sentence: "EN → AR"
};

export function buildBank(slides) {
  const terms = [], sentences = [], seenT = new Set(), seenS = new Set();
  for (const sl of slides) {
    if (!sl?.done) continue;
    for (const t of sl.terms || []) {
      const k = norm(t.en); if (!k || seenT.has(k) || t.en.length > 60) continue; seenT.add(k);
      terms.push({ en: t.en, ar: t.ar, slide: sl.n });
    }
    for (const seg of sl.segments || []) {
      const row = sl.rows?.[seg.id];
      if (!row || seg.kind !== "text") continue;
      const w = seg.en.split(/\s+/).length;
      if (w < 4 || w > 16 || seg.en.length > 115) continue;
      const k = norm(seg.en); if (seenS.has(k)) continue; seenS.add(k);
      sentences.push({ en: seg.en, ar: row.ar, slide: sl.n });
    }
  }
  return { terms, sentences };
}

export function fillLocalQuiz(bank, existing = [], maxTarget = 24) {
  const mcCap = Math.ceil(maxTarget * 0.375);
  const tfCap = Math.max(2, maxTarget - mcCap * 2);
  const enArList = existing.filter(q => ["en_ar", "sent_en_ar"].includes(q.type));
  const arEnList = existing.filter(q => ["ar_en", "sent_ar_en"].includes(q.type));
  const tfList = existing.filter(q => ["tf", "tf_en_ar", "tf_ar_en"].includes(q.type));
  const used = new Set(existing.map(q => norm(q.prompt)));
  const fisherShuffle = arr => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  };
  const pick = (arr, ex) => fisherShuffle(arr.filter(x => x !== ex)).slice(0, 3);

  for (const t of fisherShuffle(bank.terms)) {
    if (enArList.length >= mcCap) break;
    const prompt = `What does "${t.en}" mean?`;
    if (used.has(norm(prompt))) continue;
    const ds = pick(bank.terms, t); if (ds.length < 3) break;
    const pool = fisherShuffle([t, ...ds]); used.add(norm(prompt));
    enArList.push({ type: "en_ar", slide: t.slide, prompt, options: pool.map(x => x.ar), answer: pool.indexOf(t), explain: `${t.en} = ${t.ar}` });
  }
  for (const t of fisherShuffle(bank.terms)) {
    if (arEnList.length >= mcCap) break;
    const prompt = `إزاي تقول «${t.ar}» بالإنجليزي؟`;
    if (used.has(norm(prompt))) continue;
    const ds = pick(bank.terms, t); if (ds.length < 3) break;
    const pool = fisherShuffle([t, ...ds]); used.add(norm(prompt));
    arEnList.push({ type: "ar_en", slide: t.slide, prompt, options: pool.map(x => x.en), answer: pool.indexOf(t), explain: `${t.ar} = ${t.en}` });
  }
  let tfIdx = 0;
  for (const t of fisherShuffle(bank.terms)) {
    if (tfList.length >= tfCap) break;
    const isT = (tfIdx % 2) === 0, isArToEn = (tfIdx % 2) === 1;
    const wrong = pick(bank.terms, t)[0];
    if (!isT && !wrong) continue;
    const prompt = isArToEn
      ? `«${t.ar}» = "${isT ? t.en : wrong.en}"`
      : `"${t.en}" = ${isT ? t.ar : wrong.ar}`;
    if (used.has(norm(prompt))) continue;
    used.add(norm(prompt)); tfIdx++;
    tfList.push({
      type: isArToEn ? "tf_ar_en" : "tf_en_ar",
      slide: t.slide, prompt, options: ["True", "False"],
      answer: isT ? 0 : 1,
      explain: isT ? `صح، ${t.en} = ${t.ar}` : `غلط، ${t.en} معناها ${t.ar}`
    });
  }

  const interleaved = [];
  const maxM = Math.max(enArList.length, arEnList.length);
  for (let i = 0; i < maxM; i++) {
    if (enArList[i]) interleaved.push(enArList[i]);
    if (arEnList[i]) interleaved.push(arEnList[i]);
  }
  return [...interleaved.slice(0, mcCap * 2), ...tfList.slice(0, tfCap)].slice(0, maxTarget).map((q, i) => ({ ...q, n: i + 1 }));
}

export async function makeSmartQuiz(slides, lanes, signal) {
  const bank = buildBank(slides);
  const targetTotal = bank.terms.length < 8 ? 8 : bank.terms.length < 16 ? 12 : 24;
  let modelQs = [];
  if ((bank.terms.length + bank.sentences.length) >= 5) {
    const spread = (arr, max) => {
      if (arr.length <= max) return arr;
      const step = arr.length / max, out = [];
      for (let i = 0; i < max; i++) out.push(arr[Math.floor(i * step)]);
      return out;
    };
    const allTerms = spread(bank.terms, 48);
    const half = Math.ceil(allTerms.length / 2);
    const qModel = (lanes[1] || lanes[0]).model;
    const fbs = lanes.map(l => l.model);

    const calls = [];
    const qCount1 = targetTotal <= 12 ? targetTotal : 12;
    calls.push(PROVIDERS.openrouter.generate({
      model: qModel, fallbacks: fbs, signal, maxTokens: 2200, timeoutMs: 26000,
      system: `Write ${qCount1} distinct TWO-WAY vocabulary MCQ questions in JSON ONLY: {"questions":[{"type":"en_ar"|"ar_en","slide":1,"prompt":"...","options":["...","...","...","..."],"answer":0,"explain":"1 short Egyptian Arabic sentence"}]}. Half "en_ar" + half "ar_en". NEVER repeat the same term twice! NEVER use "All of the above" or "Both A and B". Keep all 4 options similar in length (<12 words).`,
      text: "Terms:\n" + JSON.stringify(targetTotal <= 12 ? allTerms : allTerms.slice(0, half))
    }));
    if (targetTotal > 12) {
      calls.push(PROVIDERS.openrouter.generate({
        model: qModel, fallbacks: fbs, signal, maxTokens: 2200, timeoutMs: 26000,
        system: `Write 12 distinct TWO-WAY sentence & True/False questions in JSON ONLY: {"questions":[{"type":"sent_en_ar"|"sent_ar_en"|"tf_en_ar"|"tf_ar_en","slide":1,"prompt":"...","options":[...],"answer":0,"explain":"1 short Egyptian Arabic sentence"}]}. Mix: 3 "sent_en_ar" + 3 "sent_ar_en" + 3 "tf_en_ar" (options: ["True","False"]) + 3 "tf_ar_en" (options: ["True","False"]). Half TF True (0), half False (1). NEVER use "All of the above".`,
        text: "Bank:\n" + JSON.stringify({ terms: allTerms.slice(half), sentences: spread(bank.sentences, 14) })
      }));
    }

    const settled = await Promise.allSettled(calls);
    for (const r of settled) {
      if (r.status !== "fulfilled") continue;
      try {
        const json = parseJsonLoose(r.value.text);
        for (const q of json.questions || []) {
          if (!q?.prompt || !Array.isArray(q.options)) continue;
          const isTf = String(q.type || "").startsWith("tf");
          const n = isTf ? 2 : 4;
          if (q.options.length !== n || !(q.answer >= 0 && q.answer < n)) continue;
          const sh = isTf
            ? { options: ["True", "False"], answer: Number(q.answer) }
            : shuffleOptionsSafe(q.options.map(String), Number(q.answer));
          modelQs.push({
            type: q.type || "en_ar",
            slide: Number(q.slide) || 1,
            prompt: String(q.prompt),
            options: sh.options,
            answer: sh.answer,
            explain: String(q.explain || "")
          });
        }
      } catch {}
    }
  }
  return fillLocalQuiz(bank, modelQs, targetTotal);
}
