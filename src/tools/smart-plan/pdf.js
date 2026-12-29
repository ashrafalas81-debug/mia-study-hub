// ==================== SMART PLAN v3.0: LUXURY BILINGUAL A4 PRINT & DIRECT PDF RENDERER ====================
import { $, el } from "../../core/dom-utils.js";
import { safeTriggerPrint, exportFlowBlocksToDirectPdf } from "../../core/pdf-exporter.js";
import { SMART_CATS, formatSmartHtml, stripSmartMarkers } from "./engine.js";

export function buildSmartPlanPrintBook(planData, fallbackTitle = "محاضرة طبية") {
  const book = $("#zt-print-book");
  if (!book) return 0;
  book.innerHTML = "";
  const items = planData?.items || [];
  if (!items.length) return 0;

  const lecTitle = stripSmartMarkers(planData.title || fallbackTitle);
  const c = planData.counts || { total: items.length, term: 0, compare: 0, cause: 0, exam: 0 };
  const doc = el("div", { class: "zt-pdf-doc" });

  doc.append(el("div", { class: "zt-pdf-masthead" },
    el("div", { style: "min-width:0;flex:1;" },
      el("span", { class: "zt-pdf-eyebrow", text: "MIA STUDY · SMART MASTERY PLAN" }),
      el("h1", { class: "zt-pdf-title", text: `خطة تقفيل: ${lecTitle}` }),
      el("div", { class: "zt-pdf-sub", text: `سلايد ${planData.from}–${planData.to} · ${c.term} مصطلحات · ${c.compare} مقارنات · ${c.cause} سبب ونتيجة · ${c.exam} نقاط امتحان` })
    ),
    el("div", { class: "zt-pdf-count-pill", text: `${items.length} معلومة` })
  ));

  if (planData.overview_ar) {
    doc.append(el("div", {
      class: "zt-pdf-summary",
      html: `<b style="color:#064E3B;">الصورة الكبيرة:</b> ${formatSmartHtml(planData.overview_ar, { forPdf: true })}`
    }));
  }

  doc.append(el("div", { class: "zt-pdf-sec-hdr" },
    el("span", { class: "zt-pdf-sec-idx", text: "01" }),
    el("span", { text: "خطة المذاكرة المتسلسلة (English First + شرح مصري + أسئلة الامتحان)" })
  ));

  for (const it of items) {
    const meta = SMART_CATS[it.cat] || SMART_CATS.term;
    const body = el("div", { style: "flex:1;min-width:0;" },
      el("div", { style: "display:flex;align-items:center;gap:6px;margin-bottom:4px;" },
        el("span", { class: `zt-pdf-tag`, style: `background:${meta.bg};color:${meta.color};`, text: `${meta.icon} ${meta.short}` }),
        el("b", { style: "font-size:13.5px;color:#0F172A;", text: stripSmartMarkers(it.title_ar) }),
        el("span", { dir: "ltr", style: "font-size:10.5px;color:#475569;background:#F1F5F9;border:1px solid #E2E8F0;padding:1px 7px;border-radius:99px;font-weight:700;margin-right:auto;", text: `Slide ${it.slide}` })
      )
    );

    if (it.en_fact) {
      body.append(el("div", {
        dir: "ltr",
        style: "text-align:left;background:#F8FAFC;border:1px solid #CBD5E1;border-left:3px solid #0284C7;border-radius:6px;padding:6px 10px;font-size:12px;font-weight:600;color:#0F172A;margin:4px 0;",
        text: it.en_fact
      }));
    }

    const expTxt = it.explain_ar || (Array.isArray(it.explain_points) ? it.explain_points.join(" · ") : "");
    if (expTxt) {
      body.append(el("div", {
        style: "font-size:12.5px;line-height:1.68;color:#1E293B;margin:3px 0;",
        html: formatSmartHtml(expTxt, { forPdf: true })
      }));
    }

    if (it.trick_ar) {
      body.append(el("div", {
        class: "zt-pdf-subline exam",
        html: `<b style="color:#BE123C;">تريكاية الامتحان:</b> ${formatSmartHtml(it.trick_ar, { forPdf: true })}`
      }));
    }

    const qStem = it.quiz?.q_en || it.quiz?.q || "";
    const qOpts = it.quiz?.options_en || it.quiz?.options || [];
    if (qStem && qOpts[it.quiz.answer]) {
      body.append(el("div", {
        class: "zt-pdf-subline",
        html: `<b style="color:#0F766E;">سؤال الامتحان:</b> <bdi dir="ltr">${qStem}</bdi> — <b>الإجابة:</b> <bdi dir="ltr">${qOpts[it.quiz.answer]}</bdi>`
      }));
    }

    doc.append(el("div", { class: "zt-pdf-row" },
      el("div", { class: "zt-pdf-num", text: String(it.num) }),
      body
    ));
  }

  book.append(doc);
  return Math.max(1, Math.ceil(items.length / 5));
}

export function triggerSmartPrintPdf(planData, fallbackTitle) {
  if (!planData?.items?.length) return;
  buildSmartPlanPrintBook(planData, fallbackTitle);
  safeTriggerPrint({
    bodyClass: "printing-zt",
    styleId: "zt-portrait-page",
    pageCss: "@media print { @page { size: A4 portrait; margin: 12mm 13mm; } }",
    statusEl: $("#zt-dl-status"),
    statusMsg: "💡 في نافذة الحفظ: اختار «Save as PDF»، الاتجاه «طولي / Portrait»، وفعّل «Background graphics»."
  });
}

export async function downloadSmartDirectPdf(planData, fallbackTitle = "Lecture") {
  if (!planData?.items?.length) return;
  buildSmartPlanPrintBook(planData, fallbackTitle);
  await exportFlowBlocksToDirectPdf({
    blocksSourceEl: $("#zt-print-book .zt-pdf-doc"),
    footerBrand: "MIA Study · SMART Plan",
    fileName: `SMART_${String(planData.title || fallbackTitle).replace(/[\\/:*?"<>|]+/g, "_").slice(0, 55)}_${planData.from}-${planData.to}.pdf`,
    statusEl: $("#zt-dl-status"),
    btnEl: $("#zt-direct-pdf")
  });
}
