// Exportação PNG da Prancheta.
// O html2canvas 1.4 não entende a cor que o navegador calcula para `color-mix(in srgb …)`
// (`color(srgb r g b / a)`) e abortava a exportação. Na cópia que ele desenha, as cores
// calculadas passam para rgba(); a página de verdade não é tocada.

const SRGB_COLOR_RE = /color\(srgb\s+([-\d.e]+)\s+([-\d.e]+)\s+([-\d.e]+)(?:\s*\/\s*([-\d.e]+%?))?\s*\)/gi;

const clamp255 = (v) => Math.max(0, Math.min(255, Math.round(Number(v) * 255)));

/** Troca toda ocorrência de color(srgb r g b / a) num valor de CSS por rgba(). */
export function srgbColorToRgba(value) {
  if (typeof value !== "string" || !value.includes("color(")) return value;
  return value.replace(SRGB_COLOR_RE, (_m, r, g, b, a) => {
    let alpha = a === undefined ? 1 : a.endsWith("%") ? parseFloat(a) / 100 : Number(a);
    if (!Number.isFinite(alpha)) alpha = 1;
    alpha = Math.max(0, Math.min(1, alpha));
    return `rgba(${clamp255(r)}, ${clamp255(g)}, ${clamp255(b)}, ${+alpha.toFixed(3)})`;
  });
}

const COLOR_PROPS = [
  "color",
  "background-color",
  "background-image",
  "border-top-color",
  "border-right-color",
  "border-bottom-color",
  "border-left-color",
  "outline-color",
  "box-shadow",
  "text-shadow",
  "text-decoration-color",
  "fill",
  "stroke",
  "caret-color",
  "column-rule-color",
];

/** Fixa na cópia, como estilo próprio, as cores calculadas que o html2canvas não lê. */
export function inlineParsableColors(root, view = root?.ownerDocument?.defaultView) {
  if (!root || !view?.getComputedStyle) return 0;
  let fixed = 0;
  const nodes = [root, ...root.querySelectorAll("*")];
  for (const el of nodes) {
    const cs = view.getComputedStyle(el);
    for (const prop of COLOR_PROPS) {
      const val = cs.getPropertyValue(prop);
      if (val && val.includes("color(")) {
        el.style.setProperty(prop, srgbColorToRgba(val), "important");
        fixed++;
      }
    }
  }
  return fixed;
}

export async function exportPitchPng({ html2canvasFn = globalThis.html2canvas, formation = "4-3-3" } = {}) {
  const pitch = document.getElementById("pitch");
  if (!pitch || typeof html2canvasFn !== "function") return null;
  const canvas = await html2canvasFn(pitch, {
    backgroundColor: "#112610",
    scale: 2,
    onclone: (doc) => {
      const clone = doc.getElementById("pitch");
      inlineParsableColors(clone, doc.defaultView);
    },
  });
  const link = document.createElement("a");
  link.download = `Tatica_${formation}.png`;
  link.href = canvas.toDataURL("image/png");
  link.click();
  return { width: canvas.width, height: canvas.height, href: link.href };
}
