// ==================== CORE: PROXY-AWARE OPENROUTER AI CLIENT & FALLBACK ENGINE ====================
import { $, safeLS, safeSS, toast, b64, DEFAULT_PROXY_URL } from "./dom-utils.js";
import { recordUsageCost, getActiveCostCategory } from "./cost-ledger.js";

export const KEY_STORE = () => (safeLS.get("mia-remember") === "0" ? safeSS : safeLS);

export function getProxyUrl() {
  const manual = ($("#proxy-url")?.value || KEY_STORE().get("mia-proxy-url") || DEFAULT_PROXY_URL || "").trim();
  if (manual) return manual.replace(/\/+$/, "");
  // Auto-use built-in same-origin server proxy ("/api") on HTTPS deployments AND local/LAN dev servers
  // so stale revoked keys left in localStorage NEVER break the live server proxy!
  const proto = typeof location !== "undefined" ? location.protocol : "";
  const host = typeof location !== "undefined" ? location.hostname : "";
  const isLocalServer = proto === "http:" && (host === "localhost" || host === "127.0.0.1" || host.startsWith("192.168.") || host.startsWith("10."));
  const isRemoteHttps = proto === "https:" && Boolean(host) && !host.endsWith(".github.io");
  if (isRemoteHttps || isLocalServer) return "/api";
  return "";
}

export function getKeys() {
  // Strip any invisible RTL/LTR directional marks or whitespace pasted on Arabic Windows, with storage fallback!
  const domVal = ($("#key-openrouter")?.value || "").replace(/[^\x21-\x7E]/g, "");
  const storedVal = (KEY_STORE().get("mia-key-openrouter") || safeLS.get("mia-key-openrouter") || "").replace(/[^\x21-\x7E]/g, "");
  return { openrouter: domVal || storedVal };
}

export function hasApiAccess() {
  return Boolean(getProxyUrl() || getKeys().openrouter);
}

export function requireApiAccess() {
  if (hasApiAccess()) return true;
  if ($("#settings-panel")) {
    $("#settings-panel").hidden = false;
    $("#settings-panel").scrollIntoView({ behavior: "smooth" });
  }
  setTimeout(() => $("#key-openrouter")?.focus(), 200);
  toast("⚙️ اضبط رابط الـ Proxy أو مفتاح OpenRouter في الإعدادات الأول", "warn", 4500);
  return false;
}

export function apiUrl(path) {
  const p = getProxyUrl();
  return p ? (p + path) : ("https://openrouter.ai/api/v1" + path);
}

export function buildAuthHeaders(extra = {}) {
  const h = { ...extra };
  if (!getProxyUrl()) {
    const k = getKeys().openrouter;
    if (k) h.Authorization = "Bearer " + k;
    h["HTTP-Referer"] = "https://mia-study.app";
    h["X-Title"] = "MIA Study Pro";
  }
  return h;
}

export class ProviderError extends Error {
  constructor(code, message, { status, retryAfter, provider, rawReason } = {}) {
    super(message);
    this.code = code;
    this.status = status;
    this.retryAfter = retryAfter;
    this.provider = provider;
    this.rawReason = rawReason;
  }
}

export const ERROR_TEXT = {
  invalid_key: "تعذّر التحقق من اتصال السيرفر حالياً — أعد المحاولة بعد قليل.",
  no_credit: "خدمة الذكاء الاصطناعي وصلت للحد المؤقت — حاول مرة تانية لاحقاً.",
  rate_limit: "ضغط طلبات مؤقت — بنحول لموديل بديل تلقائياً.",
  quota: "تم الوصول للحد اليومي مؤقتاً — حاول مرة أخرى لاحقاً.",
  network: "الاتصال بالإنترنت اتقطع أو ضعيف.",
  timeout: "الاستجابة اتأخرت — بنعيد المحاولة تلقائياً.",
  bad_output: "الرد ناقص — بنعيد المحاولة.",
  model: "الموديل المختار غير متاح حالياً — بنحول لموديل بديل تلقائياً.",
  aborted: "تم الإيقاف.",
  server: "مشكلة مؤقتة في السيرفر — بنحوّل تلقائياً."
};

export function extractUpstreamReason(bodyText) {
  try {
    const j = JSON.parse(bodyText);
    const msg = j?.error?.message || j?.message || "";
    const raw = j?.error?.metadata?.raw || "";
    return [msg, typeof raw === "string" ? raw.slice(0, 120) : ""].filter(Boolean).join(" — ").slice(0, 180);
  } catch {
    return String(bodyText || "").slice(0, 140);
  }
}

export function classify(status, bodyText) {
  const t = (bodyText || "").toLowerCase();
  if (status === 402 || /insufficient|credits|afford|key limit|limit exceeded|more credits|balance/.test(t)) return "no_credit";
  if (status === 401) return "invalid_key";
  if (status === 429) return "rate_limit";
  if (status === 404 || (status === 400 && /is not found|unknown model|invalid model|not a valid model|no endpoints/.test(t))) return "model";
  if (status === 403) {
    if (/invalid api key|no auth|cookie not found|user not found|revoked|disabled key/.test(t)) return "invalid_key";
    return "model";
  }
  return "server";
}

export async function httpJson(url, init, { signal, timeoutMs = 45000, provider }) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(new ProviderError("timeout", ERROR_TEXT.timeout)), timeoutMs);
  const onAbort = () => ctl.abort(signal.reason);
  if (signal) {
    if (signal.aborted) ctl.abort(signal.reason);
    else signal.addEventListener("abort", onAbort, { once: true });
  }
  let res, text;
  try {
    res = await fetch(url, { ...init, signal: ctl.signal });
    text = await res.text();
  } catch (e) {
    if (signal?.aborted) throw new ProviderError("aborted", ERROR_TEXT.aborted, { provider });
    if (ctl.signal.aborted) throw new ProviderError("timeout", ERROR_TEXT.timeout, { provider });
    throw new ProviderError("network", ERROR_TEXT.network, { provider });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
  if (!res.ok) {
    const code = classify(res.status, text);
    const rawReason = extractUpstreamReason(text);
    const ra = Number(res.headers.get("retry-after")) || undefined;
    const isAdmin = typeof document !== "undefined" && document.body?.classList?.contains("admin-mode");
    console.warn("[MIA API]", code, res.status, rawReason);
    const fullMsg = (isAdmin && rawReason) ? `${ERROR_TEXT[code]} (${rawReason})` : ERROR_TEXT[code];
    const err = new ProviderError(code, fullMsg, { status: res.status, retryAfter: ra, provider, rawReason });
    err.detail = text.slice(0, 220);
    throw err;
  }
  try { return JSON.parse(text); } catch { throw new ProviderError("bad_output", ERROR_TEXT.bad_output, { provider }); }
}

export function parseJsonLoose(text) {
  if (!text) throw new ProviderError("bad_output", ERROR_TEXT.bad_output);
  let t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  try { return JSON.parse(t); } catch {}
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch {} }
  throw new ProviderError("bad_output", ERROR_TEXT.bad_output);
}

const NO_JSON_FMT = new Set();
let LIVE_MODELS = null;

export function resetLiveModels() {
  LIVE_MODELS = null;
}

export async function ensureLiveModels(force = false) {
  if (LIVE_MODELS && !force) return LIVE_MODELS;
  if (!hasApiAccess()) return null;
  try {
    const j = await httpJson(apiUrl("/models"), {
      headers: buildAuthHeaders()
    }, { timeoutMs: 12000, provider: "openrouter" });
    const list = j.data || [];
    if (!list.length) throw new Error("empty");
    const ids = list.map(m => m.id).filter(id => !/:(free|batch)$/i.test(id) && !/-image(-preview)?$/i.test(id));
    const idSet = new Set(ids);
    const visIds = list
      .filter(m => (m.architecture?.input_modalities || []).includes("image"))
      .map(m => m.id)
      .filter(id => !/:(free|batch)$/i.test(id) && !/-image(-preview)?$/i.test(id));

    const pick = (pool, patterns, fallback) => {
      for (const p of patterns) {
        const matches = pool.filter(id => p.test(id)).sort().reverse();
        if (matches.length) return matches[0];
      }
      return pool[0] || fallback;
    };

    const chat = pick(visIds, [
      /^google\/gemini-3\.8-flash$/i,
      /^google\/gemini-4-hydrogen$/i,
      /^google\/gemini-3\.\d+-flash$/i,
      /^google\/gemini-3\.5-flash-lite$/i
    ], "google/gemini-3.8-flash");

    const vision = pick(visIds.filter(id => id !== chat), [
      /^google\/gemini-3\.5-flash-lite$/i,
      /^google\/gemini-3\.7-flash$/i,
      /^google\/gemini-4-hydrogen$/i
    ], "google/gemini-3.5-flash-lite");

    const backup = pick(ids.filter(id => id !== chat && id !== vision), [
      /^google\/gemini-4-hydrogen$/i,
      /^google\/gemini-4-helium$/i,
      /^google\/gemini-helium$/i,
      /^google\/gemini-4-neon$/i,
      /^google\/gemini-3\.7-flash$/i
    ], "google/gemini-4-hydrogen");

    LIVE_MODELS = { idSet, chat, backup, vision };
    const setIfInvalid = (inputId, lsKey, liveVal) => {
      const cur = $(inputId)?.value.trim();
      if (!cur || !idSet.has(cur) || force) {
        if ($(inputId)) $(inputId).value = liveVal;
        safeLS.set(lsKey, liveVal);
      }
    };
    setIfInvalid("#m-chat", "mia-v18-or-chat", chat);
    setIfInvalid("#m-vision", "mia-v18-or-vision", vision);
    setIfInvalid("#m-backup", "mia-v18-or-backup", backup);
    return LIVE_MODELS;
  } catch {
    return null;
  }
}

export const PROVIDERS = {
  openrouter: {
    id: "openrouter", label: "OpenRouter",
    async fetchKeyBalance() {
      const authRes = await httpJson(apiUrl("/auth/key"), {
        headers: buildAuthHeaders()
      }, { timeoutMs: 12000, provider: "openrouter" });
      return authRes?.data || null;
    },
    async check() {
      const keyData = await this.fetchKeyBalance();
      if (keyData && keyData.limit !== null && keyData.limit_remaining !== null && Number(keyData.limit_remaining) <= 0) {
        throw new ProviderError("no_credit", `المفتاح سليم لكن حد الاستهلاك المسموح عليه خلص (المسحوب $${Number(keyData.usage || 0).toFixed(4)} من أصل $${Number(keyData.limit).toFixed(2)}) — ارفع حد المفتاح من OpenRouter.`);
      }
      const models = await ensureLiveModels(true);
      const testModel = models?.chat || "google/gemini-3.8-flash";
      await httpJson(apiUrl("/chat/completions"), {
        method: "POST",
        headers: buildAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ model: testModel, max_tokens: 40, reasoning: { effort: "minimal" }, messages: [{ role: "user", content: "Reply: ok" }] })
      }, { timeoutMs: 15000, provider: "openrouter" });
      return { models, keyData };
    },
    async generate({ model, fallbacks = [], system, text, labeledImages = [], maxTokens = 6500, temperature = 0.2, jsonMode = true, reasoningEffort = "minimal", costCat = null, signal, timeoutMs = 48000 }) {
      const t0 = Date.now();
      let userContent;
      if (labeledImages.length) {
        userContent = [{ type: "text", text }];
        for (const item of labeledImages) {
          userContent.push({ type: "text", text: `[IMAGE FOR SLIDE ${item.slide}]` });
          userContent.push({ type: "image_url", image_url: { url: "data:image/jpeg;base64," + b64(item.bytes) } });
        }
      } else {
        userContent = text;
      }

      const headers = buildAuthHeaders({ "Content-Type": "application/json" });
      const candidates = [...new Set([model, ...fallbacks, "google/gemini-3.8-flash", "google/gemini-4-hydrogen", "google/gemini-3.5-flash-lite"].filter(Boolean))];
      let lastErr = null;

      for (const candModel of candidates) {
        if (signal?.aborted) throw new ProviderError("aborted", ERROR_TEXT.aborted, { provider: "openrouter" });
        const supportsCache = /^(anthropic|google)\//.test(candModel);
        const sysContent = supportsCache
          ? [{ type: "text", text: system, cache_control: { type: "ephemeral" } }]
          : system;

        const needsMinReasoning = /^google\/gemini-(3|4|helium)/i.test(candModel);
        const safeEffort = needsMinReasoning && (!reasoningEffort || reasoningEffort === "none") ? "minimal" : reasoningEffort;

        const body = {
          model: candModel,
          temperature,
          max_tokens: maxTokens,
          usage: { include: true },
          ...(needsMinReasoning ? { reasoning: { effort: safeEffort } } : {}),
          messages: [
            { role: "system", content: sysContent },
            { role: "user", content: userContent }
          ]
        };
        if (jsonMode && !NO_JSON_FMT.has(candModel) && !/^anthropic\//.test(candModel)) body.response_format = { type: "json_object" };

        try {
          const j = await httpJson(apiUrl("/chat/completions"), {
            method: "POST", headers, body: JSON.stringify(body)
          }, { signal, timeoutMs, provider: "openrouter" });

          const u = j.usage || {};
          const usedModel = j.model || candModel;
          const usd = recordUsageCost({
            cat: costCat || getActiveCostCategory(),
            model: usedModel,
            input: u.prompt_tokens || 0,
            output: u.completion_tokens || 0,
            cost: Number(u.cost || 0),
            ms: Date.now() - t0
          });
          return {
            text: j.choices?.[0]?.message?.content ?? "",
            finish: j.choices?.[0]?.finish_reason,
            usage: { provider: "openrouter", model: usedModel, input: u.prompt_tokens || 0, output: u.completion_tokens || 0, cost: usd, ms: Date.now() - t0 }
          };
        } catch (e) {
          lastErr = e;
          if (e.code === "aborted") throw e;
          if (e.status === 400 && (body.response_format || body.reasoning || Array.isArray(body.messages[0].content))) {
            try {
              const errDetails = String(e.rawReason || e.detail || "");
              if (/reasoning/i.test(errDetails)) {
                body.reasoning = { effort: "minimal" };
              } else {
                delete body.response_format;
                body.messages[0].content = system;
                NO_JSON_FMT.add(candModel);
              }
              const j2 = await httpJson(apiUrl("/chat/completions"), {
                method: "POST", headers, body: JSON.stringify(body)
              }, { signal, timeoutMs, provider: "openrouter" });
              const u2 = j2.usage || {};
              const usedModel2 = j2.model || candModel;
              const usd2 = recordUsageCost({
                cat: costCat || getActiveCostCategory(),
                model: usedModel2,
                input: u2.prompt_tokens || 0,
                output: u2.completion_tokens || 0,
                cost: Number(u2.cost || 0),
                ms: Date.now() - t0
              });
              return {
                text: j2.choices?.[0]?.message?.content ?? "",
                finish: j2.choices?.[0]?.finish_reason,
                usage: { provider: "openrouter", model: usedModel2, input: u2.prompt_tokens || 0, output: u2.completion_tokens || 0, cost: usd2, ms: Date.now() - t0 }
              };
            } catch (e2) {
              lastErr = e2;
              if (e2.code === "aborted") throw e2;
            }
          }
          if (lastErr.code === "invalid_key" || lastErr.code === "no_credit") throw lastErr;
        }
      }
      throw lastErr || new ProviderError("server", ERROR_TEXT.server, { provider: "openrouter" });
    }
  }
};
