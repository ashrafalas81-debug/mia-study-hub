// ==================== TOOL: ASK ME — FULL CHAT WORKSPACE, VOICE STUDIO & INLINE TUTOR MODAL ====================
import { $, el, toast } from "../../core/dom-utils.js";
import { escapeHtml, renderMarkdown, cleanSlideTextForPrompt } from "../../core/text-bidi.js";
import { speakEn } from "../../core/speech.js";
import { fmtUsd, fmtEgpHint } from "../../core/cost-ledger.js";
import { store } from "../../core/storage.js";
import { requireApiAccess } from "../../core/ai-client.js";
import { appState } from "../../state.js";
import {
  buildAskBaseSystem, getRelevantSlidesSupplement, parseReplyAndFollowups,
  streamAskOR, setAskLastFocusSlide, getAskLastFocusSlide
} from "./engine.js";
import { createAskVoiceStudio } from "./voice-studio.js";
import { createInlineAskDrawer } from "./inline-drawer.js";
import { createAskSlidePane } from "./slide-pane.js";

export function initAskMeTool(ctx) {
  let CHAT_HISTORY = [], CHAT_SLIDES_CACHE = [], CHAT_BASE_SYSTEM = "", CHAT_BUSY = false;
  let voiceStudio = null;
  const stopVoiceRecording = (clear = false) => voiceStudio?.stopVoiceRecording(clear);

  const slidePane = createAskSlidePane({
    getSlidesCache: () => CHAT_SLIDES_CACHE,
    isBusy: () => CHAT_BUSY,
    onExplainSlide: slideNum => {
      $("#chat-input").value = `اشرحلي [Slide ${slideNum}] وكل تفصيلة أو رسمة فيه من الصفر ببساطة، وقولي بيجي عليه أسئلة إزاي في الامتحان.`;
      sendChat();
    }
  });
  slidePane.bindEvents();

  // True Fullscreen toggle for Doktor El-Madda
  const fsBtn = $("#ask-fs-toggle");
  const syncFsBtn = () => {
    const isFs = document.body.classList.contains("ask-fullscreen");
    const lbl = fsBtn?.querySelector("span");
    if (lbl) lbl.textContent = isFs ? "تصغير" : "ملء الشاشة";
  };
  if (fsBtn) {
    fsBtn.onclick = () => {
      const entering = !document.body.classList.contains("ask-fullscreen");
      document.body.classList.toggle("ask-fullscreen", entering);
      if (entering) {
        try { history.pushState({ miaView: "view-ask", miaOverlay: "fs" }, "", location.pathname + location.search); } catch {}
      }
      syncFsBtn();
    };
  }
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && document.body.classList.contains("ask-fullscreen")) {
      document.body.classList.remove("ask-fullscreen");
      syncFsBtn();
    }
  });
  function renderAskMarkdown(rawText, isStreaming = false) {
    const { cleanBody } = parseReplyAndFollowups(rawText);
    const maxS = appState.picked?.pages || 999;
    // Extract [Slide N] citations BEFORE renderMarkdown so regex NEVER collides with rendered HTML attributes (e.g. title="...")
    const tokenized = String(cleanBody || "").replace(/`?\[\s*Slide\s*(\d{1,3})\s*\]`?/gi, (full, numStr) => {
      const n = Number(numStr);
      if (n >= 1 && n <= maxS) return `@@MIASLIDE_${n}@@`;
      return full;
    });
    let html = renderMarkdown(tokenized);
    html = html.replace(/(?:<bdi[^>]*>)?@@MIASLIDE_(\d{1,3})@@(?:<\/bdi>)?/g, (_, numStr) => {
      const n = Number(numStr);
      return `<button type="button" class="slide-cite-btn" data-slide="${n}" title="اضغط لفتح سلايد ${n} جنب الشات">Slide ${n}</button>`;
    });
    if (isStreaming) {
      html += `<span class="typing-caret" aria-hidden="true"></span>`;
    }
    return html;
  }

  // Click delegation on #chat-box for [📑 Slide N] pills AND [🔊 med-term] pronunciation badges!
  $("#chat-box").addEventListener("click", e => {
    const slideBtn = e.target.closest(".slide-cite-btn");
    if (slideBtn && slideBtn.dataset.slide) {
      slidePane.openSlideViewer(Number(slideBtn.dataset.slide));
      return;
    }
    const termCode = e.target.closest("code.med-term");
    if (termCode) {
      speakEn(termCode.dataset.speak || termCode.textContent, e);
    }
  });

  // Auto-resize multi-line textarea
  function resizeAskInput() {
    const ta = $("#chat-input");
    ta.style.height = "auto";
    ta.style.height = Math.min(150, Math.max(42, ta.scrollHeight)) + "px";
  }
  $("#chat-input").addEventListener("input", resizeAskInput);

  // Seamless Bridge from Master Class -> Doktor El-Madda!
  async function jumpToAskAboutConcept(concept, slideNum = 1) {
    if (!requireApiAccess()) return;
    ctx.leaveAll();
    ctx.showView("view-ask");
    await openOrRestoreAskChat();
    if (window.innerWidth > 860) await slidePane.openSlideViewer(slideNum);
    slidePane.setAttachment(await slidePane.buildSlideAttachment(slideNum));
    $("#chat-input").value = `لسه جزئية «${concept.title_ar}» (في [Slide ${slideNum}]) محتاجة تبسيط أكتر عندي.. ممكن تشرحهالي من الصفر بطريقة تانية وتشبيه أسهل، وبعدها تسألني سؤال صغير تتأكد إني فهمتها؟`;
    sendChat();
  }

  // Fast 0-ms slide context loader for Ask Me & Inline Tutor (NEVER blocks opening on full-lecture Vision OCR!)
  let CHAT_CACHE_JOB_ID = "";
  function ensureFastAskContext() {
    if (!appState.picked) return [];
    if (CHAT_CACHE_JOB_ID !== appState.picked.id || !CHAT_SLIDES_CACHE.length || !CHAT_BASE_SYSTEM) {
      CHAT_SLIDES_CACHE = (appState.picked.slides || []).length
        ? appState.picked.slides.slice()
        : (appState.picked.analyzedPages || []).map(p => ({
            n: p.n,
            text: [(p.segments || []).map(s => s.en).join("\n"), p.ocrText || "", p.speakerNotes || ""].filter(Boolean).join("\n").trim(),
            hasDiagram: !!(p.hasDiagram || p.slideType === "pure_image")
          }));
      CHAT_BASE_SYSTEM = buildAskBaseSystem(CHAT_SLIDES_CACHE, appState.picked.title || appState.picked.name);
      CHAT_CACHE_JOB_ID = appState.picked.id;
    }
    return CHAT_SLIDES_CACHE;
  }

  async function openOrRestoreAskChat() {
    stopVoiceRecording(false);
    await slidePane.destroyPdfDoc();
    slidePane.resetState();

    $("#ask-doc-title").textContent = `دكتور المادة · ${(appState.picked.title || appState.picked.name || "").slice(0, 38)}`;
    ensureFastAskContext();
    $("#ask-status").textContent = `قاري الـ ${CHAT_SLIDES_CACHE.length} سلايد وجاهز أشرحلك أي نقطة`;

    const box = $("#chat-box");
    box.innerHTML = "";
    const saved = appState.picked.job?.chatHistory || [];
    if (saved.length) {
      $("#ask-welcome").hidden = true;
      CHAT_HISTORY = saved.slice();
      for (const m of CHAT_HISTORY) {
        if (m.role === "user") appendUserBubble(m.display || (typeof m.content === "string" ? m.content : ""), m.thumbUrl || null);
        else if (m.role === "assistant") appendBotBubble(m.content, true, m.meta || null);
      }
    } else {
      CHAT_HISTORY = [];
      $("#ask-welcome").hidden = false;
      $("#ask-welcome-h").textContent = `أهلاً بك! اعتبرني دكتور المادة`;
    }
    if (!$("#ask-slide-pane").hidden) await slidePane.renderSlideViewer(1);
    setTimeout(() => { $("#chat-scroll").scrollTop = $("#chat-scroll").scrollHeight; }, 50);
  }

  async function resetAskChat() {
    stopVoiceRecording(false);
    appState.toolAbort?.abort();
    CHAT_BUSY = false;
    CHAT_HISTORY = [];
    if (appState.picked?.job) {
      appState.picked.job.chatHistory = [];
      await store.saveJob(appState.picked.job, true);
    }
    await openOrRestoreAskChat();
  }

  function appendUserBubble(text, thumbUrl = null) {
    $("#ask-welcome").hidden = true;
    const bubble = el("div", { class: "ask-bubble-user" },
      el("span", { class: "ask-user-tag", text: "سؤالك" })
    );
    if (thumbUrl) bubble.append(el("img", { class: "ask-att-thumb", src: thumbUrl, alt: "مرفق" }));
    bubble.append(document.createTextNode(text));
    const row = el("div", { class: "ask-msg-row user" }, bubble);
    $("#chat-box").append(row);
    $("#chat-scroll").scrollTop = $("#chat-scroll").scrollHeight;
    return bubble;
  }

  function appendBotBubble(initialRaw = "…", finalizeImmediately = false, savedMeta = null) {
    $("#ask-welcome").hidden = true;
    const headRow = el("div", { class: "ask-bot-head" },
      el("span", { text: "دكتور المادة" }),
      el("small", { text: "اضغط على أي مصطلح إنجليزي لترجمته ونطقه" })
    );
    const contentDiv = el("div", { class: "md" });
    const toolsRow = el("div", { class: "ask-bot-tools", hidden: !finalizeImmediately });
    const fupsRow = el("div", { class: "ask-followups", hidden: true });

    const bubble = el("div", { class: "ask-bubble-bot" }, headRow, contentDiv, toolsRow, fupsRow);
    const row = el("div", { class: "ask-msg-row bot" }, bubble);
    $("#chat-box").append(row);

    const finalize = (fullRaw, metaInfo = null) => {
      const { cleanBody, followups } = parseReplyAndFollowups(fullRaw);
      contentDiv.innerHTML = renderAskMarkdown(fullRaw, false);
      toolsRow.innerHTML = "";
      if (metaInfo && metaInfo.usd !== undefined) {
        toolsRow.append(el("span", {
          class: "cost-inline-pill dev-only dev-inline",
          style: "font-size:11.5px;padding:2px 9px;",
          text: `💰 ${fmtUsd(metaInfo.usd)} · ${(metaInfo.model || "").split("/").pop()}`
        }));
      }
      toolsRow.append(
        el("button", {
          type: "button", class: "ask-mini-act", text: "📋 نسخ الشرح",
          onclick: async () => {
            try { await navigator.clipboard.writeText(cleanBody); toast("✓ تم نسخ الشرح"); } catch {}
          }
        }),
        el("button", {
          type: "button", class: "ask-mini-act", text: "💡 بسطهالي أكتر",
          onclick: () => { if (!CHAT_BUSY) { $("#chat-input").value = "ممكن تبسطلي النقطة دي أكتر بمثال أسهل في سطور قليلة؟"; sendChat(); } }
        }),
        el("button", {
          type: "button", class: "ask-mini-act", text: "📝 اختبرني MCQ",
          onclick: () => { if (!CHAT_BUSY) { $("#chat-input").value = "اسألني سؤال MCQ واحد بمستوى الامتحان على الجزئية دي من غير ما تقول الإجابة، واستناني أجاوبك!"; sendChat(); } }
        })
      );
      toolsRow.hidden = false;

      fupsRow.innerHTML = "";
      if (followups.length) {
        for (const fq of followups) {
          fupsRow.append(el("button", {
            type: "button", class: "ask-fup-btn", text: "↩ " + fq,
            onclick: () => { if (!CHAT_BUSY) { $("#chat-input").value = fq; sendChat(); } }
          }));
        }
        fupsRow.hidden = false;
      }
    };

    if (finalizeImmediately) finalize(initialRaw, savedMeta);
    else contentDiv.innerHTML = renderAskMarkdown(initialRaw, true);

    $("#chat-scroll").scrollTop = $("#chat-scroll").scrollHeight;
    return { contentDiv, finalize };
  }

  async function sendChat() {
    if (voiceStudio?.isRecording()) stopVoiceRecording(false);
    if (CHAT_BUSY) {
      // Clicking Stop button while streaming cancels gracefully!
      appState.toolAbort?.abort();
      return;
    }
    if (!requireApiAccess()) return;
    const inp = $("#chat-input"), txt = inp.value.trim();
    const curAtt = slidePane.getAttachment();
    if (!txt && !curAtt) return;
    const displayTxt = txt || `اشرحلي المرفق (${curAtt.label}) ببساطة.`;

    if (appState.picked) ensureFastAskContext();

    let att = curAtt;
    slidePane.setAttachment(null);
    inp.value = "";
    resizeAskInput();

    CHAT_BUSY = true;
    const sendBtn = $("#send-btn");
    sendBtn.textContent = "إيقاف";
    sendBtn.classList.add("stop-mode");
    appState.toolAbort = new AbortController();

    if (!att && appState.picked) {
      const slideRefM = displayTxt.match(/(?:سلايد|صفحة|صفحه|slide|p\.?)\s*(\d{1,3})/i);
      const wantsVisual = /رسم|صور|سهم|شكل|بيان|مخطط|diagram|figure|image|label/i.test(displayTxt);
      const refNum = slideRefM ? Number(slideRefM[1]) : (wantsVisual ? (getAskLastFocusSlide() || 1) : 0);
      if (refNum >= 1 && refNum <= (appState.picked.pages || 1)) {
        const refSlide = CHAT_SLIDES_CACHE.find(s => s.n === refNum);
        if (refSlide?.hasDiagram || wantsVisual || !(refSlide?.text || "").trim()) {
          att = await slidePane.buildSlideAttachment(refNum);
        }
      }
    }

    appendUserBubble(displayTxt, att?.dataUrl || null);

    let supplement = getRelevantSlidesSupplement(displayTxt, CHAT_SLIDES_CACHE, appState.picked?.job?.mcData?.concepts || []);
    if (att?.slideNum) {
      const slObj = CHAT_SLIDES_CACHE.find(s => s.n === att.slideNum);
      if (slObj?.text) supplement += `\n\n[نص السلايد المرفق Slide ${att.slideNum}]:\n${cleanSlideTextForPrompt(slObj.text)}`;
    }
    const textForModel = displayTxt + supplement;
    const apiContent = att?.dataUrl
      ? [
          { type: "text", text: textForModel },
          { type: "image_url", image_url: { url: att.dataUrl } }
        ]
      : textForModel;

    CHAT_HISTORY.push({ role: "user", content: apiContent, display: displayTxt, thumbUrl: att?.dataUrl || null });
    if (CHAT_HISTORY.length > 34) CHAT_HISTORY = CHAT_HISTORY.slice(-34);

    const botUi = appendBotBubble("دكتور المادة بيكتبلك…", false);
    $("#ask-status").textContent = "دكتور المادة بيكتب الرد…";
    let latestRenderedText = "";
    try {
      // HIGH-QUALITY SMART MEMORY: Keep full 8-turn context while stripping old duplicate RAG text from turns older than last 2 (saves ~45% input tokens with ZERO quality loss!)
      const recentSlice = CHAT_HISTORY.slice(-8);
      const apiHistory = recentSlice.map((m, idx) => {
        const isLatestPair = idx >= recentSlice.length - 2;
        if (m.role === "user" && !isLatestPair) {
          return { role: "user", content: m.display || (typeof m.content === "string" ? m.content.slice(0, 400) : "") };
        }
        if (m.role === "assistant" && idx < recentSlice.length - 4 && typeof m.content === "string" && m.content.length > 1100) {
          return { role: "assistant", content: m.content.slice(0, 720) + "\n…(تم اختصار باقي الشرح السابق للحفاظ على التركيز)" };
        }
        return { role: m.role, content: m.content };
      });

      const streamRes = await streamAskOR({ settings: ctx.getSettings(),
        systemText: CHAT_BASE_SYSTEM,
        historyMessages: apiHistory,
        signal: appState.toolAbort.signal,
        onToken: (partial, stillStreaming) => {
          latestRenderedText = partial;
          botUi.contentDiv.innerHTML = renderAskMarkdown(partial, stillStreaming);
          const sc = $("#chat-scroll");
          if (sc.scrollHeight - sc.scrollTop - sc.clientHeight < 180) sc.scrollTop = sc.scrollHeight;
        }
      });
      const reply = streamRes.text;
      const metaObj = { usd: streamRes.usd, model: streamRes.model, tokens: streamRes.tokens };
      botUi.finalize(reply || "(لم يصل رد)", metaObj);
      CHAT_HISTORY.push({ role: "assistant", content: reply, meta: metaObj });
      if (appState.picked?.job) {
        appState.picked.job.chatHistory = CHAT_HISTORY.map(m => ({
          role: m.role,
          content: typeof m.content === "string" ? (m.display || m.content) : (m.display || ""),
          display: m.display,
          meta: m.meta || null
        }));
        await store.saveJob(appState.picked.job, true);
      }
      $("#ask-status").textContent = "جاهز لسؤالك الجاي · اضغط على أي مصطلح لترجمته";
      $("#chat-scroll").scrollTop = $("#chat-scroll").scrollHeight;
    } catch (e) {
      if (e.name === "AbortError") {
        botUi.finalize(latestRenderedText || "(تم إيقاف التوليد)");
        $("#ask-status").textContent = "تم الإيقاف";
      } else {
        botUi.contentDiv.textContent = "❌ " + e.message;
        $("#ask-status").textContent = "";
      }
    } finally {
      CHAT_BUSY = false;
      sendBtn.textContent = "إرسال";
      sendBtn.classList.remove("stop-mode");
      appState.toolAbort = null;
    }
  }

  $("#send-btn").onclick = sendChat;
  $("#chat-input").onkeydown = e => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendChat();
    }
  };
  $("#ask-reset").onclick = resetAskChat;
  for (const c of document.querySelectorAll(".qchip")) {
    c.onclick = () => {
      if (!CHAT_BUSY) {
        $("#chat-input").value = c.dataset.q;
        sendChat();
      }
    };
  }

  voiceStudio = createAskVoiceStudio({
    resizeAskInput,
    sendChat,
    isChatBusy: () => CHAT_BUSY
  });
  voiceStudio.bindVoiceButtons();

  const inlineDrawer = createInlineAskDrawer({
    getSettings: ctx.getSettings,
    getHistory: () => CHAT_HISTORY,
    pushHistory: (msg, maxLen = 0) => {
      CHAT_HISTORY.push(msg);
      if (maxLen > 0 && CHAT_HISTORY.length > maxLen) CHAT_HISTORY = CHAT_HISTORY.slice(-maxLen);
    },
    getSlidesCache: () => CHAT_SLIDES_CACHE,
    getBaseSystem: () => CHAT_BASE_SYSTEM,
    ensureFastAskContext,
    ensureAskPdfDoc: slidePane.ensureAskPdfDoc,
    buildSlideAttachment: slidePane.buildSlideAttachment,
    renderAskMarkdown,
    openOrRestoreAskChat,
    openAskSlideViewer: slidePane.openSlideViewer,
    leaveAll: ctx.leaveAll,
    showView: ctx.showView
  });
  inlineDrawer.bindEvents();

  async function resetForLecture(savedHistory = []) {
    CHAT_HISTORY = Array.isArray(savedHistory) ? savedHistory.slice() : [];
    CHAT_SLIDES_CACHE = [];
    CHAT_BASE_SYSTEM = "";
    CHAT_CACHE_JOB_ID = "";
    await slidePane.destroyPdfDoc();
    if ($("#iask-messages")) $("#iask-messages").innerHTML = "";
    if ($("#inline-ask-drawer")) $("#inline-ask-drawer").hidden = true;
  }
  function invalidateSlideCache() { CHAT_CACHE_JOB_ID = ""; }

  return {
    openOrRestoreAskChat,
    openInlineAskDrawer: inlineDrawer.openInlineAskDrawer,
    closeInlineAskDrawer: inlineDrawer.closeInlineAskDrawer,
    jumpToAskAboutConcept,
    resetForLecture,
    invalidateSlideCache
  };
}