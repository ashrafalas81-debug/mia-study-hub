// ==================== APP: SETTINGS, API KEYS, MODEL LANES & COST LEDGER MODAL ====================
import { $, DEFAULT_PROXY_URL, DEFAULT_KEYS, DEFAULT_SETTINGS, safeLS, safeSS, toast } from "../core/dom-utils.js";
import { confirmModal } from "../core/confirm-modal.js";
import { KEY_STORE, hasApiAccess, ensureLiveModels, resetLiveModels, PROVIDERS } from "../core/ai-client.js";
import { resetCostLedger, renderCostModalContent } from "../core/cost-ledger.js";

export function loadKeys() {
  $("#remember-keys").checked = safeLS.get("mia-remember") !== "0";
  $("#proxy-url").value = KEY_STORE().get("mia-proxy-url") || DEFAULT_PROXY_URL;
  $("#key-openrouter").value = KEY_STORE().get("mia-key-openrouter") || DEFAULT_KEYS.openrouter;
}

export function saveKeys() {
  const rem = $("#remember-keys").checked;
  safeLS.set("mia-remember", rem ? "1" : "0");
  const kVal = $("#key-openrouter").value.trim();
  const pVal = $("#proxy-url").value.trim();
  safeLS.del("mia-key-openrouter");
  safeSS.del("mia-key-openrouter");
  safeLS.del("mia-proxy-url");
  safeSS.del("mia-proxy-url");
  if (kVal) (rem ? safeLS : safeSS).set("mia-key-openrouter", kVal);
  if (pVal) (rem ? safeLS : safeSS).set("mia-proxy-url", pVal);
}

export function getSettings() {
  const s = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  const mChat = $("#m-chat").value.trim() || safeLS.get("mia-v18-or-chat");
  const mVis = $("#m-vision").value.trim() || safeLS.get("mia-v18-or-vision");
  const mBack = $("#m-backup").value.trim() || safeLS.get("mia-v18-or-backup");
  if (mChat) s.lanes[0].model = mChat;
  if (mVis) s.lanes[1].model = mVis;
  if (mBack) s.lanes[2].model = mBack;
  return s;
}

export function loadAdv() {
  const staleRx = /^(google\/gemini-2\.|openai\/gpt-4|anthropic\/claude-)/i;
  const upgradeSlot = (lsKey, fallback) => {
    let val = safeLS.get(lsKey) || "";
    if (!val || staleRx.test(val)) {
      val = fallback;
      safeLS.set(lsKey, val);
    }
    return val;
  };
  $("#m-chat").value = upgradeSlot("mia-v18-or-chat", DEFAULT_SETTINGS.lanes[0].model);
  $("#m-vision").value = upgradeSlot("mia-v18-or-vision", DEFAULT_SETTINGS.lanes[1].model);
  $("#m-backup").value = upgradeSlot("mia-v18-or-backup", DEFAULT_SETTINGS.lanes[2].model);
}

async function refreshOpenRouterKeyInfoUI() {
  const infoEl = $("#cost-key-info");
  if (!infoEl) return;
  if (!hasApiAccess()) {
    infoEl.textContent = "لم يتم إدخال مفتاح بعد في الإعدادات ⚙️";
    return;
  }
  infoEl.textContent = "جاري قراءة الرصيد من OpenRouter…";
  try {
    const kd = await PROVIDERS.openrouter.fetchKeyBalance();
    if (!kd) {
      infoEl.textContent = "متصل عبر السيرفر الوسيط الآمن (Proxy)";
      return;
    }
    const used = Number(kd.usage || 0).toFixed(4);
    const rem = kd.limit_remaining != null
      ? `$${Number(kd.limit_remaining).toFixed(4)}`
      : "غير محدود (مرتبط برصيد الحساب)";
    infoEl.innerHTML = `إجمالي المسحوب على هذا المفتاح: <b style="color:var(--navy);direction:ltr;display:inline-block;">$${used}</b> · المتبقي في حد المفتاح: <b style="color:var(--ok);direction:ltr;display:inline-block;">${rem}</b>`;
  } catch (e) {
    infoEl.textContent = "تعذّر قراءة الرصيد: " + (e.message || "");
  }
}

export function initSettingsUI() {
  $("#m-chat").onchange = () => safeLS.set("mia-v18-or-chat", $("#m-chat").value.trim());
  $("#m-vision").onchange = () => safeLS.set("mia-v18-or-vision", $("#m-vision").value.trim());
  $("#m-backup").onchange = () => safeLS.set("mia-v18-or-backup", $("#m-backup").value.trim());
  $("#proxy-url").oninput = () => { saveKeys(); resetLiveModels(); };

  $("#reset-adv").onclick = async () => {
    ["mia-v18-or-chat", "mia-v18-or-backup", "mia-v18-or-vision"].forEach(k => safeLS.del(k));
    resetLiveModels();
    loadAdv();
    if (hasApiAccess()) {
      await ensureLiveModels(true);
      toast("✓ تم ضبط أحدث الموديلات تلقائياً");
    }
  };

  $("#remember-keys").onchange = saveKeys;
  $("#btn-settings").onclick = () => { $("#settings-panel").hidden = !$("#settings-panel").hidden; };
  $("#close-settings").onclick = () => { $("#settings-panel").hidden = true; };

  for (const row of document.querySelectorAll(".key-row")) {
    const inp = row.querySelector("input");
    const st = row.querySelector(".status");
    row.querySelector(".eye").onclick = e => {
      const show = inp.type === "password";
      inp.type = show ? "text" : "password";
      e.target.textContent = show ? "إخفاء" : "إظهار";
    };
    inp.oninput = () => { st.textContent = ""; saveKeys(); resetLiveModels(); };
    row.querySelector(".test-key").onclick = async e => {
      saveKeys();
      if (!hasApiAccess()) {
        st.textContent = "اكتب رابط الـ Proxy أو المفتاح الأول";
        st.className = "status bad";
        return;
      }
      e.target.disabled = true;
      st.textContent = "بنختبر المفتاح والرصيد فعلياً…";
      st.className = "status";
      try {
        const res = await PROVIDERS.openrouter.check();
        const kd = res?.keyData;
        const usageInfo = kd
          ? ` · مسحوب من المفتاح: $${Number(kd.usage || 0).toFixed(4)}` +
            (kd.limit_remaining != null ? ` · متبقي: $${Number(kd.limit_remaining).toFixed(4)}` : " · بدون حد أقصى")
          : "";
        st.textContent = `✓ متصل وشغال فعلياً (${(res?.models?.chat || "gemini-3.8-flash").split("/").pop()})${usageInfo}`;
        st.className = "status ok";
      } catch (err) {
        st.textContent = `❌ ${err.message || "فشل الاتصال"}`;
        st.className = "status bad";
      } finally {
        e.target.disabled = false;
      }
    };
  }

  $("#btn-cost-ledger").onclick = () => {
    renderCostModalContent();
    $("#cost-modal").hidden = false;
    refreshOpenRouterKeyInfoUI();
  };
  $("#cost-close").onclick = () => { $("#cost-modal").hidden = true; };
  $("#cost-modal").onclick = e => { if (e.target.id === "cost-modal") $("#cost-modal").hidden = true; };
  $("#cost-refresh-key").onclick = refreshOpenRouterKeyInfoUI;
  $("#cost-reset-btn").onclick = async () => {
    if (!(await confirmModal({ title: "تصفير عداد الجلسة", message: "تصفر عداد تكلفة الجلسة الحالية على جهازك؟", confirmText: "تصفير", danger: true }))) return;
    resetCostLedger();
    toast("✓ تم تصفير عداد الجلسة");
  };
}
