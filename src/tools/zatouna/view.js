// ==================== TOOL: EL-ZATOUNA — ISOLATED 3-STAGE MAGAZINE STUDIO & STATION DECK ====================
import { $, el, toast } from "../../core/dom-utils.js";
import { speakEn } from "../../core/speech.js";
import { store } from "../../core/storage.js";
import { requireApiAccess } from "../../core/ai-client.js";
import { ensureSlidesReadyForTools } from "../../core/vision-ocr.js";
import { setStage, mountStudioLoader } from "../../core/studio-ui.js";
import { ZT_ROLE_META, stripZtMarkers, formatZatounaHtml, normalizeZatounaSections, generateZatounaData } from "./engine.js";
import { buildZatounaPrintBook, triggerZatounaPrintPdf, downloadZatounaDirectPdf } from "./pdf.js";

export function initZatounaTool(ctx) {
  let CURRENT_ZT_DATA = null;
  let ACTIVE_ZT_FILTER = "all";
  let ZT_SEC_BLOCKS = [];
  let ZT_CUR_SEC = -1; // -1 = All stations, 0..N-1 = single station deck view!

  function syncZtStationDeck() {
    const nav = $("#zt-deck-nav");
    const cBox = $("#zt-stage")?.querySelector(".zt-contrast-card");
    const head = $("#zt-stage")?.querySelector(".zt-thread-head");

    if (ZT_CUR_SEC < 0) {
      if (nav) nav.hidden = true;
      if (head) head.hidden = false;
      applyZatounaFilter(ACTIVE_ZT_FILTER);
    } else {
      ZT_CUR_SEC = Math.max(0, Math.min(ZT_SEC_BLOCKS.length - 1, ZT_CUR_SEC));
      if (head) head.hidden = (ZT_CUR_SEC !== 0);
      ZT_SEC_BLOCKS.forEach((b, idx) => {
        const show = idx === ZT_CUR_SEC;
        b.hidden = !show;
        if (show) {
          b.classList.remove("step-enter");
          void b.offsetWidth;
          b.classList.add("step-enter");
        }
      });
      if (cBox) cBox.hidden = (ZT_CUR_SEC !== ZT_SEC_BLOCKS.length - 1);
      if (nav) {
        nav.hidden = ZT_SEC_BLOCKS.length <= 1;
        if ($("#zt-nav-pos")) $("#zt-nav-pos").textContent = `المحطة ${ZT_CUR_SEC + 1} من ${ZT_SEC_BLOCKS.length}`;
        if ($("#zt-prev-sec")) $("#zt-prev-sec").disabled = (ZT_CUR_SEC === 0);
        if ($("#zt-next-sec")) $("#zt-next-sec").disabled = (ZT_CUR_SEC >= ZT_SEC_BLOCKS.length - 1);
      }
    }

    for (const dBtn of document.querySelectorAll("#zt-station-dots .deck-dot-pill")) {
      dBtn.classList.toggle("active", Number(dBtn.dataset.sidx) === ZT_CUR_SEC);
    }
  }

  function applyZatounaFilter(filterKey) {
    ACTIVE_ZT_FILTER = filterKey || "all";
    document.querySelectorAll("#zt-filters .zt-fbtn").forEach(b => {
      b.classList.toggle("active", b.dataset.zf === ACTIVE_ZT_FILTER);
    });
    const stage = $("#zt-stage");
    if (!stage) return;
    if (ACTIVE_ZT_FILTER !== "all") ZT_CUR_SEC = -1;

    let totalVisibleNodes = 0;
    for (const secEl of stage.querySelectorAll(".zt-sec-block")) {
      let visibleInSec = 0;
      for (const card of secEl.querySelectorAll(".zt-node")) {
        const r = card.dataset.role || "def";
        const hasCe = card.dataset.hasCe === "1";
        const hasExam = card.dataset.hasExam === "1";
        let show = true;
        if (ACTIVE_ZT_FILTER === "def") show = (r === "def");
        else if (ACTIVE_ZT_FILTER === "cause_res") show = (r === "cause" || r === "result" || hasCe);
        else if (ACTIVE_ZT_FILTER === "compare") show = (r === "compare");
        else if (ACTIVE_ZT_FILTER === "exam") show = (r === "exam" || hasExam);
        card.hidden = !show;
        if (show) visibleInSec++;
      }
      totalVisibleNodes += visibleInSec;
      secEl.hidden = (ZT_CUR_SEC >= 0) ? (ZT_SEC_BLOCKS.indexOf(secEl) !== ZT_CUR_SEC) : (visibleInSec === 0);
    }
    const cBox = stage.querySelector(".zt-contrast-card");
    const showContrast = !(ACTIVE_ZT_FILTER === "all" || ACTIVE_ZT_FILTER === "compare" || ACTIVE_ZT_FILTER === "exam") ? false : true;
    if (cBox && ZT_CUR_SEC < 0) {
      cBox.hidden = !showContrast;
    }
    let emptyEl = stage.querySelector("#zt-empty-filter");
    const isEmpty = (ZT_CUR_SEC < 0) && totalVisibleNodes === 0 && !(cBox && !cBox.hidden);
    if (isEmpty) {
      if (!emptyEl) {
        emptyEl = el("div", {
          id: "zt-empty-filter",
          style: "background:#fff;border:1.5px dashed #CBD5E1;border-radius:16px;padding:28px 18px;text-align:center;color:var(--muted);font-weight:700;margin:12px 0;"
        },
          el("p", { style: "margin:0 0 10px;", text: "لا توجد نقاط مطابقة لهذا الفلتر في هذا الجزء — اضغط «الكل» لعرض المحاضرة." }),
          el("button", {
            type: "button", class: "secondary", style: "min-height:36px;padding:5px 16px;font-size:13px;",
            text: "عرض الكل",
            onclick: () => applyZatounaFilter("all")
          })
        );
        stage.append(emptyEl);
      }
      emptyEl.hidden = false;
    } else if (emptyEl) {
      emptyEl.hidden = true;
    }
  }

  function displayZatouna(ztData) {
    CURRENT_ZT_DATA = ztData;
    setStage("#view-zt", "studio");

    const stage = $("#zt-stage");
    const dotsBox = $("#zt-station-dots");
    stage.innerHTML = "";
    if (dotsBox) dotsBox.innerHTML = "";
    stage.classList.remove("zt-occlude");
    $("#zt-occlude-btn")?.classList.remove("active");
    if ($("#zt-occlude-btn")) $("#zt-occlude-btn").textContent = "🙈 وضع التسميع";

    const sections = normalizeZatounaSections(ztData);
    ZT_SEC_BLOCKS = [];
    ZT_CUR_SEC = -1;

    const head = el("div", { class: "zt-thread-head" },
      el("h3", { text: `🧭 خلاصة المحاضرة (سلايد ${ztData.from}–${ztData.to})` }),
      el("p", { html: formatZatounaHtml(ztData.threadSummary || "خلاصة منظمة بتربط أفكار المحاضرة من البداية للنهاية.", { forPdf: false }) })
    );
    stage.append(head);

    sections.forEach((sec, sIdx) => {
      const secBlock = el("div", { class: "zt-sec-block" });
      secBlock.append(el("div", { class: "zt-sec-head" },
        el("h4", { class: "zt-sec-title", text: stripZtMarkers(sec.section_title || `المحطة ${sIdx + 1}`) }),
        el("span", { class: "zt-sec-meta", text: `${sec.nodes.length} نقاط` })
      ));

      const chainEl = el("div", { class: "zt-chain" });
      for (const nd of sec.nodes) {
        const rMeta = ZT_ROLE_META[nd.role] || ZT_ROLE_META.def;
        const firstSlide = (nd.slides && nd.slides[0]) || ztData.from || 1;
        const slideLabel = (nd.slides || []).length ? `Slide ${nd.slides.join(", ")}` : `Slide ${firstSlide}`;
        const cleanStmtText = stripZtMarkers(nd.statement_ar || "");

        const askBtn = el("button", {
          type: "button",
          class: "tm-ask-slide-btn",
          text: "🩺 بسّطهالي",
          onclick: () => ctx.openInlineAsk({
            slideNum: firstSlide,
            conceptTitle: `زتونة #${nd.num} (${slideLabel})`,
            contextSnippet: cleanStmtText,
            prefill: `بسّطلي النقطة دي بالمصري بمثال سهل: «${cleanStmtText.slice(0, 140)}»`,
            autoSend: true
          })
        });

        const cardKids = [
          el("div", { class: "zt-num", text: String(nd.num) }),
          el("div", { class: "zt-node-top" },
            el("div", { class: "zt-badges" },
              el("span", { class: `zt-role ${rMeta.cls}`, text: rMeta.label })
            ),
            el("div", { style: "display:flex;gap:6px;align-items:center;" },
              el("span", { dir: "ltr", style: "font-size:11.5px;font-weight:700;color:#64748B;background:#F8FAFC;border:1px solid #E2E8F0;padding:2px 8px;border-radius:99px;", text: slideLabel }),
              askBtn
            )
          ),
          el("div", { class: "zt-stmt", html: formatZatounaHtml(nd.statement_ar, { forPdf: false }) })
        ];

        if (nd.cause_effect) {
          cardKids.push(el("div", {
            class: "zt-sub-ce",
            html: `<b class="zt-lbl">السبب والنتيجة:</b> ${formatZatounaHtml(nd.cause_effect, { forPdf: false })}`
          }));
        }
        if (nd.exam_tip) {
          cardKids.push(el("div", {
            class: "zt-sub-exam",
            html: `<b class="zt-lbl">مفتاح الامتحان:</b> ${formatZatounaHtml(nd.exam_tip, { forPdf: false })}`
          }));
        }

        chainEl.append(el("article", {
          class: "zt-node",
          "data-role": rMeta.cls,
          "data-has-ce": nd.cause_effect ? "1" : "0",
          "data-has-exam": nd.exam_tip ? "1" : "0"
        }, ...cardKids));
      }
      secBlock.append(chainEl);
      stage.append(secBlock);
      ZT_SEC_BLOCKS.push(secBlock);
    });

    if (ztData.contrasts?.length) {
      const cWrap = el("div", { class: "zt-contrast-card" },
        el("div", { class: "zt-contrast-hdr", text: "⚖️ جدول التفريقات الحاسمة" })
      );
      const tbl = el("table", { class: "zt-contrast-tbl" },
        el("thead", {}, el("tr", {},
          el("th", { style: "width:27%;", text: "المصطلحين" }),
          el("th", { style: "width:38%;", text: "الفرق الجوهري" }),
          el("th", { style: "width:35%;", text: "مفتاح الحل" })
        ))
      );
      const tb = el("tbody");
      for (const c of ztData.contrasts) {
        const aClean = stripZtMarkers(c.item_a);
        const bClean = stripZtMarkers(c.item_b);
        const pairCell = el("td", {});
        pairCell.append(
          el("code", { class: "med-term", dir: "ltr", "data-speak": aClean, text: aClean }),
          el("span", { style: "margin:0 5px;font-weight:800;color:#64748B;", text: "vs" }),
          el("code", { class: "med-term", dir: "ltr", "data-speak": bClean, text: bClean })
        );
        tb.append(el("tr", {},
          pairCell,
          el("td", { html: formatZatounaHtml(c.key_diff_ar || "", { forPdf: false }) }),
          el("td", { class: "zt-contrast-key", html: formatZatounaHtml(c.exam_clue_ar || "", { forPdf: false }) })
        ));
      }
      tbl.append(tb);
      cWrap.append(tbl);
      stage.append(cWrap);
    }

    if (dotsBox && sections.length > 1) {
      dotsBox.append(el("button", {
        type: "button",
        class: "deck-dot-pill active",
        "data-sidx": "-1",
        text: `📖 كل المحطات (${sections.length})`,
        onclick: () => { ZT_CUR_SEC = -1; syncZtStationDeck(); }
      }));
      sections.forEach((sec, idx) => {
        dotsBox.append(el("button", {
          type: "button",
          class: "deck-dot-pill",
          "data-sidx": String(idx),
          text: `${idx + 1}. ${stripZtMarkers(sec.section_title || "").slice(0, 22)}`,
          onclick: () => { ZT_CUR_SEC = idx; syncZtStationDeck(); window.scrollTo({ top: 0, behavior: "smooth" }); }
        }));
      });
    }

    buildZatounaPrintBook(ztData, ctx.getPicked()?.title);
    applyZatounaFilter("all");
    syncZtStationDeck();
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
    if (savedZt?.nodes?.length) {
      $("#zt-saved-pill").hidden = false;
      displayZatouna(savedZt);
    } else {
      $("#zt-saved-pill").hidden = true;
      setStage("#view-zt", "setup");
    }
  }

  if ($("#zt-edit-setup")) $("#zt-edit-setup").onclick = () => setStage("#view-zt", "setup");
  if ($("#zt-open-saved-btn")) {
    $("#zt-open-saved-btn").onclick = () => {
      const picked = ctx.getPicked();
      const range = ctx.getRangeState();
      const saved = picked?.job?.ztParts?.[`${range.from}-${range.to}`] || CURRENT_ZT_DATA || picked?.job?.ztData;
      if (saved?.nodes?.length) displayZatouna(saved);
    };
  }
  if ($("#zt-prev-sec")) {
    $("#zt-prev-sec").onclick = () => { if (ZT_CUR_SEC > 0) { ZT_CUR_SEC--; syncZtStationDeck(); window.scrollTo({ top: 0, behavior: "smooth" }); } };
  }
  if ($("#zt-next-sec")) {
    $("#zt-next-sec").onclick = () => { if (ZT_CUR_SEC < ZT_SEC_BLOCKS.length - 1) { ZT_CUR_SEC++; syncZtStationDeck(); window.scrollTo({ top: 0, behavior: "smooth" }); } };
  }

  $("#zt-stage")?.addEventListener("click", e => {
    const stage = $("#zt-stage");
    const isOccluded = stage.classList.contains("zt-occlude");
    const hlTarget = e.target.closest("mark.zt-hl-key, code.med-term");
    if (isOccluded && hlTarget && !hlTarget.classList.contains("revealed")) {
      hlTarget.classList.add("revealed");
      if (hlTarget.matches("code.med-term[data-speak]")) speakEn(hlTarget.getAttribute("data-speak"), e);
      return;
    }
    const medCode = e.target.closest("code.med-term[data-speak]");
    if (medCode) speakEn(medCode.getAttribute("data-speak"), e);
  });

  for (const fb of document.querySelectorAll("#zt-filters .zt-fbtn")) {
    fb.onclick = () => { ZT_CUR_SEC = -1; applyZatounaFilter(fb.dataset.zf); syncZtStationDeck(); };
  }
  if ($("#zt-occlude-btn")) {
    $("#zt-occlude-btn").onclick = () => {
      const stage = $("#zt-stage");
      const nowActive = stage.classList.toggle("zt-occlude");
      stage.querySelectorAll(".revealed").forEach(n => n.classList.remove("revealed"));
      $("#zt-occlude-btn").classList.toggle("active", nowActive);
      $("#zt-occlude-btn").textContent = nowActive ? "👁️ إظهار الكلمات" : "🙈 وضع التسميع";
      if (nowActive) toast("🙈 خمّن الكلمة المخفية واضغط عليها لإظهارها");
    };
  }
  if ($("#zt-cancel")) $("#zt-cancel").onclick = () => { ctx.abortActiveTool(); };
  if ($("#zt-print-btn")) {
    $("#zt-print-btn").onclick = () => triggerZatounaPrintPdf(CURRENT_ZT_DATA, ctx.getPicked()?.title);
  }
  if ($("#zt-direct-pdf")) {
    $("#zt-direct-pdf").onclick = async () => downloadZatounaDirectPdf(CURRENT_ZT_DATA, ctx.getPicked()?.title);
  }

  if ($("#zt-run")) {
    $("#zt-run").onclick = async () => {
      const picked = ctx.getPicked();
      if (!picked) return;
      if (!requireApiAccess()) return;

      const from = Math.max(1, parseInt($("#zt-from").value, 10) || 1);
      const to = Math.min(picked.pages, Math.max(from, parseInt($("#zt-to").value, 10) || picked.pages));
      ctx.setRangeSelection(from, to);
      const targetNums = [];
      for (let n = from; n <= to; n++) targetNums.push(n);

      const ctl = ctx.createToolAbortController();
      $("#zt-run").disabled = true;

      // ISOLATED STAGE 2: Setup vanishes 100%, Studio Loader appears ALONE!
      setStage("#view-zt", "loading");
      const loader = mountStudioLoader($("#zt-loader-mount"), {
        worldKey: "zt",
        title: `جاري استخراج زتونة السلايدات (${from}–${to})…`,
        milestones: ["قراءة السلايدات", "تصفية المحطات", "تلوين مفاتيح الامتحان"],
        onCancel: () => ctx.abortActiveTool()
      });

      try {
        const allSlides = await ensureSlidesReadyForTools(targetNums, msg => {
          $("#zt-status").textContent = msg;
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
            $("#zt-bar").style.width = `${pct}%`;
            $("#zt-status").textContent = text;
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
        $("#zt-run").disabled = false;
        ctx.syncAllRangeUIs();
      }
    };
  }

  return { openZatounaView, displayZatouna };
}
