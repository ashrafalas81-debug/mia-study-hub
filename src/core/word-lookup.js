// ==================== CORE: GLOBAL TAP-TO-TRANSLATE & SELECTION BAR (THIN ORCHESTRATOR) ====================
import { el } from "./dom-utils.js";
import { speakEn } from "./speech.js";
import { store } from "./storage.js";
import { hasApiAccess } from "./ai-client.js";
import { normKey, findInLectureVocab } from "./lookup/local-vocab.js";
import { fastContextLookup, prefetchTermBatch } from "./lookup/ai-lookup.js";
import { ico, getWordAtClickPoint, extractContextMeta, positionNear } from "./lookup/popover-dom.js";

const CACHE_KEY = "term_trans_v4";
const MAX_CACHE = 320;

export function initWordLookup({ getPicked, openInlineAsk }) {
  const memCache = new Map();
  const inFlight = new Map();
  let cacheLoaded = false, popEl = null, selBarEl = null, selTimer = null, activeLookupToken = 0;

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
      for (const [k, v] of keep) { memCache.set(k, v); obj[k] = v; }
      store.putCache(CACHE_KEY, obj).catch(() => {});
    } catch {}
  }

  const closePopover = () => { if (popEl) { popEl.remove(); popEl = null; } };
  const closeSelBar = () => { if (selBarEl) { selBarEl.remove(); selBarEl = null; } };

  async function prefetchTerms(rawList, lecTitle = "", contextSnippet = "") {
    await ensureCacheLoaded();
    return prefetchTermBatch({ rawList, lecTitle, contextSnippet, picked: getPicked?.() || null, memCache, persistCache });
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
      el("div", { class: "tp-loading" }, el("span", { class: "tp-spin" }), el("span", { text: "ترجمة…" }))
    );
    const noteEl = el("div", { class: "tp-note", hidden: true });
    const topRow = el("div", { class: "tp-top" },
      directEl,
      el("div", { class: "tp-head-btns" },
        el("button", { type: "button", class: "tp-ic-btn", title: "اسمع النطق", onclick: e => { e.stopPropagation(); speakEn(clean, e); } }, ico("vol")),
        el("button", { type: "button", class: "tp-ic-btn", title: "إغلاق", onclick: e => { e.stopPropagation(); closePopover(); } }, ico("x"))
      )
    );

    const metaKids = [el("span", { class: "tp-term", text: clean.length > 30 ? clean.slice(0, 30) + "…" : clean })];
    if (picked && typeof openInlineAsk === "function") {
      metaKids.push(el("button", {
        type: "button", class: "tp-more-link", text: "شرح أوسع ←",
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

    popEl = el("div", { class: "term-popover", role: "dialog", "aria-label": "ترجمة المصطلح" }, topRow, noteEl, el("div", { class: "tp-meta" }, ...metaKids));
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
      if (entry.note) { noteEl.textContent = entry.note; noteEl.hidden = false; }
      else noteEl.hidden = true;
      positionNear(popEl, anchorRect, 286, Math.min(180, popEl.offsetHeight || 86), true);
    };

    if (memCache.has(cacheKey)) { renderEntry(memCache.get(cacheKey)); return; }
    const localMatch = findInLectureVocab(picked, clean);
    if (localMatch) { memCache.set(cacheKey, localMatch); persistCache(); renderEntry(localMatch); return; }
    if (!hasApiAccess()) { renderEntry(null); return; }

    try {
      let pending = inFlight.get(cacheKey);
      if (!pending) {
        pending = fastContextLookup(clean, ctxMeta);
        inFlight.set(cacheKey, pending);
        pending.finally(() => inFlight.delete(cacheKey));
      }
      const entry = await pending;
      if (entry.meaning) { memCache.set(cacheKey, entry); persistCache(); }
      renderEntry(entry);
    } catch {
      if (popEl && myToken === activeLookupToken) {
        directEl.innerHTML = `<span class="tp-err">تعذّرت الترجمة الآن — حاول تاني.</span>`;
        noteEl.hidden = true;
      }
    }
  }

  document.addEventListener("click", e => {
    const t = e.target;
    if (!t || !t.closest) return;
    const termEl = t.closest("bdi.en-inline, code.med-term, bdi[lang='en'], .tm-term-en, .mc-fterm-en");
    if (popEl && !t.closest(".term-popover") && !termEl) closePopover();
    if (t.closest(".term-popover, .sel-float-bar, button, input, textarea, select, a, .spk-btn")) return;
    const sel = window.getSelection?.();
    if (sel && !sel.isCollapsed) return;

    if (termEl) {
      const raw = (termEl.getAttribute("data-speak") || termEl.textContent || "").trim();
      if (!raw || !/[A-Za-z]/.test(raw)) return;
      e.preventDefault(); e.stopPropagation();
      showTermPopover(raw, extractContextMeta(termEl, getPicked?.() || null), termEl.getBoundingClientRect());
      return;
    }

    const enBox = t.closest(".slide-en-box, .mc-steps-box, .tm-line-en, .ask-slide-txt");
    if (enBox) {
      const hit = getWordAtClickPoint(e);
      if (hit?.word) showTermPopover(hit.word, extractContextMeta(enBox, getPicked?.() || null), hit.rect);
    }
  }, true);

  function handleSelectionChange() {
    const sel = window.getSelection?.();
    if (!sel || sel.isCollapsed) { closeSelBar(); return; }
    const txt = sel.toString().replace(/\s+/g, " ").trim();
    if (txt.length < 2 || txt.length > 220) { closeSelBar(); return; }
    const anchorNode = sel.anchorNode;
    const hostEl = anchorNode?.nodeType === 3 ? anchorNode.parentElement : anchorNode;
    if (!hostEl || hostEl.closest(".term-popover, .sel-float-bar, input, textarea, select, .modal-bg, #settings-panel") || !hostEl.closest("main, #mc-fs-deck, #inline-ask-drawer")) {
      closeSelBar(); return;
    }
    let rect = null;
    try { rect = sel.getRangeAt(0).getBoundingClientRect(); } catch {}
    if (!rect || (rect.width === 0 && rect.height === 0)) return;

    const picked = getPicked?.() || null;
    const ctxMeta = extractContextMeta(hostEl, picked);
    closeSelBar();
    const btns = [el("button", {
      type: "button", class: "sel-btn pri", onmousedown: e => e.preventDefault(),
      onclick: () => { window.getSelection?.()?.removeAllRanges(); showTermPopover(txt, ctxMeta, rect); }
    }, ico("tr"), el("span", { text: "ترجمة سريعة" }))];

    if (picked && typeof openInlineAsk === "function") {
      btns.push(el("button", {
        type: "button", class: "sel-btn", onmousedown: e => e.preventDefault(),
        onclick: () => {
          window.getSelection?.()?.removeAllRanges();
          closeSelBar();
          openInlineAsk({
            slideNum: ctxMeta.slideNum || 1, conceptTitle: txt.slice(0, 48), contextSnippet: ctxMeta.snippet || "",
            prefill: `اشرحلي السطر ده باختصار واضح: "${txt}"`, autoSend: true
          });
        }
      }, ico("msg"), el("span", { text: "اسأل دكتورك" })));
    }

    selBarEl = el("div", { class: "sel-float-bar" }, ...btns);
    document.body.appendChild(selBarEl);
    positionNear(selBarEl, rect, btns.length > 1 ? 250 : 140, 46, true);
  }

  document.addEventListener("selectionchange", () => { clearTimeout(selTimer); selTimer = setTimeout(handleSelectionChange, 240); });
  document.addEventListener("keydown", e => { if (e.key === "Escape") { closePopover(); closeSelBar(); } });

  const api = { showTermPopover, closePopover, closeSelBar, prefetchTerms };
  if (typeof window !== "undefined") window.__miaPrefetchTerms = prefetchTerms;
  return api;
}
