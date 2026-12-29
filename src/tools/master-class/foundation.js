// ==================== MASTER CLASS: FOUNDATION CHAIN & VISUAL BLOCK RENDERERS ====================
import { el } from "../../core/dom-utils.js";
import { bidiHtml } from "../../core/text-bidi.js";
import { makeSpkBtn } from "../../core/speech.js";
import { cleanPrintText, formatMcProseHtml } from "./format.js";

export function itemToText(x) {
  if (typeof x === "string") return x;
  if (!x || typeof x !== "object") return String(x ?? "");
  const h = x.head || x.title || x.name || x.label || x.step || x.en || "";
  const d = x.body || x.text || x.desc || x.description || x.details || x.ar || "";
  return (h && d) ? `${h}: ${d}` : (h || d || Object.values(x).filter(v => typeof v === "string").join(" — "));
}

const cleanNum = s => String(s || "").replace(/^\s*\d+\s*[\.\)\-–:]\s*/, "").trim();

export function renderFoundationChainDom(plan, { withAudio = true, forPdf = false } = {}) {
  const chain = Array.isArray(plan?.foundation_chain)
    ? plan.foundation_chain.filter(r => r && (r.term_en || r.def_en || r.meaning_ar || r.in_body_ar))
    : [];
  if (!chain.length) return null;

  const specLabel = plan?.specialty_ar || "تأسيس المحاضرة";
  const fmt = s => forPdf ? bidiHtml(cleanPrintText(s)) : formatMcProseHtml(s);
  const list = el("div", { class: "mc-found-list" });

  chain.forEach((row, idx) => {
    const stepColorCls = `mc-fstep-${idx % 6}`;
    const defEn = String(row.def_en || "").trim();
    const meaningAr = String(row.meaning_ar || row.in_body_ar || row.term_ar || "").trim();
    const legacySubAr = row.meaning_ar ? "" : String(row.term_ar || "").trim();
    const leadsToAr = String(row.leads_to_ar || row.link_next_ar || "").trim();

    const headLeft = el("div", { class: "mc-fcard-term-wrap" },
      el("span", { class: `mc-fstep-badge ${stepColorCls}`, text: String(idx + 1) }),
      el("span", { class: "mc-fterm-en", dir: "ltr", text: row.term_en || "" })
    );
    const head = el("div", { class: "mc-fcard-head" },
      headLeft,
      withAudio && row.term_en ? makeSpkBtn(row.term_en, "اسمع النطق") : null
    );

    const cardKids = [head];
    if (legacySubAr && legacySubAr !== meaningAr) {
      cardKids.push(el("div", { class: "mc-fterm-ar", html: fmt(legacySubAr) }));
    }
    if (defEn) {
      cardKids.push(el("div", { class: "mc-fcard-def-en", dir: "ltr", text: defEn }));
    }
    if (meaningAr) {
      cardKids.push(el("div", { class: "mc-fcard-ar", html: fmt(meaningAr) }));
    }
    if (leadsToAr) {
      cardKids.push(el("div", { class: "mc-fcard-link" },
        el("span", { class: "mc-fcard-arrow", text: "←" }),
        el("span", { html: fmt(leadsToAr) })
      ));
    }
    list.append(el("div", { class: "mc-fcard" }, ...cardKids));
  });

  return el("div", { class: "mc-found-wrap" },
    el("div", { class: "mc-found-banner" },
      el("h3", { text: "سلّم التأسيس العلمي المتسلسل" }),
      el("span", { text: specLabel }),
      el("p", { class: "mc-found-sub", text: `${chain.length} مصطلحات مرتّبة بالتسلسل المنطقي من الأساس إلى الأعمق` })
    ),
    list
  );
}

export function renderVisualBlockDom(b, { forPdf = false } = {}) {
  if (!b) return null;
  const fmt = s => forPdf ? bidiHtml(cleanPrintText(s)) : formatMcProseHtml(s);
  const arrItems = b.items || b.cards || b.points || b.bullets || b.list || [];

  if (b.type === "comparison") {
    const lp = (b.left_points || b.left || []).slice(0, 5);
    const rp = (b.right_points || b.right || []).slice(0, 5);
    if (!lp.length && !rp.length) return null;
    return el("div", { class: "mc-card" },
      b.title ? el("div", { class: "mc-card-title", html: fmt(b.title) }) : null,
      el("div", { class: "mc-comp-grid" },
        el("div", { class: "mc-comp-box a" }, el("h5", { html: fmt(b.left_title || "النوع الأول") }), el("ul", {}, ...lp.map(pt => el("li", { html: fmt(itemToText(pt)) })))),
        el("div", { class: "mc-comp-box b" }, el("h5", { html: fmt(b.right_title || "النوع الثاني") }), el("ul", {}, ...rp.map(pt => el("li", { html: fmt(itemToText(pt)) }))))
      )
    );
  }
  if (b.type === "sequence") {
    const steps = (b.steps || arrItems).slice(0, 6);
    if (!steps.length) return null;
    return el("div", { class: "mc-card" },
      b.title ? el("div", { class: "mc-card-title", html: fmt(b.title) }) : null,
      el("div", { class: "mc-seq" }, ...steps.map((st, idx) =>
        el("div", { class: "mc-seq-row" }, el("span", { class: "mc-seq-num", text: String(idx + 1) }), el("div", { html: fmt(cleanNum(itemToText(st))) }))
      ))
    );
  }
  if (b.type === "cards" || (b.type === "list" && arrItems.length)) {
    if (!arrItems.length) return null;
    return el("div", { class: "mc-card" },
      b.title ? el("div", { class: "mc-card-title", html: fmt(b.title) }) : null,
      el("div", { class: "mc-mini-grid" }, ...arrItems.slice(0, 6).map((it, idx) => {
        const mh = typeof it === "string" ? "" : (it.head || it.title || it.name || it.label || it.en || "");
        const mb = typeof it === "string" ? it : (it.body || it.text || it.desc || it.description || it.details || it.ar || "");
        return el("div", { class: "mc-mini-card" + (idx % 2 === 1 ? " purple" : "") },
          mh ? el("div", { class: "mh", html: fmt(mh) }) : null,
          el("div", { class: "mb", html: fmt(mb || itemToText(it)) })
        );
      }))
    );
  }
  return null;
}
