/**
 * Deterministic PRNG utilities powered by Mulberry32.
 * All simulation and match rolls flow through `createRNG` so every match
 * can be replayed cleanly from its stored 32-bit unsigned seed.
 */

export function hashSeed(input) {
  const str = String(input ?? "");
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function generateSeed() {
  return (Math.random() * 0x100000000) >>> 0;
}

export function normalizeSeed(seed) {
  if (typeof seed === "number" && Number.isFinite(seed)) {
    return seed >>> 0;
  }
  if (typeof seed === "string" && seed.trim() !== "") {
    const trimmed = seed.trim();
    if (/^-?\d+$/.test(trimmed)) {
      return Number(trimmed) >>> 0;
    }
    return hashSeed(trimmed);
  }
  return generateSeed();
}

export function mulberry32(seed) {
  let state = normalizeSeed(seed);
  return function next() {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createRNG(seed) {
  const normalizedSeed = normalizeSeed(seed);
  const next = mulberry32(normalizedSeed);

  function float(min = 0, max = 1) {
    return min + next() * (max - min);
  }

  function int(min, max) {
    const lo = Math.ceil(Math.min(min, max));
    const hi = Math.floor(Math.max(min, max));
    return Math.floor(next() * (hi - lo + 1)) + lo;
  }

  function pick(list) {
    if (!Array.isArray(list) || list.length === 0) return undefined;
    return list[Math.floor(next() * list.length)];
  }

  function chance(probability) {
    return next() < probability;
  }

  return {
    seed: normalizedSeed,
    next,
    float,
    int,
    pick,
    chance,
  };
}

// ---------------------------------------------------------------------------
// Semente da carreira: tudo que é sorteado fora da partida do usuário (jogos
// da IA, copas, lesões, propostas, treino, seleções, evolução de temporada)
// usa um RNG derivado desta semente + uma chave estável do evento (data,
// rodada, fase, id do jogador). Mesma carreira + mesmas ações = mesmos
// resultados, sem precisar gravar contador de sorteios.
// ---------------------------------------------------------------------------
let activeCareerSeed = null;

// Semente gravada no save; saves antigos (sem careerSeed) derivam uma semente
// fixa dos dados da carreira.
export function careerSeedFor(coach) {
  if (!coach) return null;
  const stored = coach.careerSeed;
  const valid =
    (typeof stored === "number" && Number.isFinite(stored)) ||
    (typeof stored === "string" && stored.trim() !== "");
  if (valid) return normalizeSeed(stored);
  return hashSeed(
    [coach.teamFile, coach.teamName, coach.name, coach.startDate, coach.currentDate].join("|"),
  );
}

export function setCareerSeed(seed) {
  activeCareerSeed = seed === undefined || seed === null ? null : normalizeSeed(seed);
}

export function getCareerSeed() {
  return activeCareerSeed;
}

export function careerRNG(...parts) {
  const base = activeCareerSeed ?? 0;
  return createRNG(hashSeed([base, ...parts].map((x) => String(x ?? "")).join("|")));
}
