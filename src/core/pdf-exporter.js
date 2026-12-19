// ==================== CORE: UNIVERSAL PRINT & DIRECT MOBILE .PDF EXPORTER ====================
import { el, toast, isInAppWebView } from "./dom-utils.js";

// Safe Cross-Browser & Mobile Print Helper (Fixes the 1500ms premature cleanup bug!)
export function safeTriggerPrint({ bodyClass, styleId, pageCss, statusEl, statusMsg }) {
  if (isInAppWebView()) {
    toast("⚠️ متصفح التطبيق الداخلي (واتساب/تليجرام) يمنع حفظ الـ PDF — افتح الموقع في Chrome أو Safari، ومحاضرتك محفوظة!", "warn", 6000);
  }
  if (statusEl && statusMsg) statusEl.textContent = statusMsg;
  document.body.classList.add(bodyClass);
  let pgStyle = document.getElementById(styleId);
  if (!pgStyle) {
    pgStyle = document.createElement("style");
    pgStyle.id = styleId;
    pgStyle.textContent = pageCss;
    document.head.appendChild(pgStyle);
  }

  const startedAt = Date.now();
  let cleaned = false;
  const mql = window.matchMedia ? window.matchMedia("print") : null;

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    document.body.classList.remove(bodyClass);
    document.getElementById(styleId)?.remove();
    window.removeEventListener("afterprint", cleanup);
    window.removeEventListener("focus", onFocusBack);
    if (mql?.removeEventListener) mql.removeEventListener("change", onMediaChange);
  };
  const onMediaChange = e => { if (!e.matches && Date.now() - startedAt > 800) cleanup(); };
  const onFocusBack = () => {
    // On mobile browsers where afterprint doesn't fire, wait until focus returns AFTER print preview had time to open
    if (Date.now() - startedAt > 4500) setTimeout(cleanup, 600);
  };

  window.addEventListener("afterprint", cleanup, { once: true });
  window.addEventListener("focus", onFocusBack);
  if (mql?.addEventListener) mql.addEventListener("change", onMediaChange);
  setTimeout(cleanup, 120000);

  requestAnimationFrame(() => {
    setTimeout(() => window.print(), 120);
  });
}

// Lazy-Loaded 1-Click Direct Binary .PDF Downloader (0 KB initial overhead — loads html2canvas + jsPDF ONLY when clicked!)
let DIRECT_PDF_LIBS_PROMISE = null;
function loadScriptOnce(src) {
  return new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = src; s.async = true;
    s.onload = res;
    s.onerror = () => rej(new Error("تعذّر تحميل مكتبة تصدير الـ PDF — تأكد من الإنترنت"));
    document.head.appendChild(s);
  });
}

export async function ensureDirectPdfLibs() {
  if (window.html2canvas && window.jspdf?.jsPDF) return;
  DIRECT_PDF_LIBS_PROMISE ||= (async () => {
    await Promise.all([
      window.html2canvas ? Promise.resolve() : loadScriptOnce("https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js"),
      window.jspdf?.jsPDF ? Promise.resolve() : loadScriptOnce("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js")
    ]);
  })();
  await DIRECT_PDF_LIBS_PROMISE;
}

// Universal Height-Measured Flow Paginator for Direct Mobile .PDF (El-Zatouna & Test Me — ZERO empty/orphan/squashed pages!)
export async function exportFlowBlocksToDirectPdf({ blocksSourceEl, footerBrand = "MIA Study", fileName = "MIA_Study.pdf", statusEl = null, btnEl = null }) {
  const origTxt = btnEl?.textContent || "";
  if (btnEl) btnEl.disabled = true;
  try {
    if (statusEl) statusEl.textContent = "⏳ بنحمّل محرك تصدير ملف الـ PDF المباشر…";
    await ensureDirectPdfLibs();
    if (!blocksSourceEl) throw new Error("لا يوجد محتوى جاهز للتصدير");
    const rawBlocks = [...blocksSourceEl.children].filter(n => n.nodeType === 1);
    if (!rawBlocks.length) throw new Error("لا توجد عناصر جاهزة للتصدير");

    const PAGE_W = 794;
    const PAGE_H = 1122;
    const PAD_X = 32;
    const PAD_Y = 26;
    const CONTENT_MAX_H = PAGE_H - PAD_Y * 2 - 36;

    // CRITICAL: Measure container has min-height:0 / height:auto so scrollHeight reflects ACTUAL content height!
    const measureHost = el("div", {
      style: `position:fixed;left:-9999px;top:0;z-index:-1;background:#FFFFFF;width:${PAGE_W}px;direction:rtl;`
    });
    document.body.appendChild(measureHost);

    const makeMeasureBox = () => el("div", {
      class: blocksSourceEl.className || "zt-pdf-doc",
      style: `width:${PAGE_W}px;padding:0 ${PAD_X}px;margin:0;min-height:0;height:auto;background:#FFFFFF;box-sizing:border-box;direction:rtl;`
    });

    const packedGroups = [];
    try {
      let curBox = makeMeasureBox();
      measureHost.appendChild(curBox);

      for (let i = 0; i < rawBlocks.length; i++) {
        const clone = rawBlocks[i].cloneNode(true);
        clone.querySelectorAll(".no-print, .spk-btn, .tm-ask-slide-btn").forEach(n => n.remove());
        curBox.appendChild(clone);

        const isHeader = clone.classList.contains("zt-pdf-sec-hdr") || clone.classList.contains("exp-hdr") || clone.classList.contains("mc-flow-sec-hdr");
        const hNow = curBox.scrollHeight;
        const overflows = hNow > CONTENT_MAX_H || (isHeader && hNow > CONTENT_MAX_H - 110);

        if (overflows && curBox.children.length > 1) {
          curBox.removeChild(clone);
          packedGroups.push([...curBox.children]);
          curBox = makeMeasureBox();
          measureHost.innerHTML = "";
          measureHost.appendChild(curBox);
          curBox.appendChild(clone);
        }
      }
      if (curBox.children.length) packedGroups.push([...curBox.children]);

      const { jsPDF } = window.jspdf;
      const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
      const totalPages = packedGroups.length;

      for (let p = 0; p < totalPages; p++) {
        if (btnEl) btnEl.textContent = `⏳ صفحة ${p + 1}/${totalPages}…`;
        if (statusEl) statusEl.textContent = `📲 جاري تجهيز صفحة ${p + 1} من ${totalPages}…`;
        measureHost.innerHTML = "";

        const sheet = el("div", {
          class: blocksSourceEl.className || "zt-pdf-doc",
          style: `width:${PAGE_W}px;min-height:${PAGE_H}px;padding:${PAD_Y}px ${PAD_X}px 20px;background:#FFFFFF;box-sizing:border-box;display:flex;flex-direction:column;justify-content:space-between;direction:rtl;`
        });
        const bodyWrap = el("div", { style: "flex:1;" });
        for (const node of packedGroups[p]) bodyWrap.appendChild(node);
        sheet.appendChild(bodyWrap);
        sheet.appendChild(el("div", {
          style: "margin-top:12px;padding-top:7px;border-top:1px solid #E2E8F0;display:flex;justify-content:space-between;align-items:center;font-size:10.5px;color:#64748B;font-weight:600;"
        },
          el("span", { text: footerBrand }),
          el("span", { text: `صفحة ${p + 1} من ${totalPages}` })
        ));

        measureHost.appendChild(sheet);
        await new Promise(r => requestAnimationFrame(() => setTimeout(r, 25)));

        const canvas = await window.html2canvas(sheet, {
          scale: 1.75, useCORS: true, backgroundColor: "#FFFFFF", logging: false
        });
        const imgData = canvas.toDataURL("image/jpeg", 0.88);
        const fitScale = Math.min(210 / canvas.width, 297 / canvas.height);
        const drawW = canvas.width * fitScale;
        const drawH = canvas.height * fitScale;
        if (p > 0) pdf.addPage("a4", "portrait");
        pdf.addImage(imgData, "JPEG", (210 - drawW) / 2, 0, drawW, drawH, undefined, "FAST");
        canvas.width = canvas.height = 0;
      }

      const safeName = String(fileName || "MIA_Study").replace(/[\\/:*?"<>|]+/g, "_").slice(0, 70);
      const finalName = safeName.endsWith(".pdf") ? safeName : `${safeName}.pdf`;
      pdf.save(finalName);
      if (statusEl) statusEl.textContent = `✅ تم تنزيل «${finalName}» (${totalPages} صفحات A4 منسّقة) بنجاح!`;
      toast(`✓ تم تنزيل ملف الـ PDF (${totalPages} صفحات) بنجاح!`);
    } finally {
      measureHost.remove();
    }
  } catch (e) {
    if (statusEl) statusEl.textContent = "❌ تعذّر التصدير المباشر: " + e.message;
    toast(e.message || "تعذّر تنزيل الـ PDF", "warn");
  } finally {
    if (btnEl) { btnEl.disabled = false; btnEl.textContent = origTxt; }
  }
}

export async function downloadPagesAsDirectPdf({ pagesContainer, orientation = "portrait", fileName = "MIA_Study.pdf", statusEl = null, btnEl = null }) {
  const origTxt = btnEl?.textContent || "";
  if (btnEl) btnEl.disabled = true;
  try {
    if (statusEl) statusEl.textContent = "⏳ بنحمّل محرك تصدير ملف الـ PDF المباشر…";
    await ensureDirectPdfLibs();
    const pageEls = [...pagesContainer.children].filter(node => node.nodeType === 1);
    if (!pageEls.length) throw new Error("لا توجد صفحات جاهزة للتصدير");

    const pagePxW = orientation === "landscape" ? 1122 : 794;
    const pdfW = orientation === "landscape" ? 297 : 210;
    const pdfH = orientation === "landscape" ? 210 : 297;

    const stageWrap = el("div", {
      style: `position:fixed;left:-9999px;top:0;z-index:-1;background:#fff;width:${pagePxW}px;`
    });
    document.body.appendChild(stageWrap);

    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ orientation, unit: "mm", format: "a4", compress: true });
    let outPageIdx = 0;

    try {
      for (let i = 0; i < pageEls.length; i++) {
        if (btnEl) btnEl.textContent = `⏳ صفحة ${i + 1}/${pageEls.length}…`;
        if (statusEl) statusEl.textContent = `📲 جاري تجهيز صفحة ${i + 1} من ${pageEls.length} لملف الـ PDF المباشر…`;
        stageWrap.innerHTML = "";
        const clone = pageEls[i].cloneNode(true);
        clone.querySelectorAll(".no-print, .spk-btn, .tm-ask-slide-btn").forEach(n => n.remove());
        stageWrap.appendChild(clone);
        await new Promise(r => requestAnimationFrame(() => setTimeout(r, 20)));

        const canvas = await window.html2canvas(clone, {
          scale: 1.7,
          useCORS: true,
          backgroundColor: "#FFFFFF",
          logging: false
        });

        // Preserve EXACT 1:1 aspect ratio (NEVER crush/squash tall pages!)
        const maxOnePagePxH = Math.round(canvas.width * (pdfH / pdfW));
        if (canvas.height <= maxOnePagePxH * 1.06) {
          const imgData = canvas.toDataURL("image/jpeg", 0.86);
          const fit = Math.min(pdfW / canvas.width, pdfH / canvas.height);
          const drawW = canvas.width * fit;
          const drawH = canvas.height * fit;
          if (outPageIdx > 0) pdf.addPage("a4", orientation);
          pdf.addImage(imgData, "JPEG", (pdfW - drawW) / 2, 0, drawW, drawH, undefined, "FAST");
          outPageIdx++;
        } else {
          for (let y = 0; y < canvas.height; y += maxOnePagePxH) {
            const sliceH = Math.min(maxOnePagePxH, canvas.height - y);
            if (sliceH < 40) break;
            const sc = document.createElement("canvas");
            sc.width = canvas.width;
            sc.height = sliceH;
            const sctx = sc.getContext("2d");
            sctx.fillStyle = "#FFFFFF";
            sctx.fillRect(0, 0, sc.width, sc.height);
            sctx.drawImage(canvas, 0, y, canvas.width, sliceH, 0, 0, canvas.width, sliceH);
            const sliceData = sc.toDataURL("image/jpeg", 0.86);
            const drawH = (sliceH / canvas.width) * pdfW;
            if (outPageIdx > 0) pdf.addPage("a4", orientation);
            pdf.addImage(sliceData, "JPEG", 0, 0, pdfW, Math.min(pdfH, drawH), undefined, "FAST");
            sc.width = sc.height = 0;
            outPageIdx++;
          }
        }
        canvas.width = canvas.height = 0;
      }
    } finally {
      stageWrap.remove();
    }

    const safeName = String(fileName || "MIA_Study").replace(/[\\/:*?"<>|]+/g, "_").slice(0, 70);
    const finalName = safeName.endsWith(".pdf") ? safeName : `${safeName}.pdf`;
    pdf.save(finalName);
    if (statusEl) statusEl.textContent = `✅ تم تنزيل ملف «${finalName}» (${outPageIdx} صفحة) مباشرة في جهازك!`;
    toast("✓ تم تنزيل ملف الـ PDF مباشرة بنجاح!");
  } catch (e) {
    if (statusEl) statusEl.textContent = "❌ تعذّر التصدير المباشر: " + e.message;
    toast(e.message || "تعذّر تنزيل الـ PDF", "warn");
  } finally {
    if (btnEl) { btnEl.disabled = false; btnEl.textContent = origTxt; }
  }
}
