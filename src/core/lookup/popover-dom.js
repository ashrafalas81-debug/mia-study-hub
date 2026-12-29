// ==================== LOOKUP: POPOVER ICONS, HIT-TESTING & VIEWPORT POSITIONING ====================
import { el } from "../dom-utils.js";

const ICONS = {
  vol: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`,
  x: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
  msg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`,
  tr: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="m22 22-5-10-5 10"/><path d="M14 18h6"/></svg>`
};

export function ico(name) {
  return el("span", { class: "tp-ico", "aria-hidden": "true", html: ICONS[name] || "" });
}

export function getWordAtClickPoint(e) {
  let node = null, offset = 0;
  if (document.caretRangeFromPoint) {
    const r = document.caretRangeFromPoint(e.clientX, e.clientY);
    if (!r) return null;
    node = r.startContainer; offset = r.startOffset;
  } else if (document.caretPositionFromPoint) {
    const p = document.caretPositionFromPoint(e.clientX, e.clientY);
    if (!p) return null;
    node = p.offsetNode; offset = p.offset;
  } else return null;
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
    range.setStart(node, start); range.setEnd(node, end);
    const rect = range.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) return null;
    return { word, rect };
  } catch { return null; }
}

export function extractContextMeta(targetEl, picked) {
  const slideHost = targetEl?.closest?.("[data-slide]") || null;
  const slideNum = Number(slideHost?.dataset?.slide || 0) || 1;
  const lecTitle = picked?.title || picked?.job?.title || "";
  const container = targetEl?.closest?.(".ccard, .tm-reader-card, .zt-node, .q, .ask-bubble-bot, .mc-lesson-card, article, section") || null;
  const snippet = (container?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 220);
  return { slideNum, lecTitle, snippet };
}

export function positionNear(node, anchorRect, widthPx, estHeight = 86, preferAbove = true) {
  const vw = window.innerWidth, vh = window.innerHeight;
  const w = Math.min(widthPx, vw - 24);
  node.style.maxWidth = `${w}px`;
  const actualW = Math.min(w, node.offsetWidth || w);

  let left = anchorRect ? (anchorRect.left + anchorRect.width / 2 - actualW / 2) : (vw - actualW) / 2;
  left = Math.max(12, Math.min(vw - actualW - 12, left));

  let top;
  if (anchorRect) {
    if (preferAbove && anchorRect.top - estHeight - 8 >= 10) top = anchorRect.top - estHeight - 8;
    else if (anchorRect.bottom + estHeight + 8 <= vh - 10) top = anchorRect.bottom + 8;
    else top = Math.max(10, Math.min(vh - estHeight - 10, anchorRect.top - estHeight - 8));
  } else top = Math.max(16, Math.round(vh * 0.22));

  node.style.left = `${Math.round(left)}px`;
  node.style.top = `${Math.round(top)}px`;
}
