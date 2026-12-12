export const FALLBACK_KIT_COLOR = "#64748b";
export const KIT_SIMILARITY_THRESHOLD = 90;

export function parseColorToRgb(value) {
  if (typeof value !== "string") return null;
  const s = value.trim();
  const hex = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    let h = hex[1];
    if (h.length === 3) h = h.split("").map((c) => c + c).join("");
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
    };
  }
  const hsl = s.match(
    /^hsla?\(\s*([\d.]+)(?:deg)?\s*,\s*([\d.]+)%\s*,\s*([\d.]+)%(?:\s*,\s*[\d.]+)?\s*\)$/i,
  );
  if (hsl) {
    const h = (((parseFloat(hsl[1]) % 360) + 360) % 360) / 360;
    const sat = Math.min(100, Math.max(0, parseFloat(hsl[2]))) / 100;
    const lig = Math.min(100, Math.max(0, parseFloat(hsl[3]))) / 100;
    const hue2rgb = (p, q, t) => {
      let tt = t;
      if (tt < 0) tt += 1;
      if (tt > 1) tt -= 1;
      if (tt < 1 / 6) return p + (q - p) * 6 * tt;
      if (tt < 1 / 2) return q;
      if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
      return p;
    };
    const q = lig < 0.5 ? lig * (1 + sat) : lig + sat - lig * sat;
    const p = 2 * lig - q;
    return {
      r: Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
      g: Math.round(hue2rgb(p, q, h) * 255),
      b: Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
    };
  }
  return null;
}

export function colorDistance(a, b) {
  const ca = parseColorToRgb(a);
  const cb = parseColorToRgb(b);
  if (!ca || !cb) return Infinity;
  const dr = ca.r - cb.r;
  const dg = ca.g - cb.g;
  const db = ca.b - cb.b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

export function isSimilarColor(a, b, threshold = KIT_SIMILARITY_THRESHOLD) {
  return colorDistance(a, b) < threshold;
}

export function resolveKitColors(userKit, oppKit) {
  const userPrimary = userKit?.primary || FALLBACK_KIT_COLOR;
  const oppPrimary = oppKit?.primary || FALLBACK_KIT_COLOR;
  const oppReserve = oppKit?.reserve || null;
  let oppColor = oppPrimary;
  if (isSimilarColor(userPrimary, oppPrimary)) {
    if (oppReserve && !isSimilarColor(userPrimary, oppReserve)) {
      oppColor = oppReserve;
    } else if (!isSimilarColor(userPrimary, FALLBACK_KIT_COLOR)) {
      oppColor = FALLBACK_KIT_COLOR;
    } else {
      oppColor = FALLBACK_KIT_COLOR;
    }
  }
  return { userColor: userPrimary, oppColor };
}
