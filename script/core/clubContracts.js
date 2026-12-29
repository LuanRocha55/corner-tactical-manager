/**
 * Contratos do clube: patrocínio das mangas (três marcas, pagamento mensal) e as
 * três saídas de um contrato, iguais para marca e jogador: acordo, romper pagando
 * ou romper sem pagar. Romper sem pagar abre processo na Federação.
 *
 * Sem DOM e sem gravação: as funções mudam o coach e devolvem as mensagens.
 * Sorteio só com a semente da carreira.
 */
import { applyGroupEffects, relaxMood } from "./clubMood.js";
import { advanceFederation, addDays, getOpenDebts, openDebt } from "./federation.js";
import {
  calculateClubAverageOvr,
  calculateMonthlySponsorAndTV,
  getPlayerMonthlyWage,
  recordFinanceTransaction,
  toFreeAgentEntries,
} from "./financeEngine.js";
import { careerRNG } from "./rng.js";
import { escapeHtml, formatGameDateShort, formatMoney, normalizeCalendarType } from "./appUtils.js";

// `share` é a parte do patrocínio e TV mensal do clube que a marca paga.
// `sign` é a reação ao fechar; `leave`, a da torcida quando o clube rompe ou faz acordo.
export const SLEEVE_BRANDS = [
  { id: "pao", name: "Pão da Colina", trade: "Padaria do bairro", initials: "PC", color: "#c98a3a", share: 0.12 * (25 / 90), sign: { crowd: 3, board: 1 }, leave: -4 },
  { id: "ventos", name: "Seguros Quatro Ventos", trade: "Seguradora", initials: "4V", color: "#3b6fd6", share: 0.12 * (40 / 90), sign: { board: 3, crowd: 1 }, leave: -1, default: true },
  { id: "fumaca", name: "Fumaça Azul", trade: "Cigarro eletrônico", initials: "FA", color: "#6b7a90", share: 0.12, sign: { board: 2, crowd: -6 }, leave: 3, disliked: true },
];
export const REFUSE_BRANDS = "recusar";
export const REFUSE_EFFECTS = { board: -1 };

export const OFFER_DAYS = 21;
export const OFFER_MIN_MONTHS = 2;
export const AFTER_BREAK_DISCOUNT = 0.2;
// Chance de a marca ou o jogador aceitar o acordo: uma tentativa por mês.
export const DEAL_CHANCE = 0.6;

const SPONSOR_COST = { deal: 0.25, paid: 0.5, unpaid: 0.5 };
const PLAYER_COST = { deal: 0.5, paid: 1, unpaid: 1 };
const SPONSOR_EFFECTS = {
  deal: { board: -1, squad: 0, staff: 0 },
  paid: { board: -3, squad: 0, staff: 0 },
  unpaid: { board: -5, squad: -2, staff: -3 },
};
const PLAYER_EFFECTS = {
  deal: { board: 0, squad: -1, staff: 0 },
  paid: { board: -2, squad: -2, staff: 0 },
  unpaid: { board: -4, squad: -6, staff: -3 },
};
const STAR_RELEASE_CROWD = -4;
const EXIT_LABELS = { deal: "Acordo", paid: "Romper pagando", unpaid: "Romper sem pagar" };

export const findBrand = (id) => SLEEVE_BRANDS.find((b) => b.id === id) || null;

const monthKey = (iso) => String(iso || "").slice(0, 7);
const monthIndex = (iso) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1;
const cash = (coach) => Number(coach?.budget) || 0;
const roundTo = (v, step) => Math.max(step, Math.round(v / step) * step);

/** Campos novos com valor padrão; save antigo ganha tudo ao abrir. */
export function ensureContracts(coach) {
  if (!coach.sleeve || typeof coach.sleeve !== "object") coach.sleeve = {};
  // Sempre o mesmo objeto: quem já guardou coach.sleeve continua vendo as mudanças.
  const s = coach.sleeve;
  s.contract = s.contract || null;
  s.offer = s.offer || null;
  s.nextOfferMonth = Number.isFinite(s.nextOfferMonth) ? s.nextOfferMonth : 0;
  s.breaks = Number(s.breaks) || 0;
  s.discount = Boolean(s.discount);
  s.skipSeason = Boolean(s.skipSeason);
  s.closedSeason = s.closedSeason ?? null;
  if (!Array.isArray(coach.debts)) coach.debts = [];
  return s;
}

/** Pagamentos mensais que ainda cabem na temporada (jan a dez ou jul a jun). */
export function monthsLeftInSeason(iso, calendarType) {
  const month = Number(iso.slice(5, 7));
  const last = normalizeCalendarType(calendarType) === "br" ? 12 : 6;
  return ((last - month + 12) % 12) + 1;
}

function sponsorMessage(coach, step, fields, contract = null) {
  return {
    id: `contrato-mangas-${step}-${coach.currentDate}`,
    type: "contract",
    category: "management",
    icon: "handshake",
    color: "var(--warning)",
    actionLabel: "VER CONTRATOS",
    actionView: "finance",
    savedDate: formatGameDateShort(coach.currentDate),
    ...fields,
    ...(contract ? { _contract: contract } : {}),
  };
}

// --- Oferta das três marcas -------------------------------------------------

function maybeOfferSleeve(coach, squadList) {
  const s = coach.sleeve;
  if (s.contract || s.offer || s.skipSeason) return [];
  if (monthIndex(coach.currentDate) < s.nextOfferMonth) return [];
  if (getOpenDebts(coach).some((d) => d.kind === "sponsor")) return [];
  if (monthsLeftInSeason(coach.currentDate, coach.calendarType) < OFFER_MIN_MONTHS) return [];
  const base = calculateMonthlySponsorAndTV(calculateClubAverageOvr(squadList));
  const cut = s.discount ? 1 - AFTER_BREAK_DISCOUNT : 1;
  s.offer = {
    id: `mangas-${coach.currentDate}`,
    offeredAt: coach.currentDate,
    expiresAt: addDays(coach.currentDate, OFFER_DAYS),
    monthly: Object.fromEntries(SLEEVE_BRANDS.map((b) => [b.id, roundTo(base * b.share * cut, 5000)])),
  };
  const lines = SLEEVE_BRANDS.map((b) => `• <strong>${b.name}</strong> (${b.trade}): ${formatMoney(s.offer.monthly[b.id])} por mês`);
  const fallback = SLEEVE_BRANDS.find((b) => b.default).name;
  return [
    sponsorMessage(
      coach,
      "oferta",
      {
        title: "Três marcas querem as mangas da camisa",
        desc: "Quem paga mais nem sempre agrada a torcida",
        longDesc: `O contrato paga por mês e vai até o fim da temporada:<br><br>${lines.join("<br>")}<br><br>Escolha até ${formatGameDateShort(s.offer.expiresAt)}. Sem escolha, vale ${fallback}.`,
        actionLabel: "VER PROPOSTAS",
      },
      { type: "sleeve-offer", offerId: s.offer.id },
    ),
  ];
}

/** Fecha com uma marca ou recusa as três (`REFUSE_BRANDS`). */
export function chooseSleeveBrand(coach, brandId, { offerId = null, automatic = false } = {}) {
  const s = ensureContracts(coach);
  if (!s.offer || (offerId && s.offer.id !== offerId)) return { ok: false, reason: "Esta proposta não está mais na mesa.", messages: [] };
  if (brandId === REFUSE_BRANDS) {
    s.offer = null;
    s.skipSeason = true;
    applyGroupEffects(coach, REFUSE_EFFECTS, { source: "patrocinio", message: "As três marcas das mangas foram recusadas." });
    return { ok: true, messages: [] };
  }
  const brand = findBrand(brandId);
  if (!brand) return { ok: false, reason: "Marca desconhecida.", messages: [] };
  const months = monthsLeftInSeason(coach.currentDate, coach.calendarType);
  s.contract = {
    brandId,
    monthly: s.offer.monthly[brandId],
    signedAt: coach.currentDate,
    monthsLeft: months,
    dealRefusedMonth: null,
  };
  s.offer = null;
  applyGroupEffects(coach, brand.sign, { source: "patrocinio", message: `Patrocínio das mangas: ${brand.name}.` });
  const messages = [
    sponsorMessage(coach, "fechado", {
      color: "var(--accent)",
      title: `Patrocínio fechado: ${brand.name}`,
      desc: `${formatMoney(s.contract.monthly)} por mês até o fim da temporada`,
      longDesc: `${automatic ? "O prazo para escolher terminou e a diretoria fechou com a opção padrão.<br><br>" : ""}<strong>Marca:</strong> ${brand.name}<br><strong>Pagamento mensal:</strong> ${formatMoney(s.contract.monthly)}<br><strong>Pagamentos previstos:</strong> ${months}<br><br>Dá para sair do contrato em Finanças, com custo.`,
    }),
  ];
  return { ok: true, messages };
}

function paySleeve(coach, months) {
  const contract = coach.sleeve.contract;
  const brand = findBrand(contract?.brandId);
  let income = 0;
  for (let i = 0; i < months && contract?.monthsLeft > 0; i++) {
    recordFinanceTransaction(coach, {
      type: "revenue",
      category: "sponsor",
      desc: `Patrocínio das mangas: ${brand.name}`,
      amount: contract.monthly,
      dateStr: formatGameDateShort(coach.currentDate),
    });
    contract.monthsLeft -= 1;
    income += contract.monthly;
  }
  return income;
}

// --- Saídas do contrato -----------------------------------------------------

function buildOptions({ coach, remaining, rates, effects, crowd, dealBlocked, dealAfter, paidAfter, unpaidAfter }) {
  const after = { deal: dealAfter, paid: paidAfter, unpaid: unpaidAfter };
  return Object.keys(EXIT_LABELS).map((id) => {
    const cost = Math.round(remaining * rates[id]);
    let blocked = null;
    if (id !== "unpaid" && cash(coach) < cost) blocked = "O caixa não cobre este valor.";
    if (id === "deal" && dealBlocked) blocked = "Já recusaram um acordo neste mês.";
    return {
      id,
      label: EXIT_LABELS[id],
      cost,
      debt: id === "unpaid",
      chance: id === "deal" ? DEAL_CHANCE : null,
      effects: { ...effects[id], crowd },
      after: after[id],
      blocked,
    };
  });
}

export function quoteSponsorExit(coach) {
  const s = ensureContracts(coach);
  const c = s.contract;
  if (!c) return null;
  const brand = findBrand(c.brandId);
  const remaining = c.monthly * c.monthsLeft;
  const second = s.breaks >= 1;
  const none = "Sem marca nas mangas até a próxima temporada";
  return {
    kind: "sponsor",
    title: `Sair do contrato com ${brand.name}`,
    subject: brand.name,
    monthly: c.monthly,
    months: c.monthsLeft,
    remaining,
    remainingLabel: "Falta receber",
    options: buildOptions({
      coach,
      remaining,
      rates: SPONSOR_COST,
      effects: SPONSOR_EFFECTS,
      crowd: brand.leave,
      dealBlocked: c.dealRefusedMonth === monthKey(coach.currentDate),
      dealAfter: "Novas marcas no mês que vem",
      paidAfter: second ? none : `Novas marcas no mês que vem, pagando ${AFTER_BREAK_DISCOUNT * 100}% menos nesta temporada`,
      unpaidAfter: second ? `Processo na Federação. ${none}` : "Processo na Federação. Nenhuma marca nova até quitar",
    }),
  };
}

const ovrOf = (p) => Number(p?.baseOvr ?? p?.ovr ?? p?.rating) || 0;

/** Um dos três maiores OVR do elenco. */
export function isTopPlayer(player, squadList) {
  const top = [...(squadList || [])].filter(Boolean).sort((a, b) => ovrOf(b) - ovrOf(a)).slice(0, 3);
  return top.some((p) => p.id === player?.id);
}

export function quotePlayerExit(coach, player, squadList) {
  const wage = getPlayerMonthlyWage(player);
  // Contrato já vencido e prorrogado mês a mês deve só o mês corrente.
  const months = player.contractRollover ? 1 : Math.max(1, Number(player.contractMonths ?? 24) || 0);
  return {
    kind: "player",
    title: `Dispensar ${player.name}`,
    subject: player.name,
    monthly: wage,
    months,
    remaining: wage * months,
    remainingLabel: "Salários que faltam",
    options: buildOptions({
      coach,
      remaining: wage * months,
      rates: PLAYER_COST,
      effects: PLAYER_EFFECTS,
      crowd: isTopPlayer(player, squadList) ? STAR_RELEASE_CROWD : 0,
      dealBlocked: Boolean(player.dealRefusedMonth) && player.dealRefusedMonth === monthKey(coach.currentDate),
      dealAfter: "Vai para a lista Sem clube",
      paidAfter: "Vai para a lista Sem clube",
      unpaidAfter: "Sai do clube e abre processo na Federação",
    }),
  };
}

function pickOption(quote, optionId) {
  const option = quote?.options.find((o) => o.id === optionId);
  if (!option) return { reason: "Este contrato já foi encerrado." };
  return option.blocked ? { reason: option.blocked } : { option };
}

function payOrOwe(coach, option, { kind, creditor, category, desc }) {
  if (option.debt) return openDebt(coach, { kind, creditor, amount: option.cost }).messages;
  recordFinanceTransaction(coach, {
    type: "expense",
    category,
    desc,
    amount: option.cost,
    dateStr: formatGameDateShort(coach.currentDate),
  });
  return [];
}

export function exitSponsor(coach, optionId) {
  const s = ensureContracts(coach);
  const { option, reason } = pickOption(quoteSponsorExit(coach), optionId);
  if (!option) return { ok: false, reason, messages: [] };
  const brand = findBrand(s.contract.brandId);
  const month = monthKey(coach.currentDate);
  if (option.id === "deal" && !careerRNG("acordo-mangas", brand.id, s.contract.signedAt, month).chance(DEAL_CHANCE)) {
    s.contract.dealRefusedMonth = month;
    return { ok: false, refused: true, reason: `${brand.name} recusou o acordo. Dá para tentar de novo no mês que vem.`, messages: [] };
  }
  const messages = payOrOwe(coach, option, {
    kind: "sponsor",
    creditor: brand.name,
    // Não é "sponsor": o Inbox acha o dia do fechamento do mês por essa categoria.
    category: "other",
    desc: `${option.label}: ${brand.name}`,
  });
  applyGroupEffects(coach, option.effects, { source: "patrocinio", message: `${option.label} com ${brand.name}.` });
  s.contract = null;
  s.nextOfferMonth = monthIndex(coach.currentDate) + 1;
  if (option.id !== "deal") {
    s.breaks += 1;
    s.discount = true;
    if (s.breaks >= 2) s.skipSeason = true;
  }
  messages.unshift(
    sponsorMessage(coach, "saida", {
      title: `Fim do patrocínio com ${brand.name}`,
      desc: option.debt ? `${formatMoney(option.cost)} viraram dívida` : `Custou ${formatMoney(option.cost)}`,
      longDesc: `<strong>Saída:</strong> ${option.label}<br><strong>${option.debt ? "Dívida" : "Custo"}:</strong> ${formatMoney(option.cost)}<br><strong>Depois:</strong> ${option.after}`,
    }),
  );
  return { ok: true, option, messages };
}

/**
 * Dispensa: muda o coach (caixa, clima, lista Sem clube). Tirar o jogador do
 * elenco e gravar ficam com quem chama, depois de `ok`.
 */
export function exitPlayer(coach, player, squadList, optionId) {
  const { option, reason } = pickOption(quotePlayerExit(coach, player, squadList), optionId);
  if (!option) return { ok: false, reason, messages: [] };
  const month = monthKey(coach.currentDate);
  if (option.id === "deal" && !careerRNG("acordo-jogador", player.id, month).chance(DEAL_CHANCE)) {
    player.dealRefusedMonth = month;
    return { ok: false, refused: true, reason: `${player.name} recusou o acordo. Dá para tentar de novo no mês que vem.`, messages: [] };
  }
  const messages = payOrOwe(coach, option, {
    kind: "player",
    creditor: player.name,
    category: "wages",
    desc: `${option.label}: ${player.name}`,
  });
  applyGroupEffects(coach, option.effects, { source: "dispensa", message: `${option.label}: ${player.name}.` });
  coach.proposals = (coach.proposals || []).filter((x) => x.playerId !== player.id);
  if (!option.debt) {
    const { dealRefusedMonth, ...rest } = player;
    coach.freeAgents = [
      ...(coach.freeAgents || []),
      ...toFreeAgentEntries([rest], coach.currentDate, coach.teamName || ""),
    ];
  }
  const name = escapeHtml(player.name);
  messages.unshift({
    id: `contrato-dispensa-${player.id}-${coach.currentDate}`,
    type: "contract",
    category: "squad",
    icon: "user-minus",
    color: "var(--warning)",
    title: `Dispensa: ${name}`,
    desc: option.debt ? `${formatMoney(option.cost)} viraram dívida` : `Custou ${formatMoney(option.cost)}`,
    longDesc: `<strong>Saída:</strong> ${option.label}<br><strong>${option.debt ? "Dívida" : "Custo"}:</strong> ${formatMoney(option.cost)}<br><strong>Depois:</strong> ${option.after}`,
    actionLabel: "VER ELENCO",
    actionView: "table",
    savedDate: formatGameDateShort(coach.currentDate),
  });
  return { ok: true, option, messages };
}

// --- Passagem do tempo --------------------------------------------------------

/**
 * Chamado quando a data da carreira avança. `monthsClosed` são os meses virados
 * neste avanço. Devolve o que as mangas pagaram e as mensagens para o Inbox.
 */
export function advanceContracts(coach, squadList, monthsClosed = 0) {
  if (!coach?.currentDate) return { sleeveIncome: 0, messages: [] };
  const s = ensureContracts(coach);
  const messages = [];
  if (monthsClosed > 0) relaxMood(coach, monthsClosed);
  const sleeveIncome = paySleeve(coach, monthsClosed);
  if (s.contract && s.contract.monthsLeft <= 0) messages.push(...finishSleeve(coach));
  messages.push(...advanceFederation(coach));
  if (s.offer && coach.currentDate > s.offer.expiresAt) {
    const fallback = SLEEVE_BRANDS.find((b) => b.default).id;
    messages.push(...chooseSleeveBrand(coach, fallback, { automatic: true }).messages);
  }
  messages.push(...maybeOfferSleeve(coach, squadList));
  return { sleeveIncome, messages };
}

function finishSleeve(coach) {
  const s = coach.sleeve;
  const brand = findBrand(s.contract.brandId);
  s.contract = null;
  s.skipSeason = true;
  return [
    sponsorMessage(coach, "cumprido", {
      color: "var(--accent)",
      title: `Contrato cumprido: ${brand.name}`,
      desc: "Novas marcas aparecem na próxima temporada",
      longDesc: `O contrato das mangas com <strong>${brand.name}</strong> chegou ao fim e foi pago por inteiro. Novas marcas aparecem na próxima temporada.`,
    }),
  ];
}

/** Virada de temporada: a marca paga o que falta e a temporada seguinte começa limpa. */
export function closeContractsSeason(coach, season) {
  if (!coach) return [];
  const s = ensureContracts(coach);
  if (s.closedSeason === season) return [];
  const messages = [];
  if (s.contract) {
    paySleeve(coach, s.contract.monthsLeft);
    messages.push(...finishSleeve(coach));
  }
  Object.assign(s, { offer: null, breaks: 0, discount: false, skipSeason: false, nextOfferMonth: 0, closedSeason: season });
  return messages;
}
