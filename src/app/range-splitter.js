// ==================== APP: UNIFIED SMART PAGE SPLITTER & ZERO-SKIP RANGE CONTROLLER ====================
import { $, el } from "../core/dom-utils.js";
import { store } from "../core/storage.js";
import { appState } from "../state.js";

const RANGE_IDS = [
  ["#hub-from", "#hub-to"],
  ["#tm-from", "#tm-to"],
  ["#mc-from", "#mc-to"],
  ["#zt-from", "#zt-to"],
  ["#ex-from", "#ex-to"]
];

let onTmRangeChangeRef = null;

export function createRangeSplitter({ onTmRangeChange } = {}) {
  onTmRangeChangeRef = onTmRangeChange || null;

  function initRangeSplitter(totalPages) {
    const total = Math.max(1, Number(totalPages) || 1);
    const defaultChunk = total > 25 ? 20 : 0;
    appState.range = {
      total,
      chunkSize: defaultChunk,
      from: 1,
      to: defaultChunk > 0 ? Math.min(total, defaultChunk) : total
    };
    syncAllRangeUIs();
  }

  function setRangeSelection(fromVal, toVal, { chunkSize = undefined } = {}) {
    const total = Math.max(1, appState.range.total || appState.picked?.pages || 1);
    if (chunkSize !== undefined) appState.range.chunkSize = chunkSize;
    const f = Math.max(1, Math.min(total, parseInt(fromVal, 10) || 1));
    const t = Math.max(f, Math.min(total, parseInt(toVal, 10) || total));
    appState.range.from = f;
    appState.range.to = t;
    syncAllRangeUIs();
  }

  async function syncAllRangeUIs() {
    const total = Math.max(1, appState.range.total || appState.picked?.pages || 1);
    const { chunkSize, from, to } = appState.range;
    const count = to - from + 1;
    const focusTxt = (from === 1 && to === total)
      ? `المحاضرة كاملة (${total} سلايد)`
      : `سلايد ${from}–${to} (${count} سلايد)`;

    for (const [fId, tId] of RANGE_IDS) {
      if ($(fId)) { $(fId).max = total; $(fId).value = from; }
      if ($(tId)) { $(tId).max = total; $(tId).value = to; }
    }
    for (const pId of ["#hub-range-pill", "#tm-range-pill", "#mc-range-pill", "#zt-range-pill", "#ex-range-pill"]) {
      if ($(pId)) $(pId).textContent = focusTxt;
    }
    if ($("#hub-est-cost")) {
      const estTm = (count * 0.00055).toFixed(4);
      const estMc = (count * 0.00045).toFixed(4);
      const estZt = (count * 0.00026).toFixed(4);
      const estEx = (Math.min(20, Math.max(10, count)) * 0.00022).toFixed(4);
      $("#hub-est-cost").textContent = `💰 التكلفة التقريبية (${from}–${to}): ترجم لي ~$${estTm} · اشرح لي ~$${estMc} · SMART ~$${estZt} · اختبرني ~$${estEx}`;
    }

    const partKey = `${from}-${to}`;
    const hasSavedMc = Boolean(appState.picked?.job?.mcParts?.[partKey]?.concepts?.length);
    const hasSavedZt = Boolean(appState.picked?.job?.smartParts?.[partKey]?.items?.length);
    if ($("#mc-open-saved-btn")) $("#mc-open-saved-btn").hidden = !hasSavedMc;
    if ($("#zt-open-saved-btn")) $("#zt-open-saved-btn").hidden = !hasSavedZt;

    const arrowSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>`;
    if ($("#tm-start-range")) $("#tm-start-range").innerHTML = `<span>ابدأ الترجمة (${from}–${to})</span>${arrowSvg}`;
    if ($("#mc-run") && !$("#mc-run").disabled) {
      $("#mc-run").innerHTML = `<span>${hasSavedMc ? `إعادة توليد الشرح (${from}–${to})` : `اشرح الجزء (${from}–${to})`}</span>${arrowSvg}`;
    }
    if ($("#zt-run") && !$("#zt-run").disabled) {
      $("#zt-run").innerHTML = `<span>${hasSavedZt ? `إعادة بناء خطة SMART (${from}–${to})` : `ابنِ خطة SMART (${from}–${to})`}</span>${arrowSvg}`;
    }

    const doneTmSet = appState.picked?.job?.id ? new Set(await store.doneSlides(appState.picked.job.id)) : new Set();
    const mcParts = appState.picked?.job?.mcParts || {};
    const ztParts = appState.picked?.job?.smartParts || {};

    const renderGroup = prefix => {
      const sizesBox = $(`#${prefix}-range-sizes`);
      const partsBox = $(`#${prefix}-range-parts`);
      if (!partsBox) return;
      if (sizesBox) sizesBox.innerHTML = "";
      partsBox.innerHTML = "";

      const isFullActive = (from === 1 && to === total);
      const fullKey = `1-${total}`;
      const isFullDone = prefix === "tm"
        ? (total > 0 && doneTmSet.size >= total)
        : prefix === "mc"
          ? Boolean(mcParts[fullKey]?.concepts?.length)
          : prefix === "zt"
            ? Boolean(ztParts[fullKey]?.items?.length)
            : false;

      partsBox.append(el("button", {
        type: "button",
        class: "r-part-btn" + (isFullActive ? " active" : "") + (isFullDone ? " done" : ""),
        text: `${isFullDone ? "✓ " : ""}المحاضرة كاملة (${total})`,
        onclick: () => setRangeSelection(1, total, { chunkSize: total > 25 ? (chunkSize || 20) : 0 })
      }));

      const partStep = chunkSize > 0 ? chunkSize : (total > 12 ? 15 : 0);
      if (partStep > 0 && total > partStep) {
        const numParts = Math.ceil(total / partStep);
        for (let i = 0; i < numParts; i++) {
          const pf = i * partStep + 1;
          const pt = Math.min(total, (i + 1) * partStep);
          const isActive = (from === pf && to === pt) && !(pf === 1 && pt === total);
          const key = `${pf}-${pt}`;

          let isDone = false;
          if (prefix === "tm") {
            let allIn = true;
            for (let n = pf; n <= pt; n++) if (!doneTmSet.has(n)) { allIn = false; break; }
            isDone = allIn;
          } else if (prefix === "mc") {
            isDone = Boolean(mcParts[key]?.concepts?.length);
          } else if (prefix === "zt") {
            isDone = Boolean(ztParts[key]?.items?.length);
          }

          partsBox.append(el("button", {
            type: "button",
            class: "r-part-btn" + (isActive ? " active" : "") + (isDone ? " done" : ""),
            text: `${isDone ? "✓ " : ""}الجزء ${i + 1} (${pf}–${pt})`,
            onclick: () => {
              setRangeSelection(pf, pt);
              if (prefix === "tm") onTmRangeChangeRef?.();
            }
          }));
        }
      }
    };

    for (const pfx of ["hub", "tm", "mc", "zt", "ex"]) renderGroup(pfx);
  }

  for (const [fId, tId] of RANGE_IDS) {
    $(fId)?.addEventListener("change", () => setRangeSelection($(fId).value, $(tId).value));
    $(tId)?.addEventListener("change", () => setRangeSelection($(fId).value, $(tId).value));
  }

  for (const btn of document.querySelectorAll("[data-toggle-range]")) {
    btn.onclick = () => {
      const box = document.getElementById(btn.dataset.toggleRange);
      if (!box) return;
      const open = box.classList.toggle("show-custom");
      btn.textContent = open ? "إخفاء التحديد المخصص ▴" : "تحديد صفحات معينة ▾";
    };
  }

  return { initRangeSplitter, setRangeSelection, syncAllRangeUIs };
}
