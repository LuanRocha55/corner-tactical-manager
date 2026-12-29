const TOAST_ICONS = {
  error: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9 9l6 6M15 9l-6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  warning: '<path d="M12 3L2 20h20L12 3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 9v5M12 17h.01" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  success: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 12.5l2.7 2.7L16.5 9.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
  info: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 11v5M12 8h.01" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
};

export function showToast(msg, variant = "info", duration = 3500) {
  if (typeof document === "undefined" || !document.body || typeof document.createElement !== "function") {
    return;
  }

  let container = document.getElementById("appToastContainer");
  if (!container) {
    container = document.createElement("div");
    container.id = "appToastContainer";
    container.className = "app-toast-container";
    container.setAttribute?.("role", "status");
    container.setAttribute?.("aria-live", "polite");
    document.body.appendChild(container);
  }

  while (container.children.length >= 3) {
    container.firstChild.remove();
  }

  const toast = document.createElement("div");
  toast.className = `app-toast app-toast-${variant}`;
  const iconPath = TOAST_ICONS[variant] || TOAST_ICONS.info;
  const text = String(msg || "").replace(/[<>&"']/g, (ch) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&#39;" })[ch]);
  toast.innerHTML = `<svg class="ui-svg-icon" viewBox="0 0 24 24" width="15" height="15" style="margin-right:6px;" aria-hidden="true">${iconPath}</svg><span>${text}</span>`;
  container.appendChild(toast);

  const dismiss = () => {
    toast.classList.add("app-toast-hide");
    setTimeout(() => {
      if (toast.parentNode) toast.remove();
    }, 250);
  };

  setTimeout(dismiss, Math.max(1200, Number(duration) || 3500));
}

export function dbgToast(msg, bg = "#222", duration = 4000) {
  console.log("[DBG]", msg);
  const str = String(msg || "");
  if (bg === "#8b0000" || /^erro\b/i.test(str)) {
    showToast(str, "error", Math.max(4500, Number(duration) || 4500));
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("dbgToast", (e) => {
    dbgToast(e?.detail?.msg, e?.detail?.color);
  });
}
