// ==================== CORE EXTRACT: PPTX, DOCX & PLAIN-TEXT PARSERS ====================
import { decodeXmlEntities } from "../text-bidi.js";
import { clean, isLabel, computeSummary } from "./pdf-reader.js";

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

// REAL PPTX PARSER v2: Extracts Embedded Medical Images, Tables, SmartArt, Paragraphs & Speaker Notes
export async function parsePptxBytes(arrayBuffer, onProgress = null) {
  const zip = await JSZip.loadAsync(arrayBuffer);
  const slideEntries = Object.keys(zip.files)
    .filter(k => /^ppt\/slides\/slide\d+\.xml$/.test(k))
    .map(k => ({ k, n: parseInt((k.match(/slide(\d+)\.xml/) || [])[1] || "0", 10) }))
    .filter(x => x.n > 0)
    .sort((a, b) => a.n - b.n);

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

    for (const pm of xmlWithoutTables.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g)) {
      const runs = [...pm[1].matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)]
        .map(m => decodeXmlEntities(m[1]))
        .join("");
      const cleaned = clean(runs);
      if (cleaned && cleaned.replace(/[^A-Za-z0-9\u0600-\u06FF\u0370-\u03FF]/g, "").length >= 2) {
        paragraphs.push(cleaned);
      }
    }

    for (const dPath of (slideDiagramXmlMap.get(origN) || [])) {
      try {
        const dXml = await zip.files[dPath].async("string");
        const dNodes = [...dXml.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)]
          .map(m => clean(decodeXmlEntities(m[1]))).filter(Boolean);
        if (dNodes.length) paragraphs.push("SmartArt: " + [...new Set(dNodes)].join(" → ").slice(0, 380));
      } catch {}
    }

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

    const embeddedBlobs = [];
    for (const mp of (slideMediaMap.get(origN) || [])) {
      if ((mediaUsageCount.get(mp) || 0) >= repeatLogoThreshold) { ignoredLogos++; continue; }
      if (!/\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(mp)) continue;
      try {
        const imgBytes = await zip.files[mp].async("uint8array");
        if (imgBytes.byteLength < 1200 && slideEntries.length > 3) continue;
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

// REAL WORD (.DOCX) PARSER: Headings, Paragraphs, Tables & Embedded Figures
export async function parseDocxBytes(arrayBuffer) {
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
export function parsePlainTextToPages(rawText) {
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
