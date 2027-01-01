// ==================== TEST ME: EXAM SESSION PERSISTENCE, ANSWER RESOLVER & IMAGE WARMER ====================
import { store, openJobPdfDoc } from "../../core/storage.js";
import { getSlideImageUrl } from "../../core/vision-ocr.js";
import { appState } from "../../state.js";

export function resolveAnswerIndex(q, baseOpts) {
  const raw = q?.answer_index !== undefined && q?.answer_index !== null ? q.answer_index : q?.answer;
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0 && raw < baseOpts.length) {
    return Math.floor(raw);
  }
  const str = String(raw ?? "").trim();
  if (/^\d+$/.test(str)) {
    const n = Number(str);
    if (n >= 0 && n < baseOpts.length) return n;
  }
  const ltrMatch = str.match(/^([A-Da-d])(?:\b|[.)\-:])/);
  if (ltrMatch) {
    const idx = "ABCD".indexOf(ltrMatch[1].toUpperCase());
    if (idx >= 0 && idx < baseOpts.length) return idx;
  }
  if (baseOpts.length === 2 && /^(true|false)$/i.test(str)) {
    return /^true$/i.test(str) ? 0 : 1;
  }
  const low = str.toLowerCase();
  if (low) {
    const txtIdx = baseOpts.findIndex(o => {
      const ol = String(o || "").toLowerCase();
      return ol === low || ol.includes(low) || (ol.length >= 4 && low.includes(ol));
    });
    if (txtIdx >= 0) return txtIdx;
  }
  return 0;
}

export async function saveExamSession(examState) {
  if (!appState.picked?.job || !examState.questions.length) return;
  appState.picked.job.examSession = {
    questions: examState.questions,
    answers: examState.answers,
    flags: [...examState.flags],
    curIdx: examState.curIdx,
    submitted: examState.submitted,
    feedback: examState.feedback,
    allowTr: examState.allowTr,
    startTime: examState.startTime,
    elapsedSec: examState.elapsedSec || 0,
    limitSec: examState.limitSec,
    remSec: examState.remSec,
    title: examState.title,
    from: examState.from,
    to: examState.to,
    isRemedial: examState.isRemedial
  };
  await store.saveJob(appState.picked.job, true);
}

export async function loadExamSlideImages(slideNums) {
  const imgMap = new Map();
  if (!appState.picked?.job || !slideNums?.length) return imgMap;
  const uniqueNums = [...new Set(slideNums.map(Number).filter(n => n >= 1))];
  if (!uniqueNums.length) return imgMap;
  let pdfDoc = null;
  if (appState.picked.fileKind === "pdf") {
    try { pdfDoc = await openJobPdfDoc(appState.picked.job.id); } catch {}
  }
  try {
    for (const sn of uniqueNums) {
      const u = await getSlideImageUrl(appState.picked.job.id, sn, pdfDoc);
      if (u) imgMap.set(sn, u);
    }
  } finally {
    if (pdfDoc) { try { await pdfDoc.destroy(); } catch {} }
  }
  return imgMap;
}
