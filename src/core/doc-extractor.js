// ==================== CORE: UNIVERSAL MULTI-FORMAT EXTRACTOR (BARREL) ====================
export {
  normalizePdfText,
  analyzeDocument,
  ensureLazyBookDiagramsChecked,
  computeSummary
} from "./extract/pdf-reader.js";

export {
  renderPage,
  imageFileToJpeg,
  renderSyntheticSlideCard
} from "./extract/image-card.js";

export {
  parsePptxBytes,
  parseDocxBytes,
  parsePlainTextToPages
} from "./extract/office-reader.js";
