// Uma escala só para todas as telas. As telas foram desenhadas em 1366x768; --ui diz
// quanto a janela é maior que isso, pela menor das duas proporções. Antes cada grupo de
// telas crescia por uma regra própria, em degraus, e umas ficavam 50% maiores que outras.
export function uiScale(width, height) {
  const fit = Math.min(width / 1366, height / 768) * 0.92;
  return Math.round(Math.min(2, Math.max(1, fit)) * 1000) / 1000;
}

export function installUiScale() {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const apply = () => document.documentElement?.style?.setProperty?.("--ui", String(uiScale(window.innerWidth, window.innerHeight)));
  apply();
  window.addEventListener?.("resize", apply);
}
