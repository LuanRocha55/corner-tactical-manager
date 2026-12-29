// Como os jogadores dos outros clubes envelhecem, se aposentam e dão lugar a jovens.
// Nada disto é gravado: a mesma semente e o mesmo número de temporadas dão o mesmo elenco,
// por isso o save não cresce. Sem DOM e sem Storage. Ver docs/ELENCOS_DOS_CLUBES.md.
import { calculateMarketValue, isGoalkeeper, normalizeStr } from "./appUtils.js";
import { careerRNG } from "./rng.js";
import { YOUTH_ID, substituteFor } from "./clubMoves.js";

const PEAK_AGE = 27; // até aqui o jogador cresce
const DECLINE_AGE = 33; // mesma idade em que o elenco do usuário começa a cair
const YOUTH_EDGE = 1; // compensa os anos em que o jovem ainda não joga; medido em 32 temporadas

/** Chance de a próxima temporada ser a última, pela idade e pelo desgaste da posição. */
export function getRetirementChance(player) {
  const position = player.aptitude?.[0];
  const age = Number(player.age) || 25;
  let firstAge = 34;
  if (isGoalkeeper(player)) firstAge = 37;
  else if (position === "ZE" || position === "ZD") firstAge = 35;
  else if (["LE", "LD", "ME", "MD", "PE", "PD"].includes(position)) firstAge = 33;
  return age < firstAge ? 0 : Math.min(100, 8 + (age - firstAge) * 12) / 100;
}

/** Quanto se cresce num ano: o mesmo ritmo médio do elenco do usuário, menor perto do topo. */
const yearlyGrowth = (ovr, age) => (age <= 23 ? 1.5 : age <= PEAK_AGE ? 0.5 : 0) * Math.max(0, Math.min(1, (96 - ovr) / 18));

/** Nível a que o jogador deve chegar no auge. Quem já passou dele fica no que tem. */
export function potentialOf(player) {
  let ovr = Number(player.baseOvr ?? player.ovr ?? player.rating) || 70;
  if (Number(player.academyPotentialOvr)) return Math.max(ovr, Number(player.academyPotentialOvr));
  for (let age = Number(player.age) || 25; age <= PEAK_AGE; age++) ovr += yearlyGrowth(ovr, age);
  return ovr;
}

/** Um aniversário. `u`: sorteio de 0 a 1. */
function birthday(p, u) {
  if (p.age <= PEAK_AGE) p.exact += Math.max(0, (p.peak - p.exact) / (PEAK_AGE + 1 - p.age)) * (0.5 + u);
  else if (p.age >= DECLINE_AGE) p.exact -= u * 2;
  p.exact = Math.max(40, Math.min(99, p.exact));
  p.age++;
}

const POOL_DEFAULT = { first: ["Lucas", "Daniel", "Martin", "Leo", "Adam"], last: ["Silva", "Costa", "Martin", "Santos", "Lopes"] };

/** Jovem que ocupa a vaga: chega cru, e no auge fica perto do nível original dela. É o que segura as ligas. */
function youngster(root, gen, rng, pool, taken) {
  const peak = Math.max(48, Math.min(94, root.exact + YOUTH_EDGE + (rng.next() + rng.next() - 1) * 6));
  const age = 17 + Math.floor(rng.next() * 3);
  const f = pool.first, l = pool.last;
  let a = Math.floor(rng.next() * f.length), b = Math.floor(rng.next() * l.length), name;
  for (let guard = 0; guard < f.length * l.length; guard++) {
    name = `${f[a]} ${l[b]}`;
    if (!taken.has(normalizeStr(name))) break;
    b = (b + 1) % l.length;
    if (b === 0) a = (a + 1) % f.length;
  }
  return { id: root.id + gen * YOUTH_ID, name, age, peak, exact: Math.max(42, peak - (PEAK_AGE + 1 - age) * 1.25), aptitude: root.aptitude, gen };
}

/**
 * O elenco original de um clube `seasons` temporadas depois. Serve para o elenco resumido e
 * para o completo: só os campos presentes mudam. `pool`: { first, last } com nomes do país.
 */
export function ageSquad(file, players, seasons, pool = POOL_DEFAULT) {
  if (!(seasons > 0)) return players;
  // Só os nomes originais: um jovem não pode mudar de nome quando outro surge depois.
  const taken = new Set(players.filter(Boolean).map((p) => normalizeStr(p.name)));
  return players.filter(Boolean).map((p) => {
    const rng = careerRNG("world-age", file, p.id);
    const exact = Number(p.ovr ?? p.rating) || 70;
    const potential = potentialOf(p);
    // Promessa que falha ou surpreende: até 4 pontos, conforme o quanto ainda faltava crescer.
    const swing = Math.min(4, (potential - exact) * 0.5) * (rng.next() * 2 - 1);
    const root = { id: p.id, name: p.name, age: Number(p.age) || 25, exact, peak: Math.max(exact, potential + swing), aptitude: p.aptitude, gen: 0 };
    let now = { ...root }, leaving = false;
    for (let s = 1; s <= seasons; s++) {
      if (leaving) {
        now = youngster(root, now.gen + 1, rng, pool, taken);
        leaving = false;
        continue;
      }
      birthday(now, rng.next());
      leaving = rng.next() < getRetirementChance(now);
    }
    return reshape(p, now, pool);
  });
}

const shiftAll = (stats, delta) => Object.fromEntries(Object.entries(stats).map(([k, v]) => [k, Number.isFinite(v) ? Math.max(1, Math.min(99, Math.round(v + delta))) : v]));

/** Aplica idade e força novas ao registro, resumido ou completo. */
function reshape(p, now, pool = null) {
  const before = Number(p.ovr ?? p.rating) || 70;
  const ovr = Math.round(now.exact);
  const real = Number(p.marketValue) || 0;
  const out = { ...p, id: now.id, name: now.name, age: now.age, ovr, marketValue: calculateMarketValue(ovr, now.age) };
  // Mantém o quanto o valor real do jogador foge da fórmula do jogo.
  if (real && !now.gen) out.marketValue = Math.round(out.marketValue * (real / calculateMarketValue(before, Number(p.age) || 25)));
  if (p.rating !== undefined) out.rating = ovr;
  if (p.baseOvr !== undefined) out.baseOvr = ovr;
  for (const key of ["stats", "detailedStats"]) if (p[key]) out[key] = shiftAll(p[key], ovr - before);
  if (now.gen) {
    out.academyPotentialOvr = Math.round(now.peak);
    if (p.stats) {
      out.academyPotential = [Math.max(ovr, out.academyPotentialOvr - 4), Math.min(99, out.academyPotentialOvr + 4)];
      out.playstyles = [];
      if (pool?.nationality) out.nationality = pool.nationality;
      out.captain = false;
    }
  }
  return out;
}

/** Uma temporada na vida de quem você vendeu: muda `player`; true quando ele se aposenta. */
export function ageSold(player, year) {
  if (player.leaving) return true;
  const rng = careerRNG("world-age-sold", player.id, year);
  const now = { id: player.id, name: player.name, age: Number(player.age) || 25, exact: Number(player.ovr) || 70, peak: potentialOf(player), aptitude: player.aptitude, gen: 0 };
  birthday(now, rng.next());
  Object.assign(player, reshape(player, now));
  if (rng.next() < getRetirementChance(player)) player.leaving = true;
  return false;
}

/** Refaz os 11 titulares com quem está melhor, mantendo as posições do time original. */
export function pickStarters(players, positions) {
  const left = new Set(players);
  const eleven = positions.flatMap((pos) => {
    const best = substituteFor(pos, [...left]);
    left.delete(best);
    return best ? [best] : [];
  });
  return [...eleven.map((p) => ({ ...p, status: "titular" })), ...[...left].map((p) => ({ ...p, status: "reserva" }))];
}
