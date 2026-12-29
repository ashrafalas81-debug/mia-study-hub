// ==================== CORE EXTRACT: PDF READER & TEXT NORMALIZER ====================
const BULLET = /^[\s•‣▪▫■□●○◦⁃∙➢➤➔❖✓✔·‐-―\-\*>»❑◆◇\uF000-\uF8FF]+/;
const PRIVATE = /[\uE000-\uF8FF]/g;
const CYRILLIC = /[\u0400-\u04FF]/;
const TERMINAL = /[.:;?!؟]["')\]]?$/;

// Normalize Arabic Presentation Forms (\uFB50-\uFEFF) & fix visual-reversed RTL runs from legacy PDF generators
export function normalizePdfText(str) {
  let s = String(str ?? "").replace(PRIVATE, " ").replace(/\u00A0/g, " ");
  if (/[\uFB50-\uFDFF\uFE70-\uFEFF]/.test(s)) {
    const hadPresForms = true;
    try { s = s.normalize("NFKC"); } catch {}
    // Many PDF writers that emit Presentation Forms store Arabic glyphs in visual left-to-right order
    if (hadPresForms && /^[\s\u0600-\u06FF0-9.,:()\-–/]+$/.test(s)) {
      const words = s.trim().split(/\s+/);
      const revScore = words.filter(w => w.length >= 4 && w.endsWith("لا")).length;
      const normScore = words.filter(w => w.length >= 4 && w.startsWith("ال")).length;
      if (revScore > normScore) {
        s = words.reverse().map(w => /^[\u0600-\u06FF]+$/.test(w) ? [...w].reverse().join("") : w).join(" ");
      }
    }
  }
  return s.replace(/[ \t]+/g, " ").trim();
}

export const clean = s => normalizePdfText(s);

export function isLabel(t) {
  const words = t.split(/\s+/).filter(Boolean), letters = t.replace(/[^A-Za-z]/g, "");
  if (!letters.length || words.length > 9 || /[.;]$/.test(t)) return false;
  return (letters.replace(/[^A-Z]/g, "").length / letters.length) > 0.8 || (words.length <= 3 && !/[.:;,|]/.test(t) && /^[A-Z0-9]/.test(t));
}

function linesFromItems(items, pageHeight) {
  const rawRuns = [];
  let cur = null;
  for (const it of items) {
    if (typeof it.str !== "string") continue;
    const x = it.transform[4], y = it.transform[5], h = Math.abs(it.transform[3]) || it.height || 10;
    const sameCluster = cur
      && Math.abs(cur.y - y) < Math.max(3, 0.72 * Math.max(cur.h, h))
      && x >= cur.x1 - h * 1.2
      && (x - cur.x1) < 2.2 * Math.max(h, cur.h);
    if (!sameCluster && it.str.trim() === "" && !cur) continue;
    if (!sameCluster) {
      if (cur && cur.text.trim()) rawRuns.push(cur);
      cur = { text: "", x0: x, x1: x, y, h, top: pageHeight - y - h };
    }
    const gap = x - cur.x1;
    const isSubOrSup = Math.abs(cur.y - y) >= 1.2 && h < cur.h * 0.88 && it.str.trim().length <= 4;
    if (cur.text && !isSubOrSup && !cur.text.endsWith(" ") && it.str && !it.str.startsWith(" ") && gap > 0.14 * h) {
      cur.text += " ";
    }
    cur.text += it.str;
    cur.x1 = Math.max(cur.x1, x + (it.width || 0));
    cur.h = Math.max(cur.h, h);
    if (it.hasEOL && !isSubOrSup) {
      if (cur.text.trim()) rawRuns.push(cur);
      cur = null;
    }
  }
  if (cur && cur.text.trim()) rawRuns.push(cur);

  const cleanedRuns = rawRuns.map(l => ({ ...l, raw: l.text, text: clean(l.text) })).filter(l => l.text);
  const rowBuckets = [];
  for (const r of cleanedRuns) {
    const bucket = rowBuckets.find(b => Math.abs(b.top - r.top) < Math.max(2.5, 0.45 * Math.min(b.h, r.h)));
    if (bucket) { bucket.cells.push(r); bucket.h = Math.max(bucket.h, r.h); }
    else rowBuckets.push({ top: r.top, y: r.y, h: r.h, cells: [r] });
  }

  const finalLines = [];
  for (const b of rowBuckets) {
    if (b.cells.length >= 3) {
      b.cells.sort((a, c) => a.x0 - c.x0);
      let isTable = true;
      for (let i = 1; i < b.cells.length; i++) {
        if (b.cells[i].x0 < b.cells[i - 1].x1 - 4) { isTable = false; break; }
      }
      if (isTable) {
        const joined = b.cells.map(c => c.text).join(" | ");
        finalLines.push({
          text: joined, raw: joined,
          x0: b.cells[0].x0, x1: b.cells[b.cells.length - 1].x1,
          y: b.y, h: b.h, top: b.top
        });
        continue;
      }
    }
    for (const c of b.cells) finalLines.push(c);
  }
  return finalLines;
}

function readingOrder(lines, pageWidth) {
  const byRow = arr => arr.slice().sort((a, b) => (Math.abs(a.top - b.top) < 0.5 * Math.min(a.h, b.h) ? a.x0 - b.x0 : a.top - b.top));
  if (lines.length < 4) return byRow(lines);
  let best = null;
  for (let x = pageWidth * 0.22; x <= pageWidth * 0.78; x += pageWidth / 100) {
    const left = lines.filter(l => l.x1 <= x), right = lines.filter(l => l.x0 >= x);
    const cross = lines.length - left.length - right.length;
    if (left.length < 3 || right.length < 3) continue;
    if (right.some(r => left.some(l => Math.abs(l.top - r.top) < Math.max(l.h, r.h) && r.x0 - l.x1 < 3 * Math.max(l.h, r.h)))) continue;
    const lTop = Math.min(...left.map(l => l.top)), lBot = Math.max(...left.map(l => l.top));
    const rTop = Math.min(...right.map(l => l.top)), rBot = Math.max(...right.map(l => l.top));
    if (Math.min(lBot, rBot) - Math.max(lTop, rTop) <= 0) continue;
    if (lines.some(l => l.x0 < x && l.x1 > x && l.top > Math.max(lTop, rTop) && l.top < Math.min(lBot, rBot))) continue;
    const score = Math.min(left.length, right.length) - cross * 0.01;
    if (!best || score > best.score) best = { x, score };
  }
  if (!best) return byRow(lines);
  const L = lines.filter(l => l.x1 <= best.x), R = lines.filter(l => l.x0 >= best.x);
  const bodyTop = Math.max(Math.min(...L.map(l => l.top)), Math.min(...R.map(l => l.top))) - 1;
  const before = byRow(lines.filter(l => l.top < bodyTop));
  const left = L.filter(l => l.top >= bodyTop), right = R.filter(l => l.top >= bodyTop);
  const after = byRow(lines.filter(l => l.top >= bodyTop && !left.includes(l) && !right.includes(l)));
  return [...before, ...readingOrder(left, best.x), ...readingOrder(right, pageWidth), ...after];
}

function segmentsFromLines(lines, page, pw, ph) {
  if (!lines.length) return [];
  lines = readingOrder(lines, pw);
  const merged = [];
  for (const l of lines) {
    const host = merged.slice().reverse().find(m => Math.abs((m.top + m.h * 0.5) - (l.top + l.h * 0.5)) < m.h * 0.95 && l.x0 >= m.x1 - 3 && l.x0 - m.x1 < m.h * 1.5);
    if (host && l.h < 0.85 * host.h && l.text.length <= 4) {
      host.text += l.text; host.raw += l.text; host.x1 = Math.max(host.x1, l.x1); continue;
    }
    merged.push({ ...l });
  }
  for (let i = merged.length - 1; i > 0; i--) {
    const a = merged[i - 1], b = merged[i];
    if (Math.abs(a.top - b.top) < 0.5 * Math.min(a.h, b.h) && b.x0 >= a.x1 - 2 && b.x0 - a.x1 < a.h * 1.2 && Math.abs(a.h - b.h) < 0.25 * a.h) {
      a.text += " " + b.text; a.raw += " " + b.raw; a.x1 = b.x1; merged.splice(i, 1);
    }
  }
  lines = merged;
  const maxH = Math.max(...lines.map(l => l.h)), segs = []; let prev = null;
  for (const l of lines) {
    const isTableRow = l.text.includes(" | ");
    const bullet = BULLET.test(l.raw.replace(/^\s+/, "")) || /^[\uF000-\uF8FF]/.test(l.raw.trim());
    const text = l.text.replace(BULLET, "").trim();
    if (!text || (/^\d{1,4}$/.test(text) && l.top > ph * 0.85)) continue;
    const kind = CYRILLIC.test(text) && !/[A-Za-z\u0600-\u06FF]{3}/.test(text.replace(/[\u0400-\u04FF]+/g, "")) ? "foreign" : isLabel(text) ? "label" : "text";
    const numbered = /^(\d{1,2}|[ivxIVX]{1,4}|[a-hA-H])\s*[.)\-–]\s+\S/.test(text);
    const headJoin = prev && prev.kind === "label" && kind === "label" && Math.abs(prev.h - l.h) < 0.2 * l.h && (l.top - prev.lastTop) < 1.8 * l.h && (prev.text.split(/\s+/).length + text.split(/\s+/).length <= 6);
    const canJoin = !isTableRow && !(prev?.text?.includes(" | ")) && (headJoin || (prev && !bullet && !numbered && prev.kind === kind && kind !== "title" && kind !== "label" && !TERMINAL.test(prev.text) && Math.abs(prev.h - l.h) < 0.25 * l.h && (l.top - prev.lastTop) < 2.2 * l.h && (l.top - prev.lastTop) > 0 && (/^[a-z\u0600-\u06FF(\d,]/.test(text) || /(,|&|\band|\bor|\bof|\bthe|\bto|\bwith|\bby|\bin|-)$/.test(prev.text) || (prev.text.length >= 45 && /[a-z\u0600-\u06FF]$/.test(prev.text))) && prev.text.length + text.length < 440));
    if (canJoin) {
      prev.text = prev.text.endsWith("-") ? prev.text.slice(0, -1) + text : prev.text + " " + text;
      prev.lastTop = l.top; continue;
    }
    const isEdge = (l.top < ph * 0.085 || l.top > ph * 0.86);
    prev = { text, kind, h: l.h, lastTop: l.top, edge: isEdge }; segs.push(prev);
  }
  const minH = Math.min(...lines.map(x => x.h));
  for (const [k, sg] of segs.slice(0, 3).entries()) {
    if (sg.h >= maxH * 0.98 && segs.length > 1 && sg.h > 1.15 * minH && sg.text.split(/\s+/).length <= 12 && !/[.;|]$/.test(sg.text) && sg.kind !== "foreign" && !(segs[k + 1] && /^[a-z]/.test(segs[k + 1].text))) {
      sg.kind = "title"; break;
    }
  }
  return segs
    .filter(s => s.kind !== "foreign" && s.text.replace(/[^A-Za-z0-9\u0600-\u06FF\u0370-\u03FF]/g, "").length >= 2)
    .map((s, k) => ({ id: `p${page}s${k + 1}`, en: s.text, kind: s.kind, edge: !!s.edge }));
}

const boilerKey = t => String(t).toLowerCase().replace(/\d+/g, "#").replace(/[^a-z#\u0600-\u06FF]+/g, " ").trim();

function removeBoilerplate(pages) {
  if (pages.length < 5) {
    for (const p of pages) for (const s of p.segments) delete s.edge;
    return pages;
  }
  const count = new Map();
  for (const p of pages) {
    for (const k of new Set(p.segments.filter(s => s.edge && !s.en.includes(" | ")).map(s => boilerKey(s.en)))) {
      count.set(k, (count.get(k) || 0) + 1);
    }
  }
  const limit = Math.max(3, Math.ceil(pages.length * 0.3));
  for (const p of pages) {
    if (p.n > 1) {
      const keep = p.segments.filter(s => !(s.edge && !s.en.includes(" | ") && s.en.length < 95 && count.get(boilerKey(s.en)) >= limit));
      p.segments = keep;
      if (keep.length && !keep.some(s => s.kind === "title")) {
        const h = keep.find(s => s.kind === "label") || keep[0];
        if (h.en.split(/\s+/).length <= 9 && !h.en.includes(" | ")) h.kind = "title";
      }
    }
    for (const s of p.segments) delete s.edge;
  }
  return pages;
}

function mulM(m, n) {
  return [m[0]*n[0]+m[2]*n[1], m[1]*n[0]+m[3]*n[1], m[0]*n[2]+m[2]*n[3], m[1]*n[2]+m[3]*n[3], m[0]*n[4]+m[2]*n[5]+m[4], m[1]*n[4]+m[3]*n[5]+m[5]];
}

function detectSlideImages(opList, OPS, page) {
  const view = page.view, pw = view[2] - view[0], ph = view[3] - view[1];
  const out = [], stack = []; let ctm = [1, 0, 0, 1, 0, 0];
  for (let i = 0; i < opList.fnArray.length; i++) {
    const fn = opList.fnArray[i], args = opList.argsArray[i];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() || [1, 0, 0, 1, 0, 0];
    else if (fn === OPS.transform) ctm = mulM(ctm, args);
    else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject) {
      const pts = [[0,0],[1,0],[0,1],[1,1]].map(([u,v]) => [ctm[0]*u+ctm[2]*v+ctm[4], ctm[1]*u+ctm[3]*v+ctm[5]]);
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
      const w = Math.max(0, Math.min(view[2], Math.max(...xs)) - Math.max(view[0], Math.min(...xs)));
      const h = Math.max(0, Math.min(view[3], Math.max(...ys)) - Math.max(view[1], Math.min(...ys)));
      if (w * h > 0) {
        const area = (w * h) / (pw * ph), aspect = h > 0 ? Math.max(w / h, h / w) : 99;
        out.push({ area, aspect, key: `${Math.round(area*100)}@${Math.round(xs[0]/pw*20)},${Math.round(ys[0]/ph*20)}` });
      }
    }
  }
  return out;
}

export function computeSummary(pages, ignoredLogos = 0) {
  return {
    pureText: pages.filter(p => p.slideType === "pure_text").length,
    diagramText: pages.filter(p => p.slideType === "diagram_text").length,
    pureImage: pages.filter(p => p.slideType === "pure_image").length,
    ignoredLogos
  };
}

// HIGH-SPEED PARALLEL PDF & TEXTBOOK SCANNER
export async function analyzeDocument(doc, onPage) {
  const total = doc.numPages;
  const isLargeBook = total > 120;
  const pages = new Array(total);
  const BATCH = 8;

  for (let start = 1; start <= total; start += BATCH) {
    const end = Math.min(total, start + BATCH - 1);
    const nums = [];
    for (let n = start; n <= end; n++) nums.push(n);

    await Promise.all(nums.map(async n => {
      const page = await doc.getPage(n);
      const vp = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const segments = segmentsFromLines(linesFromItems(content.items, vp.height), n, vp.width, vp.height);
      let imgs = [];
      if (!isLargeBook) {
        try { imgs = detectSlideImages(await page.getOperatorList(), window.pdfjsLib.OPS, page); } catch {}
      }
      pages[n - 1] = { n, segments, imgs, lazyDiagUnchecked: isLargeBook };
      page.cleanup();
    }));

    onPage(end);
    if (end % 40 === 0) {
      try { await doc.cleanup(); } catch {}
      await new Promise(r => setTimeout(r, 0));
    }
  }

  removeBoilerplate(pages);

  let ignoredLogos = 0;
  if (!isLargeBook) {
    const imgCounts = new Map();
    for (const p of pages) for (const k of new Set(p.imgs.map(i => i.key))) imgCounts.set(k, (imgCounts.get(k) || 0) + 1);
    const repeatLimit = Math.max(3, Math.ceil(pages.length * 0.25));

    for (const p of pages) {
      const meaningful = p.imgs.filter(i => {
        if (imgCounts.get(i.key) >= repeatLimit) { ignoredLogos++; return false; }
        return i.area >= 0.08 && i.area <= 0.95 && i.aspect < 4.8;
      });
      const chars = p.segments.reduce((s, x) => s + x.en.length, 0);
      p.chars = chars;
      p.hasDiagram = meaningful.length > 0;
      p.slideType = chars < 35 ? "pure_image" : (p.hasDiagram ? "diagram_text" : "pure_text");
      p.needsVision = (p.slideType !== "pure_text");
      delete p.imgs;
    }
  } else {
    for (const p of pages) {
      const chars = p.segments.reduce((s, x) => s + x.en.length, 0);
      p.chars = chars;
      p.hasDiagram = chars < 35;
      p.slideType = chars < 35 ? "pure_image" : "pure_text";
      p.needsVision = chars < 35;
      delete p.imgs;
    }
  }

  pages.summary = computeSummary(pages, ignoredLogos);
  return pages;
}

// Lazy Chapter Diagram Inspector for Large Books (>120 pages)
export async function ensureLazyBookDiagramsChecked(pdfDoc, targetPages) {
  const unchecked = targetPages.filter(p => p.lazyDiagUnchecked);
  if (!unchecked.length || !pdfDoc) return;
  for (const p of unchecked) {
    try {
      const page = await pdfDoc.getPage(p.n);
      const imgs = detectSlideImages(await page.getOperatorList(), window.pdfjsLib.OPS, page);
      page.cleanup();
      const hasFig = imgs.some(i => i.area >= 0.07 && i.area <= 0.95 && i.aspect < 4.8);
      if (hasFig && p.slideType !== "pure_image") {
        p.hasDiagram = true;
        p.slideType = "diagram_text";
        p.needsVision = true;
      }
    } catch {}
    p.lazyDiagUnchecked = false;
  }
}
