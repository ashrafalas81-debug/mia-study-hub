/**
 * MIA Study Pro — Dual-Provider Ultra-Fast Secure AI Proxy (Netlify Function v2)
 * ==============================================================================
 * - Reads OPENROUTER_API_KEY and GOOGLE_API_KEY ONLY from server-side Secrets!
 * - Zero API keys ever touch GitHub or the student's browser.
 * - Speed Router:
 *   * `google/gemini-3.5-flash-lite` (non-stream) -> Google Direct FIRST (~0.8s)
 *   * `google/gemini-3.8-flash` / `google/gemini-4-*` / SSE -> OpenRouter FIRST (with minimal reasoning enforced!)
 *   * Rescue fallback -> Google Direct `gemini-3.5-flash-lite` (live & fast!)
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

export default async (req, context) => {
  const openrouterKey = (typeof Netlify !== "undefined" ? Netlify.env.get("OPENROUTER_API_KEY") : process.env.OPENROUTER_API_KEY) || "";
  const googleKey = (typeof Netlify !== "undefined" ? Netlify.env.get("GOOGLE_API_KEY") : process.env.GOOGLE_API_KEY) || "";

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204 });
  }

  if (!openrouterKey && !googleKey) {
    return Response.json(
      { error: { message: "Server missing OPENROUTER_API_KEY / GOOGLE_API_KEY secrets." } },
      { status: 500 }
    );
  }

  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/api(\/v1)?/, "");

  // 1. Health & Live Models Check
  if (req.method === "GET" && (path === "/models" || path === "/auth/key")) {
    if (path === "/auth/key") {
      return Response.json({
        ok: true,
        providers: { openrouter: Boolean(openrouterKey), googleDirect: Boolean(googleKey) }
      }, { headers: { "Cache-Control": "no-store" } });
    }
    if (!openrouterKey) {
      return Response.json({
        data: [
          { id: "google/gemini-3.8-flash", architecture: { input_modalities: ["text", "image"] } },
          { id: "google/gemini-3.5-flash-lite", architecture: { input_modalities: ["text", "image"] } },
          { id: "google/gemini-4-hydrogen", architecture: { input_modalities: ["text", "image"] } }
        ]
      });
    }
    const upstream = await fetch("https://openrouter.ai/api/v1/models", {
      headers: { Authorization: `Bearer ${openrouterKey}` }
    });
    return new Response(upstream.body, {
      status: upstream.status,
      headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=300" }
    });
  }

  // 2. Dual-Provider Chat Completions
  if (req.method === "POST" && path === "/chat/completions") {
    let body;
    try {
      body = await req.json();
    } catch {
      return Response.json({ error: { message: "Invalid JSON body" } }, { status: 400 });
    }

    if (!isAllowedModel(body.model)) body.model = "google/gemini-3.8-flash";
    if (Array.isArray(body.models)) {
      body.models = body.models.filter(isAllowedModel);
      if (!body.models.length) body.models = [body.model];
    }
    body.max_tokens = Math.min(Number(body.max_tokens) || 4000, 9500);

    const modelStr = String(body.model || "");
    const preferGoogleFirst = Boolean(googleKey) && !body.stream && /flash-lite/i.test(modelStr);
    if (preferGoogleFirst) {
      const directResult = await tryGoogleDirect({ body, googleKey });
      if (directResult) {
        return Response.json(directResult, {
          headers: { "Cache-Control": "no-store", "X-MIA-Provider": directResult._provider }
        });
      }
    }

    if (openrouterKey) {
      const orBody = normalizeOrReasoning({ ...body }, modelStr);

      const upstream = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${openrouterKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": context?.site?.url || "https://mia-study.app",
          "X-Title": "MIA Study Pro"
        },
        body: JSON.stringify(orBody)
      });

      if (upstream.ok || body.stream || !googleKey) {
        return new Response(upstream.body, {
          status: upstream.status,
          headers: {
            "Content-Type": upstream.headers.get("Content-Type") || "application/json",
            "Cache-Control": "no-store",
            "X-MIA-Provider": "openrouter"
          }
        });
      }
    }

    // Instant Google Direct Rescue Fallback (gemini-3.5-flash-lite ~0.8s!)
    if (googleKey && !body.stream) {
      const rescue = await tryGoogleDirect({ body, googleKey, modelOverride: "google/gemini-3.5-flash-lite" });
      if (rescue) {
        return Response.json(rescue, {
          headers: { "Cache-Control": "no-store", "X-MIA-Provider": "google-direct-fallback" }
        });
      }
    }

    return Response.json({ error: { message: "All configured AI providers unavailable." } }, { status: 502 });
  }

  return Response.json({ error: { message: "Not Found" } }, { status: 404 });
};

export const config = {
  path: "/api/*"
};
