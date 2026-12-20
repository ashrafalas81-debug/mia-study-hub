// ==================== TOOL: EL-ZATOUNA v2 — CLEAN 3-TAB HUB (MY EXAM PRO v49) ====================
import { $, el, toast } from "../../core/dom-utils.js";
import { speakEn } from "../../core/speech.js";
import { store } from "../../core/storage.js";
import { requireApiAccess } from "../../core/ai-client.js";
import { ensureSlidesReadyForTools } from "../../core/vision-ocr.js";
import { setStage, mountStudioLoader } from "../../core/studio-ui.js";
import {
  hasNewZatounaSchema,
  stripZtMarkers,
  formatZatounaHtml,
  generateZatounaData
} from "./engine.js";
import { buildZatounaPrintBook, triggerZatounaPrintPdf, downloadZatounaDirectPdf } from "./pdf.js";

// ==================== UNIFIED CRISP SVG ICONS (1.9px stroke, round caps) ====================
const ZT_ICONS = {
  bolt: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,
  bulb: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/></svg>`,
  layers: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>`,
  msg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`,
  checkCircle: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>`,
  refresh: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>`,
  eyeOff: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`,
  eye: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`,
  arrowLeft: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>`,
  download: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
  printer: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>`,
  sliders: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/></svg>`
};

function zIco(name, cls = "zt-ico") {
  return el("span", { class: cls, "aria-hidden": "true", html: ZT_ICONS[name] || "" });
}

export function initZatounaTool(ctx) {
  let CURRENT_ZT_DATA = null;
  let ACTIVE_TAB = "items"; // "items" | "tricks" | "game"
  let SELF_TEST_MODE = false;
  let GAME_SET_IDX = 0;
  let GAME_QUEUE = [];
  let GAME_MASTERED = 0;
  let GAME_TOTAL = 0;
  let GAME_LOCKED = false;
  let GAME_TIMER = null;

  // Hide legacy filter toolbar / station dots / bottom deck nav cleanly without touching index.html
  function hideLegacyChrome() {
    if ($("#zt-toolbar")) $("#zt-toolbar").hidden = true;
    if ($("#zt-station-dots")) $("#zt-station-dots").hidden = true;
    if ($("#zt-deck-nav")) $("#zt-deck-nav").hidden = true;
  }

  function makeAskInlineBtn(slideNum, title, snippet, prefill) {
    return el("button", {
      type: "button",
      class: "ep-ask-btn",
      onclick: () => ctx.openInlineAsk({
        slideNum: slideNum || 1,
        conceptTitle: title,
        contextSnippet: snippet || "",
        prefill: prefill || "",
        autoSend: Boolean(prefill)
      })
    }, zIco("msg", "zt-ico sm"), el("span", { text: "اسأل دكتورك" }));
  }

  // ==================== TAB 1: شفرة السؤال (MCQ TRIGGER & CONCEPT CARDS) ====================
  function renderItemsTab(container, ztData) {
    const items = ztData.items || [];
    const subbar = el("div", { class: "ep-subbar" },
      el("span", { class: "ep-sub-count", text: `${items.length} شفرة سؤال` }),
      el("div", { class: "ep-sub-actions" },
        el("button", {
          type: "button",
          class: "ep-pill-btn" + (SELF_TEST_MODE ? " on" : ""),
          onclick: () => {
            SELF_TEST_MODE = !SELF_TEST_MODE;
            renderActiveTab();
          }
        }, zIco(SELF_TEST_MODE ? "eye" : "eyeOff", "zt-ico sm"), el("span", { text: SELF_TEST_MODE ? "إظهار الإجابات" : "اختبر نفسك" })),
        el("button", {
          type: "button",
          class: "ep-pill-btn",
          onclick: () => regenerateCurrentRange()
        }, zIco("refresh", "zt-ico sm"), el("span", { text: "تحديث" }))
      )
    );
    container.append(subbar);

    if (!items.length) {
      container.append(el("div", { class: "ep-empty", text: "لا توجد شفرات أسئلة في هذا الجزء بعد — اضغط «تحديث» لإعادة التوليد." }));
      return;
    }

    const list = el("div", { class: "ep-list" });
    items.forEach((it, idx) => {
      const ansEl = el("button", {
        type: "button",
        class: "ep-ans-line" + (SELF_TEST_MODE ? " masked" : ""),
        title: SELF_TEST_MODE ? "اضغط لكشف الإجابة" : "اضغط لسماع النطق الطبي",
        onclick: e => {
          if (ansEl.classList.contains("masked")) {
            ansEl.classList.remove("masked");
            return;
          }
          const enOnly = String(it.ans || "").split("—")[0].trim();
          if (enOnly) speakEn(enOnly, e);
        }
      },
        el("span", { class: "ep-ans-text", html: formatZatounaHtml(it.ans, { forPdf: false }) }),
        el("span", { class: "ep-ans-hint", text: "اضغط لكشف الإجابة" })
      );

      const card = el("article", { class: "ep-card" },
        el("div", { class: "ep-card-top" },
          el("span", { class: "ep-num-badge", text: `#${idx + 1}` }),
          el("span", { class: "ep-slide-badge", dir: "ltr", text: `S${it.slide}` })
        ),
        el("div", { class: "ep-cue-line", html: formatZatounaHtml(it.cue, { forPdf: false }) }),
        ansEl,
        it.explain ? el("div", { class: "ep-explain-line", html: formatZatounaHtml(it.explain, { forPdf: false }) }) : null,
        el("div", { class: "ep-card-foot" },
          makeAskInlineBtn(
            it.slide,
            `شفرة سؤال #${idx + 1} (S${it.slide})`,
            `${it.cue} -> ${it.ans}`,
            `بسّطلي ليه إجابة «${it.cue}» هي «${it.ans}» بمثال سهل من المحاضرة؟`
          )
        )
      );
      list.append(card);
    });
    container.append(list);
  }

  // ==================== TAB 2: تريكات الدكاترة (CONCEPT + TRAP + VS) ====================
  function renderTricksTab(container, ztData) {
    const tricks = ztData.tricks || [];
    const subbar = el("div", { class: "ep-subbar" },
      el("span", { class: "ep-sub-count", text: `${tricks.length} تريكة دكتور` }),
      el("div", { class: "ep-sub-actions" },
        el("button", {
          type: "button",
          class: "ep-pill-btn",
          onclick: () => regenerateCurrentRange()
        }, zIco("refresh", "zt-ico sm"), el("span", { text: "تحديث" }))
      )
    );
    container.append(subbar);

    if (!tricks.length) {
      container.append(el("div", { class: "ep-empty", text: "لا توجد تريكات في هذا الجزء بعد — اضغط «تحديث» لإعادة التوليد." }));
      return;
    }

    const list = el("div", { class: "ep-list" });
    tricks.forEach((tr, idx) => {
      const card = el("article", { class: "ep-card" },
        el("div", { class: "ep-card-top" },
          el("span", { class: "ep-trick-title", dir: "ltr", text: tr.title }),
          el("span", { class: "ep-slide-badge", dir: "ltr", text: `S${tr.slide}` })
        ),
        tr.concept ? el("div", { class: "ep-concept-line", html: formatZatounaHtml(tr.concept, { forPdf: false }) }) : null,
        tr.trap ? el("div", { class: "ep-trap-row", html: `<b>تريكة الامتحان:</b> ${formatZatounaHtml(tr.trap, { forPdf: false })}` }) : null,
        tr.vs ? el("div", { class: "ep-vs-row", html: `<b>متتلخبطش:</b> ${formatZatounaHtml(tr.vs, { forPdf: false })}` }) : null,
        el("div", { class: "ep-card-foot" },
          makeAskInlineBtn(
            tr.slide,
            tr.title,
            `${tr.concept}\n${tr.trap}`,
            `فهمني تريكة «${tr.title}» أكتر وإزاي بتيجي في الامتحان؟`
          )
        )
      );
      list.append(card);
    });
    container.append(list);
  }

  // ==================== TAB 3: افصل المتشابهات (INTERACTIVE SORTING GAME) ====================
  function startGameSet(ztData, setIdx) {
    clearTimeout(GAME_TIMER);
    const sets = ztData.sets || [];
    if (!sets.length) return;
    GAME_SET_IDX = Math.max(0, Math.min(sets.length - 1, setIdx));
    const curSet = sets[GAME_SET_IDX];
    GAME_QUEUE = curSet.drills.map((d, i) => ({ ...d, id: i }));
    GAME_TOTAL = GAME_QUEUE.length;
    GAME_MASTERED = 0;
    GAME_LOCKED = false;
  }

  function renderGameTab(container, ztData) {
    const sets = ztData.sets || [];
    if (!sets.length) {
      container.append(el("div", { class: "ep-empty" },
        el("p", { style: "margin:0 0 10px;", text: "لا توجد مجموعات تفريق في هذا الجزء بعد." }),
        el("button", { type: "button", class: "ep-pill-btn on", onclick: () => regenerateCurrentRange() },
          zIco("refresh", "zt-ico sm"), el("span", { text: "توليد اللعبة الآن" })
        )
      ));
      return;
    }

    if (GAME_TOTAL === 0 || GAME_SET_IDX >= sets.length) {
      startGameSet(ztData, 0);
    }

    // Group switcher pills
    const pillsRow = el("div", { class: "zt-game-pills" });
    sets.forEach((st, idx) => {
      pillsRow.append(el("button", {
        type: "button",
        class: "zt-game-pill" + (idx === GAME_SET_IDX ? " on" : ""),
        text: st.groupTitle,
        onclick: () => { startGameSet(ztData, idx); renderActiveTab(); }
      }));
    });
    container.append(pillsRow);

    const curSet = sets[GAME_SET_IDX];
    const pct = GAME_TOTAL > 0 ? Math.round((GAME_MASTERED / GAME_TOTAL) * 100) : 0;
    container.append(el("div", { class: "zt-game-prog-wrap" },
      el("div", { class: "zt-game-prog-meta" },
        el("b", { text: curSet.groupTitle }),
        el("span", { text: `متقن: ${GAME_MASTERED} / ${GAME_TOTAL}` })
      ),
      el("div", { class: "zt-game-bar" }, el("div", { class: "zt-game-bar-fill", style: `width:${pct}%;` }))
    ));

    // Completion Card!
    if (!GAME_QUEUE.length) {
      const hasNextSet = GAME_SET_IDX < sets.length - 1;
      container.append(el("div", { class: "zt-game-done" },
        el("span", { class: "zt-game-done-ico" }, zIco("checkCircle")),
        el("h3", { text: "فصلت بينهم 100%!" }),
        el("p", { text: `أتقنت كل الـ ${GAME_TOTAL} فروقات في «${curSet.groupTitle}» بدون أخطاء متبقية.` }),
        el("div", { class: "zt-game-done-btns" },
          el("button", {
            type: "button", class: "ep-pill-btn",
            onclick: () => { startGameSet(ztData, GAME_SET_IDX); renderActiveTab(); }
          }, zIco("refresh", "zt-ico sm"), el("span", { text: "العبها تاني" })),
          hasNextSet
            ? el("button", {
                type: "button", class: "zt-next-grp-btn",
                onclick: () => { startGameSet(ztData, GAME_SET_IDX + 1); renderActiveTab(); }
              }, el("span", { text: "المجموعة التالية" }), zIco("arrowLeft", "zt-ico sm"))
            : null
        )
      ));
      return;
    }

    const currentDrill = GAME_QUEUE[0];
    const feedbackBox = el("div", { class: "zt-game-why", hidden: true });
    const optsGrid = el("div", { class: "zt-game-opts" });
    const optBtns = [];

    curSet.options.forEach((optName, oi) => {
      const btn = el("button", {
        type: "button",
        class: "zt-game-opt",
        onclick: () => {
          if (GAME_LOCKED) return;
          GAME_LOCKED = true;
          const isRight = (oi === currentDrill.ans);
          optBtns.forEach((b, bi) => {
            b.disabled = true;
            if (bi === currentDrill.ans) b.classList.add("right");
            else if (bi === oi) b.classList.add("wrong");
          });
          feedbackBox.className = "zt-game-why " + (isRight ? "ok" : "bad");
          feedbackBox.innerHTML = `<b>${isRight ? "صح ممتاز!" : `الصح: ${stripZtMarkers(curSet.options[currentDrill.ans])}`}</b> ${currentDrill.why ? formatZatounaHtml(currentDrill.why, { forPdf: false }) : ""}`;
          feedbackBox.hidden = false;

          if (isRight) {
            GAME_QUEUE.shift();
            GAME_MASTERED++;
            GAME_TIMER = setTimeout(() => { GAME_LOCKED = false; renderActiveTab(); }, 650);
          } else {
            // Re-queue wrong clue at the end of the round!
            const missed = GAME_QUEUE.shift();
            GAME_QUEUE.push(missed);
            const nextBtn = el("button", {
              type: "button",
              class: "zt-continue-btn",
              onclick: () => { GAME_LOCKED = false; renderActiveTab(); }
            }, el("span", { text: "السؤال التالي (هنرجعله آخر الجولة)" }), zIco("arrowLeft", "zt-ico sm"));
            feedbackBox.append(nextBtn);
          }
        }
      }, el("span", { dir: "ltr", text: optName }));
      optBtns.push(btn);
      optsGrid.append(btn);
    });

    container.append(el("div", { class: "zt-game-card" },
      el("span", { class: "zt-game-prompt-lbl", text: "الصفة دي تبع مين؟" }),
      el("div", { class: "zt-game-clue", html: formatZatounaHtml(currentDrill.clue, { forPdf: false }) }),
      optsGrid,
      feedbackBox
    ));
  }

  // ==================== MAIN 3-TAB HUB SHELL ====================
  function renderActiveTab() {
    const bodyMount = $("#zt-hub-tab-body");
    if (!bodyMount || !CURRENT_ZT_DATA) return;
    bodyMount.innerHTML = "";
    for (const btn of document.querySelectorAll("#zt-seg-bar .ep-seg-btn")) {
      btn.classList.toggle("on", btn.dataset.tab === ACTIVE_TAB);
    }
    if (ACTIVE_TAB === "items") renderItemsTab(bodyMount, CURRENT_ZT_DATA);
    else if (ACTIVE_TAB === "tricks") renderTricksTab(bodyMount, CURRENT_ZT_DATA);
    else renderGameTab(bodyMount, CURRENT_ZT_DATA);
  }

  function renderLegacyUpgradeNotice(ztData) {
    const stage = $("#zt-stage");
    stage.innerHTML = "";
    stage.append(el("div", { class: "zt-legacy-card" },
      el("h3", { text: "النسخة الجديدة من الزتونة (3 تابات تفاعلية)" }),
      el("p", { text: `الجزء المحفوظ حالياً (${ztData.from}–${ztData.to}) مبني على النسخة القديمة. اضغط تحديث عشان نحوّله لـ «شفرة السؤال» + «تريكات الدكاترة» + لعبة «افصل المتشابهات».` }),
      el("div", { style: "display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-top:12px;" },
        el("button", {
          type: "button", class: "zt-next-grp-btn",
          onclick: () => regenerateCurrentRange()
        }, zIco("refresh", "zt-ico sm"), el("span", { text: "تحديث للشكل الجديد الآن" })),
        el("button", {
          type: "button", class: "ep-pill-btn",
          onclick: () => triggerZatounaPrintPdf(ztData, ctx.getPicked()?.title)
        }, zIco("printer", "zt-ico sm"), el("span", { text: "طباعة النسخة القديمة" }))
      )
    ));
  }

  function displayZatouna(ztData) {
    CURRENT_ZT_DATA = ztData;
    SELF_TEST_MODE = false;
    GAME_SET_IDX = 0;
    GAME_TOTAL = 0;
    GAME_QUEUE = [];
    clearTimeout(GAME_TIMER);

    setStage("#view-zt", "studio");
    hideLegacyChrome();

    const stage = $("#zt-stage");
    stage.innerHTML = "";

    if (!hasNewZatounaSchema(ztData)) {
      renderLegacyUpgradeNotice(ztData);
      return;
    }

    const picked = ctx.getPicked();
    const ztParts = picked?.job?.ztParts || {};
    const partKeys = Object.keys(ztParts).filter(k => hasNewZatounaSchema(ztParts[k]));

    // Top Header with optional Part Selector + PDF Export Buttons
    const actionsRow = el("div", { class: "zt-head-actions" },
      el("button", {
        type: "button", class: "ep-pill-btn",
        onclick: () => setStage("#view-zt", "setup")
      }, zIco("sliders", "zt-ico sm"), el("span", { text: "جزء آخر" })),
      el("button", {
        type: "button", class: "ep-pill-btn",
        onclick: () => triggerZatounaPrintPdf(CURRENT_ZT_DATA, picked?.title)
      }, zIco("printer", "zt-ico sm"), el("span", { text: "طباعة / PDF نصي" })),
      el("button", {
        type: "button", class: "zt-pdf-main-btn",
        onclick: () => downloadZatounaDirectPdf(CURRENT_ZT_DATA, picked?.title)
      }, zIco("download", "zt-ico sm"), el("span", { text: "تحميل PDF" }))
    );

    const titleWrap = el("div", { class: "zt-head-info" },
      el("h2", { text: "الزتونة" }),
      el("span", { text: `سلايد ${ztData.from}–${ztData.to} · ${(ztData.items || []).length} شفرة · ${(ztData.tricks || []).length} تريكة · ${(ztData.sets || []).length} مجموعات تفريق` })
    );

    const headCard = el("div", { class: "zt-hub-head" }, titleWrap, actionsRow);

    if (partKeys.length > 1) {
      const sel = el("select", { class: "zt-part-select" });
      partKeys.forEach((pk, idx) => {
        const pd = ztParts[pk];
        const opt = el("option", { value: pk, text: `الجزء ${idx + 1} · شرائح S${pd.from}–S${pd.to}` });
        if (pk === `${ztData.from}-${ztData.to}`) opt.selected = true;
        sel.append(opt);
      });
      sel.onchange = () => {
        const next = ztParts[sel.value];
        if (next) displayZatouna(next);
      };
      headCard.append(sel);
    }

    // 3-Segment Tab Bar (.ep-seg)
    const segBar = el("div", { id: "zt-seg-bar", class: "ep-seg" },
      el("button", {
        type: "button", class: "ep-seg-btn on", "data-tab": "items",
        onclick: () => { ACTIVE_TAB = "items"; renderActiveTab(); }
      }, zIco("bolt", "zt-ico sm"), el("span", { text: "شفرة السؤال" })),
      el("button", {
        type: "button", class: "ep-seg-btn", "data-tab": "tricks",
        onclick: () => { ACTIVE_TAB = "tricks"; renderActiveTab(); }
      }, zIco("bulb", "zt-ico sm"), el("span", { text: "تريكات الدكاترة" })),
      el("button", {
        type: "button", class: "ep-seg-btn", "data-tab": "game",
        onclick: () => { ACTIVE_TAB = "game"; renderActiveTab(); }
      }, zIco("layers", "zt-ico sm"), el("span", { text: "افصل المتشابهات" }))
    );

    const bodyMount = el("div", { id: "zt-hub-tab-body" });

    stage.append(headCard, segBar, bodyMount);

    // Delegate pronunciation clicks on <bdi class="en-inline" data-speak="...">
    stage.addEventListener("click", e => {
      const term = e.target.closest("bdi.en-inline[data-speak]");
      if (term) speakEn(term.getAttribute("data-speak"), e);
    });

    ACTIVE_TAB = "items";
    renderActiveTab();
    buildZatounaPrintBook(ztData, picked?.title);
  }

  function openZatounaView() {
    const picked = ctx.getPicked();
    if (!picked) { ctx.showView("view-hub"); return; }
    ctx.leaveAll();
    ctx.showView("view-zt");
    ctx.syncAllRangeUIs();
    const range = ctx.getRangeState();
    const partKey = `${range.from}-${range.to}`;
    const savedZt = picked.job?.ztParts?.[partKey] || picked.job?.ztData;
    if (savedZt && (hasNewZatounaSchema(savedZt) || savedZt?.nodes?.length)) {
      $("#zt-saved-pill").hidden = false;
      displayZatouna(savedZt);
    } else {
      $("#zt-saved-pill").hidden = true;
      setStage("#view-zt", "setup");
    }
  }

  async function regenerateCurrentRange() {
    const picked = ctx.getPicked();
    if (!picked) return;
    if (!requireApiAccess()) return;

    const from = Math.max(1, parseInt($("#zt-from").value, 10) || CURRENT_ZT_DATA?.from || 1);
    const to = Math.min(picked.pages, Math.max(from, parseInt($("#zt-to").value, 10) || CURRENT_ZT_DATA?.to || picked.pages));
    ctx.setRangeSelection(from, to);
    const targetNums = [];
    for (let n = from; n <= to; n++) targetNums.push(n);

    const ctl = ctx.createToolAbortController();
    if ($("#zt-run")) $("#zt-run").disabled = true;

    setStage("#view-zt", "loading");
    const loader = mountStudioLoader($("#zt-loader-mount"), {
      worldKey: "zt",
      title: `جاري بناء الزتونة التفاعلية (${from}–${to})…`,
      milestones: ["قراءة السلايدات", "شفرات الأسئلة والتريكات", "لعبة افصل المتشابهات"],
      onCancel: () => ctx.abortActiveTool()
    });

    try {
      const allSlides = await ensureSlidesReadyForTools(targetNums, msg => {
        if ($("#zt-status")) $("#zt-status").textContent = msg;
        loader?.update({ status: msg });
      }, { onlyMissingText: true });
      const slice = allSlides.slice(from - 1, to);
      if (!slice.some(s => (s.text || "").trim().length >= 8 || s.hasDiagram)) {
        throw new Error("تعذّر قراءة نصوص السلايدات المختارة — تأكد من وضوح الملف.");
      }

      const ztData = await generateZatounaData({
        slidesSlice: slice,
        from,
        to,
        title: picked.title || picked.name,
        settings: ctx.getSettings(),
        signal: ctl.signal,
        onProgress: ({ pct, text }) => {
          if ($("#zt-bar")) $("#zt-bar").style.width = `${pct}%`;
          if ($("#zt-status")) $("#zt-status").textContent = text;
          loader?.update({ pct, status: text });
        }
      });

      if (picked.job) {
        picked.job.ztParts ||= {};
        picked.job.ztParts[`${from}-${to}`] = ztData;
        picked.job.ztData = ztData;
        await store.saveJob(picked.job, true);
      }

      loader?.stop();
      $("#zt-saved-pill").hidden = false;
      displayZatouna(ztData);
      await ctx.syncHubToolBadges();
      await ctx.syncAllRangeUIs();
    } catch (err) {
      loader?.stop();
      setStage("#view-zt", "setup");
      if (err?.name !== "AbortError" && err?.code !== "aborted") {
        toast(err.message || "فشل استخراج الزتونة", "err");
      }
    } finally {
      if ($("#zt-run")) $("#zt-run").disabled = false;
      ctx.syncAllRangeUIs();
    }
  }

  // Wire existing index.html buttons safely
  if ($("#zt-edit-setup")) $("#zt-edit-setup").onclick = () => setStage("#view-zt", "setup");
  if ($("#zt-open-saved-btn")) {
    $("#zt-open-saved-btn").onclick = () => {
      const picked = ctx.getPicked();
      const range = ctx.getRangeState();
      const saved = picked?.job?.ztParts?.[`${range.from}-${range.to}`] || CURRENT_ZT_DATA || picked?.job?.ztData;
      if (saved && (hasNewZatounaSchema(saved) || saved?.nodes?.length)) displayZatouna(saved);
    };
  }
  if ($("#zt-cancel")) $("#zt-cancel").onclick = () => { ctx.abortActiveTool(); };
  if ($("#zt-print-btn")) $("#zt-print-btn").onclick = () => triggerZatounaPrintPdf(CURRENT_ZT_DATA, ctx.getPicked()?.title);
  if ($("#zt-direct-pdf")) $("#zt-direct-pdf").onclick = async () => downloadZatounaDirectPdf(CURRENT_ZT_DATA, ctx.getPicked()?.title);
  if ($("#zt-run")) $("#zt-run").onclick = regenerateCurrentRange;

  return { openZatounaView, displayZatouna };
}
