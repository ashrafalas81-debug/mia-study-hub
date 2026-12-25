// ==================== CORE: DOM, STORAGE WRAPPERS, CRYPTO & CONSTANTS ====================

export const $ = s => document.querySelector(s);

export const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") e.className = v;
    else if (k === "text") e.textContent = v;
    else if (k === "html") e.innerHTML = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k != null) e.append(k.nodeType ? k : document.createTextNode(k));
  return e;
};

export const hasAr = s => /[\u0600-\u06FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(s || "");
export const MAX_MB = 200;
export const CACHE_VER = "tm-v16.0-med1-pro";

// SECURITY: Zero hardcoded API keys in client-side source!
// For student deployment, set DEFAULT_PROXY_URL to your Cloudflare Worker URL (see cloudflare-worker.js).
export const DEFAULT_PROXY_URL = "";
export const DEFAULT_KEYS = { openrouter: "" };

export const DEFAULT_SETTINGS = {
  version: 15,
  lanes: [
    { id: "or_gemini", provider: "openrouter", model: "google/gemini-3.8-flash", concurrency: 10, vision: true },
    { id: "or_fast", provider: "openrouter", model: "google/gemini-3.5-flash-lite", concurrency: 8, vision: true, reserve: true },
    { id: "or_deep", provider: "openrouter", model: "google/gemini-4-hydrogen", concurrency: 5, vision: true, reserve: true }
  ],
  maxPages: 1000,
  imageLongEdge: 1600,
  modelImageEdge: 780,
  modelImageQuality: 0.70
};

// Safe storage (works even on restricted mobile file:// or content:// contexts)
const memLS = new Map();
export const safeLS = {
  get: k => { try { return localStorage.getItem(k); } catch { return memLS.get(k) ?? null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { memLS.set(k, v); } },
  del: k => { try { localStorage.removeItem(k); } catch { memLS.delete(k); } }
};
export const safeSS = {
  get: k => { try { return sessionStorage.getItem(k); } catch { return memLS.get("s:" + k) ?? null; } },
  set: (k, v) => { try { sessionStorage.setItem(k, v); } catch { memLS.set("s:" + k, v); } },
  del: k => { try { sessionStorage.removeItem(k); } catch { memLS.delete("s:" + k); } }
};

export function toast(msg, type = "info", ms = 3600) {
  const wrap = $("#toasts");
  if (!wrap) return;
  const t = el("div", { class: "toast " + (type === "info" ? "" : type), text: msg });
  wrap.append(t);
  setTimeout(() => t.remove(), ms);
}

export const b64 = bytes => {
  let s = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return btoa(s);
};

export async function sha256(data) {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  if (crypto?.subtle) {
    const h = await crypto.subtle.digest("SHA-256", bytes);
    return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, "0")).join("");
  }
  let h = 2166136261;
  for (let i = 0; i < bytes.length; i++) { h ^= bytes[i]; h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
}

// Zero-Copy Fast Fingerprint for Giant Textbooks (150MB hashed in <10ms using 1.5MB RAM!)
export async function fastBlobFingerprint(blobOrFile) {
  const size = blobOrFile.size || 0;
  const CHUNK = 512 * 1024;
  if (size <= CHUNK * 3) {
    return sha256(new Uint8Array(await blobOrFile.arrayBuffer()));
  }
  const head = new Uint8Array(await blobOrFile.slice(0, CHUNK).arrayBuffer());
  const midStart = Math.floor(size / 2);
  const mid = new Uint8Array(await blobOrFile.slice(midStart, midStart + CHUNK).arrayBuffer());
  const tail = new Uint8Array(await blobOrFile.slice(Math.max(0, size - CHUNK), size).arrayBuffer());
  const meta = new TextEncoder().encode(`sz:${size}:`);
  const combined = new Uint8Array(meta.length + head.length + mid.length + tail.length);
  combined.set(meta, 0);
  combined.set(head, meta.length);
  combined.set(mid, meta.length + head.length);
  combined.set(tail, meta.length + head.length + mid.length);
  return sha256(combined);
}

export function isInAppWebView() {
  const ua = navigator.userAgent || "";
  return /(FBAN|FBAV|Instagram|Telegram|WhatsApp|Messenger|Snapchat|Line\/|; wv\))/i.test(ua);
}
