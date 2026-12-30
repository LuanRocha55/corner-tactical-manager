// Quem mudou de clube na carreira. Ponto único: toda compra, venda, empréstimo ou
// volta passa por movePlayer/endLoan, e todo elenco de outro clube sai de applyMoves.
//
// Guarda só as mudanças (coach.clubMoves), por cima do elenco original. Assim vale igual
// na Base Padrão, que não grava os outros clubes, e na base atualizada, e é gravado junto
// com o dinheiro do negócio. Ver docs/ELENCOS_DOS_CLUBES.md. Sem DOM e sem Storage.
import { comparePlayers, positionLine, primaryPosition } from "./squadGroups.js";
import { isGoalkeeper, normalizeStr } from "./appUtils.js";
import { withoutPartnerships } from "./partnerships.js";

export const FIRST_ID = 700001; // longe dos ids dos arquivos e dos elencos sintéticos (900001+)
export const YOUTH_ID = 1e8; // a partir daqui, jovens criados por clubAging.js
const MIN_SQUAD = 16; // abaixo disto o clube sobe jovens da base
const ALIASES = { psg: "parissg", parissaintgermain: "parissg", bayern: "fcbayernmunchen" };

/** Nome do clube sem acento, pontuação nem "(Fem)": "Al-Hilal" e "Al Hilal" são o mesmo. */
export function clubNameKey(name) {
  const key = normalizeStr(name).replace(/\(fem\)/g, "").replace(/[^a-z0-9]/g, "");
  return ALIASES[key] || key;
}
export const isFemaleClub = (team) => /\(fem\)/i.test(team?.name || "");

const fileCache = new Map(); // a lista de clubes não muda durante o jogo
/** Arquivo do clube pelo nome, na mesma modalidade da carreira; null se não está na base. */
export function findClubFile(name, teams = [], female = false) {
  const key = clubNameKey(name);
  if (!key || !teams.length) return null;
  const id = `${female}|${teams.length}|${key}`;
  if (!fileCache.has(id)) fileCache.set(id, teams.find((t) => isFemaleClub(t) === female && clubNameKey(t.name) === key)?.file || null);
  return fileCache.get(id);
}

export function ensureMoves(coach) {
  const m = coach.clubMoves && typeof coach.clubMoves === "object" ? coach.clubMoves : (coach.clubMoves = { schema: 1 });
  if (!Array.isArray(m.out)) m.out = []; // saiu do elenco: { file, club, id, name, movedFrom }
  if (!Array.isArray(m.in)) m.in = []; // chegou de outro clube: { file, club, player, dealId, loan, since }
  if (!Array.isArray(m.fees)) m.fees = []; // dinheiro dos seus negócios na verba do outro clube
  m.fees = m.fees.slice(-40);
  m.seq = Number(m.seq) || FIRST_ID;
  m.rev = Number(m.rev) || 0;
  return m;
}

/** Dinheiro de um negócio na verba do outro clube: positivo quando ele recebe. */
export function bookFee(coach, { file = null, club = "", amount, date = coach.currentDate }) {
  if (amount) ensureMoves(coach).fees.push({ file, club, amount, date });
}

/** Como o jogador chega ao outro clube: sem o que só valia no seu (papel, contrato, lesão). */
export function asClubPlayer(player, id) {
  const {
    dealId, promisedRole, wageMultiplier, renewalRefusedMonth, contractRollover, clubFile, clubName, movedFrom, leaving,
    computedOvr, computedMarketValue, faId, fromClub, injury, injuryGames, suspensionGames, ...rest
  } = withoutPartnerships(player);
  const ovr = Math.round(Number(player.baseOvr ?? player.ovr ?? player.rating ?? computedOvr) || 70);
  return {
    ...structuredClone(rest), id, ovr, rating: ovr, status: "reserva", captain: false, matchStatus: "normal",
    transferStatus: "none", fitness: 100, form: 0, yellowCards: 0, matchesPlayed: 0, goals: 0, assists: 0,
    sumRatings: 0, avgRating: 0, compStats: {}, ratingHistory: [], lastMatchRating: null,
  };
}

/** Voltou para você: o antigo comprador não revende mais nem paga meta por ele. */
function forgetSale(coach, dealId) {
  if (!dealId || !coach.dealDesk) return;
  const gone = (x) => x.id !== dealId || x.side === "out";
  for (const key of ["sellOns", "goals"]) coach.dealDesk[key] = (coach.dealDesk[key] || []).filter(gone);
}

/**
 * Tira o jogador de um clube e coloca em outro. `from` e `to` são { file, name } (um dos
 * dois basta) ou null para o seu clube, cujo elenco quem chama já cuida.
 * Em `from`, player.id é o id com que ele aparece naquele elenco.
 * `fee` entra na verba de quem vende e sai da de quem compra, nesta janela.
 * Devolve o registro de chegada, ou null.
 */
export function movePlayer(coach, { player, from = null, to = null, loan = false, dealId = null, fee = 0, date = coach.currentDate }) {
  const m = ensureMoves(coach);
  m.rev++;
  let left = null;
  if (from) {
    // O id de quem chegou é único: vale mesmo que o mundo já o tenha levado a outro clube.
    left = m.in.find((e) => e.player.id === player.id && normalizeStr(e.player.name) === normalizeStr(player.name)) || null;
    if (left) m.in = m.in.filter((e) => e !== left);
    else m.out.push({ file: from.file || null, club: from.name || "", id: player.id, name: player.name, ...(player.movedFrom && { movedFrom: player.movedFrom }) });
    bookFee(coach, { file: from.file, club: from.name, amount: fee, date });
  }
  if (!to) forgetSale(coach, left?.dealId);
  if (!to) return null;
  bookFee(coach, { file: to.file, club: to.name, amount: -fee, date });
  const entry = {
    file: to.file || null, club: to.name || "", dealId: dealId ?? left?.dealId ?? null, loan, since: date,
    player: asClubPlayer(player, m.seq++),
  };
  m.in.push(entry);
  return entry;
}

/** Fim do empréstimo: ele sai do outro clube, ou fica de vez quando a opção foi exercida. */
export function endLoan(coach, dealId, { stays = false } = {}) {
  const m = ensureMoves(coach);
  const entry = m.in.find((e) => e.loan && e.dealId === dealId);
  if (!entry) return;
  m.rev++;
  if (stays) entry.loan = false;
  else m.in = m.in.filter((e) => e !== entry);
}

/**
 * Empréstimo de chegada: ele sai do outro clube só até o fim do prazo. `key` é a chave do
 * Mercado ("arquivo#id"). O registro guarda de onde veio quem você mesmo tinha vendido.
 */
export function borrowPlayer(coach, { key, player, from, fee = 0, date = coach.currentDate }) {
  const m = ensureMoves(coach);
  const entry = m.in.find((e) => e.player.id === player.id && normalizeStr(e.player.name) === normalizeStr(player.name));
  if (entry) m.in = m.in.filter((e) => e !== entry);
  m.out.push({ file: from.file || null, club: from.name || "", id: player.id, name: player.name, ...(player.movedFrom && { movedFrom: player.movedFrom }), borrowed: key, ...(entry && { entry }) });
  bookFee(coach, { file: from.file, club: from.name, amount: fee, date });
  m.rev++;
}

/** Fim do empréstimo de chegada: volta ao clube dele ou, com a opção exercida, fica com você. */
export function endBorrow(coach, key, { stays = false, fee = 0, from = null } = {}) {
  const m = ensureMoves(coach);
  const record = m.out.find((o) => o.borrowed === key);
  if (stays) bookFee(coach, { file: record?.file || from?.file, club: record?.club || from?.name, amount: fee });
  if (!record) return;
  m.rev++;
  if (stays && !record.entry) { delete record.borrowed; return; }
  m.out = m.out.filter((o) => o !== record);
  if (!record.entry) return;
  if (stays) forgetSale(coach, record.entry.dealId);
  else m.in.push(record.entry);
}

/** Save anterior a este registro: quem está emprestado passa a constar no outro clube. */
export function adoptLoans(coach) {
  const m = ensureMoves(coach);
  for (const l of coach.market?.loansOut || []) {
    if (l.dealId) continue;
    l.dealId = `mk${l.player.id}-${l.since}`;
    movePlayer(coach, { player: l.player, to: { file: l.clubFile, name: l.club }, loan: true, dealId: l.dealId, date: l.since });
  }
  for (const l of coach.dealDesk?.loans || []) {
    if (m.in.some((e) => e.dealId === l.id)) continue;
    movePlayer(coach, { player: l.player, to: { name: l.club }, loan: true, dealId: l.id, date: l.since });
  }
}

/** Todos os clubes voltaram ao elenco real, inclusive o seu: as mudanças deixam de valer. */
export function resetMoves(coach) {
  const m = ensureMoves(coach);
  m.out = [];
  m.in = [];
  m.fees = [];
  m.rev++;
  coach.signedPlayers = [];
  if (coach.market) {
    coach.market.loansOut = [];
    coach.market.talks = {};
  }
  if (coach.dealDesk) {
    coach.dealDesk.loans = [];
    // Compra em andamento aponta para um elenco que não existe mais.
    coach.dealDesk.deals = (coach.dealDesk.deals || []).filter((d) => d.kind !== "buy");
  }
}

/** Muda sempre que algum elenco muda; serve de chave para o que fica em memória. */
export const movesKey = (coach) => `${coach?.clubMoves?.rev || 0}/${coach?.signedPlayers?.length || 0}`;

/**
 * Quem saiu e quem chegou em cada clube, juntando as suas negociações e as dos outros
 * clubes (`world.moves`, ver worldMarket.js). Monte uma vez e use em vários applyMoves.
 * Map: arquivo -> { outs, ins, arrivals, legacy }; arrivals aponta para o elenco de origem.
 */
export function locateMoves(coach, { teams = [], female = false, world = null } = {}) {
  const map = new Map();
  const at = (file) => {
    if (!map.has(file)) map.set(file, { outs: [], ins: [], arrivals: [], legacy: [] });
    return map.get(file);
  };
  const m = coach?.clubMoves || {};
  const moved = world?.moves || {};
  const fileOf = (e) => e.file || findClubFile(e.club, teams, female);
  for (const o of m.out || []) {
    // Vendido por você e emprestado de volta: nunca esteve no elenco original.
    if (o.entry) continue;
    const file = fileOf(o);
    if (file) at(file).outs.push(o);
    // Comprado depois de o mundo o mover: também não está mais no clube de origem.
    if (o.movedFrom) {
      const [origin, id] = o.movedFrom.split("#");
      at(origin).outs.push({ id: Number(id), name: o.name });
    }
  }
  // Quem você vendeu pode ter sido revendido: a chave dele em moves é "@id".
  for (const e of m.in || []) { const file = moved[`@${e.player.id}`]?.[0] || fileOf(e); if (file) at(file).ins.push(e); }
  // Compras de saves antigos só têm a chave "arquivo#id".
  for (const key of coach?.signedPlayers || []) {
    const [file, id] = String(key).split("#");
    if (Number(id) < FIRST_ID) at(file).legacy.push(id);
  }
  for (const [key, [to, name, id, date]] of Object.entries(moved)) {
    if (key[0] === "@") continue;
    const [origin, originId] = key.split("#");
    if (to === origin) continue; // voltou para casa
    at(origin).outs.push({ id: Number(originId), name });
    at(to).arrivals.push({ origin, originId: Number(originId), name, id, date });
  }
  return map;
}

/**
 * Acha, no elenco de origem, quem mudou de clube; pelo nome se a base foi renumerada.
 * Jovem criado pelo jogo só vale pelo id: outro pode ganhar o mesmo nome anos depois.
 */
export function findByIdentity(players, id, name) {
  const key = normalizeStr(name);
  const same = players.find((p) => p?.id === id && normalizeStr(p.name) === key);
  if (same || id >= YOUTH_ID) return same || null;
  return players.find((p) => p && !(p.id >= YOUTH_ID) && normalizeStr(p.name) === key) || null;
}

function dropDeparted(players, outs, legacyIds) {
  const gone = new Set();
  for (const o of outs) {
    const hit = findByIdentity(players, o.id, o.name);
    if (hit) gone.add(hit);
  }
  for (const p of players) if (legacyIds.has(String(p.id))) gone.add(p);
  return gone;
}

/**
 * Melhor nome para uma vaga: quem é da posição, a não ser que alguém que também joga nela,
 * ou é do mesmo setor, seja bem melhor. Um jovem cru não passa na frente só pela posição.
 */
export function substituteFor(pos, bench) {
  if (pos === "GOL") return [...bench].sort(comparePlayers).find(isGoalkeeper) || null;
  const level = (p) => (Number(p.ovr ?? p.rating) || 70)
    - (primaryPosition(p) === pos ? 0 : p.aptitude?.includes(pos) ? 2 : positionLine(primaryPosition(p)) === positionLine(pos) ? 5 : 12);
  return bench.filter((p) => !isGoalkeeper(p)).sort((x, y) => level(y) - level(x) || comparePlayers(x, y))[0] || null;
}

/**
 * Elenco do clube `file` com as mudanças da carreira. Sem mudança, devolve a mesma lista
 * recebida. `located` vem de locateMoves; `arrivals`, de quem chegou de outro clube, já com
 * o id novo. `youth()` cria jogadores para completar um elenco que ficou curto demais.
 */
export function applyMoves(coach, file, base, { teams = [], female = false, youth = null, located = null, arrivals = [] } = {}) {
  const here = (located || locateMoves(coach, { teams, female })).get(file);
  if (!here) return base;
  // Quem chegou depois e saiu não pode derrubar um homônimo do elenco original.
  const outs = here.outs.filter((o) => !o.movedFrom);
  const goneIds = new Set(here.outs.filter((o) => o.movedFrom).map((o) => o.id));
  const known = new Set(outs.map((o) => String(o.id)));
  const legacyIds = new Set(here.legacy.filter((id) => !known.has(id)));
  const newcomers = [
    ...here.ins.map((e) => (e.loan ? { ...e.player, onLoan: true } : e.player)),
    ...arrivals.filter((p) => !goneIds.has(p.id)),
  ];
  if (!outs.length && !newcomers.length && !legacyIds.size) return base;

  const original = base.filter(Boolean);
  const gone = dropDeparted(original, outs, legacyIds);
  const list = original.map((p) => (gone.has(p) ? null : { ...p }));
  const numbers = new Set(list.filter(Boolean).map((p) => p.number));
  const arrive = (p) => {
    let number = p.number;
    if (!number || numbers.has(number)) for (number = 2; numbers.has(number); number++);
    numbers.add(number);
    list.push({ ...p, number });
  };
  newcomers.forEach(arrive);

  if (youth) {
    const left = list.filter(Boolean);
    const needGoalkeeper = original.some(isGoalkeeper) && !left.some(isGoalkeeper);
    let missing = Math.min(MIN_SQUAD, original.length) - left.length;
    const pool = youth();
    if (needGoalkeeper) { arrive({ ...pool.find(isGoalkeeper), status: "reserva", isYouth: true }); missing--; }
    for (const p of pool.filter((x) => !isGoalkeeper(x)).slice(0, Math.max(0, missing))) arrive({ ...p, status: "reserva", isYouth: true });
  }

  const starter = (p) => p && p.status === "titular";
  const bench = () => list.filter((p) => p && p.status !== "titular");
  // Vaga de titular que saiu: o substituto assume o mesmo lugar na lista.
  original.forEach((p, i) => {
    if (!gone.has(p) || p.status !== "titular") return;
    const sub = substituteFor(primaryPosition(p), bench());
    if (!sub) return;
    list[list.indexOf(sub)] = null;
    list[i] = Object.assign(sub, { status: "titular" });
  });
  // Quem chegou vira titular se for melhor que o pior titular da posição.
  const arrived = new Set(newcomers.map((p) => p.id));
  for (const p of bench().filter((x) => arrived.has(x.id)).sort(comparePlayers)) {
    const pos = primaryPosition(p);
    const rivals = list.filter((x) => starter(x) && primaryPosition(x) === pos);
    const pool = rivals.length || pos === "GOL" ? rivals : list.filter((x) => starter(x) && !isGoalkeeper(x) && p.aptitude?.includes(primaryPosition(x)));
    const worst = [...pool].sort(comparePlayers).pop();
    if (!worst || (Number(worst.ovr) || 0) >= p.ovr) continue;
    const a = list.indexOf(p), b = list.indexOf(worst);
    [list[a], list[b]] = [worst, p];
    p.status = "titular";
    worst.status = "reserva";
    if (worst.captain) { worst.captain = false; p.captain = true; }
  }
  const result = list.filter(Boolean);
  if (!result.some((p) => p.captain)) {
    const leader = result.filter(starter).sort(comparePlayers)[0];
    if (leader) leader.captain = true;
  }
  return result;
}

/** Média dos 11 que jogam; a diferença antes/depois é o quanto o clube ficou mais forte. */
export function startersAverage(players) {
  const xi = players.filter((p) => p?.status === "titular").slice(0, 11);
  return xi.length ? xi.reduce((s, p) => s + (Number(p.ovr ?? p.rating) || 70), 0) / xi.length : 0;
}
