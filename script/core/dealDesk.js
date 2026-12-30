// Mesa de negociação: regras de compra, venda e contrato do jogador, sem DOM.
// Tudo o que ela guarda fica em coach.dealDesk. Sorteios só pela semente da carreira.
// Ligação com o resto do jogo: ver docs/NEGOCIACAO.md.
import {
  parseGameDate,
  toGameDateStr,
  formatGameDateShort,
  getPlayerMarketValue,
  isTransferWindowOpen,
  isGoalkeeper,
  normalizeCalendarType,
  normalizeStr,
  escapeHtml,
} from "./appUtils.js";
import {
  recordFinanceTransaction,
  ensureFinanceFields,
  getPlayerMonthlyWage,
  calculateMonthlyPayroll,
  calculateClubAverageOvr,
  calculateMonthlySponsorAndTV,
} from "./financeEngine.js";
import { getTransferAllowance } from "./clubMood.js";
import { TRANSFER_BAN_TEXT, isTransferBanned } from "./federation.js";
import { describeRolePromise } from "./rolePromises.js";
import { careerRNG } from "./rng.js";
import { adoptLoans, bookFee, borrowPlayer, endLoan, ensureMoves, movePlayer } from "./clubMoves.js";
import { groupForNewSigning } from "./squadGroups.js";
import { addHistory, arrivalDate, ensureMarketState, marketBudget, nextPlayerId, playerDemand } from "./transferEngine.js";

export const ROUNDS = 3; // rodadas = paciência do outro lado
export const REPLY_DAYS = 1; // a resposta chega no dia seguinte
export const ANSWER_DAYS = 3; // prazo para responder uma proposta recebida
export const AGREEMENT_DAYS = 4; // prazo para acertar com o jogador
export const LOAN_FEE = 0.1; // taxa do empréstimo com opção, sobre o preço da opção
export const GOAL_MATCHES = 20; // meta do bônus
export const ROLES = ["reserva", "rotacao", "titular"];
export const FORMS = { cash: "Compra definitiva", loanOption: "Empréstimo com opção de compra", loan: "Empréstimo até o fim da temporada" };
const HISTORY_TYPE = { cash: "Compra", loan: "Empréstimo", loanOption: "Empréstimo com opção" };
/** Formas de chegada pela mesa: a compra de sempre, empréstimo (com ou sem opção) e pré-contrato. */
export const BUY_FORMS = { cash: "Compra definitiva", loan: "Empréstimo até o fim da temporada", loanOption: "Empréstimo com opção de compra", pre: "Pré-contrato" };
const PRE_WAGE = 1.1; // quem assina pré-contrato pede 10% a mais, como no Mercado antigo
const PRE_SIGNING = 4; // luvas do pré-contrato: 4 salários da lista
const LOAN_MONTHS = 12; // contrato de quem chega emprestado, como no Mercado antigo
const LOAN_OPTION_ASK = 0.8; // com opção de compra, o clube pede 80% da taxa do empréstimo
const INSTALLMENT_MONTHS = 6;
const WAGE_RATE = 0.0045; // mesma proporção de getPlayerMonthlyWage
const MIN_WAGE = 15000;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const addDays = (iso, n) => {
  const d = parseGameDate(iso);
  d.setDate(d.getDate() + n);
  return toGameDateStr(d);
};
export const daysBetween = (a, b) => Math.round((parseGameDate(b) - parseGameDate(a)) / 86400000);
const addMonths = (iso, n) => {
  const d = parseGameDate(iso);
  const day = d.getDate();
  const target = new Date(d.getFullYear(), d.getMonth() + n, 1, 12);
  target.setDate(Math.min(day, new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()));
  return toGameDateStr(target);
};

/** Passo "redondo" para um valor: 48 mi anda de 0,5 em 0,5; 95 mil, de 1 em 1. */
export function niceStep(value) {
  const raw = Math.max(1000, Number(value) || 0) / 100;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const m = raw / pow;
  return Math.max(500, (m < 1.5 ? 1 : m < 3.5 ? 2 : 5) * pow);
}
export const roundTo = (value, step) => Math.round(value / step) * step;
const nice = (v) => Math.round(roundTo(v, niceStep(v)));

/** Último dia da janela aberta em `date`, ou null com a janela fechada. */
export function windowEnd(date, calendarType) {
  if (!isTransferWindowOpen(date, calendarType)) return null;
  const d = parseGameDate(date);
  let last = null;
  for (let i = 0; i < 12; i++) {
    const first = new Date(d.getFullYear(), d.getMonth() + i, 1, 12);
    if (!isTransferWindowOpen(first, calendarType)) break;
    last = new Date(d.getFullYear(), d.getMonth() + i + 1, 0, 12);
  }
  return toGameDateStr(last);
}
/** Fim da temporada em curso: 31/12 no calendário sul-americano, 30/06 no europeu. */
export function seasonEnd(date, calendarType) {
  const d = parseGameDate(date);
  if (normalizeCalendarType(calendarType) === "br") return `${d.getFullYear()}-12-31`;
  return `${d.getMonth() >= 6 ? d.getFullYear() + 1 : d.getFullYear()}-06-30`;
}

export function ensureDesk(coach) {
  const desk = coach.dealDesk && typeof coach.dealDesk === "object" ? coach.dealDesk : (coach.dealDesk = { schema: 1 });
  for (const key of ["deals", "blocks", "loans", "payables", "goals", "sellOns", "owed", "refused"]) {
    if (!Array.isArray(desk[key])) desk[key] = [];
  }
  return desk;
}

const cal = (coach) => coach.calendarType || "eu";
const ownKey = (id) => `own#${id}`;
export const marketKey = (p) => `${p.clubFile || p.clubName}#${p.id}`;
const isBlocked = (desk, club, key, date) =>
  desk.blocks.some((b) => b.key === key && normalizeStr(b.club) === normalizeStr(club) && b.until >= date);
const step = (deal, date, who, value, extra = {}) => deal.steps.push({ date, who, value, ...extra });

const message = (deal, date, slug, data) => ({
  id: `deal-${deal.id}-${slug}-${date}`,
  type: "transfer",
  category: "market",
  icon: "handshake",
  color: "var(--accent)",
  actionLabel: "ABRIR NEGOCIAÇÃO",
  actionView: "negotiation",
  dealId: deal.id,
  savedDate: date,
  ...data,
});

// ---------------------------------------------------------------- Orçamento

/** Caixa e verba (já com o peso da Diretoria) depois de uma movimentação de transferência, sem gravar nada. */
export function projectBudget(coach, delta) {
  const c = ensureFinanceFields({ budget: coach.budget, transferBudget: coach.transferBudget, transactions: [] });
  if (delta) recordFinanceTransaction(c, { type: delta > 0 ? "revenue" : "expense", category: "transfers", amount: Math.abs(delta) });
  return { cash: c.budget, verba: getTransferAllowance({ ...c, boardConfidence: coach.boardConfidence }) };
}
/** Folha livre: o que sobra por mês de patrocínio e TV depois dos salários. */
export function freePayroll(squad) {
  return calculateMonthlySponsorAndTV(calculateClubAverageOvr(squad)) - calculateMonthlyPayroll(squad);
}
const pay = (coach, date, desc, amount) =>
  recordFinanceTransaction(coach, {
    type: amount > 0 ? "revenue" : "expense",
    category: "transfers",
    desc,
    amount: Math.abs(amount),
    dateStr: formatGameDateShort(date),
  });

// ------------------------------------------------------------------- Termos

/** Extras oferecidos nas listas; o bônus acompanha o tamanho do negócio. */
export function extraOptions(baseValue) {
  const bonus = nice(baseValue * 0.06);
  return [
    { id: "none" },
    { id: "sellOn", pct: 15 },
    { id: "sellOn", pct: 10 },
    { id: "bonus", amount: bonus },
  ];
}
/** O que entra (venda) ou sai (compra) no dia do acerto. */
export function upfront(terms) {
  // A proposta que chega pelo Mercado já traz a taxa combinada.
  if (terms.form === "loanOption") return terms.fee ?? Math.round(terms.value * LOAN_FEE);
  if (terms.payment === "two") return Math.round(terms.value / 2);
  return terms.value;
}
// Peso dos extras para quem paga (venda) ou para quem recebe (compra).
const extraWorth = (extra, value) =>
  extra?.id === "sellOn" ? value * (extra.pct / 100) * 0.35 : extra?.id === "bonus" ? extra.amount * 0.5 : 0;

const signalOf = (score) => (score >= 0.93 ? "ql" : score >= 0.78 ? "pt" : "lg");

// ------------------------------------------------------------ Vender

/** Transforma cada proposta de coach.proposals em uma negociação com prazo. */
export function adoptProposals(coach, squad) {
  const desk = ensureDesk(coach);
  const now = coach.currentDate;
  coach.proposals = (coach.proposals || []).filter((prop) => {
    if (desk.deals.some((d) => d.proposalId === prop.id)) return true;
    const player = squad.find((p) => p && p.id === prop.playerId);
    if (!player || isBlocked(desk, prop.from, ownKey(prop.playerId), now)) return false;
    // Um clube com conversa aberta por este jogador não abre outra.
    if (desk.deals.some((d) => d.kind === "sell" && d.playerId === prop.playerId && d.club === prop.from)) return false;
    const loan = prop.type !== "Compra";
    // Com opção, a mesa negocia o preço da opção; o valor da proposta é a taxa.
    const offer = loan && prop.option > 0
      ? { value: prop.option, fee: prop.value, form: "loanOption", extra: { id: "none" } }
      : { value: prop.value, form: loan ? "loan" : "cash", extra: { id: "none" } };
    const deal = {
      id: `v${prop.id}`,
      kind: "sell",
      stage: "club",
      state: "yours",
      proposalId: prop.id,
      playerId: prop.playerId,
      name: prop.playerName,
      club: prop.from,
      patience: ROUNDS,
      offer,
      steps: [],
      openedAt: prop.date || now,
      // Propostas de saves antigos contam o prazo a partir de agora.
      deadline: addDays(prop.date && daysBetween(prop.date, now) <= ANSWER_DAYS ? prop.date : now, ANSWER_DAYS),
    };
    step(deal, deal.openedAt, "club", offer.value, { form: deal.offer.form });
    desk.deals.push(deal);
    prop.deadline = deal.deadline; // lido pelo Inbox
    return true;
  });
  return desk;
}

/** Guarda a oferta que você não aceitou, para o histórico com o clube. */
function rememberRefusal(coach, deal, date) {
  const desk = ensureDesk(coach);
  desk.refused.push({ date, club: deal.club, playerId: deal.playerId, name: deal.name, value: deal.offer.value, form: deal.offer.form });
  desk.refused = desk.refused.slice(-60);
}
/** Ofertas do mesmo clube que você já recusou, da mais nova para a mais velha. Só lê. */
export const refusedOffers = (coach, club) =>
  (coach?.dealDesk?.refused || []).filter((r) => normalizeStr(r.club) === normalizeStr(club)).reverse();

/** Teto secreto de quem quer comprar: fixo para a negociação inteira. */
function buyerCeiling(deal, player) {
  const first = deal.steps[0]?.value || deal.offer.value;
  const rng = careerRNG("deal-ceiling", deal.id);
  const ceiling = first * rng.float(1.05, 1.28);
  if (deal.offer.form === "loan") return ceiling;
  return Math.max(ceiling, Math.min(first * 1.35, getPlayerMarketValue(player) * rng.float(0.95, 1.1)));
}
function buyerCost(terms) {
  // Com empréstimo e opção o clube só compra se quiser: aceita um preço maior.
  const base = terms.form === "loanOption" ? terms.value * 0.88 : terms.value;
  return base + extraWorth(terms.extra, terms.value);
}

/** Limites do elenco para a saída de um jogador; null quando pode sair. */
export function saleRestriction(squad, player) {
  const valid = squad.filter(Boolean);
  if (valid.length <= 11) return "O elenco precisa de pelo menos 11 jogadores.";
  if (isGoalkeeper(player) && valid.filter(isGoalkeeper).length <= 1) return "O elenco precisa de pelo menos 1 goleiro.";
  return null;
}

function takeFromSquad(squad, playerId) {
  const index = squad.findIndex((p) => p && p.id === playerId);
  if (index === -1) return null;
  const [player] = squad.splice(index, 1);
  if (index < 11 && squad[10]) squad[10].status = "titular";
  return player;
}

/** Até quando a conversa encerrada fica bloqueada: o fim da janela, para toda forma. */
const blockUntil = (coach) => windowEnd(coach.currentDate, cal(coach));
/** Encerra a conversa; devolve até quando ela ficou bloqueada (ou null). */
function closeDeal(coach, deal, { block = true } = {}) {
  const desk = ensureDesk(coach);
  desk.deals = desk.deals.filter((d) => d.id !== deal.id);
  if (deal.proposalId) coach.proposals = (coach.proposals || []).filter((p) => p.id !== deal.proposalId);
  if (!block) return null;
  const until = blockUntil(coach, deal);
  if (until) desk.blocks.push({ club: deal.club, key: deal.kind === "sell" ? ownKey(deal.playerId) : deal.key, until });
  return until;
}
/** Quando a conversa encerrada pode recomeçar, para as mensagens. */
const retakeText = () => "A conversa só pode ser retomada na próxima janela.";

function completeSale(coach, squad, deal, date, out) {
  const desk = ensureDesk(coach);
  const player = squad.find((p) => p && p.id === deal.playerId);
  const restriction = player ? saleRestriction(squad, player) : "O jogador não está mais no elenco.";
  if (restriction) {
    closeDeal(coach, deal);
    out.messages.push(message(deal, date, "caiu", {
      title: `Venda não concluída: ${escapeHtml(deal.name)}`,
      desc: restriction,
      longDesc: `A venda de <strong>${escapeHtml(deal.name)}</strong> para o <strong>${escapeHtml(deal.club)}</strong> não pôde ser concluída. ${restriction}`,
      actionLabel: "IR PARA O MERCADO",
      actionView: "transfer",
    }));
    return { ok: false, reason: restriction };
  }
  const { value, form, extra } = deal.offer;
  takeFromSquad(squad, player.id);
  out.squadChanged = true;
  const cash = upfront(deal.offer);
  const loan = form !== "cash";
  movePlayer(coach, { player, to: { name: deal.club }, loan, dealId: deal.id, fee: cash, date });
  pay(coach, date, `${loan ? "Empréstimo" : "Venda"} de ${player.name} para ${deal.club}`, cash);
  if (loan) {
    desk.loans.push({
      id: deal.id,
      club: deal.club,
      player,
      since: date,
      until: seasonEnd(date, cal(coach)),
      option: form === "loanOption" ? value : 0,
      extra: form === "loanOption" ? extra : { id: "none" },
    });
  } else {
    registerExtras(coach, deal, player, extra, date);
  }
  if (coach.market) addHistory(coach, { name: player.name, from: coach.teamName, to: deal.club, value: cash, type: HISTORY_TYPE[form] });
  // Os outros interessados no mesmo jogador saem junto.
  for (const other of [...desk.deals]) {
    if (other.kind === "sell" && other.playerId === player.id) closeDeal(coach, other, { block: false });
  }
  coach.proposals = (coach.proposals || []).filter((p) => p.playerId !== player.id);
  out.messages.push(message(deal, date, "fechada", {
    icon: "banknote",
    title: `${loan ? "Empréstimo fechado" : "Venda fechada"}: ${escapeHtml(player.name)}`,
    desc: `${escapeHtml(deal.club)} · ${moneyText(cash)} no caixa.`,
    longDesc: `<strong>${escapeHtml(player.name)}</strong> ${loan ? "foi emprestado ao" : "é do"} <strong>${escapeHtml(deal.club)}</strong>. Entraram <strong>${moneyText(cash)}</strong> no caixa.${loan ? `<br><br>O empréstimo vai até ${formatGameDateShort(seasonEnd(date, cal(coach)))}, e o ${escapeHtml(deal.club)} paga o salário.${form === "loanOption" ? ` A opção de compra é de ${moneyText(value)}.` : ""}` : ""}`,
    actionLabel: "VER FINANÇAS",
    actionView: "finance",
  }));
  return { ok: true };
}

// Vendas definitivas de um jogador no extrato: vale por qualquer tela que o venda.
const salesOf = (coach, name) =>
  (coach.transactions || []).filter((t) => t?.type === "revenue" && String(t.desc).startsWith(`Venda de ${name} `));

/** Paga ao clube antigo a porcentagem combinada sobre a sua venda. */
function settleOwed(coach, squad, now, note) {
  const desk = ensureDesk(coach);
  desk.owed = desk.owed.filter((o) => {
    if (squad.some((p) => p?.dealId === o.id) || desk.loans.some((l) => l.player.dealId === o.id)) return true;
    const sale = salesOf(coach, o.name)[o.sales];
    if (!sale) return false; // saiu sem venda
    const share = Math.round((sale.amount * o.pct) / 100);
    pay(coach, now, `${o.pct}% da venda de ${o.name} ao ${o.club}`, -share);
    note(o.id, "porcentagem", `${o.pct}% da venda de ${escapeHtml(o.name)}`, `${moneyText(share)} pagos ao ${escapeHtml(o.club)}, como combinado na compra.`);
    return false;
  });
}
/** Porcentagem que sai de uma venda definitiva, para mostrar antes de confirmar. */
export const owedShare = (coach, player) => coach.dealDesk?.owed?.find((o) => o.id === player?.dealId)?.pct || 0;

function registerExtras(coach, deal, player, extra, date) {
  const desk = ensureDesk(coach);
  if (extra?.id === "sellOn") {
    desk.sellOns.push({ id: deal.id, name: player.name, club: deal.club, pct: extra.pct, value: getPlayerMarketValue(player), since: date });
  } else if (extra?.id === "bonus") {
    desk.goals.push({ id: deal.id, side: "in", name: player.name, club: deal.club, amount: extra.amount, until: seasonEnd(date, cal(coach)) });
  }
}

// ------------------------------------------------------------ Comprar

/** Forma de uma compra; negociações de saves antigos são todas compra definitiva. */
export const formOf = (deal) => deal?.form || "cash";
export const isLoanForm = (form) => form === "loan" || form === "loanOption";
const preFee = () => ({ value: 0, form: "pre", payment: "one", extra: { id: "none" } });

/**
 * Rascunho de compra; só entra no save quando a primeira oferta é enviada.
 * form: "cash" (padrão), "loan", "loanOption" ou "pre". Empréstimo e pré-contrato
 * precisam da linha do Mercado: listing { loanFee, optionValue, wage, endMonth }.
 * O pré-contrato já começa com o jogador, e o papel pedido sai do seu elenco (squad).
 */
export function draftPurchase(coach, player, { form = "cash", listing = null, squad = [] } = {}) {
  const desk = ensureDesk(coach);
  const key = marketKey(player);
  const current = desk.deals.find((d) => d.kind === "buy" && d.key === key);
  if (current) return { deal: current };
  if (!BUY_FORMS[form]) return { error: "Forma de negociação desconhecida." };
  if (form !== "cash" && !listing) return { error: "Faltam os dados do Mercado para esta negociação." };
  if ((coach.signedPlayers || []).includes(key) || (coach.market?.preContracts || []).some((c) => c.key === key)) {
    return { error: `${player.name} já fechou com o seu clube.` };
  }
  if (isTransferBanned(coach)) return { error: TRANSFER_BAN_TEXT };
  // Pré-contrato também só com a janela aberta; fora dela, só jogador sem clube (outra rota).
  if (!isTransferWindowOpen(coach.currentDate, cal(coach))) return { error: "A janela de transferências está fechada." };
  const club = player.clubName || "Clube";
  if (isBlocked(desk, club, key, coach.currentDate)) {
    if (form === "pre") return { error: `${player.name} encerrou a conversa até o fim desta janela.` };
    return { error: `O ${club} encerrou a conversa por ${player.name} até o fim desta janela.` };
  }
  const { computedOvr, computedMarketValue, ...snapshot } = player;
  if (!snapshot.ovr && computedOvr) snapshot.ovr = computedOvr;
  snapshot.marketValue = getPlayerMarketValue(player) || computedMarketValue;
  const deal = {
    id: `c${key}-${coach.currentDate}`,
    kind: "buy",
    stage: "club",
    state: "draft",
    key,
    player: snapshot,
    name: player.name,
    club,
    patience: ROUNDS,
    offer: null, // o que o clube pede, quando já pediu
    steps: [],
    openedAt: coach.currentDate,
  };
  if (form === "cash") return { deal };
  deal.form = form;
  // Pedido e interesse do jogador seguem o Mercado antigo (transferEngine.playerDemand).
  const valid = squad.filter(Boolean);
  const avgOvr = valid.length ? valid.reduce((sum, p) => sum + ovrOf(p), 0) / valid.length : ovrOf(snapshot);
  deal.market = {
    wage: Number(listing.wage) || getPlayerMonthlyWage(snapshot),
    ovr: Number(listing.ovr) || ovrOf(snapshot),
    clubOvr: Number(listing.clubOvr) || Number(listing.ovr) || ovrOf(snapshot),
    avgOvr: Number(listing.avgOvr) || avgOvr,
  };
  if (isLoanForm(form)) {
    const fee = Number(listing.loanFee);
    if (!(fee > 0)) return { error: "O clube não informou a taxa do empréstimo." };
    deal.loanFee = fee;
    deal.option = Math.max(0, Math.round(Number(listing.optionValue) || 0)); // fixa, não se negocia
    return { deal };
  }
  // Pré-contrato: sem taxa entre clubes, a conversa começa com o jogador.
  const endMonth = Number(listing.endMonth);
  if (!Number.isFinite(endMonth)) return { error: "Falta a data de fim do contrato do jogador." };
  deal.arrives = arrivalDate(endMonth);
  deal.signing = Math.round(deal.market.wage * PRE_SIGNING);
  deal.agreed = preFee();
  openPlayerStage(coach, squad, deal, coach.currentDate);
  deal.state = "draft";
  return { deal };
}

/** Preço público do clube na forma negociada: o da lista ou a taxa do empréstimo. */
export function clubAsk(deal) {
  const form = formOf(deal);
  if (form === "loan") return deal.loanFee;
  if (form === "loanOption") return Math.round(deal.loanFee * LOAN_OPTION_ASK);
  return Number(deal.player.marketAsk) || 0;
}
/** O que sai do caixa entre clubes no acerto (compra) ou entra (venda). Pré-contrato: nada. */
export function dealCash(deal, terms) {
  const form = formOf(deal);
  if (deal.kind !== "buy" || form === "cash") return upfront(terms);
  return form === "pre" ? 0 : Math.round(Number(terms.value) || 0);
}

/** Piso secreto do clube vendedor, fixo para a negociação. Vindo do Mercado, parte do preço pedido na lista. */
function sellerFloor(deal) {
  const ask = clubAsk(deal);
  if (ask > 0) {
    const slack = careerRNG("deal-floor", deal.id).float(0.87, 0.97);
    return ask * (deal.player.marketStatus === "none" ? Math.max(slack, 0.94) : slack);
  }
  return getPlayerMarketValue(deal.player) * careerRNG("deal-floor", deal.id).float(0.9, 1.12);
}
const sellerGain = (terms) => terms.value * (terms.payment === "two" ? 0.97 : 1) + extraWorth(terms.extra, terms.value);

const ovrOf = (p) => Number(p?.baseOvr ?? p?.ovr ?? p?.rating) || 70;
/** Papel que o jogador espera, pela força dele diante do seu elenco. */
export function expectedRole(squad, player) {
  const top = squad.filter(Boolean).map(ovrOf).sort((a, b) => b - a);
  const ovr = ovrOf(player);
  if (ovr >= (top[10] ?? 0)) return "titular";
  return ovr >= (top[18] ?? 0) ? "rotacao" : "reserva";
}
function openPlayerStage(coach, squad, deal, date) {
  const p = deal.player;
  const rng = careerRNG("deal-agent", deal.id);
  const wage = getPlayerMonthlyWage(p);
  const age = Number(p.age) || 25;
  const form = formOf(deal);
  deal.fee = deal.agreed;
  deal.stage = "player";
  deal.state = "yours";
  deal.patience = ROUNDS;
  deal.deadline = addDays(date, AGREEMENT_DAYS);
  deal.wageNow = wage;
  // Empréstimo e pré-contrato: o mesmo pedido e o mesmo interesse do Mercado antigo.
  const old = deal.market ? marketDemand(deal) : null;
  if (old) deal.interest = old.interest;
  deal.demand = {
    wage: old ? old.wage : nice(Math.max(MIN_WAGE, wage * rng.float(1.2, 1.55) * (form === "pre" ? PRE_WAGE : 1))),
    // Empréstimo vai até o fim da temporada: não tem anos de contrato.
    years: isLoanForm(form) ? 0 : age <= 22 ? 5 : age <= 28 ? 4 : age <= 31 ? 3 : 2,
    role: expectedRole(squad, p),
  };
  deal.firstWage = deal.demand.wage;
  step(deal, date, "agent", deal.demand.wage, { years: deal.demand.years, role: deal.demand.role });
}
/** Pedido do Mercado antigo; a chave é a do jogador e a meia-temporada da abertura, como lá. */
function marketDemand(deal) {
  const m = deal.market;
  return playerDemand({ key: deal.key, date: deal.openedAt, form: formOf(deal) }, { wage: m.wage }, { ovr: m.ovr, clubOvr: m.clubOvr }, { avgOvr: m.avgOvr });
}
export const REFUSAL_TEXT = "Não quero jogar nesse nível agora.";
function agentScore(deal, terms) {
  const { years, role } = deal.demand;
  if (deal.market) {
    // Regra do Mercado antigo: fecha com 97% do pedido; veterano vale mais o contrato longo.
    const age = Number(deal.player.age) || 25;
    const term = isLoanForm(formOf(deal)) ? 1 : age >= 30 && terms.years >= 3 ? 1.05 : 1;
    const gap = ROLES.indexOf(terms.role) - ROLES.indexOf(role);
    return (terms.wage * term) / (deal.firstWage * 0.97) + (gap < 0 ? gap * 0.14 : 0);
  }
  // O piso vem do primeiro pedido: baixar o pedido não baixa o piso.
  const floor = Math.max(MIN_WAGE, deal.firstWage * careerRNG("deal-agent-floor", deal.id).float(0.8, 0.92));
  const roleGap = ROLES.indexOf(terms.role) - ROLES.indexOf(role);
  return terms.wage / floor + (roleGap < 0 ? roleGap * 0.14 : Math.min(1, roleGap) * 0.03) - Math.abs(terms.years - years) * 0.04;
}

/** Pré-contrato assinado: as luvas saem hoje e o jogador chega quando o contrato dele acabar. */
function completePreContract(coach, deal, terms, date, out) {
  const cost = deal.signing || 0;
  const m = ensureMarketState(coach);
  // Já assinado numa gravação anterior: não paga de novo.
  if (!m.preContracts.some((c) => c.key === deal.key)) {
    const { clubFile, clubName, computedOvr, computedMarketValue, marketAsk, marketStatus, ...source } = deal.player;
    m.preContracts.push({ key: deal.key, player: source, from: deal.club, arrives: deal.arrives, contract: { wage: terms.wage, months: terms.years * 12, signing: cost }, role: terms.role });
    if (cost > 0) pay(coach, date, `Luvas do pré-contrato: ${deal.name}`, -cost);
  }
  delete m.talks[deal.key];
  m.watch = m.watch.filter((w) => w.key !== deal.key);
  closeDeal(coach, deal, { block: false });
  out.messages.push(message(deal, date, "assinou", {
    icon: "file-signature",
    title: `Pré-contrato: ${escapeHtml(deal.name)}`,
    desc: `Chega do ${escapeHtml(deal.club)} em ${formatGameDateShort(deal.arrives)}.`,
    longDesc: `<strong>${escapeHtml(deal.name)}</strong> assinou pré-contrato por ${terms.years} anos, com salário de <strong>${moneyText(terms.wage)}</strong> por mês, e chega do <strong>${escapeHtml(deal.club)}</strong> em ${formatGameDateShort(deal.arrives)}, sem taxa de transferência. Saíram <strong>${moneyText(cost)}</strong> de luvas do caixa.`,
    actionLabel: "VER FINANÇAS",
    actionView: "finance",
  }));
  return { ok: true };
}

function completeSigning(coach, squad, deal, terms, date, out) {
  const desk = ensureDesk(coach);
  const fee = deal.fee;
  const form = formOf(deal);
  const loan = isLoanForm(form);
  const cost = dealCash(deal, fee) + (deal.signing || 0);
  // O caixa pode ficar no vermelho até o limite de crédito, como no resto do Mercado.
  if (cost > marketBudget(coach, squad).spendable) return { ok: false, reason: `O caixa e o crédito não cobrem ${moneyText(cost)}.` };
  if (form === "pre") return completePreContract(coach, deal, terms, date, out);
  // Já entrou no elenco numa gravação anterior: não paga nem inscreve de novo.
  if (!squad.some((p) => p?.dealId === deal.id)) {
    const { clubFile, clubName, computedOvr, computedMarketValue, marketAsk, marketStatus, leaving, ...clean } = deal.player;
    const valid = squad.filter(Boolean);
    const used = new Set(valid.map((p) => p.number));
    let number = clean.number;
    if (!number || used.has(number)) for (number = 2; number < 99 && used.has(number); number++);
    squad.push({
      ...clean,
      id: nextPlayerId(valid, coach),
      dealId: deal.id,
      group: groupForNewSigning(valid),
      status: "reserva",
      matchStatus: "normal",
      captain: false,
      fitness: 100,
      form: 0,
      transferStatus: "none",
      contractMonths: loan ? LOAN_MONTHS : terms.years * 12,
      promisedRole: terms.role,
      wageMultiplier: terms.wage / Math.max(1, getPlayerMarketValue(clean) * WAGE_RATE),
      number,
      matchesPlayed: 0,
      ratingHistory: clean.ratingHistory || [],
      // Mesmo formato do Mercado antigo: o fim do empréstimo é tratado em processMarketTick.
      ...(loan ? { loan: { key: deal.key, from: deal.club, fromFile: deal.player.clubFile || null, since: date, until: seasonEnd(date, cal(coach)), option: form === "loanOption" ? deal.option || 0 : 0 } } : {}),
    });
    out.squadChanged = true;
  }
  pay(coach, date, `${loan ? "Empréstimo" : "Contratação"} de ${deal.name} (${deal.club})${fee.payment === "two" ? ", 1ª parcela" : ""}`, -cost);
  if (fee.payment === "two") {
    desk.payables.push({ id: deal.id, name: deal.name, club: deal.club, amount: fee.value - cost, due: addMonths(date, INSTALLMENT_MONTHS) });
  }
  if (fee.extra?.id === "bonus") {
    desk.goals.push({ id: deal.id, side: "out", name: deal.name, club: deal.club, amount: fee.extra.amount, until: seasonEnd(date, cal(coach)), played: 0, last: 0 });
  }
  // Porcentagem devida ao clube antigo quando você vender o jogador.
  if (fee.extra?.id === "sellOn") desk.owed.push({ id: deal.id, name: deal.name, club: deal.club, pct: fee.extra.pct, sales: salesOf(coach, deal.name).length });
  if (coach.market) {
    addHistory(coach, { name: deal.name, from: deal.club, to: coach.teamName, value: fee.value, type: HISTORY_TYPE[form] });
    coach.market.watch = coach.market.watch.filter((w) => w.key !== deal.key);
    delete coach.market.talks[deal.key];
  }
  if (deal.player.clubFile) coach.signedPlayers = [...new Set([...(coach.signedPlayers || []), deal.key])];
  // Empréstimo de chegada fica registrado como empréstimo: no fim, volta ao clube dele (endBorrow).
  const origin = { file: deal.player.clubFile, name: deal.club };
  if (loan) borrowPlayer(coach, { key: deal.key, player: deal.player, from: origin, fee: cost, date });
  else movePlayer(coach, { player: deal.player, from: origin, fee: cost, date });
  closeDeal(coach, deal, { block: false });
  const until = seasonEnd(date, cal(coach));
  if (loan) {
    out.messages.push(message(deal, date, "assinou", {
      icon: "user-plus",
      title: `Reforço anunciado: ${escapeHtml(deal.name)}`,
      desc: `Emprestado até ${formatGameDateShort(until)}, ${moneyText(terms.wage)} por mês.`,
      longDesc: `<strong>${escapeHtml(deal.name)}</strong> chegou emprestado do <strong>${escapeHtml(deal.club)}</strong> até ${formatGameDateShort(until)}, com salário de <strong>${moneyText(terms.wage)}</strong> por mês. Saíram <strong>${moneyText(cost)}</strong> de taxa do caixa.${form === "loanOption" && deal.option ? ` A opção de compra é de ${moneyText(deal.option)}.` : ""}${describeRolePromise(terms.role) ? `<br><br>${describeRolePromise(terms.role)}` : ""}`,
      actionLabel: "VER ELENCO",
      actionView: "table",
    }));
    return { ok: true };
  }
  out.messages.push(message(deal, date, "assinou", {
    icon: "user-plus",
    title: `Reforço anunciado: ${escapeHtml(deal.name)}`,
    desc: `${terms.years} anos de contrato, ${moneyText(terms.wage)} por mês.`,
    longDesc: `<strong>${escapeHtml(deal.name)}</strong> assinou por ${terms.years} anos, com salário de <strong>${moneyText(terms.wage)}</strong> por mês. Saíram <strong>${moneyText(cost)}</strong> do caixa${fee.payment === "two" ? `; a 2ª parcela vence em ${formatGameDateShort(addMonths(date, INSTALLMENT_MONTHS))}` : ""}.${describeRolePromise(terms.role) ? `<br><br>${describeRolePromise(terms.role)}` : ""}`,
    actionLabel: "VER ELENCO",
    actionView: "table",
  }));
  return { ok: true };
}

// ------------------------------------------------------------ Responder

/** Confere a contraproposta antes de gravar; devolve o motivo do erro ou null. */
function checkTerms(deal, terms) {
  if (!terms || typeof terms !== "object") return "Proposta sem valores.";
  if (deal.stage === "player") {
    if (!(Number(terms.wage) > 0)) return "Informe o salário.";
    if (!ROLES.includes(terms.role)) return "Escolha o papel no elenco.";
    const years = Number(terms.years);
    if (!isLoanForm(formOf(deal)) && !(Number.isInteger(years) && years >= 1 && years <= 5)) return "Escolha os anos de contrato.";
    return null;
  }
  if (!(Number(terms.value) > 0)) return "Informe o valor da proposta.";
  if (deal.kind === "buy" && isLoanForm(formOf(deal)) && !isLoanForm(terms.form)) return "Escolha a forma do empréstimo.";
  return null;
}

export const findDeal = (coach, id) => ensureDesk(coach).deals.find((d) => d.id === id) || null;

/**
 * Sua resposta: "accept", "counter" (com terms) ou "reject".
 * Muda coach e squad na memória; quem chama grava os dois.
 */
export function respond(coach, squad, deal, action, terms = null) {
  const out = { ok: true, messages: [], squadChanged: false };
  const desk = ensureDesk(coach);
  const date = coach.currentDate;
  if (deal.state === "waiting") return { ...out, ok: false, reason: "A proposta já foi enviada." };
  if (deal.state !== "draft" && !desk.deals.includes(deal)) return { ...out, ok: false, reason: "Esta negociação já terminou." };
  if (action === "reject") {
    if (deal.kind === "sell") rememberRefusal(coach, deal, date);
    step(deal, date, "you", 0, { act: "reject" });
    closeDeal(coach, deal, { block: deal.state !== "draft" });
    return out;
  }
  if (deal.kind === "buy" && isTransferBanned(coach)) return { ...out, ok: false, reason: TRANSFER_BAN_TEXT };
  if (!isTransferWindowOpen(date, cal(coach))) return { ...out, ok: false, reason: "A janela de transferências está fechada." };
  if (action === "counter") {
    const bad = checkTerms(deal, terms);
    if (bad) return { ...out, ok: false, reason: bad };
    if (deal.kind === "sell") rememberRefusal(coach, deal, date);
    // Empréstimo: com ou sem opção se escolhe antes da primeira oferta.
    if (deal.kind === "buy" && deal.stage === "club" && isLoanForm(formOf(deal))) {
      if (deal.state === "draft") deal.form = terms.form;
      terms = { value: terms.value, form: deal.form, payment: "one", extra: { id: "none" } };
    }
    if (deal.stage === "player" && isLoanForm(formOf(deal))) terms = { ...terms, years: 0 };
    if (deal.state === "draft") desk.deals.push(deal);
    step(deal, date, "you", deal.stage === "player" ? terms.wage : terms.value, { ...terms, act: "offer" });
    deal.pending = { ...terms, sentAt: date };
    deal.state = "waiting";
    deal.replyDue = addDays(date, REPLY_DAYS);
    // Enquanto espera o outro clube, a proposta sai da lista do que pede resposta.
    if (deal.proposalId) coach.proposals = (coach.proposals || []).filter((p) => p.id !== deal.proposalId);
    return out;
  }
  if (deal.kind === "sell") return { ...out, ...completeSale(coach, squad, deal, date, out), messages: out.messages, squadChanged: out.squadChanged };
  if (deal.stage === "club") {
    if (!deal.offer) return { ...out, ok: false, reason: "O clube ainda não pediu um valor." };
    deal.agreed = { ...deal.offer };
    step(deal, date, "you", deal.offer.value, { act: "accept" });
    openPlayerStage(coach, squad, deal, date);
    return out;
  }
  step(deal, date, "you", deal.demand.wage, { act: "accept" });
  if (deal.interest === 0) {
    // Recusa do Mercado antigo: o jogador não quer vir, e a conversa acaba.
    if (deal.state === "draft") desk.deals.push(deal);
    leaveTable(coach, deal, date, out, `respondeu: "${REFUSAL_TEXT}"`);
    return { ...out, ok: false, ended: true, reason: `${deal.name}: "${REFUSAL_TEXT}"` };
  }
  const res = completeSigning(coach, squad, deal, deal.demand, date, out);
  if (!res.ok) deal.steps.pop();
  return { ...out, ...res, messages: out.messages, squadChanged: out.squadChanged };
}

// ------------------------------------------------------------ Resposta deles

function leaveTable(coach, deal, date, out, why) {
  const until = closeDeal(coach, deal);
  const who = deal.stage === "player" ? `O empresário de ${deal.name}` : `O ${deal.club}`;
  out.messages.push(message(deal, date, "fim", {
    icon: "x-circle",
    color: "var(--danger)",
    title: `Negociação encerrada: ${escapeHtml(deal.name)}`,
    desc: `${escapeHtml(who)} ${why}`,
    longDesc: `${escapeHtml(who)} ${why}<br><br>${retakeText(deal, until)}`,
    actionLabel: "IR PARA O MERCADO",
    actionView: "transfer",
  }));
}

function receiveReply(coach, squad, deal, now, out) {
  const terms = deal.pending;
  const date = deal.replyDue;
  const mine = deal.steps[deal.steps.length - 1];
  delete deal.pending;
  delete deal.replyDue;
  deal.state = "yours";
  deal.deadline = addDays(now, ANSWER_DAYS);

  if (deal.stage === "player") {
    if (deal.interest === 0) return leaveTable(coach, deal, now, out, `respondeu: "${REFUSAL_TEXT}"`);
    const score = agentScore(deal, terms);
    if (score >= 1) {
      step(deal, date, "agent", terms.wage, { act: "accept" });
      const res = completeSigning(coach, squad, deal, terms, now, out);
      if (!res.ok) leaveTable(coach, deal, now, out, `aceitou, mas o clube não tinha caixa para fechar. ${res.reason}`);
      return;
    }
    mine.signal = signalOf(score);
    const lower = ROLES.indexOf(terms.role) < ROLES.indexOf(deal.demand.role);
    deal.patience -= lower && score < 0.93 ? 2 : 1;
    if (deal.patience <= 0) return leaveTable(coach, deal, now, out, "encerrou a conversa.");
    // No Mercado antigo o pedido do jogador não baixa.
    if (mine.signal !== "lg" && !deal.market) deal.demand.wage = Math.max(terms.wage, nice(deal.demand.wage - (deal.demand.wage - terms.wage) * 0.25));
    step(deal, date, "agent", deal.demand.wage, { years: deal.demand.years, role: deal.demand.role });
    out.messages.push(message(deal, now, `r${deal.patience}`, {
      title: `Resposta do empresário: ${escapeHtml(deal.name)}`,
      desc: `Pede ${moneyText(deal.demand.wage)} por mês. ${SIGNAL_TEXT[mine.signal]}`,
      longDesc: `O empresário de <strong>${escapeHtml(deal.name)}</strong> pede <strong>${moneyText(deal.demand.wage)}</strong> por mês. ${SIGNAL_TEXT[mine.signal]}`,
    }));
    return;
  }

  if (deal.kind === "buy") {
    const score = sellerGain(terms) / sellerFloor(deal);
    if (score >= 1) {
      deal.agreed = terms;
      step(deal, date, "club", terms.value, { act: "accept" });
      openPlayerStage(coach, squad, deal, now);
      const loan = isLoanForm(formOf(deal));
      out.messages.push(message(deal, now, "aceite", {
        title: `${escapeHtml(deal.club)} aceitou: ${escapeHtml(deal.name)}`,
        desc: `${moneyText(terms.value)} ${loan ? "de taxa do empréstimo" : "entre clubes"}. Falta acertar com o jogador.`,
        longDesc: `O <strong>${escapeHtml(deal.club)}</strong> aceitou <strong>${moneyText(terms.value)}</strong>${loan ? " de taxa pelo empréstimo de" : " por"} <strong>${escapeHtml(deal.name)}</strong>. Agora falta acertar ${loan ? "salário e papel no elenco" : "salário, anos e papel no elenco"} com o jogador.`,
      }));
      return;
    }
    mine.signal = signalOf(score);
    deal.patience -= 1;
    if (deal.patience <= 0) return leaveTable(coach, deal, now, out, "encerrou a conversa.");
    const margin = deal.patience === 2 ? 1.12 : 1.05;
    // Quem está no Mercado tem preço público: o clube nunca pede mais que ele.
    const cap = clubAsk(deal) || Infinity;
    const ask = nice(Math.max(terms.value, Math.min(cap, sellerFloor(deal) * margin)));
    deal.offer = { value: deal.offer ? Math.min(deal.offer.value, ask) : ask, payment: "one", extra: { id: "none" } };
    if (isLoanForm(formOf(deal))) deal.offer.form = deal.form;
    step(deal, date, "club", deal.offer.value, deal.offer.form ? { form: deal.offer.form } : {});
  } else {
    const player = squad.find((p) => p && p.id === deal.playerId);
    const ceiling = buyerCeiling(deal, player);
    const score = ceiling / buyerCost(terms);
    if (score >= 1) {
      step(deal, date, "club", terms.value, { act: "accept" });
      deal.offer = terms;
      completeSale(coach, squad, deal, now, out);
      return;
    }
    mine.signal = signalOf(score);
    deal.patience -= score < 0.6 ? 2 : 1;
    if (deal.patience <= 0) return leaveTable(coach, deal, now, out, "achou o valor alto demais e saiu da mesa.");
    // Só melhora a oferta quando o pedido está ao alcance, e nunca passa do teto.
    if (mine.signal !== "lg") {
      const raised = deal.offer.value + (Math.min(ceiling, terms.value) - deal.offer.value) * 0.55;
      deal.offer = { ...deal.offer, value: Math.max(deal.offer.value, Math.min(Math.floor(ceiling), nice(raised))) };
    }
    step(deal, date, "club", deal.offer.value, { form: deal.offer.form });
    coach.proposals = [...(coach.proposals || []), {
      id: deal.proposalId,
      playerId: deal.playerId,
      playerName: deal.name,
      from: deal.club,
      value: deal.offer.form === "loanOption" ? upfront(deal.offer) : deal.offer.value,
      option: deal.offer.form === "loanOption" ? deal.offer.value : 0,
      type: HISTORY_TYPE[deal.offer.form],
      date: now,
      deadline: deal.deadline,
    }];
  }
  out.messages.push(message(deal, now, `r${deal.patience}`, {
    title: `${escapeHtml(deal.club)} respondeu: ${escapeHtml(deal.name)}`,
    desc: `${deal.kind === "buy" ? "Pede" : "Oferece"} ${moneyText(deal.offer.value)}. ${SIGNAL_TEXT[mine.signal]}`,
    longDesc: `O <strong>${escapeHtml(deal.club)}</strong> não aceitou e agora ${deal.kind === "buy" ? "pede" : "oferece"} <strong>${moneyText(deal.offer.value)}</strong>. ${SIGNAL_TEXT[mine.signal]}`,
  }));
}
export const SIGNAL_TEXT = {
  lg: "Sua proposta ficou longe.",
  pt: "Sua proposta ficou perto.",
  ql: "Sua proposta ficou quase lá.",
};

// ------------------------------------------------------------ Passagem do tempo

/**
 * Leva a mesa até coach.currentDate: respostas que chegaram, prazos, fim da janela,
 * parcelas, metas, empréstimos e porcentagens de venda. Pode ser chamada sempre:
 * no mesmo dia, sem proposta nova, não muda nada.
 */
export function advanceDeals(coach, squad) {
  const out = { messages: [], squadChanged: false, changed: false };
  // Sem elenco carregado (menu inicial), toda venda pareceria órfã e sumiria do save.
  if (!coach?.currentDate || !squad?.length) return out;
  const desk = ensureDesk(coach);
  const before = JSON.stringify([desk, coach.proposals || [], ensureMoves(coach)]);
  adoptLoans(coach);
  const now = coach.currentDate;
  // Proposta recusada por outra tela (Inbox): vale como recusa, e o clube sai da mesa.
  for (const deal of [...desk.deals]) {
    if (deal.kind !== "sell") continue;
    if (!squad.some((p) => p && p.id === deal.playerId)) closeDeal(coach, deal, { block: false });
    else if (deal.state === "yours" && !(coach.proposals || []).some((p) => p.id === deal.proposalId)) {
      rememberRefusal(coach, deal, now);
      closeDeal(coach, deal);
    }
  }
  adoptProposals(coach, squad);
  const open = isTransferWindowOpen(now, cal(coach));
  // O bloqueio encerra as compras antes das respostas, para nenhuma assinar sozinha.
  // O clube não fica marcado: quitada a dívida, dá para voltar na mesma janela.
  if (isTransferBanned(coach)) {
    for (const deal of desk.deals.filter((d) => d.kind === "buy")) {
      closeDeal(coach, deal, { block: false });
      out.messages.push(message(deal, now, "ban", {
        icon: "ban",
        color: "var(--danger)",
        title: `Negociação cancelada: ${escapeHtml(deal.name)}`,
        desc: "O clube está em transfer ban e não pode contratar.",
        longDesc: `A Federação proibiu o clube de contratar, e a conversa por <strong>${escapeHtml(deal.name)}</strong> foi cancelada. Depois de quitar a dívida, dá para começar de novo.`,
        actionLabel: "VER FINANÇAS",
        actionView: "finance",
      }));
    }
  }
  for (const deal of [...desk.deals]) {
    if (!desk.deals.includes(deal)) continue; // saiu junto com outra venda
    if (deal.state === "waiting" && deal.replyDue <= now) receiveReply(coach, squad, deal, now, out);
    if (!desk.deals.includes(deal)) continue;
    if (!open) {
      leaveTable(coach, deal, now, out, "não fechou antes do fim da janela.");
    } else if (deal.state === "yours" && deal.deadline < now) {
      const until = closeDeal(coach, deal);
      out.messages.push(message(deal, now, "prazo", {
        icon: "clock",
        color: "var(--warning)",
        title: `Prazo vencido: ${escapeHtml(deal.name)}`,
        desc: `Sem a sua resposta, a conversa com ${deal.stage === "player" ? "o jogador" : `o ${escapeHtml(deal.club)}`} terminou.`,
        longDesc: `O prazo venceu em ${formatGameDateShort(deal.deadline)} sem a sua resposta. ${formOf(deal) === "pre" ? retakeText(deal, until) : `A conversa por <strong>${escapeHtml(deal.name)}</strong> só pode ser retomada na próxima janela.`}`,
        actionLabel: "IR PARA O MERCADO",
        actionView: "transfer",
      }));
    }
  }
  desk.blocks = desk.blocks.filter((b) => b.until >= now);
  settleObligations(coach, squad, now, out);
  out.changed = out.squadChanged || out.messages.length > 0 || JSON.stringify([coach.dealDesk, coach.proposals, coach.clubMoves]) !== before;
  return out;
}

function settleObligations(coach, squad, now, out) {
  const desk = ensureDesk(coach);
  const note = (id, slug, title, desc) =>
    out.messages.push(message({ id }, now, slug, { icon: "banknote", title, desc, longDesc: desc, actionLabel: "VER FINANÇAS", actionView: "finance" }));

  settleOwed(coach, squad, now, note);
  desk.payables = desk.payables.filter((x) => {
    if (x.due > now) return true;
    pay(coach, now, `2ª parcela de ${x.name} (${x.club})`, -x.amount);
    bookFee(coach, { club: x.club, amount: x.amount, date: now });
    note(x.id, "parcela", `2ª parcela paga: ${escapeHtml(x.name)}`, `${moneyText(x.amount)} ao ${escapeHtml(x.club)}.`);
    return false;
  });

  desk.goals = desk.goals.filter((g) => {
    if (g.side === "out") {
      const p = squad.find((x) => x?.dealId === g.id);
      if (!p) return false; // o jogador saiu do clube
      // matchesPlayed zera na virada da temporada: soma só o que andou.
      const played = Number(p.matchesPlayed) || 0;
      g.played += played >= g.last ? played - g.last : played;
      g.last = played;
      if (g.played >= GOAL_MATCHES) {
        pay(coach, now, `Bônus por metas de ${g.name} (${g.club})`, -g.amount);
        note(g.id, "meta", `Meta cumprida: ${escapeHtml(g.name)}`, `${GOAL_MATCHES} jogos pelo clube: bônus de ${moneyText(g.amount)} pago ao ${escapeHtml(g.club)}.`);
        return false;
      }
      return g.until >= now;
    }
    if (g.until >= now) return true;
    // Jogador vendido não é acompanhado jogo a jogo: a meta sai pela semente.
    if (careerRNG("deal-goal", g.id).chance(0.55)) {
      pay(coach, now, `Bônus por metas de ${g.name} (${g.club})`, g.amount);
      note(g.id, "meta", `Meta cumprida: ${escapeHtml(g.name)}`, `O ${escapeHtml(g.club)} pagou o bônus de ${moneyText(g.amount)}.`);
    }
    return false;
  });

  // Revenda pelo outro clube: um sorteio por ano, a partir do ano seguinte, por 4 anos.
  desk.sellOns = desk.sellOns.filter((s) => {
    const years = Math.floor(daysBetween(s.since, now) / 365);
    for (let y = (s.checked || 0) + 1; y <= Math.min(4, years); y++) {
      s.checked = y;
      const rng = careerRNG("deal-sellon", s.id, y);
      if (!rng.chance(0.25)) continue;
      const price = nice(s.value * rng.float(0.8, 1.4));
      const share = Math.round((price * s.pct) / 100);
      // O novo clube dele é escolhido em clubRosters.js, que conhece a lista de clubes.
      const resold = coach.clubMoves?.in?.find((e) => e.dealId === s.id);
      if (resold) resold.resale = price;
      pay(coach, now, `${s.pct}% da revenda de ${s.name} (${s.club})`, share);
      note(s.id, "revenda", `Revenda de ${escapeHtml(s.name)}`, `O ${escapeHtml(s.club)} vendeu o jogador por ${moneyText(price)}. Seus ${s.pct}% renderam ${moneyText(share)}.`);
      return false;
    }
    return years < 4;
  });

  desk.loans = desk.loans.filter((l) => {
    if (l.until >= now) return true;
    const mv = getPlayerMarketValue(l.player);
    if (l.option && careerRNG("deal-option", l.id).chance(clamp(0.5 + (mv - l.option) / mv, 0.1, 0.9))) {
      pay(coach, now, `Opção de compra de ${l.player.name} (${l.club})`, l.option);
      bookFee(coach, { club: l.club, amount: -l.option, date: now });
      registerExtras(coach, l, l.player, l.extra, now);
      endLoan(coach, l.id, { stays: true });
      note(l.id, "opcao", `Opção exercida: ${escapeHtml(l.player.name)}`, `O ${escapeHtml(l.club)} pagou ${moneyText(l.option)} e ficou com o jogador.`);
      return false;
    }
    endLoan(coach, l.id);
    const valid = squad.filter(Boolean);
    const months = Math.max(0, Math.round(daysBetween(l.since, now) / 30.4));
    const taken = valid.some((p) => p.id === l.player.id);
    squad.push({
      ...l.player,
      id: taken ? Math.max(...valid.map((p) => Number(p.id) || 0)) + 1 : l.player.id,
      age: (Number(l.player.age) || 25) + 1,
      contractMonths: Math.max(1, (l.player.contractMonths ?? 24) - months),
      group: groupForNewSigning(valid),
      status: "reserva",
      matchStatus: "normal",
      captain: false,
      fitness: 100,
      form: 0,
      transferStatus: "none",
      matchesPlayed: 0,
      sumRatings: 0,
      avgRating: 0,
      goals: 0,
      assists: 0,
      compStats: {},
      ratingHistory: [],
    });
    out.squadChanged = true;
    note(l.id, "volta", `De volta: ${escapeHtml(l.player.name)}`, `O empréstimo ao ${escapeHtml(l.club)} terminou e o jogador voltou ao elenco.`);
    return false;
  });
}

// ------------------------------------------------------------ Esperar um dia

/**
 * Esperar um dia adia o próximo jogo dentro da mesma semana. Só pode enquanto a
 * semana ainda fecha no dia certo (>= 3 dias de descanso), para a temporada não crescer.
 */
export function canWaitDay(coach, nextType) {
  if (!coach?.currentDate || !nextType) return false;
  const offset = clamp(Number(coach.weekDayOffset) || 0, 0, 6);
  return offset + 1 <= (nextType === "cup" || nextType === "continental" ? 1 : 4);
}
export function waitOneDay(coach, nextType) {
  if (!canWaitDay(coach, nextType)) return false;
  const d = parseGameDate(coach.currentDate);
  // O fechamento do mês roda depois do próximo jogo; sem este marco, virar o mês aqui o pularia.
  if (!Number.isFinite(Number(coach.lastClosedMonthIdx ?? NaN))) coach.lastClosedMonthIdx = d.getFullYear() * 12 + d.getMonth();
  coach.weekDayOffset = (Number(coach.weekDayOffset) || 0) + 1;
  coach.currentDate = addDays(coach.currentDate, 1);
  return true;
}

export const pendingDeals = (coach) => (coach?.dealDesk?.deals || []).filter((d) => d.state === "yours");

/** Dinheiro como na maquete, em euro: "€48 mi", "€180 mil". */
export function moneyText(value) {
  const n = Math.round(Number(value) || 0);
  const abs = Math.abs(n);
  const sign = n < 0 ? "−" : "";
  const f = (v, d) => v.toLocaleString("pt-BR", { maximumFractionDigits: d });
  if (abs >= 999_500) return `${sign}€${f(abs / 1e6, abs < 1e7 ? 2 : 1)} mi`;
  if (abs >= 1000) return `${sign}€${f(abs / 1000, abs < 1e5 ? 1 : 0)} mil`;
  return `${sign}€${abs}`;
}
