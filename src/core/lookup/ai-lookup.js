// ==================== LOOKUP: CONTEXT-AWARE AI DICTIONARY & SILENT BATCH PREFETCH ====================
import { parseJsonLoose, hasApiAccess, apiUrl, buildAuthHeaders } from "../ai-client.js";
import { recordUsageCost } from "../cost-ledger.js";
import { normKey, findInLectureVocab } from "./local-vocab.js";

function parseFirstJson(raw) {
  const s = String(raw || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  try { return JSON.parse(s); } catch {}
  const start = s.indexOf("{");
  if (start >= 0) {
    let depth = 0, inStr = false, esc = false;
    for (let i = start; i < s.length; i++) {
      const ch = s[i];
      if (esc) { esc = false; continue; }
      if (ch === "\\" && inStr) { esc = true; continue; }
      if (ch === '"') { inStr = !inStr; continue; }
      if (!inStr) {
        if (ch === "{") depth++;
        else if (ch === "}") {
          depth--;
          if (depth === 0) {
            try { return JSON.parse(s.slice(start, i + 1)); } catch { break; }
          }
        }
      }
    }
  }
  return parseJsonLoose(s);
}

export async function fastContextLookup(clean, ctxMeta) {
  const t0 = Date.now();
  const ctxLine = ctxMeta?.snippet
    ? `CONTEXT: ${ctxMeta.lecTitle ? ctxMeta.lecTitle.slice(0, 60) + " — " : ""}${ctxMeta.snippet.slice(0, 220)}`
    : (ctxMeta?.lecTitle ? `LECTURE: ${ctxMeta.lecTitle.slice(0, 80)}` : "");
  const prompt = `A 1st-year Egyptian med student (who studies in English) tapped this English term. Tell him in SIMPLE everyday spoken Egyptian what it actually means or does in this lecture.
STRICT RULE: NEVER use formal classical Arabic medical dictionary names (ممنوع نهائياً: العضلة الحرقفية القطنية، المدور الصغير، الارتفاق، المئينات، التفرطح). For a general English word give the simple everyday Arabic meaning; for an anatomical/medical name explain simply what it is or does.
Example "Iliopsoas": {"meaning":"أقوى عضلة بتثني الفخذ","note":"اتحاد Iliacus و Psoas Major، بترفع رجلك لقدام أو تقوّمك من السرير."}
Example "Insertion": {"meaning":"النقطة اللي بتتحرك","note":"المكان اللي العضلة بتمسك فيه وبتشده لما تنقبض، عكس الـ Origin الثابت."}
Example "Lesser trochanter": {"meaning":"بروز صغير في أعلى عظمة الفخذ","note":"المكان اللي بيمسك فيه وتر الـ Iliopsoas في الـ Femur."}
Example "Flexion": {"meaning":"ثني المفصل","note":"حركة بتقلل الزاوية بين عظمتين زي لما تثني ركبتك أو فخذك."}
Return JSON ONLY: {"meaning":"2 إلى 6 كلمات مصري بسيط وواضح","note":"سطر مصري طبيعي يوضح الفكرة في سياق السلايد"}
TERM: "${clean}"
${ctxLine}`;

  const runModel = async modelId => {
    const res = await fetch(apiUrl("/chat/completions"), {
      method: "POST",
      headers: buildAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        model: modelId,
        temperature: 0.1,
        max_tokens: 180,
        messages: [
          { role: "system", content: "You help a 1st-year Egyptian medical student who studies in English. Return ONE valid JSON object only, with no markdown and no extra text after the closing brace." },
          { role: "user", content: prompt }
        ]
      })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const u = data?.usage || {};
    recordUsageCost({
      cat: "ask",
      model: data?.model || modelId,
      input: u.prompt_tokens || 0,
      output: u.completion_tokens || 0,
      cost: Number(u.cost || 0),
      ms: Date.now() - t0
    });
    const parsed = parseFirstJson(data?.choices?.[0]?.message?.content || "");
    const meaning = String(parsed?.meaning || "").trim().slice(0, 72);
    const note = String(parsed?.note || "").trim().slice(0, 140);
    if (!meaning) throw new Error("empty_meaning");
    return { meaning, note };
  };

  try {
    return await runModel("google/gemini-2.5-flash-lite");
  } catch {
    return await runModel("google/gemini-3.8-flash");
  }
}

export async function prefetchTermBatch({ rawList, lecTitle = "", contextSnippet = "", picked, memCache, persistCache }) {
  if (!hasApiAccess() || !Array.isArray(rawList) || !rawList.length) return;
  const lec = lecTitle || picked?.title || picked?.job?.title || "";
  const missing = [];
  const seen = new Set();
  for (const r of rawList) {
    const clean = String(r || "").replace(/\s+/g, " ").trim();
    if (!clean || clean.length < 2 || clean.length > 48 || !/[A-Za-z]/.test(clean)) continue;
    const nk = normKey(clean);
    if (seen.has(nk)) continue;
    seen.add(nk);
    const ck = `${nk}::${normKey(lec)}`;
    if (memCache.has(ck)) continue;
    const localMatch = findInLectureVocab(picked, clean);
    if (localMatch) { memCache.set(ck, localMatch); continue; }
    missing.push(clean);
    if (missing.length >= 14) break;
  }
  if (!missing.length) return;

  try {
    const res = await fetch(apiUrl("/chat/completions"), {
      method: "POST",
      headers: buildAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        model: "google/gemini-2.5-flash-lite",
        temperature: 0.1,
        max_tokens: Math.min(1100, 85 * missing.length),
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: "You help a 1st-year Egyptian medical student who studies in English. Return strictly valid JSON mapping each exact English term to {\"meaning\":\"2-6 كلمات مصري بسيط توضح هو إيه أو بيعمل إيه\",\"note\":\"سطر مصري طبيعي يوضح الفكرة في سياق السلايد\"}. ABSOLUTELY FORBIDDEN: formal classical Arabic medical dictionary names like العضلة الحرقفية القطنية, المدور الصغير, الارتفاق, المئينات, التفرطح — describe simply in everyday spoken Egyptian instead and keep English medical names in English letters."
          },
          {
            role: "user",
            content: `${lec ? `LECTURE: ${lec.slice(0, 70)}\n` : ""}${contextSnippet ? `SLIDE CONTEXT: ${contextSnippet.slice(0, 240)}\n` : ""}TERMS: ${JSON.stringify(missing)}`
          }
        ]
      })
    });
    if (!res.ok) return;
    const data = await res.json();
    const parsed = parseJsonLoose(data?.choices?.[0]?.message?.content || "");
    let added = 0;
    for (const [k, v] of Object.entries(parsed || {})) {
      let m = "", n = "";
      if (v && typeof v === "object") { m = String(v.meaning || "").trim(); n = String(v.note || "").trim(); }
      else if (typeof v === "string") {
        const parts = v.split("|").map(s => s.trim());
        m = parts[0] || ""; n = parts[1] || "";
      }
      if (!m) continue;
      memCache.set(`${normKey(k)}::${normKey(lec)}`, { meaning: m.slice(0, 72), note: n.slice(0, 140) });
      added++;
    }
    if (added) persistCache();
  } catch {}
}
