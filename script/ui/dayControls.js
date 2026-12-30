// Tempo dia a dia no cabeçalho (etapa 1).
//
// O botão amarelo é um só: no dia do jogo (ou da Data FIFA) é "Jogar" e abre
// o pré-jogo; nos outros dias é "Continuar" e passa um dia. Ao lado, o botão
// discreto "Ir até o jogo" avança dia a dia até o dia do jogo, parando antes
// se algo pedir decisão (DAY_STOPS do dayClock.js). O texto dos botões é
// montado no Painel (painel.js), que já sabe o adversário e a Data FIFA.
// Data FIFA (etapa 2, international/fifaWindow.js): a janela é uma sequência
// de dias; matchDate é o dia da próxima etapa, o botão vira "Simular" (ou
// "Jogar", se a sua seleção joga a etapa) e "Ir até o jogo" para na etapa.
import { Storage } from "../core/appStorage.js";
import { advanceOneDay, advanceToMatchDay, isMatchDay, matchDayOf } from "../core/dayClock.js";
import { parseGameDate } from "../core/appUtils.js";
import { logError } from "../core/appLogger.js";
import { openPreMatch } from "../match/preMatch.js";
import { showToast } from "./uiUtils.js";
import { showCustomModal } from "./uiModal.js";
import { switchMainView, getCurrentView } from "./views.js";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Dias de hoje até o dia do jogo (0 no próprio dia). */
export function daysUntilMatch(coach) {
  const today = coach?.currentDate;
  const match = matchDayOf(coach);
  if (!today || !match) return 0;
  return Math.max(0, Math.round((parseGameDate(match) - parseGameDate(today)) / DAY_MS));
}

/** "falta 1 dia" / "faltam 3 dias". */
export function daysLeftText(days) {
  return days === 1 ? "falta 1 dia" : `faltam ${days} dias`;
}

// O que pede atenção e onde se resolve. A ordem é a de prioridade da tela.
const STOP_INFO = {
  negotiation: { one: "negociação espera a sua resposta", many: "negociações esperam a sua resposta", view: "transfer", screen: "o Mercado" },
  proposal: { one: "proposta por um jogador do elenco", many: "propostas por jogadores do elenco", view: "transfer", screen: "o Mercado" },
  event: { one: "decisão da Presidência", many: "decisões da Presidência", view: "inbox", screen: "a Inbox" },
  sponsor: { one: "oferta de patrocínio", many: "ofertas de patrocínio", view: "inbox", screen: "a Inbox" },
  federation: { one: "aviso da Federação", many: "avisos da Federação", view: "finance", screen: "Finanças" },
  nationalList: { one: "lista da seleção a enviar", many: "listas da seleção a enviar", view: "international", screen: "a Convocação", tab: "list" },
};

/**
 * Aviso das paradas do dia: { lines, view, screen } ou null quando nada pede
 * atenção. view é a tela do primeiro item (ordem de STOP_INFO).
 */
export function stopNotice(stops) {
  const count = {};
  for (const s of stops || []) if (STOP_INFO[s?.kind]) count[s.kind] = (count[s.kind] || 0) + 1;
  const kinds = Object.keys(STOP_INFO).filter((k) => count[k]);
  if (!kinds.length) return null;
  const lines = kinds.map((k) => `${count[k]} ${count[k] === 1 ? STOP_INFO[k].one : STOP_INFO[k].many}`);
  const { view, screen, tab } = STOP_INFO[kinds[0]];
  // Leva direto ao item: a negociação na mesa ou a proposta recebida.
  const first = (stops || []).find((s) => s?.kind === kinds[0]) || null;
  return { lines, view, screen, first, ...(tab ? { tab } : {}) };
}

const buttons = () => [document.getElementById("simulateMatchBtn"), document.getElementById("headerSkipToMatchBtn")].filter(Boolean);

let busy = false;
async function run(step) {
  if (busy) return null;
  busy = true;
  const btns = buttons();
  btns.forEach((b) => {
    b.disabled = true;
    b.setAttribute?.("aria-busy", "true");
  });
  try {
    const res = await step();
    if (res?.reason === "noSquad" || res?.reason === "noCareer") {
      showToast("Carregue uma carreira para avançar o tempo.", "info");
      return res;
    }
    if (res?.reason === "guard") showToast("O calendário não chegou ao próximo jogo. Tente de novo.", "warning");
    await refresh();
    const notice = stopNotice(res?.stops);
    if (notice) await showStop(notice, res?.pending);
    return res;
  } catch (err) {
    logError?.("TEMPO", "Falha ao avançar o dia", err);
    showToast("Não foi possível avançar o dia.", "error", 5000);
    return null;
  } finally {
    busy = false;
    btns.forEach((b) => {
      b.disabled = false;
      b.removeAttribute?.("aria-busy");
    });
  }
}

/** Cabeçalho, Painel e badges com o dia novo. */
async function refresh() {
  if (!(await Storage.getCoachInfo())) return;
  // Mesa e elencos dos outros clubes até hoje, como a troca de aba faz: sem
  // isso, os rivais chegariam ao dia do jogo com a força da semana anterior.
  const desk = await import("./negotiationView.js");
  await desk.syncDesk();
  const coach = await Storage.getCoachInfo();
  const { updateDashboardCoach } = await import("./render.js");
  await updateDashboardCoach(coach);
  // Mercado, Inbox e Finanças abertos mostram o dia novo.
  const view = getCurrentView();
  if (view === "transfer" || view === "inbox" || view === "finance" || view === "international") switchMainView(view);
}

async function showStop({ lines, view, screen, first, tab }, pending = false) {
  const list = lines.map((l) => `• ${l}`).join("<br>");
  const head = pending ? "Antes de ir até o jogo, responda" : "Pede a sua atenção";
  const target = first?.kind === "negotiation" ? "a negociação" : first?.kind === "proposal" ? "a proposta" : screen;
  const go = await showCustomModal(`<b>${head}</b><br>${list}<br><br>Abrir ${target} agora?`, "confirm", "btn-primary");
  if (!go) return;
  const desk = await import("./negotiationView.js");
  if (first?.kind === "negotiation") return desk.openDealById(first.id);
  if (first?.kind === "proposal" && first.playerId != null) return desk.openNegotiation(first.playerId, first.id);
  switchMainView(view, tab ? { tab } : undefined);
}

/** Botão amarelo: Jogar no dia do jogo, Continuar (um dia) nos outros. */
export async function onHeaderPlay() {
  if (busy) return;
  const coach = await Storage.getCoachInfo();
  if (!coach?.currentDate || isMatchDay(coach)) return openPreMatch();
  return run(() => advanceOneDay());
}

/**
 * Atalhos de jogo fora do cabeçalho (cartões da Inbox): no dia do jogo abrem a partida;
 * antes dele, avançam como "Ir até o jogo", parando no que pede decisão.
 */
export async function playOrSkip(play) {
  if (busy) return;
  const coach = await Storage.getCoachInfo();
  if (!coach?.currentDate || isMatchDay(coach)) return play();
  return onSkipToMatch();
}

/** Botão "Ir até o jogo": avança até o dia do jogo ou até algo pedir decisão. */
export function onSkipToMatch() {
  return run(() => advanceToMatchDay());
}
