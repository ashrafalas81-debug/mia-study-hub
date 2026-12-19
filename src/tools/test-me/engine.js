// ==================== TOOL: TEST ME — PURE EXAM PROMPTS & GENERATOR ENGINE ====================
import { ensureLiveModels, parseJsonLoose, PROVIDERS } from "../../core/ai-client.js";

  function exDifficultyInstruction(diff) {
    if (/صعب/.test(diff)) {
      return `HARD / BOARD-LEVEL (DEEP CLINICAL & MECHANISTIC REASONING):
- Test FINE DETAILS, multi-step mechanisms (WHY/HOW), subtle exceptions, anatomical relations, and two-step clinical vignettes.
- STRICT ANTI-GIVEAWAY RULE: All 4 options MUST belong to the EXACT SAME scientific category (e.g., 4 nerves, 4 enzymes, 4 muscles) and MUST have nearly EQUAL word length (within 2-3 words of each other) so the student can NEVER guess the right answer by picking the longest option!`;
    }
    if (/سهل/.test(diff)) {
      return `EASY (FOUNDATIONAL RECALL):
- Test core definitions, main functions, and direct high-yield facts clearly stated in the slides. Keep all 4 options similar in length.`;
    }
    return `MEDIUM (1ST-YEAR MEDICAL FACULTY EXAM STANDARD):
- Mix solid conceptual understanding with practical clinical/applied scenarios and key distinctions from the slides. Keep all 4 options plausible and similar in word length.`;
  }

  function exTypeInstruction(typeKey) {
    if (typeKey === "practical_images") return "100% Visual / Practical Spotter & Diagram-based 4-option MCQs referencing anatomical structures, histological features, arrows, pathways, or charts shown in the attached slide images (tag 'practical').";
    if (typeKey === "mcq_direct") return "100% direct 4-option conceptual MCQs testing core definitions, mechanisms, and distinctions.";
    if (typeKey === "clinical_cases") return "100% short clinical/applied vignette 4-option MCQs ('A patient presents with...' or anatomical/lab scenarios strictly based on the slides).";
    if (typeKey === "traps_tf") return "50% True/False questions (options MUST be exactly ['True', 'False']) and 50% tricky EXCEPT / NOT / 'Which is FALSE' 4-option MCQs.";
    return "Balanced Smart Mix: ~40% direct conceptual understanding MCQs (tag 'understanding'), ~40% short clinical/applied mini-case MCQs (tag 'case'), and ~20% tricky exam-trap MCQs (EXCEPT/NOT, tag 'trap') or True/False (tag 'tf', options ['True','False']).";
  }

  function exTagMeta(t) {
    const map = {
      understanding: ["فهم أساسي", ""],
      practical: ["🔬 سؤال عملي / رسمة", "case"],
      case: ["حالة إكلينيكية", "case"],
      trap: ["تركة امتحان ⚡", "trap"],
      tf: ["صح وغلط", "tf"]
    };
    return map[t] || ["سؤال امتحان", ""];
  }

  function formatSec(sec) {
    const s = Math.max(0, Math.floor(sec));
    return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
  }


  async function callExOR({ role = "quiz", system, prompt, settings, labeledImages = [], reasoningEffort = "minimal", maxTokens = 4800, signal }) {
    await ensureLiveModels(false);
    const s = settings;
    // Primary fast + cost-efficient model (Gemini 3.8 Flash) with automatic fallback to Flash-Lite & Gemini 4 Hydrogen!
    const model = s.lanes[0].model;
    const fallbacks = [...new Set([model, s.lanes[1].model, s.lanes[2].model])];
    const res = await PROVIDERS.openrouter.generate({
      model, fallbacks, costCat: "ex", system, text: prompt, labeledImages, reasoningEffort, maxTokens, temperature: 0.25, signal, timeoutMs: 50000
    });
    return parseJsonLoose(res.text);
  }

export { exDifficultyInstruction, exTypeInstruction, exTagMeta, formatSec, callExOR };
