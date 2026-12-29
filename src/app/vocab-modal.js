// ==================== APP: INTERACTIVE MEDICAL VOCABULARY & FLASHCARDS MODAL ====================
import { $, el, toast } from "../core/dom-utils.js";
import { norm } from "../core/text-bidi.js";
import { speakEn, makeSpkBtn } from "../core/speech.js";
import { store } from "../core/storage.js";
import { appState } from "../state.js";

let VOCAB_TERMS = [];
let VOCAB_IDX = 0;

export async function refreshVocabAvailability() {
  VOCAB_TERMS = [];
  if (!appState.picked?.job?.id) {
    $("#hub-vocab-strip").hidden = true;
    $("#btn-open-vocab").hidden = true;
    return;
  }
  const slides = await store.allSlides(appState.picked.job.id);
  const seen = new Set();
  for (const sl of slides) {
    for (const t of sl.terms || []) {
      const k = norm(t.en);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      VOCAB_TERMS.push({ en: t.en, ar: t.ar, slide: sl.n });
    }
  }
  const hasTerms = VOCAB_TERMS.length > 0;
  $("#hub-vocab-strip").hidden = !hasTerms;
  $("#btn-open-vocab").hidden = !hasTerms;
  if ($("#btn-tm-vocab")) $("#btn-tm-vocab").disabled = !hasTerms;
  if (hasTerms) {
    $("#hub-vocab-count").textContent = `${VOCAB_TERMS.length} مصطلح طبي مستخرج من المحاضرة جاهز للنطق الصوتي والمراجعة بالكروت`;
  }
}

function renderVocabFlashcard() {
  if (!VOCAB_TERMS.length) return;
  VOCAB_IDX = ((VOCAB_IDX % VOCAB_TERMS.length) + VOCAB_TERMS.length) % VOCAB_TERMS.length;
  const item = VOCAB_TERMS[VOCAB_IDX];
  $("#vfc-en").textContent = item.en;
  $("#vfc-ar").textContent = item.ar;
  $("#vfc-ar").hidden = true;
  $("#vfc-hint").textContent = `مصطلح ${VOCAB_IDX + 1} من ${VOCAB_TERMS.length} (Slide ${item.slide}) · اضغط على الكارت لإظهار المعنى`;
}

function renderVocabList(filter = "") {
  const box = $("#vocab-list");
  box.innerHTML = "";
  const q = filter.trim().toLowerCase();
  const list = q ? VOCAB_TERMS.filter(t => t.en.toLowerCase().includes(q) || t.ar.includes(q)) : VOCAB_TERMS;
  for (const t of list) {
    box.append(el("div", { class: "vocab-row" },
      el("div", { class: "vocab-row-ar", text: t.ar }),
      el("div", { class: "vocab-row-en" },
        el("span", { text: t.en }),
        makeSpkBtn(t.en)
      )
    ));
  }
}

export function openVocabModal() {
  if (!VOCAB_TERMS.length) {
    toast("ترجم المحاضرة الأول بـ Translate Me عشان نستخرج قاموس مصطلحاتها", "warn");
    return;
  }
  VOCAB_IDX = 0;
  renderVocabFlashcard();
  $("#vocab-search").value = "";
  renderVocabList("");
  $("#vocab-modal").hidden = false;
}

export function initVocabModalUI() {
  $("#hub-open-vocab-btn").onclick = openVocabModal;
  $("#btn-open-vocab").onclick = openVocabModal;
  $("#btn-tm-vocab").onclick = openVocabModal;
  $("#vocab-close").onclick = () => { $("#vocab-modal").hidden = true; };
  $("#vocab-modal").onclick = e => { if (e.target.id === "vocab-modal") $("#vocab-modal").hidden = true; };
  $("#vocab-fc").onclick = () => { $("#vfc-ar").hidden = !$("#vfc-ar").hidden; };
  $("#vfc-prev").onclick = () => { VOCAB_IDX--; renderVocabFlashcard(); };
  $("#vfc-next").onclick = () => { VOCAB_IDX++; renderVocabFlashcard(); };
  $("#vfc-speak").onclick = e => { if (VOCAB_TERMS[VOCAB_IDX]) speakEn(VOCAB_TERMS[VOCAB_IDX].en, e); };
  $("#vocab-search").oninput = e => renderVocabList(e.target.value);
}
