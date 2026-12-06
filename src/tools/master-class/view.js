// ==================== MASTER CLASS PRO 3.0 — ISOLATED 3-STAGE DECK STUDIO + PRINTABLE HANDOUT ====================
import { $, el, toast } from "../../core/dom-utils.js";
import { escapeHtml, bidiHtml } from "../../core/text-bidi.js";
import { makeSpkBtn } from "../../core/speech.js";
import { safeTriggerPrint, downloadPagesAsDirectPdf } from "../../core/pdf-exporter.js";
import { store, openJobPdfDoc } from "../../core/storage.js";
import { requireApiAccess } from "../../core/ai-client.js";
import { ensureSlidesReadyForTools, getSlideImageUrl } from "../../core/vision-ocr.js";
import { setStage, mountStudioLoader } from "../../core/studio-ui.js";
import { appState, createToolAbortController } from "../../state.js";
import { generateFoundationChain, generateMasterClassBook } from "./engine.js";

export function initMasterClassTool(ctx) {
  let CURRENT_MC_DATA = null;
  let MC_DECK_ITEMS = []; // [{ label, shortLabel, domEl }]
  let MC_CUR_IDX = 0;
  let MC_ALL_MODE = false;

  for (const pill of document.querySelectorAll("#mc-style-pills .mc-style-pill")) {
    pill.onclick = () => {
      document.querySelectorAll("#mc-style-pills .mc-style-pill").forEach(b => b.classList.remove("active"));
      pill.classList.add("active");
      $("#mc-depth").value = pill.dataset.depth;
    };
  }

  function syncMcDeckVisibility() {
    const isPdf = $("#mc-tab-pdf")?.classList.contains("active");
    $("#mc-preview-wrap").hidden = !isPdf;
    $("#mc-interactive-stage").hidden = isPdf;
    if ($("#mc-deck-dots")) $("#mc-deck-dots").hidden = isPdf || MC_ALL_MODE;
    if ($("#mc-deck-nav")) $("#mc-deck-nav").hidden = isPdf || MC_ALL_MODE || MC_DECK_ITEMS.length <= 1;
    if (isPdf || !MC_DECK_ITEMS.length) return;

    MC_CUR_IDX = Math.max(0, Math.min(MC_DECK_ITEMS.length - 1, MC_CUR_IDX));
    MC_DECK_ITEMS.forEach((item, idx) => {
      item.domEl.hidden = !MC_ALL_MODE && (idx !== MC_CUR_IDX);
      if (!MC_ALL_MODE && idx === MC_CUR_IDX) {
        item.domEl.classList.remove("step-enter");
        void item.domEl.offsetWidth;
        item.domEl.classList.add("step-enter");
      }
    });

    const cur = MC_DECK_ITEMS[MC_CUR_IDX];
    if ($("#mc-deck-counter")) {
      $("#mc-deck-counter").textContent = MC_ALL_MODE
        ? `كل البطاقات (${MC_DECK_ITEMS.length})`
        : cur.label;
    }
    if ($("#mc-nav-pos")) $("#mc-nav-pos").textContent = `${MC_CUR_IDX + 1} / ${MC_DECK_ITEMS.length}`;
    if ($("#mc-prev-card")) $("#mc-prev-card").disabled = (MC_CUR_IDX === 0);
    if ($("#mc-next-card")) {
      $("#mc-next-card").disabled = (MC_CUR_IDX >= MC_DECK_ITEMS.length - 1);
      const nxt = MC_DECK_ITEMS[MC_CUR_IDX + 1];
      $("#mc-next-card").textContent = nxt ? `التالي: ${nxt.shortLabel} ←` : "آخر بطاقة ✓";
    }
    for (const dBtn of document.querySelectorAll("#mc-deck-dots .deck-dot-pill")) {
      const di = Number(dBtn.dataset.idx);
      dBtn.classList.toggle("active", di === MC_CUR_IDX);
    }
  }

  function switchMcDisplayMode(mode) {
    const isPdf = mode === "pdf";
    $("#mc-tab-interactive")?.classList.toggle("active", !isPdf);
    $("#mc-tab-pdf")?.classList.toggle("active", isPdf);
    syncMcDeckVisibility();
  }
  if ($("#mc-tab-interactive")) $("#mc-tab-interactive").onclick = () => switchMcDisplayMode("interactive");
  if ($("#mc-tab-pdf")) $("#mc-tab-pdf").onclick = () => switchMcDisplayMode("pdf");
  if ($("#mc-toggle-all-cards")) {
    $("#mc-toggle-all-cards").onclick = () => {
      MC_ALL_MODE = !MC_ALL_MODE;
      $("#mc-toggle-all-cards").classList.toggle("active", MC_ALL_MODE);
      $("#mc-toggle-all-cards").textContent = MC_ALL_MODE ? "🗂️ بطاقة ببطاقة" : "📜 عرض متصل";
      if ($("#mc-tab-pdf")?.classList.contains("active")) switchMcDisplayMode("interactive");
      else syncMcDeckVisibility();
    };
  }
  if ($("#mc-prev-card")) {
    $("#mc-prev-card").onclick = () => {
      if (MC_CUR_IDX > 0) { MC_CUR_IDX--; syncMcDeckVisibility(); window.scrollTo({ top: 0, behavior: "smooth" }); }
    };
  }
  if ($("#mc-next-card")) {
    $("#mc-next-card").onclick = () => {
      if (MC_CUR_IDX < MC_DECK_ITEMS.length - 1) { MC_CUR_IDX++; syncMcDeckVisibility(); window.scrollTo({ top: 0, behavior: "smooth" }); }
    };
  }
  if ($("#mc-edit-setup")) {
    $("#mc-edit-setup").onclick = () => setStage("#view-mc", "setup");
  }
  if ($("#mc-open-saved-btn")) {
    $("#mc-open-saved-btn").onclick = async () => {
      const partKey = `${appState.range.from}-${appState.range.to}`;
      const saved = appState.picked?.job?.mcParts?.[partKey] || CURRENT_MC_DATA || appState.picked?.job?.mcData;
      if (saved?.concepts?.length) await displayMasterClassBook(saved);
    };
  }

  function renderFoundationChainDom(plan, { withAudio = true } = {}) {
    const chain = Array.isArray(plan?.foundation_chain) ? plan.foundation_chain.filter(r => r && (r.term_en || r.in_body_ar)) : [];
    if (!chain.length) return null;

    const specLabel = plan?.specialty_ar || "أساسيات المحاضرة";
    const tbody = el("tbody");
    chain.forEach((row, idx) => {
      const stepColorCls = `mc-fstep-${idx % 6}`;
      const termCell = el("td", { style: "width:24%;" },
        el("div", { style: "display:flex;align-items:center;gap:4px;flex-wrap:wrap;" },
          el("span", { class: `mc-fstep-badge ${stepColorCls}`, text: String(idx + 1) }),
          el("span", { class: "mc-fterm-en", text: row.term_en || "" }),
          withAudio && row.term_en ? makeSpkBtn(row.term_en, "اسمع النطق") : null
        ),
        row.term_ar ? el("span", { class: "mc-fterm-ar", html: bidiHtml(row.term_ar) }) : null
      );
      const bodyCell = el("td", { style: "width:42%;", html: bidiHtml(row.in_body_ar || "") });
      const linkCell = el("td", { class: "mc-flink-cell", style: "width:34%;", html: bidiHtml(row.link_next_ar || "") });
      tbody.append(el("tr", {}, termCell, bodyCell, linkCell));
    });

    return el("div", { class: "mc-found-wrap" },
      el("div", { class: "mc-found-banner" },
        el("h3", { text: "🧱 سلّم التأسيس المتسلسل قبل المحاضرة" }),
        el("span", { text: specLabel })
      ),
      el("div", { style: "overflow-x:auto;" },
        el("table", { class: "mc-found-tbl" },
          el("thead", {},
            el("tr", {},
              el("th", { text: "المصطلح" }),
              el("th", { text: "معناه جوه جسمك ببساطة" }),
              el("th", { text: "علاقته بالمحاضرة 🔗" })
            )
          ),
          tbody
        )
      )
    );
  }

  async function generateFoundationOnDemand(bookData, btnEl) {
    if (!requireApiAccess() || !appState.picked) return;
    const origTxt = btnEl.textContent;
    btnEl.disabled = true;
    btnEl.textContent = "⏳ بنبني جدول التأسيس…";
    try {
      const allSlides = await ensureSlidesReadyForTools();
      const slice = allSlides.slice((bookData.from || 1) - 1, bookData.to || allSlides.length);
      const res = await generateFoundationChain({ slice, settings: ctx.getSettings() });
      if (Array.isArray(res?.foundation_chain) && res.foundation_chain.length) {
        bookData.plan = bookData.plan || {};
        bookData.plan.specialty_ar = res.specialty_ar || bookData.plan.specialty_ar;
        bookData.plan.foundation_chain = res.foundation_chain;
        if (appState.picked.job) {
          appState.picked.job.mcData = bookData;
          if (appState.picked.job.mcParts?.[`${bookData.from}-${bookData.to}`]) {
            appState.picked.job.mcParts[`${bookData.from}-${bookData.to}`] = bookData;
          }
          await store.saveJob(appState.picked.job, true);
        }
        await displayMasterClassBook(bookData);
        toast("✓ تم إضافة سلّم التأسيس!");
      }
    } catch (e) {
      toast("تعذّر توليد جدول التأسيس: " + e.message, "warn");
      btnEl.disabled = false;
      btnEl.textContent = origTxt;
    }
  }

  function renderVisualBlockDom(b, itemToText, cleanNum) {
    if (!b) return null;
    const arrItems = b.items || b.cards || b.points || b.bullets || b.list || [];
    if (b.type === "comparison") {
      const lp = (b.left_points || b.left || []).slice(0, 5);
      const rp = (b.right_points || b.right || []).slice(0, 5);
      if (!lp.length && !rp.length) return null;
      return el("div", { class: "mc-card" },
        b.title ? el("div", { class: "mc-card-title", html: bidiHtml(b.title) }) : null,
        el("div", { class: "mc-comp-grid" },
          el("div", { class: "mc-comp-box a" }, el("h5", { html: bidiHtml(b.left_title || "النوع الأول") }), el("ul", {}, ...lp.map(pt => el("li", { html: bidiHtml(itemToText(pt)) })))),
          el("div", { class: "mc-comp-box b" }, el("h5", { html: bidiHtml(b.right_title || "النوع الثاني") }), el("ul", {}, ...rp.map(pt => el("li", { html: bidiHtml(itemToText(pt)) }))))
        )
      );
    }
    if (b.type === "sequence") {
      const steps = (b.steps || arrItems).slice(0, 6);
      if (!steps.length) return null;
      return el("div", { class: "mc-card" },
        b.title ? el("div", { class: "mc-card-title", html: bidiHtml(b.title) }) : null,
        el("div", { class: "mc-seq" }, ...steps.map((st, idx) =>
          el("div", { class: "mc-seq-row" }, el("span", { class: "mc-seq-num", text: String(idx + 1) }), el("div", { html: bidiHtml(cleanNum(itemToText(st))) }))
        ))
      );
    }
    if (b.type === "cards" || (b.type === "list" && arrItems.length)) {
      if (!arrItems.length) return null;
      return el("div", { class: "mc-card" },
        b.title ? el("div", { class: "mc-card-title", html: bidiHtml(b.title) }) : null,
        el("div", { class: "mc-mini-grid" }, ...arrItems.slice(0, 6).map((it, idx) => {
          const mh = typeof it === "string" ? "" : (it.head || it.title || it.name || it.label || it.en || "");
          const mb = typeof it === "string" ? it : (it.body || it.text || it.desc || it.description || it.details || it.ar || "");
          return el("div", { class: "mc-mini-card" + (idx % 2 === 1 ? " purple" : "") },
            mh ? el("div", { class: "mh", html: bidiHtml(mh) }) : null,
            el("div", { class: "mb", html: bidiHtml(mb || itemToText(it)) })
          );
        }))
      );
    }
    if (b.type === "paragraph") {
      const txt = b.text || b.content || itemToText(arrItems[0]);
      if (!txt) return null;
      return el("div", { class: "mc-card" },
        b.title ? el("div", { class: "mc-card-title", html: bidiHtml(b.title) }) : null,
        el("p", { class: "mc-p", html: bidiHtml(txt) })
      );
    }
    return null;
  }

  function renderInteractiveMcPlayer(data, diagramUrlMap) {
    const stage = $("#mc-interactive-stage");
    const dotsBox = $("#mc-deck-dots");
    stage.innerHTML = "";
    if (dotsBox) dotsBox.innerHTML = "";
    MC_DECK_ITEMS = [];
    MC_CUR_IDX = 0;

    const masteredSet = new Set(data.masteredIds || []);
    const saveMastered = () => {
      data.masteredIds = [...masteredSet];
      if (appState.picked?.job) { appState.picked.job.mcData = data; store.saveJob(appState.picked.job, true); }
    };

    const itemToText = x => {
      if (typeof x === "string") return x;
      if (!x || typeof x !== "object") return String(x ?? "");
      const h = x.head || x.title || x.name || x.label || x.step || x.en || "";
      const d = x.body || x.text || x.desc || x.description || x.details || x.ar || "";
      return (h && d) ? `${h}: ${d}` : (h || d || Object.values(x).filter(v => typeof v === "string").join(" — "));
    };
    const cleanNum = s => String(s || "").replace(/^\s*\d+\s*[\.\)\-–:]\s*/, "").trim();

    // CARD 0: Overview Story + Pre-Lecture Foundation Chain
    const introWrap = el("div", { class: "mc-deck-card-wrap" });
    const storyTxt = data.plan?.lecture_story_ar
      || (data.plan?.study_map_steps_ar || []).slice(0, 3).map(cleanNum).join(" · ")
      || "نمشي في المحاضرة فكرة بفكرة بهدوء ومن الصفر.";

    introWrap.append(el("div", { class: "mc-story-overview" },
      el("h3", { text: `🗺️ ${data.plan?.cover_title_ar || data.title}` }),
      el("p", { style: "margin:0;font-size:15.5px;line-height:1.75;color:var(--text);", html: bidiHtml(storyTxt) })
    ));

    const foundDom = renderFoundationChainDom(data.plan, { withAudio: true });
    if (foundDom) {
      introWrap.append(foundDom);
    } else {
      const genBtn = el("button", {
        type: "button", class: "secondary",
        style: "width:100%;margin-bottom:14px;",
        text: "🧱 توليد سلّم التأسيس المتسلسل للمحاضرة",
        onclick: () => generateFoundationOnDemand(data, genBtn)
      });
      introWrap.append(genBtn);
    }
    stage.append(introWrap);
    MC_DECK_ITEMS.push({ label: "🧱 التأسيس وخريطة البداية", shortLabel: "التأسيس", domEl: introWrap });

    // CONCEPT CARDS (1..N)
    const dotBtns = [];
    (data.concepts || []).forEach((c, idx) => {
      const cid = c.concept_id || `c_${idx}`;
      const sNums = (c.source_slides || []).length ? c.source_slides : [data.from];
      const slideTag = sNums.length > 1 ? `Slides ${sNums[0]}–${sNums[sNums.length - 1]}` : `Slide ${sNums[0]}`;

      const card = el("article", { class: "mc-lesson-card", id: "mc-card-" + idx });

      const doneBtn = el("button", {
        type: "button",
        class: masteredSet.has(cid) ? "primary" : "secondary",
        style: "min-height:36px;padding:6px 14px;font-size:12.5px;border-radius:99px;",
        text: masteredSet.has(cid) ? "✓ فهمتها" : "علّم إني فهمتها",
        onclick: () => {
          if (masteredSet.has(cid)) masteredSet.delete(cid);
          else masteredSet.add(cid);
          const nowDone = masteredSet.has(cid);
          doneBtn.className = nowDone ? "primary" : "secondary";
          doneBtn.textContent = nowDone ? "✓ فهمتها" : "علّم إني فهمتها";
          dotBtns[idx + 1]?.classList.toggle("done", nowDone);
          saveMastered();
        }
      });

      card.append(el("div", { class: "mc-lc-head" },
        el("div", { style: "flex:1;min-width:200px;" },
          el("span", { class: "mc-lc-num", text: `الفكرة ${idx + 1} من ${data.concepts.length} · ${slideTag}` }),
          el("h3", { class: "mc-lc-title", html: bidiHtml(c.title_ar || `الجزء ${idx + 1}`) })
        ),
        doneBtn
      ));

      const paraBlock = (c.blocks || []).find(b => b.type === "paragraph");
      const intuitionTxt = c.intuition_ar || paraBlock?.text || paraBlock?.content || "";
      if (intuitionTxt || c.analogy_ar) {
        const sec1 = el("div", { class: "mc-lc-sec" },
          el("div", { class: "mc-lc-sec-lbl", text: "🌱 الفكرة ببساطة" })
        );
        if (intuitionTxt) sec1.append(el("div", { class: "mc-intuition-box", html: bidiHtml(intuitionTxt) }));
        if (c.analogy_ar) sec1.append(el("div", { class: "mc-analogy-box", html: `💡 <b>تشبيه يقربها:</b> ${bidiHtml(c.analogy_ar)}` }));
        card.append(sec1);
      }

      const diagSlides = sNums.filter(sn => diagramUrlMap.has(Number(sn)));
      if (diagSlides.length) {
        const dGrid = el("div", { class: "mc-lc-diag-grid" }, ...diagSlides.map(sn => {
          const im = el("img", { src: diagramUrlMap.get(Number(sn)), alt: `Slide ${sn}`, title: "اضغط للتكبير" });
          im.onclick = () => im.classList.toggle("zoomed");
          return el("div", { class: "mc-lc-diag-card" },
            im,
            el("div", { style: "font-size:12px;font-weight:700;color:var(--muted);margin-top:4px;", text: `Slide ${sn}` })
          );
        }));
        card.append(el("div", { class: "mc-lc-sec" },
          el("div", { class: "mc-lc-sec-lbl", text: "🖼️ رسمة السلايد الأصلي" }),
          dGrid
        ));
      }

      const structBlocks = c.intuition_ar ? (c.blocks || []) : (c.blocks || []).filter(b => b !== paraBlock);
      for (const b of structBlocks.slice(0, 2)) {
        const bDom = renderVisualBlockDom(b, itemToText, cleanNum);
        if (bDom) card.append(el("div", { class: "mc-lc-sec" }, bDom));
      }

      const biList = Array.isArray(c.english_bilingual) && c.english_bilingual.length
        ? c.english_bilingual
        : (c.english_points || []).map(pt => ({ en: itemToText(pt), ar: "" }));
      if (biList.length) {
        card.append(el("div", { class: "mc-lc-sec" },
          el("div", { class: "mc-lc-sec-lbl", text: "📘 كلام السلايد بالإنجليزي ومعناه" }),
          el("div", { class: "mc-bilingual-list" }, ...biList.slice(0, 5).map(item =>
            el("div", { class: "mc-bi-row" },
              el("div", { class: "mc-bi-en" },
                el("span", { text: "• " + (item.en || "") }),
                makeSpkBtn(item.en || "")
              ),
              item.ar ? el("div", { class: "mc-bi-ar", html: "👈 " + bidiHtml(item.ar) }) : null
            )
          ))
        ));
      }

      if (c.exam_focus) {
        card.append(el("div", { class: "mc-lc-sec" },
          el("div", { class: "mc-exam-box", style: "font-size:14.5px;", html: `<span class="mc-exam-tag">🔑 مفتاح سؤال الامتحان</span>${bidiHtml(c.exam_focus)}` })
        ));
      }

      const q = (c.clinic_quiz || [])[0];
      if (q?.question_en && Array.isArray(q.options_en) && q.options_en.length >= 2) {
        const qWrap = el("div", { class: "mc-clinic-quiz", style: "padding:12px 14px;" },
          el("div", { class: "mc-cq-hdr" },
            el("b", { text: "🎯 اتأكد إنك فهمت الفكرة" }),
            makeSpkBtn(q.question_en, "اسمع السؤال")
          ),
          el("div", { style: "direction:ltr;text-align:left;font-weight:700;color:var(--navy);font-size:15px;margin:6px 0 10px;", text: q.question_en })
        );

        const cleanOpts = q.options_en.slice(0, 4).map(o => String(o || "").replace(/^\s*[A-Da-d]\s*[\.\)\-:]\s*/, "").trim());
        let correctIdx = typeof q.answer_index === "number" && q.answer_index >= 0 && q.answer_index < cleanOpts.length ? q.answer_index : -1;
        if (correctIdx < 0 && q.answer_en) {
          const m = String(q.answer_en).trim().match(/^([A-Da-d])\b/);
          if (m) correctIdx = "ABCD".indexOf(m[1].toUpperCase());
          if (correctIdx < 0) correctIdx = cleanOpts.findIndex(o => String(q.answer_en).toLowerCase().includes(o.toLowerCase().slice(0, 18)));
        }
        if (correctIdx < 0) correctIdx = 0;

        const feedbackBox = el("div", { class: "explain", hidden: true });
        const optBtns = [];
        cleanOpts.forEach((optTxt, oi) => {
          const btn = el("button", {
            type: "button", class: "opt", style: "margin:6px 0;padding:9px 12px;min-height:42px;",
            onclick: () => {
              optBtns.forEach((b, bi) => {
                b.classList.remove("selected", "right", "wrong");
                if (bi === correctIdx) b.classList.add("right");
                else if (bi === oi) b.classList.add("wrong");
              });
              const isOk = oi === correctIdx;
              feedbackBox.className = "explain " + (isOk ? "is-ok" : "is-bad");
              feedbackBox.innerHTML = (isOk ? "<b>✓ إجابة صحيحة!</b> " : `<b>✕ الإجابة الصح هي (${"ABCD"[correctIdx]}).</b> `) +
                (q.why_ar ? bidiHtml(q.why_ar) : "");
              feedbackBox.hidden = false;
              if (isOk && !masteredSet.has(cid)) doneBtn.click();
            }
          },
            el("span", { class: "opt-ltr", text: "ABCD"[oi] }),
            el("span", { style: "flex:1;", text: optTxt })
          );
          optBtns.push(btn);
          qWrap.append(btn);
        });
        qWrap.append(feedbackBox);
        card.append(qWrap);
      }

      card.append(el("div", { class: "mc-lc-actions" },
        el("button", {
          type: "button", class: "secondary", style: "min-height:38px;font-size:13px;border-radius:99px;",
          text: `🩺 بسّطهالي أكتر (${slideTag})`,
          onclick: () => ctx.openInlineAsk({
            slideNum: sNums[0] || 1,
            conceptTitle: c.title_ar,
            contextSnippet: c.intuition_ar || "",
            prefill: `ممكن تبسطلي جزئية «${c.title_ar}» في [Slide ${sNums[0] || 1}] بمثال تاني أسهل؟`,
            autoSend: true
          })
        })
      ));

      stage.append(card);
      MC_DECK_ITEMS.push({
        label: `الفكرة ${idx + 1} من ${data.concepts.length}`,
        shortLabel: `الفكرة ${idx + 1}`,
        done: masteredSet.has(cid),
        domEl: card
      });
    });

    if (dotsBox) {
      MC_DECK_ITEMS.forEach((item, dIdx) => {
        const b = el("button", {
          type: "button",
          class: "deck-dot-pill" + (dIdx === 0 ? " active" : "") + (item.done ? " done" : ""),
          "data-idx": String(dIdx),
          text: dIdx === 0 ? "🧱 التأسيس" : `${dIdx}. ${(data.concepts[dIdx - 1]?.title_ar || "").slice(0, 22)}`,
          onclick: () => {
            MC_CUR_IDX = dIdx;
            syncMcDeckVisibility();
            window.scrollTo({ top: 0, behavior: "smooth" });
          }
        });
        dotBtns.push(b);
        dotsBox.append(b);
      });
    }
    syncMcDeckVisibility();
  }

  // ==================== CLEAN TEXTBOOK-GRADE A4 PDF HANDOUT BUILDER ====================
  async function renderMcBook(data, diagramUrlMap = new Map()) {
    const pages = [];
    const subjectEn = (data.plan?.subject_en || data.title || "MASTER CLASS").slice(0, 32).toUpperCase();
    let pageNo = 0;

    const mkShell = ({ titleAr, category, sourceRef }) => {
      pageNo++;
      const pg = el("article", { class: "mc-page" },
        el("div", { class: "mc-top-accent" }),
        el("div", { class: "mc-header" },
          el("div", { class: "mc-header-left" },
            el("div", { class: "mc-kicker", html: `<b>MIA STUDY HANDOUT</b> · ${escapeHtml(subjectEn)}` }),
            el("h2", { class: "mc-title-ar", html: bidiHtml(titleAr) })
          ),
          el("div", { class: "mc-cat-pill", text: category || "MASTER CLASS" })
        )
      );
      return bodyEl => {
        pg.append(bodyEl);
        pg.append(el("div", { class: "mc-footer" },
          el("span", { text: "MIA STUDY · FOUNDATION → UNDERSTAND → SOLVE EXAMS" }),
          el("div", { class: "mc-footer-right" },
            el("span", { text: sourceRef || "" }),
            el("span", { class: "mc-pg-num", text: `Page ${String(pageNo).padStart(2, "0")}` })
          )
        ));
        return pg;
      };
    };

    const itemToText = x => {
      if (typeof x === "string") return x;
      if (!x || typeof x !== "object") return String(x ?? "");
      const h = x.head || x.title || x.name || x.label || x.step || x.en || "";
      const d = x.body || x.text || x.desc || x.description || x.details || x.ar || "";
      return (h && d) ? `${h}: ${d}` : (h || d || Object.values(x).filter(v => typeof v === "string").join(" — "));
    };
    const cleanNum = s => String(s || "").replace(/^\s*\d+\s*[\.\)\-–:]\s*/, "").trim();

    {
      pageNo++;
      const pg1 = el("article", { class: "mc-page" },
        el("div", { class: "mc-top-accent" }),
        el("div", { class: "mc-doc-banner" },
          el("div", { class: "mc-doc-eyebrow" },
            el("span", { text: `MIA MASTER CLASS · SLIDES ${data.from}–${data.to}` }),
            el("span", { text: subjectEn })
          ),
          el("h1", { class: "mc-doc-title", html: bidiHtml(data.plan?.cover_title_ar || data.title) }),
          el("p", { class: "mc-doc-sub", html: bidiHtml(data.plan?.lecture_story_ar || "ملزمة مذاكرة منظمة من الصفر.") })
        )
      );

      const p1Body = el("div", { class: "mc-body-flow", style: "padding-top:4px;" });
      const foundPdfDom = renderFoundationChainDom(data.plan, { withAudio: false });
      if (foundPdfDom) {
        foundPdfDom.style.marginBottom = "0";
        p1Body.append(foundPdfDom);
      } else {
        p1Body.append(el("div", { class: "mc-card" },
          el("div", { class: "mc-card-title", text: `خريطة أفكار الملزمة (سلايد ${data.from}–${data.to})` }),
          el("div", { class: "mc-seq" }, ...(data.concepts || []).map((c, idx) =>
            el("div", { class: "mc-seq-row" },
              el("span", { class: "mc-seq-num", text: String(idx + 1) }),
              el("div", { html: `<b>${bidiHtml(c.title_ar || "")}</b> <span style="color:#64748B;font-size:12px;">(Slides ${(c.source_slides || []).join(", ")})</span>` })
            )
          ))
        ));
      }
      pg1.append(p1Body);
      pg1.append(el("div", { class: "mc-footer" },
        el("span", { text: "MIA STUDY · FOUNDATION & ROADMAP" }),
        el("div", { class: "mc-footer-right" },
          el("span", { text: `Slides ${data.from}–${data.to}` }),
          el("span", { class: "mc-pg-num", text: "Page 01" })
        )
      ));
      pages.push(pg1);
    }

    const collectedQuizzes = [];
    (data.concepts || []).forEach((c, cIdx) => {
      const sNums = (c.source_slides || []).length ? c.source_slides : [data.from];
      const slideTag = sNums.length > 2 ? `SLIDES ${sNums[0]}–${sNums[sNums.length - 1]}` : sNums.length === 2 ? `SLIDE ${sNums[0]} & ${sNums[1]}` : `SLIDE ${sNums[0]}`;
      const cleanCat = `CONCEPT ${String(cIdx + 1).padStart(2, "0")} · ${slideTag}`;

      const q0 = (c.clinic_quiz || []).find(q => q?.question_en && Array.isArray(q.options_en) && q.options_en.length >= 2);
      if (q0) collectedQuizzes.push({ ...q0, slideTag, conceptNum: cIdx + 1 });

      const secElementsA = [];
      if (c.intuition_ar) {
        const pCard = el("div", { class: "mc-card" },
          el("div", { class: "mc-card-title", text: "🌱 الشرح الفهمي ببساطة" }),
          el("p", { class: "mc-p", html: bidiHtml(c.intuition_ar) })
        );
        if (c.analogy_ar) {
          pCard.append(el("div", { class: "mc-pdf-analogy", html: `💡 <b>تشبيه:</b> ${bidiHtml(c.analogy_ar)}` }));
        }
        secElementsA.push(pCard);
      }

      const diagSlides = sNums.filter(sn => diagramUrlMap.has(Number(sn))).slice(0, 2);
      if (diagSlides.length) {
        secElementsA.push(el("div", { class: "mc-diag-grid" }, ...diagSlides.map(sn =>
          el("div", { class: "mc-diag-item" },
            el("img", { src: diagramUrlMap.get(Number(sn)), alt: `Slide ${sn}` }),
            el("span", { class: "mc-diag-cap", text: `Figure · Slide ${sn}` })
          )
        )));
      }

      const secElementsB = [];
      const biPts = Array.isArray(c.english_bilingual) && c.english_bilingual.length
        ? c.english_bilingual
        : (c.english_points || []).map(pt => ({ en: itemToText(pt), ar: "" }));
      if (biPts.length) {
        const biRows = biPts.slice(0, 5).map(pt =>
          el("tr", {},
            el("td", { class: "ar-col", html: pt.ar ? bidiHtml(pt.ar) : "—" }),
            el("td", { class: "en-col", text: pt.en || "" })
          )
        );
        secElementsB.push(el("div", { class: "mc-pdf-bi-wrap" },
          el("div", { class: "mc-pdf-bi-hdr" },
            el("b", { text: "📘 كلام السلايد بالإنجليزي ومعناه الطبي" }),
            el("span", { text: slideTag })
          ),
          el("table", { class: "mc-pdf-bi-tbl" }, el("tbody", {}, ...biRows))
        ));
      }

      const blocksToRender = c.intuition_ar ? (c.blocks || []).filter(b => b.type !== "paragraph") : (c.blocks || []);
      let hasVisualBlock = false;
      for (const b of blocksToRender.slice(0, 1)) {
        const bDom = renderVisualBlockDom(b, itemToText, cleanNum);
        if (bDom) { secElementsB.push(bDom); hasVisualBlock = true; }
      }

      if (c.exam_focus) {
        secElementsB.push(el("div", {
          class: "mc-exam-box",
          html: `<span class="mc-exam-tag">🔑 مفتاح حل السؤال</span>${bidiHtml(c.exam_focus)}`
        }));
      }

      const isHeavyConcept = (diagSlides.length > 0 && (biPts.length >= 3 || hasVisualBlock))
        || (biPts.length >= 4 && hasVisualBlock && (c.intuition_ar || "").length > 320);

      if (isHeavyConcept && secElementsA.length && secElementsB.length) {
        const finishA = mkShell({ titleAr: c.title_ar, category: cleanCat + " (1/2)", sourceRef: slideTag });
        pages.push(finishA(el("div", { class: "mc-body-flow" }, ...secElementsA)));

        const finishB = mkShell({ titleAr: `${c.title_ar} — السلايد ومفاتيح الامتحان`, category: cleanCat + " (2/2)", sourceRef: slideTag });
        pages.push(finishB(el("div", { class: "mc-body-flow" }, ...secElementsB)));
      } else {
        const finishAll = mkShell({ titleAr: c.title_ar, category: cleanCat, sourceRef: slideTag });
        pages.push(finishAll(el("div", { class: "mc-body-flow" }, ...secElementsA, ...secElementsB)));
      }
    });

    for (let i = 0; i < collectedQuizzes.length; i += 4) {
      const qChunk = collectedQuizzes.slice(i, i + 4);
      const finishQ = mkShell({
        titleAr: "🎯 اختبر فهمك لمفاتيح الامتحان",
        category: `QUICK EXAM CHECK ${Math.floor(i / 4) + 1}`,
        sourceRef: `Slides ${data.from}–${data.to}`
      });
      const qBody = el("div", { class: "mc-body-flow" });
      const ansSummary = [];
      qChunk.forEach((q, qi) => {
        const qNum = i + qi + 1;
        const cleanOpts = q.options_en.slice(0, 4).map(o => String(o || "").replace(/^\s*[A-Da-d]\s*[\.\)\-:]\s*/, "").trim());
        const ansIdx = typeof q.answer_index === "number" && q.answer_index >= 0 && q.answer_index < cleanOpts.length ? q.answer_index : 0;
        ansSummary.push(`Q${qNum}: ${"ABCD"[ansIdx]} (${cleanOpts[ansIdx] || ""})`);
        qBody.append(el("div", { class: "mc-clinic-quiz" },
          el("div", { class: "mc-cq-hdr" }, el("b", { text: `سؤال الفكرة ${q.conceptNum}` }), el("span", { text: q.slideTag })),
          el("div", { class: "mc-cq-item", style: "margin-bottom:0;" },
            el("div", { class: "mc-cq-q", text: `Q${qNum}. ${q.question_en}` }),
            el("div", { class: "mc-cq-opts" }, ...cleanOpts.map((co, oi) => el("div", { html: `<b>${"ABCD"[oi]}.</b> ${escapeHtml(co)}` })))
          )
        ));
      });
      qBody.append(el("div", { class: "mc-card", style: "background:#ECFDF5;border-color:#A7F3D0;" },
        el("div", { class: "mc-cq-key", html: `<b>✅ Answer Key:</b> ${escapeHtml(ansSummary.join("   |   "))}` })
      ));
      pages.push(finishQ(qBody));
    }

    return pages;
  }

  async function buildDiagramUrlMapForSlides(slideNums) {
    const map = new Map();
    if (!appState.picked?.job) return map;
    const pagesByN = new Map((appState.picked.analyzedPages || []).map(p => [p.n, p]));
    const diagNums = [...new Set(slideNums.map(Number))].filter(n => {
      const p = pagesByN.get(n);
      return p && (p.hasDiagram || p.slideType === "pure_image");
    });
    if (!diagNums.length) return map;

    let pdfDoc = null;
    if (appState.picked.fileKind === "pdf") {
      try { pdfDoc = await openJobPdfDoc(appState.picked.job.id); } catch {}
    }
    try {
      for (const sn of diagNums) {
        const u = await getSlideImageUrl(appState.picked.job.id, sn, pdfDoc);
        if (u) map.set(sn, u);
      }
    } finally {
      if (pdfDoc) { try { await pdfDoc.destroy(); } catch {} }
    }
    return map;
  }

  async function displayMasterClassBook(bookData) {
    CURRENT_MC_DATA = bookData;
    setStage("#view-mc", "studio");

    const allReferencedSlides = (bookData.concepts || []).flatMap(c => c.source_slides || []);
    const diagMap = await buildDiagramUrlMapForSlides(allReferencedSlides);

    renderInteractiveMcPlayer(bookData, diagMap);

    const bookPages = await renderMcBook(bookData, diagMap);
    const printBook = $("#mc-print-book");
    printBook.innerHTML = "";
    const stage = $("#mc-preview-stage");
    stage.innerHTML = "";
    const availW = Math.min(780, stage.clientWidth || (window.innerWidth - 56));
    const scale = Math.min(1, availW / 794);

    for (const pg of bookPages) {
      printBook.append(pg.cloneNode(true));
      const inner = el("div", { class: "mc-frame-inner" }, pg);
      inner.style.transform = `scale(${scale})`;
      const frame = el("div", { class: "mc-frame", style: `width:${Math.round(794 * scale)}px; min-height:${Math.round(1122 * scale)}px;` }, inner);
      requestAnimationFrame(() => { frame.style.height = Math.ceil((pg.scrollHeight || 1122) * scale) + "px"; });
      stage.append(frame);
    }

    $("#mc-preview-title").textContent = `ملزمة الـ PDF · سلايد ${bookData.from}–${bookData.to} (${bookPages.length} صفحة A4)`;
    $("#mc-download").disabled = false;
    if ($("#mc-direct-pdf")) $("#mc-direct-pdf").disabled = false;
    switchMcDisplayMode("interactive");
  }

  function triggerMcPrintPdf() {
    safeTriggerPrint({
      bodyClass: "printing-mc",
      styleId: "mc-portrait-page",
      pageCss: "@media print { @page { size: A4 portrait; margin: 0; } }",
      statusEl: $("#mc-dl-status"),
      statusMsg: ""
    });
  }

  if ($("#mc-cancel")) $("#mc-cancel").onclick = () => { appState.toolAbort?.abort(); };
  if ($("#mc-download")) $("#mc-download").onclick = triggerMcPrintPdf;
  if ($("#mc-preview-dl")) $("#mc-preview-dl").onclick = triggerMcPrintPdf;
  if ($("#mc-direct-pdf")) {
    $("#mc-direct-pdf").onclick = () => downloadPagesAsDirectPdf({
      pagesContainer: $("#mc-print-book"),
      orientation: "portrait",
      fileName: `${appState.picked?.title || "Master_Class"}_${appState.range.from}-${appState.range.to}.pdf`,
      statusEl: $("#mc-dl-status"),
      btnEl: $("#mc-direct-pdf")
    });
  }
  if ($("#mc-hide-ans")) {
    $("#mc-hide-ans").onclick = e => {
      const hiddenNow = $("#mc-preview-stage").classList.toggle("hide-answers");
      e.target.textContent = hiddenNow ? "👁️ إظهار الإجابات" : "🙈 إخفاء الإجابات";
    };
  }

  $("#mc-run").onclick = async () => {
    if (!appState.picked) return;
    if (!requireApiAccess()) return;

    const from = Math.max(1, parseInt($("#mc-from").value, 10) || 1);
    const to = Math.min(appState.picked.pages, Math.max(from, parseInt($("#mc-to").value, 10) || appState.picked.pages));
    ctx.setRangeSelection(from, to);
    const targetNums = [];
    for (let n = from; n <= to; n++) targetNums.push(n);

    const mcRole = $("#mc-model")?.value || "gemini";
    const opts = { lang: $("#mc-lang").value, depth: $("#mc-depth").value, notes: ($("#mc-notes").value || "").trim(), role: mcRole };

    const ac = createToolAbortController();
    const sig = ac.signal;
    $("#mc-run").disabled = true;

    // ISOLATED STAGE 2: Setup vanishes 100%, Studio Loader appears ALONE!
    setStage("#view-mc", "loading");
    const loader = mountStudioLoader($("#mc-loader-mount"), {
      worldKey: "mc",
      title: `جاري تحضير شرح السلايدات (${from}–${to})…`,
      milestones: ["قراءة السلايدات", "بناء سلّم التأسيس", "تجهيز بطاقات الشرح"],
      onCancel: () => ac.abort()
    });

    try {
      const allSlides = await ensureSlidesReadyForTools(targetNums, msg => {
        $("#mc-status").textContent = msg;
        loader?.update({ status: msg });
      }, { onlyMissingText: true });
      const slice = allSlides.slice(from - 1, to);
      if (!slice.some(s => (s.text || "").trim().length >= 8 || s.hasDiagram)) {
        throw new Error("تعذّر قراءة نصوص السلايدات المختارة — اتأكد من وضوح الملف.");
      }

      const bookData = await generateMasterClassBook({
        slice,
        from,
        to,
        title: appState.picked.title || appState.picked.name.replace(/\.(pdf|pptx)$/i, ""),
        opts,
        settings: ctx.getSettings(),
        signal: sig,
        onProgress: ({ pct, status }) => {
          if (typeof pct === "number") $("#mc-bar").style.width = `${pct}%`;
          if (status) $("#mc-status").textContent = status;
          loader?.update({ pct, status });
        }
      });

      if (appState.picked.job) {
        appState.picked.job.mcParts = appState.picked.job.mcParts || {};
        appState.picked.job.mcParts[`${from}-${to}`] = bookData;
        appState.picked.job.mcData = bookData;
        await store.saveJob(appState.picked.job, true);
        $("#mc-saved-pill").hidden = false;
      }

      loader?.stop();
      await ctx.syncAllRangeUIs();
      await displayMasterClassBook(bookData);
    } catch (e) {
      loader?.stop();
      setStage("#view-mc", "setup");
      if (e.code !== "aborted" && e.name !== "AbortError") {
        toast(e.message || "تعذّر توليد الشرح", "err");
      }
    } finally {
      $("#mc-run").disabled = false;
      appState.toolAbort = null;
      ctx.syncAllRangeUIs();
    }
  };

  return { displayMasterClassBook };
}
