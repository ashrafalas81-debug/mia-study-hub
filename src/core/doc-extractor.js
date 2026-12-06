// ==================== CORE: UNIVERSAL MULTI-FORMAT EXTRACTOR v5.0 (PDF / PPTX / DOCX / IMAGES / TXT) ====================
import { decodeXmlEntities } from "./text-bidi.js";

  // ==================== 5. UNIVERSAL MULTI-FORMAT EXTRACTOR v5.0 (TEXTBOOKS + PDF TABLES/ARABIC/CHEM + PPTX WITH IMAGES + DOCX + TXT) ====================
  const BULLET = /^[\s•‣▪▫■□●○◦⁃∙➢➤➔❖✓✔·‐-―\-\*>»❑◆◇\uF000-\uF8FF]+/;
  const PRIVATE = /[\uE000-\uF8FF]/g;
  const CYRILLIC = /[\u0400-\u04FF]/;
  const TERMINAL = /[.:;?!؟]["')\]]?$/;

  // Normalize Arabic Presentation Forms (\uFB50-\uFEFF) & fix visual-reversed RTL runs from legacy PDF generators
  function normalizePdfText(str) {
    let s = String(str ?? "").replace(PRIVATE, " ").replace(/\u00A0/g, " ");
    if (/[\uFB50-\uFDFF\uFE70-\uFEFF]/.test(s)) {
      const hadPresForms = true;
      try { s = s.normalize("NFKC"); } catch {}
      // Many PDF writers that emit Presentation Forms store Arabic glyphs in visual left-to-right order
      if (hadPresForms && /^[\s\u0600-\u06FF0-9.,:()\-–/]+$/.test(s)) {
        // Heuristic: if common Arabic articles appear reversed ("لا" at end of words like "بطلا" instead of "الطب")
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
  const clean = s => normalizePdfText(s);

  function isLabel(t) {
    const words = t.split(/\s+/).filter(Boolean), letters = t.replace(/[^A-Za-z]/g, "");
    if (!letters.length || words.length > 9 || /[.;]$/.test(t)) return false;
    return (letters.replace(/[^A-Z]/g, "").length / letters.length) > 0.8 || (words.length <= 3 && !/[.:;,|]/.test(t) && /^[A-Z0-9]/.test(t));
  }

  function linesFromItems(items, pageHeight) {
    // Group raw items into horizontal clusters first so 3+ column PDF tables preserve "Col1 | Col2 | Col3" structure!
    const rawRuns = [];
    let cur = null;
    for (const it of items) {
      if (typeof it.str !== "string") continue;
      const x = it.transform[4], y = it.transform[5], h = Math.abs(it.transform[3]) || it.height || 10;
      // Merge immediate neighbor glyphs/words on same baseline (including chemical subscripts/superscripts like Ca2+, H2O!)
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

    // Detect multi-column table rows (3+ distinct cells on the exact same horizontal row -> join with " | ")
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
        // Verify cells don't overlap horizontally -> genuine table row!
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
      // Support BOTH superscripts AND subscripts (Ca2+, H2O, HCO3-)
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
    // CRITICAL FIX: Include Arabic (\u0600-\u06FF) & Greek (\u0370-\u03FF) so bilingual/Arabic PDFs & biochemical symbols are NEVER stripped!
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

  // HIGH-SPEED PARALLEL PDF & TEXTBOOK SCANNER (Scans 500-1000 page books in ~2-4s without RAM spikes!)
  async function analyzeDocument(doc, onPage) {
    const total = doc.numPages;
    const isLargeBook = total > 120; // Lazy image-operator inspection for giant textbooks (>120 pages)!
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
      // Periodically flush pdf.js font/worker caches & yield UI frame on huge textbooks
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
      // Large Textbook Mode: classify text vs scanned pages immediately; check diagrams lazily only on selected chapters!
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

  // Lazy Chapter Diagram Inspector for Large Books (>120 pages): checks ONLY the 15-30 pages the student actually opens!
  async function ensureLazyBookDiagramsChecked(pdfDoc, targetPages) {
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

  function computeSummary(pages, ignoredLogos = 0) {
    return {
      pureText: pages.filter(p => p.slideType === "pure_text").length,
      diagramText: pages.filter(p => p.slideType === "diagram_text").length,
      pureImage: pages.filter(p => p.slideType === "pure_image").length,
      ignoredLogos
    };
  }

  async function renderPage(doc, n, longEdge, quality) {
    const page = await doc.getPage(n), nat = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: longEdge / Math.max(nat.width, nat.height) });
    const c = document.createElement("canvas"); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    const ctx = c.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    const jpeg = await new Promise((res, rej) => c.toBlob(b => b ? b.arrayBuffer().then(a => { c.width = c.height = 0; res(new Uint8Array(a)); }) : rej(new Error("canvas")), "image/jpeg", quality));
    page.cleanup();
    return { jpeg, width: Math.ceil(vp.width), height: Math.ceil(vp.height) };
  }

  // Compress uploaded Image File or Blob into JPEG Uint8Array
  async function imageFileToJpeg(fileOrBlob, longEdge = 1150, quality = 0.80) {
    const bmpUrl = URL.createObjectURL(fileOrBlob);
    try {
      const img = await new Promise((res, rej) => {
        const im = new Image();
        im.onload = () => res(im);
        im.onerror = rej;
        im.src = bmpUrl;
      });
      const scale = Math.min(1, longEdge / Math.max(img.naturalWidth || 800, img.naturalHeight || 600));
      const w = Math.max(1, Math.round((img.naturalWidth || 800) * scale));
      const h = Math.max(1, Math.round((img.naturalHeight || 600) * scale));
      const c = document.createElement("canvas"); c.width = w; c.height = h;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const jpeg = await new Promise((res, rej) => c.toBlob(b => b ? b.arrayBuffer().then(a => { c.width = c.height = 0; res(new Uint8Array(a)); }) : rej(new Error("img")), "image/jpeg", quality));
      return { jpeg, width: w, height: h };
    } finally {
      URL.revokeObjectURL(bmpUrl);
    }
  }

  // Render Composite HD Visual Slide Card for PPTX / DOCX / TXT (Draws BOTH Text AND Real Embedded Medical Images!)
  async function renderSyntheticSlideCard(slideNum, totalSlides, segments, embeddedBlobs = [], badgePrefix = "SLIDE") {
    const w = 1120, h = 630;
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#FFFFFF"; ctx.fillRect(0, 0, w, h);
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, "#092D44"); grad.addColorStop(0.6, "#0E9DB6"); grad.addColorStop(1, "#6366F1");
    ctx.fillStyle = grad; ctx.fillRect(0, 0, w, 10);

    ctx.fillStyle = "#F0F6FA"; ctx.fillRect(0, 10, w, 58);
    ctx.fillStyle = "#092D44"; ctx.font = "bold 22px 'Segoe UI', Tahoma, sans-serif";
    ctx.textAlign = "left";
    const titleSeg = segments.find(s => s.kind === "title") || segments[0];
    ctx.fillText((titleSeg ? titleSeg.en : `Slide ${slideNum}`).slice(0, 68), 28, 47);
    ctx.fillStyle = "#0E9DB6"; ctx.font = "bold 15px 'Segoe UI', sans-serif";
    ctx.textAlign = "right";
    ctx.fillText(`${badgePrefix} ${slideNum} / ${totalSlides}`, w - 28, 45);

    // Decode up to 2 embedded medical images for this slide!
    const decodedImgs = [];
    for (const blob of (embeddedBlobs || []).slice(0, 2)) {
      const u = URL.createObjectURL(blob);
      try {
        const im = await new Promise((res, rej) => {
          const i = new Image();
          i.onload = () => res(i);
          i.onerror = rej;
          i.src = u;
        });
        if ((im.naturalWidth || 0) >= 24 && (im.naturalHeight || 0) >= 24) decodedImgs.push(im);
      } catch {} finally {
        URL.revokeObjectURL(u);
      }
    }

    const bodySegs = segments.filter(s => s !== titleSeg);
    const hasImages = decodedImgs.length > 0;
    const hasBodyText = bodySegs.length > 0;

    if (hasImages && !hasBodyText) {
      // Pure visual diagram slide: draw large crisp diagram(s) across full slide!
      const cols = decodedImgs.length;
      const cellW = Math.floor((w - 64 - (cols - 1) * 16) / cols);
      const cellH = h - 104;
      decodedImgs.forEach((im, idx) => {
        const sc = Math.min(cellW / im.naturalWidth, cellH / im.naturalHeight);
        const dw = Math.round(im.naturalWidth * sc), dh = Math.round(im.naturalHeight * sc);
        const dx = 32 + idx * (cellW + 16) + Math.round((cellW - dw) / 2);
        const dy = 84 + Math.round((cellH - dh) / 2);
        ctx.drawImage(im, dx, dy, dw, dh);
      });
    } else {
      // Text (left 54% if images exist, else 100%) + Embedded Diagram(s) on right 44%!
      const textMaxW = hasImages ? Math.floor(w * 0.52) - 40 : (w - 64);
      ctx.textAlign = "left";
      let y = 104;
      for (const sg of bodySegs.slice(0, 12)) {
        if (y > h - 34) break;
        ctx.fillStyle = sg.kind === "label" ? "#0E9DB6" : "#14324A";
        ctx.font = (sg.kind === "label" ? "bold 18px" : "600 16.5px") + " 'Segoe UI', Tahoma, sans-serif";
        const words = ("• " + sg.en).split(/\s+/);
        let line = "";
        for (const wd of words) {
          const test = line ? line + " " + wd : wd;
          if (ctx.measureText(test).width > textMaxW && line) {
            ctx.fillText(line, 30, y); y += 24; line = "   " + wd;
            if (y > h - 30) break;
          } else line = test;
        }
        if (line && y <= h - 26) { ctx.fillText(line, 30, y); y += 29; }
      }

      if (hasImages) {
        const rightX = Math.floor(w * 0.54);
        const rightW = w - rightX - 26;
        const availH = h - 98;
        ctx.fillStyle = "#F8FAFC";
        ctx.strokeStyle = "#CBD5E1";
        ctx.lineWidth = 1.5;
        ctx.fillRect(rightX, 80, rightW, availH);
        ctx.strokeRect(rightX, 80, rightW, availH);

        const eachH = Math.floor((availH - 16 - (decodedImgs.length - 1) * 10) / decodedImgs.length);
        decodedImgs.forEach((im, idx) => {
          const boxW = rightW - 16;
          const sc = Math.min(boxW / im.naturalWidth, eachH / im.naturalHeight);
          const dw = Math.round(im.naturalWidth * sc), dh = Math.round(im.naturalHeight * sc);
          const dx = rightX + 8 + Math.round((boxW - dw) / 2);
          const dy = 88 + idx * (eachH + 10) + Math.round((eachH - dh) / 2);
          ctx.drawImage(im, dx, dy, dw, dh);
        });
      }
    }

    const jpeg = await new Promise(res => c.toBlob(b => b.arrayBuffer().then(a => { c.width = c.height = 0; res(new Uint8Array(a)); }), "image/jpeg", 0.80));
    return { jpeg, width: w, height: h };
  }

  function mimeFromMediaPath(p) {
    const ext = (p.split(".").pop() || "").toLowerCase();
    if (ext === "png") return "image/png";
    if (ext === "webp") return "image/webp";
    if (ext === "gif") return "image/gif";
    if (ext === "svg") return "image/svg+xml";
    if (ext === "bmp") return "image/bmp";
    return "image/jpeg";
  }

  function resolveZipRelTarget(baseDir, targetStr) {
    if (!targetStr) return "";
    let t = targetStr.replace(/\\/g, "/").trim();
    if (t.startsWith("/")) return t.slice(1);
    const parts = (baseDir ? baseDir.split("/") : []).concat(t.split("/"));
    const out = [];
    for (const seg of parts) {
      if (!seg || seg === ".") continue;
      if (seg === "..") out.pop();
      else out.push(seg);
    }
    return out.join("/");
  }

  // REAL PPTX PARSER v2: Extracts Embedded Anatomy/Medical Images (`ppt/media/*`), Tables (`<a:tbl>`), SmartArt, Paragraphs & Speaker Notes!
  async function parsePptxBytes(arrayBuffer, onProgress = null) {
    const zip = await JSZip.loadAsync(arrayBuffer);
    const slideEntries = Object.keys(zip.files)
      .filter(k => /^ppt\/slides\/slide\d+\.xml$/.test(k))
      .map(k => ({ k, n: parseInt((k.match(/slide(\d+)\.xml/) || [])[1] || "0", 10) }))
      .filter(x => x.n > 0)
      .sort((a, b) => a.n - b.n);

    // Pre-scan slide `_rels` to count repeating template logos/watermarks across slides
    const slideMediaMap = new Map();
    const slideDiagramXmlMap = new Map();
    const mediaUsageCount = new Map();

    for (const { n: origN } of slideEntries) {
      const relPath = `ppt/slides/_rels/slide${origN}.xml.rels`;
      const mediaPaths = [];
      const diagXmlPaths = [];
      if (zip.files[relPath]) {
        const relXml = await zip.files[relPath].async("string");
        for (const rm of relXml.matchAll(/<Relationship\b[^>]*>/gi)) {
          const tag = rm[0];
          const targetM = tag.match(/\bTarget="([^"]+)"/i);
          const typeM = tag.match(/\bType="([^"]+)"/i);
          if (!targetM) continue;
          const resolved = resolveZipRelTarget("ppt/slides", targetM[1]);
          const rType = (typeM?.[1] || "").toLowerCase();
          if ((rType.includes("/image") || /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(resolved)) && zip.files[resolved]) {
            mediaPaths.push(resolved);
          } else if (rType.includes("diagramdata") && zip.files[resolved]) {
            diagXmlPaths.push(resolved);
          }
        }
      }
      const uniqueMedia = [...new Set(mediaPaths)];
      slideMediaMap.set(origN, uniqueMedia);
      slideDiagramXmlMap.set(origN, [...new Set(diagXmlPaths)]);
      for (const mp of uniqueMedia) mediaUsageCount.set(mp, (mediaUsageCount.get(mp) || 0) + 1);
    }

    const repeatLogoThreshold = slideEntries.length >= 5 ? Math.max(3, Math.ceil(slideEntries.length * 0.35)) : 999;
    let ignoredLogos = 0;
    const pages = [];

    for (let idx = 0; idx < slideEntries.length; idx++) {
      const { k, n: origN } = slideEntries[idx];
      const slideNo = idx + 1;
      if (onProgress && (slideNo % 5 === 0 || slideNo === slideEntries.length)) onProgress(slideNo, slideEntries.length);

      const xml = await zip.files[k].async("string");
      const paragraphs = [];

      // 1. Extract PPTX Tables (<a:tbl>) cleanly with " | " column separators first!
      const xmlWithoutTables = xml.replace(/<a:tbl\b[\s\S]*?<\/a:tbl>/g, tblXml => {
        for (const trM of tblXml.matchAll(/<a:tr\b[\s\S]*?<\/a:tr>/g)) {
          const rowCells = [];
          for (const tcM of trM[0].matchAll(/<a:tc\b[\s\S]*?<\/a:tc>/g)) {
            const cellTxt = [...tcM[0].matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)]
              .map(m => decodeXmlEntities(m[1])).join(" ");
            const cClean = clean(cellTxt);
            if (cClean) rowCells.push(cClean);
          }
          if (rowCells.length) paragraphs.push(rowCells.join(" | "));
        }
        return "";
      });

      // 2. Extract remaining Slide Text Paragraphs (<a:p>)
      for (const pm of xmlWithoutTables.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g)) {
        const runs = [...pm[1].matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)]
          .map(m => decodeXmlEntities(m[1]))
          .join("");
        const cleaned = clean(runs);
        if (cleaned && cleaned.replace(/[^A-Za-z0-9\u0600-\u06FF\u0370-\u03FF]/g, "").length >= 2) {
          paragraphs.push(cleaned);
        }
      }

      // 3. Extract SmartArt Diagram Text if present (`ppt/diagrams/data*.xml`)
      for (const dPath of (slideDiagramXmlMap.get(origN) || [])) {
        try {
          const dXml = await zip.files[dPath].async("string");
          const dNodes = [...dXml.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)]
            .map(m => clean(decodeXmlEntities(m[1]))).filter(Boolean);
          if (dNodes.length) paragraphs.push("SmartArt: " + [...new Set(dNodes)].join(" → ").slice(0, 380));
        } catch {}
      }

      // 4. Extract Speaker Notes (`ppt/notesSlides/notesSlideX.xml`)
      const notesPath = `ppt/notesSlides/notesSlide${origN}.xml`;
      let speakerNotes = "";
      if (zip.files[notesPath]) {
        const nXml = await zip.files[notesPath].async("string");
        const nLines = [];
        for (const pm of nXml.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g)) {
          const runs = [...pm[1].matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)].map(m => decodeXmlEntities(m[1])).join("");
          const c = clean(runs);
          if (c && !/^\d+$/.test(c)) nLines.push(c);
        }
        speakerNotes = nLines.join(" · ").slice(0, 900);
      }

      // 5. Extract Real Embedded Slide Images (`ppt/media/*`), skipping tiny <2.2KB icons & repeating logos!
      const embeddedBlobs = [];
      for (const mp of (slideMediaMap.get(origN) || [])) {
        if ((mediaUsageCount.get(mp) || 0) >= repeatLogoThreshold) { ignoredLogos++; continue; }
        if (!/\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(mp)) continue; // skip unsupported EMF/WMF vector meta-files gracefully
        try {
          const imgBytes = await zip.files[mp].async("uint8array");
          if (imgBytes.byteLength < 1200 && slideEntries.length > 3) continue; // skip tiny bullet icons
          embeddedBlobs.push(new Blob([imgBytes], { type: mimeFromMediaPath(mp) }));
        } catch {}
      }

      const segments = paragraphs.map((txt, i) => ({
        id: `p${slideNo}s${i + 1}`,
        en: txt,
        kind: i === 0 && txt.split(/\s+/).length <= 12 && !txt.includes(" | ") ? "title" : (isLabel(txt) ? "label" : "text")
      }));
      const chars = segments.reduce((a, s) => a + s.en.length, 0);
      const hasDiag = embeddedBlobs.length > 0;
      const slideType = hasDiag ? (chars < 35 ? "pure_image" : "diagram_text") : "pure_text";

      pages.push({
        n: slideNo,
        segments,
        speakerNotes,
        chars,
        hasDiagram: hasDiag,
        slideType,
        needsVision: hasDiag,
        _embeddedBlobs: embeddedBlobs
      });
    }
    pages.summary = computeSummary(pages, ignoredLogos);
    return pages;
  }

  // REAL WORD (.DOCX) PARSER: Extracts Headings, Paragraphs, Tables (`<w:tbl>`) & Embedded Figures (`word/media/*`) into Clean Study Pages!
  async function parseDocxBytes(arrayBuffer) {
    const zip = await JSZip.loadAsync(arrayBuffer);
    const docFile = zip.files["word/document.xml"];
    if (!docFile) throw new Error("ملف الـ Word (.docx) غير صالح أو تالف.");

    const relMap = new Map();
    if (zip.files["word/_rels/document.xml.rels"]) {
      const relXml = await zip.files["word/_rels/document.xml.rels"].async("string");
      for (const rm of relXml.matchAll(/<Relationship\b[^>]*>/gi)) {
        const idM = rm[0].match(/\bId="([^"]+)"/i);
        const targetM = rm[0].match(/\bTarget="([^"]+)"/i);
        if (idM && targetM) {
          const resolved = resolveZipRelTarget("word", targetM[1]);
          if (zip.files[resolved] && /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(resolved)) {
            relMap.set(idM[1], resolved);
          }
        }
      }
    }

    const xml = await docFile.async("string");
    // Walk top-level blocks in document order: paragraphs (<w:p>) and tables (<w:tbl>)
    const blockTokens = [];
    const blockRx = /<w:tbl\b[\s\S]*?<\/w:tbl>|<w:p\b[\s\S]*?<\/w:p>/g;
    let m;
    while ((m = blockRx.exec(xml)) !== null) {
      const blk = m[0];
      if (blk.startsWith("<w:tbl")) {
        for (const trM of blk.matchAll(/<w:tr\b[\s\S]*?<\/w:tr>/g)) {
          const cells = [];
          for (const tcM of trM[0].matchAll(/<w:tc\b[\s\S]*?<\/w:tc>/g)) {
            const cTxt = [...tcM[0].matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)]
              .map(x => decodeXmlEntities(x[1])).join(" ");
            const cl = clean(cTxt);
            if (cl) cells.push(cl);
          }
          if (cells.length) blockTokens.push({ kind: "text", text: cells.join(" | "), rIds: [] });
        }
      } else {
        const isHeading = /<w:pStyle\s+w:val="(?:Heading\d|Title|Subtitle)"/i.test(blk);
        const pTxt = clean([...blk.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map(x => decodeXmlEntities(x[1])).join(""));
        const rIds = [...blk.matchAll(/r:embed="([^"]+)"/gi)].map(x => x[1]).filter(id => relMap.has(id));
        const hasPageBreak = /<w:br\s+w:type="page"/i.test(blk);
        if (pTxt || rIds.length || hasPageBreak) {
          blockTokens.push({ kind: isHeading ? "title" : "text", text: pTxt, rIds, pageBreak: hasPageBreak });
        }
      }
    }

    // Group blocks into balanced Study Pages (~1,450 chars per page or on explicit page break / major heading)
    const rawPages = [];
    let curSegs = [], curChars = 0, curRIds = [];
    const flushDocxPage = () => {
      if (!curSegs.length && !curRIds.length) return;
      rawPages.push({ segs: curSegs, rIds: [...new Set(curRIds)] });
      curSegs = []; curChars = 0; curRIds = [];
    };

    for (const tok of blockTokens) {
      if (tok.pageBreak && (curSegs.length || curRIds.length)) flushDocxPage();
      if (tok.kind === "title" && curChars >= 550) flushDocxPage();
      if (curChars + (tok.text?.length || 0) > 1550 && curSegs.length >= 3) flushDocxPage();
      if (tok.text && tok.text.replace(/[^A-Za-z0-9\u0600-\u06FF\u0370-\u03FF]/g, "").length >= 2) {
        curSegs.push({ text: tok.text, kind: tok.kind });
        curChars += tok.text.length;
      }
      if (tok.rIds?.length) curRIds.push(...tok.rIds);
    }
    flushDocxPage();

    const pages = [];
    for (let idx = 0; idx < rawPages.length; idx++) {
      const slideNo = idx + 1;
      const rp = rawPages[idx];
      const embeddedBlobs = [];
      for (const rId of rp.rIds.slice(0, 2)) {
        const mp = relMap.get(rId);
        if (!mp || !zip.files[mp]) continue;
        try {
          const bytes = await zip.files[mp].async("uint8array");
          if (bytes.byteLength >= 800) embeddedBlobs.push(new Blob([bytes], { type: mimeFromMediaPath(mp) }));
        } catch {}
      }
      const segments = rp.segs.map((sg, i) => ({
        id: `p${slideNo}s${i + 1}`,
        en: sg.text,
        kind: i === 0 && (sg.kind === "title" || sg.text.split(/\s+/).length <= 10) ? "title" : (isLabel(sg.text) ? "label" : "text")
      }));
      const chars = segments.reduce((a, s) => a + s.en.length, 0);
      const hasDiag = embeddedBlobs.length > 0;
      const slideType = hasDiag ? (chars < 35 ? "pure_image" : "diagram_text") : "pure_text";
      pages.push({
        n: slideNo,
        segments,
        chars,
        hasDiagram: hasDiag,
        slideType,
        needsVision: hasDiag,
        _embeddedBlobs: embeddedBlobs
      });
    }
    pages.summary = computeSummary(pages, 0);
    return pages;
  }

  // PLAIN TEXT / MARKDOWN / PASTED TRANSCRIPT PAGINATOR
  function parsePlainTextToPages(rawText) {
    const lines = String(rawText || "").split(/\r?\n/).map(l => clean(l.replace(/^#+\s*/, ""))).filter(l => l.length >= 2);
    if (!lines.length) return [];
    const grouped = [];
    let cur = [], curChars = 0;
    for (const ln of lines) {
      const isSlideMarker = /^(?:slide|سلايد|صفحة|صفحه|chapter|فصل)\s*\d+/i.test(ln);
      if ((isSlideMarker && cur.length) || (curChars + ln.length > 1500 && cur.length >= 3)) {
        grouped.push(cur); cur = []; curChars = 0;
      }
      cur.push(ln);
      curChars += ln.length;
    }
    if (cur.length) grouped.push(cur);

    const pages = grouped.map((arr, idx) => {
      const n = idx + 1;
      const segments = arr.map((en, i) => ({
        id: `p${n}s${i + 1}`,
        en,
        kind: i === 0 && en.split(/\s+/).length <= 11 ? "title" : "text"
      }));
      return {
        n,
        segments,
        chars: segments.reduce((a, s) => a + s.en.length, 0),
        hasDiagram: false,
        slideType: "pure_text",
        needsVision: false
      };
    });
    pages.summary = computeSummary(pages, 0);
    return pages;
  }

export {
  normalizePdfText,
  analyzeDocument,
  ensureLazyBookDiagramsChecked,
  computeSummary,
  renderPage,
  imageFileToJpeg,
  renderSyntheticSlideCard,
  parsePptxBytes,
  parseDocxBytes,
  parsePlainTextToPages
};
