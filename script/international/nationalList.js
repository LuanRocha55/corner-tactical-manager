// Lista de convocados da seleção do usuário: rascunho, envio e prazo da federação.
//
// - A Data FIFA é um bloco de dias do calendário; a lista vale para o bloco todo e a
//   chave é o primeiro dia dele.
// - Prazo: 7 dias antes. Quem assume a seleção depois disso pode enviar até o primeiro dia.
// - Só vai com 23 nomes e 2 goleiros; a lista nunca se completa sozinha.
// - Sem envio no prazo, joga a última lista enviada; sem nenhuma, a do auxiliar.
//
// intlData: userCallUps[code] = última lista enviada; userDraft[code] = rascunho;
// userList[code] = { key, sentOn, warned, closed } do bloco atual.
// coach.nationalList = resumo síncrono para o Painel e o "Ir até o jogo".
import { Storage } from "../core/appStorage.js";
import { matchDayOf } from "../core/dayClock.js";
import { getFIFAEvent, nextFifaStart } from "../core/fifaCalendar.js";
import { escapeHtml, formatGameDateShort, parseGameDate, toGameDateStr } from "../core/appUtils.js";
import { squad as clubSquad } from "../core/appCore.js";
import { careerRNG } from "../core/rng.js";
import { resolveNation } from "./nationsData.js";
import { nationalPool } from "./nationalSquads.js";
import { canSendList, keyOf, suggestList } from "./nationalBoard.js";
import { generateConfederationMatchday, getOrInitInternationalData } from "./internationalEngine.js";

export const LIST_DEADLINE_DAYS = 7;
export const LIST_WARN_DAYS = 3;

const addDays = (iso, n) => {
  const d = parseGameDate(iso);
  d.setDate(d.getDate() + n);
  return toGameDateStr(d);
};

/** Primeiro dia do bloco de Data FIFA que contém `iso`, ou null fora dele. */
export function fifaBlockStart(iso, calendarType = "europe") {
  if (!iso || !getFIFAEvent(iso, calendarType)) return null;
  let day = iso;
  for (let i = 0; i < 60; i++) {
    const prev = addDays(day, -1);
    if (!getFIFAEvent(prev, calendarType)) break;
    day = prev;
  }
  return day;
}

/** Janela em disputa pela seleção `code`, ou null. */
export function openWindowOf(intlData, code) {
  const w = intlData?.fifaWindow;
  return w && !w.closed && w.plan && w.userNatCode === code ? w : null;
}

/** A seleção tem jogo nestes confrontos? */
const playsIn = (plan, code) =>
  [...(plan?.rounds || []), ...(plan?.phases || []), ...Object.values(plan?.confedTournaments || {}).flatMap((t) => t.phases)]
    .some((r) => r.matches.some((m) => m.homeCode === code || m.awayCode === code));

/** Próximo bloco de Data FIFA em que a seleção joga: { key, ev, plan, start }, ou null. */
export function nextBlock(coach, intlData, code) {
  const today = coach?.currentDate;
  if (!today) return null;
  const cal = coach.calendarType || "europe";
  const win = openWindowOf(intlData, code);
  if (win) return { key: fifaBlockStart(win.start, cal) || win.start, ev: win.event, plan: win.plan, start: win.start };
  // O compromisso marcado já cai na Data FIFA: é ela, mesmo que o bloco tenha começado.
  // Com uma janela aberta sem esta seleção (cargo assumido no meio), vale a seguinte.
  const day = intlData?.fifaWindow && !intlData.fifaWindow.closed ? null : matchDayOf(coach);
  const ev = day ? getFIFAEvent(day, cal) : null;
  let block = ev ? { key: fifaBlockStart(day, cal), ev, start: day } : null;
  // Fora da Copa ou da fase final continental: a lista é para a Data FIFA seguinte.
  for (let i = 0, from = today; i < 8; i++) {
    if (!block) {
      const next = nextFifaStart(from, cal);
      if (!next) return null;
      block = { key: next.iso, ev: next.ev, start: next.iso };
    }
    const plan = blockPlan(intlData, block, cal);
    if (playsIn(plan, code)) return { ...block, plan };
    from = block.start;
    block = null;
  }
  return null;
}

/** Situação da lista, sem gravar nada. */
export function listStatus(coach, intlData, code) {
  const block = nextBlock(coach, intlData, code);
  const today = coach?.currentDate || "";
  const win = openWindowOf(intlData, code);
  if (!block) return { block: null, deadline: null, sent: false, locked: false, daysLeft: null, playing: Boolean(win) };
  const normal = addDays(block.key, -LIST_DEADLINE_DAYS);
  const since = coach?.nationalSince || "";
  const deadline = since >= normal ? (since > block.key ? since : block.key) : normal;
  const st = intlData?.userList?.[code];
  const mine = st?.key === block.key ? st : null;
  const daysLeft = Math.round((parseGameDate(deadline) - parseGameDate(today)) / 86400000);
  return {
    block,
    deadline,
    sent: Boolean(mine?.sentOn),
    warned: Boolean(mine?.warned),
    closed: Boolean(mine?.closed),
    locked: Boolean(win) || Boolean(mine?.closed) || today > deadline,
    playing: Boolean(win),
    daysLeft,
  };
}

/** Resumo no coach, lido sem esperar o banco (Painel e "Ir até o jogo"). */
export function syncListMarker(coach, intlData, code) {
  const s = listStatus(coach, intlData, code);
  coach.nationalList = s.block ? { key: s.block.key, deadline: s.deadline, sent: s.sent, locked: s.locked } : null;
  return s;
}

/** Rascunho que a tela mostra: o do usuário, a última lista enviada ou a sugestão. */
export function draftKeys(intlData, code, pool) {
  const saved = intlData?.userDraft?.[code] || intlData?.userCallUps?.[code];
  const known = new Set(pool.map(keyOf));
  if (Array.isArray(saved) && saved.length) return saved.filter((k) => known.has(k));
  return suggestList(pool).map(keyOf);
}

/** Envia o rascunho à federação. Devolve { ok, reason }. */
export async function sendNationalList(coach, intlData, code, list) {
  const s = listStatus(coach, intlData, code);
  if (!s.block) return { ok: false, reason: "Não há Data FIFA no calendário." };
  if (s.locked) return { ok: false, reason: "O prazo da federação já passou." };
  if (!canSendList(list)) return { ok: false, reason: "A lista precisa de 23 nomes, com pelo menos 2 goleiros." };
  const keys = list.map(keyOf);
  intlData.userCallUps = { ...(intlData.userCallUps || {}), [code]: keys };
  intlData.userDraft = { ...(intlData.userDraft || {}), [code]: keys };
  intlData.userList = { ...(intlData.userList || {}), [code]: { ...(intlData.userList?.[code] || {}), key: s.block.key, sentOn: coach.currentDate, closed: false } };
  syncListMarker(coach, intlData, code);
  await Storage.saveInternationalData(intlData);
  await Storage.saveCoachInfo(coach);
  return { ok: true };
}

/**
 * O que a federação decide hoje: vira o bloco, avisa 3 dias antes e fecha a lista no
 * prazo. Muda intlData e coach (não grava). Devolve { messages, stops, changed }.
 * force: fecha agora (a janela está começando).
 */
export async function settleNationalList(coach, intlData, userSquad = clubSquad, { force = false } = {}) {
  const out = { messages: [], stops: [], changed: false };
  const nation = resolveNation(coach?.nationalTeam);
  if (!nation || !coach.currentDate) return out;
  const code = nation.code;
  if (!coach.nationalSince) coach.nationalSince = coach.currentDate;
  let s = listStatus(coach, intlData, code);
  if (!s.block || s.playing) {
    syncListMarker(coach, intlData, code);
    return out;
  }
  const all = (intlData.userList ||= {});
  if (all[code]?.key !== s.block.key) {
    all[code] = { key: s.block.key, sentOn: null, warned: false, closed: false };
    out.changed = true;
    s = listStatus(coach, intlData, code);
  }
  const st = all[code];
  const today = coach.currentDate;
  const savedDate = formatGameDateShort(today);
  const name = escapeHtml(nation.name);
  const base = { type: "info", category: "match", icon: "flag", color: "var(--warning)", actionLabel: "VER CONVOCAÇÃO", actionView: "international", savedDate };
  // Janela que começa sem a seleção em campo: a lista do bloco seguinte continua aberta.
  const starting = force && s.block.key === fifaBlockStart(today, coach.calendarType || "europe");
  if (!st.sentOn && !st.closed && (starting || today > s.deadline)) {
    const last = intlData.userCallUps?.[code];
    const hadList = Array.isArray(last) && last.length > 0;
    if (!hadList) {
      const pool = await nationalPool(code, userSquad, coach.gender === "female");
      intlData.userCallUps = { ...(intlData.userCallUps || {}), [code]: suggestList(pool).map(keyOf) };
    }
    st.closed = true;
    out.changed = true;
    out.messages.push({
      ...base,
      id: `nat-list-${code}-${st.key}-fim`,
      title: `Prazo encerrado: lista da ${nation.name}`,
      desc: hadList ? "Sem lista nova, a federação usa a última que você enviou." : "Sem lista enviada, a federação usa a do auxiliar.",
      longDesc: `O prazo para convocar a seleção <strong>${name}</strong> acabou e nenhuma lista nova chegou à federação. ${hadList ? "Vale a última lista que você enviou." : "Vale a lista montada pelo seu auxiliar."} Você ainda escolhe os 11, o capitão e o estilo de jogo em <strong>Seleções</strong>.`,
    });
  } else if (!st.sentOn && !st.closed) {
    if (!st.warned && s.daysLeft <= LIST_WARN_DAYS) {
      st.warned = true;
      out.changed = true;
      const when = s.daysLeft === 0 ? "hoje" : s.daysLeft === 1 ? "amanhã" : `em ${s.daysLeft} dias`;
      out.messages.push({
        ...base,
        id: `nat-list-${code}-${st.key}-aviso`,
        title: `Lista da ${nation.name}: o prazo acaba ${when}`,
        desc: `A federação espera os 23 convocados até ${formatGameDateShort(s.deadline)}.`,
        longDesc: `A federação espera os 23 convocados da seleção <strong>${name}</strong>, com pelo menos 2 goleiros, até <strong>${formatGameDateShort(s.deadline)}</strong>. Monte e envie em <strong>Seleções</strong>, na aba <strong>Convocação</strong>.`,
      });
      out.stops.push({ kind: "nationalList", id: `${code}-${st.key}` });
    } else if (today === s.deadline) {
      out.stops.push({ kind: "nationalList", id: `${code}-${st.key}` });
    }
  }
  syncListMarker(coach, intlData, code);
  return out;
}

/** Rotina do dia (processDay): devolve as paradas; grava só o que mudou. */
export async function runNationalListDay(coach, userSquad = clubSquad) {
  const intlData = await getOrInitInternationalData();
  const res = await settleNationalList(coach, intlData, userSquad);
  if (res.changed) await Storage.saveInternationalData(intlData);
  for (const msg of res.messages) await Storage.appendInboxMessage(msg);
  return res.stops;
}

/**
 * Semente dos confrontos: o primeiro dia do bloco, para a tela mostrar antes o mesmo jogo
 * que será disputado. Segunda janela no mesmo bloco usa o próprio dia de início.
 */
export function planSeedDay(intlData, start, calendarType) {
  const key = fifaBlockStart(start, calendarType) || start;
  const done = intlData?.fifaWindow;
  return done?.closed && done.start >= key && done.start < start ? start : key;
}

/** Confrontos do bloco, iguais aos que serão jogados. */
function blockPlan(intlData, { ev, start }, cal) {
  const kind = ev.tournamentKind || (ev.type === "tournament" ? "continental" : "qualifiers");
  const seed = planSeedDay(intlData, start, cal);
  return generateConfederationMatchday(ev.type, kind, intlData, careerRNG("intl-matchday", seed, ev.type, kind));
}

