// ==================== CORE: GLOBAL INSTANT TAP-TO-TRANSLATE & SELECTION POPOVER ====================
import { el } from "./dom-utils.js";
import { speakEn } from "./speech.js";
import { store } from "./storage.js";
import { parseJsonLoose, hasApiAccess, apiUrl, buildAuthHeaders } from "./ai-client.js";
import { recordUsageCost } from "./cost-ledger.js";

const CACHE_KEY = "term_trans_v3";
const MAX_CACHE = 320;

const ICONS = {
  vol: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`,
  x: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
  msg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`,
  tr: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="m22 22-5-10-5 10"/><path d="M14 18h6"/></svg>`
};

function ico(name) {
  return el("span", { class: "tp-ico", "aria-hidden": "true", html: ICONS[name] || "" });
}

function normKey(s) {
  return String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
}

function findInLectureVocab(picked, cleanTerm) {
  const target = normKey(cleanTerm);
  if (!target || !picked) return null;

  // 1. Job glossary/vocab
  const jobVocab = picked.job?.vocab;
  if (Array.isArray(jobVocab)) {
    for (const v of jobVocab) {
      const en = normKey(v?.en || v?.term || "");
      if (en && en === target && (v?.ar || v?.meaning)) {
        return { meaning: String(v.ar || v.meaning).trim(), note: String(v.note || v.hint || "").trim().slice(0, 120) };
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
        return { meaning: String(t.ar || t.meaning).trim(), note: String(t.note || "").trim().slice(0, 120) };
      }
    }
  }
  return null;
}

function getWordAtClickPoint(e) {
  let node = null, offset = 0;
  if (document.caretRangeFromPoint) {
    const r = document.caretRangeFromPoint(e.clientX, e.clientY);
    if (!r) return null;
    node = r.startContainer;
    offset = r.startOffset;
  } else if (document.caretPositionFromPoint) {
    const p = document.caretPositionFromPoint(e.clientX, e.clientY);
    if (!p) return null;
    node = p.offsetNode;
    offset = p.offset;
  } else {
    return null;
  }
  if (!node || node.nodeType !== 3) return null;
  const txt = node.textContent || "";
  if (!txt || offset < 0 || offset > txt.length) return null;

  let start = offset, end = offset;
  const isWordChar = ch => /[A-Za-z0-9'\-]/.test(ch);
  if (start > 0 && !isWordChar(txt[start]) && isWordChar(txt[start - 1])) start--;
  while (start > 0 && isWordChar(txt[start - 1])) start--;
  while (end < txt.length && isWordChar(txt[end])) end++;
  const word = txt.slice(start, end).replace(/^['\-]+|['\-]+$/g, "");
  if (word.length < 2 || !/[A-Za-z]{2}/.test(word)) return null;

  try {
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, end);
    const rect = range.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) return null;
    return { word, rect };
  } catch {
    return null;
  }
}

function extractContextMeta(targetEl, picked) {
  const slideHost = targetEl?.closest?.("[data-slide]") || null;
  const slideNum = Number(slideHost?.dataset?.slide || 0) || 1;
  const lecTitle = picked?.title || picked?.job?.title || "";
  const container = targetEl?.closest?.(".ccard, .tm-reader-card, .zt-node, .q, .ask-bubble-bot, .mc-lesson-card, article, section") || null;
  const snippet = (container?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 220);
  return { slideNum, lecTitle, snippet };
}

export function initWordLookup({ getPicked, openInlineAsk }) {
  const memCache = new Map();
  const inFlight = new Map();
  let cacheLoaded = false;
  let popEl = null;
  let selBarEl = null;
  let selTimer = null;
  let activeLookupToken = 0;

  async function fastContextLookup(clean, ctxMeta) {
    const t0 = Date.now();
    const ctxLine = ctxMeta?.snippet
      ? `CONTEXT: ${ctxMeta.lecTitle ? ctxMeta.lecTitle.slice(0, 60) + " — " : ""}${ctxMeta.snippet.slice(0, 220)}`
      : (ctxMeta?.lecTitle ? `LECTURE: ${ctxMeta.lecTitle.slice(0, 80)}` : "");
    const prompt = `Give the EXACT, direct Arabic medical/academic meaning of the term/phrase below, PLUS one ultra-short Egyptian Arabic clarification (max 14 words) tied to the lecture context.
Example for "Healing": {"meaning":"الاستشفاء / التئام الجروح","note":"عملية تعويض الأنسجة التالفة بعد الإصابة."}
Example for "Insertion": {"meaning":"نقطة الارتكاز","note":"المكان اللي بتمسك فيه العضلة وبيتحرك وقت الانقباض."}
Return JSON ONLY: {"meaning":"المعنى العربي المباشر الصحيح (1 إلى 4 كلمات)","note":"توضيح مصري طبيعي ومفهوم في سطر واحد"}
TERM: "${clean}"
${ctxLine}`;

    const parseFirstJson = raw => {
      const s = String(raw || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
      try { return JSON.parse(s); } catch {}
      const start = s.indexOf("{");
      if (start >= 0) {
        let depth = 0, inStr = false, esc = false;
        for (let i = start; i < s.length; i++) {
          const ch = s[i];
          if (esc) { esc = false; continue; }
          if (ch === "\\" && inStr) { esc = true; continue; }
          if (ch === '"') { inStr = !inStr; continue; }
          if (!inStr) {
            if (ch === "{") depth++;
            else if (ch === "}") {
              depth--;
              if (depth === 0) {
                try { return JSON.parse(s.slice(start, i + 1)); } catch { break; }
              }
            }
          }
        }
      }
      return parseJsonLoose(s);
    };

    const runModel = async modelId => {
      const res = await fetch(apiUrl("/chat/completions"), {
        method: "POST",
        headers: buildAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          model: modelId,
          temperature: 0.1,
          max_tokens: 180,
          messages: [
            { role: "system", content: "You are a precise Egyptian medical dictionary & tutor. Return ONE valid JSON object only, with no markdown and no extra text after the closing brace." },
            { role: "user", content: prompt }
          ]
        })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const u = data?.usage || {};
      recordUsageCost({
        cat: "ask",
        model: data?.model || modelId,
        input: u.prompt_tokens || 0,
        output: u.completion_tokens || 0,
        cost: Number(u.cost || 0),
        ms: Date.now() - t0
      });
      const parsed = parseFirstJson(data?.choices?.[0]?.message?.content || "");
      const meaning = String(parsed?.meaning || "").trim().slice(0, 72);
      const note = String(parsed?.note || "").trim().slice(0, 140);
      if (!meaning) throw new Error("empty_meaning");
      return { meaning, note };
    };

    try {
      return await runModel("google/gemini-2.5-flash-lite");
    } catch {
      return await runModel("google/gemini-3.8-flash");
    }
  }

  async function prefetchTerms(rawList, lecTitle = "", contextSnippet = "") {
    if (!hasApiAccess() || !Array.isArray(rawList) || !rawList.length) return;
    await ensureCacheLoaded();
    const picked = getPicked?.() || null;
    const lec = lecTitle || picked?.title || picked?.job?.title || "";
    const missing = [];
    const seen = new Set();
    for (const r of rawList) {
      const clean = String(r || "").replace(/\s+/g, " ").trim();
      if (!clean || clean.length < 2 || clean.length > 48 || !/[A-Za-z]/.test(clean)) continue;
      const nk = normKey(clean);
      if (seen.has(nk)) continue;
      seen.add(nk);
      const ck = `${nk}::${normKey(lec)}`;
      if (memCache.has(ck)) continue;
      const localMatch = findInLectureVocab(picked, clean);
      if (localMatch) { memCache.set(ck, localMatch); continue; }
      missing.push(clean);
      if (missing.length >= 14) break;
    }
    if (!missing.length) return;

    try {
      const res = await fetch(apiUrl("/chat/completions"), {
        method: "POST",
        headers: buildAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          model: "google/gemini-2.5-flash-lite",
          temperature: 0.1,
          max_tokens: Math.min(1100, 85 * missing.length),
          response_format: { type: "json_object" },
          messages: [
            {
              role: "system",
              content: "You are a precise Egyptian medical dictionary & tutor. Return strictly valid JSON mapping each exact English term to {\"meaning\":\"المعنى العربي الدقيق (1-4 كلمات)\",\"note\":\"توضيح مصري قصير جداً في سطر واحد مرتبط بالسياق\"}."
            },
            {
              role: "user",
              content: `${lec ? `LECTURE: ${lec.slice(0, 70)}\n` : ""}${contextSnippet ? `SLIDE CONTEXT: ${contextSnippet.slice(0, 240)}\n` : ""}TERMS: ${JSON.stringify(missing)}`
            }
          ]
        })
      });
      if (!res.ok) return;
      const data = await res.json();
      const parsed = parseJsonLoose(data?.choices?.[0]?.message?.content || "");
      let added = 0;
      for (const [k, v] of Object.entries(parsed || {})) {
        let m = "", n = "";
        if (v && typeof v === "object") {
          m = String(v.meaning || "").trim();
          n = String(v.note || "").trim();
        } else if (typeof v === "string") {
          const parts = v.split("|").map(s => s.trim());
          m = parts[0] || "";
          n = parts[1] || "";
        }
        if (!m) continue;
        const ck = `${normKey(k)}::${normKey(lec)}`;
        memCache.set(ck, { meaning: m.slice(0, 72), note: n.slice(0, 140) });
        added++;
      }
      if (added) persistCache();
    } catch {}
  }

  async function ensureCacheLoaded() {
    if (cacheLoaded) return;
    cacheLoaded = true;
    try {
      const saved = await store.getCache(CACHE_KEY);
      if (saved && typeof saved === "object") {
        for (const [k, v] of Object.entries(saved)) memCache.set(k, v);
      }
    } catch {}
  }

  function persistCache() {
    try {
      const obj = {};
      const entries = [...memCache.entries()];
      const keep = entries.length > MAX_CACHE ? entries.slice(entries.length - MAX_CACHE) : entries;
      memCache.clear();
      for (const [k, v] of keep) {
        memCache.set(k, v);
        obj[k] = v;
      }
      store.putCache(CACHE_KEY, obj).catch(() => {});
    } catch {}
  }

  function closePopover() {
    if (popEl) { popEl.remove(); popEl = null; }
  }

  function closeSelBar() {
    if (selBarEl) { selBarEl.remove(); selBarEl = null; }
  }

  function positionNear(node, anchorRect, widthPx, estHeight = 86, preferAbove = true) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = Math.min(widthPx, vw - 24);
    node.style.maxWidth = `${w}px`;
    const actualW = Math.min(w, node.offsetWidth || w);

    let left = anchorRect ? (anchorRect.left + anchorRect.width / 2 - actualW / 2) : (vw - actualW) / 2;
    left = Math.max(12, Math.min(vw - actualW - 12, left));

    let top;
    if (anchorRect) {
      if (preferAbove && anchorRect.top - estHeight - 8 >= 10) {
        top = anchorRect.top - estHeight - 8;
      } else if (anchorRect.bottom + estHeight + 8 <= vh - 10) {
        top = anchorRect.bottom + 8;
      } else {
        top = Math.max(10, Math.min(vh - estHeight - 10, anchorRect.top - estHeight - 8));
      }
    } else {
      top = Math.max(16, Math.round(vh * 0.22));
    }

    node.style.left = `${Math.round(left)}px`;
    node.style.top = `${Math.round(top)}px`;
  }

  async function showTermPopover(rawText, ctxMeta, anchorRect) {
    closeSelBar();
    closePopover();
    const clean = String(rawText || "").replace(/\s+/g, " ").trim().slice(0, 180);
    if (!clean || !/[A-Za-z]/.test(clean)) return;

    await ensureCacheLoaded();
    const picked = getPicked?.() || null;
    const cacheKey = `${normKey(clean)}::${normKey(ctxMeta?.lecTitle || "")}`;
    const myToken = ++activeLookupToken;

    const directEl = el("div", { class: "tp-direct" },
      el("div", { class: "tp-loading" },
        el("span", { class: "tp-spin" }),
        el("span", { text: "ترجمة…" })
      )
    );
    const noteEl = el("div", { class: "tp-note", hidden: true });

    const topRow = el("div", { class: "tp-top" },
      directEl,
      el("div", { class: "tp-head-btns" },
        el("button", {
          type: "button", class: "tp-ic-btn", title: "اسمع النطق",
          onclick: e => { e.stopPropagation(); speakEn(clean, e); }
        }, ico("vol")),
        el("button", {
          type: "button", class: "tp-ic-btn", title: "إغلاق",
          onclick: e => { e.stopPropagation(); closePopover(); }
        }, ico("x"))
      )
    );

    const metaKids = [
      el("span", { class: "tp-term", text: clean.length > 30 ? clean.slice(0, 30) + "…" : clean })
    ];
    if (picked && typeof openInlineAsk === "function") {
      metaKids.push(el("button", {
        type: "button", class: "tp-more-link",
        text: "شرح أوسع ←",
        onclick: e => {
          e.stopPropagation();
          closePopover();
          openInlineAsk({
            slideNum: ctxMeta?.slideNum || 1,
            conceptTitle: clean,
            contextSnippet: ctxMeta?.snippet || "",
            prefill: `اشرحلي «${clean}» باختصار واضح في سياق السلايد وبمثال مباشر.`,
            autoSend: true
          });
        }
      }));
    }
    const metaRow = el("div", { class: "tp-meta" }, ...metaKids);

    popEl = el("div", { class: "term-popover", role: "dialog", "aria-label": "ترجمة المصطلح" }, topRow, noteEl, metaRow);
    document.body.appendChild(popEl);
    positionNear(popEl, anchorRect, 280, 82, true);

    const renderEntry = entry => {
      if (!popEl || myToken !== activeLookupToken) return;
      directEl.innerHTML = "";
      if (!entry?.meaning) {
        directEl.append(el("span", { class: "tp-err", text: "تعذّرت الترجمة — حاول تاني." }));
        noteEl.hidden = true;
        return;
      }
      directEl.textContent = entry.meaning;
      if (entry.note) {
        noteEl.textContent = entry.note;
        noteEl.hidden = false;
      } else {
        noteEl.hidden = true;
      }
      positionNear(popEl, anchorRect, 286, Math.min(180, popEl.offsetHeight || 86), true);
    };

    // 1. Instant local cache hit (0ms)
    if (memCache.has(cacheKey)) {
      renderEntry(memCache.get(cacheKey));
      return;
    }

    // 2. Instant lecture glossary/vocab hit (0ms, free!)
    const localMatch = findInLectureVocab(picked, clean);
    if (localMatch) {
      memCache.set(cacheKey, localMatch);
      persistCache();
      renderEntry(localMatch);
      return;
    }

    // 3. Ultra-fast lean plain-text lookup via Google Direct gemini-3.5-flash-lite (deduplicated)
    if (!hasApiAccess()) {
      renderEntry(null);
      return;
    }

    try {
      let pending = inFlight.get(cacheKey);
      if (!pending) {
        pending = fastContextLookup(clean, ctxMeta);
        inFlight.set(cacheKey, pending);
        pending.finally(() => inFlight.delete(cacheKey));
      }
      const entry = await pending;
      if (entry.meaning) {
        memCache.set(cacheKey, entry);
        persistCache();
      }
      renderEntry(entry);
    } catch {
      if (popEl && myToken === activeLookupToken) {
        directEl.innerHTML = `<span class="tp-err">تعذّرت الترجمة الآن — حاول تاني.</span>`;
        noteEl.hidden = true;
      }
    }
  }

  // Single-Tap listener in capture phase across all 5 tools
  document.addEventListener("click", e => {
    const t = e.target;
    if (!t || !t.closest) return;

    const termEl = t.closest("bdi.en-inline, code.med-term, bdi[lang='en'], .tm-term-en, .mc-fterm-en");
    if (popEl && !t.closest(".term-popover") && !termEl) {
      closePopover();
    }

    if (t.closest(".term-popover, .sel-float-bar, button, input, textarea, select, a, .spk-btn")) return;

    const sel = window.getSelection?.();
    if (sel && !sel.isCollapsed) return;

    if (termEl) {
      const raw = (termEl.getAttribute("data-speak") || termEl.textContent || "").trim();
      if (!raw || !/[A-Za-z]/.test(raw)) return;
      e.preventDefault();
      e.stopPropagation();
      const picked = getPicked?.() || null;
      const ctxMeta = extractContextMeta(termEl, picked);
      showTermPopover(raw, ctxMeta, termEl.getBoundingClientRect());
      return;
    }

    // Plain-English word tap inside Slide Core Points, Translate Me EN lines, or Ask slide text
    const enBox = t.closest(".slide-en-box, .mc-steps-box, .tm-line-en, .ask-slide-txt");
    if (enBox) {
      const hit = getWordAtClickPoint(e);
      if (hit?.word) {
        const picked = getPicked?.() || null;
        const ctxMeta = extractContextMeta(enBox, picked);
        showTermPopover(hit.word, ctxMeta, hit.rect);
      }
    }
  }, true);

  // Selection Floating Bar (any text inside main, #mc-fs-deck, or #inline-ask-drawer)
  function handleSelectionChange() {
    const sel = window.getSelection?.();
    if (!sel || sel.isCollapsed) { closeSelBar(); return; }
    const txt = sel.toString().replace(/\s+/g, " ").trim();
    if (txt.length < 2 || txt.length > 220) { closeSelBar(); return; }

    const anchorNode = sel.anchorNode;
    const hostEl = anchorNode?.nodeType === 3 ? anchorNode.parentElement : anchorNode;
    if (!hostEl) { closeSelBar(); return; }
    if (hostEl.closest(".term-popover, .sel-float-bar, input, textarea, select, .modal-bg, #settings-panel")) {
      closeSelBar();
      return;
    }
    if (!hostEl.closest("main, #mc-fs-deck, #inline-ask-drawer")) {
      closeSelBar();
      return;
    }

    let rect = null;
    try { rect = sel.getRangeAt(0).getBoundingClientRect(); } catch {}
    if (!rect || (rect.width === 0 && rect.height === 0)) return;

    const picked = getPicked?.() || null;
    const ctxMeta = extractContextMeta(hostEl, picked);

    closeSelBar();
    const btns = [
      el("button", {
        type: "button", class: "sel-btn pri",
        onmousedown: e => e.preventDefault(),
        onclick: () => {
          window.getSelection?.()?.removeAllRanges();
          showTermPopover(txt, ctxMeta, rect);
        }
      }, ico("tr"), el("span", { text: "ترجمة سريعة" }))
    ];

    if (picked && typeof openInlineAsk === "function") {
      btns.push(el("button", {
        type: "button", class: "sel-btn",
        onmousedown: e => e.preventDefault(),
        onclick: () => {
          window.getSelection?.()?.removeAllRanges();
          closeSelBar();
          openInlineAsk({
            slideNum: ctxMeta.slideNum || 1,
            conceptTitle: txt.slice(0, 48),
            contextSnippet: ctxMeta.snippet || "",
            prefill: `اشرحلي السطر ده باختصار واضح: "${txt}"`,
            autoSend: true
          });
        }
      }, ico("msg"), el("span", { text: "اسأل دكتورك" })));
    }

    selBarEl = el("div", { class: "sel-float-bar" }, ...btns);
    document.body.appendChild(selBarEl);
    positionNear(selBarEl, rect, btns.length > 1 ? 250 : 140, 46, true);
  }

  document.addEventListener("selectionchange", () => {
    clearTimeout(selTimer);
    selTimer = setTimeout(handleSelectionChange, 240);
  });

  document.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      closePopover();
      closeSelBar();
    }
  });

  const api = { showTermPopover, closePopover, closeSelBar, prefetchTerms };
  if (typeof window !== "undefined") window.__miaPrefetchTerms = prefetchTerms;
  return api;
}
