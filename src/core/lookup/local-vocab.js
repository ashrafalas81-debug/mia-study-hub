// ==================== LOOKUP: NORMALIZATION & INSTANT LOCAL LECTURE VOCAB SEARCH ====================

export function normKey(s) {
  return String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
}

export function findInLectureVocab(picked, cleanTerm) {
  const target = normKey(cleanTerm);
  if (!target || !picked) return null;

  // 1. Job glossary/vocab
  const jobVocab = picked.job?.vocab;
  if (Array.isArray(jobVocab)) {
    for (const v of jobVocab) {
      const en = normKey(v?.en || v?.term || "");
      if (en && en === target && (v?.ar || v?.meaning)) {
        return {
          meaning: String(v.ar || v.meaning).trim(),
          note: String(v.note || v.hint || "").trim().slice(0, 120)
        };
      }
    }
  }

  // 2. Master Class Foundation Chain (supports new 4-field & legacy schemas)
  const mcFound = picked.job?.mcData?.plan?.foundation_chain;
  if (Array.isArray(mcFound)) {
    for (const r of mcFound) {
      if (normKey(r?.term_en) === target && (r?.meaning_ar || r?.term_ar || r?.in_body_ar)) {
        const direct = String(r.term_ar || r.meaning_ar || "").trim();
        const noteSrc = String(r.meaning_ar || r.in_body_ar || r.def_en || "").trim();
        return {
          meaning: direct.length > 48 ? direct.split(/[،.:؛]/)[0].trim().slice(0, 48) : direct,
          note: noteSrc && noteSrc !== direct ? noteSrc.slice(0, 110) : ""
        };
      }
    }
  }

  // 3. Master Class concepts bilingual pairs (exact match)
  const mcConcepts = picked.job?.mcData?.concepts;
  if (Array.isArray(mcConcepts)) {
    for (const c of mcConcepts) {
      const pairs = Array.isArray(c?.english_bilingual) ? c.english_bilingual : [];
      for (const p of pairs) {
        const en = normKey(p?.en || "");
        if (en && en === target && p?.ar) {
          const ar = String(p.ar).trim();
          return {
            meaning: ar.length > 52 ? ar.split(/[،.:؛]/)[0].trim().slice(0, 52) : ar,
            note: ar.length > 52 ? ar.slice(0, 115) : ""
          };
        }
      }
    }
  }

  // 4. Per-slide vocab / glossary
  const slides = picked.slides || [];
  for (const sl of slides) {
    const terms = sl?.terms || sl?.glossary || sl?.vocab || [];
    if (!Array.isArray(terms)) continue;
    for (const t of terms) {
      const en = normKey(t?.en || t?.term || "");
      if (en && en === target && (t?.ar || t?.meaning)) {
        return {
          meaning: String(t.ar || t.meaning).trim(),
          note: String(t.note || "").trim().slice(0, 120)
        };
      }
    }
  }
  return null;
}
