/**
 * MIA Study · Dual-Provider Secure AI Proxy (Cloudflare Worker)
 * -------------------------------------------------------------
 * Reads OPENROUTER_API_KEY and (optional) GOOGLE_API_KEY strictly from Cloudflare Secrets.
 * - Fast path: routes non-streaming Gemini calls directly to Google (Vertex/Gemini) when GOOGLE_API_KEY is set.
 * - Fallback & full-feature path: routes seamlessly through OpenRouter (Gemini 3.8, GPT-4.1-mini, Claude Haiku, SSE).
 *
 * Setup (100% Free on Cloudflare Workers):
 * 1. Create Worker -> paste this code -> Deploy
 * 2. Settings -> Variables and Secrets:
 *    - OPENROUTER_API_KEY (Secret)
 *    - GOOGLE_API_KEY (Secret, optional for dual-provider speed boost)
 *    - ALLOWED_ORIGIN (optional, e.g. https://your-site.netlify.app)
 * 3. Put your Worker URL in DEFAULT_PROXY_URL in src/core/dom-utils.js (or Settings).
 */

const ALLOWED_MODEL_PREFIXES = [
  "google/gemini-",
  "openai/gpt-4.1-mini",
  "openai/gpt-4.1-nano",
  "openai/gpt-4o-mini",
  "anthropic/claude-haiku-",
  "anthropic/claude-3.5-haiku"
];

const RATE_WINDOW_MS = 60_000;
const MAX_REQ_PER_MIN = 45;
const ipHits = new Map();

function checkRateLimit(ip) {
  const now = Date.now();
  const rec = ipHits.get(ip);
  if (!rec || now - rec.start > RATE_WINDOW_MS) {
    ipHits.set(ip, { start: now, count: 1 });
    if (ipHits.size > 5000) {
      for (const [k, v] of ipHits) if (now - v.start > RATE_WINDOW_MS) ipHits.delete(k);
    }
    return true;
  }
  rec.count++;
  return rec.count <= MAX_REQ_PER_MIN;
}

function isAllowedModel(modelId) {
  if (!modelId || typeof modelId !== "string") return false;
  return ALLOWED_MODEL_PREFIXES.some(prefix => modelId.startsWith(prefix));
}

function corsHeaders(origin, env) {
  const allowed = env.ALLOWED_ORIGIN || "*";
  const allowOrigin = allowed === "*" ? "*" : (origin === allowed ? allowed : allowed.split(",")[0].trim());
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, HTTP-Referer, X-Title",
    "Access-Control-Max-Age": "86400"
  };
}

function toVertexContents(messages) {
  let systemText = "";
  const contents = [];
  for (const m of messages || []) {
    if (m.role === "system") {
      const txt = typeof m.content === "string" ? m.content : (m.content || []).map(p => p.text || "").join("\n");
      systemText += (systemText ? "\n" : "") + txt;
      continue;
    }
    const role = m.role === "assistant" ? "model" : "user";
    const parts = [];
    if (typeof m.content === "string") parts.push({ text: m.content });
    else if (Array.isArray(m.content)) {
      for (const item of m.content) {
        if (item.type === "text" && item.text) parts.push({ text: item.text });
        else if (item.type === "image_url" && item.image_url?.url) {
          const match = String(item.image_url.url).match(/^data:([^;]+);base64,(.+)$/);
          if (match) parts.push({ inlineData: { mimeType: match[1], data: match[2] } });
        }
      }
    }
    if (parts.length) contents.push({ role, parts });
  }
  return { systemText, contents };
}

async function tryGoogleDirect(body, googleKey) {
  if (!googleKey || body.stream) return null;
  const reqModel = String(body.model || "");
  if (!reqModel.startsWith("google/gemini-")) return null;
  const rawName = reqModel.replace(/^google\//, "").replace(/:.*$/, "");

  try {
    if (!googleKey.startsWith("AQ.")) {
      const res = await fetch("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${googleKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: rawName,
          messages: body.messages,
          temperature: body.temperature ?? 0.2,
          max_tokens: Math.min(Number(body.max_tokens) || 4000, 8192),
          ...(body.response_format ? { response_format: body.response_format } : {})
        })
      });
      if (!res.ok) return null;
      const data = await res.json();
      return data?.choices?.[0]?.message?.content ? data : null;
    }

    const { systemText, contents } = toVertexContents(body.messages);
    if (!contents.length) return null;
    const genConfig = {
      temperature: body.temperature ?? 0.2,
      maxOutputTokens: Math.min(Number(body.max_tokens) || 4000, 8192)
    };
    if (body.response_format?.type === "json_object") genConfig.responseMimeType = "application/json";
    const payload = { contents, generationConfig: genConfig, ...(systemText ? { systemInstruction: { parts: [{ text: systemText }] } } : {}) };

    for (const vm of [...new Set([rawName, "gemini-2.5-flash", "gemini-2.0-flash"])]) {
      const res = await fetch(`https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(vm)}:generateContent?key=${encodeURIComponent(googleKey)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      if (res.status === 401 || res.status === 403) return null;
      if (!res.ok) continue;
      const vData = await res.json();
      const text = (vData?.candidates?.[0]?.content?.parts || []).map(p => p.text || "").join("");
      if (!text.trim()) continue;
      const u = vData?.usageMetadata || {};
      return {
        id: "vertex-" + Date.now(),
        model: `google/${vm}`,
        choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: "stop" }],
        usage: { prompt_tokens: u.promptTokenCount || 0, completion_tokens: u.candidatesTokenCount || 0, total_tokens: u.totalTokenCount || 0 }
      };
    }
    return null;
  } catch {
    return null;
  }
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const cors = corsHeaders(origin, env);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    if (!env.OPENROUTER_API_KEY && !env.GOOGLE_API_KEY) {
      return new Response(JSON.stringify({ error: { message: "Server missing OPENROUTER_API_KEY / GOOGLE_API_KEY secrets" } }), {
        status: 500,
        headers: { ...cors, "Content-Type": "application/json" }
      });
    }

    const ip = request.headers.get("CF-Connecting-IP") || "anon";
    if (!checkRateLimit(ip)) {
      return new Response(JSON.stringify({ error: { message: "Too many requests, slow down briefly." } }), {
        status: 429,
        headers: { ...cors, "Content-Type": "application/json", "Retry-After": "4" }
      });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/api(\/v1)?/, "");

    if (request.method === "GET" && (path === "/models" || path === "/auth/key")) {
      if (path === "/auth/key") {
        return new Response(JSON.stringify({ ok: true, providers: { openrouter: Boolean(env.OPENROUTER_API_KEY), googleDirect: Boolean(env.GOOGLE_API_KEY) } }), {
          status: 200,
          headers: { ...cors, "Content-Type": "application/json" }
        });
      }
      const upstream = await fetch("https://openrouter.ai/api/v1/models", {
        headers: { Authorization: `Bearer ${env.OPENROUTER_API_KEY}` }
      });
      return new Response(upstream.body, {
        status: upstream.status,
        headers: { ...cors, "Content-Type": "application/json" }
      });
    }

    if (request.method === "POST" && path === "/chat/completions") {
      let body;
      try { body = await request.json(); } catch {
        return new Response(JSON.stringify({ error: { message: "Invalid JSON body" } }), { status: 400, headers: { ...cors, "Content-Type": "application/json" } });
      }

      if (!isAllowedModel(body.model)) body.model = "google/gemini-3.8-flash";
      if (Array.isArray(body.models)) {
        body.models = body.models.filter(isAllowedModel);
        if (!body.models.length) body.models = [body.model];
      }
      body.max_tokens = Math.min(Number(body.max_tokens) || 4000, 9500);

      if (env.GOOGLE_API_KEY && !body.stream && String(body.model).startsWith("google/gemini-")) {
        const direct = await tryGoogleDirect(body, env.GOOGLE_API_KEY);
        if (direct) {
          return new Response(JSON.stringify(direct), {
            status: 200,
            headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" }
          });
        }
      }

      const upstream = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.OPENROUTER_API_KEY}`,
          "Content-Type": "application/json",
          "HTTP-Referer": env.APP_URL || "https://mia-study.app",
          "X-Title": "MIA Study Pro"
        },
        body: JSON.stringify(body)
      });

      return new Response(upstream.body, {
        status: upstream.status,
        headers: {
          ...cors,
          "Content-Type": upstream.headers.get("Content-Type") || "application/json",
          "Cache-Control": "no-store"
        }
      });
    }

    return new Response(JSON.stringify({ error: { message: "Not Found" } }), {
      status: 404,
      headers: { ...cors, "Content-Type": "application/json" }
    });
  }
};
