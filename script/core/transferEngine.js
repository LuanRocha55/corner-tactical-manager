/**
 * Regras do Mercado, sem tela e sem acesso a armazenamento.
 * Todo sorteio usa a semente da carreira com uma chave estável: a mesma oferta
 * na mesma janela tem sempre a mesma resposta (recarregar o save não muda nada).
 */
import { careerRNG } from "./rng.js";
import { getTransferAllowance } from "./clubMood.js";
import {
  calculateMarketValue,
  getPlayerMarketValue,
  isTransferWindowOpen,
  normalizeCalendarType,
  parseGameDate,
  toGameDateStr,
} from "./appUtils.js";
import {
  calculateClubAverageOvr,
  calculateMonthlyPayroll,
  calculateMonthlySponsorAndTV,
  ensureFinanceFields,
  getPlayerMonthlyWage,
  recordFinanceTransaction,
} from "./financeEngine.js";
import { countPrincipal, groupForNewSigning, PRINCIPAL_MAX, primaryPosition } from "./squadGroups.js";

export const MARKET_SCHEMA = 1;
export const TALK_PATIENCE = 3;
export const TALK_ROUNDS = 3;
export const TALK_COOLDOWN_DAYS = 30;
export const PROPOSAL_DAYS = 14;
export const PRE_CONTRACT_MONTHS = 6;
export const INSTALLMENT_MONTHS = 6;
// Crédito: quantos meses de patrocínio e TV o caixa pode ficar no vermelho.
export const CREDIT_MONTHS = 3;

/* ---------- datas ---------- */
export const monthIndex = (iso) => {
  const d = parseGameDate(iso);
  return d.getFullYear() * 12 + d.getMonth();
};
export const addDays = (iso, n) => {
  const d = parseGameDate(iso);
  d.setDate(d.getDate() + n);
  return toGameDateStr(d);
};
export const daysBetween = (a, b) => Math.round((parseGameDate(b) - parseGameDate(a)) / 86400000);
/** Uma chave por meio ano: preço e situação dos jogadores mudam de janela em janela. */
export const windowKey = (iso) => {
  const d = parseGameDate(iso);
  return `${d.getFullYear()}-${d.getMonth() < 6 ? 1 : 2}`;
};
/** Fim da temporada em curso: 30/06 (calendário europeu) ou 31/12 (sul-americano). */
export const seasonEnd = (iso, calendarType) => {
  const d = parseGameDate(iso);
  if (normalizeCalendarType(calendarType) === "br") return `${d.getFullYear()}-12-31`;
  return `${d.getFullYear() + (d.getMonth() >= 6 ? 1 : 0)}-06-30`;
};
/** Dia em que chega quem tem contrato até o mês endMonth. */
export const arrivalDate = (endMonth) => {
  const n = endMonth + 1;
  return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}-01`;
};
/** Último dia da janela aberta, ou null se está fechada. */
export const windowCloseDate = (iso, calendarType) => {
  if (!isTransferWindowOpen(iso, calendarType)) return null;
  const d = parseGameDate(iso);
  let y = d.getFullYear();
  let m = d.getMonth();
  for (let i = 0; i < 12; i++) {
    const next = toGameDateStr(new Date(y, m + 1, 1, 12));
    if (!isTransferWindowOpen(next, calendarType)) return addDays(next, -1);
    m++;
    if (m > 11) {
      m = 0;
      y++;
    }
  }
  return null;
};

/* ---------- estado salvo ---------- */
/** Cria ou completa coach.market. Saves antigos entram aqui (migração). */
export function ensureMarketState(coach) {
  if (!coach) return null;
  const m = coach.market && typeof coach.market === "object" ? coach.market : {};
  const list = (x) => (Array.isArray(x) ? x : []);
  // No mesmo objeto: quem já segura coach.market continua vendo as mudanças.
  coach.market = Object.assign(m, {
    schema: MARKET_SCHEMA,
    watch: list(m.watch),
    talks: m.talks && typeof m.talks === "object" ? m.talks : {},
    preContracts: list(m.preContracts),
    loansOut: list(m.loansOut),
    payables: list(m.payables),
    history: list(m.history),
    lastTick: m.lastTick || coach.currentDate || null,
  });
  coach.proposals = list(coach.proposals).map((p) => ({
    ...p,
    patience: p.patience ?? TALK_PATIENCE,
    round: p.round ?? 1,
    log: list(p.log),
    deadline: p.deadline || addDays(p.date || coach.currentDate, PROPOSAL_DAYS),
  }));
  return coach.market;
}

/** Próximo id livre, contando quem está emprestado (senão dois jogadores dividem o id na volta). */
export function nextPlayerId(squad = [], coach = null) {
  const away = [...(coach?.market?.loansOut || []), ...(coach?.dealDesk?.loans || [])].map((l) => l.player);
  const ids = [...squad.filter(Boolean), ...away].map(
    (p) => Number(p?.id) || 0,
  );
  return ids.length ? Math.max(...ids) + 1 : 1;
}

export function freeShirtNumber(squad = [], wanted = 0) {
  const used = new Set(squad.filter(Boolean).map((p) => p.number));
  if (wanted && !used.has(wanted)) return wanted;
  for (let n = 2; n < 100; n++) if (!used.has(n)) return n;
  return 99;
}

/* ---------- posições ---------- */
export const POSITION_GROUPS = {
  GOL: ["GOL", "GL"],
  ZAG: ["ZE", "ZD", "ZAG"],
  LD: ["LD"],
  LE: ["LE"],
  VOL: ["VOL"],
  MC: ["MC"],
  MEI: ["MEI"],
  PON: ["PE", "PD", "ME", "MD"],
  CA: ["CA", "SA"],
};
export const POSITION_GROUP_LABELS = {
  GOL: "goleiro",
  ZAG: "zagueiro",
  LD: "lateral-direito",
  LE: "lateral-esquerdo",
  VOL: "volante",
  MC: "meio-campista",
  MEI: "meia",
  PON: "ponta",
  CA: "atacante",
};
const GROUP_OF = Object.fromEntries(
  Object.entries(POSITION_GROUPS).flatMap(([g, list]) => list.map((p) => [p, g])),
);
export const positionGroup = (pos) => GROUP_OF[pos] || "MC";
const ovrOf = (p) => Math.round(Number(p?.baseOvr ?? p?.ovr ?? p?.rating) || 0);

/** OVR do seu titular em cada posição (sem titular ali, o melhor do elenco). */
export function starterLevels(squad = []) {
  const valid = squad.filter(Boolean);
  const out = {};
  for (const g of Object.keys(POSITION_GROUPS)) {
    const mine = valid.filter((p) => positionGroup(primaryPosition(p)) === g);
    const starters = mine.filter((p) => p.status === "titular");
    const pool = starters.length
      ? starters
      : mine.length
        ? mine
        : valid.filter((p) => (p.aptitude || []).some((a) => positionGroup(a) === g));
    // Dois zagueiros titulares: quem o reforço substituiria é o pior deles.
    out[g] = pool.length ? (starters.length ? Math.min : Math.max)(...pool.map(ovrOf)) : null;
  }
  return out;
}

export function weakestPositions(levels, n = 2) {
  return Object.entries(levels)
    .map(([group, ovr]) => ({ group, ovr: ovr ?? 0 }))
    .sort((a, b) => a.ovr - b.ovr)
    .slice(0, n);
}

/* ---------- orçamento ---------- */
export function marketBudget(coach, squad = []) {
  ensureFinanceFields(coach);
  const valid = squad.filter(Boolean);
  const income = calculateMonthlySponsorAndTV(calculateClubAverageOvr(valid));
  const payroll = calculateMonthlyPayroll(valid);
  const limit = income * CREDIT_MONTHS;
  const cash = Number(coach.budget) || 0;
  return {
    cash,
    // A verba já vem com o peso da Diretoria, igual à mesa de negociação.
    transfer: getTransferAllowance(coach),
    payroll,
    payrollRoom: income - payroll,
    slots: Math.max(0, PRINCIPAL_MAX - countPrincipal(valid)),
    slotsMax: PRINCIPAL_MAX,
    credit: Math.max(0, limit + Math.min(0, cash)),
    spendable: cash + limit,
  };
}

/* ---------- anúncios do mercado ---------- */
/** Mês em que o contrato acaba, derivado da semente (os arquivos de clube não trazem contrato). */
function contractEndMonth(key, iso, southAmerican, ovr) {
  const last = southAmerican ? 11 : 5;
  const now = monthIndex(iso);
  let end = 2026 * 12 + last + 12 * careerRNG("mk-contract", key).int(0, 4);
  while (end < now) end += 36;
  // A maioria renova antes de entrar nos seis meses finais.
  if (end - now <= PRE_CONTRACT_MONTHS && careerRNG("mk-renew", key, end).next() > (ovr >= 84 ? 0.12 : 0.35)) {
    end += 36;
  }
  return end;
}

/**
 * Situação de um jogador de outro clube nesta janela.
 * p: { key, ovr, age, value, clubOvr, southAmerican }
 */
export function buildListing(p, iso) {
  const wk = windowKey(iso);
  const value = p.value > 0 ? p.value : calculateMarketValue(p.ovr, p.age);
  const endMonth = contractEndMonth(p.key, iso, p.southAmerican, p.ovr);
  const monthsLeft = endMonth - monthIndex(iso);
  const rng = careerRNG("mk-status", p.key, wk);
  const roll = rng.next();
  const factor = rng.next();
  let status = "none";
  if (monthsLeft <= PRE_CONTRACT_MONTHS) status = "pre";
  // Destaque do time quase nunca é posto à venda pelo próprio clube.
  else if (roll < (p.ovr >= p.clubOvr + 2 ? 0.08 : 0.28)) status = "sale";
  else if (roll >= 0.28 && roll < 0.42 && p.ovr < p.clubOvr && (p.age <= 23 || p.ovr < p.clubOvr - 3)) status = "loan";
  const mult =
    status === "sale" ? 0.85 + factor * 0.35 : status === "pre" ? 0.45 + factor * 0.25 : 1.2 + factor * 0.45;
  const round = (v) => Math.max(50000, Math.round(v / 50000) * 50000);
  return {
    status,
    value,
    ask: round(value * mult),
    loanFee: round(value * (0.05 + factor * 0.06)),
    optionValue: round(value * (1 + factor * 0.15)),
    endMonth,
    monthsLeft,
    wage: getPlayerMonthlyWage({ marketValue: value }),
  };
}

export const canLoan = (listing, p) =>
  listing.status === "loan" || (listing.status === "sale" && p.ovr < p.clubOvr);

/* ---------- negociação de compra ---------- */
export const TALK_FORMS = {
  buy: "Compra",
  loan: "Empréstimo",
  loanOption: "Empréstimo com opção",
  pre: "Pré-contrato",
};

export function startTalk({ key, listing, form = null, date }) {
  const f = form || (listing.status === "pre" ? "pre" : listing.status === "loan" ? "loan" : "buy");
  return {
    key,
    form: f,
    stage: f === "pre" ? "player" : "club",
    round: 1,
    patience: TALK_PATIENCE,
    log: [],
    counter: null,
    agreed: f === "pre" ? { form: "pre", value: 0, installments: 1 } : null,
    date,
  };
}

const clubTarget = (listing, form) =>
  form === "buy" ? listing.ask : form === "loan" ? listing.loanFee : Math.round(listing.loanFee * 0.8);

/** Mínimo que o outro clube aceita (não é mostrado). */
function clubReserve(talk, listing, form) {
  const slack = careerRNG("mk-reserve", talk.key, windowKey(talk.date), form).float(0.87, 0.97);
  return clubTarget(listing, form) * (listing.status === "none" ? Math.max(slack, 0.94) : slack);
}

function closeRound(talk, signal) {
  talk.patience = Math.max(0, talk.patience - (signal === "perto" ? 1 : signal === "longe" ? 2 : 3));
  talk.round++;
  if (talk.patience <= 0 || talk.round > TALK_ROUNDS) {
    talk.stage = "dead";
    talk.counter = null;
  }
}

/** Rodada com o clube. offer: { form, value, installments }. Altera e devolve a negociação. */
export function offerToClub(talk, listing, player, offer, date = talk.date) {
  if (talk.stage !== "club") return talk;
  const form = offer.form;
  const value = Math.max(0, Math.round(Number(offer.value) || 0));
  const entry = { who: "me", stage: "club", form, value, installments: offer.installments || 1, date };
  talk.log.push(entry);
  talk.form = form;
  if (form !== "buy" && !canLoan(listing, player)) {
    entry.signal = "nao";
    talk.log.push({ who: "club", stage: "club", text: "O clube só negocia a venda.", date });
    return talk;
  }
  const reserve = clubReserve(talk, listing, form);
  // Aceitar a contraproposta sempre fecha. Parcelar vale um pouco menos para quem vende.
  const accepted =
    (talk.counter && talk.counter.form === form && value >= talk.counter.value) ||
    value * (offer.installments === 2 ? 0.95 : 1) >= reserve;
  if (accepted) {
    entry.signal = "aceito";
    talk.agreed = { form, value, installments: form === "buy" ? offer.installments || 1 : 1 };
    talk.stage = "player";
    talk.round = 1;
    talk.patience = TALK_PATIENCE;
    talk.counter = null;
    return talk;
  }
  const ratio = value / reserve;
  entry.signal = ratio >= 0.88 ? "perto" : ratio >= 0.65 ? "longe" : "ofensa";
  closeRound(talk, entry.signal);
  if (talk.stage === "club") {
    const target = clubTarget(listing, form);
    const step = (talk.round - 1) / TALK_ROUNDS;
    const ask = Math.ceil(Math.max(reserve, target - (target - reserve) * step) / 50000) * 50000;
    talk.counter = { form, value: ask };
    talk.log.push({ who: "club", stage: "club", form, value: ask, date });
  }
  return talk;
}

/** O que o jogador pede e se ele quer vir. my: { avgOvr }. */
export function playerDemand(talk, listing, player, my) {
  const rng = careerRNG("mk-demand", talk.key, windowKey(talk.date));
  let mult = 1.02 + rng.next() * 0.18;
  if (player.ovr >= my.avgOvr + 3) mult += 0.12;
  if (player.clubOvr > my.avgOvr + 3) mult += 0.12;
  if (talk.form === "pre") mult += 0.1;
  const gap = Math.max(player.ovr - my.avgOvr, player.clubOvr - my.avgOvr);
  const interest = gap >= 10 ? 0 : gap >= 6 ? 1 : gap >= 2 ? 2 : 3;
  return {
    interest,
    wage: Math.round((listing.wage * mult) / 1000) * 1000,
    signing: talk.form === "pre" ? listing.wage * 4 : 0,
  };
}

/** Rodada com o jogador. offer: { wage (por mês), months }. */
export function offerToPlayer(talk, listing, player, my, offer, date = talk.date) {
  if (talk.stage !== "player") return talk;
  const d = playerDemand(talk, listing, player, my);
  const months = Math.max(12, Math.min(60, Number(offer.months) || 36));
  const wage = Math.max(0, Math.round(Number(offer.wage) || 0));
  const entry = { who: "me", stage: "player", wage, months, date };
  talk.log.push(entry);
  if (d.interest === 0) {
    entry.signal = "nao";
    talk.stage = "dead";
    talk.log.push({ who: "player", stage: "player", text: "Não quero jogar nesse nível agora.", date });
    return talk;
  }
  // Veterano prefere contrato longo; um ano só pesa para todos.
  const isLoan = talk.form === "loan" || talk.form === "loanOption";
  const term = isLoan ? 1 : months <= 12 ? 0.93 : player.age >= 30 && months >= 36 ? 1.05 : 1;
  const ratio = (wage * term) / d.wage;
  if (ratio >= 0.97 || (talk.counter && wage >= talk.counter.wage && months >= talk.counter.months)) {
    entry.signal = "aceito";
    talk.stage = "done";
    talk.contract = { wage, months, signing: d.signing };
    talk.counter = null;
    return talk;
  }
  entry.signal = ratio >= 0.88 ? "perto" : ratio >= 0.7 ? "longe" : "ofensa";
  closeRound(talk, entry.signal);
  if (talk.stage === "player") {
    talk.counter = { wage: d.wage, months: Math.max(24, months) };
    talk.log.push({ who: "player", stage: "player", ...talk.counter, date });
  }
  return talk;
}

/**
 * Conversa do Mercado antigo que um save deixou em andamento: empréstimo, pré-contrato
 * ou compra já na etapa do jogador. Ela termina na janela antiga; conversa nova vai para a mesa.
 */
export function legacyTalk(market, key) {
  const t = market?.talks?.[key];
  return t?.log?.length && (t.stage === "club" || t.stage === "player") && !(t.form === "buy" && t.stage === "club") ? t : null;
}

export const talkBlockedUntil = (talk) =>
  talk?.stage === "dead" ? addDays(talk.log.at(-1)?.date || talk.date, TALK_COOLDOWN_DAYS) : null;

/** Custo imediato e a prazo do que foi combinado. */
export function dealCost(agreed, signing = 0) {
  const now = agreed.installments === 2 ? Math.ceil(agreed.value / 2) : agreed.value;
  return { now: now + signing, later: agreed.value - (agreed.installments === 2 ? now : agreed.value) };
}

/* ---------- vendas ---------- */
export const askPriceOf = (p) => (Number(p?.askPrice) > 0 ? Number(p.askPrice) : getPlayerMarketValue(p));

/** Interesse de outros clubes em quem está na sua lista: 0 (nenhum) a 3 (alto). */
export function saleInterest(p) {
  const age = Number(p.age) || 25;
  let score;
  if (p.transferStatus === "loan") score = age <= 23 ? 3 : 2;
  else {
    const ratio = askPriceOf(p) / Math.max(1, getPlayerMarketValue(p));
    score = ratio <= 0.9 ? 3 : ratio <= 1.05 ? 2 : ratio <= 1.3 ? 1 : 0;
    if (age <= 22 && ratio <= 1.5) score++;
  }
  if (age >= 32) score--;
  if (p.matchStatus === "injury") score--;
  return Math.max(0, Math.min(3, score));
}
export const INTEREST_LABELS = ["Nenhum", "Baixo", "Médio", "Alto"];
// Chance de proposta por SEMANA, por nível de interesse (0 a 3). Antes era
// sorteada uma vez por jogo (~1 por semana); com o tempo dia a dia o sorteio é
// diário, com a chance diária que, composta em 7 dias, dá a mesma chance
// semanal: p_dia = 1 - (1 - p)^(1/7). A semente continua presa à data.
export const OFFER_CHANCE_WEEK = Object.freeze([0.03, 0.15, 0.3, 0.45]);
export const dailyChance = (weekly) => 1 - Math.pow(1 - weekly, 1 / 7);
export const OFFER_CHANCE_DAY = Object.freeze(OFFER_CHANCE_WEEK.map(dailyChance));

/**
 * Sorteia propostas por quem está na lista. clubs: [{ name, file, ovr }].
 * days: dias cobertos por este sorteio (1 no dia a dia; o tamanho do pulo na Data FIFA e na virada).
 */
export function rollProposals(coach, squad, clubs, days = 1) {
  const created = [];
  if (!isTransferWindowOpen(coach.currentDate, coach.calendarType || "eu") || !clubs.length) return created;
  for (const p of squad.filter(Boolean)) {
    if (p.loan || !p.transferStatus || p.transferStatus === "none") continue;
    if (coach.proposals.filter((x) => x.playerId === p.id).length >= 3) continue;
    const rng = careerRNG("proposal", coach.currentDate, p.id);
    const chance = days > 1 ? 1 - Math.pow(1 - OFFER_CHANCE_DAY[saleInterest(p)], days) : OFFER_CHANCE_DAY[saleInterest(p)];
    if (rng.next() >= chance) continue;
    const ovr = ovrOf(p);
    const fit = clubs.filter((c) => Math.abs(c.ovr - ovr) <= 5);
    const club = rng.pick(fit.length ? fit : clubs);
    if (coach.proposals.some((x) => x.playerId === p.id && x.from === club.name)) continue;
    const mv = getPlayerMarketValue(p);
    const loan = p.transferStatus === "loan";
    const option = loan && rng.next() < 0.5;
    const base = loan ? mv * rng.float(0.05, 0.1) : Math.min(askPriceOf(p), mv * 1.1) * rng.float(0.8, 0.98);
    const prop = {
      id: Date.parse(`${coach.currentDate}T12:00:00Z`) + Number(p.id),
      playerId: p.id,
      playerName: p.name,
      from: club.name,
      fromFile: club.file,
      value: Math.max(50000, Math.round(base / 50000) * 50000),
      type: loan ? (option ? TALK_FORMS.loanOption : TALK_FORMS.loan) : TALK_FORMS.buy,
      option: option ? Math.round((mv * 1.05) / 50000) * 50000 : 0,
      date: coach.currentDate,
      deadline: [addDays(coach.currentDate, PROPOSAL_DAYS), windowCloseDate(coach.currentDate, coach.calendarType || "eu")].sort()[0],
      patience: TALK_PATIENCE,
      round: 1,
      log: [],
    };
    prop.log.push({ who: "club", value: prop.value, date: prop.date });
    coach.proposals.push(prop);
    created.push(prop);
  }
  return created;
}

/** Contraproposta por um jogador seu. Devolve "aceito", "perto", "longe" ou "encerrada". */
export function counterProposal(prop, asked, date) {
  const first = prop.log.find((l) => l.who === "club")?.value || prop.value;
  const max = first * careerRNG("mk-max", prop.id, prop.from).float(1.06, 1.32);
  const entry = { who: "me", value: asked, date };
  prop.log.push(entry);
  if (asked <= max) {
    prop.value = asked;
    entry.signal = "aceito";
    return "aceito";
  }
  entry.signal = asked <= max * 1.12 ? "perto" : "longe";
  prop.patience = Math.max(0, prop.patience - (entry.signal === "perto" ? 1 : 2));
  prop.round++;
  if (prop.patience <= 0 || prop.round > TALK_ROUNDS) return "encerrada";
  const raised = Math.round((prop.value + (max - prop.value) * 0.5) / 50000) * 50000;
  prop.value = Math.max(prop.value, raised);
  prop.log.push({ who: "club", value: prop.value, date });
  return entry.signal;
}

/* ---------- entrada e saída de jogadores ---------- */
const CLEAN = { status: "reserva", matchStatus: "normal", captain: false, form: 0, transferStatus: "none" };

/** Monta o jogador que chega. contract: { wage, months }; loan: { from, fromFile, until, option }. */
export function buildSigning(source, squad, coach, contract, loan = null) {
  const valid = squad.filter(Boolean);
  const p = { ...source };
  for (const k of ["askPrice", "listedAt", "loan", "injuryGames", "suspensionGames", "injury", "wageMultiplier"]) delete p[k];
  const marketValue = getPlayerMarketValue(source);
  const baseWage = getPlayerMonthlyWage({ marketValue });
  return {
    ...p,
    ...CLEAN,
    fitness: 100,
    marketValue,
    id: nextPlayerId(valid, coach),
    number: freeShirtNumber(valid, source.number),
    group: groupForNewSigning(valid),
    contractMonths: contract.months,
    ...(contract.wage > 0 ? { wageMultiplier: contract.wage / baseWage } : {}),
    ...(loan ? { loan } : {}),
  };
}

export function sendOnLoan(coach, squad, prop) {
  const idx = squad.findIndex((p) => p && p.id === prop.playerId);
  if (idx === -1) return null;
  const [player] = squad.splice(idx, 1);
  if (idx < 11 && squad[10]) squad[10].status = "titular";
  const entry = {
    player: { ...player, ...CLEAN },
    club: prop.from,
    clubFile: prop.fromFile || null,
    since: coach.currentDate,
    until: seasonEnd(coach.currentDate, coach.calendarType),
    option: prop.option || 0,
    games: 0,
    noteSum: 0,
  };
  ensureMarketState(coach).loansOut.push(entry);
  return entry;
}

export function returnFromLoan(coach, squad, entry) {
  const m = ensureMarketState(coach);
  m.loansOut = m.loansOut.filter((l) => l !== entry && l.player.id !== entry.player.id);
  const valid = squad.filter(Boolean);
  const p = { ...entry.player, ...CLEAN, fitness: 100, group: groupForNewSigning(valid) };
  // O contrato correu durante o empréstimo; no mínimo volta com o último mês.
  const away = Math.max(0, monthIndex(coach.currentDate) - monthIndex(entry.since || coach.currentDate));
  p.contractMonths = Math.max(1, (p.contractMonths ?? 24) - away);
  if (valid.some((x) => x.id === p.id)) p.id = nextPlayerId(valid, coach);
  p.number = freeShirtNumber(valid, p.number);
  squad.push(p);
  return p;
}

export function addHistory(coach, item) {
  const m = ensureMarketState(coach);
  m.history.unshift({ date: coach.currentDate, ...item });
  m.history = m.history.slice(0, 60);
}

/* ---------- passagem do tempo ---------- */
/**
 * Processa o que venceu entre a última data vista e a data atual: prazos de
 * proposta, parcelas, pré-contratos e empréstimos. Pode rodar mais de uma vez
 * na mesma data sem repetir efeito. Devolve avisos { kind, ... } para a Inbox.
 */
export function processMarketTick(coach, squad, { dateLabel = "", canLeave = () => true, beforeLeave = () => {} } = {}) {
  const m = ensureMarketState(coach);
  const now = coach.currentDate;
  const news = [];
  const days = Math.max(0, daysBetween(m.lastTick || now, now));

  // Proposta que já está na mesa de negociação vence lá (dealDesk.js), não duas vezes.
  const onDesk = new Set((coach.dealDesk?.deals || []).map((d) => d.proposalId));
  coach.proposals = coach.proposals.filter((p) => onDesk.has(p.id) || p.deadline >= now);
  const open = isTransferWindowOpen(now, coach.calendarType || "eu");
  for (const [k, t] of Object.entries(m.talks)) {
    const end = talkBlockedUntil(t);
    // Compra e empréstimo só existem com a janela aberta; pré-contrato segue.
    const over = windowKey(t.date) !== windowKey(now) || (!open && t.form !== "pre");
    if (end ? end <= now : over) delete m.talks[k];
  }

  const due = m.payables.filter((x) => x.month <= monthIndex(now));
  m.payables = m.payables.filter((x) => x.month > monthIndex(now));
  for (const x of due) {
    recordFinanceTransaction(coach, {
      type: "expense",
      category: "transfers",
      desc: `2ª parcela: ${x.name}`,
      amount: x.amount,
      dateStr: dateLabel,
    });
    news.push({ kind: "payable", name: x.name, amount: x.amount });
  }

  for (const l of [...m.loansOut]) {
    const games = Math.floor((days + (l.carry || 0)) / 7);
    l.carry = (days + (l.carry || 0)) % 7;
    const rng = careerRNG("mk-loan-games", l.player.id, now);
    for (let i = 0; i < Math.min(games, 40); i++) {
      if (rng.next() < 0.7) {
        l.games++;
        l.noteSum = Math.round((l.noteSum + rng.float(5.8, 7.8)) * 10) / 10;
      }
    }
    if (l.until > now) continue;
    if (l.option > 0 && careerRNG("mk-option", l.player.id, l.since).next() < 0.4) {
      m.loansOut = m.loansOut.filter((x) => x !== l);
      recordFinanceTransaction(coach, {
        type: "revenue",
        category: "transfers",
        desc: `Opção de compra: ${l.player.name} (${l.club})`,
        amount: l.option,
        dateStr: dateLabel,
      });
      addHistory(coach, { name: l.player.name, from: coach.teamName, to: l.club, value: l.option, type: "Opção de compra" });
      news.push({ kind: "optionUsed", name: l.player.name, club: l.club, amount: l.option });
    } else {
      returnFromLoan(coach, squad, l);
      news.push({ kind: "loanBack", name: l.player.name, club: l.club });
    }
  }

  for (let i = squad.length - 1; i >= 0; i--) {
    const p = squad[i];
    if (!p?.loan || p.loan.until > now) continue;
    if (!canLeave(p)) {
      // Sem gente para completar o time, o empréstimo ganha mais um mês.
      p.loan.until = addDays(now, 30);
      news.push({ kind: "loanExtended", name: p.name, club: p.loan.from });
      continue;
    }
    beforeLeave(p);
    squad.splice(squad.indexOf(p), 1);
    if (p.loan.key) coach.signedPlayers = (coach.signedPlayers || []).filter((k) => k !== p.loan.key);
    if (i < 11 && squad[10]) squad[10].status = "titular";
    news.push({ kind: "loanEnd", name: p.name, club: p.loan.from });
  }

  for (const c of m.preContracts.filter((x) => x.arrives <= now)) {
    const arrived = buildSigning(c.player, squad, coach, c.contract);
    // Papel combinado no pré-contrato pela mesa (dealDesk.js) chega com o jogador.
    if (c.role) arrived.promisedRole = c.role;
    squad.push(arrived);
    addHistory(coach, { name: c.player.name, from: c.from, to: coach.teamName, value: 0, type: "Fim de contrato" });
    if (c.key) coach.signedPlayers = [...new Set([...(coach.signedPlayers || []), c.key])];
    news.push({ kind: "arrival", name: c.player.name, club: c.from });
  }
  m.preContracts = m.preContracts.filter((x) => x.arrives > now);

  m.lastTick = now;
  return news;
}

/* ---------- transferências entre outros clubes ---------- */
/**
 * Negócios dos outros clubes na janela aberta, dia a dia até a data atual.
 * players: [{ key, name, ovr, age, value, club, clubName, league, clubOvr }].
 */
export function worldTransfers(players, clubs, iso, calendarType, { skipClub = null, skipKeys = new Set() } = {}) {
  if (!isTransferWindowOpen(iso, calendarType)) return [];
  let day = iso;
  while (isTransferWindowOpen(addDays(day, -1), calendarType)) day = addDays(day, -1);
  // Quem você contratou continua no sorteio e só é pulado depois: tirá-lo da lista
  // mudaria todos os negócios já anunciados na janela.
  const pool = players.filter((p) => p.ovr >= 70 && p.club !== skipClub);
  if (!pool.length) return [];
  const targets = clubs.filter((c) => c.file !== skipClub);
  const moved = new Set();
  const out = [];
  for (; day <= iso; day = addDays(day, 1)) {
    const rng = careerRNG("mk-world", day);
    for (let i = rng.int(2, 6); i > 0; i--) {
      // O melhor de três sorteios: negócios de nome aparecem mais.
      const p = [rng.pick(pool), rng.pick(pool), rng.pick(pool)].sort((a, b) => b.ovr - a.ovr)[0];
      const roll = rng.next();
      const price = rng.float(0.85, 1.3);
      const pick = rng.next();
      const dest = targets.filter((c) => c.file !== p.club && Math.abs(c.ovr - p.ovr) <= 4);
      if (moved.has(p.key) || skipKeys.has(p.key) || !dest.length) continue;
      moved.add(p.key);
      const to = dest[Math.floor(pick * dest.length)];
      const type = roll < 0.68 ? "Compra" : roll < 0.9 ? "Empréstimo" : "Fim de contrato";
      const value = type === "Compra" ? p.value * price : type === "Empréstimo" ? p.value * 0.07 * price : 0;
      out.push({
        key: p.key,
        date: day,
        name: p.name,
        from: p.clubName,
        fromLeague: p.league,
        to: to.name,
        toFile: to.file,
        toLeague: to.league,
        value: Math.round(value / 100000) * 100000,
        type,
      });
    }
  }
  return out.reverse();
}
