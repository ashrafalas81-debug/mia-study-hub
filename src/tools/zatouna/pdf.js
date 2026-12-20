// ==================== TOOL: EL-ZATOUNA v2 — EMERALD A4 PDF RENDERER (3 SECTIONS + LEGACY SUPPORT) ====================
import { $, el } from "../../core/dom-utils.js";
import { safeTriggerPrint, exportFlowBlocksToDirectPdf } from "../../core/pdf-exporter.js";
import {
  ZT_ROLE_META,
  hasNewZatounaSchema,
  stripZtMarkers,
  formatZatounaHtml,
  normalizeZatounaSections
} from "./engine.js";

export function buildZatounaPrintBook(ztData, fallbackTitle = "محاضرة طبية") {
  const book = $("#zt-print-book");
  if (!book) return 0;
  book.innerHTML = "";
  if (!ztData) return 0;

  const lecTitle = stripZtMarkers(ztData.title || fallbackTitle);
  const doc = el("div", { class: "zt-pdf-doc" });

  if (hasNewZatounaSchema(ztData)) {
    const items = ztData.items || [];
    const tricks = ztData.tricks || [];
    const sets = ztData.sets || [];

    doc.append(el("div", { class: "zt-pdf-masthead" },
      el("div", { style: "min-width:0;flex:1;" },
        el("span", { class: "zt-pdf-eyebrow", text: "MIA STUDY · EL-ZATOUNA EXAM GUIDE" }),
        el("h1", { class: "zt-pdf-title", text: `الزتونة: ${lecTitle}` }),
        el("div", { class: "zt-pdf-sub", text: `شفرات الأسئلة + تريكات الدكاترة + جدول التفريقات · سلايد ${ztData.from}–${ztData.to}` })
      ),
      el("div", { class: "zt-pdf-count-pill", text: `${items.length} شفرة · ${tricks.length} تريكة` })
    ));

    if (ztData.threadSummary) {
      doc.append(el("div", {
        class: "zt-pdf-summary",
        html: `<b style="color:#064E3B;">خريطة المحاضرة:</b> ${formatZatounaHtml(ztData.threadSummary, { forPdf: true })}`
      }));
    }

    // Section 1: شفرة السؤال
    if (items.length) {
      doc.append(el("div", { class: "zt-pdf-sec-hdr" },
        el("span", { class: "zt-pdf-sec-idx", text: "01" }),
        el("span", { text: "شفرة السؤال (MCQ Triggers & Answers)" })
      ));
      items.forEach((it, idx) => {
        doc.append(el("div", { class: "zt-pdf-row" },
          el("div", { class: "zt-pdf-num", text: String(idx + 1) }),
          el("div", { style: "flex:1;min-width:0;" },
            el("div", { style: "display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;" },
              el("b", { style: "color:#0F172A;font-size:13.8px;", html: formatZatounaHtml(it.cue, { forPdf: true }) }),
              el("span", { dir: "ltr", style: "font-size:10.5px;color:#475569;background:#F1F5F9;border:1px solid #E2E8F0;padding:1px 7px;border-radius:99px;font-weight:700;flex-shrink:0;", text: `S${it.slide}` })
            ),
            el("div", { style: "background:#ECFDF5;border-right:3px solid #059669;padding:5px 10px;border-radius:6px;color:#065F46;font-weight:700;font-size:13.2px;margin-bottom:5px;", html: formatZatounaHtml(it.ans, { forPdf: true }) }),
            it.explain ? el("div", { style: "font-size:13px;line-height:1.68;color:#334155;", html: formatZatounaHtml(it.explain, { forPdf: true }) }) : null
          )
        ));
      });
    }

    // Section 2: تريكات الدكاترة
    if (tricks.length) {
      doc.append(el("div", { class: "zt-pdf-sec-hdr", style: "background:linear-gradient(90deg,#92400E 0%,#B45309 100%);" },
        el("span", { class: "zt-pdf-sec-idx", style: "background:#FEF3C7;color:#92400E;", text: "02" }),
        el("span", { text: "تريكات الدكاترة ومناطق اللخبطة" })
      ));
      tricks.forEach((tr, idx) => {
        doc.append(el("div", { class: "zt-pdf-row" },
          el("div", { class: "zt-pdf-num", style: "background:linear-gradient(135deg,#B45309,#D97706);", text: String(idx + 1) }),
          el("div", { style: "flex:1;min-width:0;" },
            el("div", { style: "display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;" },
              el("b", { dir: "ltr", style: "color:#0F172A;font-size:13.8px;", text: stripZtMarkers(tr.title) }),
              el("span", { dir: "ltr", style: "font-size:10.5px;color:#475569;background:#F1F5F9;border:1px solid #E2E8F0;padding:1px 7px;border-radius:99px;font-weight:700;flex-shrink:0;", text: `S${tr.slide}` })
            ),
            tr.concept ? el("div", { style: "font-size:13px;line-height:1.68;color:#334155;margin-bottom:5px;", html: formatZatounaHtml(tr.concept, { forPdf: true }) }) : null,
            tr.trap ? el("div", { class: "zt-pdf-subline", style: "background:#FFFBEB;border-color:#FDE68A;border-right-color:#B45309;color:#78350F;", html: `<b>تريكة الامتحان:</b> ${formatZatounaHtml(tr.trap, { forPdf: true })}` }) : null,
            tr.vs ? el("div", { class: "zt-pdf-subline exam", html: `<b>متتلخبطش:</b> ${formatZatounaHtml(tr.vs, { forPdf: true })}` }) : null
          )
        ));
      });
    }

    // Section 3: جدول التفريقات الحاسمة (derived from sets in افصل المتشابهات)
    if (sets.length) {
      doc.append(el("div", { class: "zt-pdf-sec-hdr", style: "background:linear-gradient(90deg,#0F2942 0%,#0F766E 100%);" },
        el("span", { class: "zt-pdf-sec-idx", style: "background:#CCFBF1;color:#0F2942;", text: "03" }),
        el("span", { text: "جدول التفريقات الحاسمة (افصل المتشابهات)" })
      ));
      sets.forEach(st => {
        const cWrap = el("div", { class: "zt-pdf-contrast-wrap" });
        const tbl = el("table", { class: "zt-pdf-contrast-tbl" },
          el("thead", {}, el("tr", {},
            el("th", { colspan: "3", style: "text-align:right;", text: stripZtMarkers(st.groupTitle || (st.options || []).join(" vs ")) })
          )),
          el("thead", {}, el("tr", {},
            el("th", { style: "width:40%;background:#0F2942;color:#FFFFFF;", text: "الصفة / الدليل في السؤال" }),
            el("th", { style: "width:24%;background:#0F2942;color:#FFFFFF;", text: "التصنيف الصحيح" }),
            el("th", { style: "width:36%;background:#0F2942;color:#FFFFFF;", text: "السبب" })
          ))
        );
        const tb = el("tbody");
        (st.drills || []).forEach(dr => {
          const ansOpt = (st.options || [])[dr.ans] || "";
          tb.append(el("tr", {},
            el("td", { html: formatZatounaHtml(dr.clue || "", { forPdf: true }) }),
            el("td", { dir: "ltr", style: "background:#ECFDF5;color:#065F46;font-weight:700;text-align:left;", text: stripZtMarkers(ansOpt) }),
            el("td", { html: formatZatounaHtml(dr.why || "", { forPdf: true }) })
          ));
        });
        tbl.append(tb);
        cWrap.append(tbl);
        doc.append(cWrap);
      });
    }

    book.append(doc);
    return Math.max(1, Math.ceil((items.length + tricks.length + sets.length * 3) / 8));
  }

  // Legacy fallback for old saved nodes/sections data
  const sections = normalizeZatounaSections(ztData);
  if (!sections.length) return 0;

  doc.append(el("div", { class: "zt-pdf-masthead" },
    el("div", { style: "min-width:0;flex:1;" },
      el("span", { class: "zt-pdf-eyebrow", text: "MIA STUDY · EL-ZATOUNA SMART GUIDE" }),
      el("h1", { class: "zt-pdf-title", text: `زتونة المحاضرة: ${lecTitle}` }),
      el("div", { class: "zt-pdf-sub", text: `سلسلة مترابطة ومنظمة لطالب سنة أولى · سلايد ${ztData.from}–${ztData.to}` })
    ),
    el("div", { class: "zt-pdf-count-pill", text: `${(ztData.nodes || []).length} نقطة ذهبية` })
  ));

  sections.forEach((sec, sIdx) => {
    doc.append(el("div", { class: "zt-pdf-sec-hdr" },
      el("span", { class: "zt-pdf-sec-idx", text: String(sIdx + 1).padStart(2, "0") }),
      el("span", { text: stripZtMarkers(sec.section_title || `المحطة ${sIdx + 1}`) })
    ));
    for (const nd of sec.nodes) {
      const rMeta = ZT_ROLE_META[nd.role] || ZT_ROLE_META.def;
      const slTxt = (nd.slides || []).length ? `Slide ${nd.slides.join(", ")}` : "";
      doc.append(el("div", { class: "zt-pdf-row" },
        el("div", { class: "zt-pdf-num", text: String(nd.num) }),
        el("div", { style: "flex:1;min-width:0;" },
          el("div", { style: "display:flex;align-items:center;gap:6px;margin-bottom:5px;" },
            el("span", { class: `zt-pdf-tag ${rMeta.cls}`, text: rMeta.label }),
            slTxt ? el("span", { dir: "ltr", style: "font-size:11px;color:#475569;background:#F1F5F9;border:1px solid #E2E8F0;padding:1px 8px;border-radius:99px;font-weight:700;margin-right:auto;", text: slTxt }) : null
          ),
          el("div", { html: formatZatounaHtml(nd.statement_ar, { forPdf: true }) })
        )
      ));
    }
  });

  book.append(doc);
  return Math.max(1, Math.ceil((ztData.nodes || []).length / 9));
}

export function triggerZatounaPrintPdf(ztData, fallbackTitle) {
  if (!ztData || (!hasNewZatounaSchema(ztData) && !ztData?.nodes?.length)) return;
  buildZatounaPrintBook(ztData, fallbackTitle);
  safeTriggerPrint({
    bodyClass: "printing-zt",
    styleId: "zt-portrait-page",
    pageCss: "@media print { @page { size: A4 portrait; margin: 12mm 13mm; } }",
    statusEl: $("#zt-dl-status"),
    statusMsg: "في نافذة الحفظ: اختار «Save as PDF»، الاتجاه «طولي / Portrait»، وفعّل «Background graphics»."
  });
}

export async function downloadZatounaDirectPdf(ztData, fallbackTitle = "Lecture") {
  if (!ztData || (!hasNewZatounaSchema(ztData) && !ztData?.nodes?.length)) return;
  buildZatounaPrintBook(ztData, fallbackTitle);
  await exportFlowBlocksToDirectPdf({
    blocksSourceEl: $("#zt-print-book .zt-pdf-doc"),
    footerBrand: "MIA Study · El-Zatouna",
    fileName: `Zatouna_${String(ztData.title || fallbackTitle).replace(/[\\/:*?"<>|]+/g, "_").slice(0, 55)}_${ztData.from}-${ztData.to}.pdf`,
    statusEl: $("#zt-dl-status"),
    btnEl: $("#zt-direct-pdf")
  });
}
