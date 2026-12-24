// ==================== CORE: GLOBAL INSTANT TAP-TO-TRANSLATE & SELECTION POPOVER ====================
import { el } from "./dom-utils.js";
import { escapeHtml } from "./text-bidi.js";
import { speakEn } from "./speech.js";
import { store } from "./storage.js";
import { PROVIDERS, parseJsonLoose, hasApiAccess } from "./ai-client.js";

const CACHE_KEY = "term_trans_v1";
const MAX_CACHE = 300;

const ICONS = {
  vol: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`,
  x: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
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

  const jobVocab = picked.job?.vocab;
  if (Array.isArray(jobVocab)) {
    for (const v of jobVocab) {
      const en = normKey(v?.en || v?.term || "");
      if (en && en === target && (v?.ar || v?.meaning)) {
        return { meaning: String(v.ar || v.meaning).trim(), note: String(v.note || v.hint || "").trim() };
      }
    }
  }

  const mcFound = picked.job?.mcData?.plan?.foundation_chain;
  if (Array.isArray(mcFound)) {
    for (const r of mcFound) {
      if (normKey(r?.term_en) === target && (r?.term_ar || r?.in_body_ar)) {
        return {
          meaning: String(r.term_ar || "").trim() || cleanTerm,
          note: String(r.in_body_ar || "").trim().slice(0, 90)
        };
      }
    }
  }

  const slides = picked.slides || [];
  for (const sl of slides) {
    const terms = sl?.terms || sl?.glossary || sl?.vocab || [];
    if (!Array.isArray(terms)) continue;
    for (const t of terms) {
      const en = normKey(t?.en || t?.term || "");
      if (en && en === target && (t?.ar || t?.meaning)) {
        return { meaning: String(t.ar || t.meaning).trim(), note: String(t.note || "").trim() };
      }
    }
  }
  return null;
}

function extractContextMeta(targetEl, picked) {
  const slideHost = targetEl?.closest?.("[data-slide]") || null;
  const slideNum = Number(slideHost?.dataset?.slide || 0) || 1;
  const lecTitle = picked?.title || picked?.job?.title || "";
  const container = targetEl?.closest?.(".ccard, .tm-reader-card, .zt-node, .q, .ask-bubble-bot, .mc-lesson-card, article, section") || null;
  const snippet = (container?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 260);
  return { slideNum, lecTitle, snippet };
}

export function initWordLookup({ getPicked, openInlineAsk }) {
  const memCache = new Map();
  let cacheLoaded = false;
  let popEl = null;
  let selBarEl = null;
  let selTimer = null;
  let activeLookupToken = 0;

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

  function positionNear(node, anchorRect, widthPx, estHeight = 148, preferAbove = true) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = Math.min(widthPx, vw - 24);
    node.style.width = `${w}px`;

    let left = anchorRect ? (anchorRect.left + anchorRect.width / 2 - w / 2) : (vw - w) / 2;
    left = Math.max(12, Math.min(vw - w - 12, left));

    let top;
    if (anchorRect) {
      if (preferAbove && anchorRect.top - estHeight - 10 >= 12) {
        top = anchorRect.top - estHeight - 10;
      } else if (anchorRect.bottom + estHeight + 10 <= vh - 12) {
        top = anchorRect.bottom + 10;
      } else {
        top = Math.max(12, Math.min(vh - estHeight - 12, anchorRect.top - estHeight - 10));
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
    const clean = String(rawText || "").replace(/\s+/g, " ").trim().slice(0, 200);
    if (!clean || !/[A-Za-z]/.test(clean)) return;

    await ensureCacheLoaded();
    const picked = getPicked?.() || null;
    const cacheKey = `${normKey(clean)}::${normKey(ctxMeta?.lecTitle || "")}`;
    const myToken = ++activeLookupToken;

    const headTitle = el("b", { class: "tp-term", dir: "ltr", text: clean.length > 44 ? clean.slice(0, 44) + "…" : clean });
    const bodyEl = el("div", { class: "tp-body" },
      el("div", { class: "tp-loading" },
        el("span", { class: "tp-spin" }),
        el("span", { text: "جاري الترجمة…" })
      )
    );

    const headEl = el("div", { class: "tp-head" },
      headTitle,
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

    const kids = [headEl, bodyEl];
    if (picked && typeof openInlineAsk === "function") {
      kids.push(el("div", { class: "tp-foot" },
        el("button", {
          type: "button", class: "tp-ask-btn",
          onclick: () => {
            closePopover();
            openInlineAsk({
              slideNum: ctxMeta?.slideNum || 1,
              conceptTitle: clean,
              contextSnippet: ctxMeta?.snippet || "",
              prefill: `ممكن تشرحلي «${clean}» ببساطة في سياق المحاضرة وبمثال قصير؟`,
              autoSend: true
            });
          }
        }, ico("msg"), el("span", { text: "اسأل دكتورك بالتفصيل" }))
      ));
    }

    popEl = el("div", { class: "term-popover", role: "dialog", "aria-label": "ترجمة المصطلح" }, ...kids);
    document.body.appendChild(popEl);
    positionNear(popEl, anchorRect, 320, 145, true);

    const renderEntry = entry => {
      if (!popEl || myToken !== activeLookupToken) return;
      bodyEl.innerHTML = "";
      if (!entry?.meaning) {
        bodyEl.append(el("div", { class: "tp-err", text: "تعذّر العثور على ترجمة — حاول مرة تانية." }));
        return;
      }
      bodyEl.append(el("div", { class: "tp-direct", text: entry.meaning }));
      if (entry.note) bodyEl.append(el("div", { class: "tp-note", text: entry.note }));
      // Re-clamp height smoothly after content loads
      positionNear(popEl, anchorRect, 320, Math.min(220, popEl.offsetHeight || 145), true);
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

    // 3. Ultra-fast AI lookup via gemini-3.5-flash-lite (~0.7s)
    if (!hasApiAccess()) {
      renderEntry(null);
      return;
    }

    try {
      const prompt = `Give the direct Arabic medical/academic meaning of the English term/phrase below, PLUS one ultra-short Egyptian Arabic line (max 12 words) explaining it in the lecture context.
Example for "Anterior": {"meaning":"الجزء الأمامي","note":"الاتجاه اللي ناحية قدام في الجسم أو التركيب."}
Return strict JSON ONLY: {"meaning":"المعنى العربي المباشر (1 إلى 4 كلمات)","note":"توضيح مصري قصير جداً في سطر واحد"}
TERM: "${clean}"
${ctxMeta?.lecTitle ? `LECTURE: ${ctxMeta.lecTitle}` : ""}
${ctxMeta?.snippet ? `CONTEXT: ${ctxMeta.snippet}` : ""}`;

      const res = await PROVIDERS.openrouter.generate({
        model: "google/gemini-3.5-flash-lite",
        fallbacks: ["google/gemini-3.5-flash-lite", "google/gemini-3.8-flash"],
        costCat: "ask",
        system: "Return strict JSON only.",
        text: prompt,
        maxTokens: 140,
        temperature: 0.15,
        reasoningEffort: "minimal",
        timeoutMs: 14000
      });

      const parsed = parseJsonLoose(res.text);
      const entry = {
        meaning: String(parsed?.meaning || "").trim().slice(0, 80),
        note: String(parsed?.note || "").trim().slice(0, 140)
      };
      if (entry.meaning) {
        memCache.set(cacheKey, entry);
        persistCache();
      }
      renderEntry(entry);
    } catch {
      if (popEl && myToken === activeLookupToken) {
        bodyEl.innerHTML = `<div class="tp-err">تعذّرت الترجمة الآن — تأكد من الاتصال وحاول تاني.</div>`;
      }
    }
  }

  // Single-Tap listener in capture phase so ALL 5 tools behave consistently
  document.addEventListener("click", e => {
    const t = e.target;
    if (!t || !t.closest) return;

    if (popEl && !t.closest(".term-popover") && !t.closest("bdi.en-inline, code.med-term, bdi[lang='en'], .tm-term-en, .mc-fterm-en")) {
      closePopover();
    }

    if (t.closest(".term-popover, .sel-float-bar, button, input, textarea, select, a, .spk-btn")) return;

    const termEl = t.closest("bdi.en-inline, code.med-term, bdi[lang='en'], .tm-term-en, .mc-fterm-en");
    if (!termEl) return;

    const sel = window.getSelection?.();
    if (sel && !sel.isCollapsed) return;

    const raw = (termEl.getAttribute("data-speak") || termEl.textContent || "").trim();
    if (!raw || !/[A-Za-z]/.test(raw)) return;

    e.preventDefault();
    e.stopPropagation();

    const picked = getPicked?.() || null;
    const ctxMeta = extractContextMeta(termEl, picked);
    showTermPopover(raw, ctxMeta, termEl.getBoundingClientRect());
  }, true);

  // Selection Floating Bar (any text inside main or #mc-fs-deck)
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
            prefill: `اشرحلي السطر ده ببساطة في سياق المحاضرة: "${txt}"`,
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

  return { showTermPopover, closePopover, closeSelBar };
}
