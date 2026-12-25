// ==================== CORE: BIDI HTML, MARKDOWN, JSON PARSING & SHUFFLE ====================
import { hasAr } from "./dom-utils.js";

export function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

export function decodeXmlEntities(s) {
  return String(s ?? "")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

export function bidiHtml(text) {
  // Normalize glued Arabic conjunction "و" directly before English/math/med-term tokens
  const raw = String(text ?? "").replace(/(^|[\s،؛:(])و(?=[A-Za-z\uE000]|\([A-Za-z0-9])/g, "$1و ");
  // Group 1: internal placeholders (must pass through untouched, NEVER wrapped in <bdi>)
  // Group 2: English phrases, balanced parentheticals, intervals [a, x], equations (x + a) / 2, N = 20, 17/20 = 0.85
  const rx = /(\uE000[A-Z]{1,4}\d+\uE001|@@MIASLIDE_\d+@@)|(\([A-Za-z0-9][A-Za-z0-9\-\/\+\*×÷=<>≤≥&,\.\:\s%\^]{0,60}[A-Za-z0-9%]\)(?:\s*[\/\*×÷=+\-]\s*(?:\([A-Za-z0-9\s\+\-\*\/\.]+\)|[A-Za-z0-9\.]+))?|\[[A-Za-z0-9][A-Za-z0-9\-\/\+\*×÷=<>≤≥&,\.\:\s%\^]{0,45}[A-Za-z0-9%]\]|[A-Za-z][A-Za-z0-9\-\/\+\*×÷=<>≤≥&\.\:\s%,]{0,55}(?:\([A-Za-z0-9][A-Za-z0-9\-\/\+\*×÷=<>≤≥&,\.\:\s%\^]{0,40}[A-Za-z0-9%]\)|[A-Za-z0-9%])|\d+(?:\.\d+)?(?:\s*[\/=≈×÷]\s*\d+(?:\.\d+)?)+|[A-Za-z]{2,})/g;
  let out = "", last = 0, m;
  while ((m = rx.exec(raw)) !== null) {
    out += escapeHtml(raw.slice(last, m.index));
    if (m[1]) {
      out += m[1];
    } else {
      out += `<bdi dir="ltr" lang="en">${escapeHtml(m[2])}</bdi>`;
    }
    last = m.index + m[0].length;
  }
  out += escapeHtml(raw.slice(last));
  // Anchor RTL direction across Arabic conjunctions/punctuation separating two LTR tokens (prevents "Modeو Medianو Mean" reversal)
  const ltrEnd = "(?:<\\/bdi>|\\uE000[A-Z]{1,4}\\d+\\uE001)";
  const ltrStart = "(?:<bdi\\b|\\uE000[A-Z]{1,4}\\d+\\uE001)";
  out = out.replace(
    new RegExp(`(${ltrEnd})(\\s*(?:و|أو|او|مع|ثم|عن|على|في|من|إلى|الى|بين|ضد|ولا|يعني|[,،؛])\\s*)(${ltrStart})`, "g"),
    "$1\u200F$2\u200F$3"
  );
  // Second pass handles chained runs like A و B و C where middle B is shared
  out = out.replace(
    new RegExp(`(${ltrEnd})(\\s*(?:و|أو|او|مع|ثم|عن|على|في|من|إلى|الى|بين|ضد|ولا|يعني|[,،؛])\\s*)(${ltrStart})`, "g"),
    "$1\u200F$2\u200F$3"
  );
  return out;
}

// Upgraded Markdown Renderer 4.0: Zero CODE0 Bug, Interactive Medical Term Badges, Color-Coded Callouts & Pure-English LTR Protection!
export function renderMarkdown(raw) {
  const cleanedRaw = String(raw || "").replace(/\bCODE\d+\b/g, "");
  const lines = cleanedRaw.split(/\r?\n/);
  let html = "", inUl = false, inOl = false, inTable = false, bqLines = [];
  const closeLists = () => {
    if (inUl) { html += "</ul>"; inUl = false; }
    if (inOl) { html += "</ol>"; inOl = false; }
  };
  const closeTbl = () => { if (inTable) { html += "</tbody></table>"; inTable = false; } };

  // Tokenize backticks -> bold -> italic BEFORE bidiHtml so HTML tags never collide with <bdi>!
  const formatPlainSegment = seg => {
    const boldParts = String(seg ?? "").split(/(\*\*[^*]+\*\*)/g);
    return boldParts.map(bp => {
      if (bp.length > 4 && bp.startsWith("**") && bp.endsWith("**")) {
        return `<strong>${bidiHtml(bp.slice(2, -2))}</strong>`;
      }
      const italParts = bp.split(/(^|[\s(])(\*[^*\s][^*]*\*)(?=[\s).,!?:;]|$)/g);
      let out = "";
      for (let i = 0; i < italParts.length; i++) {
        const piece = italParts[i];
        if (!piece) continue;
        if (piece.length > 2 && piece.startsWith("*") && piece.endsWith("*")) {
          out += `<em>${bidiHtml(piece.slice(1, -1))}</em>`;
        } else {
          out += bidiHtml(piece);
        }
      }
      return out;
    }).join("");
  };

  const inline = t => {
    // 1. Extract all backtick medical terms FIRST so **bold** / *italic* spans can cross them cleanly without leaking raw **
    const medTerms = [];
    const tokenized = String(t ?? "").replace(/`([^`]+)`/g, (_, rawInner) => {
      const inner = rawInner.trim();
      if (!inner) return "";
      const id = medTerms.length;
      medTerms.push(
        `<code class="med-term" dir="ltr" data-speak="${escapeHtml(inner)}" title="اضغط للترجمة والنطق">${escapeHtml(inner)}</code>`
      );
      return `\uE000MT${id}\uE001`;
    });
    // 2. Run bold -> italic -> bidiHtml (placeholders pass through bidiHtml untouched)
    const formatted = formatPlainSegment(tokenized);
    // 3. Restore interactive <code class="med-term"> tags cleanly
    return formatted.replace(/\uE000MT(\d+)\uE001/g, (_, id) => medTerms[Number(id)] || "");
  };

  const flushBq = () => {
    if (!bqLines.length) return;
    const joinedPlain = bqLines.join(" ");
    let bqClass = "bq-summary";
    if (/💡|تشبيه|تخيل/.test(joinedPlain)) bqClass = "bq-analogy";
    else if (/⚠️|🔥|🚨|🔑|امتحان|MCQ|تركة|مفتاح/.test(joinedPlain)) bqClass = "bq-exam";
    const innerHtml = bqLines.map(bl => {
      const stripped = bl.replace(/^[-*•]\s+/, "• ");
      return `<div>${inline(stripped)}</div>`;
    }).join("");
    html += `<blockquote class="${bqClass}">${innerHtml}</blockquote>`;
    bqLines = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) { flushBq(); closeLists(); closeTbl(); continue; }

    if (/^>\s*/.test(line)) {
      closeLists(); closeTbl();
      const bqBody = line.replace(/^>\s*/, "").trim();
      if (bqBody) bqLines.push(bqBody);
      continue;
    } else {
      flushBq();
    }

    if (/^(?:---+|\*\*\*+|___+)$/.test(line)) {
      closeLists(); closeTbl();
      html += `<hr class="md-hr" />`;
      continue;
    }

    if (line.startsWith("|") && line.endsWith("|")) {
      closeLists();
      const cells = line.slice(1, -1).split("|").map(c => c.trim());
      if (cells.every(c => /^[-:\s]+$/.test(c))) continue;
      if (!inTable) { inTable = true; html += "<table><thead><tr>" + cells.map(c => `<th>${inline(c)}</th>`).join("") + "</tr></thead><tbody>"; }
      else html += "<tr>" + cells.map(c => `<td>${inline(c)}</td>`).join("") + "</tr>";
      continue;
    } else closeTbl();

    if (/^#{1,4}\s+/.test(line)) {
      closeLists();
      const lvl = Math.min(4, line.match(/^#+/)[0].length);
      html += `<h${lvl}>${inline(line.replace(/^#+\s+/, ""))}</h${lvl}>`;
    } else if (/^[-*•]\s+/.test(line)) {
      if (inOl) { html += "</ol>"; inOl = false; }
      if (!inUl) { html += "<ul>"; inUl = true; }
      const itemTxt = line.replace(/^[-*•]\s+/, "").trim();
      if (itemTxt) html += `<li>${inline(itemTxt)}</li>`;
    } else if (/^\d+[\.\)]\s+/.test(line)) {
      if (inUl) { html += "</ul>"; inUl = false; }
      if (!inOl) { html += "<ol>"; inOl = true; }
      html += `<li>${inline(line.replace(/^\d+[\.\)]\s+/, ""))}</li>`;
    } else {
      closeLists();
      // Pure English line inside RTL chat -> render LTR so colons (:Program -> Program:) & arrows never flip!
      if (!hasAr(line) && /[A-Za-z]{3}/.test(line)) {
        html += `<p class="md-en-line" dir="ltr">${inline(line)}</p>`;
      } else {
        html += `<p>${inline(line)}</p>`;
      }
    }
  }
  flushBq(); closeLists(); closeTbl();
  return html;
}

// Safe Unbiased Option Shuffle (Protects "All of the above" / "Both A and B" from corruption!)
export function hasPositionDependentOption(opts) {
  return opts.some(o => /\b(all|none|both|neither)\b.{0,22}\b(above|following|options|choices|\ba\b|\bb\b|\bc\b)/i.test(o)
    || /\b(a\s*(?:and|&|or)\s*b|b\s*(?:and|&|or)\s*c|a,\s*b)\b/i.test(o)
    || /(جميع ما سبق|كل ما سبق|لا شيء مما سبق|الأولى والثانية)/.test(o));
}

export function shuffleOptionsSafe(opts, ansIndex) {
  if (!Array.isArray(opts) || opts.length <= 2 || hasPositionDependentOption(opts)) {
    return { options: opts, answer: ansIndex };
  }
  const tagged = opts.map((text, idx) => ({ text, isAns: idx === ansIndex }));
  for (let i = tagged.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [tagged[i], tagged[j]] = [tagged[j], tagged[i]];
  }
  return {
    options: tagged.map(x => x.text),
    answer: Math.max(0, tagged.findIndex(x => x.isAns))
  };
}

export const norm = s => String(s || "").toLowerCase().replace(/[\s\u00A0]+/g, " ").replace(/[‐-―]/g, "-").trim();

export function stripEcho(ar, en) {
  let out = String(ar);
  const key = String(en).trim().toLowerCase();
  for (let i = out.toLowerCase().indexOf(key); key && i >= 0; i = out.toLowerCase().indexOf(key)) {
    out = out.slice(0, i) + " " + out.slice(i + key.length);
  }
  out = out.replace(/\(\s*\)/g, "").replace(/^[\s|:\-–—·,]+|[\s|:\-–—·,]+$/g, "").replace(/\s{2,}/g, " ").trim();
  return hasAr(out) ? out : ar;
}

export function cleanSlideTextForPrompt(txt) {
  // Normalize spaced-out PDF cover letters like "I N S I D E T H E C L I N I C"
  return String(txt || "")
    .replace(/\b(?:[A-Z]\s){3,}[A-Z]\b/g, m => m.replace(/\s+/g, ""))
    .trim();
}
