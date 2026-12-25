/**
 * MIA Study Pro — Dual-Provider Ultra-Fast Secure AI Proxy (Vercel Serverless Function)
 * =====================================================================================
 * Environment Variables (set in Vercel Project Settings -> Encrypted Secrets):
 *   OPENROUTER_API_KEY
 *   GOOGLE_API_KEY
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
      max_tokens: Math.max(Math.min(Number(body.max_tokens) || 4000, 8192), 260),
      ...(isFlashLite ? { reasoning_effort: "none" } : isGem3Or4 ? { reasoning_effort: "low" } : {}),
      ...(body.response_format ? { response_format: body.response_format } : {})
    };
    let res = await fetch("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", {
      method: "POST",
      signal: ctl.signal,
      headers: {
        Authorization: `Bearer ${googleKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    });
    if (!res.ok && res.status === 400 && isFlashLite && "reasoning_effort" in payload) {
      const retryPayload = { ...payload };
      delete retryPayload.reasoning_effort;
      res = await fetch("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", {
        method: "POST",
        signal: ctl.signal,
        headers: {
          Authorization: `Bearer ${googleKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(retryPayload)
      });
    }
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

async function readJsonBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return JSON.parse(req.body);
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Title, HTTP-Referer");

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  const openrouterKey = process.env.OPENROUTER_API_KEY || "";
  const googleKey = process.env.GOOGLE_API_KEY || "";

  if (!openrouterKey && !googleKey) {
    return res.status(500).json({ error: { message: "Server missing OPENROUTER_API_KEY / GOOGLE_API_KEY secrets." } });
  }

  const url = new URL(req.url || "/api", "https://mia-study-hub.vercel.app");
  const qPath = url.searchParams.get("path");
  const rawPath = qPath ? ("/" + qPath.replace(/^\/+/, "")) : url.pathname;
  const path = rawPath.replace(/^\/api(\/v1)?/, "").replace(/^\/v1(?=\/|$)/, "") || "/";

  if (req.method === "GET" && (path === "/models" || path === "/auth/key")) {
    res.setHeader("Cache-Control", path === "/auth/key" ? "no-store" : "public, max-age=300");
    if (path === "/auth/key") {
      return res.status(200).json({
        ok: true,
        providers: { openrouter: Boolean(openrouterKey), googleDirect: Boolean(googleKey) }
      });
    }
    if (!openrouterKey) {
      return res.status(200).json({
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
    const text = await upstream.text();
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    return res.status(upstream.status).send(text);
  }

  if (req.method === "POST" && path === "/chat/completions") {
    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return res.status(400).json({ error: { message: "Invalid JSON body" } });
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
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("X-MIA-Provider", directResult._provider);
        return res.status(200).json(directResult);
      }
    }

    if (openrouterKey) {
      const orBody = normalizeOrReasoning({ ...body }, modelStr);
      const upstream = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${openrouterKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "https://mia-study.app",
          "X-Title": "MIA Study Pro"
        },
        body: JSON.stringify(orBody)
      });

      if (upstream.ok || body.stream || !googleKey) {
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("X-MIA-Provider", "openrouter");
        res.setHeader("Content-Type", upstream.headers.get("Content-Type") || "application/json; charset=utf-8");
        res.status(upstream.status);
        if (body.stream && upstream.body) {
          const reader = upstream.body.getReader();
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            res.write(Buffer.from(value));
          }
          return res.end();
        }
        const txt = await upstream.text();
        return res.send(txt);
      }
    }

    if (googleKey && !body.stream) {
      const rescue = await tryGoogleDirect({ body, googleKey, modelOverride: "google/gemini-3.5-flash-lite" });
      if (rescue) {
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("X-MIA-Provider", "google-direct-fallback");
        return res.status(200).json(rescue);
      }
    }

    return res.status(502).json({ error: { message: "All configured AI providers unavailable." } });
  }

  return res.status(404).json({ error: { message: "Not Found" } });
}
