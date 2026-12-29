/**
 * Confiança da diretoria e da torcida, objetivos de temporada,
 * ultimato e eventos com decisão na inbox.
 *
 * Determinismo: tudo flui da semente da carreira (careerRNG) derivada de
 * hash(careerSeed, temporada, "eventos"). Nenhum relógio do sistema nem
 * gerador não-determinístico de números.
 * O estado do gerador de eventos é gravado no save e retomado no recarregamento.
 */

import { careerRNG, careerSeedFor } from "./rng.js";
import { Storage } from "./appStorage.js";
import { escapeHtml, formatMoney } from "./appUtils.js";

const SCHEMA = 2;
const CONFIDENCE_MIN = 0;
const CONFIDENCE_MAX = 100;
const CONFIDENCE_START = 50;
const ULTIMATO_THRESHOLD = 20;
const ULTIMATO_REARM = 30;
const EVENTS_MIN_PER_SEASON = 4;
const EVENTS_MAX_PER_SEASON = 6;
const MAX_EVENTS_PER_MONTH = 1;
const EVENT_EXPIRY_MONTHS = 3;

export function getCareerSchema(coach) {
  return Number(coach && coach.careerSchema) || 0;
}

// ---------------------------------------------------------------------------
// Confiança
// ---------------------------------------------------------------------------

export function initConfidence(coach) {
  if (!coach) return;
  if (Number.isFinite(Number(coach.boardConfidence))) coach.boardConfidence = clamp(conf(coach.boardConfidence));
  else coach.boardConfidence = CONFIDENCE_START;
  if (Number.isFinite(Number(coach.crowdConfidence))) coach.crowdConfidence = clamp(conf(coach.crowdConfidence));
  else coach.crowdConfidence = CONFIDENCE_START;
  if (!coach.confidenceLastChange) {
    coach.confidenceLastChange = {
      source: "inicio",
      delta: 0,
      target: "ambas",
      message: "Carreira iniciada: confiança da diretoria e da torcida em 50.",
      at: coach.currentDate || null,
    };
  }
  coach.careerSchema = SCHEMA;
}

function conf(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : CONFIDENCE_START;
}

function clamp(v) {
  return Math.min(CONFIDENCE_MAX, Math.max(CONFIDENCE_MIN, Math.round(v)));
}

export function getConfidence(coach) {
  if (!coach) return null;
  return {
    board: clamp(conf(coach.boardConfidence)),
    crowd: clamp(conf(coach.crowdConfidence)),
    last: coach.confidenceLastChange || {
      source: "inicio",
      delta: 0,
      target: "ambas",
      message: "Carreira iniciada: confiança da diretoria e da torcida em 50.",
      at: coach.currentDate || null,
    },
  };
}

export function applyConfidenceChange(coach, { source, delta, target = "ambas", message, at }) {
  if (!coach) return { board: 50, crowd: 50 };
  initConfidence(coach);
  const before = { board: coach.boardConfidence, crowd: coach.crowdConfidence };
  const d = Math.round(delta || 0);
  if (target === "board" || target === "ambas") {
    coach.boardConfidence = clamp(coach.boardConfidence + d);
  }
  if (target === "crowd" || target === "ambas") {
    coach.crowdConfidence = clamp(coach.crowdConfidence + d);
  }
  coach.confidenceLastChange = {
    source,
    delta: d,
    target,
    message: message || `${source}: ${d >= 0 ? "+" : ""}${d}`,
    at: at || coach.currentDate || null,
  };
  return { before, after: { board: coach.boardConfidence, crowd: coach.crowdConfidence }, last: coach.confidenceLastChange };
}

export function isUltimatoActive(coach) {
  if (!coach) return false;
  initConfidence(coach);
  return Boolean(coach.ultimatoActive) && coach.boardConfidence < ULTIMATO_THRESHOLD;
}

export function checkUltimato(coach) {
  if (!coach) return null;
  initConfidence(coach);
  const confBoard = coach.boardConfidence;
  if (confBoard < ULTIMATO_THRESHOLD && !coach.ultimatoActive) {
    coach.ultimatoActive = true;
    coach.ultimatoTriggeredCount = Number(coach.ultimatoTriggeredCount || 0) + 1;
    return { armed: true, count: coach.ultimatoTriggeredCount, at: coach.currentDate };
  }
  if (confBoard >= ULTIMATO_REARM && coach.ultimatoActive) {
    coach.ultimatoActive = false;
    return { disarmed: true, at: coach.currentDate };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Objetivos de temporada
// ---------------------------------------------------------------------------

export function initSeasonObjectives(coach, leagueData) {
  if (!coach) return [];
  if (!coach.seasonObjectives || !Array.isArray(coach.seasonObjectives)) {
    coach.seasonObjectives = defaultObjectives(leagueData);
  }
  return coach.seasonObjectives;
}

function defaultObjectives(leagueData) {
  const hasCup = Boolean(leagueData && leagueData.cup && !leagueData.cup.finished);
  return [
    {
      type: "league",
      label: "Campeonato Nacional",
      target: "Top 4",
      status: "aberto",
      evaluatedMid: false,
      evaluatedEnd: false,
    },
    {
      type: hasCup ? "cup" : "management",
      label: hasCup ? "Copa Nacional" : "Gestão Financeira",
      target: hasCup ? "Chegar às semifinais" : "Caixa no verde no fim do mês",
      status: "aberto",
      evaluatedMid: false,
      evaluatedEnd: false,
    },
    {
      type: "management",
      label: "Gestão do Elenco",
      target: "Confiança da diretoria acima de 60",
      status: "aberto",
      evaluatedMid: false,
      evaluatedEnd: false,
    },
  ];
}

export function evaluateObjectives(coach, leagueData, moment) {
  if (!coach || !coach.seasonObjectives) return [];
  const results = [];
  const confBoard = coach.boardConfidence;
  const budget = Number(coach.budget || 0);
  for (const obj of coach.seasonObjectives) {
    if (moment === "mid" && obj.evaluatedMid) continue;
    if (moment === "end" && obj.evaluatedEnd) continue;
    let met = null;
    let note = "";
    if (obj.type === "league") {
      met = budget >= 0;
      note = "Elenco mantido e caixa equilibrado até o momento.";
    } else if (obj.type === "cup") {
      met = confBoard >= 50;
      note = "Confiança estável e time competitivo.";
    } else if (obj.type === "management") {
      met = confBoard >= 60;
      note = "Confiança da diretoria acima de 60.";
    }
    if (moment === "mid") obj.evaluatedMid = true;
    if (moment === "end") obj.evaluatedEnd = true;
    obj.status = met ? "cumprido" : "pendente";
    results.push({ ...obj, met, note });
  }
  return results;
}

// ---------------------------------------------------------------------------
// Determinismo de eventos (sub-semente própria)
// ---------------------------------------------------------------------------

export function getEventRNG(coach, season) {
  const seed = careerSeedFor(coach);
  if (seed === null) return null;
  return careerRNG("eventos", seed, season, "eventos");
}

export function initEventsState(coach, season) {
  if (!coach) return;
  if (!coach.events) coach.events = {};
  const ev = coach.events;
  if (!ev.rngSeed) {
    const rng = getEventRNG(coach, season);
    ev.rngSeed = rng ? rng.seed : 0;
  }
  if (!ev.seasonAgenda || !Array.isArray(ev.seasonAgenda)) ev.seasonAgenda = [];
  if (!ev.history || !Array.isArray(ev.history)) ev.history = [];
  if (ev.pending && typeof ev.pending === "object") ev.pending._expired = isExpired(ev.pending, coach.currentDate);
  ev.season = season;
}

function isExpired(event, currentDate) {
  if (!event || !currentDate) return false;
  const expires = event._expiresAt;
  if (!expires) return false;
  return String(currentDate) >= String(expires);
}

// ---------------------------------------------------------------------------
// Catálogo de eventos
// ---------------------------------------------------------------------------

const EVENT_CATALOG = [
  {
    id: "ev_patrocinio_extra",
    // Virou contrato com três marcas (clubContracts.js). Não é mais sorteado; fica para as agendas já salvas.
    retired: true,
    title: "Patrocínio Extra",
    desc: "Uma marca local quer fechar um patrocínio de curto prazo.",
    longDesc: "Uma empresa da cidade oferece um patrocínio temporário para estampar as mangas da camisa até o fim da temporada.",
    category: "finance",
    icon: "handshake",
    choices: [
      { label: "Aceitar patrocínio", effect: { budget: +40000, transferBudget: +10000, boardConfidence: +3, crowdConfidence: +2 }, default: true },
      { label: "Recusar (manter independência)", effect: { boardConfidence: -1 }, default: false },
    ],
  },
  {
    id: "ev_reforma_estadio",
    title: "Reforma do Estádio",
    desc: "A diretoria propõe melhorar o estádio, custo alto e confiança em jogo.",
    longDesc: "A diretoria propõe uma reforma nas arquibancadas. Custo significativo, mas melhora a imagem do clube.",
    category: "finance",
    icon: "building",
    choices: [
      { label: "Aprovar reforma", effect: { budget: -60000, transferBudget: -20000, boardConfidence: +5, crowdConfidence: +4 }, default: false },
      { label: "Adiar reforma", effect: { boardConfidence: -3, crowdConfidence: -2 }, default: true },
    ],
    condition: (coach) => (coach.budget || 0) >= 60000,
  },
  {
    id: "ev_reforço_emprestimo",
    title: "Reforço por Empréstimo",
    desc: "Um clube grande oferece um jovem em empréstimo com taxa mensal.",
    longDesc: "Um jogador jovem e promissor pode chegar por empréstimo. Há um custo de empréstimo mensal e o clube não tem opção de compra.",
    category: "squad",
    icon: "user-plus",
    choices: [
      { label: "Aceitar empréstimo", effect: { budget: -8000, transferBudget: -3000, boardConfidence: +2, crowdConfidence: +3 }, default: true },
      { label: "Recusar empréstimo", effect: { boardConfidence: -1 }, default: false },
    ],
    condition: (coach) => (coach.budget || 0) >= 8000,
  },
  {
    id: "ev_multa_arbitragem",
    title: "Multa por Reclamações",
    desc: "O departamento financeiro notifica uma multa da liga por reclamações à arbitragem.",
    longDesc: "Reclamações intensas à arbitragem renderam uma multa ao clube. O valor será descontado do caixa.",
    category: "finance",
    icon: "gavel",
    choices: [
      { label: "Pagar multa", effect: { budget: -15000, transferBudget: -5000, boardConfidence: -2, crowdConfidence: -1 }, default: true },
      { label: "Contestar multa", chance: 0.5, success: { boardConfidence: +2 }, failure: { budget: -25000, boardConfidence: -4 }, default: false },
    ],
  },
  {
    id: "ev_doacao_torcida",
    title: "Campanha da Torcida",
    desc: "A torcida organiza uma campanha de arrecadação para o clube.",
    longDesc: "Grupos de torcedores organizam uma vaquinha para ajudar o caixa do clube em momento difícil.",
    category: "finance",
    icon: "heart",
    choices: [
      { label: "Aceitar ajuda", effect: { budget: +25000, crowdConfidence: +6, boardConfidence: +2 }, default: true },
      { label: "Recusar ajuda", effect: { crowdConfidence: -3 }, default: false },
    ],
    condition: (coach) => (coach.boardConfidence || 50) < 40,
  },
  {
    id: "ev_merchandising",
    title: "Lançamento de Camisa",
    desc: "Uma nova camisa do clube está pronta para ser vendida.",
    longDesc: "O departamento de marketing preparou o lançamento de uma nova camisa. A receita depende da adesão da torcida.",
    category: "finance",
    icon: "shopping-bag",
    choices: [
      { label: "Investir na campanha", effect: { budget: -10000, transferBudget: -4000 }, chance: 0.7, success: { budget: +50000, crowdConfidence: +4, boardConfidence: +3 }, failure: { budget: -5000, crowdConfidence: -1 }, default: true },
      { label: "Lançamento simples", effect: { budget: +15000, crowdConfidence: +1 }, default: false },
    ],
  },
  {
    id: "ev_contrato_estrela",
    title: "Renovação da Estrela",
    desc: "O jogador mais querido do elenco pede melhoria salarial para renovar.",
    longDesc: "O ídolo da torcida quer um aumento para permanecer. Recusar pode abalar a confiança da torcida.",
    category: "squad",
    icon: "star",
    choices: [
      { label: "Conceder aumento", effect: { budget: -12000, transferBudget: -5000, crowdConfidence: +5, boardConfidence: +1 }, default: false },
      { label: "Manter salário atual", effect: { crowdConfidence: -4, boardConfidence: -2 }, default: true },
    ],
    condition: (coach) => (coach.budget || 0) >= 12000,
  },
  {
    id: "ev_penalidade_financeira",
    title: "Penalidade Financeira",
    desc: "O clube foi punido por irregularidade administrativa.",
    longDesc: "Uma pendência administrativa gerou uma multa. O caixa será afetado.",
    category: "finance",
    icon: "alert-circle",
    choices: [
      { label: "Pagar à vista", effect: { budget: -20000, transferBudget: -7000, boardConfidence: -1 }, default: true },
      { label: "Parcelar", effect: { budget: -8000, transferBudget: -3000, boardConfidence: -3, crowdConfidence: -2 }, default: false },
    ],
  },
];

export function getEventCatalog() {
  return EVENT_CATALOG;
}

export function findEvent(id) {
  return EVENT_CATALOG.find((e) => e.id === id) || null;
}

// ---------------------------------------------------------------------------
// Agenda da temporada (sorteada de uma vez na virada)
// ---------------------------------------------------------------------------

export function rollSeasonAgenda(coach, leagueData, season) {
  if (!coach || !leagueData) return [];
  // Lido antes de initEventsState, que grava a temporada pedida: depois dela a
  // comparação era sempre verdadeira e a agenda nunca se renovava.
  const sameSeason = coach.events?.season === season;
  initEventsState(coach, season);
  const ev = coach.events;
  if (ev.seasonAgenda.length > 0 && sameSeason) return ev.seasonAgenda;

  const rng = getEventRNG(coach, season);
  if (!rng) return [];
  ev.rngSeed = rng.seed;

  const catalog = EVENT_CATALOG.filter((e) => !e.retired);
  const count = rng.int(EVENTS_MIN_PER_SEASON, EVENTS_MAX_PER_SEASON);
  const months = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  for (let i = months.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [months[i], months[j]] = [months[j], months[i]];
  }

  // Decisão já oferecida e sem resposta atravessa a virada com o prazo dela.
  const carried = ev.seasonAgenda.filter((e) => e.offeredOn && !e.resolved);
  const agenda = [];
  const usedIds = new Set(carried.map((e) => e.id));
  const monthSlot = new Map();
  let picked = 0;
  let idx = 0;
  while (picked < count && idx < catalog.length * 3) {
    const evItem = catalog[idx % catalog.length];
    idx++;
    if (usedIds.has(evItem.id)) continue;
    if (evItem.month !== undefined && evItem.month !== null) continue;
    const month = months[picked % months.length];
    if (monthSlot.has(month)) continue;
    usedIds.add(evItem.id);
    monthSlot.set(month, true);
    const baseDate = seasonStartDate(season, month);
    agenda.push({
      id: evItem.id,
      month,
      offeredAt: baseDate,
      expiresAt: addMonths(baseDate, EVENT_EXPIRY_MONTHS),
      resolved: false,
      choice: null,
    });
    picked++;
  }

  ev.seasonAgenda = [...carried, ...agenda];
  return agenda;
}

function seasonStartDate(season, monthOffset) {
  const year = Number(season) || 2026;
  const m = ((monthOffset % 12) + 12) % 12;
  return `${year}-${String(m + 1).padStart(2, "0")}-01`;
}

function addMonths(iso, n) {
  const [y, mo] = iso.split("-").map(Number);
  let total = y * 12 + (mo - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return `${ny}-${String(nm).padStart(2, "0")}-01`;
}

// ---------------------------------------------------------------------------
// Evento pendente do mês
// ---------------------------------------------------------------------------

export function getPendingEvent(coach, currentDate) {
  if (!coach || !coach.events || !coach.events.seasonAgenda) return null;
  const month = currentMonthIndex(currentDate);
  const candidates = coach.events.seasonAgenda.filter(
    (e) => !e.resolved && !e.choice && e.month === month && !isExpired(e, currentDate),
  );
  if (candidates.length === 0) return null;
  return candidates[0];
}

function currentMonthIndex(iso) {
  if (!iso) return 0;
  const m = String(iso).match(/^(\d{4})-(\d{2})/);
  if (!m) return 0;
  return (Number(m[2]) - 1 + 12) % 12;
}

// ---------------------------------------------------------------------------
// Resolução de escolha (idempotente)
// ---------------------------------------------------------------------------

export function resolveEventChoice(coach, eventId, choiceIndex, currentDate) {
  if (!coach || !coach.events || !coach.events.seasonAgenda) return null;
  const event = coach.events.seasonAgenda.find((e) => e.id === eventId);
  if (!event || event.resolved || event.choice !== null) return { already: true, event };
  const catalogEvent = findEvent(eventId);
  if (!catalogEvent) return null;
  const choices = catalogEvent.choices;
  const choice = choices[Math.max(0, Math.min(choiceIndex, choices.length - 1))];
  if (!choice) return null;

  const applied = applyEventEffect(coach, catalogEvent, choice, currentDate);
  event.resolved = true;
  event.choice = choiceIndex;
  event.resolvedAt = currentDate || coach.currentDate || null;
  event.applied = applied;
  coach.events.history.push({ id: eventId, choice: choiceIndex, at: event.resolvedAt, applied, auto: Boolean(event.auto) });
  return { already: false, event, choice, applied };
}

function applyEventEffect(coach, catalogEvent, choice, currentDate) {
  const effect = choice.effect || {};
  const applied = { budget: 0, transferBudget: 0, boardConfidence: 0, crowdConfidence: 0, detail: [] };

  const branch = () => {
    if (choice.chance === undefined) return effect;
    const rng = careerRNG("evento-escolha", coach.careerSeed, catalogEvent.id, currentDate || coach.currentDate || "x");
    const ok = rng.next() < choice.chance;
    return ok ? (choice.success || effect) : (choice.failure || { boardConfidence: -1 });
  };

  const b = branch() || {};
  applied.budget = b.budget || 0;
  applied.transferBudget = b.transferBudget || 0;
  applied.boardConfidence = b.boardConfidence || 0;
  applied.crowdConfidence = b.crowdConfidence || 0;
  applied.detail.push(choice.chance === undefined ? "efeito exato" : "sorteio");

  coach.budget = Math.max(0, Math.round((coach.budget || 0) + applied.budget));
  if (Number.isFinite(Number(coach.transferBudget))) {
    coach.transferBudget = Math.max(0, Math.round((coach.transferBudget || 0) + applied.transferBudget));
  }
  applyConfidenceChange(coach, {
    source: `evento:${catalogEvent.id}`,
    delta: applied.boardConfidence,
    target: "board",
    message: `Evento "${catalogEvent.title}": ${applied.detail.join(", ")}.`,
    at: currentDate || coach.currentDate,
  });
  applyConfidenceChange(coach, {
    source: `evento:${catalogEvent.id}`,
    delta: applied.crowdConfidence,
    target: "crowd",
    message: `Evento "${catalogEvent.title}": ${applied.detail.join(", ")}.`,
    at: currentDate || coach.currentDate,
  });

  checkUltimato(coach);
  return applied;
}

export function canChooseEvent(coach, eventId) {
  if (!coach || !coach.events) return { ok: false, reason: "sem-estado" };
  const event = coach.events.seasonAgenda?.find((e) => e.id === eventId);
  if (!event) return { ok: false, reason: "nao-encontrado" };
  if (event.resolved || event.choice !== null) return { ok: false, reason: "ja-resolvido" };
  if (isExpired(event, coach.currentDate)) return { ok: false, reason: "expirado" };
  const catalogEvent = findEvent(eventId);
  if (!catalogEvent) return { ok: false, reason: "catalogo" };
  if (catalogEvent.condition && !catalogEvent.condition(coach)) {
    return { ok: false, reason: "bloqueado-elenco-caixa" };
  }
  return { ok: true };
}

export function monthEventKey(coach, month) {
  if (!coach) return null;
  return `evento-mes-${coach.currentDate.slice(0, 7)}-${month}`;
}

export async function maybeOfferMonthEvent(coach, leagueData, currentDate) {
  if (!coach || !coach.events || !coach.events.seasonAgenda || !currentDate) return null;
  const month = currentMonthIndex(currentDate);
  const existing = (await Storage.getInbox()).some(
    (m) => m.id && String(m.id).startsWith(`evento-mes-${currentDate.slice(0, 7)}-`),
  );
  if (existing) return null;
  const event = coach.events.seasonAgenda.find(
    (e) => !e.resolved && !e.choice && !e.offeredOn && e.month === month && !isExpired(e, currentDate),
  );
  if (!event) return null;
  const catalogEvent = findEvent(event.id);
  if (!catalogEvent) return null;
  const ok = canChooseEvent(coach, event.id);
  if (!ok.ok) return null;
  const monthNames = ["Janeiro","Fevereiro","Março","Abril","Maio","Junho","Julho","Agosto","Setembro","Outubro","Novembro","Dezembro"];
  const choicesHtml = catalogEvent.choices
    .map(
      (c, i) =>
        `<button type="button" class="event-choice-btn" data-idx="${i}" style="display:block;width:100%;margin:6px 0;padding:10px 14px;background:#222;border:1px solid #444;color:#fff;border-radius:8px;cursor:pointer;text-align:left;">${i === (catalogEvent.choices.findIndex((x) => x.default) || 0) ? "PADRÃO " : ""}${escapeHtml(c.label)}</button>`,
    )
    .join("");
  event.offeredOn = currentDate;
  event.messageId = `evento-mes-${currentDate.slice(0, 7)}-${month}`;
  const prazo = `Prazo para decidir: ${formatInboxGameDate(eventDeadline(event))}.`;
  const msg = {
    id: event.messageId,
    type: "management",
    category: "management",
    icon: catalogEvent.icon || "mail",
    color: "var(--warning)",
    title: `Decisão: ${catalogEvent.title}`,
    desc: catalogEvent.desc,
    longDesc: `${catalogEvent.longDesc}<br><br>${prazo}<br><strong>Escolha uma opção abaixo.</strong> Se não escolher antes do prazo, a opção padrão será aplicada automaticamente.<br><br>${choicesHtml}`,
    actionLabel: "FECHAR",
    actionView: "inbox",
    savedDate: formatInboxGameDate(currentDate),
    _eventId: event.id,
    _isEventChoice: true,
    _choices: catalogEvent.choices.map((c, i) => ({ label: c.label, default: Boolean(c.default), idx: i })),
  };
  await Storage.appendInboxMessage(msg);
  return msg;
}

/** Último dia para decidir, contado do mês em que o evento chegou ao Inbox. */
export function eventDeadline(event) {
  const m = String(event?.offeredOn || "").match(/^(\d{4})-(\d{2})/);
  if (!m) return null;
  const next = addMonths(`${m[1]}-${m[2]}-01`, EVENT_EXPIRY_MONTHS);
  const last = new Date(Date.UTC(Number(next.slice(0, 4)), Number(next.slice(5, 7)) - 1, 0));
  return last.toISOString().slice(0, 10);
}

export const defaultChoiceIndex = (catalogEvent) =>
  Math.max(0, catalogEvent.choices.findIndex((c) => c.default));

/** Saves antigos não guardavam o dia da oferta: sai da mensagem desta temporada. */
export function recoverOfferDates(coach, inbox) {
  for (const event of coach?.events?.seasonAgenda || []) {
    if (!event.offeredOn) recoverOfferDate(event, inbox);
  }
}

function recoverOfferDate(event, inbox) {
  const rolled = inbox.findLastIndex((m) => String(m.id).startsWith("eventos-agenda-"));
  const msg = inbox.slice(rolled + 1).findLast((m) => {
    const id = String(m.id).match(/^evento-mes-\d{4}-\d{2}-(\d+)$/);
    return id && m._eventId === event.id && Number(id[1]) === event.month;
  });
  const date = String(msg?.savedDate || "").match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!date) return;
  event.offeredOn = `${date[3]}-${date[2]}-${date[1]}`;
  event.messageId = msg.id;
}

/**
 * Aplica a opção padrão nas decisões oferecidas cujo prazo passou e avisa no
 * Inbox. Se o clube não pode mais cumprir a decisão, ela só se encerra.
 * Altera `coach`; quem chama grava quando a lista devolvida não é vazia.
 */
export async function settleExpiredEvents(coach, currentDate) {
  const open = (coach?.events?.seasonAgenda || []).filter((e) => !e.resolved && (e.choice ?? null) === null);
  if (!open.length || !currentDate) return [];
  if (open.some((e) => !e.offeredOn)) recoverOfferDates(coach, await Storage.getInbox());
  const settled = [];
  for (const event of open) {
    const deadline = eventDeadline(event);
    const catalogEvent = findEvent(event.id);
    if (!deadline || !catalogEvent || String(currentDate) <= deadline) continue;
    const index = defaultChoiceIndex(catalogEvent);
    const { label } = catalogEvent.choices[index];
    event.auto = true;
    const applies = canChooseEvent(coach, event.id).ok;
    if (applies) {
      resolveEventChoice(coach, event.id, index, currentDate);
    } else {
      event.resolved = true;
      event.resolvedAt = currentDate;
      coach.events.history.push({ id: event.id, choice: null, at: currentDate, auto: true });
    }
    settled.push(event);
    const outcome = applies
      ? `Sem resposta no prazo, valeu a opção padrão: ${label}.`
      : "Sem resposta no prazo, e o clube não tinha mais condições de seguir com a proposta.";
    await Storage.appendInboxMessage({
      id: `${event.messageId}-auto`,
      type: "management",
      category: "management",
      icon: catalogEvent.icon || "mail",
      color: "var(--warning)",
      title: `Prazo encerrado: ${catalogEvent.title}`,
      desc: outcome,
      longDesc: outcome,
      actionLabel: "FECHAR",
      actionView: "inbox",
      savedDate: formatInboxGameDate(currentDate),
      _eventId: event.id,
      _isEventChoice: true,
    });
  }
  return settled;
}

function formatInboxGameDate(value) {
  if (!value) return "";
  const str = String(value);
  const iso = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
  return str;
}

// ---------------------------------------------------------------------------
// Migração idempotente de save antigo
// ---------------------------------------------------------------------------

export function migrateCoachForEvents(coach) {
  if (!coach) return { migrated: false, backedUp: false };
  const schema = getCareerSchema(coach);
  if (schema >= SCHEMA) return { migrated: false, backedUp: false };

  const changed = {};
  if (!Number.isFinite(Number(coach.boardConfidence))) {
    coach.boardConfidence = CONFIDENCE_START;
    changed.boardConfidence = CONFIDENCE_START;
  }
  if (!Number.isFinite(Number(coach.crowdConfidence))) {
    coach.crowdConfidence = CONFIDENCE_START;
    changed.crowdConfidence = CONFIDENCE_START;
  }
  if (!coach.confidenceLastChange) {
    coach.confidenceLastChange = {
      source: "migracao",
      delta: 0,
      target: "ambas",
      message: "Save antigo migrado: confiança da diretoria e da torcida em 50 (sem eventos até a próxima virada).",
      at: coach.currentDate || null,
    };
    changed.confidenceLastChange = true;
  }
  if (!coach.seasonObjectives || !Array.isArray(coach.seasonObjectives)) {
    coach.seasonObjectives = [];
    changed.seasonObjectives = [];
  }
  if (!coach.events) {
    coach.events = { pending: null, history: [], seasonAgenda: [], rngSeed: 0, season: null };
    changed.events = true;
  } else {
    if (!coach.events.history) coach.events.history = [];
    if (!coach.events.seasonAgenda) coach.events.seasonAgenda = [];
    if (coach.events.rngSeed === undefined) coach.events.rngSeed = 0;
    if (!coach.events.season) coach.events.season = null;
  }
  if (!Number.isFinite(Number(coach.ultimatoTriggeredCount))) coach.ultimatoTriggeredCount = 0;
  coach.ultimatoActive = false;
  coach.careerSchema = SCHEMA;

  return { migrated: true, changed };
}

export function seasonEventsPending(coach) {
  if (!coach || !coach.events) return false;
  return Boolean(coach.events.seasonAgenda && coach.events.seasonAgenda.some((e) => !e.resolved && !e.choice));
}

export function getEventSummary(coach) {
  if (!coach || !coach.events) return { pending: 0, resolved: 0, agenda: 0 };
  const agenda = coach.events.seasonAgenda || [];
  return {
    pending: agenda.filter((e) => !e.resolved && !e.choice).length,
    resolved: agenda.filter((e) => e.resolved).length,
    agenda: agenda.length,
    ultimato: coach.ultimatoActive || false,
  };
}
