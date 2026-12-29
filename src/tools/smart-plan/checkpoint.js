// ==================== SMART PLAN: VOICE + TEXT SYNTHESIS CHECKPOINT ====================
import { el, toast } from "../../core/dom-utils.js";
import { requireApiAccess } from "../../core/ai-client.js";
import { evaluateSmartCheckpoint, formatSmartHtml, stripSmartMarkers } from "./engine.js";

export function createCheckpointRenderer({ onComplete, onSkip }) {
  let rec = null;
  let recActive = false;
  let recTimer = null;
  let recStartTs = 0;
  let recCleanup = null;
  let evalCtl = null;

  function stopDictation() {
    recActive = false;
    if (recTimer) { clearInterval(recTimer); recTimer = null; }
    if (rec) {
      try { rec.onend = null; rec.stop(); } catch {}
      rec = null;
    }
    if (typeof recCleanup === "function") {
      try { recCleanup(); } catch {}
      recCleanup = null;
    }
  }

  function stopAll() {
    stopDictation();
    if (evalCtl) { try { evalCtl.abort(); } catch {} evalCtl = null; }
  }

  function renderCheckpointCard(container, { checkpoint, recentItems = [], indexLabel = "1" }) {
    stopAll();
    container.innerHTML = "";

    const textarea = el("textarea", {
      class: "sm-cp-area",
      rows: "3",
      placeholder: "أو اكتب اللي فهمته هنا في سطرين لو قاعد في المكتبة أو المواصلات…"
    });

    const micLabel = el("span", { text: "جاوب بصوتك" });
    const micTimer = el("span", { class: "sm-mic-timer", hidden: true, text: "00:00" });
    const micBtn = el("button", { type: "button", class: "sm-mic-btn" },
      el("span", { class: "sm-mic-dot", "aria-hidden": "true" }),
      el("span", { text: "🎙️" }),
      micLabel,
      micTimer
    );

    const updateTimer = () => {
      if (!recActive) return;
      const sec = Math.max(0, Math.floor((Date.now() - recStartTs) / 1000));
      micTimer.textContent = `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
    };

    micBtn.onclick = () => {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) {
        toast("متصفحك لا يدعم التسجيل الصوتي — اكتب إجابتك في المربع تحت", "warn");
        textarea.focus();
        return;
      }
      if (recActive) {
        stopDictation();
        toast("تم إيقاف التسجيل — اضغط «قيّم فهمي الآن»");
        return;
      }

      stopDictation();
      let accum = textarea.value.trim() ? textarea.value.trim() + " " : "";
      recActive = true;
      recStartTs = Date.now();
      micBtn.classList.add("recording");
      micLabel.textContent = "إيقاف التسجيل";
      micTimer.hidden = false;
      updateTimer();
      recTimer = setInterval(updateTimer, 500);
      recCleanup = () => {
        micBtn.classList.remove("recording");
        micLabel.textContent = "جاوب بصوتك";
        micTimer.hidden = true;
      };

      const spawn = () => {
        if (!recActive) return;
        const r = new SR();
        rec = r;
        r.lang = "ar-EG";
        r.continuous = true;
        r.interimResults = true;
        r.maxAlternatives = 1;
        let sessionFinals = "";
        r.onresult = e => {
          if (!recActive) return;
          let finals = "", interim = "";
          for (let i = 0; i < e.results.length; i++) {
            const piece = e.results[i][0]?.transcript || "";
            if (e.results[i].isFinal) finals += piece + " ";
            else interim += piece;
          }
          sessionFinals = finals;
          textarea.value = (accum + sessionFinals + interim).replace(/[ \t]+/g, " ").trimStart();
          textarea.scrollTop = textarea.scrollHeight;
        };
        r.onerror = ev => {
          if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
            stopDictation();
            toast("يرجى السماح بصلاحية الميكروفون أو الكتابة مباشرة", "warn");
          }
        };
        r.onend = () => {
          if (!recActive) return;
          if (sessionFinals.trim()) {
            accum = (accum + sessionFinals).replace(/[ \t]+/g, " ").trim() + " ";
            sessionFinals = "";
          }
          setTimeout(() => {
            if (recActive) {
              try { spawn(); } catch { stopDictation(); }
            }
          }, 120);
        };
        try { r.start(); } catch { stopDictation(); }
      };
      spawn();
    };

    const evalMount = el("div", { class: "sm-eval-mount" });
    const submitBtn = el("button", { type: "button", class: "sm-start-btn sm-cp-submit", text: "⚡ قيّم فهمي الآن" });
    const skipBtn = el("button", {
      type: "button",
      class: "studio-ghost-btn",
      text: "تخطي المحطة ←",
      onclick: () => { stopAll(); onSkip?.(); }
    });

    submitBtn.onclick = async () => {
      const ans = textarea.value.trim();
      if (ans.length < 4) {
        toast("سجّل بصوتك أو اكتب سطر واحد على الأقل الأول", "warn");
        textarea.focus();
        return;
      }
      if (!requireApiAccess()) return;
      stopDictation();
      submitBtn.disabled = true;
      submitBtn.textContent = "جاري تقييم فهمك في ثانيتين…";
      evalMount.innerHTML = "";

      evalCtl = new AbortController();
      try {
        const res = await evaluateSmartCheckpoint({
          checkpoint,
          recentItems,
          studentAnswer: ans,
          signal: evalCtl.signal
        });
        const tier = res.score >= 80 ? "hi" : res.score >= 50 ? "mid" : "lo";
        evalMount.append(
          el("div", { class: "sm-eval-card step-enter" },
            el("div", { class: "sm-eval-head" },
              el("div", { class: `sm-score-badge ${tier}`, text: `${res.score}%` }),
              el("div", {},
                el("div", { class: "sm-eval-verdict", text: res.verdict_ar }),
                el("div", { class: "sm-eval-sub", text: "تقييم دكتورك السريع لإجابتك" })
              )
            ),
            el("div", { class: "sm-eval-row ok", html: `<b>✅ اللي جبته صح:</b> ${formatSmartHtml(res.nailed_ar)}` }),
            el("div", { class: "sm-eval-row warn", html: `<b>⚠️ ثبّت النقطة دي:</b> ${formatSmartHtml(res.missed_ar)}` }),
            res.golden_line_ar
              ? el("div", { class: "sm-eval-row gold", html: `<b>💎 الجملة الذهبية:</b> ${formatSmartHtml(res.golden_line_ar)}` })
              : null,
            el("button", {
              type: "button",
              class: "sm-start-btn",
              style: "margin-top:12px;",
              text: "متابعة الخطة ←",
              onclick: () => { stopAll(); onComplete?.(res); }
            })
          )
        );
        submitBtn.hidden = true;
        skipBtn.hidden = true;
        micBtn.disabled = true;
        textarea.disabled = true;
      } catch (e) {
        if (e?.name !== "AbortError" && e?.code !== "aborted") {
          toast(e?.message || "تعذّر تقييم الإجابة الآن — جرّب تاني", "err");
        }
        submitBtn.disabled = false;
        submitBtn.textContent = "⚡ قيّم فهمي الآن";
      } finally {
        evalCtl = null;
      }
    };

    const chips = recentItems.slice(-5).map(it =>
      el("span", { class: "sm-cp-chip", text: stripSmartMarkers(it.title_ar) })
    );

    const card = el("div", { class: "sm-cp-card step-enter" },
      el("div", { class: "sm-cp-badge", text: `🎙️ محطة ربط وتثبيت · ${indexLabel}` }),
      el("h3", { class: "sm-cp-q", html: formatSmartHtml(checkpoint?.question_ar || "اشرحلي اللي فهمته من آخر معلومات.") }),
      chips.length ? el("div", { class: "sm-cp-chips" }, ...chips) : null,
      el("div", { class: "sm-cp-input-row" }, micBtn),
      textarea,
      el("div", { class: "sm-cp-actions" }, submitBtn, skipBtn),
      evalMount
    );

    container.append(card);
  }

  return { renderCheckpointCard, stopDictation, stopAll };
}
