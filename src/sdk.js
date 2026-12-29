/**
 * MIA Study · Lecture Hub — Headless Pure-JS SDK Entry Point
 * ==========================================================
 * Import individual tool engines cleanly into any larger web app
 * (React, Next.js, Vue, Vite, or Vanilla ESM) without pulling in
 * the standalone HTML views:
 *
 *   import {
 *     translateMe,
 *     masterClass,
 *     smartPlan,
  zatouna,
 *     testMe,
 *     askMe,
 *     core
 *   } from "./src/sdk.js";
 */

import * as translateMeEngine from "./tools/translate-me/engine.js";
import * as masterClassEngine from "./tools/master-class/engine.js";
import * as smartPlanEngine from "./tools/smart-plan/engine.js";
import * as testMeEngine from "./tools/test-me/engine.js";
import * as askMeEngine from "./tools/ask-me/engine.js";

import * as aiClient from "./core/ai-client.js";
import * as costLedger from "./core/cost-ledger.js";
import * as docExtractor from "./core/doc-extractor.js";
import * as pdfExporter from "./core/pdf-exporter.js";
import * as speech from "./core/speech.js";
import * as storage from "./core/storage.js";
import * as textBidi from "./core/text-bidi.js";
import * as visionOcr from "./core/vision-ocr.js";
import * as workerPool from "./core/worker-pool.js";
import { appState, createToolAbortController, abortActiveTool } from "./state.js";

export const SDK_VERSION = "2.0.0";

/** Namespaced pure AI engines for all 5 flagship MIA Study tools */
export const translateMe = translateMeEngine;
export const masterClass = masterClassEngine;
export const smartPlan = smartPlanEngine;
export const zatouna = smartPlanEngine;
export const testMe = testMeEngine;
export const askMe = askMeEngine;

/** Shared core infrastructure (OpenRouter client, RAG/BiDi, PDF, OCR, Storage, Cost Ledger) */
export const core = {
  aiClient,
  costLedger,
  docExtractor,
  pdfExporter,
  speech,
  storage,
  textBidi,
  visionOcr,
  workerPool,
  state: { appState, createToolAbortController, abortActiveTool }
};

export default {
  version: SDK_VERSION,
  translateMe,
  masterClass,
  smartPlan,
  zatouna,
  testMe,
  askMe,
  core
};
