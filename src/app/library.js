// ==================== APP: UNIFIED LECTURE LIBRARY & RECENT GATE LIST ====================
import { $, el, toast } from "../core/dom-utils.js";
import { confirmModal } from "../core/confirm-modal.js";
import { store } from "../core/storage.js";
import { appState } from "../state.js";

export function createLibraryUI({ activateLectureWorkspace, showView }) {
  async function renderRecentLecturesOnGate() {
    const box = $("#recent-lectures-box");
    const list = $("#recent-lectures-list");
    if (!box || !list) return;
    try {
      const jobs = await store.listJobs();
      if (!jobs.length) { box.hidden = true; return; }
      box.hidden = false;
      list.innerHTML = "";
      for (const j of jobs.slice(0, 3)) {
        list.append(el("button", {
          type: "button",
          class: "recent-lec-btn",
          onclick: async () => {
            await activateLectureWorkspace(j);
            showView("view-hub");
          }
        },
          el("b", { text: j.title }),
          el("span", { text: `${j.pageCount || "?"} سلايد ←` })
        ));
      }
    } catch {
      box.hidden = true;
    }
  }

  async function refreshLibraryBadge() {
    try {
      const jobs = await store.listJobs();
      const b = $("#lib-count-badge");
      if (!b) return;
      b.textContent = String(jobs.length);
      b.hidden = jobs.length === 0;
    } catch {}
    if (!appState.picked) renderRecentLecturesOnGate();
  }

  async function renderLibrary() {
    const box = $("#lib-list");
    const dropEl = $("#drop");
    box.innerHTML = "";
    const jobs = await store.listJobs();
    if (!jobs.length) {
      box.append(el("p", { class: "hint", text: "مفيش محاضرات محفوظة لسه — ارفع أول محاضرة وهتتحفظ هنا تلقائياً." }));
      return;
    }
    for (const j of jobs) {
      const pills = [el("span", { class: "lib-pill", text: `${j.pageCount || "?"} سلايد` })];
      if (j.doneCount > 0) {
        pills.push(el("span", {
          class: "lib-pill" + (j.state === "complete" ? " done" : ""),
          text: j.state === "complete" ? "🌐 مترجم بالكامل" : `🌐 مترجم ${j.doneCount}/${j.pageCount}`
        }));
      }
      if (j.mcData?.concepts?.length) pills.push(el("span", { class: "lib-pill done", text: "🎓 كتاب الشرح جاهز" }));
      if (j.smartData?.items?.length) pills.push(el("span", { class: "lib-pill done", text: "⚡ خطة SMART جاهزة" }));
      if (j.examSession?.questions?.length) {
        pills.push(el("span", {
          class: "lib-pill" + (j.examSession.submitted ? " done" : ""),
          text: j.examSession.submitted ? "📝 امتحان محلول" : "⚡ امتحان قيد الحل"
        }));
      }
      if (j.weakSlides?.length) pills.push(el("span", { class: "lib-pill", text: `🎯 ${j.weakSlides.length} نقاط ضعف` }));
      if (j.chatHistory?.length > 1) pills.push(el("span", { class: "lib-pill done", text: "💬 محادثة محفوظة" }));

      box.append(el("div", { class: "lib-item" },
        el("div", { style: "min-width:0;flex:1;" },
          el("b", { style: "color:var(--navy);font-size:15.5px;", text: j.title }),
          el("div", { class: "meta" }, ...pills)
        ),
        el("div", { style: "display:flex;gap:6px;align-items:center;" },
          el("button", {
            class: "primary",
            type: "button",
            style: "min-height:38px;padding:7px 14px;font-size:13px;",
            text: "افتح للأدوات الـ 5",
            onclick: async () => {
              await activateLectureWorkspace(j);
              showView("view-hub");
              toast(`✓ تم فتح محاضرة «${j.title}» — اختار الأداة اللي تحبها`);
            }
          }),
          el("button", {
            class: "link",
            type: "button",
            text: "امسح",
            onclick: async () => {
              if (!(await confirmModal({ title: "حذف المحاضرة", message: `تمسح محاضرة «${j.title}» وكل الشرح والكتب المحفوظة ليها؟`, confirmText: "احذف", danger: true }))) return;
              if (appState.picked?.id === j.id) {
                appState.picked = null;
                dropEl?.classList.remove("has-file");
                $("#scan-box").hidden = true;
                $("#file-info").textContent = "اضغط للاختيار أو اسحب الملف — بيدعم لحد 1000 صفحة وصور السلايدات";
                if ($("#active-lecture-bar")) $("#active-lecture-bar").hidden = true;
                if ($("#paste-trigger-wrap")) $("#paste-trigger-wrap").hidden = false;
              }
              await store.deleteJob(j.id);
              refreshLibraryBadge();
              renderLibrary();
            }
          })
        )
      ));
    }
  }

  return { renderRecentLecturesOnGate, refreshLibraryBadge, renderLibrary };
}
