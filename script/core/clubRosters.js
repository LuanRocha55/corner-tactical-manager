// Lê o elenco atual de qualquer clube do save, faz o mundo andar a cada semana de janela e
// leva a mudança de força para a liga. Quem está onde: clubMoves.js. Regras do mercado
// entre os outros clubes: worldMarket.js.
import { Storage } from "./appStorage.js";
import { escapeHtml, isTransferWindowOpen, parseGameDate } from "./appUtils.js";
import { getLeagueInfo } from "./leagueCatalog.js";
import {
  applyMoves, asClubPlayer, bookFee, findByIdentity, findClubFile, isFemaleClub, locateMoves, movePlayer, movesKey, startersAverage,
} from "./clubMoves.js";
import {
  FIRST_WORLD_ID, buildWorld, coverShortages, dueWeeks, findInterested, runWeek, sectorOf, strengthOf, weekOf, windowStart,
} from "./worldMarket.js";
import { ageSold, ageSquad, pickStarters } from "./clubAging.js";
import { primaryPosition } from "./squadGroups.js";
import { moneyText } from "./dealDesk.js";
import { normalizeTeamName } from "../ui/uiGraphics.js";
import { synthesizeOpponentSquad } from "../match/matchEngine.js";

const LOG_MAX = 60; // maiores negócios do mundo guardados, além dos da sua liga
const countries = new Map();
const countryOf = (league) => countries.get(league) ?? countries.set(league, getLeagueInfo(league || "").country || league).get(league);
const NEWS_DAYS = 45;
const RECENT_DAYS = 330; // quem acabou de mudar de clube não muda de novo

async function context() {
  const [coach, teams, myFile, world] = await Promise.all([
    Storage.getCoachInfo(), Storage.getTeamsList(), Storage.getCurrentTeamFile(), Storage.getWorldMoves(),
  ]);
  return { coach, teams, myFile, world, female: isFemaleClub(teams.find((t) => t.file === myFile)) };
}
const keyOf = (coach, world) => `${movesKey(coach)}/${world?.rev || 0}`;
/** Muda sempre que algum elenco muda; chave de cache para as telas. */
export async function rostersKey() {
  const [coach, world] = await Promise.all([Storage.getCoachInfo(), Storage.getWorldMoves()]);
  return keyOf(coach, world);
}

// ------------------------------------------------------------ Um clube, completo

/** Elenco original: o da base atualizada do save, quando existe, ou o do arquivo. */
async function readOriginal(file, customs) {
  const entry = customs?.[file];
  const custom = Array.isArray(entry) ? { squad: entry } : entry;
  if (custom?.squad?.length) return { data: custom, squad: custom.squad, name: custom.name || null };
  const res = await fetch("data/teams/" + file, { cache: "no-store" });
  if (!res.ok) return null;
  const data = await res.json();
  return { data, squad: data.fullSquad || data.squad || [], name: data.matchInfo?.home || data.matchInfo?.away || null };
}

let namesPromise = null;
/** Nomes para os jovens, por nacionalidade (build_tools/build_world_index.js). */
function readNames() {
  namesPromise ??= fetch("data/youthNames.json", { cache: "no-store" })
    .then((res) => (res.ok ? res.json() : Promise.reject(new Error("data/youthNames.json não carregou"))))
    .catch((e) => { namesPromise = null; throw e; });
  return namesPromise;
}
/** O elenco de origem de um clube na temporada atual: mais velho, sem os aposentados e com os jovens. */
async function agingOf({ world, teams, female, myFile }) {
  const seasons = world?.seasons || 0;
  if (!seasons) return (file, squad) => squad;
  const names = await readNames();
  const leagueOf = new Map(teams.map((t) => [t.file, t.league]));
  const side = names[female ? "female" : "male"];
  return (file, squad) => {
    if (file === myFile) return squad;
    const nationality = names.leagues[leagueOf.get(file)];
    const pool = side[nationality] ? { ...side[nationality], nationality } : side.England;
    const starters = squad.filter((p) => p?.status === "titular").map(primaryPosition);
    return pickStarters(ageSquad(file, squad, seasons, pool), starters);
  };
}

/** { name, squad, data } com quem está no clube hoje, ou null se o clube não existe. */
export async function loadClubRoster(file) {
  const customs = await Storage.getCustomSquads();
  const original = await readOriginal(file, customs);
  if (!original) return null;
  const ctx = await context();
  const { coach, teams, female, world } = ctx;
  const age = await agingOf(ctx);
  const located = locateMoves(coach, { teams, female, world });
  const moves = located.get(file);
  const origins = [...new Set((moves?.arrivals || []).map((a) => a.origin))];
  const squads = new Map(await Promise.all(origins.map(async (o) => [o, age(o, (await readOriginal(o, customs).catch(() => null))?.squad || [])])));
  const arrivals = (moves?.arrivals || []).flatMap((a) => {
    const player = findByIdentity(squads.get(a.origin), a.originId, a.name);
    return player ? [{ ...asClubPlayer(player, a.id), movedFrom: `${a.origin}#${a.originId}` }] : [];
  });
  const team = teams.find((t) => t.file === file);
  return {
    ...original,
    name: original.name || team?.name || null,
    squad: applyMoves(coach, file, age(file, original.squad), {
      located,
      arrivals,
      youth: () => synthesizeOpponentSquad(`Base ${team?.name || file}`, (team?.ovr || 70) - 10),
    }),
  };
}

// ------------------------------------------------------------ Todos os clubes, resumidos

let indexPromise = null;
/** Uma linha de data/worldIndex.json (build_tools/build_world_index.js). */
export const expandIndexRow = ([id, name, ovr, age, value, positions, starter]) => ({
  id, name, ovr, age, marketValue: value * 1000, aptitude: positions.split(","), status: starter ? "titular" : "reserva",
});
function readIndex() {
  indexPromise ??= fetch("data/worldIndex.json", { cache: "no-store" })
    .then((res) => (res.ok ? res.json() : Promise.reject(new Error("data/worldIndex.json não carregou"))))
    .then((raw) => Object.fromEntries(Object.entries(raw).map(([file, rows]) => [file, rows.map(expandIndexRow)])))
    .catch((e) => { indexPromise = null; throw e; });
  return indexPromise;
}
const light = (p) => ({
  id: p.id, name: p.name, ovr: Number(p.ovr ?? p.rating) || 70, age: Number(p.age) || 25, marketValue: p.marketValue || 0, aptitude: p.aptitude || ["MC"], status: p.status,
});

/**
 * Elenco resumido de cada clube da modalidade da carreira, já na temporada atual e antes dos
 * negócios. O da base fica em ctx.original: a força dele é a referência do clube.
 */
async function lightBase(ctx) {
  const { teams, female } = ctx;
  const [index, customs, age] = await Promise.all([readIndex(), Storage.getCustomSquads(), agingOf(ctx)]);
  ctx.original = new Map();
  const base = new Map();
  for (const t of teams) {
    if (isFemaleClub(t) !== female) continue;
    const entry = customs?.[t.file];
    const custom = Array.isArray(entry) ? entry : entry?.squad;
    const squad = custom?.length ? custom.filter(Boolean).map(light) : index[t.file];
    if (!squad?.length) continue;
    ctx.original.set(t.file, squad);
    base.set(t.file, age(t.file, squad));
  }
  return base;
}
function lightPresent(ctx, base) {
  const located = locateMoves(ctx.coach, ctx);
  const present = new Map();
  for (const [file, squad] of base) {
    const arrivals = (located.get(file)?.arrivals || []).flatMap((a) => {
      const p = findByIdentity(base.get(a.origin) || [], a.originId, a.name);
      return p ? [{ ...p, id: a.id, status: "reserva", key: `${a.origin}#${a.originId}` }] : [];
    });
    present.set(file, applyMoves(ctx.coach, file, squad, { located, arrivals }));
  }
  return present;
}

/** O que os negócios da janela (os seus e os deles) já mexeram na verba de cada clube. */
function windowCash(ctx, start) {
  const cash = ctx.world?.cash?.start === start ? { ...ctx.world.cash.by } : {};
  for (const f of ctx.coach.clubMoves?.fees || []) {
    const file = f.file || findClubFile(f.club, ctx.teams, ctx.female);
    if (file && start && f.date >= start) cash[file] = (cash[file] || 0) + f.amount;
  }
  return cash;
}
function assemble(ctx, base, date) {
  const present = lightPresent(ctx, base);
  const today = parseGameDate(date);
  const recent = (iso) => iso && (today - parseGameDate(iso)) / 86400000 < RECENT_DAYS;
  const owing = new Set((ctx.coach.dealDesk?.sellOns || []).map((s) => s.id));
  const sold = new Map((ctx.coach.clubMoves?.in || []).map((e) => [e.player.id, e]));
  // Jogador numa negociação sua, ou com pré-contrato assinado, fica à sua espera.
  const reserved = new Set((ctx.coach.dealDesk?.deals || []).filter((d) => d.kind === "buy").map((d) => d.key));
  for (const c of ctx.coach.market?.preContracts || []) reserved.add(c.key);
  const start = windowStart(date, ctx.coach.calendarType || "eu");
  const clubs = [];
  for (const t of ctx.teams) {
    const original = ctx.original.get(t.file);
    if (!original || t.file === ctx.myFile) continue;
    clubs.push({
      file: t.file, name: t.name, league: t.league, country: countryOf(t.league),
      base: strengthOf(original), originalSize: original.length, originalKeepers: original.filter((p) => sectorOf(p) === "GOL").length,
      players: present.get(t.file).map((p) => {
        const entry = !p.key && sold.get(p.id)?.player.name === p.name ? sold.get(p.id) : null;
        const key = p.key || (entry ? `@${p.id}` : `${t.file}#${p.id}`);
        const since = [entry?.since, ctx.world?.moves?.[key]?.[3]].filter(Boolean).sort().pop();
        // Emprestado não é do clube; quem tem revenda combinada com você sai por dealDesk.js.
        return { ...light(p), key, locked: Boolean(p.onLoan || recent(since) || reserved.has(`${t.file}#${p.id}`) || (entry && owing.has(entry.dealId))) };
      }),
    });
  }
  return { world: buildWorld(clubs, start ? windowCash(ctx, start) : {}, start || ""), present, start };
}

/** Jogador seu, como os outros clubes o avaliam: força sem o momento, e o potencial da base. */
const asOffered = (player) => ({ ...light({ ...player, ovr: Math.round(Number(player.baseOvr ?? player.ovr ?? player.rating) || 70) }), academyPotentialOvr: player.academyPotentialOvr });

/** Clube interessado, com vaga e verba, num jogador oferecido por `price`; null se ninguém quer. */
export async function pickBuyerClub(player, price, seed) {
  const ctx = await context();
  if (!ctx.coach?.currentDate) return null;
  const { world } = assemble(ctx, await lightBase(ctx), ctx.coach.currentDate);
  return findInterested(world, asOffered(player), price, seed);
}

/**
 * Prepara os clubes uma vez e devolve (jogador seu, valor) -> { name, file, premium } ou null.
 * Quem aposta no potencial paga um pouco acima do valor de hoje.
 */
export async function openBidding(coach) {
  const ctx = { ...(await context()), coach };
  const { world } = assemble(ctx, await lightBase(ctx), coach.currentDate);
  const mine = ctx.teams.find((t) => t.file === ctx.myFile);
  const home = mine ? { league: mine.league, country: countryOf(mine.league) } : null;
  return (player, value) => {
    const seen = (coach.proposals || []).filter((x) => x.playerId === player.id).map((x) => x.from);
    const offered = asOffered(player);
    const club = findInterested(world, offered, value, `${coach.currentDate}-${player.id}`, { home, exclude: seen });
    return club && { name: club.name, file: club.file, premium: club.prospect ? Math.min(1 + Math.min(0.3, (club.potential - offered.ovr) * 0.02), club.funds / value) : 1 };
  };
}

/** Elenco resumido de cada clube hoje, para a lista do Mercado: Map arquivo -> jogadores à venda ou não. */
export async function loadMarketSquads(coach) {
  const ctx = { ...(await context()), coach };
  const present = lightPresent(ctx, await lightBase(ctx));
  present.delete(ctx.myFile);
  for (const [file, squad] of present) present.set(file, squad.filter((p) => !p.onLoan));
  return present;
}

/** Negócios dos outros clubes na janela aberta em `coach.currentDate`, do mais novo ao mais antigo. */
export async function loadWindowDeals(coach) {
  const start = windowStart(coach.currentDate, coach.calendarType || "eu");
  if (!start) return [];
  const world = await Storage.getWorldMoves();
  return (world?.log || []).filter((d) => d.date >= start && d.date <= coach.currentDate).reverse();
}

/** Para onde o mundo levou quem estava em "arquivo#id": { name, file }, ou null se não mudou de clube. */
export async function whereabouts(key) {
  const moves = (await Storage.getWorldMoves())?.moves || {};
  const [file, id] = key.split("#");
  const hit = moves[key] || Object.values(moves).find((m) => m[2] === Number(id));
  return hit && hit[0] !== file ? { name: hit[1], file: hit[0] } : null;
}

/** O que mudou há pouco em um clube, para o relatório do adversário no Inbox. */
export async function recentChanges(file) {
  const { coach, world, teams } = await context();
  const today = parseGameDate(coach?.currentDate);
  const recent = (d) => (today - parseGameDate(d)) / 86400000 <= NEWS_DAYS;
  const log = (world?.log || []).filter((d) => recent(d.date));
  const clubName = (f) => normalizeTeamName(teams.find((t) => t.file === f)?.name);
  return {
    arrived: log.filter((d) => d.to === file).map((d) => ({ name: d.name, from: clubName(d.from) })),
    left: log.filter((d) => d.from === file).sort((a, b) => b.ovr - a.ovr).map((d) => ({ name: d.name, ovr: d.ovr, to: clubName(d.to) })),
    formerlyYours: (coach?.clubMoves?.in || []).filter((e) => !e.loan && (world?.moves?.[`@${e.player.id}`]?.[0] || e.file || findClubFile(e.club, teams, isFemaleClub(teams.find((t) => t.file === file)))) === file).map((e) => e.player.name),
  };
}

// ------------------------------------------------------------ O mundo anda

function record(state, deals, start) {
  for (const d of deals) {
    const known = state.moves[d.key];
    state.moves[d.key] = [d.to, d.name, known?.[2] || (d.key[0] === "@" ? Number(d.key.slice(1)) : state.seq++), d.date];
    if (start) {
      if (state.cash?.start !== start) state.cash = { start, by: {} };
      state.cash.by[d.from] = (state.cash.by[d.from] || 0) + d.fee;
      state.cash.by[d.to] = (state.cash.by[d.to] || 0) - d.fee;
    }
  }
  state.log.push(...deals.map(({ key, ...d }) => d));
  if (deals.length) state.rev++;
}

/** Sem estado do mundo, não reusa id de quem você já comprou depois de o mundo o mover. */
const nextWorldId = (coach) => Math.max(FIRST_WORLD_ID, ...(coach.clubMoves?.out || []).filter((o) => o.movedFrom).map((o) => o.id + 1));

/**
 * Só o que mexe com você vira mensagem: um ex-jogador seu que troca de clube e, no máximo uma
 * vez por mês, um rival da liga que contrata um dos melhores dela. O reforço do próximo
 * adversário aparece no relatório dele (recentChanges); o resto fica no log, para o Mercado.
 */
function newsFrom(deals, state, ctx, present, today) {
  const clubName = (file) => normalizeTeamName(ctx.teams.find((t) => t.file === file)?.name);
  const base = { type: "transfer", category: "market", icon: "arrow-left-right", color: "var(--accent)", actionLabel: "IR PARA O MERCADO", actionView: "transfer", savedDate: today };
  const news = [];
  for (const d of deals.filter((x) => x.key[0] === "@")) {
    const from = escapeHtml(clubName(d.from)), to = escapeHtml(clubName(d.to)), name = escapeHtml(d.name);
    news.push({
      ...base,
      id: `mundo-ex-${d.key.slice(1)}-${d.date}`,
      title: `${name} agora joga no ${to}`,
      desc: `Seu ex-jogador deixou o ${from} por ${moneyText(d.fee)}.`,
      longDesc: `<strong>${name}</strong> (${d.pos}, ${d.ovr}), que jogou no seu clube, trocou o <strong>${from}</strong> pelo <strong>${to}</strong> por <strong>${moneyText(d.fee)}</strong>.`,
    });
  }
  const month = today.slice(0, 7);
  if (state.rivalNews !== month && ctx.rivals?.length) {
    const levels = ctx.rivals.flatMap((f) => (present.get(f) || []).filter((p) => p.status === "titular").map((p) => p.ovr)).sort((a, b) => b - a);
    const bar = levels[Math.floor(levels.length * 0.08)] ?? 99;
    const star = deals.filter((d) => ctx.rivals.includes(d.to) && !ctx.rivals.includes(d.from) && d.ovr >= bar).sort((a, b) => b.ovr - a.ovr || b.fee - a.fee)[0];
    if (star) {
      state.rivalNews = month;
      const to = escapeHtml(clubName(star.to)), name = escapeHtml(star.name);
      news.push({
        ...base,
        id: `mundo-rival-${month}`,
        title: `${to} contrata ${name}`,
        desc: `${star.pos}, ${star.ovr}: chega como um dos melhores da sua liga.`,
        longDesc: `O <strong>${to}</strong>, que disputa a liga com você, tirou <strong>${name}</strong> (${star.pos}, ${star.ovr}) do <strong>${escapeHtml(clubName(star.from))}</strong> por <strong>${moneyText(star.fee)}</strong>. Ele chega como um dos melhores jogadores da competição.`,
      });
    }
  }
  return news;
}

/** Negócios guardados para a tela de Mercado: o mês atual, um ano da sua liga e os maiores do mundo. */
function trimLog(log, rivals, today) {
  const month = today.slice(0, 7), now = parseGameDate(today);
  const league = new Set(rivals || []);
  const old = log.filter((d) => d.date.slice(0, 7) < month);
  const top = new Set([...old].sort((a, b) => b.fee - a.fee).slice(0, LOG_MAX));
  return log.filter((d) => d.date.slice(0, 7) >= month || top.has(d) || ((league.has(d.from) || league.has(d.to)) && (now - parseGameDate(d.date)) / 86400000 < RECENT_DAYS));
}

/** Virada de temporada: envelhece quem você vendeu e esquece os negócios de quem parou. */
function turnSeason(state, years, base, edit) {
  edit((c) => {
    // Conversa que sobrou da temporada passada fala de um jogador um ano mais novo.
    if (c.dealDesk?.deals) c.dealDesk.deals = c.dealDesk.deals.filter((d) => d.kind !== "buy");
    const m = c.clubMoves;
    if (!m?.in?.length) return;
    const gone = new Set();
    for (const year of years) {
      for (const e of m.in) {
        // agedTo: a mesma virada não envelhece duas vezes.
        if (e.loan || gone.has(e) || e.agedTo >= year) continue;
        e.agedTo = year;
        if (ageSold(e.player, year)) gone.add(e);
      }
    }
    m.in = m.in.filter((e) => !gone.has(e));
    m.rev++;
    // Aposentado não rende mais porcentagem de revenda.
    const ids = new Set([...gone].map((e) => e.dealId).filter(Boolean));
    if (ids.size && c.dealDesk?.sellOns) c.dealDesk.sellOns = c.dealDesk.sellOns.filter((x) => !ids.has(x.id));
  });
  return (coach) => {
    const sold = new Set((coach.clubMoves?.in || []).map((e) => `@${e.player.id}`));
    for (const [key, [, name]] of Object.entries(state.moves)) {
      const [origin, id] = key.split("#");
      if (key[0] === "@" ? !sold.has(key) : !findByIdentity(base.get(origin) || [], Number(id), name)) delete state.moves[key];
    }
  };
}

const leagueClubs = (league) => {
  const user = league?.divisions?.find((d) => d.table?.some((t) => t.isUser));
  return (user?.table || []).filter((t) => !t.isUser).map((t) => t.id);
};

/**
 * Chamada a cada troca de tela, fora da partida, depois que o coach foi gravado.
 * Processa as semanas de janela que passaram, repõe elencos curtos e revendas, e grava na
 * liga quanto cada clube mudou de força. Sem novidade, não grava nada.
 */
export function syncClubRosters() {
  return (syncing = syncing.then(advanceWorld, advanceWorld));
}
let syncing = Promise.resolve();

/** Os elencos voltaram ao real: o mundo recomeça na próxima semana, sem refazer a janela. */
export async function resetWorld(coach) {
  const today = coach.currentDate;
  await Storage.saveWorldMoves(today ? { week: weekOf(today), month: today.slice(0, 7) } : null);
}

async function advanceWorld() {
  const slot = await Storage.getActiveSlot();
  const ctx = await context();
  const { coach, teams } = ctx;
  if (!coach?.currentDate || !ctx.myFile) return;
  const today = coach.currentDate;
  const calendarType = coach.calendarType || "eu";
  const league = await Storage.getLeagueData();
  ctx.rivals = leagueClubs(league);
  const fresh = !ctx.world;
  const state = (ctx.world = { schema: 1, week: null, rev: 0, seq: nextWorldId(coach), moves: {}, log: [], cash: null, month: today.slice(0, 7), ...ctx.world });
  // Bandeira do mercado entre clubes: ligada em toda carreira, desligada só na impressão 424242.
  const worldMarket = coach.worldMarket !== false;
  const due = worldMarket ? dueWeeks(state.week, today, calendarType) : [];
  const resold = (coach.clubMoves?.in || []).filter((e) => e.resale);
  const key = keyOf(coach, state);
  const moved = Boolean(league) && (league.rosterShift?.key ?? "0/0/0") !== key;
  const newMonth = state.month !== today.slice(0, 7);
  const staleWeek = state.week !== weekOf(today);
  // Os outros clubes envelhecem quando a liga começa uma temporada nova.
  const year = Number(league?.baseYear) || null;
  const untracked = worldMarket && year && !state.year;
  const years = [];
  if (worldMarket && year) for (let y = state.year || year; y < year; y++) years.push(y + 1);
  if (year) state.year = year;
  if (!due.length && !resold.length && !moved && !newMonth && !years.length) {
    if ((staleWeek && !fresh) || untracked) await Storage.saveWorldMoves({ ...state, week: weekOf(today) });
    return;
  }

  state.seasons = (state.seasons || 0) + years.length;
  const base = await lightBase(ctx);
  // O coach é relido antes de gravar: cada mudança vale na cópia usada aqui e na gravada.
  const edits = [];
  const edit = (fn) => { fn(coach); edits.push(fn); };
  if (years.length) {
    turnSeason(state, years, base, edit)(coach);
    state.rev++;
  }
  const deals = [];
  for (const e of resold) {
    const { world } = assemble(ctx, base, today);
    world.clubs.delete(e.file || findClubFile(e.club, teams, ctx.female));
    // A venda já foi paga e anunciada: sem interessado, vai para o clube de força mais próxima.
    const near = (c) => Math.abs(c.base - (Number(e.player.ovr) || 70));
    const club = findInterested(world, light(e.player), 0, `${e.dealId}-resale`)
      || [...world.clubs.values()].sort((a, b) => near(a) - near(b) || (a.file < b.file ? -1 : 1))[0];
    const price = Number(e.resale) || 0;
    edit((c) => {
      const entry = c.clubMoves?.in?.find((x) => x.player.id === e.player.id);
      if (!entry) return;
      delete entry.resale;
      bookFee(c, { file: entry.file, club: entry.club, amount: price, date: today });
      if (club) bookFee(c, { file: club.file, club: club.name, amount: -price, date: today });
      if (club) Object.assign(entry, { file: club.file, club: club.name, since: today });
      c.clubMoves.rev++;
    });
  }

  const shortages = (date, seed) => {
    const { world, start } = assemble(ctx, base, date);
    const open = isTransferWindowOpen(date, calendarType);
    const agents = (coach.freeAgents || []).map((a) => ({ ...light({ ...a.player, ovr: Math.round(Number(a.player.baseOvr ?? a.player.ovr) || 70) }), sector: sectorOf(a.player), key: a.faId, faId: a.faId }));
    const { deals: urgent, signings } = coverShortages(world, { date, open, freeAgents: agents, seed });
    record(state, urgent, start);
    deals.push(...urgent);
    for (const s of signings) {
      const team = teams.find((t) => t.file === s.to);
      edit((c) => {
        const entry = (c.freeAgents || []).find((a) => a.faId === s.faId);
        if (!entry) return;
        movePlayer(c, { player: entry.player, to: { file: s.to, name: team?.name }, date });
        c.freeAgents = c.freeAgents.filter((a) => a !== entry);
      });
    }
  };
  for (const { week, date } of due) {
    shortages(date, week);
    const { world, start } = assemble(ctx, base, date);
    const bought = runWeek(world, { week, date, calendarType });
    record(state, bought, start);
    deals.push(...bought);
  }
  if (worldMarket && !due.length && (moved || resold.length)) shortages(today, `${today}/${key}`);

  if (newMonth) {
    state.log = trimLog(state.log, ctx.rivals, today);
    state.month = today.slice(0, 7);
  }
  state.week = weekOf(today);

  const present = lightPresent(ctx, base);
  const messages = newsFrom(deals, state, ctx, present, today);
  // O usuário carregou outro save no meio do caminho: nada disto é dele.
  const sameSave = async () => (await Storage.getActiveSlot()) === slot;
  if (!(await sameSave())) return;
  if (edits.length) {
    const now = await Storage.getCoachInfo();
    if (!now || !(await sameSave())) return;
    for (const fn of edits) fn(now);
    await Storage.saveCoachInfo(now);
  }
  await Storage.saveWorldMoves(state);
  // Por último e lida na hora: uma rodada pode ter sido gravada enquanto isto rodava.
  const latest = await Storage.getLeagueData();
  if (latest && (await sameSave())) {
    latest.rosterShift = { key: keyOf(coach, state), byClub: shiftsOf(latest, present, ctx.original, ctx.myFile) };
    await Storage.saveLeagueData(latest);
  }
  if (await sameSave()) for (const m of messages) await Storage.appendInboxMessage(m);
}

/** Quanto cada clube da liga e das copas mudou de força, pelos titulares. */
function shiftsOf(league, present, original, myFile) {
  const inLeague = new Set([...(league.divisions || []).flatMap((d) => d.table || []), ...(league.cup?.teams || []), ...(league.continentalCup?.teams || [])].map((t) => t.id));
  const byClub = {};
  for (const file of inLeague) {
    if (file === myFile || !present.has(file) || present.get(file) === original.get(file)) continue;
    const shift = startersAverage(present.get(file)) - startersAverage(original.get(file));
    if (Math.abs(shift) >= 0.05) byClub[file] = Math.round(shift * 100) / 100;
  }
  return byClub;
}
