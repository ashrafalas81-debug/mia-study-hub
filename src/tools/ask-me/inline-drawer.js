// ==================== ASK ME: INLINE CONTEXTUAL DOCTOR MODAL (#inline-ask-drawer) ====================
import { $, el, toast } from "../../core/dom-utils.js";
import { escapeHtml, cleanSlideTextForPrompt } from "../../core/text-bidi.js";
import { speakEn } from "../../core/speech.js";
import { fmtUsd, fmtEgpHint } from "../../core/cost-ledger.js";
import { store } from "../../core/storage.js";
import { requireApiAccess } from "../../core/ai-client.js";
import { getSlideImageUrl } from "../../core/vision-ocr.js";
import { appState } from "../../state.js";
import { streamAskOR, setAskLastFocusSlide } from "./engine.js";

export function createInlineAskDrawer({
  getSettings,
  getHistory,
  pushHistory,
  getSlidesCache,
  getBaseSystem,
  ensureFastAskContext,
  ensureAskPdfDoc,
  buildSlideAttachment,
  renderAskMarkdown,
  openOrRestoreAskChat,
  openAskSlideViewer,
  leaveAll,
  showView
}) {
  let iaskSlide = 1;
  let iaskBusy = false;
  let iaskAbort = null;
  let iaskRec = null;
  let iaskContextSnippet = "";

  function closeInlineAskDrawer() {
    $("#inline-ask-drawer").hidden = true;
    if (iaskRec) { try { iaskRec.onend = null; iaskRec.stop(); } catch {} iaskRec = null; }
    $("#iask-mic-btn")?.classList.remove("rec-active");
    const activeEl = ["#job", "#view-mc", "#view-zt"].map(sel => $(sel)).find(node => node && !node.hidden);
    const inEligibleStudio = Boolean(activeEl && activeEl.dataset.activeStage === "studio");
    if ($("#fab-inline-ask") && appState.picked && inEligibleStudio) $("#fab-inline-ask").hidden = false;
  }

  async function syncInlineAskSlideUI(slideNum) {
    if (!appState.picked) return;
    const total = appState.picked.pages || 1;
    iaskSlide = Math.max(1, Math.min(total, Number(slideNum) || 1));
    setAskLastFocusSlide(iaskSlide);

    const sel = $("#iask-slide-select");
    if (sel.options.length !== total) {
      sel.innerHTML = "";
      for (let i = 1; i <= total; i++) sel.append(el("option", { value: String(i), text: `Slide ${i} / ${total}` }));
    }
    sel.value = String(iaskSlide);

    if (!$("#iask-thumb-wrap").hidden && appState.picked.job) {
      const doc = await ensureAskPdfDoc();
      const u = await getSlideImageUrl(appState.picked.job.id, iaskSlide, doc);
      if (u) $("#iask-thumb-img").src = u;
    }
  }

  async function openInlineAskDrawer({ slideNum = 1, conceptTitle = "", contextSnippet = "", prefill = "", autoSend = false } = {}) {
    if (!appState.picked) { toast("ارفع المحاضرة الأول", "warn"); return; }
    if (!requireApiAccess()) return;

    iaskContextSnippet = String(contextSnippet || "").trim();
    $("#inline-ask-drawer").hidden = false;
    if ($("#fab-inline-ask")) $("#fab-inline-ask").hidden = true;

    ensureFastAskContext();
    await syncInlineAskSlideUI(slideNum);

    $("#iask-status").textContent = conceptTitle
      ? `${conceptTitle.slice(0, 44)} · اضغط على أي كلمة إنجليزي للترجمة`
      : `Slide ${iaskSlide} · اضغط على أي كلمة إنجليزي للترجمة`;

    const msgBox = $("#iask-messages");
    if (!iaskBusy) {
      msgBox.innerHTML = "";
      const hist = getHistory();
      const sourceHist = hist.length ? hist : (appState.picked.job?.chatHistory || []);
      const saved = sourceHist.slice(-10);
      if (saved.length) {
        for (const m of saved) {
          if (m.role === "user") {
            msgBox.append(el("div", { class: "ask-msg-row user" },
              el("div", { class: "ask-bubble-user", style: "font-size:14px;padding:9px 13px;", text: m.display || (typeof m.content === "string" ? m.content : "") })
            ));
          } else if (m.role === "assistant") {
            const bDiv = el("div", { class: "md", html: renderAskMarkdown(m.content, false) });
            msgBox.append(el("div", { class: "ask-msg-row bot" },
              el("div", { class: "ask-bubble-bot", style: "font-size:14.4px;padding:12px 14px;" }, bDiv)
            ));
          }
        }
      } else {
        msgBox.append(el("div", { class: "mc-card", style: "background:#F8FAFC;border-color:#E2E8F0;font-size:13.5px;line-height:1.65;color:#1E293B;" },
          el("b", { style: "display:block;margin-bottom:3px;color:#0F172A;", text: `السؤال مرتبط بـ Slide ${iaskSlide}` }),
          el("span", { text: "اسأل عن أي نقطة أو رسمة في السلايد وهبسطهالك فوراً من غير ما تخرج من مكانك." })
        ));
      }
    }
    msgBox.scrollTop = msgBox.scrollHeight;
    if (prefill) $("#iask-input").value = prefill;
    if (autoSend && prefill && !iaskBusy) sendInlineAsk();
    else $("#iask-input").focus();
  }

  async function sendInlineAsk() {
    if (iaskBusy) { iaskAbort?.abort(); return; }
    if (!requireApiAccess() || !appState.picked) return;
    const inp = $("#iask-input"), rawQ = inp.value.trim();
    if (!rawQ) return;
    inp.value = "";
    ensureFastAskContext();

    iaskBusy = true;
    const btn = $("#iask-send-btn");
    btn.textContent = "إيقاف";
    btn.classList.add("stop-mode");
    iaskAbort = new AbortController();

    const msgBox = $("#iask-messages");
    const displayTxt = `[Slide ${iaskSlide}] ${rawQ}`;
    msgBox.append(el("div", { class: "ask-msg-row user" },
      el("div", { class: "ask-bubble-user", style: "font-size:14px;padding:9px 13px;", text: displayTxt })
    ));

    const slObj = getSlidesCache().find(s => s.n === iaskSlide);
    const snippetBlock = iaskContextSnippet ? `\n\n[الجملة التي يطلب الطالب تبسيطها الآن]:\n${iaskContextSnippet}` : "";
    iaskContextSnippet = "";
    const slideSupp = slObj?.text ? `\n\n[النص الكامل لـ Slide ${iaskSlide}]:\n${cleanSlideTextForPrompt(slObj.text)}` : "";
    let apiContent = displayTxt + snippetBlock + slideSupp;
    if (/رسم|صور|سهم|شكل|diagram|figure/i.test(rawQ) || !(slObj?.text || "").trim()) {
      const att = await buildSlideAttachment(iaskSlide);
      if (att?.dataUrl) {
        apiContent = [
          { type: "text", text: displayTxt + snippetBlock + slideSupp },
          { type: "image_url", image_url: { url: att.dataUrl } }
        ];
      }
    }

    pushHistory({ role: "user", content: apiContent, display: displayTxt }, 34);
    const botMd = el("div", { class: "md", html: renderAskMarkdown("دكتورك بيبسّطهالك دلوقتي…", true) });
    const botMeta = el("div", { class: "ask-bot-tools", hidden: true });
    msgBox.append(el("div", { class: "ask-msg-row bot" }, el("div", { class: "ask-bubble-bot", style: "font-size:14.5px;padding:12px 15px;" }, botMd, botMeta)));
    msgBox.scrollTop = msgBox.scrollHeight;

    let latestTxt = "";
    try {
      const recentSlice = getHistory().slice(-6);
      const apiHistory = recentSlice.map((m, idx) => {
        const isLatestPair = idx >= recentSlice.length - 2;
        if (m.role === "user" && !isLatestPair) return { role: "user", content: m.display || (typeof m.content === "string" ? m.content.slice(0, 350) : "") };
        return { role: m.role, content: m.content };
      });
      const res = await streamAskOR({
        settings: getSettings(),
        systemText: getBaseSystem() + "\n(ملاحظة للنافذة السريعة: رد بتبسيط عميق وواضح في سطور مركّزة بدون سطر FOLLOWUPS.)",
        historyMessages: apiHistory,
        maxTokens: 1500,
        signal: iaskAbort.signal,
        onToken: (partial, streaming) => {
          latestTxt = partial;
          botMd.innerHTML = renderAskMarkdown(partial, streaming);
          if (msgBox.scrollHeight - msgBox.scrollTop - msgBox.clientHeight < 140) msgBox.scrollTop = msgBox.scrollHeight;
        }
      });

      botMd.innerHTML = renderAskMarkdown(res.text || "(لم يصل رد)", false);
      botMeta.innerHTML = "";
      botMeta.append(el("span", { class: "cost-inline-pill dev-only dev-inline", style: "font-size:11px;padding:2px 8px;", text: `💰 ${fmtUsd(res.usd)} (~${fmtEgpHint(res.usd)})` }));
      botMeta.hidden = false;
      pushHistory({ role: "assistant", content: res.text, meta: { usd: res.usd, model: res.model, tokens: res.tokens } });
      if (appState.picked?.job) {
        appState.picked.job.chatHistory = getHistory().map(m => ({ role: m.role, content: typeof m.content === "string" ? (m.display || m.content) : (m.display || ""), display: m.display, meta: m.meta || null }));
        await store.saveJob(appState.picked.job, true);
      }
      $("#iask-status").textContent = `Slide ${iaskSlide} · اضغط على أي كلمة إنجليزي للترجمة`;
    } catch (e) {
      if (e.name === "AbortError") botMd.innerHTML = renderAskMarkdown(latestTxt || "(تم الإيقاف)", false);
      else botMd.innerHTML = `<div style="color:#B91C1C;font-weight:700;">❌ ${escapeHtml(e.message || "تعذّر الاتصال بالدكتور")}</div>`;
    } finally {
      iaskBusy = false; btn.textContent = "إرسال"; btn.classList.remove("stop-mode"); iaskAbort = null;
    }
  }

  function bindEvents() {
    $("#iask-messages").addEventListener("click", e => {
      const termCode = e.target.closest("code.med-term");
      if (termCode) { speakEn(termCode.dataset.speak || termCode.textContent, e); return; }
      const sBtn = e.target.closest(".slide-cite-btn");
      if (sBtn?.dataset.slide) { $("#iask-thumb-wrap").hidden = false; syncInlineAskSlideUI(Number(sBtn.dataset.slide)); }
    });
    $("#inline-ask-drawer").addEventListener("click", e => { if (e.target.id === "inline-ask-drawer") closeInlineAskDrawer(); });
    document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("#inline-ask-drawer").hidden) closeInlineAskDrawer(); });
    $("#fab-inline-ask").onclick = () => {
      if (!$("#inline-ask-drawer").hidden) closeInlineAskDrawer();
      else openInlineAskDrawer({ slideNum: iaskSlide || appState.range.from || 1 });
    };
    $("#iask-close").onclick = closeInlineAskDrawer;
    $("#iask-open-full").onclick = async () => {
      closeInlineAskDrawer(); leaveAll(); showView("view-ask");
      await openOrRestoreAskChat(); await openAskSlideViewer(iaskSlide);
    };
    $("#iask-slide-select").onchange = e => syncInlineAskSlideUI(Number(e.target.value));
    $("#iask-toggle-thumb").onclick = async () => {
      const w = $("#iask-thumb-wrap"); w.hidden = !w.hidden;
      if (!w.hidden) await syncInlineAskSlideUI(iaskSlide);
    };
    for (const qc of document.querySelectorAll(".iask-qchip")) {
      qc.onclick = () => { if (!iaskBusy) { $("#iask-input").value = qc.dataset.iq; sendInlineAsk(); } };
    }
    $("#iask-send-btn").onclick = sendInlineAsk;
    $("#iask-input").onkeydown = e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendInlineAsk(); } };
    $("#iask-mic-btn").onclick = () => {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) { toast("استخدم Chrome أو Edge للإملاء الصوتي", "warn"); return; }
      if (iaskRec) {
        try { iaskRec.onend = null; iaskRec.stop(); } catch {}
        iaskRec = null; $("#iask-mic-btn").classList.remove("rec-active");
        toast("✓ تم إيقاف الميكروفون — راجع سؤالك واضغط إرسال");
        return;
      }
      const inp = $("#iask-input");
      let baseTxt = inp.value.trim() ? inp.value.trim() + " " : "";
      let active = true;
      $("#iask-mic-btn").classList.add("rec-active");
      $("#iask-status").textContent = "اتكلم براحتك.. اضغط الميكروفون للإيقاف";
      const startSub = () => {
        if (!active) return;
        const r = new SR(); iaskRec = r; r.lang = "ar-EG"; r.continuous = true; r.interimResults = true;
        let segFin = "";
        r.onresult = ev => {
          let nf = "", inter = "";
          for (let i = 0; i < ev.results.length; i++) { const t = ev.results[i][0]?.transcript || ""; if (ev.results[i].isFinal) nf += t + " "; else inter += t; }
          segFin = nf; inp.value = (baseTxt + segFin + inter).replace(/\s+/g, " ").trimStart();
        };
        r.onend = () => {
          if (!active || !iaskRec) return;
          if (segFin.trim()) { baseTxt = (baseTxt + " " + segFin).replace(/\s+/g, " ").trim() + " "; segFin = ""; }
          setTimeout(() => { if (iaskRec) { try { startSub(); } catch {} } }, 120);
        };
        try { r.start(); } catch { iaskRec = null; $("#iask-mic-btn").classList.remove("rec-active"); }
      };
      startSub();
    };
  }

  return { openInlineAskDrawer, closeInlineAskDrawer, bindEvents };
}
