// ==================== MIA STUDY PRO — STUDIO UI ENGINE (ISOLATED STAGES, WORLDS, LOADER, STEALTH ADMIN) ====================
import { el, safeSS, toast } from "./dom-utils.js";
import { ICONS } from "./icons.js";

export const WORLD_META = {
  hub: {
    key: "hub",
    label: "استوديو المحاضرات",
    short: "الرئيسية",
    icon: "brandPulse",
    accent: "#0284C7",
    accent2: "#0EA5E9"
  },
  tm: {
    key: "tm",
    label: "ترجم لي",
    short: "ترجم لي",
    icon: "tmWorld",
    accent: "#0284C7",
    accent2: "#06B6D4",
    loaderPhrases: [
      "بنترجم السلايدات لمصري طبي واضح ومفهوم…",
      "بنستخرج أهم المصطلحات وأصولها اللاتينية…",
      "بنربط كل جملة بمكانها في السلايد الأصلي…"
    ]
  },
  mc: {
    key: "mc",
    label: "اشرح لي",
    short: "اشرح لي",
    icon: "mcWorld",
    accent: "#4F46E5",
    accent2: "#7C3AED",
    loaderPhrases: [
      "بنبني سلّم التأسيس قبل الدخول في التفاصيل…",
      "بنشرح كل فكرة ببساطة وبتشبيه يثبّتها في بالك…",
      "بنجهّز مفاتيح الأسئلة وأهم التركات…"
    ]
  },
  zt: {
    key: "zt",
    label: "تقفيل المحاضرة",
    short: "SMART",
    icon: "ztWorld",
    accent: "#047857",
    accent2: "#10B981",
    loaderPhrases: [
      "بنعمل أشعة للمحاضرة ونصنّف كل معلومة فيها…",
      "بنرتّب المعلومات بالتسلسل وبنضيف أسئلة وتريكات الامتحان…",
      "بنجهّز محطات الربط والتسميع الصوتي كل 5 معلومات…"
    ]
  },
  ex: {
    key: "ex",
    label: "اختبرني",
    short: "اختبرني",
    icon: "exWorld",
    accent: "#E11D48",
    accent2: "#F97316",
    loaderPhrases: [
      "بنحضّر أسئلة بمستوى امتحان الكلية…",
      "بنراجع توازن الاختيارات والتفسيرات الطبية…",
      "بنجهّز اللجنة التفاعلية…"
    ]
  },
  ask: {
    key: "ask",
    label: "اسأل دكتورك",
    short: "دكتورك",
    icon: "askWorld",
    accent: "#0F766E",
    accent2: "#0EA5E9",
    loaderPhrases: [
      "دكتورك بيفتح سلايدات محاضرتك قدامه…"
    ]
  }
};

const WORLD_ORDER = ["tm", "mc", "zt", "ex", "ask"];

// ==================== 1. STRICT SINGLE-STAGE SCREEN ISOLATION ====================
// Guarantees ONLY ONE stage ([data-stage="..."]) is visible inside a view at any moment — ZERO stacking!
export function setStage(viewOrSelector, stageName) {
  const root = typeof viewOrSelector === "string" ? document.querySelector(viewOrSelector) : viewOrSelector;
  if (!root) return;
  const stages = root.querySelectorAll(":scope > [data-stage]");
  for (const st of stages) {
    const active = st.dataset.stage === stageName;
    st.hidden = !active;
    if (active) {
      st.classList.remove("step-enter");
      void st.offsetWidth;
      st.classList.add("step-enter");
    }
  }
  root.dataset.activeStage = stageName;
  const fab = document.getElementById("fab-inline-ask");
  if (fab && ["job", "view-mc", "view-zt"].includes(root.id)) {
    fab.hidden = (stageName !== "studio");
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
}

// ==================== 2. WORLD ATMOSPHERE & QUICK SWITCHER ====================
export function setActiveWorld(worldKey = "hub") {
  const safeKey = WORLD_META[worldKey] ? worldKey : "hub";
  document.body.dataset.world = safeKey;
  for (const dock of [document.getElementById("world-switcher"), document.getElementById("mobile-world-dock")]) {
    if (!dock) continue;
    dock.hidden = safeKey === "hub";
    for (const btn of dock.querySelectorAll(".ws-pill")) {
      btn.classList.toggle("active", btn.dataset.world === safeKey);
    }
  }
}

export function initWorldSwitcher(onSwitchWorld) {
  for (const dock of [document.getElementById("world-switcher"), document.getElementById("mobile-world-dock")]) {
    if (!dock) continue;
    dock.innerHTML = "";
    for (const key of WORLD_ORDER) {
      const m = WORLD_META[key];
      const btn = el("button", {
        type: "button",
        class: `ws-pill ws-${key}`,
        "data-world": key,
        title: m.label,
        onclick: () => onSwitchWorld(key)
      },
        el("span", { class: "ws-ico", html: ICONS[m.icon] || "" }),
        el("span", { class: "ws-txt", text: m.short })
      );
      dock.append(btn);
    }
  }
}

// ==================== 3. STEALTH ADMIN / DEVELOPER MODE ====================
export function isAdminMode() {
  return document.body.classList.contains("admin-mode");
}

export function setAdminMode(enabled, { silent = false } = {}) {
  const on = Boolean(enabled);
  document.body.classList.toggle("admin-mode", on);
  safeSS.set("mia-admin-mode", on ? "1" : "0");
  if (!silent) {
    toast(
      on
        ? "🛠️ وضع المطور مُفعّل — أزرار التكلفة والإعدادات والموديلات ظاهرة لك الآن"
        : "🎓 وضع الطالب النظيف مُفعّل",
      "info",
      2600
    );
  }
}

export function initAdminStealthMode({ brandEl }) {
  if (safeSS.get("mia-admin-mode") === "1") {
    document.body.classList.add("admin-mode");
  }

  let tapCount = 0;
  let tapTimer = null;
  if (brandEl) {
    brandEl.style.cursor = "pointer";
    brandEl.addEventListener("click", () => {
      tapCount++;
      clearTimeout(tapTimer);
      tapTimer = setTimeout(() => { tapCount = 0; }, 1600);
      if (tapCount >= 5) {
        tapCount = 0;
        setAdminMode(!isAdminMode());
      }
    });
  }

  document.addEventListener("keydown", e => {
    if (e.ctrlKey && e.shiftKey && (e.key === "D" || e.key === "d" || e.code === "KeyD")) {
      e.preventDefault();
      setAdminMode(!isAdminMode());
    }
  });
}

// ==================== 4. PRO STUDIO ANIMATED LOADER (ISOLATED STAGE) ====================
export function mountStudioLoader(containerEl, {
  worldKey,
  title = "",
  milestones = ["قراءة السلايدات", "التحليل الذكي", "تجهيز المخرج"],
  onCancel = null
} = {}) {
  if (!containerEl) return null;
  const meta = WORLD_META[worldKey] || WORLD_META.tm;
  const phrases = meta.loaderPhrases || ["بنجهّزلك المحاضرة بأعلى دقة…"];
  containerEl.innerHTML = "";

  const box = el("div", { class: `studio-loader world-loader-${worldKey}` });
  const pctEl = el("div", { class: "sl-pct", text: "8%" });
  const statusEl = el("div", { class: "sl-status", text: title || phrases[0] });
  const phraseEl = el("div", { class: "sl-phrase", text: phrases[0] });
  const barFill = el("div", { class: "sl-bar-fill", style: "width:8%;" });

  const msWrap = el("div", { class: "sl-milestones" },
    ...milestones.map((label, idx) =>
      el("div", { class: "sl-ms" + (idx === 0 ? " active" : ""), "data-ms-idx": String(idx) },
        el("span", { class: "sl-ms-dot", text: String(idx + 1) }),
        el("span", { text: label })
      )
    )
  );

  const skeleton = el("div", { class: "sl-skeleton" },
    el("div", { class: "sl-sk-card" },
      el("div", { class: "sl-sk-line w60" }),
      el("div", { class: "sl-sk-line w100" }),
      el("div", { class: "sl-sk-line w85" })
    ),
    el("div", { class: "sl-sk-card" },
      el("div", { class: "sl-sk-line w45" }),
      el("div", { class: "sl-sk-line w95" }),
      el("div", { class: "sl-sk-line w75" })
    )
  );

  box.append(
    el("div", { class: "sl-orb-wrap" },
      el("div", { class: "sl-orb-ring" }),
      el("div", { class: "sl-orb-core", html: ICONS[meta.icon] || ICONS.sparkle })
    ),
    statusEl,
    phraseEl,
    el("div", { class: "sl-bar-wrap" },
      el("div", { class: "sl-bar" }, barFill),
      pctEl
    ),
    msWrap,
    skeleton
  );

  if (onCancel) {
    box.append(el("div", { style: "margin-top:18px;" },
      el("button", {
        type: "button",
        class: "secondary",
        style: "min-height:38px;padding:6px 18px;border-radius:99px;font-size:13px;",
        text: "إلغاء والرجوع",
        onclick: onCancel
      })
    ));
  }

  containerEl.append(box);

  let phraseIdx = 0;
  let timer = setInterval(() => {
    phraseIdx = (phraseIdx + 1) % phrases.length;
    phraseEl.textContent = phrases[phraseIdx];
  }, 3000);

  return {
    update({ pct, status, activeMilestone } = {}) {
      if (typeof pct === "number") {
        const clamped = Math.max(4, Math.min(100, Math.round(pct)));
        barFill.style.width = `${clamped}%`;
        pctEl.textContent = `${clamped}%`;
      }
      if (status) statusEl.textContent = status;
      const msIdx = typeof activeMilestone === "number"
        ? activeMilestone
        : (typeof pct === "number" ? (pct >= 78 ? 2 : pct >= 30 ? 1 : 0) : -1);
      if (msIdx >= 0) {
        for (const mEl of msWrap.querySelectorAll(".sl-ms")) {
          const i = Number(mEl.dataset.msIdx);
          mEl.classList.toggle("done", i < msIdx);
          mEl.classList.toggle("active", i === msIdx);
        }
      }
    },
    stop() {
      if (timer) { clearInterval(timer); timer = null; }
    }
  };
}
