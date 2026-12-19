// ==================== CORE: SMART CONDITIONAL VISION OCR & SLIDE IMAGE CACHE ====================
import { $, DEFAULT_SETTINGS } from "./dom-utils.js";
import { store, openJobPdfDoc } from "./storage.js";
import { hasApiAccess, ensureLiveModels, parseJsonLoose, PROVIDERS } from "./ai-client.js";
import { ensureLazyBookDiagramsChecked, renderPage } from "./doc-extractor.js";

export const VISION_OCR_SYSTEM = `You are a precise medical slide & diagram reader for 1st-year medical lectures (Anatomy, Histology, Physiology, Biochemistry, Genetics).
Read the attached lecture slide image(s) thoroughly:
1. Extract ALL visible English headings, bullet points, table rows, and equations accurately.
2. Read ALL diagram labels, arrows, anatomical structures, histological features, or biochemical steps shown in figures, and add a brief [Diagram Summary: ...] in English describing how the arrows/labels connect.
Return STRICT JSON ONLY:
{"slides":[{"slide":1,"extracted_text":"Full structured English text + [Diagram Summary: ...]"}]}`;

let getPickedRef = () => null;
let getSettingsRef = () => DEFAULT_SETTINGS;

export function configureVisionOcr({ getPicked, getSettings }) {
  if (typeof getPicked === "function") getPickedRef = getPicked;
  if (typeof getSettings === "function") getSettingsRef = getSettings;
}

// ZERO LINE-TRUNCATION: Reads full scanned textbook pages, multi-row tables, and diagram labels!
export async function ensureSlidesReadyForTools(targetSlideNums = null, onStatus = null, { onlyMissingText = false } = {}) {
  const picked = getPickedRef();
  if (!picked) return [];
  const job = picked.job;
  const pages = picked.analyzedPages || [];
  const readDiag = $("#opt-read-diagrams")?.checked ?? true;
  const targetSet = targetSlideNums ? new Set(targetSlideNums) : null;

  // If this is a Large Book (>120 pages), run lazy diagram detection ONLY on the target chapter pages first!
  const needLazyCheck = pages.filter(p => (!targetSet || targetSet.has(p.n)) && p.lazyDiagUnchecked);
  if (needLazyCheck.length && picked.fileKind === "pdf") {
    const docForLazy = await openJobPdfDoc(job?.id);
    if (docForLazy) {
      try {
        await ensureLazyBookDiagramsChecked(docForLazy, needLazyCheck);
        if (job) await store.putPages(job.id, pages);
      } finally {
        try { await docForLazy.destroy(); } catch {}
      }
    }
  }

  const needOcrPages = pages.filter(p => {
    if (targetSet && !targetSet.has(p.n)) return false;
    if (p.ocrText) return false;
    if (p.slideType === "pure_image") return true;
    if (!readDiag || p.slideType !== "diagram_text") return false;
    // Smart Conditional OCR: Read diagram slides even when they carry titles/bullets (< 550 chars)!
    return onlyMissingText ? ((p.chars || 0) < 550) : true;
  });

  if (needOcrPages.length && hasApiAccess()) {
    await ensureLiveModels(false);
    const s = getSettingsRef();
    const visModel = s.lanes[0].model;
    let pdfDoc = null;
    if (picked.fileKind === "pdf") {
      pdfDoc = await openJobPdfDoc(job?.id);
    }

    try {
      let doneCount = 0;
      if (onStatus) onStatus(`🔍 بنقرأ الصور والرسومات الصماء بالذكاء البصري (0 / ${needOcrPages.length})…`);
      const groups = [];
      for (let i = 0; i < needOcrPages.length; i += 4) groups.push(needOcrPages.slice(i, i + 4));

      const runGroup = async grp => {
        const labeledImages = [];
        for (const p of grp) {
          let imgRec = job ? await store.getImage(job.id, p.n) : null;
          if (!imgRec && pdfDoc) {
            const rendered = await renderPage(pdfDoc, p.n, 880, 0.72);
            if (job) await store.putImage(job.id, p.n, rendered);
            imgRec = { bytes: rendered.jpeg };
          }
          if (imgRec?.bytes) labeledImages.push({ slide: p.n, bytes: imgRec.bytes });
        }
        if (!labeledImages.length) return;
        try {
          const res = await PROVIDERS.openrouter.generate({
            model: visModel,
            fallbacks: [visModel],
            costCat: "ocr",
            system: VISION_OCR_SYSTEM,
            text: `Extract ALL medical text, paragraphs, tables, and diagram arrow labels completely without skipping any line for slides: ${grp.map(x => x.n).join(", ")}`,
            labeledImages,
            maxTokens: 5200,
            timeoutMs: 52000
          });
          const parsed = parseJsonLoose(res.text);
          for (const item of parsed.slides || []) {
            const pg = grp.find(x => x.n === Number(item.slide));
            if (pg && item.extracted_text) {
              pg.ocrText = String(item.extracted_text).trim();
              if (!pg.segments?.length && pg.ocrText) {
                const lines = pg.ocrText
                  .split(/\n+/)
                  .map(l => l.replace(/^[-*•]\s*/, "").trim())
                  .filter(l => l.length >= 2)
                  .slice(0, 30);
                pg.segments = lines.map((en, idx) => ({
                  id: `p${pg.n}s${idx + 1}`,
                  en,
                  kind: idx === 0 && en.split(/\s+/).length <= 10 ? "title" : "text"
                }));
                pg.chars = pg.ocrText.length;
              }
            }
          }
        } catch (e) { console.warn("[MIA OCR]", e?.message || e); }
        doneCount += grp.length;
        if (onStatus) onStatus(`🔍 بنقرأ الصور والرسومات (${Math.min(doneCount, needOcrPages.length)} / ${needOcrPages.length})…`);
      };

      for (let i = 0; i < groups.length; i += 6) {
        await Promise.all(groups.slice(i, i + 6).map(runGroup));
      }

      if (job) {
        await store.putPages(job.id, pages);
      }
    } finally {
      if (pdfDoc) { try { await pdfDoc.destroy(); } catch {} }
    }
  }

  picked.slides = pages.map(p => {
    const baseText = (p.segments || []).map(s => s.en).join("\n");
    const extra = [
      p.ocrText && p.slideType !== "pure_image" ? `[Diagram & Visual Labels]: ${p.ocrText}` : (p.ocrText || ""),
      p.speakerNotes ? `[Lecturer Notes]: ${p.speakerNotes}` : ""
    ].filter(Boolean).join("\n");
    const combined = [baseText, extra].filter(Boolean).join("\n").trim();
    return { n: p.n, text: combined, hasDiagram: !!(p.hasDiagram || p.slideType === "pure_image") };
  });
  return picked.slides;
}

// Ensure slide image exists in IndexedDB & return ObjectURL (for Master Class diagrams & Translate Me)
const urls = new Map();
export function revokeUrls() {
  for (const u of urls.values()) { try { URL.revokeObjectURL(u); } catch {} }
  urls.clear();
}

export async function getSlideImageUrl(jobId, slideNum, pdfDocOpt = null) {
  const key = jobId + ":" + slideNum;
  if (urls.has(key)) return urls.get(key);
  let img = await store.getImage(jobId, slideNum);
  if (!img && pdfDocOpt) {
    try {
      const rendered = await renderPage(pdfDocOpt, slideNum, DEFAULT_SETTINGS.imageLongEdge, 0.78);
      await store.putImage(jobId, slideNum, rendered);
      img = { bytes: rendered.jpeg };
    } catch {}
  }
  if (!img?.bytes) return null;
  const u = URL.createObjectURL(new Blob([img.bytes], { type: "image/jpeg" }));
  urls.set(key, u);
  return u;
}
