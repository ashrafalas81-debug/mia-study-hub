// ==================== TOOL: ASK ME — FULL CHAT WORKSPACE, VOICE STUDIO & INLINE TUTOR MODAL ====================
import { $, el, toast, b64, DEFAULT_SETTINGS } from "../../core/dom-utils.js";
import { escapeHtml, renderMarkdown, cleanSlideTextForPrompt } from "../../core/text-bidi.js";
import { speakEn } from "../../core/speech.js";
import { fmtUsd, fmtEgpHint } from "../../core/cost-ledger.js";
import { store, openJobPdfDoc } from "../../core/storage.js";
import { requireApiAccess } from "../../core/ai-client.js";
import { renderPage, imageFileToJpeg } from "../../core/doc-extractor.js";
import { getSlideImageUrl } from "../../core/vision-ocr.js";
import { appState } from "../../state.js";
import {
  buildAskBaseSystem, getRelevantSlidesSupplement, parseReplyAndFollowups,
  streamAskOR, setAskLastFocusSlide, getAskLastFocusSlide
} from "./engine.js";

export function initAskMeTool(ctx) {
  let CHAT_HISTORY = [], CHAT_SLIDES_CACHE = [], CHAT_BASE_SYSTEM = "", CHAT_BUSY = false, recognition = null;
  let ASK_CUR_SLIDE = 1, ASK_ATTACHMENT = null, ASK_PDF_DOC = null;
  let VOICE_RECORDING = false, VOICE_TIMER_ID = null, VOICE_START_TS = 0, VOICE_ACCUM_TEXT = "";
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
      openAskSlideViewer(Number(slideBtn.dataset.slide));
      return;
    }
    const termCode = e.target.closest("code.med-term");
    if (termCode) {
      speakEn(termCode.dataset.speak || termCode.textContent, e);
    }
  });

  // Slide Viewer Side-Panel Logic
  async function ensureAskPdfDoc() {
    if (ASK_PDF_DOC) return ASK_PDF_DOC;
    if (appState.picked?.fileKind === "pdf") {
      try { ASK_PDF_DOC = await openJobPdfDoc(appState.picked.job?.id); } catch {}
    }
    return ASK_PDF_DOC;
  }

  async function renderAskSlideViewerContent(slideNum) {
    if (!appState.picked) return;
    const total = appState.picked.pages || 1;
    ASK_CUR_SLIDE = Math.max(1, Math.min(total, Number(slideNum) || 1));
    const sel = $("#ask-sl-select");
    if (sel.options.length !== total) {
      sel.innerHTML = "";
      for (let i = 1; i <= total; i++) {
        sel.append(el("option", { value: String(i), text: `Slide ${i} / ${total}` }));
      }
    }
    sel.value = String(ASK_CUR_SLIDE);
    $("#ask-sl-prev").disabled = ASK_CUR_SLIDE <= 1;
    $("#ask-sl-next").disabled = ASK_CUR_SLIDE >= total;

    const slObj = (CHAT_SLIDES_CACHE.length ? CHAT_SLIDES_CACHE : appState.picked.slides || []).find(s => s.n === ASK_CUR_SLIDE);
    $("#ask-sl-txt").textContent = slObj?.text || "(سلايد بصري / رسمة)";

    const imgBox = $("#ask-sl-img-box"), imgEl = $("#ask-sl-img");
    const doc = await ensureAskPdfDoc();
    const u = appState.picked.job ? await getSlideImageUrl(appState.picked.job.id, ASK_CUR_SLIDE, doc) : null;
    if (u) {
      imgEl.src = u;
      imgBox.hidden = false;
    } else {
      imgBox.hidden = true;
    }
  }

  async function openAskSlideViewer(slideNum = ASK_CUR_SLIDE) {
    $("#ask-slide-pane").hidden = false;
    $("#ask-toggle-slides").textContent = "✕ إخفاء السلايدات";
    await renderAskSlideViewerContent(slideNum);
  }

  $("#ask-toggle-slides").onclick = async () => {
    const pane = $("#ask-slide-pane");
    if (pane.hidden) {
      await openAskSlideViewer(ASK_CUR_SLIDE);
    } else {
      pane.hidden = true;
      $("#ask-toggle-slides").textContent = "📑 عرض السلايدات جنب الشات";
    }
  };
  $("#ask-side-close").onclick = () => {
    $("#ask-slide-pane").hidden = true;
    $("#ask-toggle-slides").textContent = "📑 عرض السلايدات جنب الشات";
  };
  $("#ask-sl-prev").onclick = () => renderAskSlideViewerContent(ASK_CUR_SLIDE - 1);
  $("#ask-sl-next").onclick = () => renderAskSlideViewerContent(ASK_CUR_SLIDE + 1);
  $("#ask-sl-select").onchange = e => renderAskSlideViewerContent(Number(e.target.value));

  // Attach Current Slide Image + Text to Chat or Immediately Explain Slide!
  async function buildSlideAttachment(slideNum) {
    if (!appState.picked?.job) return null;
    let imgRec = await store.getImage(appState.picked.job.id, slideNum);
    if (!imgRec) {
      const doc = await ensureAskPdfDoc();
      if (doc) {
        try {
          const r = await renderPage(doc, slideNum, DEFAULT_SETTINGS.modelImageEdge, 0.76);
          await store.putImage(appState.picked.job.id, slideNum, r);
          imgRec = { bytes: r.jpeg };
        } catch {}
      }
    }
    if (!imgRec?.bytes) return { label: `📑 Slide ${slideNum}`, slideNum, dataUrl: null };
    const dataUrl = "data:image/jpeg;base64," + b64(imgRec.bytes);
    return { label: `📑 صورة ونص Slide ${slideNum}`, slideNum, dataUrl };
  }

  function renderAskAttachmentBar() {
    const bar = $("#ask-att-bar");
    bar.innerHTML = "";
    if (!ASK_ATTACHMENT) { bar.hidden = true; return; }
    bar.hidden = false;
    const pill = el("div", { class: "ask-att-pill" },
      el("span", { text: ASK_ATTACHMENT.label }),
      el("button", { type: "button", text: "✕", title: "إزالة المرفق", onclick: () => { ASK_ATTACHMENT = null; renderAskAttachmentBar(); } })
    );
    bar.append(pill);
  }

  $("#ask-attach-slide-btn").onclick = async () => {
    if (!appState.picked) return;
    if ($("#ask-slide-pane").hidden) await openAskSlideViewer(ASK_CUR_SLIDE);
    ASK_ATTACHMENT = await buildSlideAttachment(ASK_CUR_SLIDE);
    renderAskAttachmentBar();
    $("#chat-input").focus();
    toast(`✓ تم إرفاق Slide ${ASK_CUR_SLIDE} بالصورة — اكتب سؤالك عنه`);
  };

  $("#ask-explain-this-slide").onclick = async () => {
    if (CHAT_BUSY || !appState.picked) return;
    ASK_ATTACHMENT = await buildSlideAttachment(ASK_CUR_SLIDE);
    renderAskAttachmentBar();
    if (window.innerWidth <= 860) $("#ask-slide-pane").hidden = true;
    $("#chat-input").value = `اشرحلي [Slide ${ASK_CUR_SLIDE}] وكل تفصيلة أو رسمة فيه من الصفر ببساطة، وقولي بيجي عليه أسئلة إزاي في الامتحان.`;
    sendChat();
  };

  // Upload or Paste (Ctrl+V) Custom Image into Chat!
  async function attachImageFileToAsk(file) {
    if (!file) return;
    try {
      const comp = await imageFileToJpeg(file, 960, 0.78);
      ASK_ATTACHMENT = {
        label: `📷 صورة مرفقة (${file.name || "Screenshot"})`,
        slideNum: null,
        dataUrl: "data:image/jpeg;base64," + b64(comp.jpeg)
      };
      renderAskAttachmentBar();
      $("#chat-input").focus();
      toast("✓ تم إرفاق الصورة — اسأل دكتورك عنها");
    } catch {
      toast("تعذّر قراءة الصورة المرفقة", "warn");
    }
  }
  $("#ask-img-input").onchange = e => {
    const f = e.target.files?.[0];
    if (f) attachImageFileToAsk(f);
    e.target.value = "";
  };
  $("#chat-input").addEventListener("paste", e => {
    const items = e.clipboardData?.items || [];
    for (const it of items) {
      if (it.type.startsWith("image/")) {
        e.preventDefault();
        attachImageFileToAsk(it.getAsFile());
        break;
      }
    }
  });

  // Auto-resize multi-line textarea
  function resizeAskInput() {
    const ta = $("#chat-input");
    ta.style.height = "auto";
    ta.style.height = Math.min(150, Math.max(42, ta.scrollHeight)) + "px";
  }
  $("#chat-input").addEventListener("input", resizeAskInput);

  // Seamless Bridge from Master Class -> Ask Me!
  async function jumpToAskAboutConcept(concept, slideNum = 1) {
    if (!requireApiAccess()) return;
    ctx.leaveAll();
    ctx.showView("view-ask");
    await openOrRestoreAskChat();
    if (window.innerWidth > 860) await openAskSlideViewer(slideNum);
    ASK_ATTACHMENT = await buildSlideAttachment(slideNum);
    renderAskAttachmentBar();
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
    if (ASK_PDF_DOC) { try { await ASK_PDF_DOC.destroy(); } catch {} ASK_PDF_DOC = null; }
    ASK_CUR_SLIDE = 1;
    ASK_ATTACHMENT = null;
    renderAskAttachmentBar();

    $("#ask-doc-title").textContent = `دكتور MIA · ${(appState.picked.title || appState.picked.name || "").slice(0, 38)}`;
    // Instant 0-ms open — NEVER freeze the user waiting for full-lecture Vision OCR!
    ensureFastAskContext();
    $("#ask-status").textContent = `قاري الـ ${CHAT_SLIDES_CACHE.length} سلايد · اضغط على أي مصطلح لسماع نطقه 🔊`;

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
      $("#ask-welcome-h").textContent = `أهلاً يا دكتور! تحب نبدأ منين في «${(appState.picked.title || appState.picked.name).slice(0, 40)}»؟`;
    }
    if (!$("#ask-slide-pane").hidden) await renderAskSlideViewerContent(1);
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
      el("span", { class: "ask-user-tag", text: "🧑‍⚕️ سؤالك" })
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
      el("span", { text: "🩺 د. ميا — الشرح المبسّط" }),
      el("small", { text: "اضغط على أي مصطلح إنجليزي لسماع نطقه 🔊" })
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
    if (VOICE_RECORDING) stopVoiceRecording(false);
    if (CHAT_BUSY) {
      // Clicking Stop button while streaming cancels gracefully!
      appState.toolAbort?.abort();
      return;
    }
    if (!requireApiAccess()) return;
    const inp = $("#chat-input"), txt = inp.value.trim();
    if (!txt && !ASK_ATTACHMENT) return;
    const displayTxt = txt || `اشرحلي المرفق (${ASK_ATTACHMENT.label}) ببساطة.`;

    if (appState.picked) ensureFastAskContext();

    let att = ASK_ATTACHMENT;
    ASK_ATTACHMENT = null;
    renderAskAttachmentBar();
    inp.value = "";
    resizeAskInput();

    CHAT_BUSY = true;
    const sendBtn = $("#send-btn");
    sendBtn.textContent = "⏹️ إيقاف";
    sendBtn.classList.add("stop-mode");
    appState.toolAbort = new AbortController();

    // QUALITY UPGRADE FOR ASK ME: If student asks about a specific slide with a diagram OR mentions a figure/arrow, auto-attach that slide's image so Dr. MIA literally SEES it!
    if (!att && appState.picked) {
      const slideRefM = displayTxt.match(/(?:سلايد|صفحة|صفحه|slide|p\.?)\s*(\d{1,3})/i);
      const wantsVisual = /رسم|صور|سهم|شكل|بيان|مخطط|diagram|figure|image|label/i.test(displayTxt);
      const refNum = slideRefM ? Number(slideRefM[1]) : (wantsVisual ? (getAskLastFocusSlide() || 1) : 0);
      if (refNum >= 1 && refNum <= (appState.picked.pages || 1)) {
        const refSlide = CHAT_SLIDES_CACHE.find(s => s.n === refNum);
        if (refSlide?.hasDiagram || wantsVisual || !(refSlide?.text || "").trim()) {
          att = await buildSlideAttachment(refNum);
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

    const botUi = appendBotBubble("دكتورك بيكتبلك…", false);
    $("#ask-status").textContent = "⚡ د. ميا بيكتب الرد دلوقتي…";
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
      $("#ask-status").textContent = "✓ جاهز لسؤالك الجاي · اضغط على أي مصطلح لسماع نطقه 🔊";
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
      sendBtn.textContent = "إرسال ↵";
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

  // ==================== CONTINUOUS VOICE STUDIO (NO 2s CUTOFF, NO AUTO-SEND!) ====================
  function updateVoiceTimerUI() {
    if (!VOICE_RECORDING) return;
    const sec = Math.max(0, Math.floor((Date.now() - VOICE_START_TS) / 1000));
    const mm = String(Math.floor(sec / 60)).padStart(2, "0");
    const ss = String(sec % 60).padStart(2, "0");
    if ($("#ask-voice-timer")) $("#ask-voice-timer").textContent = `${mm}:${ss}`;
  }

  function stopVoiceRecording(clearInput = false) {
    VOICE_RECORDING = false;
    if (VOICE_TIMER_ID) { clearInterval(VOICE_TIMER_ID); VOICE_TIMER_ID = null; }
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
    if (!CHAT_BUSY && $("#ask-status")) {
      $("#ask-status").textContent = "✓ قاري المحاضرة بالكامل · راجع كلامك أو اضغط إرسال";
    }
  }

  function startContinuousVoiceRecording() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      toast("متصفحك لا يدعم الإملاء الصوتي — افتح الصفحة بـ Chrome أو Edge أو Safari", "warn");
      return;
    }
    if (VOICE_RECORDING) {
      stopVoiceRecording(false);
      toast("✓ تم إيقاف الميكروفون — راجع سؤالك أو اضغط إرسال");
      return;
    }

    const inp = $("#chat-input");
    VOICE_ACCUM_TEXT = inp.value.trim() ? inp.value.trim() + " " : "";
    VOICE_RECORDING = true;
    VOICE_START_TS = Date.now();
    $("#mic-btn").classList.add("rec-active");
    $("#ask-composer-box").classList.add("is-recording");
    $("#ask-voice-bar").hidden = false;
    updateVoiceTimerUI();
    VOICE_TIMER_ID = setInterval(updateVoiceTimerUI, 500);
    $("#ask-status").textContent = "🎙️ الميكروفون شغال بشكل مستمر.. اتكلم براحتك وخد نفسك عادي";

    const spawnRecognizer = () => {
      if (!VOICE_RECORDING) return;
      const rec = new SR();
      recognition = rec;
      rec.lang = "ar-EG";
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      let sessionFinals = "";
      rec.onresult = e => {
        if (!VOICE_RECORDING) return;
        let newlyFinal = "", interim = "";
        for (let i = 0; i < e.results.length; i++) {
          const piece = e.results[i][0]?.transcript || "";
          if (e.results[i].isFinal) newlyFinal += piece + " ";
          else interim += piece;
        }
        sessionFinals = newlyFinal;
        inp.value = (VOICE_ACCUM_TEXT + sessionFinals + interim).replace(/\s+/g, " ").trimStart();
        resizeAskInput();
        inp.scrollTop = inp.scrollHeight;
      };

      rec.onerror = ev => {
        if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
          stopVoiceRecording(false);
          toast("يرجى السماح بصلاحية الميكروفون من المتصفح 🎤", "warn");
        }
        // Ignore 'no-speech' silence timeouts — onend will seamlessly keep listening!
      };

      rec.onend = () => {
        if (!VOICE_RECORDING) return;
        // Preserve everything finalized in this segment and seamlessly restart so pauses NEVER cut off the student!
        if (sessionFinals.trim()) {
          VOICE_ACCUM_TEXT = (VOICE_ACCUM_TEXT + " " + sessionFinals).replace(/\s+/g, " ").trim() + " ";
          sessionFinals = "";
        }
        setTimeout(() => {
          if (VOICE_RECORDING) {
            try { spawnRecognizer(); } catch { stopVoiceRecording(false); }
          }
        }, 120);
      };

      try {
        rec.start();
      } catch {
        stopVoiceRecording(false);
      }
    };

    spawnRecognizer();
  }

  $("#mic-btn").onclick = startContinuousVoiceRecording;
  $("#ask-voice-done").onclick = () => {
    stopVoiceRecording(false);
    toast("✓ خلصنا تسجيل — تقدر تعدل السؤال أو تدوس إرسال");
  };
  $("#ask-voice-send").onclick = () => {
    stopVoiceRecording(false);
    sendChat();
  };
  $("#ask-voice-cancel").onclick = () => {
    stopVoiceRecording(true);
    toast("تم إلغاء التسجيل الصوتي");
  };

  // ==================== 16. CLEAN CENTERED CONTEXTUAL "ASK DR. MIA" MODAL (TRANSLATE ME / MASTER CLASS / ZATOUNA) ====================
  let IASK_SLIDE = 1, IASK_BUSY = false, iaskAbort = null, iaskRec = null, IASK_CONTEXT_SNIPPET = "";

  function closeInlineAskDrawer() {
    $("#inline-ask-drawer").hidden = true;
    if (iaskRec) { try { iaskRec.onend = null; iaskRec.stop(); } catch {} iaskRec = null; }
    $("#iask-mic-btn")?.classList.remove("rec-active");
    // Restore floating pill ONLY when active view is in its "studio" stage!
    const activeEl = ["#job", "#view-mc", "#view-zt"].map(sel => $(sel)).find(el => el && !el.hidden);
    const inEligibleStudio = Boolean(activeEl && activeEl.dataset.activeStage === "studio");
    if ($("#fab-inline-ask") && appState.picked && inEligibleStudio) $("#fab-inline-ask").hidden = false;
  }

  async function syncInlineAskSlideUI(slideNum) {
    if (!appState.picked) return;
    const total = appState.picked.pages || 1;
    IASK_SLIDE = Math.max(1, Math.min(total, Number(slideNum) || 1));
    setAskLastFocusSlide(IASK_SLIDE);

    const sel = $("#iask-slide-select");
    if (sel.options.length !== total) {
      sel.innerHTML = "";
      for (let i = 1; i <= total; i++) {
        sel.append(el("option", { value: String(i), text: `Slide ${i} / ${total}` }));
      }
    }
    sel.value = String(IASK_SLIDE);

    if (!$("#iask-thumb-wrap").hidden && appState.picked.job) {
      const doc = await ensureAskPdfDoc();
      const u = await getSlideImageUrl(appState.picked.job.id, IASK_SLIDE, doc);
      if (u) $("#iask-thumb-img").src = u;
    }
  }

  async function openInlineAskDrawer({ slideNum = 1, conceptTitle = "", contextSnippet = "", prefill = "", autoSend = false } = {}) {
    if (!appState.picked) { toast("ارفع المحاضرة الأول", "warn"); return; }
    if (!requireApiAccess()) return;

    IASK_CONTEXT_SNIPPET = String(contextSnippet || "").trim();
    const drawer = $("#inline-ask-drawer");
    drawer.hidden = false;
    if ($("#fab-inline-ask")) $("#fab-inline-ask").hidden = true;

    // Instant 0-ms slide context — NEVER stalls waiting for full-lecture OCR!
    ensureFastAskContext();
    await syncInlineAskSlideUI(slideNum);

    $("#iask-status").textContent = conceptTitle
      ? `📌 ${conceptTitle.slice(0, 42)} · اضغط على أي مصطلح لنطقه 🔊`
      : `مرتبط بـ Slide ${IASK_SLIDE} · اضغط على أي مصطلح لسماع نطقه 🔊`;

    const msgBox = $("#iask-messages");
    if (!IASK_BUSY) {
      msgBox.innerHTML = "";
      const sourceHist = CHAT_HISTORY.length ? CHAT_HISTORY : (appState.picked.job?.chatHistory || []);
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
        msgBox.append(el("div", { class: "mc-card", style: "background:#F0F9FF;border-color:#BAE6FD;font-size:13.5px;line-height:1.65;color:#0C4A6E;" },
          el("b", { style: "display:block;margin-bottom:3px;", text: `👋 أنا معاك هنا جوه سلايد ${IASK_SLIDE}!` }),
          el("span", { text: "اسألني في أي كلمة أو رسمة واقفة معاك وهبسطهالك فوراً بالمصري من غير ما تخرج من مكانك." })
        ));
      }
    }
    msgBox.scrollTop = msgBox.scrollHeight;

    if (prefill) {
      $("#iask-input").value = prefill;
    }
    if (autoSend && prefill && !IASK_BUSY) {
      sendInlineAsk();
    } else {
      $("#iask-input").focus();
    }
  }

  async function sendInlineAsk() {
    if (IASK_BUSY) { iaskAbort?.abort(); return; }
    if (!requireApiAccess() || !appState.picked) return;
    const inp = $("#iask-input"), rawQ = inp.value.trim();
    if (!rawQ) return;
    inp.value = "";

    ensureFastAskContext();

    IASK_BUSY = true;
    const btn = $("#iask-send-btn");
    btn.textContent = "⏹️ إيقاف";
    btn.classList.add("stop-mode");
    iaskAbort = new AbortController();

    const msgBox = $("#iask-messages");
    const displayTxt = `[Slide ${IASK_SLIDE}] ${rawQ}`;
    msgBox.append(el("div", { class: "ask-msg-row user" },
      el("div", { class: "ask-bubble-user", style: "font-size:14px;padding:9px 13px;", text: displayTxt })
    ));

    // Attach exact slide text + clicked point context (and slide image ONLY if asking about diagram or text is empty!)
    const slObj = CHAT_SLIDES_CACHE.find(s => s.n === IASK_SLIDE);
    const snippetBlock = IASK_CONTEXT_SNIPPET ? `\n\n[الجملة التي يطلب الطالب تبسيطها الآن]:\n${IASK_CONTEXT_SNIPPET}` : "";
    IASK_CONTEXT_SNIPPET = "";
    const slideSupp = slObj?.text ? `\n\n[النص الكامل لـ Slide ${IASK_SLIDE}]:\n${cleanSlideTextForPrompt(slObj.text)}` : "";
    let apiContent = displayTxt + snippetBlock + slideSupp;
    if (/رسم|صور|سهم|شكل|diagram|figure/i.test(rawQ) || !(slObj?.text || "").trim()) {
      const att = await buildSlideAttachment(IASK_SLIDE);
      if (att?.dataUrl) {
        apiContent = [
          { type: "text", text: displayTxt + snippetBlock + slideSupp },
          { type: "image_url", image_url: { url: att.dataUrl } }
        ];
      }
    }

    CHAT_HISTORY.push({ role: "user", content: apiContent, display: displayTxt });
    if (CHAT_HISTORY.length > 34) CHAT_HISTORY = CHAT_HISTORY.slice(-34);

    const botMd = el("div", { class: "md", html: renderAskMarkdown("دكتورك بيبسّطهالك دلوقتي…", true) });
    const botMeta = el("div", { class: "ask-bot-tools", hidden: true });
    const botCard = el("div", { class: "ask-bubble-bot", style: "font-size:14.5px;padding:12px 15px;" }, botMd, botMeta);
    msgBox.append(el("div", { class: "ask-msg-row bot" }, botCard));
    msgBox.scrollTop = msgBox.scrollHeight;

    let latestTxt = "";
    try {
      const recentSlice = CHAT_HISTORY.slice(-6);
      const apiHistory = recentSlice.map((m, idx) => {
        const isLatestPair = idx >= recentSlice.length - 2;
        if (m.role === "user" && !isLatestPair) {
          return { role: "user", content: m.display || (typeof m.content === "string" ? m.content.slice(0, 350) : "") };
        }
        return { role: m.role, content: m.content };
      });

      const res = await streamAskOR({ settings: ctx.getSettings(),
        systemText: CHAT_BASE_SYSTEM + "\n(ملاحظة للنافذة السريعة: رد بتبسيط عميق وواضح في سطور مركّزة بدون سطر FOLLOWUPS.)",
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
      botMeta.append(el("span", {
        class: "cost-inline-pill dev-only dev-inline", style: "font-size:11px;padding:2px 8px;",
        text: `💰 ${fmtUsd(res.usd)} (~${fmtEgpHint(res.usd)})`
      }));
      botMeta.hidden = false;

      const metaObj = { usd: res.usd, model: res.model, tokens: res.tokens };
      CHAT_HISTORY.push({ role: "assistant", content: res.text, meta: metaObj });
      if (appState.picked?.job) {
        appState.picked.job.chatHistory = CHAT_HISTORY.map(m => ({
          role: m.role,
          content: typeof m.content === "string" ? (m.display || m.content) : (m.display || ""),
          display: m.display,
          meta: m.meta || null
        }));
        await store.saveJob(appState.picked.job, true);
      }
      $("#iask-status").textContent = `✓ Slide ${IASK_SLIDE} · اضغط على أي مصطلح لسماع نطقه 🔊`;
    } catch (e) {
      if (e.name === "AbortError") {
        botMd.innerHTML = renderAskMarkdown(latestTxt || "(تم الإيقاف)", false);
      } else {
        botMd.innerHTML = `<div style="color:#B91C1C;font-weight:700;">❌ ${escapeHtml(e.message || "تعذّر الاتصال بالدكتور")}</div>`;
      }
    } finally {
      IASK_BUSY = false;
      btn.textContent = "إرسال";
      btn.classList.remove("stop-mode");
      iaskAbort = null;
    }
  }

  // Click delegation inside #iask-messages for [🔊 med-term] pronunciation & [Slide N] switches
  $("#iask-messages").addEventListener("click", e => {
    const termCode = e.target.closest("code.med-term");
    if (termCode) { speakEn(termCode.dataset.speak || termCode.textContent, e); return; }
    const sBtn = e.target.closest(".slide-cite-btn");
    if (sBtn?.dataset.slide) {
      $("#iask-thumb-wrap").hidden = false;
      syncInlineAskSlideUI(Number(sBtn.dataset.slide));
    }
  });

  // Backdrop click or Escape closes the centered modal cleanly!
  $("#inline-ask-drawer").addEventListener("click", e => {
    if (e.target.id === "inline-ask-drawer") closeInlineAskDrawer();
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && !$("#inline-ask-drawer").hidden) closeInlineAskDrawer();
  });

  $("#fab-inline-ask").onclick = () => {
    const drawer = $("#inline-ask-drawer");
    if (!drawer.hidden) { closeInlineAskDrawer(); return; }
    openInlineAskDrawer({ slideNum: IASK_SLIDE || appState.range.from || 1 });
  };
  $("#iask-close").onclick = closeInlineAskDrawer;
  $("#iask-open-full").onclick = async () => {
    closeInlineAskDrawer();
    ctx.leaveAll();
    ctx.showView("view-ask");
    await openOrRestoreAskChat();
    await openAskSlideViewer(IASK_SLIDE);
  };
  $("#iask-slide-select").onchange = e => syncInlineAskSlideUI(Number(e.target.value));
  $("#iask-toggle-thumb").onclick = async () => {
    const w = $("#iask-thumb-wrap");
    w.hidden = !w.hidden;
    if (!w.hidden) await syncInlineAskSlideUI(IASK_SLIDE);
  };
  for (const qc of document.querySelectorAll(".iask-qchip")) {
    qc.onclick = () => {
      if (!IASK_BUSY) {
        $("#iask-input").value = qc.dataset.iq;
        sendInlineAsk();
      }
    };
  }
  $("#iask-send-btn").onclick = sendInlineAsk;
  $("#iask-input").onkeydown = e => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendInlineAsk(); }
  };
  $("#iask-mic-btn").onclick = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { toast("استخدم Chrome أو Edge للإملاء الصوتي", "warn"); return; }
    if (iaskRec) {
      try { iaskRec.onend = null; iaskRec.stop(); } catch {}
      iaskRec = null;
      $("#iask-mic-btn").classList.remove("rec-active");
      toast("✓ تم إيقاف الميكروفون — راجع سؤالك واضغط إرسال");
      return;
    }
    const inp = $("#iask-input");
    let baseTxt = inp.value.trim() ? inp.value.trim() + " " : "";
    let active = true;
    $("#iask-mic-btn").classList.add("rec-active");
    $("#iask-status").textContent = "🎙️ اتكلم براحتك.. اضغط 🎤 للإيقاف أو إرسال";

    const startSub = () => {
      if (!active) return;
      const r = new SR();
      iaskRec = r;
      r.lang = "ar-EG"; r.continuous = true; r.interimResults = true;
      let segFin = "";
      r.onresult = ev => {
        let nf = "", inter = "";
        for (let i = 0; i < ev.results.length; i++) {
          const t = ev.results[i][0]?.transcript || "";
          if (ev.results[i].isFinal) nf += t + " "; else inter += t;
        }
        segFin = nf;
        inp.value = (baseTxt + segFin + inter).replace(/\s+/g, " ").trimStart();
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

  async function resetForLecture(savedHistory = []) {
    CHAT_HISTORY = Array.isArray(savedHistory) ? savedHistory.slice() : [];
    CHAT_SLIDES_CACHE = [];
    CHAT_BASE_SYSTEM = "";
    CHAT_CACHE_JOB_ID = "";
    if (ASK_PDF_DOC) { try { await ASK_PDF_DOC.destroy(); } catch {} ASK_PDF_DOC = null; }
    if ($("#iask-messages")) $("#iask-messages").innerHTML = "";
    if ($("#inline-ask-drawer")) $("#inline-ask-drawer").hidden = true;
  }
  function invalidateSlideCache() { CHAT_CACHE_JOB_ID = ""; }

  return {
    openOrRestoreAskChat,
    openInlineAskDrawer,
    closeInlineAskDrawer,
    jumpToAskAboutConcept,
    resetForLecture,
    invalidateSlideCache
  };
}
