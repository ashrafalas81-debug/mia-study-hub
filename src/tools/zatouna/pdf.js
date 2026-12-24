// ==================== TOOL: EL-ZATOUNA — LUXURY EDITORIAL MAGAZINE A4 PDF RENDERER ====================
import { $, el } from "../../core/dom-utils.js";
import { safeTriggerPrint, exportFlowBlocksToDirectPdf } from "../../core/pdf-exporter.js";
import { ZT_ROLE_META, stripZtMarkers, formatZatounaHtml, normalizeZatounaSections } from "./engine.js";

export function buildZatounaPrintBook(ztData, fallbackTitle = "محاضرة طبية") {
  const book = $("#zt-print-book");
  if (!book) return 0;
  book.innerHTML = "";
  const sections = normalizeZatounaSections(ztData);
  if (!sections.length) return 0;

  const lecTitle = stripZtMarkers(ztData.title || fallbackTitle);
  const doc = el("div", { class: "zt-pdf-doc" });

  doc.append(el("div", { class: "zt-pdf-masthead" },
    el("div", { style: "min-width:0;flex:1;" },
      el("span", { class: "zt-pdf-eyebrow", text: "MIA STUDY · EL-ZATOUNA SMART GUIDE" }),
      el("h1", { class: "zt-pdf-title", text: `زتونة المحاضرة: ${lecTitle}` }),
      el("div", { class: "zt-pdf-sub", text: `سلسلة مترابطة ومنظمة لطالب سنة أولى · سلايد ${ztData.from}–${ztData.to}` })
    ),
    el("div", { class: "zt-pdf-count-pill", text: `${(ztData.nodes || []).length} نقطة ذهبية` })
  ));

  if (ztData.threadSummary) {
    doc.append(el("div", {
      class: "zt-pdf-summary",
      html: `<b style="color:#064E3B;">خريطة المحاضرة في سطرين:</b> ${formatZatounaHtml(ztData.threadSummary, { forPdf: true })}`
    }));
  }

  sections.forEach((sec, sIdx) => {
    doc.append(el("div", { class: "zt-pdf-sec-hdr" },
      el("span", { class: "zt-pdf-sec-idx", text: String(sIdx + 1).padStart(2, "0") }),
      el("span", { text: stripZtMarkers(sec.section_title || `المحطة ${sIdx + 1}`) })
    ));
    for (const nd of sec.nodes) {
      const rMeta = ZT_ROLE_META[nd.role] || ZT_ROLE_META.def;
      const slTxt = (nd.slides || []).length ? `Slide ${nd.slides.join(", ")}` : "";
      const bodyWrap = el("div", { style: "flex:1;min-width:0;" },
        el("div", { style: "display:flex;align-items:center;gap:6px;margin-bottom:5px;" },
          el("span", { class: `zt-pdf-tag ${rMeta.cls}`, text: rMeta.label }),
          slTxt ? el("span", { dir: "ltr", style: "font-size:11px;color:#475569;background:#F1F5F9;border:1px solid #E2E8F0;padding:1px 8px;border-radius:99px;font-weight:700;margin-right:auto;", text: slTxt }) : null
        ),
        el("div", { html: formatZatounaHtml(nd.statement_ar, { forPdf: true }) })
      );
      if (nd.cause_effect) {
        bodyWrap.append(el("div", {
          class: "zt-pdf-subline",
          html: `<b style="color:#5B21B6;">السبب والنتيجة:</b> ${formatZatounaHtml(nd.cause_effect, { forPdf: true })}`
        }));
      }
      if (nd.exam_tip) {
        bodyWrap.append(el("div", {
          class: "zt-pdf-subline exam",
          html: `<b style="color:#BE123C;">مفتاح الامتحان:</b> ${formatZatounaHtml(nd.exam_tip, { forPdf: true })}`
        }));
      }
      doc.append(el("div", { class: "zt-pdf-row" },
        el("div", { class: "zt-pdf-num", text: String(nd.num) }),
        bodyWrap
      ));
    }
  });

  const contrasts = ztData?.contrasts || [];
  if (contrasts.length) {
    doc.append(el("div", { class: "zt-pdf-sec-hdr", style: "background:linear-gradient(90deg,#0F2942 0%,#1E40AF 100%);" },
      el("span", { class: "zt-pdf-sec-idx", style: "background:#FEF08A;color:#0F2942;", text: "VS" }),
      el("span", { text: "جدول التفريقات الحاسمة ومفاتيح الامتحان" })
    ));
    const cWrap = el("div", { class: "zt-pdf-contrast-wrap" });
    const tbl = el("table", { class: "zt-pdf-contrast-tbl" },
      el("thead", {}, el("tr", {},
        el("th", { style: "width:26%;", text: "المقارنة بين" }),
        el("th", { style: "width:38%;", text: "الفرق الجوهري" }),
        el("th", { style: "width:36%;", text: "مفتاح الحل الفوري في الامتحان" })
      ))
    );
    const tb = el("tbody");
    for (const c of contrasts) {
      tb.append(el("tr", {},
        el("td", { dir: "ltr", style: "font-weight:800;color:#0F2942;text-align:left;", text: `${stripZtMarkers(c.item_a)} vs ${stripZtMarkers(c.item_b)}` }),
        el("td", { html: formatZatounaHtml(c.key_diff_ar || "", { forPdf: true }) }),
        el("td", { style: "background:#ECFDF5;color:#064E3B;font-weight:700;", html: formatZatounaHtml(c.exam_clue_ar || "", { forPdf: true }) })
      ));
    }
    tbl.append(tb);
    cWrap.append(tbl);
    doc.append(cWrap);
  }

  book.append(doc);
  return Math.max(1, Math.ceil(((ztData.nodes || []).length + (contrasts.length ? 4 : 0)) / 9));
}

export function triggerZatounaPrintPdf(ztData, fallbackTitle) {
  if (!ztData?.nodes?.length) return;
  buildZatounaPrintBook(ztData, fallbackTitle);
  safeTriggerPrint({
    bodyClass: "printing-zt",
    styleId: "zt-portrait-page",
    pageCss: "@media print { @page { size: A4 portrait; margin: 12mm 13mm; } }",
    statusEl: $("#zt-dl-status"),
    statusMsg: "💡 في نافذة الحفظ: اختار «Save as PDF»، الاتجاه «طولي / Portrait»، وفعّل «Background graphics»."
  });
}

export async function downloadZatounaDirectPdf(ztData, fallbackTitle = "Lecture") {
  if (!ztData?.nodes?.length) return;
  buildZatounaPrintBook(ztData, fallbackTitle);
  await exportFlowBlocksToDirectPdf({
    blocksSourceEl: $("#zt-print-book .zt-pdf-doc"),
    footerBrand: "MIA Study · El-Zatouna",
    fileName: `Zatouna_${String(ztData.title || fallbackTitle).replace(/[\\/:*?"<>|]+/g, "_").slice(0, 55)}_${ztData.from}-${ztData.to}.pdf`,
    statusEl: $("#zt-dl-status"),
    btnEl: $("#zt-direct-pdf")
  });
}
