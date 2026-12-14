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

export const GRASS_COLOR = "#0a2417";
export const DISPLAY_LIGHTEN_TARGET = "#f1f5f9";
export const DISPLAY_MIN_CONTRAST = 3;
export const DISPLAY_MIN_DISTANCE = 90;

function linearizedChannel(value) {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function relativeLuminance(value) {
  const rgb = parseColorToRgb(value);
  if (!rgb) return 0;
  return (
    0.2126 * linearizedChannel(rgb.r) +
    0.7152 * linearizedChannel(rgb.g) +
    0.0722 * linearizedChannel(rgb.b)
  );
}

export function contrastRatio(a, b) {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

function rgbToHex({ r, g, b }) {
  const part = (v) =>
    Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${part(r)}${part(g)}${part(b)}`;
}

export function lightenTowardTarget(value, t) {
  const from = parseColorToRgb(value) || parseColorToRgb(FALLBACK_KIT_COLOR);
  const to = parseColorToRgb(DISPLAY_LIGHTEN_TARGET);
  const k = Math.max(0, Math.min(1, Number(t) || 0));
  return rgbToHex({
    r: from.r + (to.r - from.r) * k,
    g: from.g + (to.g - from.g) * k,
    b: from.b + (to.b - from.b) * k,
  });
}

export function ensureContrastOnGrass(value) {
  const base = parseColorToRgb(value) ? value : FALLBACK_KIT_COLOR;
  if (contrastRatio(base, GRASS_COLOR) >= DISPLAY_MIN_CONTRAST) return rgbToHex(parseColorToRgb(base));
  for (let step = 1; step <= 100; step++) {
    const candidate = lightenTowardTarget(base, step / 100);
    if (contrastRatio(candidate, GRASS_COLOR) >= DISPLAY_MIN_CONTRAST) return candidate;
  }
  return rgbToHex(parseColorToRgb(DISPLAY_LIGHTEN_TARGET));
}

export function resolveDisplayColors(userKit, oppKit) {
  const base = resolveKitColors(userKit, oppKit);
  const userColor = ensureContrastOnGrass(base.userColor);
  let oppColor = ensureContrastOnGrass(base.oppColor);
  if (colorDistance(userColor, oppColor) < DISPLAY_MIN_DISTANCE) {
    const secondary = oppKit?.reserve || FALLBACK_KIT_COLOR;
    let candidate = ensureContrastOnGrass(secondary);
    for (let step = 0; step <= 100 && colorDistance(userColor, candidate) < DISPLAY_MIN_DISTANCE; step++) {
      candidate = lightenTowardTarget(secondary, step / 100);
      if (contrastRatio(candidate, GRASS_COLOR) < DISPLAY_MIN_CONTRAST) continue;
    }
    if (colorDistance(userColor, candidate) >= DISPLAY_MIN_DISTANCE) {
      oppColor = candidate;
    } else {
      candidate = ensureContrastOnGrass(FALLBACK_KIT_COLOR);
      for (let step = 0; step <= 100 && colorDistance(userColor, candidate) < DISPLAY_MIN_DISTANCE; step++) {
        candidate = lightenTowardTarget(FALLBACK_KIT_COLOR, step / 100);
      }
      oppColor = candidate;
    }
  }
  return { userColor, oppColor };
}
