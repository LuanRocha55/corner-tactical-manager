export function fnv1a32(str) {
  let hash = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    hash ^= s.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function deriveVisualSeed(careerSeed, minute, kind) {
  return fnv1a32(`${careerSeed}:${minute}:${kind}`);
}

export function createVisualRandom(careerSeed, minute, kind) {
  const next = mulberry32(deriveVisualSeed(careerSeed, minute, kind));
  return {
    next,
    between(min, max) {
      return min + next() * (max - min);
    },
    int(min, max) {
      return Math.floor(min + next() * (max - min + 1));
    },
    pick(arr) {
      if (!arr || arr.length === 0) return null;
      return arr[Math.floor(next() * arr.length) % arr.length];
    },
    chance(p) {
      return next() < p;
    },
  };
}
