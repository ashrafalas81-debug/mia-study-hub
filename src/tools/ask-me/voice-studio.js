// ==================== ASK ME: CONTINUOUS VOICE STUDIO BAR ====================
import { $, toast } from "../../core/dom-utils.js";

export function createAskVoiceStudio({ resizeAskInput, sendChat, isChatBusy }) {
  let recognition = null;
  let recording = false;
  let timerId = null;
  let startTs = 0;
  let accumText = "";

  function updateVoiceTimerUI() {
    if (!recording) return;
    const sec = Math.max(0, Math.floor((Date.now() - startTs) / 1000));
    const mm = String(Math.floor(sec / 60)).padStart(2, "0");
    const ss = String(sec % 60).padStart(2, "0");
    if ($("#ask-voice-timer")) $("#ask-voice-timer").textContent = `${mm}:${ss}`;
  }

  function stopVoiceRecording(clearInput = false) {
    recording = false;
    if (timerId) { clearInterval(timerId); timerId = null; }
    if (recognition) {
      try { recognition.onend = null; recognition.stop(); } catch {}
      recognition = null;
    }
    $("#mic-btn")?.classList.remove("rec-active");
    $("#ask-composer-box")?.classList.remove("is-recording");
    if ($("#ask-voice-bar")) $("#ask-voice-bar").hidden = true;
    if (clearInput) {
      $("#chat-input").value = "";
      resizeAskInput();
    } else {
      $("#chat-input")?.focus();
    }
    if (!isChatBusy() && $("#ask-status")) {
      $("#ask-status").textContent = "✓ قاري المحاضرة بالكامل · راجع كلامك أو اضغط إرسال";
    }
  }

  function startContinuousVoiceRecording() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      toast("متصفحك لا يدعم الإملاء الصوتي — افتح الصفحة بـ Chrome أو Edge أو Safari", "warn");
      return;
    }
    if (recording) {
      stopVoiceRecording(false);
      toast("✓ تم إيقاف الميكروفون — راجع سؤالك أو اضغط إرسال");
      return;
    }

    const inp = $("#chat-input");
    accumText = inp.value.trim() ? inp.value.trim() + " " : "";
    recording = true;
    startTs = Date.now();
    $("#mic-btn").classList.add("rec-active");
    $("#ask-composer-box").classList.add("is-recording");
    $("#ask-voice-bar").hidden = false;
    updateVoiceTimerUI();
    timerId = setInterval(updateVoiceTimerUI, 500);
    $("#ask-status").textContent = "🎙️ الميكروفون شغال بشكل مستمر.. اتكلم براحتك وخد نفسك عادي";

    const spawnRecognizer = () => {
      if (!recording) return;
      const rec = new SR();
      recognition = rec;
      rec.lang = "ar-EG";
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      let sessionFinals = "";
      rec.onresult = e => {
        if (!recording) return;
        let newlyFinal = "", interim = "";
        for (let i = 0; i < e.results.length; i++) {
          const piece = e.results[i][0]?.transcript || "";
          if (e.results[i].isFinal) newlyFinal += piece + " ";
          else interim += piece;
        }
        sessionFinals = newlyFinal;
        inp.value = (accumText + sessionFinals + interim).replace(/\s+/g, " ").trimStart();
        resizeAskInput();
        inp.scrollTop = inp.scrollHeight;
      };

      rec.onerror = ev => {
        if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
          stopVoiceRecording(false);
          toast("يرجى السماح بصلاحية الميكروفون من المتصفح 🎤", "warn");
        }
      };

      rec.onend = () => {
        if (!recording) return;
        if (sessionFinals.trim()) {
          accumText = (accumText + " " + sessionFinals).replace(/\s+/g, " ").trim() + " ";
          sessionFinals = "";
        }
        setTimeout(() => {
          if (recording) {
            try { spawnRecognizer(); } catch { stopVoiceRecording(false); }
          }
        }, 120);
      };

      try { rec.start(); } catch { stopVoiceRecording(false); }
    };

    spawnRecognizer();
  }

  function bindVoiceButtons() {
    $("#mic-btn").onclick = startContinuousVoiceRecording;
    $("#ask-voice-done").onclick = () => {
      stopVoiceRecording(false);
      toast("✓ خلصنا تسجيل — تقدر تعدل السؤال أو تدوس إرسال");
    };
    $("#ask-voice-send").onclick = () => { stopVoiceRecording(false); sendChat(); };
    $("#ask-voice-cancel").onclick = () => { stopVoiceRecording(true); toast("تم إلغاء التسجيل الصوتي"); };
  }

  return { stopVoiceRecording, isRecording: () => recording, bindVoiceButtons };
}
