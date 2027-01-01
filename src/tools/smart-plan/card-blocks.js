// ==================== SMART PLAN: ENGLISH-FIRST STRUCTURED CARD BLOCKS ====================
import { el } from "../../core/dom-utils.js";
import { makeSpkBtn } from "../../core/speech.js";

export function buildEnglishFactBlock(item) {
  const wrap = el("div", { class: `sm-en-block cat-${item.cat || "term"}` });

  // 1. Side-by-side comparison table
  if (item.cat === "compare" && item.compare?.rows?.length) {
    const tbl = el("table", { class: "sm-cmp-tbl", dir: "ltr" },
      el("thead", {}, el("tr", {},
        el("th", { text: "Feature" }),
        el("th", { text: item.compare.a }),
        el("th", { text: item.compare.b })
      )),
      el("tbody", {}, ...item.compare.rows.map(r =>
        el("tr", {},
          el("td", { class: "sm-cmp-asp", text: r.aspect || "—" }),
          el("td", { text: r.a || "—" }),
          el("td", { text: r.b || "—" })
        )
      ))
    );
    wrap.append(
      el("div", { class: "sm-en-block-hdr" },
        el("span", { text: `Comparison: ${item.compare.a} vs ${item.compare.b}` }),
        item.en_fact ? makeSpkBtn(item.en_fact, "اسمع النطق بالإنجليزي") : null
      ),
      tbl
    );
    return wrap;
  }

  // 2. Cause → Mechanism → Result visual flow
  if (item.cat === "cause" && item.flow?.cause && item.flow?.result) {
    const steps = el("div", { class: "sm-flow-chain", dir: "ltr" },
      el("div", { class: "sm-flow-step c" }, el("small", { text: "CAUSE" }), el("span", { text: item.flow.cause })),
      item.flow.mechanism ? el("div", { class: "sm-flow-arrow", text: "→" }) : null,
      item.flow.mechanism ? el("div", { class: "sm-flow-step m" }, el("small", { text: "HOW" }), el("span", { text: item.flow.mechanism })) : null,
      el("div", { class: "sm-flow-arrow", text: "→" }),
      el("div", { class: "sm-flow-step r" }, el("small", { text: "RESULT" }), el("span", { text: item.flow.result }))
    );
    wrap.append(
      el("div", { class: "sm-en-block-hdr" },
        el("span", { text: "Cause & Effect (English)" }),
        item.en_fact ? makeSpkBtn(item.en_fact, "اسمع النطق بالإنجليزي") : null
      ),
      item.en_fact ? el("div", { class: "sm-en-fact-txt", dir: "ltr", lang: "en", text: item.en_fact }) : null,
      steps
    );
    return wrap;
  }

  // 3. Term / Exam Fact clear English block
  const hdrTxt = item.cat === "exam"
    ? "High-Yield Exam Fact (English)"
    : item.cat === "compare"
      ? "Key Difference (English)"
      : "Core Fact (English)";

  const txt = item.en_fact || "";
  if (!txt) return null;
  wrap.append(
    el("div", { class: "sm-en-block-hdr" },
      el("span", { text: hdrTxt }),
      makeSpkBtn(txt, "اسمع الجملة بالإنجليزي")
    ),
    el("div", { class: "sm-en-fact-txt", dir: "ltr", lang: "en", text: txt })
  );
  return wrap;
}
