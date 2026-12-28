// Quem mudou de clube na carreira. Ponto único: toda compra, venda, empréstimo ou
// volta passa por movePlayer/endLoan, e todo elenco de outro clube sai de applyMoves.
//
// Guarda só as mudanças (coach.clubMoves), por cima do elenco original. Assim vale igual
// na Base Padrão, que não grava os outros clubes, e na base atualizada, e é gravado junto
// com o dinheiro do negócio. Ver docs/ELENCOS_DOS_CLUBES.md. Sem DOM e sem Storage.
import { comparePlayers, positionLine, primaryPosition } from "./squadGroups.js";
import { isGoalkeeper, normalizeStr } from "./appUtils.js";

const FIRST_ID = 700001; // longe dos ids dos arquivos e dos elencos sintéticos (900001+)
const MIN_SQUAD = 16; // abaixo disto o clube sobe jovens da base
const ALIASES = { psg: "parissg", parissaintgermain: "parissg", bayern: "fcbayernmunchen" };

/** Nome do clube sem acento, pontuação nem "(Fem)": "Al-Hilal" e "Al Hilal" são o mesmo. */
export function clubNameKey(name) {
  const key = normalizeStr(name).replace(/\(fem\)/g, "").replace(/[^a-z0-9]/g, "");
  return ALIASES[key] || key;
}
export const isFemaleClub = (team) => /\(fem\)/i.test(team?.name || "");

/** Arquivo do clube pelo nome, na mesma modalidade da carreira; null se não está na base. */
export function findClubFile(name, teams = [], female = false) {
  const key = clubNameKey(name);
  return (key && teams.find((t) => isFemaleClub(t) === female && clubNameKey(t.name) === key)?.file) || null;
}

export function ensureMoves(coach) {
  const m = coach.clubMoves && typeof coach.clubMoves === "object" ? coach.clubMoves : (coach.clubMoves = { schema: 1 });
  if (!Array.isArray(m.out)) m.out = []; // saiu do elenco original: { file, club, id, name }
  if (!Array.isArray(m.in)) m.in = []; // chegou de outro clube: { file, club, player, dealId, loan, since }
  m.seq = Number(m.seq) || FIRST_ID;
  m.rev = Number(m.rev) || 0;
  return m;
}

const sameRef = (entry, club) =>
  entry.file && club.file ? entry.file === club.file : clubNameKey(entry.club) === clubNameKey(club.name);

/** Como o jogador chega ao outro clube: sem o que só valia no seu (papel, contrato, lesão). */
function asClubPlayer(player, id) {
  const {
    dealId, promisedRole, wageMultiplier, renewalRefusedMonth, contractRollover, clubFile, clubName,
    computedOvr, computedMarketValue, faId, fromClub, injury, injuryGames, suspensionGames, ...rest
  } = player;
  const ovr = Math.round(Number(player.baseOvr ?? player.ovr ?? player.rating ?? computedOvr) || 70);
  return {
    ...structuredClone(rest), id, ovr, rating: ovr, status: "reserva", captain: false, matchStatus: "normal",
    transferStatus: "none", fitness: 100, form: 0, yellowCards: 0, matchesPlayed: 0, goals: 0, assists: 0,
    sumRatings: 0, avgRating: 0, compStats: {}, ratingHistory: [], lastMatchRating: null,
  };
}

/**
 * Tira o jogador de um clube e coloca em outro. `from` e `to` são { file, name } (um dos
 * dois basta) ou null para o seu clube, cujo elenco quem chama já cuida.
 * Em `from`, player.id é o id com que ele aparece naquele elenco.
 * Devolve o registro de chegada, ou null.
 */
export function movePlayer(coach, { player, from = null, to = null, loan = false, dealId = null, date = coach.currentDate }) {
  const m = ensureMoves(coach);
  m.rev++;
  let left = null;
  if (from) {
    left = m.in.find((e) => e.player.id === player.id && sameRef(e, from)) || null;
    if (left) m.in = m.in.filter((e) => e !== left);
    else m.out.push({ file: from.file || null, club: from.name || "", id: player.id, name: player.name });
  }
  // Voltou para você: o antigo comprador não revende mais nem paga meta por ele.
  if (left?.dealId && !to && coach.dealDesk) {
    const gone = (x) => x.id !== left.dealId || x.side === "out";
    for (const key of ["sellOns", "goals"]) coach.dealDesk[key] = (coach.dealDesk[key] || []).filter(gone);
  }
  if (!to) return null;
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

/** Save anterior a este registro: quem está emprestado passa a constar no outro clube. */
export function adoptLoans(coach) {
  const m = ensureMoves(coach);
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
  m.rev++;
  coach.signedPlayers = [];
  if (coach.dealDesk) coach.dealDesk.loans = [];
}

/** Muda sempre que algum elenco muda; serve de chave para o que fica em memória. */
export const movesKey = (coach) => `${coach?.clubMoves?.rev || 0}/${coach?.signedPlayers?.length || 0}`;

/** Arquivos dos clubes que têm alguma mudança. */
export function touchedClubs(coach, teams, female) {
  const m = coach?.clubMoves || {};
  const files = [...(m.out || []), ...(m.in || [])].map((e) => e.file || findClubFile(e.club, teams, female));
  // Compras de saves antigos só têm a chave "arquivo#id".
  for (const key of coach?.signedPlayers || []) files.push(String(key).split("#")[0]);
  return [...new Set(files.filter((f) => teams.some((t) => t.file === f)))];
}

function dropDeparted(players, outs, legacyIds) {
  const gone = new Set();
  for (const o of outs) {
    // A base atualizada renumera os ids; o nome continua valendo.
    const name = normalizeStr(o.name);
    const hit = players.find((p) => p.id === o.id && normalizeStr(p.name) === name) || players.find((p) => normalizeStr(p.name) === name);
    if (hit) gone.add(hit);
  }
  for (const p of players) if (legacyIds.has(String(p.id))) gone.add(p);
  return gone;
}

/** Melhor reserva para uma vaga: mesma posição, depois quem também joga nela, depois o setor. */
function substituteFor(pos, bench) {
  const sorted = [...bench].sort(comparePlayers);
  if (pos === "GOL") return sorted.find(isGoalkeeper) || null;
  const field = sorted.filter((p) => !isGoalkeeper(p));
  return field.find((p) => primaryPosition(p) === pos)
    || field.find((p) => p.aptitude?.includes(pos))
    || field.find((p) => positionLine(primaryPosition(p)) === positionLine(pos))
    || field[0] || null;
}

/**
 * Elenco do clube `file` com as mudanças da carreira. Sem mudança, devolve a mesma lista
 * recebida. `youth(n)` cria jogadores para completar um elenco que ficou curto demais.
 */
export function applyMoves(coach, file, base, { teams = [], female = false, youth = null } = {}) {
  const m = coach?.clubMoves || {};
  const here = (e) => (e.file || findClubFile(e.club, teams, female)) === file;
  const outs = (m.out || []).filter(here);
  const ins = (m.in || []).filter(here);
  const known = new Set(outs.map((o) => String(o.id)));
  const legacyIds = new Set((coach?.signedPlayers || [])
    .filter((k) => String(k).startsWith(`${file}#`))
    .map((k) => String(k).slice(file.length + 1))
    .filter((id) => !known.has(id) && Number(id) < FIRST_ID));
  if (!outs.length && !ins.length && !legacyIds.size) return base;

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
  for (const e of ins) arrive({ ...e.player, ...(e.loan ? { onLoan: true } : {}) });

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
  const arrived = new Set(ins.map((e) => e.player.id));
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
