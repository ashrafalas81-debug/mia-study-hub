/**
 * MIA Study Pro — Dual-Provider Ultra-Fast Secure AI Proxy (Cloudflare Worker)
 * ============================================================================
 * Deploy:
 *   wrangler secret put OPENROUTER_API_KEY
 *   wrangler secret put GOOGLE_API_KEY
 */

const ALLOWED_MODEL_PREFIXES = [
  "google/gemini-",
  "openai/gpt-4.1-mini",
  "openai/gpt-4.1-nano",
  "openai/gpt-4o-mini",
  "anthropic/claude-haiku-",
  "anthropic/claude-3.5-haiku"
];

function isAllowedModel(modelId) {
  if (!modelId || typeof modelId !== "string") return false;
  return ALLOWED_MODEL_PREFIXES.some(p => modelId.startsWith(p));
}

function normalizeOrReasoning(orBody, modelStr) {
  if (/^google\/gemini-(3|4|helium)/i.test(modelStr)) {
    if (!orBody.reasoning || orBody.reasoning.effort === "none") {
      orBody.reasoning = { effort: "minimal" };
    }
  }
  return orBody;
}

const RATE_BUCKETS = new Map();
const MAX_REQ_PER_MIN = 45;
function checkRateLimit(ip) {
  const now = Date.now();
  const b = RATE_BUCKETS.get(ip) || { count: 0, reset: now + 60000 };
  if (now > b.reset) { b.count = 0; b.reset = now + 60000; }
  b.count++;
  RATE_BUCKETS.set(ip, b);
  return b.count <= MAX_REQ_PER_MIN;
}

function corsHeaders(req, env) {
  const origin = req.headers.get("Origin") || "";
  const allowed = (env.ALLOWED_ORIGINS || "*").split(",").map(s => s.trim()).filter(Boolean);
  const allowOrigin = allowed.includes("*") ? "*" : (allowed.includes(origin) ? origin : allowed[0] || "*");
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Title, HTTP-Referer",
    "Access-Control-Max-Age": "86400"
  };
}

async function tryGoogleDirect({ body, googleKey, modelOverride = null }) {
  if (!googleKey || body.stream) return null;
  const reqModel = String(modelOverride || body.model || "");
  if (!reqModel.startsWith("google/gemini-")) return null;

  const rawName = reqModel.replace(/^google\//, "").replace(/:.*$/, "");
  const isFlashLite = /flash-lite/i.test(rawName);
  const isGem3Or4 = /^gemini-(3|4|helium)/i.test(rawName);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 12000);
  try {
    const payload = {
      model: rawName,
      messages: body.messages,
      temperature: body.temperature ?? 0.2,
      max_tokens: Math.min(Number(body.max_tokens) || 4000, 8192),
      ...(!isFlashLite && isGem3Or4 ? { reasoning_effort: "low" } : {}),
      ...(body.response_format ? { response_format: body.response_format } : {})
    };
    const res = await fetch("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", {
      method: "POST",
      signal: ctl.signal,
      headers: {
        Authorization: `Bearer ${googleKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.choices?.[0]?.message?.content) return null;
    data._provider = "google-direct";
    return data;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export default {
  async fetch(req, env) {
    const cors = corsHeaders(req, env);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    if (!env.OPENROUTER_API_KEY && !env.GOOGLE_API_KEY) {
      return new Response(JSON.stringify({ error: { message: "Proxy missing OPENROUTER_API_KEY / GOOGLE_API_KEY secrets" } }), {
        status: 500, headers: { ...cors, "Content-Type": "application/json" }
      });
    }

    const ip = req.headers.get("CF-Connecting-IP") || "anon";
    if (!checkRateLimit(ip)) {
      return new Response(JSON.stringify({ error: { message: "Rate limit exceeded — slow down briefly." } }), {
        status: 429, headers: { ...cors, "Content-Type": "application/json", "Retry-After": "10" }
      });
    }

    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/v1/, "").replace(/^\/api/, "");

    if (req.method === "GET" && (path === "/models" || path === "/auth/key")) {
      if (path === "/auth/key") {
        return new Response(JSON.stringify({
          ok: true,
          providers: { openrouter: Boolean(env.OPENROUTER_API_KEY), googleDirect: Boolean(env.GOOGLE_API_KEY) }
        }), { status: 200, headers: { ...cors, "Content-Type": "application/json" } });
      }
      if (!env.OPENROUTER_API_KEY) {
        return new Response(JSON.stringify({
          data: [
            { id: "google/gemini-3.8-flash", architecture: { input_modalities: ["text", "image"] } },
            { id: "google/gemini-3.5-flash-lite", architecture: { input_modalities: ["text", "image"] } },
            { id: "google/gemini-4-hydrogen", architecture: { input_modalities: ["text", "image"] } }
          ]
        }), { status: 200, headers: { ...cors, "Content-Type": "application/json" } });
      }
      const upstream = await fetch("https://openrouter.ai/api/v1/models", {
        headers: { Authorization: `Bearer ${env.OPENROUTER_API_KEY}` }
      });
      return new Response(upstream.body, {
        status: upstream.status,
        headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "public, max-age=300" }
      });
    }

    if (req.method === "POST" && path === "/chat/completions") {
      let body;
      try { body = await req.json(); } catch {
        return new Response(JSON.stringify({ error: { message: "Invalid JSON body" } }), {
          status: 400, headers: { ...cors, "Content-Type": "application/json" }
        });
      }

      if (!isAllowedModel(body.model)) body.model = "google/gemini-3.8-flash";
      if (Array.isArray(body.models)) {
        body.models = body.models.filter(isAllowedModel);
        if (!body.models.length) body.models = [body.model];
      }
      body.max_tokens = Math.min(Number(body.max_tokens) || 4000, 9500);

      const modelStr = String(body.model || "");
      const preferGoogleFirst = Boolean(env.GOOGLE_API_KEY) && !body.stream && /flash-lite/i.test(modelStr);
      if (preferGoogleFirst) {
        const directResult = await tryGoogleDirect({ body, googleKey: env.GOOGLE_API_KEY });
        if (directResult) {
          return new Response(JSON.stringify(directResult), {
            status: 200,
            headers: { ...cors, "Content-Type": "application/json", "X-MIA-Provider": directResult._provider }
          });
        }
      }

      if (env.OPENROUTER_API_KEY) {
        const orBody = normalizeOrReasoning({ ...body }, modelStr);

        const upstream = await fetch("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${env.OPENROUTER_API_KEY}`,
            "Content-Type": "application/json",
            "HTTP-Referer": env.REFERER_URL || "https://mia-study.app",
            "X-Title": "MIA Study Pro"
          },
          body: JSON.stringify(orBody)
        });

        if (upstream.ok || body.stream || !env.GOOGLE_API_KEY) {
          const respHeaders = new Headers(cors);
          respHeaders.set("Content-Type", upstream.headers.get("Content-Type") || "application/json");
          respHeaders.set("X-MIA-Provider", "openrouter");
          return new Response(upstream.body, { status: upstream.status, headers: respHeaders });
        }
      }

      if (env.GOOGLE_API_KEY && !body.stream) {
        const rescue = await tryGoogleDirect({ body, googleKey: env.GOOGLE_API_KEY, modelOverride: "google/gemini-3.5-flash-lite" });
        if (rescue) {
          return new Response(JSON.stringify(rescue), {
            status: 200,
            headers: { ...cors, "Content-Type": "application/json", "X-MIA-Provider": "google-direct-fallback" }
          });
        }
      }

      return new Response(JSON.stringify({ error: { message: "All configured AI providers unavailable" } }), {
        status: 502, headers: { ...cors, "Content-Type": "application/json" }
      });
    }

    return new Response(JSON.stringify({ error: { message: "Not Found" } }), {
      status: 404, headers: { ...cors, "Content-Type": "application/json" }
    });
  }
};
