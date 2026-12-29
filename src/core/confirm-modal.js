// ==================== CORE: SLEEK IN-APP CONFIRMATION MODAL (REPLACES NATIVE window.confirm) ====================
import { el } from "./dom-utils.js";

export function confirmModal({
  title = "تأكيد الإجراء",
  message = "",
  confirmText = "تأكيد",
  cancelText = "إلغاء",
  danger = false
} = {}) {
  return new Promise(resolve => {
    const done = val => {
      document.removeEventListener("keydown", onKey);
      backdrop.remove();
      resolve(val);
    };
    const onKey = e => {
      if (e.key === "Escape") done(false);
    };

    const cancelBtn = el("button", {
      type: "button",
      class: "mia-cfm-btn ghost",
      text: cancelText,
      onclick: () => done(false)
    });
    const okBtn = el("button", {
      type: "button",
      class: "mia-cfm-btn " + (danger ? "danger" : "pri"),
      text: confirmText,
      onclick: () => done(true)
    });

    const card = el("div", { class: "mia-cfm-card", role: "alertdialog", "aria-modal": "true" },
      el("b", { class: "mia-cfm-title", text: title }),
      message ? el("p", { class: "mia-cfm-msg", text: message }) : null,
      el("div", { class: "mia-cfm-actions" }, cancelBtn, okBtn)
    );

    const backdrop = el("div", { class: "mia-cfm-bg no-print" }, card);
    backdrop.addEventListener("click", e => { if (e.target === backdrop) done(false); });
    document.addEventListener("keydown", onKey);
    document.body.appendChild(backdrop);
    okBtn.focus();
  });
}
