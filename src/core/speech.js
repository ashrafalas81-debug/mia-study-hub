// ==================== CORE: FREE OFFLINE MEDICAL TERM PRONUNCIATION (WEB SPEECH API) ====================
import { el, toast } from "./dom-utils.js";

export function speakEn(text, ev) {
  if (ev) { ev.stopPropagation(); ev.preventDefault(); }
  const cleanTxt = String(text || "")
    .replace(/\([^)]*[\u0600-\u06FF][^)]*\)/g, "")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleanTxt) return;
  if (!("speechSynthesis" in window)) {
    toast("متصفحك لا يدعم النطق الصوتي التلقائي", "warn");
    return;
  }
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(cleanTxt);
    u.lang = "en-US";
    u.rate = 0.88; // Slightly slower for clear Latin/medical syllables
    const voices = window.speechSynthesis.getVoices() || [];
    const best = voices.find(v => /^en[-_](US|GB)/i.test(v.lang) && /Google|Natural|Samantha|Microsoft/i.test(v.name))
      || voices.find(v => /^en/i.test(v.lang));
    if (best) u.voice = best;
    window.speechSynthesis.speak(u);
  } catch {}
}

export function makeSpkBtn(text, title = "اسمع النطق الطبي الصحيح") {
  return el("button", { type: "button", class: "spk-btn no-print", title, text: "🔊", onclick: e => speakEn(text, e) });
}

export function prewarmSpeechVoices() {
  if ("speechSynthesis" in window) {
    try { window.speechSynthesis.getVoices(); } catch {}
  }
}
