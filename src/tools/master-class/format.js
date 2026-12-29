// ==================== MASTER CLASS: ICONS, FORMATTING, PROSE & CONTEXT HELPERS ====================
import { el } from "../../core/dom-utils.js";
import { escapeHtml, bidiHtml } from "../../core/text-bidi.js";
import { appState } from "../../state.js";

export const SVG = {
  layers: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>`,
  bulb: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/></svg>`,
  arrowRight: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>`,
  arrowLeft: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>`,
  msg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`,
  note: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>`,
  check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
  zoomIn: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>`,
  close: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
  chevDown: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>`,
  bolt: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,
  pdf: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>`,
  sliders: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/></svg>`,
  mic: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>`,
  sparkles: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9L12 3z"/><path d="M19 16l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8.8-2z"/></svg>`
};

export function ico(name, cls = "mc-ico") {
  return el("span", { class: cls, "aria-hidden": "true", html: SVG[name] || "" });
}

function getGroupCount(total) {
  if (total <= 14) return Math.min(2, Math.max(1, total));
  if (total <= 24) return 3;
  if (total <= 38) return 4;
  return 5;
}

export function buildGroups(concepts) {
  const n = concepts.length;
  if (!n) return [];
  const gCount = getGroupCount(n);
  const base = Math.floor(n / gCount);
  const rem = n % gCount;
  const groups = [];
  let cursor = 0;
  for (let i = 0; i < gCount; i++) {
    const size = base + (i < rem ? 1 : 0);
    const items = concepts.slice(cursor, cursor + size).map((c, j) => ({ c, globalIdx: cursor + j }));
    const slides = items.flatMap(it => it.c.source_slides || []).map(Number).filter(Boolean);
    groups.push({
      title: `الجزء ${i + 1}`,
      items,
      minS: slides.length ? Math.min(...slides) : 1,
      maxS: slides.length ? Math.max(...slides) : 1
    });
    cursor += size;
  }
  return groups;
}

export function cleanDisplayText(s) {
  return String(s ?? "")
    .replace(/⬅️|⬅/g, "←")
    .replace(/➡️|➡/g, "→")
    .replace(/⬇️|⬇/g, "")
    .replace(/\bfamous distractor\b/gi, "إجابة مضللة مشهورة")
    .trim();
}

export function cleanPrintText(s) {
  return String(s ?? "")
    .replace(/⬅️|⬅/g, "←")
    .replace(/➡️|➡/g, "→")
    .replace(/⬇️|⬇/g, "")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/\bfamous distractor\b/gi, "إجابة مضللة مشهورة")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function formatMcProseHtml(raw) {
  const cleaned = cleanDisplayText(raw);
  const terms = [];
  const tok = cleaned.replace(/`([^`]+)`/g, (_, inner) => {
    const t = inner.trim();
    if (!t) return "";
    const id = terms.length;
    terms.push(`<bdi class="en-inline" dir="ltr" lang="en" data-speak="${escapeHtml(t)}">${escapeHtml(t)}</bdi>`);
    return `\uE000MT${id}\uE001`;
  }).replace(/`/g, "");
  const bolded = tok.replace(/\*\*([^*]+)\*\*/g, (_, inner) => `<strong>${inner}</strong>`);
  const html = bolded.split(/(<strong>|<\/strong>)/g).map(seg => {
    if (seg === "<strong>" || seg === "</strong>") return seg;
    return bidiHtml(seg).replace(/<bdi dir="ltr" lang="en">([^<]+)<\/bdi>/g, (_, en) => {
      const tr = en.trim();
      if (/^[A-Za-z][A-Za-z0-9\-\/\s]{1,42}$/.test(tr)) {
        return `<bdi class="en-inline" dir="ltr" lang="en" data-speak="${escapeHtml(tr)}">${escapeHtml(tr)}</bdi>`;
      }
      return `<bdi dir="ltr" lang="en">${escapeHtml(en)}</bdi>`;
    });
  }).join("");
  return html
    .replace(/\uE000MT(\d+)\uE001/g, (_, id) => terms[Number(id)] || "")
    .replace(/[\uE000\uE001]/g, "");
}

export function renderMcProseBlocks(rawText) {
  const wrap = el("div", { class: "ar-explain" });
  const lines = String(rawText || "").split(/\r?\n+/).map(l => l.trim()).filter(Boolean);
  if (!lines.length) return wrap;
  const bullets = [];
  const flush = () => {
    if (!bullets.length) return;
    const ul = el("ul", { class: "ar-explain-list" });
    bullets.forEach(b => ul.append(el("li", { html: formatMcProseHtml(b) })));
    wrap.append(ul);
    bullets.length = 0;
  };
  for (const line of lines) {
    if (/^[-*•]\s+/.test(line)) bullets.push(line.replace(/^[-*•]\s+/, ""));
    else { flush(); wrap.append(el("p", { html: formatMcProseHtml(line) })); }
  }
  flush();
  return wrap;
}

export function buildEnrichedAskContext(bookData, concept, activeSlideNum) {
  const allConcepts = bookData?.concepts || [];
  const outline = allConcepts.slice(0, 36).map(x => `S${(x.source_slides || [0])[0]}: ${x.title_ar || ""}`).join(" | ");
  const slides = appState.picked?.slides || [];
  const findSl = n => slides.find(s => Number(s.n) === Number(n));
  const curSl = findSl(activeSlideNum);
  const prevSl = activeSlideNum > 1 ? findSl(activeSlideNum - 1) : null;
  const nextSl = findSl(activeSlideNum + 1);
  const parts = [];
  if (outline) parts.push(`LECTURE OUTLINE (${bookData?.title || ""}): ${outline}`);
  if (prevSl?.text) parts.push(`PREVIOUS SLIDE (Slide ${prevSl.n}): ${prevSl.text.slice(0, 500)}`);
  if (curSl?.text) parts.push(`CURRENT SLIDE (Slide ${curSl.n}): ${curSl.text.slice(0, 700)}`);
  else if (concept?.intuition_ar) parts.push(`CURRENT CONCEPT: ${concept.intuition_ar.slice(0, 500)}`);
  if (nextSl?.text) parts.push(`NEXT SLIDE (Slide ${nextSl.n}): ${nextSl.text.slice(0, 500)}`);
  return parts.join("\n");
}
