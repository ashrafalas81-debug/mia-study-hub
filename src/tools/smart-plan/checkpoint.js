// ==================== SMART PLAN v3.0: OPTIONAL, HONEST RECALL CHECKPOINT ====================
import { el, toast } from "../../core/dom-utils.js";
import { requireApiAccess } from "../../core/ai-client.js";
import { evaluateSmartCheckpoint, formatSmartHtml } from "./engine.js";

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

    const modelBox = el("div", { class: "sm-eval-card step-enter", hidden: true },
      el("div", { class: "sm-eval-row gold", style: "margin-bottom:0;", html: `<b>💡 الإجابة النموذجية المختصرة:</b> ${formatSmartHtml(checkpoint?.model_answer_ar || (checkpoint?.key_points || []).join(" · ") || "راجع آخر بطاقتين للتثبيت.")}` }),
      el("button", {
        type: "button",
        class: "sm-start-btn",
        style: "margin-top:12px;",
        text: "تمام، كمّل الخطة ←",
        onclick: () => { stopAll(); onComplete?.({ selfChecked: true }); }
      })
    );

    // Frictionless #1 action: instant self-check model answer reveal!
    const revealModelBtn = el("button", {
      type: "button",
      class: "sm-start-btn",
      text: "👁️ وريني الإجابة النموذجية (مراجعة سريعة)",
      onclick: () => {
        stopDictation();
        modelBox.hidden = false;
        revealModelBtn.hidden = true;
        extraDetails.hidden = true;
      }
    });

    // Optional voice/text AI check tucked cleanly inside <details> so it NEVER feels annoying/forced!
    const textarea = el("textarea", {
      class: "sm-cp-area",
      rows: "2",
      placeholder: "اكتب إجابتك في سطر أو سجّلها بصوتك…"
    });

    const micLabel = el("span", { text: "سجّل بصوتك" });
    const micTimer = el("span", { class: "sm-mic-timer", hidden: true, text: "00:00" });
    const micBtn = el("button", { type: "button", class: "sm-mic-btn sm" },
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
        toast("المتصفح مش بيدعم الميكروفون — اكتب سطر بسيط", "warn");
        textarea.focus();
        return;
      }
      if (recActive) {
        stopDictation();
        return;
      }
      stopDictation();
      let accum = textarea.value.trim() ? textarea.value.trim() + " " : "";
      recActive = true;
      recStartTs = Date.now();
      micBtn.classList.add("recording");
      micLabel.textContent = "إيقاف";
      micTimer.hidden = false;
      updateTimer();
      recTimer = setInterval(updateTimer, 500);
      recCleanup = () => {
        micBtn.classList.remove("recording");
        micLabel.textContent = "سجّل بصوتك";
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
        };
        r.onerror = ev => {
          if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
            stopDictation();
            toast("اسمح بصلاحية الميكروفون أو اكتب مباشرة", "warn");
          }
        };
        r.onend = () => {
          if (!recActive) return;
          if (sessionFinals.trim()) {
            accum = (accum + sessionFinals).replace(/[ \t]+/g, " ").trim() + " ";
            sessionFinals = "";
          }
          setTimeout(() => { if (recActive) { try { spawn(); } catch { stopDictation(); } } }, 120);
        };
        try { r.start(); } catch { stopDictation(); }
      };
      spawn();
    };

    const evalMount = el("div", { class: "sm-eval-mount" });
    const submitBtn = el("button", { type: "button", class: "studio-pdf-btn", text: "⚡ قيّم إجابتي" });

    submitBtn.onclick = async () => {
      const ans = textarea.value.trim();
      if (ans.length < 4) { toast("اكتب أو سجّل سطر واحد الأول", "warn"); textarea.focus(); return; }
      if (!requireApiAccess()) return;
      stopDictation();
      submitBtn.disabled = true;
      submitBtn.textContent = "جاري التقييم…";
      evalMount.innerHTML = "";
      evalCtl = new AbortController();
      try {
        const res = await evaluateSmartCheckpoint({ checkpoint, recentItems, studentAnswer: ans, signal: evalCtl.signal });
        const tier = res.score >= 80 ? "hi" : res.score >= 50 ? "mid" : "lo";
        evalMount.append(
          el("div", { class: "sm-eval-card step-enter" },
            el("div", { class: "sm-eval-head" },
              el("div", { class: `sm-score-badge ${tier}`, text: `${res.score}%` }),
              el("div", {},
                el("div", { class: "sm-eval-verdict", text: res.verdict_ar }),
                el("div", { class: "sm-eval-sub", text: "تقييم سريع" })
              )
            ),
            el("div", { class: "sm-eval-row ok", html: `<b>✅ صح:</b> ${formatSmartHtml(res.nailed_ar)}` }),
            el("div", { class: "sm-eval-row warn", html: `<b>⚠️ ثبّت دي:</b> ${formatSmartHtml(res.missed_ar)}` }),
            res.golden_line_ar ? el("div", { class: "sm-eval-row gold", html: `<b>💎 الخلاصة:</b> ${formatSmartHtml(res.golden_line_ar)}` }) : null,
            el("button", {
              type: "button", class: "sm-start-btn", style: "margin-top:10px;",
              text: "متابعة الخطة ←",
              onclick: () => { stopAll(); onComplete?.(res); }
            })
          )
        );
        revealModelBtn.hidden = true;
        submitBtn.hidden = true;
        micBtn.disabled = true;
        textarea.disabled = true;
      } catch (e) {
        if (e?.name !== "AbortError" && e?.code !== "aborted") toast(e?.message || "تعذّر التقييم الآن", "err");
        submitBtn.disabled = false;
        submitBtn.textContent = "⚡ قيّم إجابتي";
      } finally {
        evalCtl = null;
      }
    };

    const extraDetails = el("details", { class: "sm-cp-extra" },
      el("summary", { text: "أو اختبر نفسك بالكتابة / الصوت (اختياري)" }),
      el("div", { class: "sm-cp-input-row", style: "margin-top:10px;" }, micBtn, submitBtn),
      textarea,
      evalMount
    );

    const card = el("div", { class: "sm-cp-card step-enter" },
      el("div", { class: "sm-cp-head-row" },
        el("span", { class: "sm-cp-badge", text: `🧠 وقفة مراجعة · ${indexLabel}` }),
        el("button", {
          type: "button", class: "studio-ghost-btn", text: "تخطي ←",
          onclick: () => { stopAll(); onSkip?.(); }
        })
      ),
      el("h3", { class: "sm-cp-q", html: formatSmartHtml(checkpoint?.question_ar || "راجع أهم فكرة في آخر بطاقات.") }),
      el("p", { class: "sm-cp-hint", text: "فكّر في الإجابة 5 ثواني في دماغك قبل ما تكشفها:" }),
      revealModelBtn,
      modelBox,
      extraDetails
    );

    container.append(card);
  }

  return { renderCheckpointCard, stopDictation, stopAll };
}
