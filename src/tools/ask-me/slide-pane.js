// ==================== ASK ME: SLIDE VIEWER SIDE-PANEL & IMAGE ATTACHMENT CONTROLLER ====================
import { $, el, toast, b64, DEFAULT_SETTINGS } from "../../core/dom-utils.js";
import { store, openJobPdfDoc } from "../../core/storage.js";
import { renderPage, imageFileToJpeg } from "../../core/doc-extractor.js";
import { getSlideImageUrl } from "../../core/vision-ocr.js";
import { appState } from "../../state.js";

export function createAskSlidePane({ getSlidesCache, isBusy, onExplainSlide }) {
  let curSlide = 1;
  let attachment = null;
  let pdfDoc = null;

  async function ensureAskPdfDoc() {
    if (pdfDoc) return pdfDoc;
    if (appState.picked?.fileKind === "pdf") {
      try { pdfDoc = await openJobPdfDoc(appState.picked.job?.id); } catch {}
    }
    return pdfDoc;
  }

  async function destroyPdfDoc() {
    if (pdfDoc) { try { await pdfDoc.destroy(); } catch {} pdfDoc = null; }
  }

  async function renderSlideViewer(slideNum) {
    if (!appState.picked) return;
    const total = appState.picked.pages || 1;
    curSlide = Math.max(1, Math.min(total, Number(slideNum) || 1));
    const sel = $("#ask-sl-select");
    if (sel.options.length !== total) {
      sel.innerHTML = "";
      for (let i = 1; i <= total; i++) sel.append(el("option", { value: String(i), text: `Slide ${i} / ${total}` }));
    }
    sel.value = String(curSlide);
    $("#ask-sl-prev").disabled = curSlide <= 1;
    $("#ask-sl-next").disabled = curSlide >= total;

    const cache = getSlidesCache();
    const slObj = (cache.length ? cache : appState.picked.slides || []).find(s => s.n === curSlide);
    $("#ask-sl-txt").textContent = slObj?.text || "(سلايد بصري / رسمة)";

    const imgBox = $("#ask-sl-img-box"), imgEl = $("#ask-sl-img");
    const doc = await ensureAskPdfDoc();
    const u = appState.picked.job ? await getSlideImageUrl(appState.picked.job.id, curSlide, doc) : null;
    if (u) { imgEl.src = u; imgBox.hidden = false; }
    else { imgBox.hidden = true; }
  }

  async function openSlideViewer(slideNum = curSlide) {
    $("#ask-slide-pane").hidden = false;
    const lbl = $("#ask-toggle-slides span");
    if (lbl) lbl.textContent = "إخفاء السلايدات";
    await renderSlideViewer(slideNum);
  }

  function closeSlideViewer() {
    $("#ask-slide-pane").hidden = true;
    const lbl = $("#ask-toggle-slides span");
    if (lbl) lbl.textContent = "السلايدات";
  }

  async function buildSlideAttachment(slideNum) {
    if (!appState.picked?.job) return null;
    let imgRec = await store.getImage(appState.picked.job.id, slideNum);
    if (!imgRec) {
      const doc = await ensureAskPdfDoc();
      if (doc) {
        try {
          const r = await renderPage(doc, slideNum, DEFAULT_SETTINGS.modelImageEdge, 0.76);
          await store.putImage(appState.picked.job.id, slideNum, r);
          imgRec = { bytes: r.jpeg };
        } catch {}
      }
    }
    if (!imgRec?.bytes) return { label: `Slide ${slideNum}`, slideNum, dataUrl: null };
    return { label: `صورة ونص Slide ${slideNum}`, slideNum, dataUrl: "data:image/jpeg;base64," + b64(imgRec.bytes) };
  }

  function renderAttachmentBar() {
    const bar = $("#ask-att-bar");
    bar.innerHTML = "";
    if (!attachment) { bar.hidden = true; return; }
    bar.hidden = false;
    bar.append(el("div", { class: "ask-att-pill" },
      el("span", { text: attachment.label }),
      el("button", { type: "button", text: "✕", title: "إزالة المرفق", onclick: () => { attachment = null; renderAttachmentBar(); } })
    ));
  }

  async function attachImageFile(file) {
    if (!file) return;
    try {
      const comp = await imageFileToJpeg(file, 960, 0.78);
      attachment = {
        label: `صورة مرفقة (${file.name || "Screenshot"})`,
        slideNum: null,
        dataUrl: "data:image/jpeg;base64," + b64(comp.jpeg)
      };
      renderAttachmentBar();
      $("#chat-input").focus();
      toast("تم إرفاق الصورة — اسأل دكتور المادة عنها");
    } catch {
      toast("تعذّر قراءة الصورة المرفقة", "warn");
    }
  }

  function bindEvents() {
    $("#ask-toggle-slides").onclick = async () => {
      if ($("#ask-slide-pane").hidden) await openSlideViewer(curSlide);
      else closeSlideViewer();
    };
    $("#ask-side-close").onclick = closeSlideViewer;
    $("#ask-sl-prev").onclick = () => renderSlideViewer(curSlide - 1);
    $("#ask-sl-next").onclick = () => renderSlideViewer(curSlide + 1);
    $("#ask-sl-select").onchange = e => renderSlideViewer(Number(e.target.value));

    $("#ask-attach-slide-btn").onclick = async () => {
      if (!appState.picked) return;
      if ($("#ask-slide-pane").hidden) await openSlideViewer(curSlide);
      attachment = await buildSlideAttachment(curSlide);
      renderAttachmentBar();
      $("#chat-input").focus();
      toast(`تم إرفاق Slide ${curSlide} بالصورة — اكتب سؤالك عنه`);
    };

    $("#ask-explain-this-slide").onclick = async () => {
      if (isBusy() || !appState.picked) return;
      attachment = await buildSlideAttachment(curSlide);
      renderAttachmentBar();
      if (window.innerWidth <= 860) closeSlideViewer();
      onExplainSlide?.(curSlide);
    };

    $("#ask-img-input").onchange = e => {
      const f = e.target.files?.[0];
      if (f) attachImageFile(f);
      e.target.value = "";
    };
    $("#chat-input").addEventListener("paste", e => {
      const items = e.clipboardData?.items || [];
      for (const it of items) {
        if (it.type.startsWith("image/")) {
          e.preventDefault();
          attachImageFile(it.getAsFile());
          break;
        }
      }
    });
  }

  return {
    bindEvents,
    ensureAskPdfDoc,
    destroyPdfDoc,
    renderSlideViewer,
    openSlideViewer,
    buildSlideAttachment,
    renderAttachmentBar,
    getAttachment: () => attachment,
    setAttachment: val => { attachment = val; renderAttachmentBar(); },
    resetState: () => { curSlide = 1; attachment = null; renderAttachmentBar(); }
  };
}
