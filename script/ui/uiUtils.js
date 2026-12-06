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
  toast.textContent = String(msg || "");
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
  if (bg === "#8b0000" || str.startsWith("❌")) {
    showToast(str, "error", Math.max(4500, Number(duration) || 4500));
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("dbgToast", (e) => {
    dbgToast(e?.detail?.msg, e?.detail?.color);
  });
}
