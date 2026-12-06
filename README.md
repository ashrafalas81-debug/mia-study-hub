# 🩺 MIA Study · Lecture Hub (Modular Architecture v2.0)

منصة مذاكرة طبية متكاملة لطلاب **سنة أولى طب** — مبنية بنظام **Zero-Build Native ES Modules** بحيث تشتغل فوراً على أي سيرفر ثابت (GitHub Pages / Cloudflare Pages / Vercel) بدون خطوات Build معقدة، مع فصل كامل لكل أداة في فولدر مستقل وتصدير **Headless SDK (`src/sdk.js`)** جاهز للدمج المباشر في أي أبلكيشن أكبر (React / Next.js / Vue).

---

## 🧭 هيكل المشروع (Modular Architecture)

```text
mia-study-hub/
├── index.html                        # Hub shell + Settings + Library + Range Splitter
├── package.json                      # ESM package exports + quick dev scripts
├── cloudflare-worker.js              # Secure OpenRouter Proxy (hides API key + rate limit)
├── .gitignore
├── styles/
│   ├── base.css                      # Design tokens, Hub layout, modals, responsive shell
│   ├── print.css                     # Clean A4 print rules for all tools
│   └── tools/
│       ├── translate-me.css          # Translate Me (A4 Landscape Book)
│       ├── master-class.css          # Master Class (Interactive Player + A4 Portrait Handout)
│       ├── zatouna.css               # El-Zatouna 2.0 (Spine Map + Luxury Emerald-Gold PDF)
│       ├── test-me.css               # Test Me Pro (Exam Simulator + Fullscreen + Printable Exam)
│       └── ask-me.css                # Ask Me Pro + Centered Blurred Inline Doctor Modal
└── src/
    ├── sdk.js                        # Headless entry point exporting all 5 AI engines + core
    ├── state.js                      # Central reactive appState & AbortController registry
    ├── core/
    │   ├── ai-client.js              # OpenRouter client, fallbacks, live model discovery
    │   ├── cost-ledger.js            # Real-time USD/EGP cost tracker per tool
    │   ├── doc-extractor.js          # PDF / PPTX / DOCX / TXT / Images parser (up to 1000 pages)
    │   ├── dom-utils.js              # DOM helpers, settings defaults, safe storage, SHA-256
    │   ├── pdf-exporter.js           # Universal A4 Direct PDF engine (flow-packing & 1:1 slicing)
    │   ├── speech.js                 # English medical pronunciation TTS
    │   ├── storage.js                # IndexedDB persistence (mia-translate-me-v15)
    │   ├── text-bidi.js              # Balanced Arabic/English BiDi + Markdown renderer
    │   ├── vision-ocr.js             # Smart Conditional Vision OCR + shared visual cache
    │   └── worker-pool.js            # Parallel lane scheduler with automatic retry/fallback
    └── tools/
        ├── translate-me/             # 🌐 ترجم لي (Line-by-Line + Root Decoder + 2-Way Quiz)
        │   ├── engine.js             # Pure AI translation & quiz engine (DOM-free)
        │   └── view.js               # Job runner & Landscape Book builder
        ├── master-class/             # 🎓 اشرح لي (Foundation Chain + Interactive Tutor + Handout)
        │   ├── engine.js             # Pure AI planner, zero-skip guard & concept generator (DOM-free)
        │   └── view.js               # Interactive study player & A4 Portrait handout builder
        ├── zatouna/                  # 🫒 الزتونة (Thematic Spine + Recall Occlusion + Luxury PDF)
        │   ├── engine.js             # Pure AI thematic summary & marker formatter (DOM-free)
        │   ├── pdf.js                # Per-word highlighter & A4 flow PDF builder
        │   └── view.js               # Interactive spine, occlusion toggle & export controls
        ├── test-me/                  # 📝 اختبرني (Pro Exam Simulator + Timer + Weak-Slides Drill)
        │   ├── engine.js             # Pure AI exam generator & tag metadata (DOM-free)
        │   └── view.js               # Exam runner, fullscreen mode, auto-save & Direct PDF
        └── ask-me/                   # 💬 اسأل دكتورك + 🩺 بسّطهالي (Streaming Tutor + Auto-Vision)
            ├── engine.js             # Pure RAG, bilingual bridge & SSE streaming engine (DOM-free)
            └── view.js               # Full-screen chat + centered blurred Inline Ask modal
```

---

## 🚀 التشغيل المحلي (Local Development)

> **ملاحظة:** لأن المشروع يستخدم Native ES Modules (`type="module"`), افتحه عبر سيرفر محلي (`http://localhost:8085`) وليس `file://`.

اختر أي أمر من دول داخل فولدر المشروع:

```bash
# الخيار 1: Node (npx serve)
npm run dev

# الخيار 2: Python
python -m http.server 8085
```

بعدها افتح `http://localhost:8085/` في Chrome / Edge / Safari، واضغط `⚙️` لإدخال مفتاح OpenRouter (أو رابط الـ Proxy).

---

## 🧩 دمج الأدوات داخل أبلكيشن كبير (React / Next.js / Vite)

كل أداة مفصولة بين **منطق الذكاء الاصطناعي (`engine.js`)** و**الواجهة (`view.js`)**. تقدر تستورد محركات الـ AI مباشرة من `src/sdk.js`:

```js
import {
  translateMe,
  masterClass,
  zatouna,
  testMe,
  askMe,
  core
} from "./src/sdk.js";

// مثال: تشغيل محرك الزتونة داخل مكون React أو Next.js
const ztData = await zatouna.generateZatounaData({
  slidesSlice,
  from: 1,
  to: 10,
  title: "Back Muscles",
  settings,
  onProgress: ({ pct, status }) => console.log(pct, status)
});
```

---

## 🔒 النشر الآمن للطلبة (بدون أي API Key في المتصفح)

1. ارفع ملف `cloudflare-worker.js` على **Cloudflare Workers** (مجاني).
2. أضف Secret باسم `OPENROUTER_API_KEY` بمفتاحك من OpenRouter (واختيارياً `ALLOWED_ORIGIN` بدومين موقعك).
3. ضع رابط الـ Worker في ثابت `DEFAULT_PROXY_URL` داخل `src/core/dom-utils.js` (أو من الإعدادات `⚙️`).
4. ارفع المشروع بالكامل على **GitHub Pages** أو **Cloudflare Pages** أو **Vercel** — لا توجد أي مفاتيح سرية داخل الكود.
