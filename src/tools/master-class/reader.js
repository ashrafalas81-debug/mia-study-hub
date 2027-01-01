// ==================== MASTER CLASS: FULLSCREEN READER, Aa POPOVER & QUICK-JUMP ====================
import { el, safeLS } from "../../core/dom-utils.js";
import { ico, cleanDisplayText, cleanPrintText, formatMcProseHtml, renderMcProseBlocks, buildEnrichedAskContext } from "./format.js";
import { itemToText, renderFoundationChainDom, renderVisualBlockDom } from "./foundation.js";

const PREF_THEME = "mia-mc-theme";
const PREF_SIZE = "mia-mc-size";
const PREF_SHOW_SLIDE = "mia-mc-show-slide";

export function createMcReader({
  deckOverlay,
  jumpModal,
  aaPopover,
  lightbox,
  voiceNotes,
  loadSlideImg,
  prefetchSlides,
  persistBook,
  openInlineAsk,
  onTriggerPrintPdf,
  onTriggerDirectPdf,
  onGenerateFoundationOnDemand,
  onCloseDeck,
  getState
}) {
  let mcTheme = safeLS.get(PREF_THEME) || "ivory";
  if (!["ivory", "sage", "slate"].includes(mcTheme)) mcTheme = "ivory";
  let mcSize = safeLS.get(PREF_SIZE) || "17.5px";
  if (!["16px", "17.5px", "19.5px"].includes(mcSize)) mcSize = "17.5px";
  let mcShowSlide = safeLS.get(PREF_SHOW_SLIDE) !== "0";

  function applyReaderPrefs() {
    deckOverlay.setAttribute("data-mc-theme", mcTheme);
    deckOverlay.style.setProperty("--mc-font-size", mcSize);
    deckOverlay.classList.toggle("hide-slides", !mcShowSlide);
  }
  applyReaderPrefs();

  function closeAaPopover() { aaPopover.hidden = true; aaPopover.innerHTML = ""; }

  function toggleAaPopover(anchorBtn) {
    if (!aaPopover.hidden) { closeAaPopover(); return; }
    aaPopover.innerHTML = "";

    const themeRow = el("div", { class: "mc-aa-row" },
      el("span", { class: "mc-aa-lbl", text: "خلفية القراءة" }),
      el("div", { class: "mc-aa-swatches" },
        ...[["ivory", "كريمي", "#f5f2eb"], ["sage", "أخضر", "#eef4f1"], ["slate", "أبيض", "#f1f5f9"]].map(([k, lbl, hex]) => el("button", {
          type: "button",
          class: "mc-aa-swatch" + (mcTheme === k ? " on" : ""),
          onclick: () => {
            mcTheme = k; safeLS.set(PREF_THEME, k); applyReaderPrefs();
            closeAaPopover(); toggleAaPopover(anchorBtn);
          }
        }, el("i", { style: `background:${hex};` }), el("span", { text: lbl })))
      )
    );

    const sizeRow = el("div", { class: "mc-aa-row" },
      el("span", { class: "mc-aa-lbl", text: "حجم الخط" }),
      el("div", { class: "mc-aa-sizes" },
        ...[["16px", "عادي"], ["17.5px", "مريح"], ["19.5px", "كبير"]].map(([sz, lbl]) => el("button", {
          type: "button",
          class: "mc-aa-sz" + (mcSize === sz ? " on" : ""),
          text: lbl,
          onclick: () => {
            mcSize = sz; safeLS.set(PREF_SIZE, sz); applyReaderPrefs();
            closeAaPopover(); toggleAaPopover(anchorBtn);
          }
        }))
      )
    );

    const slideToggle = el("label", { class: "mc-aa-check" },
      el("input", {
        type: "checkbox",
        ...(mcShowSlide ? { checked: "checked" } : {}),
        onchange: e => {
          mcShowSlide = e.target.checked;
          safeLS.set(PREF_SHOW_SLIDE, mcShowSlide ? "1" : "0");
          applyReaderPrefs();
        }
      }),
      el("span", { text: "إظهار صورة السلايد الأصلية" })
    );

    const pdfRow = el("div", { class: "mc-aa-pdf-row" },
      el("button", { type: "button", class: "mc-aa-pdf-btn", text: "تحميل PDF", onclick: () => { closeAaPopover(); onTriggerDirectPdf(); } }),
      el("button", { type: "button", class: "mc-aa-pdf-btn ghost", text: "طباعة نصية", onclick: () => { closeAaPopover(); onTriggerPrintPdf(); } })
    );

    aaPopover.append(themeRow, sizeRow, slideToggle, pdfRow);
    const r = anchorBtn.getBoundingClientRect();
    const w = Math.min(280, window.innerWidth - 24);
    aaPopover.style.width = `${w}px`;
    aaPopover.style.top = `${Math.round(r.bottom + 8)}px`;
    aaPopover.style.left = `${Math.max(12, Math.min(window.innerWidth - w - 12, Math.round(r.left)))}px`;
    aaPopover.hidden = false;
  }

  document.addEventListener("click", e => {
    if (!aaPopover.hidden && !e.target.closest("#mc-aa-pop") && !e.target.closest(".fs-aa-btn")) {
      closeAaPopover();
    }
  });

  function closeMcDeck() {
    voiceNotes.stopDictation();
    voiceNotes.clearSaveTimer();
    const st = getState();
    st.activeGroup = -1;
    deckOverlay.hidden = true;
    deckOverlay.innerHTML = "";
    jumpModal.hidden = true;
    closeAaPopover();
    document.body.classList.remove("mc-in-fs-deck");
    onCloseDeck?.();
  }

  function openFoundationReader(data) {
    voiceNotes.stopDictation();
    const st = getState();
    st.activeGroup = -2;
    applyReaderPrefs();
    document.body.classList.add("mc-in-fs-deck");
    deckOverlay.innerHTML = "";

    const aaBtn = el("button", { type: "button", class: "fs-aa-btn", text: "Aa", title: "إعدادات القراءة", onclick: () => toggleAaPopover(aaBtn) });
    const topBar = el("div", { class: "fs-bar" },
      el("div", { class: "fs-bar-inner" },
        el("button", { type: "button", class: "fs-back-btn", onclick: closeMcDeck }, ico("arrowRight", "mc-ico sm"), el("span", { text: "خروج" })),
        el("span", { class: "fs-jump-pill static", text: "سلّم التأسيس" }),
        aaBtn
      )
    );

    const card = el("article", { class: "ccard mc-found-card" });
    if (data.plan?.lecture_story_ar) {
      card.append(el("p", { class: "mc-story-lead", html: formatMcProseHtml(data.plan.lecture_story_ar) }));
    }
    const foundDom = renderFoundationChainDom(data.plan, { withAudio: true });
    if (foundDom) card.append(foundDom);
    else {
      const genBtn = el("button", {
        type: "button", class: "mc-vpri-btn", style: "width:100%;justify-content:center;padding:12px;",
        text: "توليد سلّم التأسيس المتسلسل",
        onclick: () => onGenerateFoundationOnDemand(data, genBtn)
      });
      card.append(genBtn);
    }

    const foot = el("div", { class: "fs-foot" },
      el("div", { class: "fs-foot-inner" },
        el("button", { type: "button", class: "fs-nav-btn", onclick: closeMcDeck }, ico("arrowRight", "mc-ico sm"), el("span", { text: "القائمة" })),
        st.groups.length
          ? el("button", { type: "button", class: "fs-nav-btn primary", onclick: () => openGroupReader(0, 0) }, el("span", { text: "ابدأ الجزء 1" }), ico("arrowLeft", "mc-ico sm"))
          : el("span")
      )
    );

    deckOverlay.append(topBar, el("div", { class: "fs-body" }, card), foot);
    deckOverlay.hidden = false;
  }

  function openJumpModal(grp) {
    const st = getState();
    const masteredSet = new Set(st.bookData?.masteredIds || []);
    const notesMap = st.bookData?.studentNotes || {};
    jumpModal.innerHTML = "";
    const grid = el("div", { class: "mc-jump-grid" });
    grp.items.forEach((it, idx) => {
      const cid = it.c.concept_id || `c_${it.globalIdx}`;
      const sn = (it.c.source_slides || [])[0] || "";
      const hasNote = Boolean((notesMap[cid] || "").trim());
      grid.append(el("button", {
        type: "button",
        class: "mc-jump-cell" + (idx === st.deckPos ? " cur" : "") + (masteredSet.has(cid) ? " done" : "") + (hasNote ? " has-note" : ""),
        onclick: () => { jumpModal.hidden = true; openGroupReader(st.activeGroup, idx); }
      }, el("b", { text: String(idx + 1) }), sn ? el("small", { text: `S${sn}` }) : null));
    });
    jumpModal.append(el("div", { class: "mc-jump-sheet" },
      el("div", { class: "mc-jump-hdr" },
        el("b", { text: `انتقال سريع · ${grp.title}` }),
        el("button", { type: "button", class: "mc-jump-close", onclick: () => { jumpModal.hidden = true; } }, ico("close", "mc-ico sm"))
      ),
      grid
    ));
    jumpModal.onclick = e => { if (e.target === jumpModal) jumpModal.hidden = true; };
    jumpModal.hidden = false;
  }

  function openGroupReader(groupIdx, cardPos = 0) {
    const st = getState();
    if (!st.bookData || !st.groups[groupIdx]) return;
    voiceNotes.stopDictation();
    st.activeGroup = groupIdx;
    const grp = st.groups[groupIdx];
    st.deckPos = Math.max(0, Math.min(grp.items.length - 1, cardPos));
    st.bookData.lastGroup = groupIdx;
    st.bookData.lastDeckPos = st.deckPos;
    persistBook(st.bookData);
    const entry = grp.items[st.deckPos];
    const c = entry.c;
    const cid = c.concept_id || `c_${entry.globalIdx}`;

    const masteredSet = new Set(st.bookData.masteredIds || []);
    st.bookData.studentNotes ||= {};
    const existingNote = st.bookData.studentNotes[cid] || "";

    const sNums = [...new Set((c.source_slides || []).map(Number).filter(Boolean))].sort((a, b) => a - b);
    let curSlideNum = sNums[0] || st.bookData.from || 1;
    const slideTag = sNums.length > 1 ? `S${sNums[0]}–S${sNums[sNums.length - 1]}` : `Slide ${curSlideNum}`;

    applyReaderPrefs();
    document.body.classList.add("mc-in-fs-deck");
    deckOverlay.innerHTML = "";
    closeAaPopover();

    const aaBtn = el("button", { type: "button", class: "fs-aa-btn", text: "Aa", title: "خلفية القراءة وحجم الخط", onclick: () => toggleAaPopover(aaBtn) });
    const masterBtn = el("button", {
      type: "button",
      class: "fs-chk-btn" + (masteredSet.has(cid) ? " done" : ""),
      title: "علّم إني فهمتها",
      onclick: () => {
        if (masteredSet.has(cid)) masteredSet.delete(cid); else masteredSet.add(cid);
        masterBtn.classList.toggle("done", masteredSet.has(cid));
        st.bookData.masteredIds = [...masteredSet];
        persistBook(st.bookData);
      }
    }, ico("check", "mc-ico sm"));

    const topBar = el("div", { class: "fs-bar" },
      el("div", { class: "fs-bar-inner" },
        el("button", { type: "button", class: "fs-back-btn", onclick: closeMcDeck }, ico("arrowRight", "mc-ico sm"), el("span", { text: "خروج" })),
        el("button", { type: "button", class: "fs-jump-pill", onclick: () => openJumpModal(grp) },
          el("span", { text: `${grp.title} · ${st.deckPos + 1}/${grp.items.length}` }),
          ico("chevDown", "mc-ico sm")
        ),
        el("div", { class: "fs-right-tools" }, aaBtn, masterBtn)
      )
    );

    const pct = Math.round(((st.deckPos + 1) / grp.items.length) * 100);
    const progBar = el("div", { class: "bar" }, el("div", { class: "bar-fill", style: `width:${pct}%;` }));

    const lecShort = (st.bookData.title || "المحاضرة").slice(0, 36);
    const ccard = el("article", { class: "ccard", "data-slide": String(curSlideNum) });
    ccard.append(el("div", { class: "ccard-head" },
      el("span", { class: "ccard-crumb", text: `${lecShort} · ${slideTag}` }),
      c.category ? el("span", { class: "ccard-badge", text: cleanPrintText(c.category) }) : null
    ));
    ccard.append(el("h2", { class: "k-term", html: formatMcProseHtml(c.title_ar || `الفكرة ${st.deckPos + 1}`) }));

    const layout = el("div", { class: "card-tri-layout has-slide" });
    const slideLbl = el("span", { text: `Slide ${curSlideNum}` });
    const slideImgWrap = el("div", { class: "live-slide-img-wrap" }, el("div", { class: "live-slide-loading", text: "جاري تحميل السلايد…" }));
    const slideSlot = el("div", { class: "live-slide-slot" },
      el("div", { class: "live-slide-bar" },
        slideLbl,
        el("button", {
          type: "button", class: "live-slide-zoom-btn",
          onclick: () => {
            const im = slideImgWrap.querySelector("img");
            if (im?.src) lightbox.open(im.src, `Slide ${curSlideNum} — ${c.title_ar || ""}`);
          }
        }, ico("zoomIn", "mc-ico sm"), el("span", { text: "تكبير" }))
      ),
      slideImgWrap
    );

    const loadIntoSlot = async sn => {
      curSlideNum = sn;
      ccard.setAttribute("data-slide", String(sn));
      slideLbl.textContent = `Slide ${sn}`;
      const url = await loadSlideImg(sn);
      if (curSlideNum !== sn) return;
      slideImgWrap.innerHTML = "";
      if (url) {
        const im = el("img", { src: url, alt: `Slide ${sn}` });
        im.onclick = () => lightbox.open(url, `Slide ${sn} — ${c.title_ar || ""}`);
        slideImgWrap.append(im);
      } else {
        slideImgWrap.append(el("div", { class: "live-slide-empty", text: `لا توجد صورة متاحة لـ Slide ${sn}` }));
      }
    };

    if (sNums.length > 1) {
      const tabs = el("div", { class: "live-slide-tabs" });
      sNums.forEach((sn, si) => {
        const b = el("button", {
          type: "button", class: "live-slide-tab" + (si === 0 ? " on" : ""), text: `S${sn}`,
          onclick: () => { tabs.querySelectorAll(".live-slide-tab").forEach(x => x.classList.remove("on")); b.classList.add("on"); loadIntoSlot(sn); }
        });
        tabs.append(b);
      });
      slideSlot.append(tabs);
    }
    loadIntoSlot(curSlideNum);
    prefetchSlides([...sNums.slice(1), ...((grp.items[st.deckPos + 1]?.c?.source_slides || []).map(Number).filter(Boolean))]);

    const textCol = el("div", { class: "card-text-col" });
    const enPts = Array.isArray(c.english_bilingual) && c.english_bilingual.length
      ? c.english_bilingual.map(x => x.en).filter(Boolean)
      : (c.english_points || []).map(itemToText).filter(Boolean);
    if (enPts.length) {
      textCol.append(el("div", { class: "slide-en-box", dir: "ltr" },
        el("span", { class: "slide-en-label", text: "Slide Core Points" }),
        el("ul", {}, ...enPts.slice(0, 4).map(pt => el("li", { text: cleanDisplayText(pt) })))
      ));
    }

    const hasSections = Array.isArray(c.sections) && c.sections.length > 0;
    if (c.summary_ar) {
      textCol.append(el("p", { class: "mc-lead-line", html: formatMcProseHtml(c.summary_ar) }));
    }
    if (hasSections) {
      const secWrap = el("div", { class: "mc-sections-wrap" });
      for (const sec of c.sections) {
        const block = el("div", { class: "mc-sec-block" });
        if (sec.head) block.append(el("div", { class: "mc-sec-head", html: formatMcProseHtml(sec.head) }));
        const ul = el("ul", { class: "mc-sec-list" });
        for (const pt of sec.points || []) ul.append(el("li", { html: formatMcProseHtml(pt) }));
        block.append(ul);
        secWrap.append(block);
      }
      textCol.append(secWrap);
    } else {
      const paraBlock = (c.blocks || []).find(b => b.type === "paragraph");
      const intuitionTxt = c.intuition_ar || paraBlock?.text || paraBlock?.content || "";
      if (intuitionTxt) textCol.append(renderMcProseBlocks(intuitionTxt));
    }

    if (Array.isArray(c.steps) && c.steps.length) {
      textCol.append(el("div", { class: "mc-steps-box", dir: "ltr" },
        el("span", { class: "slide-en-label", text: "Key Steps / Breakdown" }),
        el("ol", { class: "mc-steps-list" }, ...c.steps.slice(0, 6).map(step => el("li", { text: cleanDisplayText(step) })))
      ));
    }

    const structBlocks = (c.blocks || []).filter(b => b && (b.type === "comparison" || b.type === "sequence"));
    if (structBlocks[0]) {
      const bDom = renderVisualBlockDom(structBlocks[0], { forPdf: false });
      if (bDom) textCol.append(bDom);
    }

    if (c.analogy_ar) {
      textCol.append(el("div", { class: "simple-box" },
        el("div", { class: "simple-title" }, ico("bulb", "mc-ico sm"), el("span", { text: "ببساطة" })),
        el("p", { html: formatMcProseHtml(c.analogy_ar) })
      ));
    }
    if (c.exam_focus) {
      textCol.append(el("div", { class: "mc-exam-line" },
        el("span", { class: "mc-exam-pill" }, ico("bolt", "mc-ico sm"), el("span", { text: "نقطة امتحان" })),
        el("div", { class: "mc-exam-body", html: formatMcProseHtml(c.exam_focus) })
      ));
    }

    layout.append(slideSlot, textCol);
    ccard.append(layout);

    let noteBtn;
    const { drawerEl, noteArea } = voiceNotes.buildNoteDrawer({
      bookData: st.bookData,
      cid,
      existingNote,
      onHasNoteChange: has => noteBtn?.classList.toggle("has-note", has)
    });
    ccard.append(drawerEl);

    noteBtn = el("button", {
      type: "button",
      class: "card-foot-btn" + (existingNote.trim() ? " has-note" : ""),
      onclick: () => {
        drawerEl.hidden = !drawerEl.hidden;
        if (!drawerEl.hidden) noteArea.focus();
      }
    }, ico("note", "mc-ico sm"), el("span", { text: "ملاحظاتي" }), el("i", { class: "note-dot" }));

    const askBtn = el("button", {
      type: "button",
      class: "card-foot-btn primary",
      onclick: () => openInlineAsk({
        slideNum: curSlideNum,
        conceptTitle: c.title_ar || `Slide ${curSlideNum}`,
        contextSnippet: buildEnrichedAskContext(st.bookData, c, curSlideNum),
        prefill: "",
        autoSend: false
      })
    }, ico("msg", "mc-ico sm"), el("span", { text: "اسأل / بسّطهالي" }));

    ccard.append(el("div", { class: "card-foot" }, askBtn, noteBtn));
    const body = el("div", { class: "fs-body" }, ccard);

    const hasPrev = st.deckPos > 0;
    const hasNext = st.deckPos < grp.items.length - 1;
    const hasNextGrp = groupIdx < st.groups.length - 1;

    const foot = el("div", { class: "fs-foot" },
      el("div", { class: "fs-foot-inner" },
        el("button", {
          type: "button", class: "fs-nav-btn", disabled: !hasPrev,
          onclick: () => { if (hasPrev) openGroupReader(groupIdx, st.deckPos - 1); }
        }, ico("arrowRight", "mc-ico sm"), el("span", { text: "السابق" })),
        hasNext
          ? el("button", { type: "button", class: "fs-nav-btn primary", onclick: () => openGroupReader(groupIdx, st.deckPos + 1) }, el("span", { text: "التالي" }), ico("arrowLeft", "mc-ico sm"))
          : el("button", {
              type: "button", class: "fs-nav-btn primary",
              onclick: () => {
                if (!masteredSet.has(cid)) { masteredSet.add(cid); st.bookData.masteredIds = [...masteredSet]; persistBook(st.bookData); }
                if (hasNextGrp) openGroupReader(groupIdx + 1, 0);
                else closeMcDeck();
              }
            }, el("span", { text: hasNextGrp ? `الجزء ${groupIdx + 2}` : "إنهاء" }), ico("arrowLeft", "mc-ico sm"))
      )
    );

    let sx = 0, sy = 0;
    body.addEventListener("touchstart", e => { if (e.touches.length === 1) { sx = e.touches[0].clientX; sy = e.touches[0].clientY; } }, { passive: true });
    body.addEventListener("touchend", e => {
      if (!e.changedTouches.length) return;
      const dx = e.changedTouches[0].clientX - sx;
      const dy = e.changedTouches[0].clientY - sy;
      if (Math.abs(dx) > 75 && Math.abs(dy) < 50) {
        if (dx > 0 && hasNext) openGroupReader(groupIdx, st.deckPos + 1);
        else if (dx < 0 && hasPrev) openGroupReader(groupIdx, st.deckPos - 1);
      }
    }, { passive: true });

    deckOverlay.append(topBar, progBar, body, foot);
    deckOverlay.hidden = false;
    body.scrollTop = 0;

    try {
      const termList = [...ccard.querySelectorAll("bdi.en-inline")].map(n => n.getAttribute("data-speak") || n.textContent || "").filter(Boolean);
      const ctxSnap = `${c.title_ar || ""} — ${enPts.join(" | ")}`.slice(0, 240);
      if (termList.length && typeof window.__miaPrefetchTerms === "function") {
        setTimeout(() => window.__miaPrefetchTerms(termList, st.bookData?.title || "", ctxSnap), 120);
      }
    } catch {}
  }

  document.addEventListener("keydown", e => {
    if (deckOverlay.hidden || lightbox.isOpen()) return;
    if (e.target.matches?.("input, textarea, select")) return;
    if (e.key === "Escape") {
      if (!aaPopover.hidden) { closeAaPopover(); return; }
      if (!jumpModal.hidden) { jumpModal.hidden = true; return; }
      closeMcDeck();
      return;
    }
    const st = getState();
    if (st.activeGroup < 0 || !st.groups[st.activeGroup]) return;
    const grp = st.groups[st.activeGroup];
    if (e.key === "ArrowLeft" && st.deckPos < grp.items.length - 1) openGroupReader(st.activeGroup, st.deckPos + 1);
    else if (e.key === "ArrowRight" && st.deckPos > 0) openGroupReader(st.activeGroup, st.deckPos - 1);
  });

  return { closeMcDeck, openFoundationReader, openGroupReader };
}
