// ==================== MASTER CLASS: PINCH-TO-ZOOM SLIDE LIGHTBOX ====================
import { el } from "../../core/dom-utils.js";
import { ico } from "./format.js";

export function createMcLightbox(lightboxEl) {
  let lbScale = 1, lbTx = 0, lbTy = 0, lbImg = null, lbPill = null;
  let lbDrag = false, lbX0 = 0, lbY0 = 0, lbPinchD = 0, lbPinchS = 1, lbLastTap = 0;

  const setLbT = () => {
    if (lbImg) lbImg.style.transform = `translate3d(${lbTx}px,${lbTy}px,0) scale(${lbScale})`;
    if (lbPill) lbPill.textContent = `${Math.round(lbScale * 100)}%`;
  };
  const resetLb = () => { lbScale = 1; lbTx = 0; lbTy = 0; setLbT(); };
  const close = () => { lightboxEl.hidden = true; lightboxEl.innerHTML = ""; lbImg = null; lbPill = null; };
  const isOpen = () => !lightboxEl.hidden;

  function open(src, title) {
    if (!src) return;
    lightboxEl.innerHTML = "";
    lbPill = el("span", { class: "mc-lb-pill", text: "100%" });
    const stage = el("div", { class: "mc-lb-stage" });
    lbImg = el("img", { src, alt: title || "Slide", draggable: "false" });
    stage.append(lbImg);

    const bar = el("div", { class: "mc-lb-bar" },
      el("span", { class: "mc-lb-title", text: title || "عرض السلايد" }),
      el("div", { class: "mc-lb-controls" },
        el("button", { type: "button", class: "mc-lb-btn", text: "−", onclick: () => { lbScale = Math.max(0.75, lbScale - 0.4); if (lbScale <= 1) { lbTx = 0; lbTy = 0; } setLbT(); } }),
        lbPill,
        el("button", { type: "button", class: "mc-lb-btn", text: "+", onclick: () => { lbScale = Math.min(4.5, lbScale + 0.4); setLbT(); } }),
        el("button", { type: "button", class: "mc-lb-btn", text: "1:1", onclick: resetLb }),
        el("button", { type: "button", class: "mc-lb-btn close", onclick: close }, ico("close"))
      )
    );

    stage.addEventListener("wheel", e => {
      e.preventDefault();
      lbScale = Math.max(0.75, Math.min(4.5, lbScale + (e.deltaY < 0 ? 0.25 : -0.25)));
      if (lbScale <= 1) { lbTx = 0; lbTy = 0; }
      setLbT();
    }, { passive: false });
    stage.addEventListener("pointerdown", e => {
      if (lbScale > 1 && e.isPrimary) { lbDrag = true; lbX0 = e.clientX - lbTx; lbY0 = e.clientY - lbTy; stage.setPointerCapture?.(e.pointerId); }
    });
    stage.addEventListener("pointermove", e => { if (lbDrag) { lbTx = e.clientX - lbX0; lbTy = e.clientY - lbY0; setLbT(); } });
    stage.addEventListener("pointerup", () => { lbDrag = false; });
    stage.addEventListener("dblclick", () => { if (lbScale > 1.1) resetLb(); else { lbScale = 2.2; setLbT(); } });
    stage.addEventListener("touchstart", e => {
      if (e.touches.length === 2) {
        lbDrag = false;
        lbPinchD = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
        lbPinchS = lbScale;
      } else if (e.touches.length === 1) {
        const now = Date.now();
        if (now - lbLastTap < 280) { if (lbScale > 1.1) resetLb(); else { lbScale = 2.2; setLbT(); } }
        lbLastTap = now;
      }
    }, { passive: true });
    stage.addEventListener("touchmove", e => {
      if (e.touches.length === 2 && lbPinchD > 0) {
        e.preventDefault();
        const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
        lbScale = Math.max(0.75, Math.min(4.5, lbPinchS * (d / lbPinchD)));
        if (lbScale <= 1) { lbTx = 0; lbTy = 0; }
        setLbT();
      }
    }, { passive: false });
    stage.addEventListener("touchend", () => { lbPinchD = 0; }, { passive: true });

    lightboxEl.append(bar, stage);
    lightboxEl.hidden = false;
    resetLb();
  }

  return { open, close, isOpen };
}
