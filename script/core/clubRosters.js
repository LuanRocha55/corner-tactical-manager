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
import { moneyText } from "./dealDesk.js";
import { normalizeTeamName } from "../ui/uiGraphics.js";
import { synthesizeOpponentSquad } from "../match/matchEngine.js";

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const LOG_MAX = 60;
const countries = new Map();
const countryOf = (league) => countries.get(league) ?? countries.set(league, getLeagueInfo(league || "").country || league).get(league);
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

/** { name, squad, data } com quem está no clube hoje, ou null se o clube não existe. */
export async function loadClubRoster(file) {
  const customs = await Storage.getCustomSquads();
  const original = await readOriginal(file, customs);
  if (!original) return null;
  const { coach, teams, female, world } = await context();
  const located = locateMoves(coach, { teams, female, world });
  const moves = located.get(file);
  const origins = [...new Set((moves?.arrivals || []).map((a) => a.origin))];
  const squads = new Map(await Promise.all(origins.map(async (o) => [o, (await readOriginal(o, customs).catch(() => null))?.squad || []])));
  const arrivals = (moves?.arrivals || []).flatMap((a) => {
    const player = findByIdentity(squads.get(a.origin), a.originId, a.name);
    return player ? [{ ...asClubPlayer(player, a.id), movedFrom: `${a.origin}#${a.originId}` }] : [];
  });
  const team = teams.find((t) => t.file === file);
  return {
    ...original,
    name: original.name || team?.name || null,
    squad: applyMoves(coach, file, original.squad, {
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

/** Elenco original resumido de cada clube da modalidade da carreira. */
async function lightBase({ teams, female }) {
  const [index, customs] = await Promise.all([readIndex(), Storage.getCustomSquads()]);
  const base = new Map();
  for (const t of teams) {
    if (isFemaleClub(t) !== female) continue;
    const entry = customs?.[t.file];
    const custom = Array.isArray(entry) ? entry : entry?.squad;
    const squad = custom?.length ? custom.filter(Boolean).map(light) : index[t.file];
    if (squad?.length) base.set(t.file, squad);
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
  // Jogador numa negociação sua fica à sua espera.
  const reserved = new Set((ctx.coach.dealDesk?.deals || []).filter((d) => d.kind === "buy").map((d) => d.key));
  const start = windowStart(date, ctx.coach.calendarType || "eu");
  const clubs = [];
  for (const t of ctx.teams) {
    const original = base.get(t.file);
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

/** Clube interessado, com vaga e verba, num jogador oferecido por `price`; null se ninguém quer. */
export async function pickBuyerClub(player, price, seed, exclude = null) {
  const ctx = await context();
  if (!ctx.coach?.currentDate) return null;
  const { world } = assemble(ctx, await lightBase(ctx), ctx.coach.currentDate);
  if (exclude) world.clubs.delete(exclude);
  return findInterested(world, light({ ...player, ovr: Math.round(Number(player.baseOvr ?? player.ovr ?? player.rating) || 70) }), price, seed);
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

/** Resumo do mês que terminou: a sua liga inteira e os maiores negócios do mundo. */
function monthMessage(log, month, ctx, savedDate) {
  const deals = log.filter((d) => d.date.startsWith(month));
  if (!deals.length) return null;
  const teamOf = new Map(ctx.teams.map((t) => [t.file, t]));
  const league = teamOf.get(ctx.myFile)?.league;
  const rivals = new Set(ctx.rivals?.length ? ctx.rivals : ctx.teams.filter((t) => t.league === league).map((t) => t.file));
  const clubName = (file) => escapeHtml(normalizeTeamName(teamOf.get(file)?.name));
  const line = (d) => `• <strong>${escapeHtml(d.name)}</strong> (${d.pos}, ${d.ovr}): ${clubName(d.from)} → ${clubName(d.to)}, ${moneyText(d.fee)}`;
  const top = [...deals].sort((a, b) => b.fee - a.fee || (a.name < b.name ? -1 : 1));
  const near = top.filter((d) => rivals.has(d.from) || rivals.has(d.to));
  const label = MONTHS[Number(month.slice(5)) - 1];
  return {
    id: `mundo-${month}`,
    type: "transfer",
    category: "market",
    icon: "arrow-left-right",
    color: "var(--accent)",
    title: `Mercado em ${label}: ${near.length} ${near.length === 1 ? "negócio" : "negócios"} na sua liga`,
    desc: `Maior do mês: ${escapeHtml(top[0].name)} no ${clubName(top[0].to)}, ${moneyText(top[0].fee)}.`,
    longDesc: `${near.length ? `Na sua liga<br>${near.slice(0, 12).map(line).join("<br>")}${near.length > 12 ? `<br>E mais ${near.length - 12}.` : ""}<br>` : ""}Maiores do mundo<br>${top.slice(0, 5).map(line).join("<br>")}`,
    actionLabel: "IR PARA O MERCADO",
    actionView: "transfer",
    savedDate,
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
  if (!due.length && !resold.length && !moved && !newMonth) {
    if (staleWeek && !fresh) await Storage.saveWorldMoves({ ...state, week: weekOf(today) });
    return;
  }

  const base = await lightBase(ctx);
  // O coach é relido antes de gravar: cada mudança vale na cópia usada aqui e na gravada.
  const edits = [];
  const edit = (fn) => { fn(coach); edits.push(fn); };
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
    const { deals, signings } = coverShortages(world, { date, open, freeAgents: agents, seed });
    record(state, deals, start);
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
    record(state, runWeek(world, { week, date, calendarType }), start);
  }
  if (worldMarket && !due.length && (moved || resold.length)) shortages(today, `${today}/${key}`);

  const messages = [];
  if (newMonth) {
    const months = [...new Set(state.log.map((d) => d.date.slice(0, 7)))].filter((m) => m >= state.month && m < today.slice(0, 7));
    for (const m of months) { const msg = monthMessage(state.log, m, ctx, today); if (msg) messages.push(msg); }
    // Depois do resumo, guarda só os maiores: o histórico inteiro pesaria no save.
    state.log = [
      ...state.log.filter((d) => d.date.slice(0, 7) < today.slice(0, 7)).sort((a, b) => b.fee - a.fee).slice(0, LOG_MAX),
      ...state.log.filter((d) => d.date.slice(0, 7) >= today.slice(0, 7)),
    ];
    state.month = today.slice(0, 7);
  }
  state.week = weekOf(today);

  const present = lightPresent(ctx, base);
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
    latest.rosterShift = { key: keyOf(coach, state), byClub: shiftsOf(latest, present, base, ctx.myFile) };
    await Storage.saveLeagueData(latest);
  }
  if (await sameSave()) for (const m of messages) await Storage.appendInboxMessage(m);
}

/** Quanto cada clube da liga e das copas mudou de força, pelos titulares. */
function shiftsOf(league, present, base, myFile) {
  const inLeague = new Set([...(league.divisions || []).flatMap((d) => d.table || []), ...(league.cup?.teams || []), ...(league.continentalCup?.teams || [])].map((t) => t.id));
  const byClub = {};
  for (const file of inLeague) {
    if (file === myFile || !present.has(file) || present.get(file) === base.get(file)) continue;
    const shift = startersAverage(present.get(file)) - startersAverage(base.get(file));
    if (Math.abs(shift) >= 0.05) byClub[file] = Math.round(shift * 100) / 100;
  }
  return byClub;
}
