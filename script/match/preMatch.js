// Pré-jogo (rodada 2, A5): abre ao clicar em JOGAR, antes de a partida existir.
// Não sorteia nada: o adversário vem de loadOpponentData (determinístico) e o
// mesmo objeto é entregue à partida em "Começar partida".
import { squad, formations, matchInfo } from "../core/appCore.js";
import { Storage } from "../core/appStorage.js";
import { getNextUserFixture, getNationalCupName } from "../league/leagueMain.js";
import { getLeagueDisplayName } from "../core/leagueCatalog.js";
import { loadOpponentData } from "./matchEngine.js";
import { getTacticalPositions, startingElevenFor, smartAssignToSlots, isBuiltInFormation } from "../simulation/simTactics.js";
import { getFIFAEvent } from "../core/fifaCalendar.js";
import { getTeamLogoHTML } from "../ui/uiGraphics.js";
import { renderOvrBadge } from "../ui/cardComponents.js";
import { escapeHtml, formatGameDate } from "../core/appUtils.js";
import { switchMainView } from "../ui/uiMain.js";

const LINE_OF = {
  GOL: 0, GL: 0,
  ZAG: 1, ZE: 1, ZD: 1, LE: 1, LD: 1,
  VOL: 2, MC: 2, ME: 2, MD: 2, MEI: 2,
  PE: 3, PD: 3, SA: 3, CA: 3,
};

/** Formação do adversário pelas posições dos 11 (D-M-A); 4-3-3 se não existir. */
export function inferFormation(players) {
  const lines = [0, 0, 0, 0];
  (players || []).forEach((p) => { lines[LINE_OF[p?.aptitude?.[0]] ?? 2]++; });
  const name = `${lines[1]}-${lines[2]}-${lines[3]}`;
  return isBuiltInFormation(name) ? name : "4-3-3";
}

/**
 * Jogo da vez pela fonte única do calendário, no formato que o pré-jogo mostra.
 * null quando não há jogo oficial ativo (amistoso segue direto para a partida).
 */
export function describeFixture(leagueData, myTeamId, coachInfo) {
  if (!leagueData) return null;
  const next = getNextUserFixture(leagueData, myTeamId, coachInfo);
  if (!next || !next.isCurrentActive || next.match?.played) return null;
  const { type, match } = next;
  const isUserHome = match.home === myTeamId;
  const userDiv = leagueData.divisions?.find((d) => d.table?.some((t) => t.isUser)) || leagueData;
  let competition;
  let phase;
  if (type === "league") {
    competition = userDiv?.name ? getLeagueDisplayName(userDiv.name) : "Campeonato Nacional";
    const total = userDiv?.rounds?.length || 0;
    phase = total ? `Rodada ${leagueData.currentRound} de ${total}` : `Rodada ${leagueData.currentRound}`;
  } else if (type === "cup") {
    competition = leagueData.cup?.name || (userDiv?.name ? getNationalCupName(userDiv.name) : "") || "Copa Nacional";
    phase = phaseLabel(leagueData.cup?.phaseNames?.[leagueData.cup.currentPhaseIndex]);
  } else {
    competition = leagueData.continentalCup?.name || "Torneio Continental";
    phase = phaseLabel(leagueData.continentalCup?.phaseNames?.[leagueData.continentalCup.currentPhaseIndex]);
  }
  return {
    type,
    match,
    isUserHome,
    opponentId: isUserHome ? match.away : match.home,
    competition,
    phase,
  };
}

// "Oitavas (Ida)" vira "Oitavas, ida", como na barra da Liga.
function phaseLabel(name) {
  const m = String(name || "").match(/^(.*?)\s*\((Ida|Volta)\)$/i);
  return m ? `${m[1]}, ${m[2].toLowerCase()}` : String(name || "");
}

/**
 * Onde cada nó fica no campo horizontal (em %): mandante na metade esquerda
 * atacando para a direita, visitante espelhado. slot.x = profundidade, slot.y = largura.
 */
export function nodeSpot(slot, isLeftSide) {
  const depth = Math.max(18, Math.min(92, Number(slot?.x) || 50));
  const width = Math.max(10, Math.min(90, Number(slot?.y) || 50));
  // Goleiro junto do gol; linha de 18 a 92 de profundidade ocupa o resto da metade.
  const isGk = slot?.pos === "GOL" || slot?.pos === "GL";
  const left = isGk ? 6 : 13 + ((depth - 18) / 74) * 33;
  const top = 9 + ((width - 10) / 80) * 82;
  return isLeftSide ? { left, top } : { left: 100 - left, top: 100 - top };
}

const surname = (name) => String(name || "").trim().split(/\s+/).slice(-1)[0] || "";

function nodesHtml(players, slots, side, isLeftSide) {
  return players
    .map((p, i) => {
      if (!p) return "";
      const slot = slots[i] || { x: 50, y: 50, pos: p.aptitude?.[0] || "MC" };
      const { left, top } = nodeSpot(slot, isLeftSide);
      // Mesmo campo que a partida lê: rating no seu time, ovr no adversário.
      const ovr = Number(side === "user" ? p.rating ?? p.ovr : p.ovr ?? p.rating) || 0;
      return `<div class="prematch-node ${side}" style="left:${left.toFixed(1)}%;top:${top.toFixed(1)}%" title="${escapeHtml(`${p.name} · ${slot.pos} · OVR ${ovr}`)}"><span class="prematch-pos">${escapeHtml(slot.pos)}</span><span class="prematch-name">${escapeHtml(surname(p.name))}</span>${renderOvrBadge(ovr, 0, "prematch-ovr")}</div>`;
    })
    .join("");
}

function teamColHtml(name, formation, role) {
  return `<div class="prematch-crest">${getTeamLogoHTML(name, "", 64)}</div><div class="prematch-team-name">${escapeHtml(name)}</div><div class="prematch-team-role">${role}</div><div class="prematch-team-formation">${escapeHtml(formation)}</div>`;
}

const PITCH_LINES = `<svg class="prematch-lines" viewBox="0 0 105 68" preserveAspectRatio="none" aria-hidden="true"><rect x="0.5" y="0.5" width="104" height="67"/><line x1="52.5" y1="0.5" x2="52.5" y2="67.5"/><circle cx="52.5" cy="34" r="9.15"/><rect x="0.5" y="13.85" width="16.5" height="40.3"/><rect x="88" y="13.85" width="16.5" height="40.3"/><rect x="0.5" y="24.85" width="5.5" height="18.3"/><rect x="99" y="24.85" width="5.5" height="18.3"/></svg>`;

let _opening = false;

export async function openPreMatch() {
  if (_opening) return;
  _opening = true;
  try {
    const startMatch = (opts) => import("../simulation/simMain.js").then((m) => m.openMatchSimulation(opts));
    const coachInfo = await Storage.getCoachInfo();
    const titulares = squad.filter((p) => p && p.status === "titular" && p.group !== "B").slice(0, 11);
    // Data FIFA, escalação incompleta e amistoso seguem o caminho de antes.
    if (getFIFAEvent(coachInfo?.currentDate, coachInfo?.calendarType || "europe") || titulares.length < 11) {
      return startMatch();
    }
    const leagueData = await Storage.getLeagueData();
    const myTeamId = (await Storage.getCurrentTeamFile()) || "meu_time";
    const fixture = describeFixture(leagueData, myTeamId, coachInfo);
    if (!fixture) return startMatch();

    const opponent = await loadOpponentData(fixture.opponentId, leagueData);
    const userName = matchInfo.home || coachInfo?.teamName || "Seu Time";
    const formation = (await Storage.getCurrentFormation()) || coachInfo?.specialty || "4-3-3";
    const homeXI = startingElevenFor(titulares, formation, formations);
    const homeSlots = getTacticalPositions(formation, formations);
    const oppFormation = inferFormation(opponent.squad);
    const oppXI = smartAssignToSlots(opponent.squad || [], oppFormation);
    const oppSlots = getTacticalPositions(oppFormation);

    const left = fixture.isUserHome;
    const [homeName, awayName] = left ? [userName, opponent.name] : [opponent.name, userName];
    const band = document.getElementById("preMatchBand");
    if (band) {
      const parts = [fixture.phase, formatGameDate(coachInfo?.currentDate), `Estádio do ${homeName}`].filter(Boolean);
      band.innerHTML = `<span class="prematch-comp">${escapeHtml(fixture.competition)}</span>${parts.map((t) => `<span class="prematch-band-item">${escapeHtml(t)}</span>`).join("")}`;
    }
    const homeCol = document.getElementById("preMatchHomeCol");
    const awayCol = document.getElementById("preMatchAwayCol");
    const userCol = teamColHtml(userName, formation, left ? "Mandante" : "Visitante");
    const oppCol = teamColHtml(opponent.name, oppFormation, left ? "Visitante" : "Mandante");
    if (homeCol) homeCol.innerHTML = left ? userCol : oppCol;
    if (awayCol) awayCol.innerHTML = left ? oppCol : userCol;
    const pitch = document.getElementById("preMatchPitch");
    if (pitch) {
      pitch.innerHTML =
        PITCH_LINES +
        nodesHtml(homeXI, homeSlots, "user", left) +
        nodesHtml(oppXI, oppSlots, "opp", !left);
    }

    const startBtn = document.getElementById("preMatchStartBtn");
    const backBtn = document.getElementById("preMatchBackBtn");
    if (startBtn) {
      startBtn.disabled = false;
      startBtn.onclick = () => {
        startBtn.disabled = true;
        // Se a partida não abrir (erro ou abertura em curso), o botão volta a valer.
        Promise.resolve(startMatch({ opponent, opponentId: fixture.opponentId }))
          .catch((err) => console.error("[PréJogo] Falha ao abrir a partida:", err))
          .finally(() => { startBtn.disabled = false; });
      };
    }
    if (backBtn) backBtn.onclick = () => switchMainView("dashboard");
    switchMainView("prematch");
    import("../ui/teams.js").then((m) => m.loadBadgesLazy?.()).catch(() => {});
  } finally {
    _opening = false;
  }
}
