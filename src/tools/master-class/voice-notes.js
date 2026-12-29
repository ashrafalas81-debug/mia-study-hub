// ==================== MASTER CLASS: STUDENT VOICE-TO-NOTES & AI POLISH ====================
import { el, toast } from "../../core/dom-utils.js";
import { requireApiAccess, PROVIDERS } from "../../core/ai-client.js";
import { ico } from "./format.js";

export function createVoiceNoteController({ persistBook }) {
  let noteSaveTimer = null;
  let noteRec = null;
  let noteRecActive = false;
  let noteRecTimer = null;
  let noteRecStartTs = 0;
  let noteRecCleanup = null;

  function stopDictation() {
    noteRecActive = false;
    if (noteRecTimer) { clearInterval(noteRecTimer); noteRecTimer = null; }
    if (noteRec) {
      try { noteRec.onend = null; noteRec.stop(); } catch {}
      noteRec = null;
    }
    if (typeof noteRecCleanup === "function") {
      try { noteRecCleanup(); } catch {}
      noteRecCleanup = null;
    }
  }

  function clearSaveTimer() {
    clearTimeout(noteSaveTimer);
  }

  function buildNoteDrawer({ bookData, cid, existingNote, onHasNoteChange }) {
    const noteStatus = el("span", { class: "mc-note-status", text: existingNote.trim() ? "محفوظة ✓" : "" });
    const noteArea = el("textarea", {
      class: "mc-note-area",
      rows: "3",
      placeholder: "سجّل بصوتك أو اكتب اللي فهمته من السلايد ده أو كلام الدكتور… (بتتحفظ تلقائياً وتنزل معاك في الـ PDF)"
    });
    noteArea.value = existingNote;

    const saveCurrentNote = () => {
      noteStatus.textContent = "جاري الحفظ…";
      clearTimeout(noteSaveTimer);
      noteSaveTimer = setTimeout(async () => {
        bookData.studentNotes ||= {};
        bookData.studentNotes[cid] = noteArea.value;
        await persistBook(bookData);
        const has = Boolean(noteArea.value.trim());
        onHasNoteChange?.(has);
        noteStatus.textContent = has ? "محفوظة ✓" : "";
      }, 420);
    };
    noteArea.addEventListener("input", saveCurrentNote);

    const micLabel = el("span", { text: "سجّل فهمك بصوتك" });
    const micTimerEl = el("span", { class: "mc-note-timer", hidden: true, text: "00:00" });
    const micBtn = el("button", { type: "button", class: "mc-note-mic-btn" },
      el("span", { class: "mc-note-dot", "aria-hidden": "true" }),
      ico("mic", "mc-ico sm"),
      micLabel,
      micTimerEl
    );

    const updateMicTimer = () => {
      if (!noteRecActive) return;
      const sec = Math.max(0, Math.floor((Date.now() - noteRecStartTs) / 1000));
      micTimerEl.textContent = `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
    };

    micBtn.onclick = () => {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) {
        toast("متصفحك لا يدعم الإملاء الصوتي — جرّب Chrome أو Edge أو Safari", "warn");
        return;
      }
      if (noteRecActive) {
        stopDictation();
        saveCurrentNote();
        toast("تم إيقاف التسجيل وحفظ ملاحظتك");
        return;
      }
      stopDictation();
      let accum = noteArea.value.trim() ? noteArea.value.trim() + "\n" : "";
      noteRecActive = true;
      noteRecStartTs = Date.now();
      micBtn.classList.add("recording");
      micLabel.textContent = "إيقاف التسجيل";
      micTimerEl.hidden = false;
      updateMicTimer();
      noteRecTimer = setInterval(updateMicTimer, 500);
      noteRecCleanup = () => {
        micBtn.classList.remove("recording");
        micLabel.textContent = "سجّل فهمك بصوتك";
        micTimerEl.hidden = true;
      };

      const spawn = () => {
        if (!noteRecActive) return;
        const rec = new SR();
        noteRec = rec;
        rec.lang = "ar-EG";
        rec.continuous = true;
        rec.interimResults = true;
        rec.maxAlternatives = 1;
        let sessionFinals = "";
        rec.onresult = e => {
          if (!noteRecActive) return;
          let finals = "", interim = "";
          for (let i = 0; i < e.results.length; i++) {
            const piece = e.results[i][0]?.transcript || "";
            if (e.results[i].isFinal) finals += piece + " ";
            else interim += piece;
          }
          sessionFinals = finals;
          noteArea.value = (accum + sessionFinals + interim).replace(/[ \t]+/g, " ").trimStart();
          noteArea.scrollTop = noteArea.scrollHeight;
          saveCurrentNote();
        };
        rec.onerror = ev => {
          if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
            stopDictation();
            toast("يرجى السماح بصلاحية الميكروفون من المتصفح", "warn");
          }
        };
        rec.onend = () => {
          if (!noteRecActive) return;
          if (sessionFinals.trim()) {
            accum = (accum + sessionFinals).replace(/[ \t]+/g, " ").trim() + " ";
            sessionFinals = "";
          }
          setTimeout(() => {
            if (noteRecActive) {
              try { spawn(); } catch { stopDictation(); }
            }
          }, 120);
        };
        try { rec.start(); } catch { stopDictation(); }
      };
      spawn();
    };

    const polishBtn = el("button", { type: "button", class: "mc-note-polish-btn" },
      ico("sparkles", "mc-ico sm"),
      el("span", { text: "رتّب ملاحظتي" })
    );
    polishBtn.onclick = async () => {
      const raw = noteArea.value.trim();
      if (raw.length < 10) {
        toast("سجّل أو اكتب جملة قصيرة الأول علشان نرتّبها", "warn");
        return;
      }
      if (!requireApiAccess()) return;
      stopDictation();
      polishBtn.disabled = true;
      const origLbl = polishBtn.querySelector("span:last-child");
      if (origLbl) origLbl.textContent = "جاري الترتيب…";
      try {
        const res = await PROVIDERS.openrouter.generate({
          model: "google/gemini-2.5-flash-lite",
          fallbacks: ["google/gemini-2.5-flash-lite", "google/gemini-3.8-flash"],
          costCat: "ask",
          system: "أنت مساعد مذاكرة لطلاب الطب. مهمتك فقط تنظيم وصياغة ملاحظة الطالب الصوتية في نقاط عربية واضحة ومختصرة جداً بدون حذف أي فكرة أو إضافة كلام من عندك. حافظ على المصطلحات الإنجليزية كما هي. أعد النقاط مباشرة بدون مقدمات.",
          text: `ملاحظة الطالب:\n${raw}`,
          maxTokens: 350,
          temperature: 0.2,
          timeoutMs: 14000
        });
        const organized = String(res.text || "").trim();
        if (organized) {
          noteArea.value = organized;
          bookData.studentNotes ||= {};
          bookData.studentNotes[cid] = organized;
          await persistBook(bookData);
          onHasNoteChange?.(true);
          noteStatus.textContent = "محفوظة ✓";
          toast("تم ترتيب ملاحظتك وحفظها");
        }
      } catch (e) {
        toast("تعذّر ترتيب الملاحظة الآن: " + (e.message || ""), "warn");
      } finally {
        polishBtn.disabled = false;
        if (origLbl) origLbl.textContent = "رتّب ملاحظتي";
      }
    };

    const drawerEl = el("div", { class: "mc-note-drawer", hidden: true },
      el("div", { class: "mc-note-hdr" }, el("b", { text: "ملاحظاتي وفهمي للسلايد" }), noteStatus),
      el("div", { class: "mc-note-tools" }, micBtn, polishBtn),
      noteArea
    );

    return { drawerEl, noteArea };
  }

  return { stopDictation, clearSaveTimer, buildNoteDrawer };
}
