/**
 * MIA Study Pro — Dual-Provider Ultra-Fast Secure AI Proxy (Netlify Function v2)
 * ==============================================================================
 * - Reads OPENROUTER_API_KEY and GOOGLE_API_KEY ONLY from server-side Netlify Secrets!
 * - Zero API keys ever touch GitHub or the student's browser.
 * - Speed Engine: Tries Google Direct (Vertex AI Express / Gemini API) first for
 *   Google Gemini requests when GOOGLE_API_KEY is set, and falls back instantly &
 *   transparently to OpenRouter (OPENROUTER_API_KEY) for 100% uptime + GPT/Claude + SSE.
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
    if (typeof m.content === "string") {
      parts.push({ text: m.content });
    } else if (Array.isArray(m.content)) {
      for (const item of m.content) {
        if (item.type === "text" && item.text) {
          parts.push({ text: item.text });
        } else if (item.type === "image_url" && item.image_url?.url) {
          const match = String(item.image_url.url).match(/^data:([^;]+);base64,(.+)$/);
          if (match) {
            parts.push({ inlineData: { mimeType: match[1], data: match[2] } });
          }
        }
      }
    }
    if (parts.length) contents.push({ role, parts });
  }
  return { systemText, contents };
}

async function tryGoogleDirect({ body, googleKey }) {
  if (!googleKey || body.stream) return null;
  const reqModel = String(body.model || "");
  if (!reqModel.startsWith("google/gemini-")) return null;

  const isVertexKey = googleKey.startsWith("AQ.");
  const rawName = reqModel.replace(/^google\//, "").replace(/:.*$/, "");

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 22000);
  try {
    if (!isVertexKey) {
      // Standard Google AI Studio (AIza...) OpenAI-compatible endpoint
      const res = await fetch("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", {
        method: "POST",
        signal: ctl.signal,
        headers: {
          Authorization: `Bearer ${googleKey}`,
          "Content-Type": "application/json"
        },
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
      if (!data?.choices?.[0]?.message?.content) return null;
      data._provider = "google-direct";
      return data;
    }

    // Vertex AI Express Mode (AQ.... key)
    const vertexModels = [...new Set([rawName, "gemini-2.5-flash", "gemini-2.0-flash"])];
    const { systemText, contents } = toVertexContents(body.messages);
    if (!contents.length) return null;

    const genConfig = {
      temperature: body.temperature ?? 0.2,
      maxOutputTokens: Math.min(Number(body.max_tokens) || 4000, 8192)
    };
    if (body.response_format?.type === "json_object") {
      genConfig.responseMimeType = "application/json";
    }
    const payload = {
      contents,
      generationConfig: genConfig,
      ...(systemText ? { systemInstruction: { parts: [{ text: systemText }] } } : {})
    };

    for (const vm of vertexModels) {
      const url = `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(vm)}:generateContent?key=${encodeURIComponent(googleKey)}`;
      const res = await fetch(url, {
        method: "POST",
        signal: ctl.signal,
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
        _provider: "google-vertex-direct",
        choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: "stop" }],
        usage: {
          prompt_tokens: u.promptTokenCount || 0,
          completion_tokens: u.candidatesTokenCount || 0,
          total_tokens: u.totalTokenCount || 0
        }
      };
    }
    return null;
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
      { error: { message: "Server missing OPENROUTER_API_KEY / GOOGLE_API_KEY secrets in Netlify Environment Variables." } },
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
          { id: "google/gemini-2.5-flash", architecture: { input_modalities: ["text", "image"] } }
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

  // 2. Dual-Provider Chat Completions (Google Direct Fast-Path -> OpenRouter Fallback & SSE)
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

    // Fast Path: Try Google Direct first when GOOGLE_API_KEY is available for Gemini non-stream calls
    if (googleKey && !body.stream && String(body.model).startsWith("google/gemini-")) {
      const directResult = await tryGoogleDirect({ body, googleKey });
      if (directResult) {
        return Response.json(directResult, {
          headers: { "Cache-Control": "no-store", "X-MIA-Provider": directResult._provider }
        });
      }
    }

    // Reliable Full-Feature Path & Fallback: OpenRouter (supports Gemini 3.8, GPT-4.1-mini, Claude Haiku, SSE Streaming!)
    if (!openrouterKey) {
      return Response.json({ error: { message: "Google Direct unavailable and OPENROUTER_API_KEY is not configured." } }, { status: 502 });
    }

    const upstream = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${openrouterKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": context?.site?.url || "https://mia-study.app",
        "X-Title": "MIA Study Pro"
      },
      body: JSON.stringify(body)
    });

    return new Response(upstream.body, {
      status: upstream.status,
      headers: {
        "Content-Type": upstream.headers.get("Content-Type") || "application/json",
        "Cache-Control": "no-store",
        "X-MIA-Provider": "openrouter"
      }
    });
  }

  return Response.json({ error: { message: "Not Found" } }, { status: 404 });
};

export const config = {
  path: "/api/*"
};
