// ==================== TOOL: SMART MASTERY PLAN — ORCHESTRATOR & X-RAY BLUEPRINT ====================
import { $, el, toast } from "../../core/dom-utils.js";
import { store } from "../../core/storage.js";
import { requireApiAccess } from "../../core/ai-client.js";
import { ensureSlidesReadyForTools } from "../../core/vision-ocr.js";
import { setStage, mountStudioLoader } from "../../core/studio-ui.js";
import { SMART_CATS, SMART_CAT_ORDER, formatSmartHtml, stripSmartMarkers, generateSmartPlan } from "./engine.js";
import { getDailyStats, getDueReviewItems } from "./streak.js";
import { createSmartSessionRunner } from "./session.js";
import { triggerSmartPrintPdf, downloadSmartDirectPdf } from "./pdf.js";

const TIMER_CHOICES = [
  { label: "1 دقيقة", secs: 60 },
  { label: "2 دقيقة", secs: 120 },
  { label: "3 دقايق", secs: 180 },
  { label: "بدون وقت", secs: 0 }
];

export function initSmartPlanTool(ctx) {
  let CURRENT_PLAN = null;
  let selectedSeconds = 120;
  let selectedCat = "all";

  const saveProgress = async (prog) => {
    const picked = ctx.getPicked();
    if (!picked?.job || !CURRENT_PLAN) return;
    CURRENT_PLAN.progress = { ...(CURRENT_PLAN.progress || {}), ...prog };
    const partKey = `${CURRENT_PLAN.from}-${CURRENT_PLAN.to}`;
    picked.job.smartParts ||= {};
    picked.job.smartParts[partKey] = CURRENT_PLAN;
    picked.job.smartData = CURRENT_PLAN;
    await store.saveJob(picked.job, true);
  };

  const sessionRunner = createSmartSessionRunner({
    ctx,
    onExitToMap: () => {
      if (CURRENT_PLAN?.items?.length) renderBlueprint(CURRENT_PLAN);
      else setStage("#view-zt", "setup");
    },
    onSaveProgress: saveProgress,
    onOpenPdf: () => downloadSmartDirectPdf(CURRENT_PLAN, ctx.getPicked()?.title)
  });

  function renderDailyStrip(container) {
    if (!container) return;
    const stats = getDailyStats();
    const dueItems = getDueReviewItems();
    if (!stats.streak && !dueItems.length) {
      container.hidden = true;
      container.innerHTML = "";
      return;
    }
    container.innerHTML = "";
    container.hidden = false;
    container.className = "sm-daily-strip";

    const info = el("div", { class: "sm-daily-info" },
      el("span", { class: "sm-streak-badge", text: `🔥 ${stats.streak} يوم متتالي` }),
      dueItems.length
        ? el("span", { class: "sm-daily-txt", text: `عندك ${dueItems.length} معلومة للمراجعة النهارده` })
        : el("span", { class: "sm-daily-txt", text: `أنجزت ${stats.todayDone} معلومة النهارده` })
    );
    container.append(info);

    if (dueItems.length) {
      container.append(el("button", {
        type: "button",
        class: "sm-daily-btn",
        text: `ابدأ مراجعة اليوم (${dueItems.length}) ←`,
        onclick: () => {
          setStage("#view-zt", "studio");
          const root = $("#sm-studio-root");
          sessionRunner.start({
            container: root,
            planData: {
              title: "مراجعة اليوم",
              from: 1,
              to: 1,
              items: dueItems,
              checkpoints: []
            },
            categoryFilter: "all",
            secondsPerItem: 60,
            startIndex: 0,
            isDailyReview: true
          });
        }
      }));
    }
  }

  function renderBlueprint(planData) {
    CURRENT_PLAN = planData;
    sessionRunner.stop();
    setStage("#view-zt", "studio");

    const root = $("#sm-studio-root");
    if (!root) return;
    root.innerHTML = "";

    const counts = planData.counts || { total: planData.items.length, term: 0, compare: 0, cause: 0, exam: 0 };
    if (selectedCat !== "all" && !counts[selectedCat]) selectedCat = "all";
    const stats = getDailyStats();
    const dueCount = getDueReviewItems().length;

    // Top studio bar
    const topBar = el("div", { class: "studio-top-bar no-print" },
      el("div", { class: "studio-bar-right" },
        el("span", { class: "studio-pill-counter", text: `خطة SMART · سلايد ${planData.from}–${planData.to}` }),
        stats.streak > 0 ? el("span", { class: "sm-streak-badge sm", text: `🔥 ${stats.streak}` }) : null,
        el("button", { type: "button", class: "studio-ghost-btn", text: "جزء آخر", onclick: () => setStage("#view-zt", "setup") })
      ),
      el("div", { class: "studio-bar-left" },
        el("button", {
          type: "button", class: "studio-pdf-btn", text: "تحميل PDF",
          onclick: () => downloadSmartDirectPdf(planData, ctx.getPicked()?.title)
        }),
        el("button", {
          type: "button", class: "studio-ghost-btn", text: "طباعة",
          onclick: () => triggerSmartPrintPdf(planData, ctx.getPicked()?.title)
        })
      )
    );

    const dailyBox = el("div", { hidden: true });
    if (dueCount > 0) renderDailyStrip(dailyBox);

    // Big-picture Overview
    const overviewCard = el("div", { class: "sm-overview-card" },
      el("div", { class: "sm-overview-lbl", text: "🧭 نظرة عامة على المحاضرة قبل ما تبدأ" }),
      el("p", { class: "sm-overview-txt", html: formatSmartHtml(planData.overview_ar || `خطة متسلسلة من ${counts.total} معلومة أساسية عشان تقفّل المحاضرة بالفهم والتطبيق.`) })
    );

    // X-Ray Knowledge Map (4 clickable category cards)
    const catCards = [];
    const syncSelections = () => {
      catCards.forEach(({ key, card }) => card.classList.toggle("active", selectedCat === key));
      root.querySelectorAll(".sm-cat-chip").forEach(ch => ch.classList.toggle("active", ch.dataset.cat === selectedCat));
      root.querySelectorAll(".sm-time-chip").forEach(ch => ch.classList.toggle("active", Number(ch.dataset.secs) === selectedSeconds));
      const runCount = selectedCat === "all" ? counts.total : (counts[selectedCat] || 0);
      const cta = root.querySelector("#sm-start-session-btn");
      if (cta) {
        cta.textContent = selectedCat === "all"
          ? `🚀 ابدأ خطة التقفيل الآن (${runCount} معلومة)`
          : `🚀 ابدأ بـ ${SMART_CATS[selectedCat]?.short} (${runCount} معلومة)`;
      }
    };

    const xrayGrid = el("div", { class: "sm-xray-grid" });
    for (const key of SMART_CAT_ORDER) {
      const m = SMART_CATS[key];
      const n = counts[key] || 0;
      const pct = counts.total ? Math.round((n / counts.total) * 100) : 0;
      const card = el("button", {
        type: "button",
        class: "sm-xray-card" + (n === 0 ? " empty" : ""),
        style: `--sm-cat-color:${m.color};--sm-cat-bg:${m.bg};`,
        disabled: n === 0,
        onclick: () => {
          selectedCat = (selectedCat === key) ? "all" : key;
          syncSelections();
        }
      },
        el("div", { class: "sm-xray-top" },
          el("span", { class: "sm-xray-ico", text: m.icon }),
          el("span", { class: "sm-xray-num", text: String(n) })
        ),
        el("div", { class: "sm-xray-lbl", text: m.label }),
        el("div", { class: "sm-xray-bar" }, el("span", { style: `width:${pct}%` }))
      );
      catCards.push({ key, card });
      xrayGrid.append(card);
    }

    const xraySection = el("div", { class: "sm-xray-section" },
      el("div", { class: "sm-xray-head" },
        el("h3", { text: `خريطة المحاضرة: ${counts.total} معلومة أساسية` }),
        el("span", { text: "اضغط على أي نوع لو حابب تبدأ بيه" })
      ),
      xrayGrid
    );

    // 2-Tap Config Card
    const timeRow = el("div", { class: "sm-chip-row" },
      ...TIMER_CHOICES.map(tc => el("button", {
        type: "button",
        class: "sm-chip sm-time-chip" + (selectedSeconds === tc.secs ? " active" : ""),
        "data-secs": String(tc.secs),
        text: tc.secs > 0 ? `⏱️ ${tc.label}` : `∞ ${tc.label}`,
        onclick: () => { selectedSeconds = tc.secs; syncSelections(); }
      }))
    );

    const catChips = [
      el("button", {
        type: "button",
        class: "sm-chip sm-cat-chip" + (selectedCat === "all" ? " active" : ""),
        "data-cat": "all",
        text: `الكل بالتسلسل العلمي (${counts.total})`,
        onclick: () => { selectedCat = "all"; syncSelections(); }
      })
    ];
    for (const key of SMART_CAT_ORDER) {
      const n = counts[key] || 0;
      if (!n) continue;
      catChips.push(el("button", {
        type: "button",
        class: "sm-chip sm-cat-chip" + (selectedCat === key ? " active" : ""),
        "data-cat": key,
        text: `${SMART_CATS[key].icon} ${SMART_CATS[key].short} (${n})`,
        onclick: () => { selectedCat = key; syncSelections(); }
      }));
    }

    const resumeIdx = Number(planData.progress?.lastIdx) || 0;
    const canResume = resumeIdx > 0 && resumeIdx < planData.items.length;

    const configCard = el("div", { class: "sm-config-card" },
      el("div", { class: "sm-cfg-lbl", text: "1. الوقت لكل معلومة" }),
      timeRow,
      el("div", { class: "sm-cfg-lbl", style: "margin-top:12px;", text: "2. عاوز تبدأ بإيه؟" }),
      el("div", { class: "sm-chip-row" }, ...catChips),
      el("div", { class: "sm-config-cta" },
        el("button", {
          type: "button",
          id: "sm-start-session-btn",
          class: "sm-start-btn",
          text: `🚀 ابدأ خطة التقفيل الآن (${counts.total} معلومة)`,
          onclick: () => sessionRunner.start({
            container: root,
            planData,
            categoryFilter: selectedCat,
            secondsPerItem: selectedSeconds,
            startIndex: 0
          })
        }),
        canResume
          ? el("button", {
              type: "button",
              class: "secondary",
              text: `⚡ استكمال من المعلومة #${resumeIdx + 1}`,
              onclick: () => sessionRunner.start({
                container: root,
                planData,
                categoryFilter: "all",
                secondsPerItem: selectedSeconds,
                startIndex: resumeIdx
              })
            })
          : null
      )
    );

    // Collapsible visual roadmap
    const roadmapList = el("div", { class: "sm-roadmap-list" });
    const cpSlots = new Set((planData.checkpoints || []).map(c => c.after_count));
    planData.items.forEach(it => {
      const m = SMART_CATS[it.cat] || SMART_CATS.term;
      roadmapList.append(el("div", { class: "sm-roadmap-item" },
        el("span", { class: "sm-rm-num", text: String(it.num) }),
        el("span", { class: "sm-rm-cat", style: `color:${m.color};background:${m.bg};`, text: `${m.icon} ${m.short}` }),
        el("span", { class: "sm-rm-title", text: stripSmartMarkers(it.title_ar) }),
        el("span", { class: "sm-rm-slide", dir: "ltr", text: `S${it.slide}` })
      ));
      if (cpSlots.has(it.num)) {
        roadmapList.append(el("div", { class: "sm-roadmap-cp", text: `🎙️ محطة ربط وتثبيت بالصوت (بعد معلومة #${it.num})` }));
      }
    });

    const roadmapDetails = el("details", { class: "sm-roadmap-details" },
      el("summary", { text: `🗺️ عرض تسلسل الخطة الكامل (${counts.total} معلومة + ${(planData.checkpoints || []).length} محطات صوتية)` }),
      roadmapList
    );

    root.append(topBar, dailyBox, overviewCard, xraySection, configCard, roadmapDetails);
    syncSelections();
  }

  function openSmartView() {
    const picked = ctx.getPicked();
    if (!picked) { ctx.showView("view-hub"); return; }
    ctx.leaveAll();
    ctx.showView("view-zt");
    ctx.syncAllRangeUIs();
    renderDailyStrip($("#sm-daily-strip"));
    const range = ctx.getRangeState();
    const partKey = `${range.from}-${range.to}`;
    const saved = picked.job?.smartParts?.[partKey] || picked.job?.smartData;
    if (saved?.items?.length) {
      $("#zt-saved-pill").hidden = false;
      renderBlueprint(saved);
    } else {
      $("#zt-saved-pill").hidden = true;
      setStage("#view-zt", "setup");
    }
  }

  function stopActiveSession() {
    sessionRunner.stop();
  }

  if ($("#zt-open-saved-btn")) {
    $("#zt-open-saved-btn").onclick = () => {
      const picked = ctx.getPicked();
      const range = ctx.getRangeState();
      const saved = picked?.job?.smartParts?.[`${range.from}-${range.to}`] || CURRENT_PLAN || picked?.job?.smartData;
      if (saved?.items?.length) renderBlueprint(saved);
    };
  }
  if ($("#zt-cancel")) $("#zt-cancel").onclick = () => { ctx.abortActiveTool(); };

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

      setStage("#view-zt", "loading");
      const loader = mountStudioLoader($("#zt-loader-mount"), {
        worldKey: "zt",
        title: `جاري بناء خطة SMART (${from}–${to})…`,
        milestones: ["تصنيف معلومات المحاضرة", "توليد الأسئلة والتريكات", "تجهيز محطات الربط الصوتي"],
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

        const planData = await generateSmartPlan({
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
          picked.job.smartParts ||= {};
          picked.job.smartParts[`${from}-${to}`] = planData;
          picked.job.smartData = planData;
          await store.saveJob(picked.job, true);
        }

        loader?.stop();
        $("#zt-saved-pill").hidden = false;
        renderBlueprint(planData);
        await ctx.syncHubToolBadges();
        await ctx.syncAllRangeUIs();
      } catch (err) {
        loader?.stop();
        setStage("#view-zt", "setup");
        if (err?.name !== "AbortError" && err?.code !== "aborted") {
          toast(err.message || "فشل بناء خطة SMART", "err");
        }
      } finally {
        $("#zt-run").disabled = false;
        ctx.syncAllRangeUIs();
      }
    };
  }

  return { openSmartView, stopActiveSession, renderBlueprint };
}
