// Mercado entre os outros clubes: quem precisa, quem pode pagar e quem aceita vender.
// Regras puras sobre elencos resumidos; clubRosters.js lê, grava e avisa.
// Regras e medições: docs/ELENCOS_DOS_CLUBES.md.
import { parseGameDate, toGameDateStr, isTransferWindowOpen, transferWindowCloseDate, calculateMarketValue } from "./appUtils.js";
import { careerRNG, hashSeed } from "./rng.js";
import { primaryPosition } from "./squadGroups.js";
import { potentialOf } from "./clubAging.js";

export const FIRST_WORLD_ID = 1000001; // ids de quem mudou de clube sozinho
export const MIN_CLUB = 16; // abaixo disto o clube contrata com urgência
const MAX_CLUB = 32;
const TRADER_MIN = 20; // com menos que isto ninguém vende
const LOWEST = 9; // ninguém contrata quem está tão abaixo do nível do clube
const STARTER_LEAVES = 30; // % dos titulares abertos a sair em cada janela
const PROSPECT_AGE = 23; // até esta idade um clube maior compra pelo potencial
const DRIFT = 1.5; // quanto a força pode se afastar da original, para cima ou para baixo

// Setores: vagas no time e quantos o clube quer ter.
export const SECTORS = {
  GOL: { slots: 1, depth: 2 },
  LAT: { slots: 2, depth: 3 },
  ZAG: { slots: 2, depth: 4 },
  MEI: { slots: 3, depth: 6 },
  ATA: { slots: 3, depth: 5 },
};
const SECTOR_OF = { GOL: "GOL", LE: "LAT", LD: "LAT", ZE: "ZAG", ZD: "ZAG", PE: "ATA", PD: "ATA", CA: "ATA", SA: "ATA" };
export const sectorOf = (p) => SECTOR_OF[primaryPosition(p)] || "MEI";

const DAY = 86400000;
const dayNumber = (iso) => Math.round(Date.UTC(...((d) => [d.getFullYear(), d.getMonth(), d.getDate()])(parseGameDate(iso))) / DAY);
const isoOfDay = (n) => new Date(n * DAY).toISOString().slice(0, 10);
export const weekOf = (iso) => Math.floor(dayNumber(iso) / 7);

/** Primeiro dia da janela aberta em `date`. */
export function windowStart(date, calendarType) {
  const d = parseGameDate(date);
  let first = null;
  for (let i = 0; i < 12; i++) {
    const day = toGameDateStr(new Date(d.getFullYear(), d.getMonth() - i, 1, 12));
    if (!isTransferWindowOpen(day, calendarType)) break;
    first = day;
  }
  return first;
}
/**
 * Semanas de janela entre a última processada e hoje: [{ week, date }]. Sem nenhuma processada,
 * desde a abertura da janela: o mundo não pode depender do dia em que a primeira tela abriu.
 */
export function dueWeeks(lastWeek, today, calendarType) {
  const now = weekOf(today);
  const first = Number.isFinite(lastWeek) ? lastWeek + 1 : weekOf(windowStart(today, calendarType) || today);
  const from = Math.max(first, now - 60);
  const out = [];
  for (let week = from; week <= now; week++) {
    let day = week === now ? dayNumber(today) : week * 7 + 6;
    // Semana que passou do fim da janela: vale o último dia em que ela estava aberta.
    while (day > week * 7 && !isTransferWindowOpen(isoOfDay(day), calendarType)) day--;
    if (isTransferWindowOpen(isoOfDay(day), calendarType)) out.push({ week, date: isoOfDay(day) });
  }
  return out;
}

/** Verba de uma janela: acompanha o tamanho original do clube, não o momento. */
export function windowBudget(level) {
  return calculateMarketValue(level, 28) * (1 + Math.max(0, level - 72) * 0.12);
}

const byOvr = (a, b) => b.ovr - a.ovr || (a.age || 25) - (b.age || 25) || (a.key < b.key ? -1 : 1);

function analyse(club) {
  club.sector = {};
  for (const s in SECTORS) club.sector[s] = [];
  for (const p of club.players) club.sector[p.sector].push(p);
  let sum = 0, n = 0;
  for (const s in SECTORS) {
    const list = club.sector[s].sort(byOvr);
    for (const p of list.slice(0, SECTORS[s].slots)) { sum += p.ovr; n++; }
  }
  club.avg = n ? sum / n : 0;
  return club;
}
/** Melhor time possível por setor; medida de força usada no mercado. */
export const strengthOf = (players) => analyse({ players: players.map((p) => ({ ...p, sector: sectorOf(p) })) }).avg;

/**
 * Prepara os clubes. `clubs`: [{ file, name, league, country, base, players }], com
 * `base` = força do elenco original e jogadores { key, id, name, ovr, age, aptitude, marketValue, locked }.
 * `start`: primeiro dia da janela, ou "" com ela fechada.
 * `cash`: { arquivo: quanto entrou (+) ou saiu (−) nesta janela }.
 */
export function buildWorld(clubs, cash = {}, start = "") {
  const world = { start, clubs: new Map(), pool: {}, cash: { ...cash } };
  for (const s in SECTORS) world.pool[s] = [];
  for (const c of clubs) {
    const club = { ...c };
    club.players = c.players.map((p) => ({ ...p, sector: sectorOf(p), club }));
    analyse(club);
    world.clubs.set(club.file, club);
    for (const p of club.players) world.pool[p.sector].push(p);
  }
  return world;
}
const fundsOf = (world, club) => windowBudget(club.base) + (world.cash[club.file] || 0);
const isStarter = (club, p) => club.sector[p.sector].indexOf(p) < SECTORS[p.sector].slots;
const worstStarter = (club, s) => club.sector[s][SECTORS[s].slots - 1]?.ovr ?? 0;

/** Preço pedido, ou null se o clube não vende. */
function askingPrice(p, start) {
  const seller = p.club;
  if (p.locked || seller.players.length <= TRADER_MIN) return null;
  const list = seller.sector[p.sector];
  if (list.length <= SECTORS[p.sector].depth - 1) return null;
  if (!isStarter(seller, p)) return p.marketValue;
  if (hashSeed(`${start}|${p.key}`) % 100 >= STARTER_LEAVES) return null;
  const next = list[SECTORS[p.sector].slots]?.ovr ?? 0;
  if (seller.avg - (p.ovr - next) / 11 < seller.base - DRIFT) return null;
  return p.marketValue * 1.35;
}

function transfer(world, p, buyer, fee, out, date) {
  const seller = p.club;
  seller.players = seller.players.filter((x) => x !== p);
  world.cash[seller.file] = (world.cash[seller.file] || 0) + fee;
  world.cash[buyer.file] = (world.cash[buyer.file] || 0) - fee;
  p.club = buyer;
  p.locked = true;
  buyer.players.push(p);
  analyse(seller);
  analyse(buyer);
  out.push({ key: p.key, name: p.name, ovr: p.ovr, pos: primaryPosition(p), from: seller.file, to: buyer.file, fee: Math.round(fee), date });
}

/** Uma contratação para o setor `s`; false quando não há negócio possível. */
function buyFor(world, club, s, rng, out, date, urgent) {
  const funds = fundsOf(world, club);
  const floor = worstStarter(club, s);
  let best = null, bestScore = -Infinity, bestFee = 0;
  // Um deslocamento por clube no desempate, sem um sorteio para cada candidato.
  const salt = rng.int(0, 9973);
  for (const p of world.pool[s]) {
    if (p.club === club || p.locked || p.marketValue > funds) continue;
    const gain = p.ovr - floor;
    if (p.ovr < club.base - LOWEST || p.ovr > club.base + 3 || (!urgent && gain < 1)) continue;
    // Titular não desce para um clube bem menor.
    if (isStarter(p.club, p) && club.base < p.club.base - 1) continue;
    if (club.avg + Math.max(0, gain) / 11 > club.base + DRIFT) continue;
    const fee = askingPrice(p, world.start);
    if (fee === null || fee > funds) continue;
    const near = p.club.league === club.league ? 3.5 : p.club.country === club.country ? 3 : 0;
    const score = Math.min(gain, 5) + near - Math.max(0, (p.age || 25) - 29) * 0.4 - (fee / funds) * 1.5 + ((p.id * 7919 + salt * 31) % 997) / 332;
    if (score > bestScore) { best = p; bestScore = score; bestFee = fee; }
  }
  if (!best) return false;
  transfer(world, best, club, bestFee, out, date);
  return true;
}

/** Setores do mais carente ao mais forte, medidos contra o próprio time. */
function weakestSectors(club) {
  const need = (s) => {
    const { slots, depth } = SECTORS[s];
    const list = club.sector[s];
    const starters = list.slice(0, slots);
    const mean = starters.length ? starters.reduce((a, p) => a + p.ovr, 0) / slots : 0;
    return club.avg - mean + Math.max(0, depth - list.length) * 1.5;
  };
  return Object.keys(SECTORS).map((s) => [need(s), s]).sort((a, b) => b[0] - a[0] || (a[1] < b[1] ? -1 : 1)).map((x) => x[1]);
}

const isShort = (club) => club.players.length < Math.min(MIN_CLUB, club.originalSize) || (club.originalKeepers > 0 && !club.sector.GOL.length);

/**
 * Clubes com elenco curto: primeiro os jogadores sem clube, a qualquer data; depois o
 * mercado, com a janela aberta. O que ainda faltar é completado pela base na leitura.
 * Devolve { deals, signings }, com signings = [{ faId, to }].
 */
export function coverShortages(world, { date, open, freeAgents = [], seed = date }) {
  const deals = [], signings = [];
  const free = [...freeAgents];
  for (const club of world.clubs.values()) {
    if (!isShort(club)) continue;
    const rng = careerRNG("world-short", seed, club.file);
    for (let guard = 0; guard < MIN_CLUB && isShort(club); guard++) {
      const noKeeper = club.originalKeepers > 0 && !club.sector.GOL.length;
      const sectors = noKeeper ? ["GOL"] : weakestSectors(club);
      const suits = (p, sector) => p.sector === sector && p.ovr >= club.base - LOWEST && p.ovr <= club.base + 4;
      const pick = sectors.map((sector) => free.filter((p) => suits(p, sector)).sort(byOvr)[0]).find(Boolean);
      if (pick) {
        free.splice(free.indexOf(pick), 1);
        club.players.push({ ...pick, club, locked: true });
        analyse(club);
        signings.push({ faId: pick.faId, to: club.file });
      } else if (!open || !sectors.some((sector) => buyFor(world, club, sector, rng, deals, date, true))) {
        break;
      }
    }
  }
  return { deals, signings };
}

/** Uma semana de janela. Cada clube vai ao mercado uma vez por janela; o enfraquecido, toda semana. */
export function runWeek(world, { week, date, calendarType }) {
  const start = windowStart(date, calendarType);
  const weeks = weekOf(transferWindowCloseDate(date, calendarType)) - weekOf(start) + 1;
  const now = week - weekOf(start);
  const deals = [];
  const order = [...world.clubs.values()]
    .filter((c) => c.players.length >= 14)
    .filter((c) => c.avg < c.base - 0.8 || hashSeed(`${start}|${c.file}`) % weeks === now)
    .map((c) => [hashSeed(`${week}|${c.file}`), c])
    .sort((a, b) => a[0] - b[0] || (a[1].file < b[1].file ? -1 : 1));
  for (const [, club] of order) {
    const rng = careerRNG("world-market", week, club.file);
    const weak = club.avg < club.base - 0.3;
    if (!weak && !rng.chance(0.75)) continue;
    const wanted = weak ? 3 : rng.int(1, 2);
    let bought = 0;
    for (const s of weakestSectors(club).slice(0, 3)) {
      if (bought >= wanted || club.players.length >= MAX_CLUB) break;
      if (buyFor(world, club, s, rng, deals, date, false)) bought++;
    }
  }
  return deals;
}

/**
 * Clube que ficaria com um jogador oferecido por `price`: precisa de interesse, vaga no elenco
 * e verba. Interessa a clubes do nível dele, onde jogaria, e, se for jovem, a clubes do nível
 * que ele deve alcançar (`prospect`). `home`: { league, country } do clube dele, que têm
 * preferência. null quando ninguém quer.
 */
export function findInterested(world, player, price, seed, { home = null, exclude = [] } = {}) {
  const s = sectorOf(player);
  const ovr = Number(player.ovr) || 70;
  const potential = (Number(player.age) || 25) <= PROSPECT_AGE ? potentialOf(player) : ovr;
  const offers = [];
  for (const club of world.clubs.values()) {
    if (exclude.includes(club.name) || club.players.length < 14 || club.players.length >= MAX_CLUB || fundsOf(world, club) < price) continue;
    // Craque só interessa a clube à altura, mas os maiores sempre podem.
    if (ovr > club.base + 5 && club.base < 83) continue;
    const gain = ovr - worstStarter(club, s);
    const missing = club.sector[s].length < SECTORS[s].depth && ovr >= club.base - 5;
    const plays = ovr >= club.base - LOWEST && (gain >= 1 || missing);
    const prospect = !plays && ovr >= club.base - 14 && potential >= club.base + 1;
    if (!plays && !prospect) continue;
    const level = prospect ? potential : ovr;
    const near = !home ? 0 : club.league === home.league ? 1.5 : club.country === home.country ? 1 : 0;
    offers.push([near + (missing || prospect ? 1 : 0) + club.base / 20 - Math.abs(level - club.base) * 0.6, club, prospect]);
  }
  offers.sort((a, b) => b[0] - a[0] || (a[1].file < b[1].file ? -1 : 1));
  const pick = careerRNG("world-offer", seed).pick(offers.slice(0, 14));
  return pick ? { file: pick[1].file, name: pick[1].name, prospect: pick[2], potential, funds: fundsOf(world, pick[1]) } : null;
}
