import {
  squad,
  formations,
  matchInfo,
  ensureCaptain,
  applyMatchResults,
  registerMatchResult,
  saveToLocal,
  saveTacticsToLocal,
} from "../core/appCore.js";
import { createRNG, careerRNG } from "../core/rng.js";
import { eligibleBench, positionLine } from "../core/squadGroups.js";
import { logInfo, logWarn, logError } from "../core/appLogger.js";
import { showCustomModal } from "../ui/uiModal.js";
import { switchMainView } from "../ui/uiMain.js";
import { setTableView } from "../ui/uiTableView.js";
import { Storage } from "../core/appStorage.js";
import { advanceMarketAndSave } from "../core/marketData.js";
import { getNextUserFixture, getNationalCupName } from "../league/leagueMain.js";
import { getLeagueDisplayName } from "../core/leagueCatalog.js";
import {
  getHomeGoalPhrase,
  pickNoRepeat,
  getAwayGoalPhrase,
  getMissPhrase,
  getSavePhrase,
  getOppSavePhrase,
  getRandomPhrase,
  goalContext,
  homeCornerOutcomes,
  awayCornerOutcomes,
  say,
} from "../match/narrator.js";
import { handleMatchPostGame, computeFinalPlayerRating } from "../match/matchPostGame.js";
import { startPenaltyShootout } from "../match/penalties.js";
import {
  loadOpponentData,
  getRandomReferee,
  degradeStamina,
} from "../match/matchEngine.js";
import {
  normalizeMatchTactics,
  getTacticsModifiers,
  chanceProbabilities,
  tacticsChangeFragments,
  causalSuffix,
  halftimeDecisionPrompt,
  describeSubstitutionEffect,
  describePositionMove,
  tacticsConflicts,
} from "../match/matchTactics.js";
import { createStagePresenter } from "../match/visual/presenter.js";
import { describeFixture } from "../match/preMatch.js";
import { getCompetitionTheme } from "../ui/competitionTheme.js";
import {
  mountMatchStage,
  buildTerritoryByMinute,
  blockHintsFromTactics,
} from "../match/visual/stageRenderer.js";
import { territoryForRegister } from "../match/visual/territory.js";
import { flowForRegisters } from "../match/visual/flow.js";
import { resolveDisplayColors } from "../match/visual/teamColors.js";
import {
  EVENT_KINDS,
  LEVEL_SPECIAL,
} from "../match/visual/matchEventKinds.js";
import {
  getRatingColor,
  getMatchNoteColor,
  getTeamLogoHTML,
  getTeamKitColors,
  uiIcon,
} from "../ui/uiGraphics.js";
import {
  renderPosPill,
  renderOvrBadge,
  displayPositionIndex,
  sortByDisplayPosition,
  renderMatchNoteBadge,
  renderStaminaBar,
  bestSpecificSkills,
  getStaminaColor,
} from "../ui/cardComponents.js";
import { playSound as playSoundRaw, soundGoal, soundMiss, soundWhistle } from "./audio.js";
import {
  getTacticalPositions,
  smartAssignToSlots,
  startingElevenFor,
  calculateMatchPowers,
  inferFormation,
  rivalPlan,
  STYLE_STAMINA_DRAIN,
} from "./simTactics.js";
import { getEfootballPosition } from "../tactics/pitchTactics.js";
import { loadBadgesLazy, loadLeagueLogosLazy } from "../ui/teams.js";
import { addTacticOption } from "../ui/tacticOptions.js";
import { getFIFAEvent, advanceAfterFIFAWindow, capAtNextSeason, getNextSeasonStart } from "../core/fifaCalendar.js";
import {
  parseGameDate,
  toGameDateStr,
  formatGameDateShort,
  escapeHtml,
  isGoalkeeper,
  normalizeStr,
} from "../core/appUtils.js";
import {
  CONFEDERATIONS,
  getNationByCode,
  resolveNation,
} from "../international/nationsData.js";
import {
  detectClubCallUps,
  applyInternationalDutyToClubSquad,
  buildNationalSquad23,
} from "../international/nationalSquads.js";
import {
  getOrInitInternationalData,
  generateConfederationMatchday,
  simulateNationalMatch,
  generateNationalJobOffers,
} from "../international/internationalEngine.js";
/**
 * Probabilidade (%) de uma finalização virar gol: finalização do atacante
 * contra reflexo do goleiro, com leve penalidade por cansaço.
 */
// Rótulo de botão com ícone lucide (padrão do jogo), em vez de emoji.
function setIconLabel(btn, icon, text) {
  if (!btn) return;
  btn.innerHTML = icon
    ? `<i data-lucide="${icon}" class="btn-inline-icon" aria-hidden="true"></i> ${text}`
    : text;
  if (typeof window !== "undefined" && window.lucide) window.lucide.createIcons();
}

function shotGoalChance(finishing, keeperReflex, stamina = 100) {
  const staminaMult = 0.78 + Math.min(100, stamina ?? 100) / 450;
  const raw = 19 + (finishing - keeperReflex) * 0.45;
  return Math.max(7, Math.min(46, raw * staminaMult));
}

let _openingMatch = false;
// Barra de espaço pausa e retoma o jogo; o ouvinte é um só e chama a partida aberta.
let spaceHandler = null;
if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
  document.addEventListener("keydown", (e) => {
    if (e.code !== "Space" && e.key !== " ") return;
    if (e.repeat || e.target?.closest?.("input, textarea, select, button, [contenteditable]")) return;
    if (document.getElementById("simulationView")?.style.display === "none") return;
    if (spaceHandler?.()) e.preventDefault();
  });
}

export const SIM_CLOCK_MS_PER_MINUTE = Object.freeze({ 1: 2400, 2: 1200, 4: 600, 6: 400 });

export async function openMatchSimulation(options = {}) {
  if (_openingMatch) return;
  _openingMatch = true;
  const simOptions =
    options &&
    typeof options === "object" &&
    typeof options.preventDefault !== "function" &&
    !("currentTarget" in options)
      ? options
      : {};
  try {
  const coachInfo = await Storage.getCoachInfo();
  // Clube sem jogos pela frente e já no dia da próxima temporada: nada mais a
  // jogar neste ano, nem Data FIFA nem amistoso.
  const seasonLeague = await Storage.getLeagueData();
  const nextSeasonStart = getNextSeasonStart(seasonLeague, coachInfo);
  if (
    nextSeasonStart &&
    coachInfo?.teamFile &&
    coachInfo.currentDate >= nextSeasonStart &&
    !getNextUserFixture(seasonLeague, coachInfo.teamFile, coachInfo)
  ) {
    showCustomModal(
      "A temporada do clube terminou. Para continuar, abra a aba Liga e clique em Avançar temporada.",
      "alert",
      "btn-primary",
    );
    return;
  }
  const fifaEvent = getFIFAEvent(coachInfo?.currentDate, coachInfo?.calendarType || "europe");
  if (fifaEvent) {
    await openFIFAMatchSimulation(fifaEvent, coachInfo);
    return;
  }

  const titulares = squad
    .filter((p) => p && p.status === "titular" && p.group !== "B")
    .slice(0, 11);
  if (titulares.length < 11) {
    showCustomModal(
      `ESCALAÇÃO INVÁLIDA: O seu time possui atualmente ${titulares.length} jogadores titulares. É obrigatório ter exatos 11 jogadores escalados na Prancheta Tática para poder entrar em campo!`,
      "alert",
      "btn-danger",
    );
    return;
  }

  let isSimulationActive = true;
  let matchPenalties = null;
  let cancelPenalties = null;
  let isFinalizing = false;

  const logContainer = document.getElementById("simLog");
  const timeEl = document.getElementById("simTime");
  const scoreEl = document.getElementById("simScore");
  const startBtn = document.getElementById("startSimBtn");
  const opponentSelect = document.getElementById("simOpponentSelect");
  const pauseSimBtn = document.getElementById("pauseSimBtn");
  const subOutList = document.getElementById("subOutList");
  const subInList = document.getElementById("subInList");
  const confirmSubBtn = document.getElementById("confirmSubBtn");
  const penaltiesBtn = document.getElementById("penaltiesBtn");

  let homeShots = 0,
    awayShots = 0;
  let homeShotsOnTarget = 0,
    awayShotsOnTarget = 0;
  let homeFouls = 0,
    awayFouls = 0;
  let homePasses = 0,
    awayPasses = 0;
  let homeCorners = 0,
    awayCorners = 0;
  let homeCrosses = 0,
    awayCrosses = 0;
  let homeOffsides = 0,
    awayOffsides = 0;
  let homeLongBalls = 0,
    awayLongBalls = 0;
  let homeTackles = 0,
    awayTackles = 0;
  let homeSaves = 0,
    awaySaves = 0;
  let homeXG = 0.0,
    awayXG = 0.0;
  let homePassesCompleted = 0,
    awayPassesCompleted = 0;
  let homeDribbles = 0,
    awayDribbles = 0;
  let homeInterceptions = 0,
    awayInterceptions = 0;
  let homePossession = 50;
  const matchRng = simOptions.rng || createRNG(simOptions.seed);
  const matchSeed = matchRng.seed;
  // Gerador isolado para estatísticas rotineiras (faltas sem cartão e escanteios desviados)
  // sem alterar o consumo do matchRng nem a impressão digital 424242.
  const auxStatsRng = createRNG(((matchSeed ?? 0) ^ 0x464f554c) >>> 0);
  matchInfo.seed = matchSeed;
  let currentReferee = getRandomReferee(matchRng);

  let currentPlaystyle = (coachInfo && coachInfo.playstyle) || "possession";

  // Agência tática ao vivo (postura/pressão/ritmo/marcação): neutro por padrão,
  // sem campo novo obrigatório no save; opções de teste têm prioridade.
  let userTactics = normalizeMatchTactics(simOptions.tactics || coachInfo?.matchTactics);

  // Registro tático fica no Banco (uma nota curta por mudança), fora da
  // transmissão e dos Lances chave.
  const tacticalNotes = [];
  const tacticalNote = (html) => {
    tacticalNotes.push({ minute: revealBuffer ? clockMinute : minute, text: html });
    const el = document.getElementById("simTacticsNote");
    if (el) {
      el.innerHTML = html;
      el.style.display = "block";
    }
  };

  const updateTacticButtons = () => {
    document.querySelectorAll(".tactic-btn").forEach((btn) => {
      if (btn.dataset.style === currentPlaystyle) {
        btn.classList.add("active");
      } else {
        btn.classList.remove("active");
      }
    });
  };

  document.querySelectorAll(".tactic-btn").forEach((btn) => {
    btn.onclick = () => {
      if (currentPlaystyle === btn.dataset.style) return;
      currentPlaystyle = btn.dataset.style;
      updateTacticButtons();
      tacticalNote(`${uiIcon("clipboard", 13)} Estilo: <strong>${escapeHtml(btn.innerText.trim())}</strong>.`);
      refreshTacticsWarning();
    };
  });

  const tacticSelects = {
    posture: document.getElementById("simPostureSelect"),
    pressure: document.getElementById("simPressureSelect"),
    rhythm: document.getElementById("simRhythmSelect"),
    marking: document.getElementById("simMarkingSelect"),
  };
  for (const [key, selectEl] of Object.entries(tacticSelects)) {
    if (!selectEl) continue;
    selectEl.value = userTactics[key];
    selectEl.onchange = (e) => {
      if (userTactics[key] === e.target.value) return;
      userTactics = normalizeMatchTactics({ ...userTactics, [key]: e.target.value });
      // Só a decisão que mudou, sem repetir as anteriores.
      const fragment = tacticsChangeFragments({ [key]: userTactics[key] })[0];
      const label = { posture: "Postura", pressure: "Pressão", rhythm: "Ritmo", marking: "Marcação" }[key];
      tacticalNote(
        `${uiIcon("clipboard", 13)} ${fragment ? escapeHtml(fragment.charAt(0).toUpperCase() + fragment.slice(1)) : `${label} no padrão`}.`,
      );
      refreshTacticsWarning();
    };
  }
  updateTacticButtons();

  // Reset silencioso da UI antes de exibir a tela de simulação
  logContainer.innerHTML =
    `<div class='log-entry log-neutral log-status'><span class='log-min'></span><span class='log-icon'>${uiIcon("whistle", 14)}</span><span class='log-text'>Carregando informações da partida...</span></div>`;
  if (timeEl) timeEl.innerText = "00'";
  if (scoreEl) scoreEl.innerText = "0 x 0";
  startBtn.style.display = "none";
  startBtn.disabled = false;
  startBtn.style.opacity = "1";
  startBtn.style.cursor = "pointer";
  pauseSimBtn.style.display = "none";
  pauseSimBtn.disabled = false;
  pauseSimBtn.style.opacity = "1";
  pauseSimBtn.style.cursor = "pointer";
  if (subOutList) subOutList.innerHTML = "";
  if (subInList) subInList.innerHTML = "";
  if (confirmSubBtn) {
    confirmSubBtn.disabled = true;
    confirmSubBtn.style.opacity = "0.5";
  }
  if (penaltiesBtn) penaltiesBtn.style.display = "none";
  if (opponentSelect) opponentSelect.disabled = false;
  // Nada da partida anterior fica no Banco.
  const staleNoteText = document.getElementById("simTacticsNote");
  if (staleNoteText) staleNoteText.innerText = "";
  const staleNote = document.getElementById("simTacticsNote");
  if (staleNote?.style) staleNote.style.display = "none";

  const homeScorersDiv = document.getElementById("simHomeScorers");
  const awayScorersDiv = document.getElementById("simAwayScorers");
  if (homeScorersDiv) homeScorersDiv.innerHTML = "";
  if (awayScorersDiv) awayScorersDiv.innerHTML = "";

  let currentOpponentId = opponentSelect ? opponentSelect.value : "generic";
  let isLeagueMatch = false;
  let leagueData = await Storage.getLeagueData();
  let myTeamId = (await Storage.getCurrentTeamFile()) || "meu_time";
  let leagueMatch = null;
  let cupMatch = null;
  let isHomeInLeague = true;
  let isHomeInCup = true;
  let isHomeInContinental = true;
  let isCupMatch = false;
  let isContinentalMatch = false;
  let continentalMatch = null;
  let currentMatchDate = 0;
  let userDiv = null;

  if (leagueData) {
    userDiv = leagueData.divisions
      ? leagueData.divisions.find((d) => d.table.some((t) => t.isUser))
      : leagueData;
    // Fonte única do calendário (leagueCore.getNextUserFixture): o mesmo jogo
    // anunciado no Painel/inbox e marcado como "Próximo Jogo" na aba Liga.
    // Só vale o jogo da rodada/fase ATUAL ainda não disputado (nunca rejoga
    // partida já jogada nem antecipa fase futura).
    const nextFixture = getNextUserFixture(leagueData, myTeamId, coachInfo);
    const matches =
      nextFixture && nextFixture.isCurrentActive && !nextFixture.match.played
        ? [
            {
              type: nextFixture.type,
              date: nextFixture.dateNum,
              match: nextFixture.match,
            },
          ]
        : [];

    if (matches.length > 0) {
      const nextMatchInfo = matches[0];
      currentMatchDate = nextMatchInfo.date;

      if (nextMatchInfo.type === "league") {
        isLeagueMatch = true;
        leagueMatch = nextMatchInfo.match;
        isHomeInLeague = leagueMatch.home === myTeamId;
        currentOpponentId = isHomeInLeague
          ? leagueMatch.away
          : leagueMatch.home;
      } else if (nextMatchInfo.type === "cup") {
        isCupMatch = true;
        cupMatch = nextMatchInfo.match;
        isHomeInCup = cupMatch.home === myTeamId;
        currentOpponentId = isHomeInCup ? cupMatch.away : cupMatch.home;
      } else if (nextMatchInfo.type === "continental") {
        isContinentalMatch = true;
        continentalMatch = nextMatchInfo.match;
        isHomeInContinental = continentalMatch.home === myTeamId;
        currentOpponentId = isHomeInContinental
          ? continentalMatch.away
          : continentalMatch.home;
      }
    }

    if (isLeagueMatch || isCupMatch || isContinentalMatch) {
      if (opponentSelect) {
        let opt = opponentSelect.querySelector(
          `option[value="${currentOpponentId}"]`,
        );
        if (!opt) {
          opt = document.createElement("option");
          opt.value = currentOpponentId;
          opt.innerText = "Carregando Oponente...";
          opponentSelect.appendChild(opt);
        }
        opponentSelect.value = currentOpponentId;
        opponentSelect.disabled = true;
      }
    }
  }

  // Carrega os dados baseados no arquivo selecionado
  // Vindo do pré-jogo: o mesmo adversário que ele mostrou (loadOpponentData não sorteia).
  let currentOpponent =
    simOptions.opponent && simOptions.opponentId === currentOpponentId
      ? simOptions.opponent
      : await loadOpponentData(currentOpponentId, leagueData);

  // Nome do clube do usuário (antes aparecia "Seu Time" no placar)
  if (!matchInfo.home && coachInfo?.teamName) matchInfo.home = coachInfo.teamName;
  const userTeamName = matchInfo.home || coachInfo?.teamName || "Seu Time";

  // Mando de campo: o usuário joga em casa em amistosos e quando é mandante
  // simOptions.userHome: só para teste/playtest de jogo fora de casa.
  const isUserHome = typeof simOptions.userHome === "boolean" ? simOptions.userHome : isLeagueMatch
    ? isHomeInLeague
    : isCupMatch
      ? isHomeInCup
      : isContinentalMatch
        ? isHomeInContinental
        : true;
  // Pequena vantagem para o mandante (o simulador da IA já dava +5 ao mandante)
  const venueFactor = isUserHome ? 1.08 : 0.92;
  // Exibição pelo mando: mandante sempre à esquerda (motor segue em "home" = usuário).
  const byVenue = (userVal, oppVal) => (isUserHome ? [userVal, oppVal] : [oppVal, userVal]);
  const scoreText = () => byVenue(homeScore, awayScore).join(" x ");

  const updateUI = () => {
    const [leftName, rightName] = byVenue(userTeamName, currentOpponent.name);
    const homeTeamEl = document.getElementById("simHomeTeam");
    if (homeTeamEl) homeTeamEl.innerText = leftName;

    const awayTeamEl = document.getElementById("simAwayTeam");
    if (awayTeamEl) awayTeamEl.innerText = rightName;

    document.getElementById("simHomeLogo").innerHTML = getTeamLogoHTML(leftName, "", 36);
    document.getElementById("simAwayLogo").innerHTML = getTeamLogoHTML(rightName, "", 36);
    const legendHome = document.getElementById("simStatsHomeName");
    const legendAway = document.getElementById("simStatsAwayName");
    const code = (n) => normalizeStr(n).replace(/[^a-z]/g, "").slice(0, 3).toUpperCase();
    if (legendHome) legendHome.innerText = code(leftName);
    if (legendAway) legendAway.innerText = code(rightName);
    legendHome?.setAttribute?.("title", `${leftName} (mandante)`);
    legendAway?.setAttribute?.("title", `${rightName} (visitante)`);
    const flowHome = document.getElementById("simFlowHomeLabel");
    const flowAway = document.getElementById("simFlowAwayLabel");
    if (flowHome) flowHome.innerText = `Pressão do ${code(leftName)}`;
    if (flowAway) flowAway.innerText = `Pressão do ${code(rightName)}`;
    flowHome?.setAttribute?.("title", `Pressão do ${leftName}`);
    flowAway?.setAttribute?.("title", `Pressão do ${rightName}`);
    const [leftColor, rightColor] = byVenue("var(--mx-g)", "var(--mx-vis)");
    legendHome?.style?.setProperty?.("--legend-color", leftColor);
    legendAway?.style?.setProperty?.("--legend-color", rightColor);
    flowHome?.previousElementSibling?.style?.setProperty?.("background", leftColor);
    flowAway?.previousElementSibling?.style?.setProperty?.("background", rightColor);
    loadBadgesLazy();

    const matchTitleEl = document.getElementById("simMatchTitle");
    if (matchTitleEl) {
      const userLeagueName = userDiv?.name
        ? getLeagueDisplayName(userDiv.name)
        : "Campeonato Nacional";
      const cupName =
        leagueData?.cup?.name ||
        (userDiv?.name ? getNationalCupName(userDiv.name) : "") ||
        "Copa Nacional";
      matchTitleEl.innerText =
        isLeagueMatch || isCupMatch || isContinentalMatch
          ? isLeagueMatch
            ? `${userLeagueName} - Rodada ${leagueData.currentRound}`
            : isCupMatch
              ? `${cupName} - ${leagueData.cup.phaseNames[leagueData.cup.currentPhaseIndex]}`
              : `${leagueData.continentalCup.name} - ${leagueData.continentalCup.phaseNames[leagueData.continentalCup.currentPhaseIndex]}`
          : matchInfo.tournament || "Amistoso Internacional";
      if (isLeagueMatch || isCupMatch || isContinentalMatch) {
        matchTitleEl.innerText += isUserHome ? " · Em casa" : " · Fora de casa";
      }
    }

    const refEl = document.getElementById("simRefereeName");
    if (refEl) refEl.innerText = currentReferee.name;
    if ((isLeagueMatch || isCupMatch || isContinentalMatch) && opponentSelect) {
      let opt = opponentSelect.querySelector(
        `option[value="${currentOpponentId}"]`,
      );
      if (opt)
        opt.innerText = `${isLeagueMatch ? "Jogo da Liga" : isCupMatch ? "Jogo da Copa" : "Torneio Continental"}: ${currentOpponent.name}`;
    }
  };
  updateUI();
  loadBadgesLazy();
  loadLeagueLogosLazy();

  // Tema da competição (rodada 2, A9) na barra da partida e na borda do placar;
  // mesmo nome de competição do pré-jogo. Amistoso fica com a paleta do jogo.
  const officialFixture =
    isLeagueMatch || isCupMatch || isContinentalMatch ? describeFixture(leagueData, myTeamId, coachInfo) : null;
  const compTheme = officialFixture ? getCompetitionTheme(officialFixture.competition) : "";
  const simShellEl = document.querySelector?.(".mx-match");
  const simTopHeaderEl = document.querySelector?.(".mx-top");
  if (compTheme) simShellEl?.setAttribute?.("data-comp-theme", compTheme);
  else simShellEl?.removeAttribute?.("data-comp-theme");
  simTopHeaderEl?.classList?.toggle?.("comp-themed", !!compTheme);

  if (opponentSelect) {
    opponentSelect.onchange = async (e) => {
      startBtn.style.display = "none";
      logContainer.innerHTML =
        `<div class='log-entry log-neutral log-status'><span class='log-min'></span><span class='log-icon'>${uiIcon("whistle", 14)}</span><span class='log-text'>Escaneando dados do arquivo JSON...</span></div>`;
      currentOpponent = await loadOpponentData(e.target.value);
      updateUI();
      logContainer.innerHTML =
        `<div class='log-entry log-neutral log-status'><span class='log-min'></span><span class='log-icon'>${uiIcon("whistle", 14)}</span><span class='log-text'>Arquivos do adversário carregados! Aguardando o apito inicial...</span></div>`;
      startBtn.disabled = false;
      startBtn.style.opacity = "1";
      startBtn.style.display = "block";
    };
  }

  logContainer.innerHTML =
    `<div class='log-entry log-neutral log-status'><span class='log-min'></span><span class='log-icon'>${uiIcon("whistle", 14)}</span><span class='log-text'>Equipes perfiladas. Aguardando o apito do árbitro...</span></div>`;
  startBtn.innerText = "Apito Inicial";
  startBtn.disabled = false;
  startBtn.style.opacity = "1";
  startBtn.style.cursor = "pointer";

  let minute = 0;
  let stoppageMinute = 0;
  let firstHalfAdded = 0;
  let secondHalfAdded = 0;
  let isMatchEnded = false;
  const currentMatchMinute = () => minute + stoppageMinute;
  let homeScore = 0;
  let awayScore = 0;
  let isHalfTime = false;
  let homeScorers = [];
  let homeScorersIds = [];
  let awayScorers = [];
  let homeAssists = [];
  let homeAssistsIds = [];
  let awayAssists = [];
  let homeCards = [];
  let awayCards = [];
  // Minuto de cada gol/cartão só para exibir (fora do snapshot do motor).
  const homeGoalMinutes = [];
  const awayGoalMinutes = [];
  // Assistência de cada gol (nome ou ""), na ordem dos gols: só para o pós-jogo.
  const homeGoalAssists = [];
  const awayGoalAssists = [];
  const eventMinute = new WeakMap();
  const stampMinute = (card) => {
    eventMinute.set(card, currentMatchMinute());
    return card;
  };
  // Substituições como evento (A1): só registro, sem sorteio. Dos dois lados.
  const substitutions = [];
  const recordSubstitution = (side, outP, inP) => {
    substitutions.push({
      // Troca do usuário é narrada na hora com o relógio exibido; a do rival segue o lance.
      minute: side === "home" && revealBuffer ? clockMinute + clockStoppage : currentMatchMinute(),
      firstHalf: !secondHalfStarted,
      side,
      outId: outP?.id ?? null,
      outName: outP?.name || "",
      outPos:
        (side === "home" ? homePlayedPos?.[outP?.id] : awayPlayedPos?.[outP?.name]) ||
        outP?.aptitude?.[0] ||
        "",
      inId: inP?.id ?? null,
      inName: inP?.name || "",
    });
  };
  let homeInjuriesList = [];
  let homeFitnessTracker = {};
  let homePlayedIds = new Set(titulares.map((p) => p.id));
  let homeTacklesIds = [];

  // 1. Primeiro pegamos os 11 titulares preservando OVR real e iniciando matchRating 6.0
  const titularesBase = titulares.map((p) => {
    const fit = p.fitness !== undefined ? p.fitness : 100;
    homeFitnessTracker[p.id] = fit;
    const effOvr = Number(p.rating ?? p.ovr) || 75;
    return {
      ...p,
      baseOvr: Number(p.baseOvr ?? p.ovr ?? effOvr),
      form: Number(p.form) || 0,
      ovr: effOvr,
      currentStamina: fit,
      matchRating: 6.0,
    };
  });

  let currentFormation =
    (await Storage.getCurrentFormation()) || coachInfo?.specialty || "4-3-3";
  const hasPranchetaSlots =
    formations &&
    Array.isArray(formations[currentFormation]) &&
    formations[currentFormation].length === 11;
  let homeActivePlayers = startingElevenFor(titularesBase, currentFormation, formations);
  ensureCaptain(homeActivePlayers);

  const slotsDiag = getTacticalPositions(currentFormation, formations);
  const homePlayedPos = {};
  const syncHomePlayedPos = () => {
    const curSlots = getTacticalPositions(currentFormation, formations);
    homeActivePlayers.forEach((p, idx) => {
      if (p && p.id !== undefined && curSlots[idx]?.pos) {
        homePlayedPos[p.id] = curSlots[idx].pos;
      }
    });
  };
  syncHomePlayedPos();
  const compLabel = isLeagueMatch
    ? `Liga R${leagueData?.currentRound || "?"}`
    : isCupMatch
      ? "Copa"
      : isContinentalMatch
        ? "Continental"
        : "Amistoso";
  logInfo("MATCH", `Partida aberta (${compLabel}): ${userTeamName} x ${currentOpponent.name}`, {
    seed: matchSeed,
    formation: currentFormation,
    preservedPrancheta: hasPranchetaSlots,
    startBtnDisabled: Boolean(startBtn?.disabled),
    lineup: homeActivePlayers.map(
      (p, idx) => `${idx}:${slotsDiag[idx]?.pos || "?"}->${p?.name || "?"}[${(p?.aptitude || []).join("/")}]`,
    ),
  });

  const homeBench = eligibleBench(squad).map((p) => {
      const fit = p.fitness !== undefined ? p.fitness : 100;
      homeFitnessTracker[p.id] = fit;
      const effOvr = Number(p.rating ?? p.ovr) || 75;
      return {
        ...p,
        baseOvr: Number(p.baseOvr ?? p.ovr ?? effOvr),
        form: Number(p.form) || 0,
        ovr: effOvr,
        captain: false,
        currentStamina: fit,
        substitutedOut: false,
        matchRating: 6.0,
      };
    });

  const awayActivePlayers = (currentOpponent.squad || []).map((p) => ({
    ...p,
    ovr: Number(p.ovr ?? p.rating) || 75,
    currentStamina: 100,
    matchRating: 6.0,
  }));
  // Posição tática do pré-jogo para o adversário, sem reordenar awayActivePlayers (preserva RNG).
  const awayPlayedPos = {};
  {
    const oppInitFormation = inferFormation(currentOpponent.squad || []);
    const oppInitSlots = getTacticalPositions(oppInitFormation);
    const oppInitXI = smartAssignToSlots(currentOpponent.squad || [], oppInitFormation);
    oppInitXI.forEach((p, idx) => {
      if (p && p.name && oppInitSlots[idx]?.pos) {
        awayPlayedPos[p.name] = oppInitSlots[idx].pos;
      }
    });
  }
  // O rival joga na formação e no estilo dele. A ordem de awayActivePlayers não muda:
  // rivalTactics guarda quem ocupa cada vaga. `coachInfo.rivalTactics: false` volta à regra
  // antiga (sempre 4-4-2 sem estilo), usada só pela impressão digital 424242.
  const rivalTactics =
    coachInfo?.rivalTactics === false
      ? { formation: "4-4-2", order: awayActivePlayers.map((_, i) => i), style: "" }
      : rivalPlan(awayActivePlayers, homeActivePlayers, { rivalAtHome: !isUserHome });
  const rivalLineup = () => rivalTactics.order.map((i) => awayActivePlayers[i]);
  const awayBench = eligibleBench(currentOpponent.fullSquad || []).map((p) => ({
      ...p,
      ovr: Number(p.ovr ?? p.rating) || 75,
      currentStamina: 100,
      matchRating: 6.0,
    }));

  let homeRedCards = 0;
  let awayRedCards = 0;
  let homeSubs = 0;
  let awaySubs = 0;
  let lastAwaySubMinute = -99;

  let isPaused = false;
  let userPaused = false;
  let simSpeed = 1;
  let controlsLocked = false;
  let logFilterMode = "all";

  let selectedOutIdx = -1;
  let selectedInIdx = -1;
  let simInterval;

  const getEventDelayMs = (baseMs) =>
    simOptions.fastDelays ? 0 : Math.max(250, Math.round(baseMs / simSpeed));

  // F3: relógio de apresentação minuto a minuto sobre o motor existente.
  // O motor roda o lance inteiro à frente (minute=b) com saídas de tela
  // retidas em revealBuffer; o relógio caminha a→b e só então revela.
  let clockMinute = 0;
  let clockStoppage = 0;
  let clockTargetB = null;
  let clockTargetStep = null;
  let clockInstant = false;
  let clockRunning = false;
  let clockGeneration = 0;
  let clockGatePromise = null;
  let clockGateResolve = null;
  let revealBuffer = null;
  let pendingAlert = null;
  const clockHistory = [];
  const setClockFromStep = (step) => {
    const cap = secondHalfStarted ? 90 : 45;
    clockMinute = Math.min(cap, step);
    clockStoppage = Math.max(0, step - cap);
  };
  const isBuffering = () => revealBuffer !== null;
  const sleepRaw = (ms) =>
    ms <= 0 ? Promise.resolve() : new Promise((resolve) => setTimeout(resolve, ms));
  const getClockMsPerMinute = () => {
    if (simOptions.clockMsPerMinute) {
      return Math.max(0, Math.round(Number(simOptions.clockMsPerMinute) / (simSpeed || 1)));
    }
    if (simOptions.fastDelays) return 0;
    return SIM_CLOCK_MS_PER_MINUTE[simSpeed] || SIM_CLOCK_MS_PER_MINUTE[1];
  };
  const playSound = (sound) => {
    if (revealBuffer) {
      revealBuffer.sounds.push(sound);
      return;
    }
    playSoundRaw(sound);
  };
  const writeClockMinute = () => {
    if (clockStoppage === 0 && clockHistory.at(-1) !== clockMinute) clockHistory.push(clockMinute);
    renderClock(clockMinute, clockStoppage);
    syncProgressUI();
    renderLiveFlow();
  };
  // Relógio único (placar e faixa do Banco): tempo, minuto e estado de pausa.
  const renderClock = (
    m = revealBuffer ? clockMinute : minute,
    st = revealBuffer ? clockStoppage : stoppageMinute,
  ) => {
    if (!timeEl) return;
    const htBreak =
      isHalfTime &&
      !secondHalfStarted &&
      m === 45 &&
      st >= firstHalfAdded &&
      startBtn?.style?.display !== "none";
    const ended = isMatchEnded && m >= 90 && st >= secondHalfAdded;
    // O motor marca o intervalo antes do relógio chegar a 45+X: período e pausa
    // seguem o que o relógio mostra, não o estado adiantado do motor.
    const period = ended ? "Encerrado" : htBreak ? "Intervalo" : secondHalfStarted ? "2º tempo" : "1º tempo";
    const enginePauseAhead = isHalfTime && !secondHalfStarted;
    const paused = kickedOff && !htBreak && !ended && (userPaused || (isPaused && !enginePauseAhead));
    timeEl.innerText = paused ? `Pausado · ${formatMatchMinute(m, st)}` : `${period} · ${formatMatchMinute(m, st)}`;
    timeEl.classList?.toggle("paused", paused);
    const nowEl = document.getElementById("simTimelineNow");
    if (nowEl) nowEl.textContent = timelineNowText();
  };
  // Saída de tela que precisa esperar o relógio chegar ao fim do lance.
  const onReveal = (fn) => (revealBuffer ? revealBuffer.after.push(fn) : fn());
  const resolveClockGate = () => {
    const resolve = clockGateResolve;
    clockGateResolve = null;
    clockGatePromise = null;
    if (resolve) resolve();
  };
  const waitForClockB = () => {
    if (!revealBuffer || clockInstant) return Promise.resolve();
    if (clockTargetStep !== null && clockMinute + clockStoppage >= clockTargetStep) return Promise.resolve();
    if (!clockGatePromise)
      clockGatePromise = new Promise((resolve) => {
        clockGateResolve = resolve;
      });
    return clockGatePromise;
  };
  const refreshScoreboard = () => {
    if (scoreEl) if (!isBuffering()) scoreEl.innerText = scoreText();
    updateStatsUI();
    renderSubLists();
    updateSubListsStamina();
    syncProgressUI();
  };
  const flushReveal = () => {
    if (!revealBuffer) return;
    const buf = revealBuffer;
    revealBuffer = null;
    for (const entry of buf.logs) pushLogEntry(entry.text, entry.type, entry.minute, entry.meta);
    for (const sound of buf.sounds) playSoundRaw(sound);
    refreshScoreboard();
    writeClockMinute();
    for (const fn of buf.after) fn();
    if (pendingAlert) {
      const pending = pendingAlert;
      pendingAlert = null;
      applyMatchAlertPause(pending.bannerHtml, pending.autoSelectSlotIdx);
    }
  };
  const waitOneClockMinute = async (gen, targetStep) => {
    let elapsed = 0;
    while (elapsed < getClockMsPerMinute()) {
      if (gen !== clockGeneration || !isSimulationActive) return false;
      const cutWalk =
        (isHalfTime && !secondHalfStarted && targetStep === 45 + firstHalfAdded) ||
        (isMatchEnded && targetStep === 90 + secondHalfAdded);
      if (userPaused || (isPaused && !cutWalk)) {
        await sleepRaw(25);
        continue;
      }
      const slice = Math.min(25, getClockMsPerMinute() - elapsed);
      await sleepRaw(slice);
      // Pausa imediata: a fatia em que o usuário pausou não conta.
      if (userPaused) continue;
      elapsed += slice;
    }
    return gen === clockGeneration && isSimulationActive;
  };
  const clockLoop = async (gen) => {
    try {
      while (gen === clockGeneration && isSimulationActive) {
        if (isMatchEnded) break;
        if (isHalfTime && !secondHalfStarted && startBtn?.style?.display !== "none") break;
        if (isPaused) {
          await sleepRaw(25);
          continue;
        }
        revealBuffer = { logs: [], sounds: [], after: [] };
        clockTargetB = null;
        clockTargetStep = null;
        clockGatePromise = null;
        clockGateResolve = null;
        const lancePromise = runMinute();
        lancePromise.catch(() => {});
        if (gen !== clockGeneration || !isSimulationActive) break;
        clockTargetB = minute;
        clockTargetStep = minute + stoppageMinute;
        let curStep = clockMinute + clockStoppage;
        let aborted = false;
        while (curStep < clockTargetStep) {
          const ok = await waitOneClockMinute(gen, clockTargetStep);
          if (!ok || gen !== clockGeneration || !isSimulationActive) {
            aborted = true;
            break;
          }
          curStep += 1;
          setClockFromStep(curStep);
          writeClockMinute();
        }
        if (aborted) {
          revealBuffer = null;
          resolveClockGate();
          break;
        }
        setClockFromStep(clockTargetStep);
        writeClockMinute();
        flushReveal();
        resolveClockGate();
        try {
          await lancePromise;
        } catch (err) {
          logError("MATCH", "Erro no lance da partida", {
            message: err?.message,
            stack: err?.stack,
          });
        }
      }
    } finally {
      if (gen === clockGeneration) clockRunning = false;
    }
  };
  const ensureClockLoop = () => {
    if (clockRunning || clockInstant || !isSimulationActive) return;
    if (startBtn?.style?.display !== "none") return;
    clockRunning = true;
    const gen = ++clockGeneration;
    clockLoop(gen).catch(() => {
      if (gen === clockGeneration) clockRunning = false;
    });
  };
  const scheduleSimInterval = () => {
    ensureClockLoop();
  };
  // Fluxo da partida (A4): desenhado mais abaixo, onde os registros de lance existem.
  let renderFlowChart = () => {};
  const syncProgressUI = () => {
    renderFlowChart();
    const fill = document.getElementById("simProgressFill");
    if (fill) {
      const shownMinute = revealBuffer ? clockMinute : minute;
    const pct = Math.min(100, Math.max(0, (shownMinute / 90) * 100));
      fill.style.width = `${pct.toFixed(1)}%`;
    }
  };
  syncProgressUI();
  if (scoreEl) scoreEl.innerText = "0 x 0";

  const applyLogFilter = () => {
    if (!logContainer) return;
    logContainer.querySelectorAll(".log-entry").forEach((entry) => {
      const hide = logFilterMode === "key" && entry.dataset.key !== "1";
      entry.classList.toggle("sim-log-hidden", hide);
    });
  };

  const simLogFilterBtns = document.querySelectorAll("#simLogFilterBar .sim-log-filter-btn");
  simLogFilterBtns.forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.filter === "all");
    if (!btn.dataset.filter) return;
    btn.onclick = () => {
      logFilterMode = btn.dataset.filter || "all";
      simLogFilterBtns.forEach((b) => b.classList.toggle("active", b === btn));
      applyLogFilter();
    };
  });

  const simSpeedBtns = document.querySelectorAll("#simSpeedControls .sim-speed-btn");
  simSpeedBtns.forEach((btn) => {
    btn.classList.toggle("active", Number(btn.dataset.speed) === 1);
    btn.onclick = () => {
      simSpeed = Number(btn.dataset.speed) || 1;
      simSpeedBtns.forEach((b) =>
        b.classList.toggle("active", Number(b.dataset.speed) === simSpeed),
      );
      if (
        !isPaused &&
        isSimulationActive &&
        startBtn?.style?.display === "none" &&
        !isMatchEnded &&
        !controlsLocked
      ) {
        scheduleSimInterval();
      }
    };
  });

  // Duas telas na partida: Jogo (placar, narração ao lado das estatísticas) e
  // Banco (gestão do treinador). Abrir o Banco pausa o jogo e voltar retoma;
  // se já estava pausado na mão, continua pausado.
  const tabBenchBtn = document.getElementById("simTabBenchBtn");
  const gameViewEl = document.getElementById("simGameView");
  const benchViewEl = document.getElementById("simBenchView");
  let currentMatchView = "game";
  let benchAutoPaused = false;
  const setMatchView = (view) => {
    if (view === "bench" && currentMatchView !== "bench") {
      const running = isSimulationActive && kickedOff && !isPaused && !isMatchEnded && pauseSimBtn?.style?.display !== "none";
      if (running) {
        togglePause();
        benchAutoPaused = true;
      }
    } else if (view === "game" && benchAutoPaused) {
      benchAutoPaused = false;
      if (isPaused && userPaused) togglePause();
    }
    currentMatchView = view;
    simShellEl?.setAttribute?.("data-view", view);
    if (gameViewEl) gameViewEl.style.display = view === "game" ? "" : "none";
    if (benchViewEl) benchViewEl.style.display = view === "bench" ? "" : "none";
  };
  setMatchView("game");
  if (tabBenchBtn) tabBenchBtn.onclick = () => setMatchView("bench");
  const backToGameBtn = document.getElementById("simBackToGameBtn");
  if (backToGameBtn) backToGameBtn.onclick = () => setMatchView("game");
  const benchPlayBtn = document.getElementById("simBenchPlayBtn");
  if (benchPlayBtn) benchPlayBtn.onclick = () => setMatchView("game");

  // Cartão na tela do jogo (intervalo e alertas): informa, nunca abre o Banco sozinho.
  const matchCardEl = document.getElementById("simMatchCard");
  const showMatchCard = (title, bodyHtml) => {
    if (!matchCardEl) return;
    matchCardEl.innerHTML = `<div class="sim-match-card-body"><span class="sim-match-card-title">${title}</span>${bodyHtml}</div><button type="button" data-open-bench="1">Abrir Banco</button>`;
    matchCardEl.style.display = "flex";
    matchCardEl.onclick = (e) => {
      if (e.target?.dataset?.openBench) setMatchView("bench");
    };
  };
  const hideMatchCard = () => {
    if (!matchCardEl) return;
    matchCardEl.style.display = "none";
    matchCardEl.innerHTML = "";
  };
  hideMatchCard();

  // Antes do apito, mexer na escalação é ajuste livre: não conta troca,
  // não marca substituído e quem sai pode voltar.
  let kickedOff = false;
  let secondHalfStarted = false;
  let swapTargetIdx = -1;
  // Trocas confirmadas durante um lance (escanteio, VAR, cartão) entram na fila e
  // valem quando o lance termina, como na vida real. kind "swap": a/b trocam de
  // lugar; kind "sub": sai a, entra b. Guarda os jogadores, não os índices.
  const pendingChanges = [];
  const pendingIds = () => new Set(pendingChanges.flatMap((c) => [c.a.id, c.b.id]));
  const subsUsed = () => homeSubs + pendingChanges.filter((c) => c.kind === "sub").length;
  const tacticsWarningEl = document.getElementById("simTacticsWarning");
  let formationNote = "";
  const refreshTacticsWarning = () => {
    if (!tacticsWarningEl) return;
    const notes = [...tacticsConflicts(currentPlaystyle, userTactics), formationNote].filter(Boolean);
    tacticsWarningEl.style.display = notes.length ? "block" : "none";
    tacticsWarningEl.innerHTML = notes.map((n) => `${uiIcon("alert", 13)} ${escapeHtml(n)}`).join("<br>");
  };
  refreshTacticsWarning();

  // Memória por formação: trocar e voltar devolve cada jogador à posição de antes.
  const formationMemo = {};
  // Lugar escolhido ao arrastar no mini-campo, por vaga da formação ({ left, top } em %).
  // Só desenho/tática do usuário: o motor não lê, então não há sorteio novo.
  let miniPitchSpots = {};
  let miniPitchDrag = null;
  let miniPitchSuppressClick = false;
  const lineupKey = () => homeActivePlayers.map((p) => p?.id).slice().sort().join(",");
  const simFormationSelect = document.getElementById("simFormationSelect");
  if (simFormationSelect) {
    // Táticas salvas na Prancheta entram como opção, como no seletor dela (syncSaveUIState).
    new Set([...Object.keys(formations || {}), currentFormation]).forEach((name) => {
      if (name && ![...(simFormationSelect.options || [])].some((o) => o.value === name)) {
        const opt = document.createElement("option");
        opt.value = opt.innerText = name;
        simFormationSelect.appendChild(opt);
      }
    });
    simFormationSelect.value = currentFormation;
    simFormationSelect.onchange = (e) => {
      const prevFormation = currentFormation;
      const prevSlots = getTacticalPositions(prevFormation, formations);
      const prevPosById = new Map(homeActivePlayers.map((p, i) => [p?.id, prevSlots[i]?.pos]));
      formationMemo[prevFormation] = { key: lineupKey(), ids: homeActivePlayers.map((p) => p?.id) };
      currentFormation = e.target.value;
      miniPitchSpots = {};
      const memo = formationMemo[currentFormation];
      if (memo && memo.key === lineupKey()) {
        const byId = new Map(homeActivePlayers.map((p) => [p?.id, p]));
        homeActivePlayers = memo.ids.map((id) => byId.get(id));
        formationNote = "";
      } else {
        homeActivePlayers = smartAssignToSlots(homeActivePlayers, currentFormation, formations);
        const newSlots = getTacticalPositions(currentFormation, formations);
        const moved = homeActivePlayers
          .map((p, i) => (p && !p.isExpelled && prevPosById.get(p.id) !== newSlots[i]?.pos
            ? `${p.name} ${prevPosById.get(p.id) || "?"}→${newSlots[i]?.pos || "?"}`
            : ""))
          .filter(Boolean);
        formationNote = moved.length
          ? `Remanejamento no ${currentFormation}: ${moved.join(", ")}. Voltar ao ${prevFormation} devolve as posições.`
          : "";
      }
      selectedOutIdx = -1;
      swapTargetIdx = -1;
      syncHomePlayedPos();
      tacticalNote(`${uiIcon("clipboard", 13)} Formação: <strong>${currentFormation}</strong>.`);
      refreshTacticsWarning();
      renderSubLists(true);
    };
  }

  // Poder da Prancheta no Banco (A2). Nada aqui roda sem toque do usuário, então a
  // partida sem toques segue idêntica; nenhuma ação gasta substituição.
  const pitchToolsLocked = () => {
    const locked = controlsLocked || isMatchEnded;
    if (locked && subPreviewEl) {
      subPreviewEl.classList.remove("ready");
      subPreviewEl.innerHTML = isMatchEnded
        ? "Partida encerrada: a escalação não muda mais."
        : "Lance em andamento: espere ele terminar para mexer na escalação.";
    }
    return locked;
  };
  const arrangeBtn = document.getElementById("simArrangeBtn");
  if (arrangeBtn) {
    arrangeBtn.onclick = () => {
      miniPitchSpots = {};
      tacticalNote(`${uiIcon("clipboard", 13)} Campinho arrumado no <strong>${escapeHtml(currentFormation)}</strong>.`);
      renderSubLists(true);
    };
  }
  const autoPickBtn = document.getElementById("simAutoPickBtn");
  if (autoPickBtn) {
    autoPickBtn.onclick = () => {
      if (pitchToolsLocked()) return;
      const slots = getTacticalPositions(currentFormation, formations);
      const before = new Map(homeActivePlayers.map((p, i) => [p?.id, slots[i]?.pos]));
      // Só os 11 em campo trocam de vaga entre si; trocar jogador continua sendo substituição.
      homeActivePlayers = smartAssignToSlots(homeActivePlayers, currentFormation, formations);
      miniPitchSpots = {};
      formationNote = "";
      syncHomePlayedPos();
      clearSelection();
      const moved = homeActivePlayers
        .map((p, i) => (p && !p.isExpelled && before.get(p.id) !== slots[i]?.pos ? `${p.name} ${before.get(p.id) || "?"}→${slots[i]?.pos || "?"}` : ""))
        .filter(Boolean);
      tacticalNote(moved.length
        ? `${uiIcon("clipboard", 13)} Auto-escalar no ${escapeHtml(currentFormation)} (sem gastar substituição): ${escapeHtml(moved.join(", "))}.`
        : `${uiIcon("clipboard", 13)} Auto-escalar: os 11 já estão nas melhores vagas do ${escapeHtml(currentFormation)}.`);
      refreshTacticsWarning();
      renderSubLists(true);
    };
  }
  // Salvar tática grava a tática do clube no formato da Prancheta, mas só ao fechar a
  // partida: o motor lê `formations` e a escalação a cada lance, então mexer nelas agora
  // mudaria o jogo em curso.
  let pendingTactic = null;
  const applyPendingTactic = () => {
    if (!pendingTactic) return;
    const { name, slots, ids } = pendingTactic;
    pendingTactic = null;
    formations[name] = slots;
    const byId = new Map(squad.map((p) => [p?.id, p]));
    const lineup = ids.map((id) => byId.get(id)).filter(Boolean);
    if (lineup.length === 11) {
      const rest = squad.filter((p) => !ids.includes(p?.id));
      lineup.forEach((p) => {
        p.status = "titular";
      });
      rest.forEach((p) => {
        if (p && p.status === "titular") p.status = "reserva";
      });
      squad.splice(0, squad.length, ...lineup, ...rest);
    }
    // A Prancheta lê o seletor dela: sincroniza já, sem esperar recarregar o jogo.
    const boardSelect = document.getElementById("formationSelect");
    if (boardSelect) {
      addTacticOption(boardSelect, name);
      boardSelect.value = name;
    }
    Promise.resolve()
      .then(() => saveTacticsToLocal())
      .then(() => Storage.setCurrentFormation(name))
      .then(() => saveToLocal())
      .catch((err) => logError?.("Falha ao gravar a tática salva no Banco", err));
  };
  const saveTacticBtn = document.getElementById("simSaveTacticBtn");
  if (saveTacticBtn) {
    saveTacticBtn.onclick = async () => {
      if (pitchToolsLocked()) return;
      const refuse = (msg) => {
        if (subPreviewEl) {
          subPreviewEl.classList.remove("ready");
          subPreviewEl.innerHTML = msg;
        }
        tacticalNote(`${uiIcon("alert", 13)} ${msg}`);
      };
      const ids = homeActivePlayers.filter((p) => p && !p.isExpelled).map((p) => p.id);
      if (ids.length !== 11) {
        refuse("Tática não salva: com expulsão não há 11 em campo. Salve na Prancheta depois da partida.");
        return;
      }
      // Mesmo formato da Prancheta: 11 vagas {t, l}, já com os arrastes do campinho.
      const base = Array.isArray(formations[currentFormation]) && formations[currentFormation].length === 11
        ? formations[currentFormation].map((slot) => ({ ...slot }))
        : getTacticalPositions(currentFormation, formations).map((s) => ({ t: s.y, l: s.x }));
      Object.entries(miniPitchSpots).forEach(([idx, spot]) => {
        const slot = base[Number(idx)];
        if (!slot || !spot) return;
        slot.t = Math.round((12 + ((spot.left - 11) * 76) / 78) * 10) / 10;
        slot.l = Math.round((5 + ((88 - spot.top) * 87) / 76) * 10) / 10;
      });
      const keepers = base.filter((slot) => getEfootballPosition(Number(slot.t), Number(slot.l)) === "GOL").length;
      if (keepers !== 1) {
        refuse(`Tática não salva: o ${escapeHtml(currentFormation)} precisa de exatamente um goleiro (tem ${keepers}). Use Arrumar e tente de novo.`);
        return;
      }
      const ok = await showCustomModal(
        `Salvar o ${escapeHtml(currentFormation)} e os 11 em campo como tática do clube? Grava ao fim desta partida, vale para as próximas e abre igual na Prancheta.`,
        "confirm",
        "btn-primary",
      );
      if (!ok) return;
      pendingTactic = { name: currentFormation, slots: base, ids };
      tacticalNote(`${uiIcon("save", 13)} Tática do clube: <strong>${escapeHtml(currentFormation)}</strong> com os 11 em campo. Grava ao fim da partida e a Prancheta abre igual.`);
    };
  }

  // Arrastar um reserva sobre um titular (no campinho ou na lista) prepara a troca
  // e deixa o Confirmar troca pronto; a troca em si segue as regras de sempre.
  let benchDragIdx = -1;
  const clearDropMarks = () => {
    document.querySelectorAll?.(".sim-drop-target").forEach((el) => el.classList.remove("sim-drop-target"));
  };
  const dropBenchOnSlot = (inIdx, outIdx) => {
    const inP = homeBench[inIdx];
    const outP = homeActivePlayers[outIdx];
    if (!inP || inP.substitutedOut || !outP || outP.isExpelled) return false;
    if (isMatchEnded || (kickedOff && subsUsed() >= 5) || pendingIds().has(inP.id) || pendingIds().has(outP.id)) return false;
    selectedInIdx = inIdx;
    selectedOutIdx = outIdx;
    swapTargetIdx = -1;
    renderSubLists(true);
    checkSubButton();
    return true;
  };
  const wireDropTarget = (el) => {
    if (!el) return;
    el.ondragover = (e) => {
      if (benchDragIdx < 0) return;
      const node = e.target?.closest?.(".sub-list-item");
      if (!node || node.classList?.contains("expelled-player") || node.classList?.contains("sim-mini-leaving")) return;
      e.preventDefault?.();
      if (!node.classList.contains("sim-drop-target")) {
        clearDropMarks();
        node.classList.add("sim-drop-target");
      }
    };
    el.ondragleave = (e) => {
      if (!el.contains?.(e.relatedTarget)) clearDropMarks();
    };
    el.ondrop = (e) => {
      const node = e.target?.closest?.(".sub-list-item");
      const inIdx = benchDragIdx;
      benchDragIdx = -1;
      clearDropMarks();
      if (!node || inIdx < 0) return;
      e.preventDefault?.();
      dropBenchOnSlot(inIdx, Number(node.dataset.idx));
    };
  };

  const subPreviewEl = document.getElementById("simSubPreview");
  if (subPreviewEl) {
    subPreviewEl.onclick = (e) => {
      const capBtn =
        e.target?.closest?.("[data-make-captain]") ||
        (e.target?.dataset?.makeCaptain ? e.target : null);
      if (!capBtn || isMatchEnded) return;
      const chosen = homeActivePlayers[selectedOutIdx];
      if (!chosen || chosen.isExpelled) return;
      homeActivePlayers.forEach((p) => {
        if (p) p.captain = false;
      });
      chosen.captain = true;
      tacticalNote(`<span class="pc-captain" title="Capitão">C</span> Braçadeira com ${escapeHtml(chosen.name)}.`);
      selectedOutIdx = -1;
      renderSubLists(true);
    };
  }

  // Cartões SAI / ENTRA da maquete: só leitura do que já está escolhido.
  const swapOutEl = document.getElementById("simSwapOut");
  const swapInEl = document.getElementById("simSwapIn");
  const swapCardHtml = (label, p, pos, metaHtml, emptyText) => {
    if (!p) return `<b class="mx-sw-lbl">${label}</b><span class="mx-sw-empty">${emptyText}</span>`;
    const ovr = Math.round(Number(p.ovr ?? p.rating) || 75);
    const cap = p.captain ? `<span class="pc-captain" title="Capitão">C</span>` : "";
    return `<b class="mx-sw-lbl">${label}</b><div class="mx-sw-who">${renderPosPill(pos || "?")}<span class="mx-sw-name">${escapeHtml(p.name)}</span>${cap}${renderOvrBadge(ovr, 0, "mx-ovr")}</div><div class="mx-sw-meta">${metaHtml}</div>`;
  };
  const renderSwapCards = (outP, inP, swapP, slots) => {
    if (!swapOutEl && !swapInEl) return;
    const fitHtml = (p) => {
      const fit = Math.floor(p.currentStamina ?? 100);
      return `Energia <b style="color: ${getStaminaColor(fit)}">${fit}%</b>`;
    };
    let outMeta = "";
    if (outP) {
      const card = homeCards.find((c) => c.id === outP.id);
      const cardMin = card ? eventMinute.get(card) : null;
      outMeta = [
        fitHtml(outP),
        `Nota <b>${fmtNote(Number(outP.matchRating) || 6)}</b>`,
        card ? `<span class="mx-yc${card.type === "red" ? " red" : ""}"></span>${Number.isFinite(cardMin) ? ` ${cardMin}'` : ""}` : "",
      ].filter(Boolean).join(" ");
    }
    const other = swapP || inP;
    const inMeta = other
      ? [fitHtml(other), ...bestSpecificSkills(other).map((a) => `${escapeHtml(a.label)} <b>${a.val}</b>`)].join(" ")
      : "";
    const inPos = swapP ? slots[selectedOutIdx]?.pos : inP?.aptitude?.[0];
    if (swapOutEl) swapOutEl.innerHTML = swapCardHtml("Sai", outP, slots[selectedOutIdx]?.pos, outMeta, "Toque num titular no campo");
    if (swapInEl) swapInEl.innerHTML = swapCardHtml(swapP ? "Troca de lugar" : "Entra", other, inPos, inMeta, "Toque num reserva");
  };

  const updateSubPreview = () => {
    const preview = subPreviewEl;
    if (!preview) return;
    const outP = selectedOutIdx !== -1 ? homeActivePlayers[selectedOutIdx] : null;
    const inP = selectedInIdx !== -1 ? homeBench[selectedInIdx] : null;
    const swapP = swapTargetIdx !== -1 ? homeActivePlayers[swapTargetIdx] : null;
    const slots = getTacticalPositions(currentFormation, formations);
    renderSwapCards(outP, inP, swapP, slots);
    const noCaptain = !homeActivePlayers.some((p) => p && !p.isExpelled && p.captain);
    const captainHint = noCaptain
      ? `<br><span class="sim-warn">Sem capitão em campo: toque num titular e em “Passar a braçadeira”.</span>`
      : "";
    if (outP && swapP) {
      preview.classList.add("ready");
      const a = describePositionMove(outP, slots[swapTargetIdx]?.pos);
      const b = describePositionMove(swapP, slots[selectedOutIdx]?.pos);
      const line = (m) => (m.outOfPosition ? `<span class="sim-warn">${uiIcon("alert", 12)} ${escapeHtml(m.text)}</span>` : escapeHtml(m.text));
      preview.innerHTML = `<strong>Troca de posição</strong> (não conta substituição):<br>${line(a)}<br>${line(b)}`;
      return;
    }
    if (!kickedOff && outP && inP) {
      preview.classList.add("ready");
      const slotPos = slots[selectedOutIdx]?.pos;
      const move = describePositionMove(inP, slotPos);
      preview.innerHTML = `<strong>Ajuste antes do apito</strong> (não conta substituição): sai <strong>${escapeHtml(outP.name)}</strong>, entra <strong>${escapeHtml(inP.name)}</strong> no ${escapeHtml(slotPos || "?")}.<br>${move.outOfPosition ? `<span class="sim-warn">${uiIcon("alert", 12)} ${escapeHtml(move.text)}</span>` : escapeHtml(move.text)}${outP.captain ? `<br><span class="sim-warn">${escapeHtml(outP.name)} é o capitão: escolha o novo depois da troca.</span>` : ""}`;
      return;
    }
    if (homeSubs >= 5 && kickedOff) {
      preview.classList.remove("ready");
      preview.innerHTML = `Limite máximo de <strong>5 substituições</strong> atingido nesta partida.${captainHint}`;
      return;
    }
    if (outP && inP) {
      // Os cartões SAI/ENTRA já mostram quem, posição, OVR e energia: aqui só o
      // que eles não mostram (setor trocado, improviso, braçadeira).
      const slotPos = slots[selectedOutIdx]?.pos;
      const effect = describeSubstitutionEffect(outP, inP, slotPos);
      const warns = effect.lines.filter((line) => /^(Setor trocado|Lado trocado)|improvisado/.test(line));
      const notes = [
        ...warns.map((line) => `<span class="sim-warn">${uiIcon("alert", 12)} ${escapeHtml(line)}</span>`),
        outP.captain ? `<span class="sim-warn">${escapeHtml(outP.name)} é o capitão: a braçadeira não passa sozinha, escolha o novo depois da troca.</span>` : "",
      ].filter(Boolean);
      preview.classList.toggle("ready", notes.length > 0);
      preview.innerHTML = notes.join("<br>");
    } else if (outP) {
      preview.classList.remove("ready");
      const capBtn = outP.captain
        ? ""
        : ` <button type="button" class="sim-sub-cancel" data-make-captain="1">Passar a braçadeira</button>`;
      // Painel do jogador tocado (A2): dois fortes e posição ocupada contra a natural.
      const slotPos = slots[selectedOutIdx]?.pos || "?";
      const natural = outP.aptitude?.[0] || "?";
      const move = describePositionMove(outP, slotPos);
      const fortes = bestSpecificSkills(outP).map((a) => `${a.label} ${a.val}`).join(" · ");
      // Nome, posição e energia já estão no cartão SAI: aqui só o que ele não mostra.
      const lines = [
        fortes ? `Fortes: ${escapeHtml(fortes)}` : "",
        move.outOfPosition
          ? `<span class="sim-warn">${uiIcon("alert", 12)} Ocupa ${escapeHtml(slotPos)}, natural ${escapeHtml(natural)}: fora de posição, OVR ${move.ovr} → ~${move.estOvr}</span>`
          : "",
        "Escolha um reserva (ou arraste um sobre ele) ou outro titular para trocar de posição.",
      ].filter(Boolean);
      preview.innerHTML = `${lines.join("<br>")}${capBtn}`;
    } else if (inP) {
      preview.classList.remove("ready");
      preview.innerHTML = `Reserva escolhido: <strong>${escapeHtml(inP.name)}</strong> (${escapeHtml(inP.aptitude?.[0] || "?")}). Toque no titular que vai sair.`;
    } else {
      preview.classList.remove("ready");
      preview.innerHTML = `${kickedOff ? "Toque em 1 titular e 1 reserva para trocar (mesmo ao vivo)." : "Antes do apito, trocas e ajustes de escalação são livres."}${captainHint}`;
    }
  };

  const cancelSelBtn = document.getElementById("cancelSubSelBtn");
  const clearSelection = () => {
    selectedOutIdx = -1;
    selectedInIdx = -1;
    swapTargetIdx = -1;
  };
  if (cancelSelBtn) {
    cancelSelBtn.onclick = () => {
      clearSelection();
      renderSubLists(true);
    };
  }

  const checkSubButton = () => {
    if (confirmSubBtn) {
      const hasAvailableSubs = homeBench.some((p) => !p.substitutedOut);
      const canSub = selectedOutIdx !== -1 && selectedInIdx !== -1 && hasAvailableSubs && (!kickedOff || subsUsed() < 5);
      const canSwap = selectedOutIdx !== -1 && swapTargetIdx !== -1;
      const enabled = !isMatchEnded && (canSub || canSwap);
      confirmSubBtn.disabled = !enabled;
      confirmSubBtn.style.opacity = enabled ? "1" : "0.5";
      confirmSubBtn.innerText = canSwap ? "Confirmar troca de posição" : "Confirmar troca";
    }
    if (cancelSelBtn) {
      cancelSelBtn.disabled = selectedOutIdx === -1 && selectedInIdx === -1 && swapTargetIdx === -1;
    }
    updateSubPreview();
  };

  if (subOutList) {
    subOutList.onclick = (e) => {
      const item = e.target.closest(".sub-list-item");
      if (!item) return;
      const slotIdx = parseInt(item.dataset.idx, 10);
      if (Number.isNaN(slotIdx)) return;
      const preview = subPreviewEl;
      // Expulso no lance do cartão ainda aparece, mas já não pode ser escolhido.
      if (item.classList.contains("sim-mini-leaving")) return;
      if (item.classList.contains("expelled-player")) {
        const slotPos = getTacticalPositions(currentFormation, formations)[slotIdx]?.pos || "?";
        if (
          selectedOutIdx !== -1 &&
          homeActivePlayers[selectedOutIdx] &&
          !homeActivePlayers[selectedOutIdx].isExpelled &&
          selectedInIdx === -1
        ) {
          const movedPlayer = homeActivePlayers[selectedOutIdx];
          homeActivePlayers[selectedOutIdx] = homeActivePlayers[slotIdx];
          homeActivePlayers[slotIdx] = movedPlayer;
          clearSelection();
          tacticalNote(`${uiIcon("clipboard", 13)} ${escapeHtml(movedPlayer.name)} cobre a vaga de ${escapeHtml(slotPos)}.`);
          renderSubLists(true);
          checkSubButton();
        } else if (preview) {
          preview.classList.add("ready");
          preview.innerHTML =
            selectedInIdx !== -1
              ? `${uiIcon("card-red", 12)} Posição vaga (<strong>${escapeHtml(slotPos)}</strong>): toque primeiro em 1 jogador ativo que vai sair; o reserva assumirá a vaga aberta se for compatível.`
              : `${uiIcon("card-red", 12)} Vaga aberta em <strong>${escapeHtml(slotPos)}</strong>. Toque em 1 jogador ativo e depois aqui para cobrir a posição, ou selecione 1 titular + 1 reserva.`;
        }
        return;
      }
      const tapped = homeActivePlayers[slotIdx];
      if (tapped && pendingIds().has(tapped.id)) {
        if (preview) preview.innerHTML = `<strong>${escapeHtml(tapped.name)}</strong> já tem troca marcada: vale quando o lance terminar.`;
        return;
      }
      if (selectedOutIdx === -1) {
        selectedOutIdx = slotIdx;
      } else if (selectedOutIdx === slotIdx) {
        clearSelection();
      } else if (selectedInIdx !== -1) {
        selectedOutIdx = slotIdx;
      } else {
        // Segundo titular: só destaca e mostra o aviso; aplica no Confirmar.
        swapTargetIdx = swapTargetIdx === slotIdx ? -1 : slotIdx;
      }
      renderSubLists(true);
      checkSubButton();
    };
  }

  if (subInList) {
    subInList.onclick = (e) => {
      const item = e.target.closest(".sub-list-item");
      if (!item) return;
      const clickedIdx = parseInt(item.dataset.idx, 10);
      if (item.classList.contains("disabled-sub")) {
        const gone = homeBench[clickedIdx];
        if (subPreviewEl && gone) {
          subPreviewEl.classList.remove("ready");
          subPreviewEl.innerHTML = `<strong>${escapeHtml(gone.name)}</strong> já foi substituído nesta partida: pela regra, quem sai não volta a jogar.`;
        }
        return;
      }
      const hasAvailableSubs = homeBench.some((p) => !p.substitutedOut);
      if (pendingIds().has(homeBench[clickedIdx]?.id)) {
        if (subPreviewEl) subPreviewEl.innerHTML = `<strong>${escapeHtml(homeBench[clickedIdx].name)}</strong> já tem troca marcada: entra quando o lance terminar.`;
        return;
      }
      if (!isMatchEnded && (!kickedOff || subsUsed() < 5) && hasAvailableSubs) {
        selectedInIdx = selectedInIdx === clickedIdx ? -1 : clickedIdx;
        swapTargetIdx = -1;
        renderSubLists(true);
      }
    };
  }

  if (subInList) {
    subInList.ondragstart = (e) => {
      const item = e.target?.closest?.(".sub-list-item");
      if (!item || item.classList.contains("disabled-sub")) {
        e.preventDefault?.();
        return;
      }
      benchDragIdx = Number(item.dataset.idx);
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", String(benchDragIdx));
      }
    };
    subInList.ondragend = () => {
      benchDragIdx = -1;
      clearDropMarks();
    };
  }
  wireDropTarget(subOutList);

  // Teclado: Enter/Espaço no cartão focado age como clique (reatribuído a cada partida).
  for (const list of [subOutList, subInList]) {
    if (!list) continue;
    list.onkeydown = (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault?.();
      list.onclick?.(e);
    };
  }

  // Campinho do Banco (A1): nota ao vivo e símbolos de gol, cartão e troca.
  // Só lê o que o motor já guardou; nada aqui consome sorteio.
  const redCardMinute = (id) => {
    const card = homeCards.find((c) => c.id === id && c.type === "red");
    return card ? eventMinute.get(card) : undefined;
  };
  const fmtNote = (v) => (Number(v) || 6).toFixed(1).replace(".", ",");
  const miniEnergyHtml = (p) => {
    const fit = Math.max(0, Math.min(100, Math.floor(p.currentStamina ?? 100)));
    return `<span class="mx-en" title="Energia ${fit}%"><i style="width: ${fit}%; background: ${getStaminaColor(fit)};"></i></span>`;
  };
  const miniNoteHtml = (p, slotIdx) => {
    const v = Number(p.matchRating) || 6;
    return `<span class="sim-mini-note" data-note-idx="${slotIdx}" style="background: ${getMatchNoteColor(v)};" title="Nota ao vivo: ${fmtNote(v)}">${fmtNote(v)}</span>`;
  };
  // Ícones desenhados (SVG) para dar para ler no campinho: bola de futebol, cartão
  // com contorno e seta verde de entrada. Cores só dos tokens do tema.
  const SYM_SVG = {
    goal: `<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7.2" fill="var(--text)" stroke="var(--bg)" stroke-width="1.3"/><path d="M8 5.1l2.8 2-1.1 3.3H6.3L5.2 7.1z" fill="var(--bg)"/><path d="M8 5.1V1.4M10.8 7.1l3.5-1.2M9.7 10.4l2.2 3M6.3 10.4l-2.2 3M5.2 7.1L1.7 5.9" stroke="var(--bg)" stroke-width="1.1" fill="none"/></svg>`,
    yellow: `<svg viewBox="0 0 12 16" aria-hidden="true"><rect x="1.2" y="1" width="9.6" height="14" rx="1.6" fill="var(--warning)" stroke="var(--bg)" stroke-width="1.2" transform="rotate(8 6 8)"/></svg>`,
    red: `<svg viewBox="0 0 12 16" aria-hidden="true"><rect x="1.2" y="1" width="9.6" height="14" rx="1.6" fill="var(--danger)" stroke="var(--bg)" stroke-width="1.2" transform="rotate(8 6 8)"/></svg>`,
    sub: `<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7.2" fill="var(--accent)" stroke="var(--bg)" stroke-width="1.3"/><path d="M8 12V4.6M4.8 7.6L8 4.4l3.2 3.2" stroke="var(--bg)" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  };
  const miniSymbolsHtml = (p, slotIdx) => {
    if (!p) return "";
    const syms = [];
    // Gols do mesmo jogador viram uma bola só, com o número ao lado.
    const goalMinutes = homeScorersIds
      .map((id, i) => (id === p.id ? homeGoalMinutes[i] : null))
      .filter((m, i) => homeScorersIds[i] === p.id);
    if (goalMinutes.length) {
      syms.push({
        minute: goalMinutes[0],
        cls: "goal",
        count: goalMinutes.length,
        label: `${goalMinutes.length > 1 ? "Gols" : "Gol"} ${goalMinutes.map((m) => (m != null ? `${m}'` : "")).filter(Boolean).join(", ")}`.trim(),
      });
    }
    homeCards.forEach((c) => {
      if (c.id !== p.id) return;
      const m = eventMinute.get(c);
      const label = c.type === "red" ? "Cartão vermelho" : "Cartão amarelo";
      syms.push({ minute: m, cls: c.type === "red" ? "red" : "yellow", label: `${label} ${m != null ? `${m}'` : ""}`.trim() });
    });
    // Quem saiu deixou o campo: a seta fica na vaga, no jogador que entrou.
    substitutions.forEach((sub) => {
      if (sub.side === "home" && sub.inId === p.id) {
        syms.push({ minute: sub.minute, cls: "sub", label: `Saiu ${sub.outName}, entrou ${sub.inName} ${sub.minute}'` });
      }
    });
    syms.sort((a, b) => (a.minute ?? 0) - (b.minute ?? 0));
    const shown = syms.slice(0, 3).map((sym) => {
      const count = sym.count > 1 ? `<span class="sim-sym-count">${sym.count}</span>` : "";
      const dataCount = sym.cls === "goal" ? ` data-count="${sym.count}"` : "";
      return `<span class="sim-sym sim-sym-${sym.cls}" title="${escapeHtml(sym.label)}" aria-label="${escapeHtml(sym.label)}"${dataCount}>${SYM_SVG[sym.cls]}${count}</span>`;
    });
    if (syms.length > 3) {
      const rest = syms.slice(3).map((sym) => sym.label).join(", ");
      shown.push(`<span class="sim-sym-more" title="${escapeHtml(rest)}">×${syms.length - 3}</span>`);
    }
    return shown.join("");
  };
  const updateMiniPitchLive = () => {
    const pitchEl = document.getElementById("simMiniPitch");
    if (!pitchEl?.querySelector) return;
    homeActivePlayers.forEach((p, i) => {
      if (!p || p.isExpelled) return;
      const badge = pitchEl.querySelector(`.sim-mini-note[data-note-idx="${i}"]`);
      if (badge) {
        const v = Number(p.matchRating) || 6;
        const txt = fmtNote(v);
        if (badge.textContent !== txt) {
          badge.textContent = txt;
          badge.title = `Nota ao vivo: ${txt}`;
          badge.style.background = getMatchNoteColor(v);
        }
      }
      const symEl = pitchEl.querySelector(`.sim-mini-symbols[data-sym-idx="${i}"]`);
      if (symEl) {
        const html = miniSymbolsHtml(p, i);
        if (symEl.innerHTML !== html) symEl.innerHTML = html;
      }
    });
  };

  // Só exibição: nós do campinho que se encostam (ex.: ZE logo abaixo do VOL no
  // 4-2-3-1 em 1366) são afastados na vertical, medindo o tamanho real do nó.
  // Vaga arrastada pelo usuário fica onde ele pôs; formação e motor não mudam.
  const relaxMiniPitch = (pitch) => {
    const W = pitch?.clientWidth;
    const H = pitch?.clientHeight;
    if (!W || !H || typeof pitch.querySelectorAll !== "function") return;
    // Caixa do que aparece (círculo, selo, símbolos, nome), relativa ao centro do nó;
    // a caixa do nó em si é mais larga que o desenho.
    const nodes = [...pitch.querySelectorAll(".sim-mini-node")].map((el) => {
      if (el.dataset.baseTop == null) el.dataset.baseTop = el.style.top;
      el.style.top = el.dataset.baseTop;
      const r = el.getBoundingClientRect?.();
      const parts = [...el.querySelectorAll(".sim-mini-circle, .sim-mini-note, .sim-mini-symbols, .sim-mini-name")]
        .map((c) => c.getBoundingClientRect?.())
        .filter((c) => c && c.width && c.height);
      if (!r || !r.height || !parts.length) return null;
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      return {
        el,
        fixed: miniPitchSpots[Number(el.dataset.idx)] != null,
        x: (parseFloat(el.style.left) / 100) * W,
        // Parte sempre da posição desenhada, para poder refazer ao mudar de tamanho.
        y: (parseFloat(el.dataset.baseTop ?? el.style.top) / 100) * H,
        l: Math.min(...parts.map((c) => c.left)) - cx,
        rr: Math.max(...parts.map((c) => c.right)) - cx,
        t: Math.min(...parts.map((c) => c.top)) - cy,
        b: Math.max(...parts.map((c) => c.bottom)) - cy,
        half: r.height / 2,
      };
    });
    if (!nodes.length || nodes.some((n) => !n)) return;
    const GAP = 2;
    for (let pass = 0; pass < 16; pass++) {
      let moved = false;
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          // a fica em cima, b embaixo.
          let [a, b] = nodes[i].y <= nodes[j].y ? [nodes[i], nodes[j]] : [nodes[j], nodes[i]];
          if (a.x + a.rr <= b.x + b.l || b.x + b.rr <= a.x + a.l) continue;
          const need = a.y + a.b + GAP - (b.y + b.t);
          if (need <= 0.5 || (a.fixed && b.fixed)) continue;
          const shareA = a.fixed ? 0 : b.fixed ? 1 : 0.5;
          a.y -= need * shareA;
          b.y += need * (1 - shareA);
          [a, b].forEach((n) => {
            n.y = Math.max(-n.t, Math.min(H - n.b, n.y));
          });
          moved = true;
        }
      }
      if (!moved) break;
    }
    nodes.forEach((n) => {
      if (!n.fixed) n.el.style.top = `${((n.y / H) * 100).toFixed(1)}%`;
    });
  };

  const renderSubLists = (force = false) => {
    if (isBuffering() && !force) return;
    if (!subInList && !subOutList) return;

    const activePosBtn = document.querySelector("#simBenchPosFilters .filter-btn.active");
    const activeSortBtn = document.querySelector("#simBenchSortFilters .sort-btn.active");
    
    const posFilter = activePosBtn ? activePosBtn.dataset.pos : "";
    const sortBy = activeSortBtn ? activeSortBtn.dataset.sort : "pos";

    let filteredBench = homeBench.map((p, originalIdx) => ({ ...p, originalIdx }));

    // Filtrar
    if (posFilter) {
      filteredBench = filteredBench.filter(p => {
        const primaryPos = p.aptitude?.[0] || "";
        if (posFilter === "GL") return ["GL", "GOL"].includes(primaryPos);
        if (posFilter === "DEF") return ["ZE", "ZD", "LE", "LD"].includes(primaryPos);
        if (posFilter === "MEI") return ["VOL", "MC", "MEI", "MD", "ME"].includes(primaryPos);
        if (posFilter === "ATA") return ["PE", "PD", "SA", "CA"].includes(primaryPos);
        return primaryPos === posFilter;
      });
    }

    // Ordenar
    filteredBench.sort((a, b) => {
      if (a.substitutedOut !== b.substitutedOut) return a.substitutedOut ? 1 : -1;

      if (sortBy === "rating")
        return (Number(b.ovr ?? b.rating) || 0) - (Number(a.ovr ?? a.rating) || 0);
      if (sortBy === "fitness") return (b.currentStamina || 0) - (a.currentStamina || 0);
      if (sortBy === "pos")
        return (
          displayPositionIndex(a.aptitude?.[0]) - displayPositionIndex(b.aptitude?.[0]) ||
          (Number(b.ovr ?? b.rating) || 0) - (Number(a.ovr ?? a.rating) || 0)
        );
      return 0;
    });

    if (selectedInIdx !== -1 && homeBench[selectedInIdx]?.substitutedOut) selectedInIdx = -1;

    // Mesmo cartão compacto (uma linha) para titular e reserva: posição, nome
    // inteiro (quebra linha, marcadores fora do nome), 2 melhores habilidades, OVR e energia.
    const playerRowHtml = ({ idx, p, pos, selected, classes = "", style = "", tag = "", markers = "", title = "", energyLabel = "ENERGIA" }) => {
      const fit = Math.floor(p.currentStamina ?? 100);
      const realOvr = Number(p.ovr ?? p.rating) || 75;
      const safeName = escapeHtml(p.name);
      const attrs = bestSpecificSkills(p)
        .map((a) => `<span class="sim-sub-attr" title="${escapeHtml(a.label)} ${a.val}"><span>${escapeHtml(a.label)}</span> <b>${a.val}</b></span>`)
        .join("");
      return `<div class="sub-list-item ${selected ? "selected" : ""} ${classes}" data-idx="${idx}" tabindex="0" role="button" aria-pressed="${selected ? "true" : "false"}"${style ? ` style="${style}"` : ""} title="${title || safeName}">
          <div class="sim-sub-row">
              ${renderPosPill(pos || "?")}
              <span class="sub-name">${safeName}${tag ? ` <span class="sim-sub-tag">${tag}</span>` : ""}</span>
              <span class="sim-sub-attrs">${attrs}</span>
              <div class="sim-sub-row-meta">${markers}<span class="sim-sub-ovr-label">OVR</span>${renderOvrBadge(realOvr, 0, "mx-ovr")}</div>
              <div class="sim-sub-energy" title="${energyLabel} ${fit}%" aria-label="${energyLabel} ${fit}%">${renderStaminaBar(fit, true)}</div>
          </div>
      </div>`;
    };
    const pending = pendingIds();
    const benchRowHtml = (p, outsideFilter = false) => {
      const isSubbedOut = p.substitutedOut;
      const isPending = pending.has(p.id);
      return playerRowHtml({
        idx: p.originalIdx,
        p,
        pos: p.aptitude?.[0],
        selected: p.originalIdx === selectedInIdx,
        classes: isSubbedOut ? "disabled-sub" : isPending ? "sim-pending" : "",
        style: isSubbedOut ? "opacity: 0.45; cursor: not-allowed;" : "",
        tag: [isSubbedOut ? "substituído" : "", isPending ? "entra após o lance" : "", outsideFilter ? "fora do filtro" : ""].filter(Boolean).join(" · "),
        energyLabel: isSubbedOut ? "ENERGIA AO SAIR" : homePlayedIds.has(p.id) ? "ENERGIA" : "RESERVA · ENERGIA",
        title: isSubbedOut ? `${escapeHtml(p.name)} já foi substituído e não pode voltar` : "",
      });
    };

    // Reserva sendo arrastado: o banco não se redesenha no meio do arraste (o item
    // arrastado sumiria e o índice ficaria velho); redesenho forçado cancela o arraste.
    if (benchDragIdx >= 0 && force) benchDragIdx = -1;
    if (subInList && benchDragIdx < 0) {
      let benchHtml = "";
      if (selectedInIdx !== -1 && !filteredBench.some((p) => p.originalIdx === selectedInIdx)) {
        benchHtml += benchRowHtml(
          { ...homeBench[selectedInIdx], originalIdx: selectedInIdx },
          true,
        );
      }
      benchHtml += filteredBench.map((p) => benchRowHtml(p)).join("");
      if (filteredBench.length === 0) {
        const filterLabel =
          { GL: "GL", DEF: "defesa", MEI: "meio", ATA: "ataque" }[posFilter] || "esta posição";
        benchHtml += `<div class="sub-list-empty">Nenhum reserva em ${filterLabel}.</div>`;
      }
      subInList.innerHTML = benchHtml;
      subInList.querySelectorAll?.(".sub-list-item:not(.disabled-sub)").forEach((el) => el.setAttribute("draggable", "true"));
    }

    if (subOutList) {
      const tacticalPos = getTacticalPositions(currentFormation, formations);
      // Lista na ordem de exibição (GOL primeiro, CA por último) numa cópia;
      // data-idx continua sendo o índice do slot no array que o motor percorre.
      const slots = homeActivePlayers.map((p, slotIdx) => ({ p, slotIdx, slot: tacticalPos[slotIdx] || { pos: "MC" } }));
      subOutList.innerHTML = sortByDisplayPosition(slots, (s) => s.slot.pos)
        .map(({ p, slotIdx, slot }) => {
          if (!p) return "";
          if (p.isExpelled) {
            return `<div class="sub-list-item expelled-player" data-idx="${slotIdx}" title="Posição vaga (${escapeHtml(slot.pos)})">${renderPosPill(slot.pos, true)}<span class="sub-name">${uiIcon("card-red", 12)} VAGA ABERTA</span></div>`;
          }
          const markers = [
            p.captain ? `<span class="pc-captain" title="Capitão">C</span>` : "",
            homeCards.some((c) => c.id === p.id && c.type === "yellow") ? `<span title="Amarelado">${uiIcon("card-yellow", 12)}</span>` : "",
            homeInjuriesList.some((inj) => inj.id === p.id) ? `<span title="Lesionado">${uiIcon("medical", 12)}</span>` : "",
          ].join("");
          return playerRowHtml({
            idx: slotIdx,
            p,
            pos: slot.pos,
            selected: slotIdx === selectedOutIdx,
            classes: slotIdx === swapTargetIdx ? "swap-target" : "",
            markers,
          });
        })
        .join("");
    }

    // Mini-campo: mesmos slots, classes e clique dos cards de titulares.
    const miniPitch = document.getElementById("simMiniPitch");
    if (miniPitch) {
      const tacticalPos = getTacticalPositions(currentFormation, formations);
      miniPitch.innerHTML = homeActivePlayers
        .map((p, slotIdx) => {
          if (!p) return "";
          const slot = tacticalPos[slotIdx] || { x: 50, y: 50, pos: "MC" };
          // x = profundidade (gol embaixo), y = largura; margens para o cartão não sair do campo.
          // Vaga arrastada pelo usuário vale no lugar do desenho da formação.
          const spot = miniPitchSpots[slotIdx];
          const left = spot?.left ?? 11 + ((Math.max(12, Math.min(88, Number(slot.y) || 50)) - 12) / 76) * 78;
          const top = spot?.top ?? 88 - ((Math.max(5, Math.min(92, Number(slot.x) || 50)) - 5) / 87) * 76;
          // Expulso fica a 40% no lance do cartão e vira vaga no lance seguinte.
          const justExpelled = p.isExpelled && redCardMinute(p.id) === minute;
          const vacant = p.isExpelled && !justExpelled;
          const state = (vacant
            ? ["expelled-player"]
            : [justExpelled && "sim-mini-leaving", slotIdx === selectedOutIdx && "selected", slotIdx === swapTargetIdx && "swap-target", pending.has(p.id) && "sim-pending"]
          ).filter(Boolean).join(" ");
          const shortName = vacant ? "VAGA" : String(p.name).split(" ").slice(-1)[0];
          const note = vacant ? "" : miniNoteHtml(p, slotIdx);
          const capMark = !vacant && p.captain ? `<span class="sim-mini-cap" title="Capitão">C</span>` : "";
          return `<div class="sub-list-item sim-mini-node${state ? ` ${state}` : ""}" data-idx="${slotIdx}" tabindex="0" role="button" aria-pressed="${slotIdx === selectedOutIdx}" title="${escapeHtml(vacant ? `Posição vaga (${slot.pos})` : `${p.name} · ${slot.pos}${pending.has(p.id) ? " · troca após o lance" : ""}`)}" style="left: ${left.toFixed(1)}%; top: ${top.toFixed(1)}%;"><span class="sim-mini-circle">${capMark}${escapeHtml(slot.pos)}<span class="sim-mini-symbols" data-sym-idx="${slotIdx}">${miniSymbolsHtml(p, slotIdx)}</span></span><span class="mx-nm"><span class="sim-mini-name">${escapeHtml(shortName)}</span>${note}</span>${vacant ? "" : miniEnergyHtml(p)}</div>`;
        })
        .join("");
      relaxMiniPitch(miniPitch);
      // Desenhado com a aba Banco escondida (tamanho 0) ou com a janela mudando de
      // tamanho: refaz o afastamento quando o campinho ganha o tamanho de verdade.
      if (!miniPitch._relaxObserver && typeof ResizeObserver === "function") {
        miniPitch._relaxObserver = new ResizeObserver(() => relaxMiniPitch(miniPitch));
        miniPitch._relaxObserver.observe(miniPitch);
      }
      if (arrangeBtn) arrangeBtn.title = `Volta todos às posições do ${currentFormation}`;
      // Arrastar move o jogador para qualquer lugar; toque sem arrastar segue
      // sendo o clique dos cards (seleção para troca e troca de posição).
      const spotFrom = (e) => {
        const r = miniPitch.getBoundingClientRect?.() || { left: 0, top: 0, width: 100, height: 100 };
        const pct = (v, start, size, lo, hi) => Math.round(Math.max(lo, Math.min(hi, ((v - start) / (size || 1)) * 100)) * 10) / 10;
        return { left: pct(e.clientX, r.left, r.width, 11, 89), top: pct(e.clientY, r.top, r.height, 12, 88) };
      };
      miniPitch.onpointerdown = (e) => {
        miniPitchSuppressClick = false;
        const node = e.target?.closest?.(".sub-list-item");
        if (!node || node.classList?.contains("expelled-player")) return;
        // Não captura o ponteiro antes de mover: senão o navegador redireciona o
        // click/pointerup para #simMiniPitch e impede selecionar titulares.
        miniPitchDrag = { idx: Number(node.dataset.idx), pointerId: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
      };
      miniPitch.onpointermove = (e) => {
        if (!miniPitchDrag) return;
        if (!miniPitchDrag.moved) {
          if (Math.hypot(e.clientX - miniPitchDrag.x, e.clientY - miniPitchDrag.y) < 6) return;
          miniPitchDrag.moved = true;
          if (miniPitchDrag.pointerId != null) miniPitch.setPointerCapture?.(miniPitchDrag.pointerId);
        }
        const spot = spotFrom(e);
        const node = miniPitch.querySelector?.(`.sub-list-item[data-idx="${miniPitchDrag.idx}"]`);
        if (node?.style) {
          node.style.left = `${spot.left}%`;
          node.style.top = `${spot.top}%`;
        }
      };
      miniPitch.onpointerup = (e) => {
        const drag = miniPitchDrag;
        miniPitchDrag = null;
        if (!drag?.moved) return;
        if (drag.pointerId != null) miniPitch.releasePointerCapture?.(drag.pointerId);
        miniPitchSpots[drag.idx] = spotFrom(e);
        miniPitchSuppressClick = true;
        renderSubLists(true);
      };
      miniPitch.onpointercancel = () => {
        const drag = miniPitchDrag;
        miniPitchDrag = null;
        if (drag?.moved && drag.pointerId != null) miniPitch.releasePointerCapture?.(drag.pointerId);
        renderSubLists(true);
      };
      miniPitch.onclick = (e) => {
        if (miniPitchSuppressClick) {
          miniPitchSuppressClick = false;
          return;
        }
        subOutList?.onclick?.(e);
      };
      miniPitch.onkeydown = (e) => subOutList?.onkeydown?.(e);
      wireDropTarget(miniPitch);
    }

    if (document.getElementById("simSubsLeft")) {
      document.getElementById("simSubsLeft").innerText = homeSubs;
    }
    const benchTabHint = document.getElementById("simTabBenchSubs");
    if (benchTabHint) benchTabHint.innerText = `${homeSubs}/5 trocas`;

    checkSubButton();
  };

  const populateSubSelects = (force = false) => {
    // Sempre reatribui handlers para não vazar closure de partidas anteriores
    const posBtns = document.querySelectorAll("#simBenchPosFilters .filter-btn");
    posBtns.forEach((btn) => {
      btn.onclick = () => {
        posBtns.forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        renderSubLists(true);
      };
    });

    const sortBtns = document.querySelectorAll("#simBenchSortFilters .sort-btn");
    sortBtns.forEach((btn) => {
      btn.onclick = () => {
        sortBtns.forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        renderSubLists(true);
      };
    });

    renderSubLists(force);
  };
  populateSubSelects();

    const fmtXG = (v) => v.toFixed(2).replace(".", ",");
    // Linha de estatística: número, rótulo, número e a barra dividida embaixo, com o
    // mandante real à esquerda (valores já na ordem do mando). Seu time em verde, o
    // adversário em prata; com 0 dos dois lados fica só o trilho.
    const [statLeftSide, statRightSide] = byVenue("user", "opp");
    const renderStatRow = (id, label, leftVal, rightVal, { pct = false, fmt = String } = {}) => {
      const container = document.getElementById(id);
      if (!container) return;
      const total = leftVal + rightVal;
      const leftPct = total > 0 ? (leftVal / total) * 100 : 0;
      const bar = total > 0
        ? `<span class="sim-stat-seg ${statLeftSide}" style="width: ${leftPct.toFixed(1)}%;"></span><span class="sim-stat-seg ${statRightSide}" style="width: ${(100 - leftPct).toFixed(1)}%;"></span>`
        : "";
      // Quem leva a melhor fica em destaque; em faltas, impedimentos e cartões, menos é melhor.
      const lowGood = id === "statFouls" || id === "statOffsides" || id === "statCards";
      const [winL, winR] = lowGood ? [leftVal < rightVal, rightVal < leftVal] : [leftVal > rightVal, rightVal > leftVal];
      container.className = "mx-st";
      container.innerHTML = `<span class="mx-v${winL ? " w" : ""}"><span class="sim-stat-num">${fmt(leftVal)}${pct ? "%" : ""}</span></span><span class="mx-l"><span class="sim-stat-label">${label}</span><span class="sim-stat-bar${total > 0 ? "" : " empty"}">${bar}</span></span><span class="mx-v${winR ? " w" : ""}"><span class="sim-stat-num">${fmt(rightVal)}${pct ? "%" : ""}</span></span>`;
    };
    const setElText = (id, text) => {
      const el = document.getElementById(id);
      if (el) el.innerText = text;
    };
    // Posse e passes vivos: durante a caminhada do relógio interpolam entre o
    // último lance revelado e o lance em curso, sem antecipar evento.
    let flowShown = { minute: 0, poss: 50, hp: 0, ap: 0 };
    const renderFlowStats = (poss, hp, ap) => {
      renderStatRow("statPossession", "Posse de bola", ...byVenue(poss, 100 - poss), { pct: true });
      renderStatRow("statPasses", "Passes", ...byVenue(hp, ap));
    };
    const renderLiveFlow = () => {
      if (!revealBuffer || clockTargetStep === null || clockTargetStep <= flowShown.minute) return;
      const t = Math.min(1, Math.max(0, (clockMinute + clockStoppage - flowShown.minute) / (clockTargetStep - flowShown.minute)));
      const lerp = (a, b) => Math.round(a + (b - a) * t);
      renderFlowStats(lerp(flowShown.poss, homePossession), lerp(flowShown.hp, homePasses), lerp(flowShown.ap, awayPasses));
    };

    // Linha do tempo do Jogo: desenhada mais abaixo, onde o estado do intervalo existe.
    let renderTimeline = () => {};
  let postMatchEvents = () => ({});
    const updateStatsUI = () => {
      if (isBuffering()) return;
      flowShown = { minute: currentMatchMinute(), poss: homePossession, hp: homePasses, ap: awayPasses };
      // Autores dos gols sob o placar; cartões ficam na linha do tempo.
      const fmtScoreMin = (m, first) => (first && m > 45 ? `45+${m - 45}'` : !first && m > 90 ? `90+${m - 90}'` : `${m}'`);
      const formatScorers = (names, goalMinutes, countKey) => {
        const byName = new Map();
        names.forEach((n, i) => {
          const m = goalMinutes[i] ?? 0;
          const inFirst = !isHalfTime ? true : firstHalfCounts ? i < firstHalfCounts[countKey] : m <= 45;
          byName.set(n, [...(byName.get(n) || []), fmtScoreMin(m, inFirst)]);
        });
        return [...byName.entries()]
          .map(([n, labels]) => `<span class="sim-scorer-item">${escapeHtml(n)} ${labels.join(", ")}</span>`)
          .join(" · ");
      };
      const [leftScorers, rightScorers] = byVenue(
        formatScorers(homeScorers, homeGoalMinutes, "hg"),
        formatScorers(awayScorers, awayGoalMinutes, "ag"),
      );
      const ballEl = document.getElementById("simScorersBall");
      if (ballEl) ballEl.innerHTML = homeScorers.length + awayScorers.length ? uiIcon("ball", 14) : "";
      renderTimeline();
      if (homeScorersDiv) homeScorersDiv.innerHTML = leftScorers;
      if (awayScorersDiv) awayScorersDiv.innerHTML = rightScorers;

      renderFlowStats(homePossession, homePasses, awayPasses);
      renderStatRow("statShots", "Finalizações", ...byVenue(homeShots, awayShots));
      renderStatRow("statShotsOnTarget", "No alvo", ...byVenue(homeShotsOnTarget, awayShotsOnTarget));
      renderStatRow("statXG", '<span class="keep-case">xG</span>', ...byVenue(homeXG, awayXG), { fmt: fmtXG });
      renderStatRow("statTackles", "Desarmes", ...byVenue(homeTackles, awayTackles));
      renderStatRow("statSaves", "Defesas", ...byVenue(homeSaves, awaySaves));
      renderStatRow("statFouls", "Faltas", ...byVenue(homeFouls, awayFouls));
      renderStatRow("statCorners", "Escanteios", ...byVenue(homeCorners, awayCorners));
      renderStatRow("statOffsides", "Impedimentos", ...byVenue(homeOffsides, awayOffsides));
      renderStatRow("statCards", "Cartões", ...byVenue(homeCards.length, awayCards.length));

    };

  const togglePause = () => {
    if (!isSimulationActive || isMatchEnded) return;
    if (isPaused) {
      isPaused = false;
      userPaused = false;
      renderClock();
      if (pauseSimBtn) {
        pauseSimBtn.disabled = false;
        pauseSimBtn.style.opacity = "1";
        pauseSimBtn.style.cursor = "pointer";
        setIconLabel(pauseSimBtn, "pause", "Pausar");
        pauseSimBtn.style.background = "var(--warning)";
        pauseSimBtn.style.color = "#000";
      }

      renderSubLists(true);
      checkSubButton();
      const waitingHalfTimeRestart =
        isHalfTime && !secondHalfStarted && startBtn?.style?.display !== "none";
      if (!waitingHalfTimeRestart) hideMatchCard();
      if (!controlsLocked && !waitingHalfTimeRestart) {
        scheduleSimInterval();
      }
    } else {
      isPaused = true;
      userPaused = true;
      renderClock();
      clearInterval(simInterval);
      if (pauseSimBtn) {
        pauseSimBtn.disabled = false;
        pauseSimBtn.style.opacity = "1";
        pauseSimBtn.style.cursor = "pointer";
        setIconLabel(pauseSimBtn, "play", "Retomar");
        pauseSimBtn.style.background = "var(--accent)";
        pauseSimBtn.style.color = "#000";
      }
      renderSubLists(true);
      checkSubButton();
    }
  };

  pauseSimBtn.onclick = togglePause;
  spaceHandler = () => {
    if (!isSimulationActive || currentMatchView !== "game" || pauseSimBtn.style.display === "none") return false;
    togglePause();
    return true;
  };

  const applyMatchAlertPause = (bannerHtml, autoSelectSlotIdx = -1) => {
    if (!isSimulationActive || isMatchEnded || startBtn?.style?.display !== "none") return;
    isPaused = true;
    clearInterval(simInterval);
    if (pauseSimBtn) {
      setIconLabel(pauseSimBtn, "play", "Retomar");
      pauseSimBtn.style.background = "var(--accent)";
      pauseSimBtn.style.color = "#000";
    }
    if (bannerHtml) showMatchCard("Jogo pausado", bannerHtml);
    if (
      autoSelectSlotIdx >= 0 &&
      homeActivePlayers[autoSelectSlotIdx] &&
      !homeActivePlayers[autoSelectSlotIdx].isExpelled
    ) {
      selectedOutIdx = autoSelectSlotIdx;
    }
    renderSubLists(true);
    checkSubButton();
    const preview = document.getElementById("simSubPreview");
    if (preview && bannerHtml) {
      preview.classList.add("ready");
      preview.innerHTML = bannerHtml;
    }
  };

  const triggerMatchAlertPause = (bannerHtml, autoSelectSlotIdx = -1) => {
    if (isBuffering()) {
      pendingAlert = { bannerHtml, autoSelectSlotIdx };
      return;
    }
    applyMatchAlertPause(bannerHtml, autoSelectSlotIdx);
  };

  const updateSubListsStamina = () => {
    if (isBuffering()) return;
    updateMiniPitchLive();
    if (!subOutList) return;
    homeActivePlayers.forEach((p, i) => {
      const outItem = subOutList.querySelector(`.sub-list-item[data-idx="${i}"]`);
      if (outItem) {
        const fit = Math.floor(p.currentStamina);
        const fitColor =
          fit > 70
            ? "var(--accent)"
            : fit > 40
              ? "var(--warning)"
              : "var(--danger)";
        const fill = outItem.querySelector(".pc-stamina-fill");
        const text = outItem.querySelector(".pc-stamina-pct");
        if (fill) {
          fill.style.width = `${fit}%`;
          fill.style.background = fitColor;
        }
        if (text) {
          text.innerText = `${fit}%`;
          text.style.color = fitColor;
        }
      }
    });
  };

  const handleAISubstitutions = () => {
    if (minute < 55 || minute >= 90 || isMatchEnded || awaySubs >= 5 || awayBench.length === 0) return;

    const outfieldActive = awayActivePlayers
      .map((p, idx) => ({ p, idx }))
      .filter(({ p }) => p && !p.isExpelled && !isGoalkeeper(p));

    // Prioridade 1: lesão ou desgaste físico relevante.
    let target = outfieldActive.find(
      ({ p }) => p.isInjured || (p.currentStamina ?? 100) < 74,
    );

    // Prioridade 2: janelas táticas por placar e minuto.
    if (!target && minute - lastAwaySubMinute >= 5) {
      const oppDiff = awayScore - homeScore;
      const windows =
        oppDiff < 0
          ? [58, 66, 73, 80, 85]
          : oppDiff === 0
            ? [62, 72, 80, 86]
            : [65, 75, 83];
      const targetSubs = windows.filter((m) => minute >= m).length;
      if (awaySubs < targetSubs) {
        const candidates = outfieldActive
          .filter(({ p }) => !p.enteredAsSub)
          .sort(
            (a, b) =>
              (a.p.currentStamina ?? 100) - (b.p.currentStamina ?? 100) ||
              (a.p.ovr ?? 75) - (b.p.ovr ?? 75),
          );
        target = candidates[0] || null;
      }
    }
    if (!target) return;

    const outPlayer = target.p;
    const outPos = awayPlayedPos[outPlayer.name] || outPlayer.aptitude?.[0] || "MC";
    const outLine = positionLine(outPos);
    const sameRoleCandidates = awayBench
      .map((p, idx) => ({ p, idx }))
      .filter(({ p }) => p && !isGoalkeeper(p) && p.aptitude?.includes(outPos))
      .sort((a, b) => (b.p.ovr ?? 75) - (a.p.ovr ?? 75));
    const sameLineCandidates = awayBench
      .map((p, idx) => ({ p, idx }))
      .filter(({ p }) => p && !isGoalkeeper(p) && positionLine(p.aptitude?.[0] || "MC") === outLine)
      .sort((a, b) => (b.p.ovr ?? 75) - (a.p.ovr ?? 75));
    const fallbackCandidates = awayBench
      .map((p, idx) => ({ p, idx }))
      .filter(({ p }) => p && !isGoalkeeper(p))
      .sort((a, b) => (b.p.ovr ?? 75) - (a.p.ovr ?? 75));

    const chosen = sameRoleCandidates[0] || sameLineCandidates[0] || fallbackCandidates[0];
    if (chosen) {
      const inPlayer = awayBench.splice(chosen.idx, 1)[0];
      inPlayer.enteredAsSub = true;
      awayPlayedPos[inPlayer.name] = outPos;
      awayActivePlayers.splice(target.idx, 1, inPlayer);
      awaySubs++;
      lastAwaySubMinute = minute;
      recordSubstitution("away", outPlayer, inPlayer);
      addLog(
        `🔄 ${say("oppSub", { out: escapeHtml(outPlayer.name), in: escapeHtml(inPlayer.name) }, matchRng)}`,
        "log-neutral",
      );
    }
  };

  // Aplica a troca de lugar entre dois titulares (já validada).
  const applySwap = (a, b) => {
    if (isMatchEnded) return false;
    const ia = homeActivePlayers.indexOf(a);
    const ib = homeActivePlayers.indexOf(b);
    if (ia < 0 || ib < 0 || a.isExpelled || b.isExpelled) return false;
    const slots = getTacticalPositions(currentFormation, formations);
    homeActivePlayers[ia] = b;
    homeActivePlayers[ib] = a;
    syncHomePlayedPos();
    tacticalNote(`${uiIcon("clipboard", 13)} ${escapeHtml(a.name)} vai para ${escapeHtml(slots[ib]?.pos || "?")} e ${escapeHtml(b.name)} para ${escapeHtml(slots[ia]?.pos || "?")}.`);
    return true;
  };

  // Aplica a substituição ao vivo (já validada): sai outPlayer, entra inPlayer.
  const applySub = (outPlayer, inPlayer) => {
    if (isMatchEnded) return false;
    const outIdx = homeActivePlayers.indexOf(outPlayer);
    const inIdx = homeBench.indexOf(inPlayer);
    if (outIdx < 0 || inIdx < 0 || outPlayer.isExpelled || inPlayer.substitutedOut || homeSubs >= 5) return false;
    const captainNote = outPlayer.captain ? ` ${escapeHtml(outPlayer.name)} era o capitão: escolha o novo no Banco.` : "";
    homeBench.splice(inIdx, 1);
    outPlayer.captain = false;
    outPlayer.substitutedOut = true;
    outPlayer.ratingFrozen = true;
    outPlayer.matchRating = Math.max(
      3.0,
      Math.min(10.0, Math.round((outPlayer.matchRating || 6.0) * 10) / 10),
    );
    inPlayer.captain = false;
    inPlayer.ratingFrozen = false;
    inPlayer.enteredAtMinute = currentMatchMinute();
    inPlayer.awayScoreAtEntry = awayScore;
    homeBench.push(outPlayer);

    inPlayer.matchRating = 6.0;

    // Se houver uma vaga aberta por expulsão compatível (especialmente GOL expulso),
    // o reserva entra direto nessa vaga e a vaga expulsa desloca-se para o lugar de quem saiu.
    const tacticalPos = getTacticalPositions(currentFormation, formations);
    let targetExpIdx = -1;
    if (isGoalkeeper(inPlayer)) {
      targetExpIdx = homeActivePlayers.findIndex(
        (px, idx) => px && px.isExpelled && ["GOL", "GL"].includes(tacticalPos[idx]?.pos),
      );
    } else if (!inPlayer.aptitude?.includes(tacticalPos[outIdx]?.pos)) {
      targetExpIdx = homeActivePlayers.findIndex(
        (px, idx) => px && px.isExpelled && inPlayer.aptitude?.includes(tacticalPos[idx]?.pos),
      );
    }

    if (targetExpIdx !== -1) {
      const vacatedToken = homeActivePlayers[targetExpIdx];
      homeActivePlayers[targetExpIdx] = inPlayer;
      homeActivePlayers[outIdx] = vacatedToken;
      addLog(
        `🔄 Sai ${escapeHtml(outPlayer.name)}, entra ${escapeHtml(inPlayer.name)} na vaga de ${escapeHtml(tacticalPos[targetExpIdx]?.pos || "GOL")}.${captainNote}`,
        "log-neutral",
        { immediate: true },
      );
    } else {
      homeActivePlayers.splice(outIdx, 1, inPlayer);
      addLog(
        `🔄 Sai ${escapeHtml(outPlayer.name)}, entra ${escapeHtml(inPlayer.name)}.${captainNote}`,
        "log-neutral",
        { immediate: true },
      );
    }

    homeFitnessTracker[outPlayer.id] = outPlayer.currentStamina;
    homeFitnessTracker[inPlayer.id] = inPlayer.currentStamina;
    homePlayedIds.add(inPlayer.id);
    syncHomePlayedPos();
    homeSubs++;
    recordSubstitution("home", outPlayer, inPlayer);
    renderFlowChart();
    return true;
  };

  // Fim do lance: aplica a fila na ordem. Quem foi expulso no lance cancela a troca.
  const flushPendingChanges = () => {
    if (!pendingChanges.length) return;
    const queue = pendingChanges.splice(0);
    if (!isSimulationActive || isMatchEnded) {
      tacticalNote(`${uiIcon("clock", 13)} Partida encerrada antes do fim do lance: as trocas marcadas não entraram.`);
    } else {
      queue.forEach((c) => {
        const ok = c.kind === "swap" ? applySwap(c.a, c.b) : applySub(c.a, c.b);
        if (!ok) tacticalNote(`${uiIcon("clock", 13)} Troca cancelada: ${escapeHtml(c.a.name)} ${c.a.isExpelled ? "foi expulso no lance" : "já não está em campo"}.`);
      });
    }
    populateSubSelects(true);
  };

  if (confirmSubBtn) {
    confirmSubBtn.onclick = () => {
      if (isMatchEnded) return;
      // Lance em andamento: a troca fica marcada e vale quando ele terminar.
      const queueIt = (change, note) => {
        pendingChanges.push(change);
        tacticalNote(`${uiIcon("clock", 13)} ${note}: entra quando o lance terminar.`);
        clearSelection();
        populateSubSelects(true);
      };
      if (selectedOutIdx !== -1 && swapTargetIdx !== -1) {
        const a = homeActivePlayers[selectedOutIdx];
        const b = homeActivePlayers[swapTargetIdx];
        if (!a || !b || a.isExpelled || b.isExpelled) return;
        if (kickedOff && controlsLocked) {
          queueIt({ kind: "swap", a, b }, `Troca de posição marcada (${escapeHtml(a.name)} ↔ ${escapeHtml(b.name)})`);
          return;
        }
        applySwap(a, b);
        clearSelection();
        renderSubLists(true);
        return;
      }
      if (kickedOff && subsUsed() >= 5) return;
      const outIdx = selectedOutIdx;
      const inIdx = selectedInIdx;
      if (outIdx !== -1 && inIdx !== -1) {
        const outPlayer = homeActivePlayers[outIdx];
        const inPlayer = homeBench[inIdx];
        if (!outPlayer || outPlayer.isExpelled || !inPlayer || inPlayer.substitutedOut) return;

        // Validação Tática sobre a escalação já com as trocas marcadas (apenas
        // jogadores ativos, considerando desfalques já sofridos por expulsão).
        const projected = [...homeActivePlayers];
        pendingChanges.forEach((c) => {
          const ia = projected.indexOf(c.a);
          if (c.kind === "sub") {
            if (ia >= 0) projected[ia] = c.b;
          } else {
            const ib = projected.indexOf(c.b);
            if (ia >= 0 && ib >= 0) [projected[ia], projected[ib]] = [c.b, c.a];
          }
        });
        const activeBefore = projected.filter((p) => p && !p.isExpelled);
        const currentGks = activeBefore.filter((p) => isGoalkeeper(p)).length;
        const currentDefs = activeBefore.filter((p) =>
          ["ZE", "ZD", "LE", "LD"].some((pos) => p.aptitude?.includes(pos)),
        ).length;

        const previewActive = [...projected];
        previewActive.splice(previewActive.indexOf(outPlayer), 1, inPlayer);
        const activePreview = previewActive.filter((p) => p && !p.isExpelled);

        const gks = activePreview.filter((p) => isGoalkeeper(p)).length;
        const defenders = activePreview.filter((p) =>
          ["ZE", "ZD", "LE", "LD"].some((pos) => p.aptitude?.includes(pos)),
        ).length;
        const hasBenchGk = homeBench.some((p) => p && !p.substitutedOut && !pendingIds().has(p.id) && isGoalkeeper(p));
        const restoringMissingGk = currentGks === 0 && isGoalkeeper(inPlayer);

        if (gks < 1 && (currentGks > 0 || hasBenchGk)) {
          showCustomModal(
            currentGks === 0
              ? "<strong>GOLEIRO AUSENTE:</strong> Seu goleiro foi expulso e você tem um goleiro no banco. Selecione o goleiro reserva para repor a meta!"
              : "<strong>REGRA TÁTICA:</strong> Você não pode retirar seu único goleiro sem colocar outro no lugar!",
            "alert",
            "btn-danger",
          );
          return;
        }
        const minDefendersRequired = Math.min(3, currentDefs);
        if (!restoringMissingGk && defenders < minDefendersRequired) {
          showCustomModal(
            "<strong>ESTRUTURA INVÁLIDA:</strong> A equipe precisa manter no mínimo 3 defensores (Zagueiros ou Laterais) para garantir a integridade da linha defensiva!",
            "alert",
            "btn-danger",
          );
          return;
        }

        if (!kickedOff) {
          // Ajuste de escalação antes do apito: não consome troca nem queima quem sai.
          const captainNote = outPlayer.captain ? ` ${escapeHtml(outPlayer.name)} era o capitão: escolha o novo no Banco.` : "";
          homeBench.splice(inIdx, 1);
          outPlayer.captain = false;
          inPlayer.captain = false;
          homeBench.push(outPlayer);
          homeActivePlayers.splice(outIdx, 1, inPlayer);
          delete homePlayedPos[outPlayer.id];
          syncHomePlayedPos();
          homePlayedIds.delete(outPlayer.id);
          homePlayedIds.add(inPlayer.id);
          tacticalNote(`${uiIcon("clipboard", 13)} Escalação: ${escapeHtml(inPlayer.name)} no lugar de ${escapeHtml(outPlayer.name)} (antes do apito, não conta troca).${captainNote}`);
          clearSelection();
          populateSubSelects(true);
          return;
        }
        if (controlsLocked) {
          queueIt({ kind: "sub", a: outPlayer, b: inPlayer }, `Substituição marcada: sai ${escapeHtml(outPlayer.name)}, entra ${escapeHtml(inPlayer.name)}`);
          return;
        }
        applySub(outPlayer, inPlayer);
        clearSelection();
        populateSubSelects(true);
        const hasAvailableSubs = homeBench.some((p) => !p.substitutedOut);
        if (homeSubs >= 5 || !hasAvailableSubs) {
          confirmSubBtn.disabled = true;
          confirmSubBtn.style.opacity = "0.5";
        }
      }
    };
  }

  // Minuto exibido: o relógio interno avança 2-4 min por lance e só é
  // limitado depois dos eventos do lance. Sem isto, um gol aparecia como 91'
  // ANTES do apito final de 90' (e 46'/47' antes do intervalo de 45').
  // Exibe como acréscimo (90+1', 45+2') sem alterar o minuto interno, para
  // não mudar resultados de partidas com a mesma semente.
  const formatMatchMinute = (m, st = 0) => {
    if (st > 0) return `${m}+${st}'`;
    if (!isHalfTime && m > 45) return `45+${m - 45}'`;
    if (m > 90) return `90+${m - 90}'`;
    return `${m}'`;
  };
  const logEntries = [];
  const lanceRegisters = [];
  // Fluxo da partida, estilo SofaScore: área contínua com um ponto por minuto, valor de
  // flowForRegisters (função pura sobre os registros, sem alterá-los), mandante para
  // cima e visitante para baixo. Só os lances já revelados entram; o resto fica apagado.
  const FLOW_MIN_VALUE = 0.05;
  // Último minuto já revelado: com um lance no buffer, nada dele entra no gráfico.
  let flowRevealedMinute = 0;
  let firstHalfCounts = null;
  // Linha do tempo (gols, cartões e trocas, mais novo em cima): só lê as listas do
  // placar já reveladas, nada aqui sorteia. Mandante à esquerda, visitante à direita.
  const timelineMinute = (m, first) => (first && m > 45 ? `45+${m - 45}'` : !first && m > 90 ? `90+${m - 90}'` : `${m}'`);
  // Eventos do jogo para o pós-jogo, lados do motor (home = usuário). Só leitura.
  postMatchEvents = () => {
    const firstOf = (i, key, m) => (firstHalfCounts ? i < firstHalfCounts[key] : m <= 45);
    const goals = (names, mins, assists, key) =>
      names.map((name, i) => ({ name, assist: assists[i] || "", label: timelineMinute(mins[i] ?? 0, firstOf(i, key, mins[i] ?? 0)) }));
    const cards = (list, key) =>
      list.map((c, i) => {
        const m = eventMinute.get(c) ?? 0;
        return { name: c.name, type: c.type, label: timelineMinute(m, firstOf(i, key, m)) };
      });
    return {
      homeGoals: goals(homeScorers, homeGoalMinutes, homeGoalAssists, "hg"),
      awayGoals: goals(awayScorers, awayGoalMinutes, awayGoalAssists, "ag"),
      homeCards: cards(homeCards, "hc"),
      awayCards: cards(awayCards, "ac"),
      substitutions: substitutions.map((sub) => ({ side: sub.side, outName: sub.outName, outPos: sub.outPos, inName: sub.inName, label: timelineMinute(sub.minute, sub.firstHalf ?? sub.minute < 45) })),
      flowSvg: document.getElementById("simFlow")?.innerHTML || "",
    };
  };
  const timelineNowText = () => {
    if (!kickedOff) return "";
    if (isMatchEnded && clockMinute >= 90 && clockStoppage >= secondHalfAdded) return `Fim de jogo · ${scoreText().replace(" x ", " × ")}`;
    return `Agora · ${revealBuffer ? formatMatchMinute(clockMinute, clockStoppage) : formatMatchMinute(minute, stoppageMinute)}`;
  };
  renderTimeline = () => {
    const host = document.getElementById("simTimeline");
    if (!host) return;
    const inFirst = (i, key, m) => (!isHalfTime ? true : firstHalfCounts ? i < firstHalfCounts[key] : m <= 45);
    const goals = [
      ...homeScorers.map((name, i) => ({ side: "user", name, m: homeGoalMinutes[i] ?? 0, first: inFirst(i, "hg", homeGoalMinutes[i]), seq: i })),
      ...awayScorers.map((name, i) => ({ side: "opp", name, m: awayGoalMinutes[i] ?? 0, first: inFirst(i, "ag", awayGoalMinutes[i]), seq: 100 + i })),
    ];
    const order = (a, b) => (a.first === b.first ? 0 : a.first ? -1 : 1) || a.m - b.m || a.seq - b.seq;
    let us = 0;
    let them = 0;
    const events = goals.sort(order).map((g) => {
      if (g.side === "user") us += 1;
      else them += 1;
      return { ...g, type: "g", score: byVenue(us, them).join(" × ") };
    });
    [[homeCards, "user", "hc"], [awayCards, "opp", "ac"]].forEach(([cards, side, key]) =>
      cards.forEach((c, i) => {
        const m = eventMinute.get(c) ?? 0;
        events.push({ side, type: c.type === "red" ? "r" : "y", name: c.name, m, first: inFirst(i, key, m), seq: 200 + i });
      }),
    );
    substitutions.forEach((sub, i) =>
      events.push({ side: sub.side === "home" ? "user" : "opp", type: "sw", name: sub.inName, out: sub.outName, m: sub.minute, first: sub.firstHalf ?? sub.minute < 45, seq: 300 + i }),
    );
    if (!events.length) {
      host.innerHTML = kickedOff ? `<div class="mx-div" id="simTimelineNow">${escapeHtml(timelineNowText())}</div><div class="mx-tl-empty">Sem gols, cartões ou trocas ainda.</div>` : `<div class="mx-tl-empty">Gols, cartões e trocas aparecem aqui.</div>`;
      return;
    }
    const tlIcon = { g: uiIcon("ball", 12), y: '<span class="mx-yc"></span>', r: '<span class="mx-yc red"></span>', sw: '<span class="mx-sw">⇄</span>' };
    const label = (e) =>
      e.type === "g"
        ? `<span class="mx-gl">${e.score}</span> ${escapeHtml(e.name)}`
        : e.type === "sw"
          ? `${escapeHtml(e.name)} <span class="mx-sb">${escapeHtml(e.out)}</span>`
          : escapeHtml(e.name);
    const row = (e) => {
      const left = (e.side === "user") === isUserHome;
      const min = `<span class="mx-m${left ? "" : " r"}">${timelineMinute(e.m, e.first)}</span>`;
      const name = `<span class="${left ? "" : "a"}">${label(e)}</span>`;
      const ic = `<span class="mx-ic2">${tlIcon[e.type]}</span>`;
      return `<div class="mx-tlr">${left ? `${min}${name}${ic}<span></span><span></span>` : `<span></span><span></span>${ic}${name}${min}`}</div>`;
    };
    const desc = (a, b) => order(b, a);
    const first = events.filter((e) => e.first).sort(desc);
    const second = events.filter((e) => !e.first).sort(desc);
    const ht = isHalfTime && firstHalfCounts ? byVenue(firstHalfCounts.hg, firstHalfCounts.ag).join(" × ") : null;
    host.innerHTML = [
      `<div class="mx-div" id="simTimelineNow">${escapeHtml(timelineNowText())}</div>`,
      ...second.map(row),
      ht !== null ? `<div class="mx-div">Intervalo ${ht}</div>` : "",
      ...first.map(row),
    ].join("");
  };
  renderFlowChart = () => {
    const host = document.getElementById("simFlow");
    if (!host) return;
    if (!revealBuffer) flowRevealedMinute = minute;
    const shown = flowRevealedMinute;
    const regs = lanceRegisters.filter((r) => r.to <= shown);
    const flow = flowForRegisters(regs);
    const W = Math.max(300, Math.round(host.clientWidth || 900));
    const H = Math.max(60, Math.round(host.clientHeight || 100));
    const padX = 4;
    const labelH = 11;
    const mid = (H - labelH) / 2 + 3;
    const amp = mid - 9;
    const innerW = W - padX * 2;
    const xAt = (m) => padX + (m / 90) * innerW;
    const homeSign = isUserHome ? 1 : -1;
    // Lado na tela: mandante em cima. "user"/"opp" são os lados do motor.
    const upFor = (side) => (side === "user") === isUserHome;
    const color = (side) => (side === "user" ? "var(--mx-g, var(--side-user))" : "var(--mx-vis, var(--side-opp))");
    const [upColor, downColor] = isUserHome ? [color("user"), color("opp")] : [color("opp"), color("user")];
    const parts = [];
    parts.push(`<rect class="sim-flow-track up" x="${padX}" y="${(mid - amp).toFixed(1)}" width="${innerW.toFixed(1)}" height="${amp.toFixed(1)}" style="fill:${upColor}" opacity=".10"/>`);
    parts.push(`<rect class="sim-flow-track down" x="${padX}" y="${mid.toFixed(1)}" width="${innerW.toFixed(1)}" height="${amp.toFixed(1)}" style="fill:${downColor}" opacity=".08"/>`);
    // Área contínua: um ponto por minuto já revelado; abaixo de FLOW_MIN_VALUE fica no eixo.
    const hOf = (v) => (v < FLOW_MIN_VALUE ? 0 : (Math.min(4, v) / 4) * amp);
    const byMinute = new Map(flow.minutes.filter((e) => e.minute <= shown).map((e) => [e.minute, e.value * homeSign]));
    if (shown > 0) {
      const up = [`${xAt(0).toFixed(1)},${mid.toFixed(1)}`];
      const down = [`${xAt(0).toFixed(1)},${mid.toFixed(1)}`];
      for (let m = 1; m <= Math.min(90, shown); m++) {
        const v = byMinute.get(m) || 0; // > 0: mandante pressiona
        const x = xAt(m - 0.5).toFixed(1);
        up.push(`${x},${(mid - hOf(v)).toFixed(1)}`);
        down.push(`${x},${(mid + hOf(-v)).toFixed(1)}`);
      }
      const xEnd = xAt(Math.min(90, shown)).toFixed(1);
      up.push(`${xEnd},${mid.toFixed(1)}`);
      down.push(`${xEnd},${mid.toFixed(1)}`);
      parts.push(`<polygon class="sim-flow-area up" points="${up.join(" ")}" fill="${upColor}" opacity=".85"/>`);
      parts.push(`<polygon class="sim-flow-area down" points="${down.join(" ")}" fill="${downColor}" opacity=".7"/>`);
    }
    parts.push(`<line class="sim-flow-axis" x1="${padX}" y1="${mid.toFixed(1)}" x2="${W - padX}" y2="${mid.toFixed(1)}"/>`);
    parts.push(`<line class="sim-flow-ht" x1="${xAt(45).toFixed(1)}" y1="${(mid - amp - 4).toFixed(1)}" x2="${xAt(45).toFixed(1)}" y2="${(mid + amp).toFixed(1)}"/>`);
    parts.push(`<text class="sim-flow-tick" x="${(xAt(45) + 4).toFixed(1)}" y="${H - 1}">Intervalo</text>`);
    // O que ainda não foi jogado fica apagado.
    if (shown > 0 && shown < 90) parts.push(`<rect class="sim-flow-future" x="${xAt(shown).toFixed(1)}" y="${(mid - amp).toFixed(1)}" width="${(W - padX - xAt(shown)).toFixed(1)}" height="${(amp * 2).toFixed(1)}"/>`);
    // Marcas: gol (bolinha) e cartão (retângulo) do lado de quem fez; troca (seta dupla) sobre o eixo.
    // Gols e cartões vêm das mesmas listas do placar (o registro do último lance de
    // cada tempo é gravado sem eventos); lesão e gol anulado vêm do fluxo.
    const marks = [];
    // Acréscimo do 1º tempo (motor em 46'+ antes do apito) fica no 45'.
    const inFirstHalf = (i, key) => !isHalfTime || (firstHalfCounts && i < firstHalfCounts[key]);
    const at = (m, first) => (first ? Math.min(45, m) : Math.min(90, m));
    homeGoalMinutes.forEach((m, i) => marks.push({ minute: at(m, inFirstHalf(i, "hg")), type: "gol", side: "user" }));
    awayGoalMinutes.forEach((m, i) => marks.push({ minute: at(m, inFirstHalf(i, "ag")), type: "gol", side: "opp" }));
    [[homeCards, "user", "hc"], [awayCards, "opp", "ac"]].forEach(([cards, side, key]) => {
      cards.forEach((c, i) => marks.push({ minute: at(eventMinute.get(c), inFirstHalf(i, key)), type: c.type === "red" ? "expulsao" : "amarelo", side, label: c.name }));
    });
    for (const icon of flow.icons) {
      if (icon.side && (icon.type === "lesao" || icon.type === "gol-anulado")) marks.push({ minute: icon.minute, type: icon.type, side: icon.side });
    }
    for (let i = marks.length - 1; i >= 0; i--) {
      if (!Number.isFinite(marks[i].minute) || marks[i].minute > shown) marks.splice(i, 1);
    }
    marks.forEach((mk) => {
      mk.minute = Math.min(90, Math.max(1, mk.minute));
    });
    substitutions.forEach((sub) => {
      if (sub.side === "home" || sub.minute <= shown) marks.push({ minute: Math.min(90, Math.max(1, sub.minute)), type: "troca", side: sub.side === "home" ? "user" : "opp", label: `${sub.outName} ↔ ${sub.inName}` });
    });
    const stack = new Map();
    for (const mk of marks) {
      const cx = xAt(mk.minute - 0.5);
      const up = upFor(mk.side);
      const key = `${mk.minute}:${mk.type === "troca" ? "axis" : up}`;
      const n = stack.get(key) || 0;
      stack.set(key, n + 1);
      const titleText = { gol: "Gol", amarelo: "Cartão amarelo", expulsao: "Expulsão", lesao: "Lesão", "gol-anulado": "Gol anulado", troca: "Substituição" }[mk.type] || mk.type;
      const title = `<title>${escapeHtml(`${titleText}${mk.label ? `: ${mk.label}` : ""} ${mk.minute}'`)}</title>`;
      if (mk.type === "troca") {
        const cy = mid + (n % 2 ? 9 : -9) * Math.ceil(n / 2);
        parts.push(`<g class="sim-flow-mark sim-flow-sub" data-minute="${mk.minute}" data-side="${mk.side}" transform="translate(${cx.toFixed(1)} ${cy.toFixed(1)})">${title}<circle r="6.5" fill="var(--surface-3)" stroke="var(--bg)"/><path d="M-2.4 3.2V-3.4M-4.4 -1.4L-2.4 -3.6L-0.4 -1.4M2.4 -3.2V3.4M0.4 1.4L2.4 3.6L4.4 1.4" stroke="var(--text)" stroke-width="1.3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>`);
        continue;
      }
      const dy = (amp - 7 - n * 13) * (up ? -1 : 1);
      const cy = mid + dy;
      const tr = `translate(${cx.toFixed(1)} ${cy.toFixed(1)})`;
      const attrs = `class="sim-flow-mark sim-flow-${mk.type}" data-minute="${mk.minute}" data-side="${mk.side}" transform="${tr}"`;
      if (mk.type === "gol" || mk.type === "gol-anulado") {
        const dim = mk.type === "gol-anulado" ? ' opacity="0.45"' : "";
        parts.push(`<g ${attrs}${dim}>${title}<circle r="5.5" fill="var(--text)" stroke="var(--bg)" stroke-width="1.5"/><circle r="2" fill="var(--bg)"/></g>`);
      } else if (mk.type === "amarelo" || mk.type === "expulsao") {
        parts.push(`<g ${attrs}>${title}<rect x="-3.5" y="-5" width="7" height="10" rx="1.2" fill="${mk.type === "amarelo" ? "var(--warning)" : "var(--danger)"}" stroke="var(--bg)"/></g>`);
      } else if (mk.type === "lesao") {
        parts.push(`<g ${attrs}>${title}<path d="M-4 0H4M0 -4V4" stroke="var(--danger)" stroke-width="2.2" stroke-linecap="round"/></g>`);
      }
    }
    host.innerHTML = `<svg class="sim-flow-svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Fluxo da partida até ${shown}'">${parts.join("")}</svg>`;
    // Um observador só por elemento, chamando o desenho da partida atual.
    host._flowRender = renderFlowChart;
    if (!host._flowObserver && typeof ResizeObserver === "function") {
      host._flowObserver = new ResizeObserver(() => host._flowRender?.());
      host._flowObserver.observe(host);
    }
  };
  // Abre a partida com o painel limpo (trilho, eixo e marcas), sem o jogo anterior.
  renderFlowChart();
  const lanceRegisterEnabled = simOptions.lanceRegister !== false;
  let lanceCapture = null;
  let lanceChanceProbs = null;
  let lancePreview = null;
  let territoryCacheLen = -1;
  let territoryCacheMap = null;
  const stripLogTags = (t) => String(t || "").replace(/<[^>]*>/g, "");
  const findPlayerInText = (plain) => {
    for (const p of homeActivePlayers) {
      if (p?.name && plain.includes(p.name)) return { side: "user", player: p.name };
    }
    for (const p of awayActivePlayers) {
      if (p?.name && plain.includes(p.name)) return { side: "opp", player: p.name };
    }
    return { side: null, player: null };
  };
  const findKeeperInText = (plain) => {
    for (const p of homeActivePlayers) {
      if (p?.name && isGoalkeeper(p) && plain.includes(p.name))
        return { side: "user", player: p.name };
    }
    for (const p of awayActivePlayers) {
      if (p?.name && isGoalkeeper(p) && plain.includes(p.name))
        return { side: "opp", player: p.name };
    }
    return { side: null, player: null };
  };
  const classifyLanceEvent = (text, type) => {
    const plain = stripLogTags(text);
    const lower = plain.toLowerCase();
    const found = findPlayerInText(plain);
    let kind = "narrador";
    if (/\bvar\b/.test(lower) && /anul/.test(lower)) kind = "var";
    else if (type === "log-card-red") kind = "vermelho";
    else if (type === "log-card-yellow") kind = "amarelo";
    else if (type === "log-injury") kind = "lesao";
    else if (/erro forçado/.test(lower)) kind = "erro-forcado";
    else if (/exausto/.test(lower)) kind = "exaustao";
    else if (
      type === "log-goal" ||
      (type === "log-foul" &&
        /gooo|marca um belo gol|bota pra dentro|tomamos gol|para balançar a nossa rede|chuta cruzado pra marcar/.test(lower))
    )
      kind = "gol";
    else if (/\bvar\b/.test(lower)) kind = "var";
    else if (/\btrave|traaaaave/.test(lower)) kind = "trave";
    else if (
      /espalm|milagre|gigante|defesaça|defendeu|grande defesa|bloqueou|defesa que vale|se estica/.test(lower)
    )
      kind = "defesa";
    else if (/escanteio/.test(lower)) kind = "escanteio";
    else if (
      type === "log-chance" &&
      /pra fora|para fora|arquibancada|passa assustando|por cima do gol|tiro de meta/.test(lower)
    )
      kind = "chute-para-fora";
    else if (type === "log-chance") kind = "chance";
    let side = found.side;
    let player = found.player;
    if (kind === "defesa") {
      const keeper = findKeeperInText(plain);
      if (keeper.player) {
        player = keeper.player;
        side = keeper.side === "user" ? "opp" : "user";
      }
    } else if (!side && kind === "gol") {
      side = type === "log-goal" ? "user" : "opp";
    }
    return Object.freeze({ type: kind, side, player });
  };

  // Mais novo em cima: a janela volta ao topo quando entra um lance.
  const scrollFeedToTop = () => logContainer?.scrollTo?.({ top: 0 });

  // Caixa da narração: minuto numa coluna fixa, ícone do tipo e o texto. Lance comum
  // é uma linha simples; gol, expulsão, pênalti e apitos de fim de tempo ganham
  // destaque com fio na cor do time. Tudo decidido na hora do evento (minuto com
  // acréscimo do tempo certo), não quando o buffer do lance é revelado.
  // Todos os selos da narração são SVG inline (zero emojis na tela).
  const LOG_SVG = {
    gol: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="#fff" stroke="currentColor" stroke-width="1.6"/><path d="M12 7.5l3.4 2.5-1.3 4h-4.2l-1.3-4z" fill="currentColor"/><path d="M12 3v4.5M20.5 9.5l-5.1.5M17.5 19l-3.4-5M6.5 19l3.4-5M3.5 9.5l5.1.5" stroke="currentColor" stroke-width="1.3"/></svg>',
    amarelo: '<svg viewBox="0 0 24 24"><rect x="7" y="3.5" width="10" height="15" rx="1.8" transform="rotate(12 12 11)" fill="#f5c518"/></svg>',
    vermelho: '<svg viewBox="0 0 24 24"><rect x="7" y="3.5" width="10" height="15" rx="1.8" transform="rotate(12 12 11)" fill="#e5484d"/></svg>',
    chance: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/><path d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4" stroke-linecap="round"/></svg>',
    defesa: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 11V5.5a1.5 1.5 0 0 1 3 0V10h.5V4a1.5 1.5 0 0 1 3 0v6h.5V5a1.5 1.5 0 0 1 3 0v7l1.3-2.2a1.5 1.5 0 0 1 2.6 1.5L17.5 17a5.5 5.5 0 0 1-4.8 3H11a5 5 0 0 1-5-5v-2.5A1.5 1.5 0 0 1 7 11z"/></svg>',
    lesao: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M9.5 3h5v6.5H21v5h-6.5V21h-5v-6.5H3v-5h6.5z"/></svg>',
  };
  const LOG_ICONS = {
    ...LOG_SVG,
    trave: uiIcon("goal-post", 14),
    escanteio: uiIcon("corner-flag", 14),
    var: uiIcon("var", 14),
    "erro-forcado": uiIcon("flame", 14),
    exaustao: uiIcon("fatigue", 14),
    "chute-para-fora": uiIcon("arrow-out", 14),
    impedimento: uiIcon("flag", 14),
    troca: uiIcon("sub", 14),
    falta: uiIcon("hand", 14),
    apito: uiIcon("whistle", 14),
    narrador: uiIcon("mic", 13),
  };
  const logMetaFor = (text, type, minuteForLabel) => {
    const ev = classifyLanceEvent(text, type);
    const plain = stripLogTags(text);
    let kind = ev.type;
    if (kind === "narrador") {
      if (/impedimento/i.test(plain)) kind = "impedimento";
      else if (/^🔄|\bSai\b.*\bentra\b/i.test(plain)) kind = "troca";
      else if (type === "log-foul") kind = "falta";
      else if (/apita o árbitro|fim de papo|autoriza o árbitro|rola de novo a bola|bola rolando de novo/i.test(plain)) kind = "apito";
      else if (/linha de fundo|tiro de meta|pra fora|para fora/i.test(plain)) kind = "chute-para-fora";
    }
    const whistle = /fim do primeiro tempo|fim de papo/i.test(plain);
    const special = kind === "gol" || kind === "vermelho" || /p[êe]nalti/i.test(plain) || whistle;
    return {
      label: formatMatchMinute(minuteForLabel),
      kind,
      side: whistle ? null : ev.side,
      special,
      icon: LOG_ICONS[kind] || "",
    };
  };
  const pushLogEntry = (text, type = "log-neutral", minuteForLabel = minute, meta = logMetaFor(text, type, minuteForLabel)) => {
    logEntries.push({ minute: minuteForLabel, minuteLabel: meta.label, type, text });
    const el = document.createElement("div");
    const isKey = type !== "log-neutral" || /⚽|📺|🔄/.test(text);
    el.dataset.key = isKey ? "1" : "0";
    el.dataset.kind = meta.kind;
    const sideCls = meta.special && meta.side ? ` side-${meta.side}` : "";
    el.className = `log-entry ${type}${meta.special ? " log-special" : ""}${sideCls}${logFilterMode === "key" && !isKey ? " sim-log-hidden" : ""}`;
    // O ícone vai sempre na coluna própria como SVG; nenhum emoji é exibido na narração.
    // O texto bruto segue preservado em logEntries (determinismo da impressão digital 424242).
    const cleanText = String(text || "").replace(/\p{Extended_Pictographic}\uFE0F?/gu, "").replace(/^\s+/, "");
    let glyph = meta.icon;
    if (/^\s*✅/.test(text)) glyph = uiIcon("check", 14);
    else if (/^\s*❌/.test(text)) glyph = uiIcon("x", 14);
    else if (/^\s*📺/.test(text)) glyph = uiIcon("var", 14);
    else if (/^\s*🟨/.test(text) && !/🟥/.test(text)) glyph = LOG_SVG.amarelo;
    else if (/^\s*🟨🟥/.test(text)) glyph = uiIcon("card-yellow-red", 14);
    else if (/^\s*🟥/.test(text)) glyph = LOG_SVG.vermelho;
    else if (/^\s*🎙/.test(text)) glyph = uiIcon("mic", 13);
    el.innerHTML = `<span class="log-min">${meta.label}</span><span class="log-icon" aria-hidden="true">${glyph}</span><span class="log-text">${cleanText}</span>`;
    // Mais novo em cima.
    if (typeof logContainer.prepend === "function") logContainer.prepend(el);
    else logContainer.appendChild(el);
    setTimeout(scrollFeedToTop, 10);
    loadBadgesLazy();
  };

  const addLog = (text, type = "log-neutral", opts = {}) => {
    const immediate = Boolean(opts && opts.immediate);
    if (!immediate && lanceCapture) lanceCapture.push(classifyLanceEvent(text, type));
    const withLabel = (meta) => (opts?.label ? { ...meta, label: opts.label } : meta);
    if (!immediate && revealBuffer) {
      const mAt = minute;
      const stAt = stoppageMinute;
      const baseMeta = logMetaFor(text, type, mAt);
      if (stAt > 0 && !opts?.label) baseMeta.label = formatMatchMinute(mAt, stAt);
      revealBuffer.logs.push({ text, type, minute: currentMatchMinute(), meta: withLabel(baseMeta) });
      return;
    }
    const mAt = immediate && revealBuffer ? clockMinute : minute;
    const stAt = immediate && revealBuffer ? clockStoppage : stoppageMinute;
    const baseMeta = logMetaFor(text, type, mAt);
    if (stAt > 0 && !opts?.label) baseMeta.label = formatMatchMinute(mAt, stAt);
    pushLogEntry(text, type, mAt + stAt, withLabel(baseMeta));
  };

  const stageCanvasEl = document.getElementById("simStageCanvas");
  const stageHooks = { onStart: null, onEnd: null };
  const stagePresenter = createStagePresenter({
    fastDelays: !!simOptions.fastDelays,
    getSpeed: () => simSpeed,
    reducedMotion:
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    onEventStart: (evt, entry) => stageHooks.onStart?.(evt, entry),
    onEventEnd: (evt, info) => stageHooks.onEnd?.(evt, info),
  });
  const presentSpecial = async (evt, applyFn, opts = {}) => {
    await waitForClockB();
    if (!stageCanvasEl) {
      applyFn();
      return { held: false, skipped: false, durationMs: 0, downgraded: false };
    }
    if (opts.alreadyPaused) return stagePresenter.present(evt, applyFn);
    clearInterval(simInterval);
    try {
      return await stagePresenter.present(evt, applyFn);
    } finally {
      if (
        isSimulationActive &&
        !isPaused &&
        !isMatchEnded &&
        startBtn?.style?.display === "none"
      ) {
        scheduleSimInterval();
      }
    }
  };

  let stageHandle = null;
  const flashStageHighlight = (kind, player) => {
    if (isBuffering()) return;
    if (!stageHandle) return;
    const base =
      kind === "amarelo"
        ? "CARTÃO AMARELO"
        : kind === "exaustao"
          ? "EXAUSTÃO"
        : kind === "trave"
          ? "NA TRAVE!"
          : kind === "erro-forcado"
            ? "ERRO FORÇADO"
            : String(kind || "").toUpperCase();
    stageHandle.flashHighlight(kind, player ? `${base} — ${player}` : base);
  };
  const previewRegister = () => {
    if (!lancePreview || !lanceCapture) return null;
    const cut =
      (isHalfTime && !secondHalfStarted && stoppageMinute >= firstHalfAdded) ||
      isMatchEnded;
    return {
      from: lancePreview.from,
      to: minute,
      possession: homePossession,
      chance: {
        user: lanceChanceProbs ? lanceChanceProbs.home : 0,
        opp: lanceChanceProbs ? lanceChanceProbs.away : 0,
      },
      tactics: lancePreview.tactics,
      score: { user: homeScore, opp: awayScore },
      reds: { user: homeRedCards, opp: awayRedCards },
      events: cut ? [] : [...lanceCapture],
    };
  };
  const territoryEntryForClock = () => {
    const shown = clockMinute;
    if (shown <= 0) return null;
    if (lancePreview && lanceCapture) {
      const hit = territoryForRegister(previewRegister()).find((e) => e.minute === shown);
      if (hit) return hit;
    }
    if (territoryCacheLen !== lanceRegisters.length) {
      territoryCacheMap = buildTerritoryByMinute(lanceRegisters);
      territoryCacheLen = lanceRegisters.length;
    }
    if (territoryCacheMap[shown]) return territoryCacheMap[shown];
    let best = null;
    for (const key of Object.keys(territoryCacheMap)) {
      const m = Number(key);
      if (m <= shown && (!best || m > best.minute)) best = territoryCacheMap[key];
    }
    return best;
  };
  if (stageCanvasEl) {
    const kitColors = resolveDisplayColors(
      getTeamKitColors(matchInfo?.home),
      getTeamKitColors(currentOpponent?.name),
    );
    stageHandle = mountMatchStage({
      canvas: stageCanvasEl,
      legendEl: document.getElementById("simStageLegend"),
      sealEl: document.getElementById("simStageSeal"),
      skipBtn: document.getElementById("simStageSkip"),
      captionEl: document.getElementById("simStageCaption"),
      labelEl: document.getElementById("simStageTerritoryLabel"),
      tacticsTabBtn: document.getElementById("simTacticsTab"),
      tacticsPanelEl: document.getElementById("simSubPanel"),
      presenter: stagePresenter,
      reducedMotion:
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      getState: () => {
        return {
          minute,
          clockMinute,
          territoryEntry: territoryEntryForClock(),
          seed: simOptions.seed ?? 0,
          userName: matchInfo?.home || "Você",
          oppName: currentOpponent?.name || "Adversário",
          userColor: kitColors.userColor,
          oppColor: kitColors.oppColor,
          userSlots: getTacticalPositions(currentFormation, formations),
          oppSlots: getTacticalPositions(rivalTactics.formation),
          userNames: homeActivePlayers.map((p) => p?.name || ""),
          oppNames: rivalLineup().map((p) => p?.name || ""),
          possession: homePossession,
          scoreDiff: homeScore - awayScore,
          block: blockHintsFromTactics(userTactics),
        };
      },
    });
    stageHooks.onStart = stageHandle.onStart;
    stageHooks.onEnd = stageHandle.onEnd;
  }

  const closeSimulationView = () => {
    applyPendingTactic();
    const flowHost = document.getElementById("simFlow");
    if (flowHost && flowHost._flowRender === renderFlowChart) flowHost._flowRender = null;
    isSimulationActive = false;
    clockGeneration++;
    resolveClockGate();
    if (typeof cancelPenalties === "function") {
      cancelPenalties();
      cancelPenalties = null;
    }
    clearInterval(simInterval);
    if (startBtn) {
      startBtn.disabled = false;
      startBtn.style.opacity = "1";
    }
    switchMainView("dashboard");
    setTableView(false);
  };

  const delay = async (ms) => {
    await waitForClockB();
    if (ms > 0) await sleepRaw(ms);
  };

  const setSimControlsDisabled = (disabled) => {
    controlsLocked = disabled;
    // O botão de pausar permanece habilitado em ambos os tempos (mesmo em eventos rápidos)
    if (pauseSimBtn) {
      pauseSimBtn.disabled = false;
      pauseSimBtn.style.opacity = "1";
      pauseSimBtn.style.cursor = "pointer";
    }
    if (!disabled) flushPendingChanges();
    checkSubButton();
  };

  // Quem saiu durante a contagem do lance já não está em campo: a jogada é de quem entrou.
  const onFieldFor = (p) => {
    if (!p?.substitutedOut) return p;
    const sub = substitutions.find((s) => s.side === "home" && s.outId === p.id);
    const inP = sub && homeActivePlayers.find((x) => x && x.id === sub.inId && !x.isExpelled);
    return inP || homeActivePlayers.find((x) => x && !x.isExpelled && !isGoalkeeper(x)) || p;
  };

  const phraseAllowsAssist = (phrase) =>
    !/cobrança de falta|rebote/i.test(String(phrase || ""));

  const boardText = () => {
    const [leftName, rightName] = byVenue(userTeamName, currentOpponent.name);
    return `${escapeHtml(leftName)} ${scoreText()} ${escapeHtml(rightName)}`;
  };
  const endKind = () => {
    const diff = homeScore - awayScore;
    return diff >= 3 ? "endBigWin" : diff > 0 ? "endWin" : diff === 0 ? "endDraw" : diff > -3 ? "endLoss" : "endBigLoss";
  };
  // Quem já esteve atrás no placar: distingue virada de "de novo na frente".
  const trailed = { user: false, opp: false };
  const goalNote = (side, scorer) => {
    const mine = side === "user";
    const [us, them] = mine ? [homeScore, awayScore] : [awayScore, homeScore];
    const note = goalContext({
      us,
      them,
      scorer: escapeHtml(scorer),
      scorerGoals: (mine ? homeScorers : awayScorers).filter((n) => n === scorer).length,
      wasBehind: trailed[side],
      minute,
      board: boardText(),
    });
    // Quem passa à frente zera a conta: 3x2 depois de 2x2 não é outra virada.
    if (homeScore !== awayScore) {
      trailed.user = homeScore < awayScore;
      trailed.opp = !trailed.user;
    }
    return note;
  };
  // A causa tática entra na primeira vez; repetida a cada gol vira ruído.
  const causesSaid = new Set();
  const causeOnce = (side) => {
    const cause = causalSuffix({ side, tactics: userTactics });
    if (causesSaid.has(cause)) return "";
    causesSaid.add(cause);
    return cause;
  };

  const registerHomeGoal = (jogador, { allowAssist = true, assistChance = 0.65 } = {}) => {
    homeScore++;
    homeScorers.push(jogador.name);
    homeGoalMinutes.push(currentMatchMinute());
    homeScorersIds.push(jogador.id);
    let assisterName = "";
    const possibleAssisters = homeActivePlayers.filter(
      (p) => p && !p.isExpelled && p.id !== jogador.id && !isGoalkeeper(p),
    );
    homeGoalAssists.push("");
    if (allowAssist && matchRng.next() < assistChance && possibleAssisters.length > 0) {
      const assister = matchRng.pick(possibleAssisters);
      assisterName = assister.name;
      homeAssists.push(assister.name);
      homeAssistsIds.push(assister.id);
      homeGoalAssists[homeGoalAssists.length - 1] = assister.name;
      assister.matchRating = Math.min(10.0, (assister.matchRating || 6.0) + 0.8);
    }
    if (!isBuffering()) scoreEl.innerText = scoreText();
    jogador.matchRating = Math.min(10.0, (jogador.matchRating || 6.0) + 1.5);
    updateStatsUI();
    return assisterName;
  };

  const registerAwayGoal = (oppAttackerName, { allowAssist = true, assistChance = 0.65 } = {}) => {
    awayScore++;
    awayScorers.push(oppAttackerName);
    awayGoalMinutes.push(currentMatchMinute());
    let assisterName = "";
    const possibleAssisters = awayActivePlayers.filter(
      (p) => p && !p.isExpelled && p.name !== oppAttackerName && !isGoalkeeper(p),
    );
    awayGoalAssists.push("");
    if (allowAssist && matchRng.next() < assistChance && possibleAssisters.length > 0) {
      const assister = matchRng.pick(possibleAssisters);
      assisterName = assister.name;
      awayAssists.push(assister.name);
      awayGoalAssists[awayGoalAssists.length - 1] = assister.name;
    }
    if (!isBuffering()) scoreEl.innerText = scoreText();
    updateStatsUI();
    return assisterName;
  };

  const runMinuteImpl = async () => {
    if (isMatchEnded) return;
    if (isHalfTime && !secondHalfStarted) {
      secondHalfStarted = true;
      minute = 45;
      stoppageMinute = 0;
    }

    let whistleAtEnd = null;
    if (!isHalfTime) {
      if (firstHalfAdded === 0) {
        minute += matchRng.int(2, 4);
        if (minute >= 45) {
          const firstHalfEvents =
            homeScore + awayScore + homeCards.length + awayCards.length + homeInjuriesList.length;
          firstHalfAdded = Math.min(4, Math.max(2, 1 + Math.floor(firstHalfEvents / 2) + matchRng.int(1, 2)));
          const overshoot = Math.max(1, Math.min(firstHalfAdded - 1, minute - 45 || 1));
          minute = 45;
          stoppageMinute = overshoot;
          addLog(
            `Placa levantada! O quarto árbitro indica +${firstHalfAdded} minutos de acréscimo no 1º tempo.`,
            "log-neutral",
            { label: "45'" },
          );
        }
      } else {
        stoppageMinute += matchRng.int(1, 2);
        if (stoppageMinute >= firstHalfAdded) {
          stoppageMinute = firstHalfAdded;
          whistleAtEnd = "ht";
        }
      }
    } else {
      if (secondHalfAdded === 0) {
        minute += matchRng.int(2, 4);
        if (minute >= 90) {
          const secondHalfEvents =
            homeScore +
            awayScore +
            homeCards.length +
            awayCards.length +
            homeSubs +
            awaySubs +
            homeInjuriesList.length;
          secondHalfAdded = Math.min(6, Math.max(3, 2 + Math.floor(secondHalfEvents / 3) + matchRng.int(1, 2)));
          const overshoot = Math.max(1, Math.min(secondHalfAdded - 1, minute - 90 || 1));
          minute = 90;
          stoppageMinute = overshoot;
          addLog(
            `Placa levantada! O quarto árbitro indica +${secondHalfAdded} minutos de acréscimo no 2º tempo.`,
            "log-neutral",
            { label: "90'" },
          );
        }
      } else {
        stoppageMinute += matchRng.int(1, 2);
        if (stoppageMinute >= secondHalfAdded) {
          stoppageMinute = secondHalfAdded;
          whistleAtEnd = "ft";
        }
      }
    }

    const homePowers = calculateMatchPowers(
      homeActivePlayers,
      currentFormation,
      currentPlaystyle,
      formations,
    );
    const awayPowers = calculateMatchPowers(
      rivalLineup(),
      rivalTactics.formation,
      rivalTactics.style,
    );

    const totalCtrl = Math.max(1, homePowers.control + awayPowers.control);
    const targetPossession = (homePowers.control / totalCtrl) * 100;
    homePossession = Math.round(
      homePossession * 0.7 + targetPossession * 0.3 + (matchRng.next() * 8 - 4),
    );
    homePossession = Math.max(25, Math.min(75, homePossession));

    // Contagem única e coerente de passes ponderada pela posse
    const totalTickPasses = matchRng.int(12, 25);
    const hPass = Math.max(1, Math.round((homePossession / 100) * totalTickPasses));
    const aPass = Math.max(1, totalTickPasses - hPass);
    homePasses += hPass;
    awayPasses += aPass;
    homePassesCompleted += Math.round(hPass * (0.72 + matchRng.next() * 0.18));
    awayPassesCompleted += Math.round(aPass * (0.72 + matchRng.next() * 0.18));

    if (matchRng.next() < 0.4) homeLongBalls += matchRng.int(0, 2);
    if (matchRng.next() < 0.4) awayLongBalls += matchRng.int(0, 2);

    if (matchRng.next() < 0.5) homeCrosses += matchRng.int(0, 2);
    if (matchRng.next() < 0.5) awayCrosses += matchRng.int(0, 2);

    if (matchRng.next() < 0.3 && matchRng.int(0, 1)) {
      homeOffsides++;
      addLog(`🚩 Impedimento: bandeira levantada no ataque do ${escapeHtml(userTeamName)}. ${say("offside", {}, matchRng)}`, "log-neutral");
    }
    if (matchRng.next() < 0.3 && matchRng.int(0, 1)) {
      awayOffsides++;
      addLog(`🚩 Impedimento: bandeira levantada no ataque do ${escapeHtml(currentOpponent.name)}. ${say("offside", {}, matchRng)}`, "log-neutral");
    }

    if (matchRng.next() < 0.6) {
      const tacklesAmount = matchRng.int(0, 2);
      homeTackles += tacklesAmount;
      homeInterceptions += matchRng.int(0, 1);
      const activeOutfield = homeActivePlayers.filter(
        (p) => p && !p.isExpelled && !isGoalkeeper(p),
      );
      const defenders = activeOutfield.filter((p) =>
        ["ZE", "ZD", "LE", "LD", "VOL", "MC"].includes(p.aptitude?.[0]),
      );
      const tacklerPool = defenders.length > 0 ? defenders : activeOutfield;
      for (let i = 0; i < tacklesAmount; i++) {
        if (tacklerPool.length > 0) {
          homeTacklesIds.push(matchRng.pick(tacklerPool).id);
        }
      }
    }
    if (matchRng.next() < 0.6) {
      awayTackles += matchRng.int(0, 2);
      awayInterceptions += matchRng.int(0, 1);
    }

    if (matchRng.next() < 0.4) homeDribbles += matchRng.int(0, 1);
    if (matchRng.next() < 0.4) awayDribbles += matchRng.int(0, 1);

    let staminaDrainFactor = STYLE_STAMINA_DRAIN[currentPlaystyle] ?? 1.0;

    const tacticsMods = getTacticsModifiers(userTactics);
    staminaDrainFactor *= tacticsMods.staminaDrain;

    degradeStamina(
      homeActivePlayers,
      true,
      homeFitnessTracker,
      staminaDrainFactor,
    );
    degradeStamina(
      awayActivePlayers,
      false,
      homeFitnessTracker,
      tacticsMods.oppStaminaDrain * (STYLE_STAMINA_DRAIN[rivalTactics.style] ?? 1.0),
    );

    homeActivePlayers.forEach((p) => {
      if (!p || p.isExpelled) return;
      p.matchRating = Math.max(
        3.0,
        Math.min(10.0, (p.matchRating || 6.0) + (matchRng.next() * 0.2 - 0.1)),
      );
    });

    updateSubListsStamina();
    handleAISubstitutions();

    // Erro forçado da pressão alta: só rola (e consome RNG) fora da pressão
    // média, para a partida neutra seguir idêntica à de antes.
    if (userTactics.pressure !== "medium" && tacticsMods.forcedErrorRate > 0) {
      if (matchRng.next() < tacticsMods.forcedErrorRate) {
        const outfield = homeActivePlayers.filter(
          (p) => p && !p.isExpelled && !isGoalkeeper(p),
        );
        const presser = outfield.length > 0 ? matchRng.pick(outfield) : null;
        if (presser) {
          homeInterceptions++;
          homeTacklesIds.push(presser.id);
          addLog(
            `🔥 ERRO FORÇADO! A pressão alta trava a saída de bola e ${escapeHtml(presser.name)} rouba para o nosso time!`,
            "log-chance",
          );
          flashStageHighlight("erro-forcado", presser.name);
        }
      }
    }

    if (whistleAtEnd === "ht") {
      // Só exibição: o que já aconteceu fica no 1º tempo do fluxo, mesmo nos acréscimos.
      firstHalfCounts = { hg: homeGoalMinutes.length, ag: awayGoalMinutes.length, hc: homeCards.length, ac: awayCards.length };
      // O apito leva o minuto real do fim (45+X'), nunca abaixo do último lance.
      const htLabel = formatMatchMinute(45, firstHalfAdded);
      minute = 45;
      isHalfTime = true;
      isPaused = true;
      if (!isBuffering()) renderClock(45, firstHalfAdded);
      syncProgressUI();
      clearInterval(simInterval);
      playSound(soundWhistle);
      addLog(
        `Apita o árbitro! Fim do primeiro tempo: ${boardText()}. ${say(homeScore > awayScore ? "halfWin" : homeScore < awayScore ? "halfLoss" : "halfDraw", {}, matchRng)}`,
        "log-neutral",
        { label: htLabel },
      );
      const htScore = scoreText();
      const htPrompt = halftimeDecisionPrompt(homeScore, awayScore);
      // O botão do 2º tempo só aparece quando o relógio da tela chega ao intervalo;
      // antes disso o último lance do 1º tempo ainda está sendo mostrado.
      onReveal(() => {
        showMatchCard(`Intervalo · ${htScore}`, escapeHtml(htPrompt));
        startBtn.innerText = "Rolar a Bola (2º Tempo)";
        startBtn.disabled = false;
        startBtn.style.opacity = "1";
        startBtn.style.display = "block";
        pauseSimBtn.style.display = "none";
        setSimControlsDisabled(false);
        renderSubLists();
        renderClock(45, firstHalfAdded);
      });
      logInfo("MATCH", `Intervalo (${htLabel}): ${homeScore} x ${awayScore}`);
      return;
    }

    if (whistleAtEnd === "ft") {
      const ftLabel = formatMatchMinute(90, secondHalfAdded);
      minute = 90;
      isMatchEnded = true;
      if (!isBuffering()) renderClock(90, secondHalfAdded);
      syncProgressUI();
      clearInterval(simInterval);
      playSound(soundWhistle);
      setTimeout(() => {
        if (isSimulationActive) playSound(soundWhistle);
      }, 600);
      addLog(
        `Fim de Papo! ${boardText()}. ${say(endKind(), {}, matchRng)}`,
        "log-neutral",
        { label: ftLabel },
      );
      logInfo("MATCH", `Fim de jogo (${ftLabel}): ${userTeamName} ${homeScore} x ${awayScore} ${currentOpponent.name}`);

      // Fonte única para nota final: aplica o cálculo pós-jogo uma vez no apito final
      // e sincroniza campinho + modal final + histórico. Quem saiu mantém a nota
      // congelada do momento da substituição; quem entrou tem o ajuste ponderado pelo tempo.
      const finalIsWin = homeScore > awayScore;
      const finalIsDraw = homeScore === awayScore;
      [...homeActivePlayers, ...homeBench].forEach((p) => {
        if (!p || !homePlayedIds.has(p.id)) return;
        if (p.ratingFrozen || p.substitutedOut) return;
        const base = Number(p.matchRating) || 6.0;
        const isDefOrGK =
          isGoalkeeper(p) ||
          (p.aptitude && ["ZE", "ZD", "LE", "LD", "VOL"].includes(p.aptitude[0]));
        if (Number.isFinite(p.enteredAtMinute) && p.enteredAtMinute > 0) {
          const concededWhileOn = Math.max(0, awayScore - (p.awayScoreAtEntry || 0));
          const minsPlayed = Math.max(1, 90 - p.enteredAtMinute);
          const timeScale = Math.min(1, minsPlayed / 45);
          const rawFinal = computeFinalPlayerRating(base, {
            isWin: finalIsWin,
            isDraw: finalIsDraw,
            isDefOrGK,
            awayScore: concededWhileOn,
          });
          p.matchRating =
            timeScale < 1
              ? Math.max(3.0, Math.min(10.0, Math.round((base + (rawFinal - base) * timeScale) * 10) / 10))
              : rawFinal;
        } else {
          p.matchRating = computeFinalPlayerRating(base, {
            isWin: finalIsWin,
            isDraw: finalIsDraw,
            isDefOrGK,
            awayScore,
          });
        }
      });
      renderSubLists();
      updateStatsUI();

      const showFinalizeButton = () => {
        startBtn.innerText = "Finalizar e Salvar Resultados";
        startBtn.disabled = false;
        startBtn.style.opacity = "1";
        startBtn.style.display = "block";
        pauseSimBtn.style.display = "none";
        // Fim de jogo: uma saída só ("Finalizar e Salvar"). "Sair da Partida"
        // depois dos 90' fechava sem salvar o resultado.
        const closeSimEl = document.getElementById("closeSimBtn");
        if (closeSimEl) closeSimEl.style.display = "none";
        if (opponentSelect && !isLeagueMatch && !isCupMatch && !isContinentalMatch) {
          opponentSelect.disabled = false;
        }
        startBtn.onclick = async () => {
          if (isFinalizing) return;
          isFinalizing = true;
          startBtn.disabled = true;
          try {
            const liveRatings = {};
            [...homeActivePlayers, ...homeBench].forEach((p) => {
              if (p && p.id !== undefined) {
                liveRatings[p.id] = p.matchRating || 6.0;
              }
            });
            await handleMatchPostGame({
              compTheme,
              competitionName: officialFixture?.competition || "Amistoso Internacional",
              phaseLabel: officialFixture?.phase || "",
              aggregateText: officialFixture?.aggregate || "",
              matchDateISO: coachInfo?.currentDate || "",
              homeScore,
              awayScore,
              matchInfo,
              currentOpponent,
              homePlayedIds,
              homeScorersIds,
              homeCards,
              homeScorers,
              awayScorers,
              homeAssists,
              awayAssists,
              leagueData,
              currentMatchDate,
              homeInjuriesList,
              homeFitnessTracker,
              homeAssistsIds,
              homeTacklesIds,
              isLeagueMatch,
              isCupMatch,
              leagueMatch,
              cupMatch,
              continentalMatch,
              isHomeInLeague,
              isHomeInCup,
              isHomeInContinental,
              isContinentalMatch,
              awayActivePlayers,
              homePlayedPos,
              awayPlayedPos,
              closeSimulationView,
              squad,
              applyMatchResults,
              registerMatchResult,
              liveRatings,
              ratingsFinalized: true,
              penaltiesResult: matchPenalties,
              rng: matchRng,
              matchSeed,
              matchEvents: postMatchEvents(),
              matchStats: {
                homeXG: Number(homeXG.toFixed(2)),
                awayXG: Number(awayXG.toFixed(2)),
                homePossession,
                awayPossession: 100 - homePossession,
                homeShots,
                awayShots,
                homeShotsOnTarget,
                awayShotsOnTarget,
                homeSaves,
                awaySaves,
                homeCorners,
                awayCorners,
                homePasses,
                awayPasses,
                homeFouls,
                awayFouls,
                homeTackles,
                awayTackles,
                homeOffsides,
                awayOffsides,
              },
            });
          } catch (err) {
            logError("MATCH", "Erro ao finalizar partida", {
              message: err?.message,
              stack: err?.stack,
            });
            isFinalizing = false;
            startBtn.disabled = false;
            // Salvamento falhou: devolve a saída para o usuário não ficar preso.
            const closeSimAfterError = document.getElementById("closeSimBtn");
            if (closeSimAfterError) closeSimAfterError.style.display = "";
            showCustomModal(
              `Erro ao salvar resultado: ${escapeHtml(err?.message || "Erro desconhecido")}`,
              "alert",
              "btn-danger",
            );
          }
        };
      };

      let needsPenalties = false;
      if (isCupMatch && leagueData?.cup) {
        const phaseIdx = leagueData.cup.currentPhaseIndex;
        const finalIdx = (leagueData.cup.phaseNames?.length || 9) - 1;
        const isFinal = phaseIdx === finalIdx;
        const isVolta = !isFinal && phaseIdx % 2 === 1;

        if (isFinal) {
          needsPenalties = homeScore === awayScore;
        } else if (isVolta) {
          const idaMatch = leagueData.cup.phases[phaseIdx - 1]?.find(
            (m) =>
              (m.home === cupMatch.home && m.away === cupMatch.away) ||
              (m.home === cupMatch.away && m.away === cupMatch.home),
          );
          if (idaMatch) {
            const prevHomeGoals = isHomeInCup ? idaMatch.awayScore : idaMatch.homeScore;
            const prevAwayGoals = isHomeInCup ? idaMatch.homeScore : idaMatch.awayScore;
            needsPenalties = homeScore + prevHomeGoals === awayScore + prevAwayGoals;
          }
        }
      } else if (isContinentalMatch && leagueData?.continentalCup) {
        const phaseIdx = leagueData.continentalCup.currentPhaseIndex;
        if (phaseIdx >= 3) {
          const knockoutIdx = phaseIdx - 3;
          const finalIdx = (leagueData.continentalCup.phaseNames?.length || 10) - 1;
          const isFinal = phaseIdx === finalIdx;
          const isVolta = !isFinal && knockoutIdx % 2 === 1;

          if (isFinal) {
            needsPenalties = homeScore === awayScore;
          } else if (isVolta) {
            const idaMatch = leagueData.continentalCup.phases[knockoutIdx - 1]?.find(
              (m) =>
                (m.home === continentalMatch.home && m.away === continentalMatch.away) ||
                (m.home === continentalMatch.away && m.away === continentalMatch.home),
            );
            if (idaMatch) {
              const prevHomeGoals = isHomeInContinental
                ? idaMatch.awayScore
                : idaMatch.homeScore;
              const prevAwayGoals = isHomeInContinental
                ? idaMatch.homeScore
                : idaMatch.awayScore;
              needsPenalties = homeScore + prevHomeGoals === awayScore + prevAwayGoals;
            }
          }
        }
      }

      if (needsPenalties && penaltiesBtn) {
        onReveal(() => {
          penaltiesBtn.style.display = "block";
          // Pênaltis pendentes: sair agora também perderia o resultado.
          const closeSimDuringPens = document.getElementById("closeSimBtn");
          if (closeSimDuringPens) closeSimDuringPens.style.display = "none";
          pauseSimBtn.style.display = "none";
          renderClock();

          penaltiesBtn.onclick = () => {
            penaltiesBtn.style.display = "none";
            cancelPenalties = startPenaltyShootout({
              homeActivePlayers,
              awayActivePlayers,
              matchInfo,
              currentOpponentName: currentOpponent.name,
              homeScore,
              awayScore,
              isActive: () => isSimulationActive,
              addLog,
              delay,
              playSound,
              soundGoal,
              soundMiss,
              soundWhistle,
              scoreEl,
              rng: matchRng,
              onComplete: (pens) => {
                matchPenalties = pens;
                showFinalizeButton();
              },
            });
          };
        });
      } else {
        onReveal(() => {
          showFinalizeButton();
          renderClock();
        });
      }

      return;
    }

    updateStatsUI();

    if (!isBuffering()) renderClock(minute, stoppageMinute);
    syncProgressUI();
    const rand = matchRng.next() * 100;

    const CHANCE_BASE = 44;
    const chanceProbs = chanceProbabilities(
      homePowers,
      awayPowers,
      venueFactor,
      userTactics,
      CHANCE_BASE,
    );
    lanceChanceProbs = chanceProbs;

    if (rand < chanceProbs.home) {
      if (homeActivePlayers.length === 0) return;

      let jogador;
      const onPitch = homeActivePlayers.filter((p) => !p.isExpelled);
      if (onPitch.length === 0) return;

      const randPos = matchRng.next();
      const attackers = onPitch.filter((p) =>
        ["CA", "SA", "PE", "PD", "MEI"].includes(p.aptitude?.[0]),
      );
      const midfielders = onPitch.filter((p) =>
        ["MC", "ME", "MD", "VOL"].includes(p.aptitude?.[0]),
      );
      const defenders = onPitch.filter((p) =>
        ["ZE", "ZD", "LE", "LD"].includes(p.aptitude?.[0]),
      );

      if (randPos < 0.7 && attackers.length > 0) {
        jogador = matchRng.pick(attackers);
      } else if (randPos < 0.9 && midfielders.length > 0) {
        jogador = matchRng.pick(midfielders);
      } else if (defenders.length > 0) {
        jogador = matchRng.pick(defenders);
      } else {
        jogador = matchRng.pick(onPitch);
      }
      homeShots++;
      // Duelo atacante x goleiro, igual para os dois times. Antes o chute do
      // usuário entrava com probabilidade = finalização (85 => 85% de gol),
      // enquanto o do adversário era reduzido pelo goleiro.
      const awayKeeperForShot = awayActivePlayers.find(
        (p) => !p.isExpelled && (p.aptitude?.[0] === "GL" || p.aptitude?.[0] === "GOL"),
      );
      const homeGoalChance = shotGoalChance(
        jogador.stats?.fin || jogador.stats?.sho || 50,
        awayKeeperForShot?.stats?.ref || 40,
        jogador.currentStamina,
      );
      const homeChanceDelta = homeGoalChance / 100;
      homeXG += homeChanceDelta;
      // O lance já foi sorteado antes do relógio chegar nele: o resultado fica, mas se o
      // treinador tirou o autor durante a contagem, a jogada é de quem entrou no lugar.
      await waitForClockB();
      jogador = onFieldFor(jogador);
      if (matchRng.next() * 100 < homeGoalChance) {
        homeShotsOnTarget++;
        updateStatsUI();
        const goalPhrase =
          getHomeGoalPhrase(jogador.name, homeRedCards, awayRedCards, matchRng) +
          causeOnce("for");
        const goalEvt = {
          kind: EVENT_KINDS.GOL,
          level: LEVEL_SPECIAL,
          minute,
          side: "user",
          scorer: jogador.name,
          scorerId: jogador.id,
        };
        if (matchRng.next() < currentReferee.varChance) {
          playSound(soundGoal);
          addLog(goalPhrase, "log-goal");
          clearInterval(simInterval);
          setSimControlsDisabled(true);
          try {
            await delay(getEventDelayMs(2000));
            if (!isSimulationActive) return;
            addLog(
              "📺 O árbitro coloca a mão no ponto eletrônico... O VAR está revisando o lance!",
              "log-neutral",
            );

            await delay(getEventDelayMs(3000));
            if (!isSimulationActive) return;
            if (matchRng.next() < currentReferee.goalCancelRate) {
              homeShotsOnTarget = Math.max(0, homeShotsOnTarget - 1);
              homeXG = Math.max(0, homeXG - homeChanceDelta);
              updateStatsUI();
              playSound(soundMiss);
              addLog(
                `❌ GOL ANULADO! O VAR pegou uma irregularidade na finalização de ${jogador.name}. O placar não muda.`,
                "log-foul",
              );
            } else {
              await presentSpecial(
                { ...goalEvt, varReview: true },
                () => {
                  playSound(soundGoal);
                  const assisterName = registerHomeGoal(jogador, {
                    allowAssist: phraseAllowsAssist(goalPhrase),
                  });
                  addLog(
                    assisterName
                      ? `✅ GOL CONFIRMADO! Tudo legal na jogada (assistência de ${escapeHtml(assisterName)}), pode comemorar!${goalNote("user", jogador.name)}`
                      : `✅ GOL CONFIRMADO! Tudo legal na jogada, pode comemorar!${goalNote("user", jogador.name)}`,
                    "log-goal",
                  );
                },
                { alreadyPaused: true },
              );
            }
          } finally {
            if (isSimulationActive) {
              setSimControlsDisabled(false);
              if (!isPaused && !isMatchEnded && !(isHalfTime && !secondHalfStarted && startBtn?.style?.display !== "none")) {
                scheduleSimInterval();
              }
            }
          }
        } else {
          await presentSpecial(goalEvt, () => {
            playSound(soundGoal);
            const assisterName = registerHomeGoal(jogador, {
              allowAssist: phraseAllowsAssist(goalPhrase),
            });
            addLog(
              assisterName
                ? `${goalPhrase} Assistência de ${escapeHtml(assisterName)}!${goalNote("user", jogador.name)}`
                : goalPhrase + goalNote("user", jogador.name),
              "log-goal",
            );
          });
        }
      } else {
        if (matchRng.next() < 0.5) {
          homeShotsOnTarget++;
          awaySaves++;
          updateStatsUI();
          playSound(soundMiss);
          const awayKeeper = awayActivePlayers.find(
            (p) => p && !p.isExpelled && isGoalkeeper(p),
          ) || { name: "o goleiro adversário" };
          const oppSaveText = getOppSavePhrase(jogador.name, awayKeeper.name, matchRng);
          addLog(oppSaveText, "log-chance");
          const cornerRoll = matchRng.next() < 0.45;
          // A defesa narrada "pra escanteio" é escanteio na estatística.
          if (!cornerRoll && /escanteio/i.test(oppSaveText)) homeCorners++;
          if (cornerRoll) {
            homeCorners++;
            updateStatsUI();
            addLog(say("cornerWon", {}, matchRng), "log-neutral");

            clearInterval(simInterval);
            setSimControlsDisabled(true);
            try {
              await delay(getEventDelayMs(1500));
              if (!isSimulationActive) return;

              const onPitch = homeActivePlayers.filter((p) => p && !p.isExpelled);
              if (matchRng.next() < 0.15 && onPitch.length > 0) {
                homeShots++;
                homeXG += 0.12;
                homeShotsOnTarget++;
                const fieldPlayers = onPitch.filter((p) => !isGoalkeeper(p));
                const headerPlayer =
                  fieldPlayers.length > 0
                    ? matchRng.pick(fieldPlayers)
                    : onPitch[0];
                await presentSpecial(
                  {
                    kind: EVENT_KINDS.GOL,
                    level: LEVEL_SPECIAL,
                    minute,
                    side: "user",
                    scorer: headerPlayer.name,
                    scorerId: headerPlayer.id,
                    fromCorner: true,
                  },
                  () => {
                    playSound(soundGoal);
                    const assisterName = registerHomeGoal(headerPlayer, {
                      allowAssist: true,
                      assistChance: 0.9,
                    });
                    addLog(
                      `⚽ GOOOOOOOOOOOOOOOOOOOL! Na cobrança de escanteio${assisterName ? ` de ${escapeHtml(assisterName)}` : ""}, ${headerPlayer.name} sobe no terceiro andar e testa pro fundo das redes!${goalNote("user", headerPlayer.name)}`,
                      "log-goal",
                    );
                  },
                  { alreadyPaused: true },
                );
              } else {
                const cornerOutcome = getRandomPhrase(homeCornerOutcomes, {}, matchRng, "corner");
                addLog(cornerOutcome, "log-neutral");
                if (cornerOutcome.includes("trave")) flashStageHighlight("trave", null);
              }
            } finally {
              if (isSimulationActive) {
                setSimControlsDisabled(false);
                if (!isPaused && !isMatchEnded && !(isHalfTime && !secondHalfStarted && startBtn?.style?.display !== "none")) {
                  scheduleSimInterval();
                }
              }
            }
          }
        } else {
          updateStatsUI();
          playSound(soundMiss);
          addLog(getMissPhrase(jogador.name, matchRng), "log-chance");
        }
      }
      updateStatsUI();
    } else if (rand > 100 - chanceProbs.away) {
      const onPitchHome = homeActivePlayers.filter((p) => !p.isExpelled);
      const onPitchAway = awayActivePlayers.filter((p) => !p.isExpelled);

      const goleiros = onPitchHome.filter((p) => isGoalkeeper(p));
      const goleiro =
        goleiros.length > 0
          ? goleiros[0]
          : onPitchHome.length > 0
            ? onPitchHome[0]
            : homeActivePlayers[0];
      let oppAttacker = null;
      if (onPitchAway.length > 0) {
        const randPos = matchRng.next();
        const attackers = onPitchAway.filter((p) =>
          ["CA", "SA", "PE", "PD", "MEI"].includes(p.aptitude?.[0]),
        );
        const midfielders = onPitchAway.filter((p) =>
          ["MC", "ME", "MD", "VOL"].includes(p.aptitude?.[0]),
        );
        const defenders = onPitchAway.filter((p) =>
          ["ZE", "ZD", "LE", "LD"].includes(p.aptitude?.[0]),
        );

        if (randPos < 0.7 && attackers.length > 0) {
          oppAttacker = matchRng.pick(attackers);
        } else if (randPos < 0.9 && midfielders.length > 0) {
          oppAttacker = matchRng.pick(midfielders);
        } else if (defenders.length > 0) {
          oppAttacker = matchRng.pick(defenders);
        } else {
          oppAttacker = matchRng.pick(onPitchAway);
        }
      }

      const oppAttackerName = oppAttacker?.name || "O atacante adversário";
      const oppFinishing =
        oppAttacker?.stats?.fin || oppAttacker?.stats?.sho || 50;
      const isRealKeeper =
        goleiro && (goleiro.aptitude?.[0] === "GL" || goleiro.aptitude?.[0] === "GOL");
      const homeKeeperReflex = isRealKeeper ? goleiro?.stats?.ref || 50 : 40;

      // Duelo: Atacante vs Goleiro (mesma fórmula usada para o usuário).
      const goalChance = shotGoalChance(
        oppFinishing,
        homeKeeperReflex,
        oppAttacker?.currentStamina,
      );

      const awayChanceDelta = goalChance / 100;
      awayShots++;
      awayXG += awayChanceDelta;

      if (matchRng.next() * 100 < goalChance) {
        awayShotsOnTarget++;
        updateStatsUI();
        goleiro.matchRating = Math.max(3.0, (goleiro.matchRating || 6.0) - 0.3);
        const goalPhrase =
          getAwayGoalPhrase(
            currentOpponent.name,
            oppAttackerName,
            awayRedCards,
            homeRedCards,
            matchRng,
          ) + causeOnce("against");
        if (/no escanteio/i.test(goalPhrase)) awayCorners++;
        const goalEvt = {
          kind: EVENT_KINDS.GOL,
          level: LEVEL_SPECIAL,
          minute,
          side: "opp",
          scorer: oppAttackerName,
        };
        if (matchRng.next() < currentReferee.varChance) {
          playSound(soundMiss);
          addLog(goalPhrase, "log-foul");
          clearInterval(simInterval);
          setSimControlsDisabled(true);
          try {
            await delay(getEventDelayMs(2000));
            if (!isSimulationActive) return;
            addLog(
              `📺 VAR EM AÇÃO! Revisão de possível irregularidade no gol de ${oppAttackerName}...`,
              "log-neutral",
            );

            await delay(getEventDelayMs(3000));
            if (!isSimulationActive) return;
            if (matchRng.next() < currentReferee.goalCancelRate) {
              awayShotsOnTarget = Math.max(0, awayShotsOnTarget - 1);
              awayXG = Math.max(0, awayXG - awayChanceDelta);
              updateStatsUI();
              goleiro.matchRating = Math.min(10.0, (goleiro.matchRating || 6.0) + 0.3);
              playSound(soundGoal);
              addLog(
                `❌ UFA! GOL ANULADO! O VAR salva nossa equipe e o placar segue inalterado.`,
                "log-goal",
              );
            } else {
              await presentSpecial(
                { ...goalEvt, varReview: true },
                () => {
                  playSound(soundMiss);
                  const assisterName = registerAwayGoal(oppAttackerName, {
                    allowAssist: phraseAllowsAssist(goalPhrase),
                  });
                  addLog(
                    `✅ GOL CONFIRMADO PELO VAR para o ${currentOpponent.name}${assisterName ? ` (assistência de ${escapeHtml(assisterName)})` : ""}. Que banho de água fria.${goalNote("opp", oppAttackerName)}`,
                    "log-foul",
                  );
                },
                { alreadyPaused: true },
              );
            }
          } finally {
            if (isSimulationActive) {
              setSimControlsDisabled(false);
              if (!isPaused && !isMatchEnded && !(isHalfTime && !secondHalfStarted && startBtn?.style?.display !== "none")) {
                scheduleSimInterval();
              }
            }
          }
        } else {
          await presentSpecial(goalEvt, () => {
            playSound(soundMiss);
            const assisterName = registerAwayGoal(oppAttackerName, {
              allowAssist: phraseAllowsAssist(goalPhrase),
            });
            addLog(
              assisterName
                ? `${goalPhrase} Assistência de ${escapeHtml(assisterName)}.${goalNote("opp", oppAttackerName)}`
                : goalPhrase + goalNote("opp", oppAttackerName),
              "log-foul",
            );
          });
        }
      } else if (matchRng.next() < 0.5) {
        updateStatsUI();
        addLog(
          say("oppMiss", { player: oppAttackerName, away: currentOpponent.name }, matchRng),
          "log-neutral",
        );
      } else {
        awayShotsOnTarget++;
        homeSaves++;
        updateStatsUI();
        playSound(soundGoal);
        goleiro.matchRating = Math.min(10.0, (goleiro.matchRating || 6.0) + 0.4);
        addLog(getSavePhrase(goleiro.name, oppAttackerName, matchRng), "log-chance");
        if (matchRng.next() < 0.45) {
          awayCorners++;
          updateStatsUI();
          addLog(
            say("oppCornerSaved", { away: currentOpponent.name }, matchRng),
            "log-neutral",
          );

          clearInterval(simInterval);
          setSimControlsDisabled(true);
          try {
            await delay(getEventDelayMs(1500));
            if (!isSimulationActive) return;

            const activeAwayCorner = awayActivePlayers.filter((p) => p && !p.isExpelled);
            if (matchRng.next() < 0.15 && activeAwayCorner.length > 0) {
              awayShots++;
              awayXG += 0.12;
              awayShotsOnTarget++;
              const fieldPlayers = activeAwayCorner.filter((p) => !isGoalkeeper(p));
              const headerPlayer =
                fieldPlayers.length > 0
                  ? matchRng.pick(fieldPlayers)
                  : activeAwayCorner[0];
              await presentSpecial(
                {
                  kind: EVENT_KINDS.GOL,
                  level: LEVEL_SPECIAL,
                  minute,
                  side: "opp",
                  scorer: headerPlayer.name,
                  scorerId: headerPlayer.id,
                  fromCorner: true,
                },
                () => {
                  playSound(soundMiss);
                  const assisterName = registerAwayGoal(headerPlayer.name, {
                    allowAssist: true,
                    assistChance: 0.9,
                  });
                  addLog(
                    `⚽ GOOOOOOOL! ${assisterName ? `${escapeHtml(assisterName)} cobra o escanteio na medida pelo ${currentOpponent.name}` : `O ${currentOpponent.name} cobra o escanteio na medida`} e ${headerPlayer.name} sobe livre para marcar!${goalNote("opp", headerPlayer.name)}`,
                    "log-foul",
                  );
                },
                { alreadyPaused: true },
              );
            } else {
              addLog(getRandomPhrase(awayCornerOutcomes, {}, matchRng, "corner"), "log-neutral");
            }
          } finally {
            if (isSimulationActive) {
              setSimControlsDisabled(false);
              if (!isPaused && !isMatchEnded && !(isHalfTime && !secondHalfStarted && startBtn?.style?.display !== "none")) {
                scheduleSimInterval();
              }
            }
          }
        }
      }
      updateStatsUI();
    } else if (rand >= 44 && rand < 53) {
      // Eventos Dinâmicos: Cartões e Lesões (Acontecem esporadicamente)
      if (matchRng.next() > 0.4) {
        const isHome = matchRng.next() > 0.5;
        const onPitch = isHome
          ? homeActivePlayers.filter((px) => !px.isExpelled)
          : awayActivePlayers.filter((px) => !px.isExpelled);
        // Antes esta condição não checava `isHome`: faltas e cartões do
        // adversário eram lançados como do seu time (e, como os IDs se
        // repetem entre elencos, o jogador errado do seu elenco era suspenso).
        if (isHome && onPitch.length > 0) {
          let idx = matchRng.int(0, onPitch.length - 1);
          let p = onPitch[idx];
          homeFouls++;
          let cardRand = matchRng.next();
          // O lance é sorteado antes do relógio chegar nele: se o treinador tirou o jogador
          // durante a contagem, não há cartão para quem já saiu (sem sorteio a mais).
          if (cardRand < 0.30) {
            await waitForClockB();
            if (p.substitutedOut) cardRand = 1;
          }
          const hasYellow = homeCards.some((c) => c.id === p.id && c.type === "yellow");
          if (cardRand >= 0.025 && cardRand < 0.30 && hasYellow) {
            await presentSpecial(
              {
                kind: EVENT_KINDS.EXPULSAO,
                level: LEVEL_SPECIAL,
                minute,
                side: "user",
                player: p.name,
                playerId: p.id,
              },
              () => {
                addLog(
                  `🟨🟥 SEGUNDO AMARELO! ${p.name} já tinha cartão e acaba expulso!`,
                  "log-card-red",
                );
                p.matchRating = Math.max(2.0, (p.matchRating || 6.0) - 1.0);
                const wasCaptain = Boolean(p.captain);
                p.captain = false;
                p.isExpelled = true;
                homeRedCards++;
                homeCards.push(stampMinute({ id: p.id, name: p.name, type: "red" }));
                // Capitão só muda por escolha do treinador: avisa, não repassa sozinho.
                if (wasCaptain)
                  addLog(
                    `<span class="pc-captain" title="Capitão">C</span> ${p.name} era o capitão: escolha o novo no Banco.`,
                    "log-neutral",
                  );
                renderSubLists();
                triggerMatchAlertPause(
                  isGoalkeeper(p)
                    ? `${uiIcon("card-red", 15)} <strong>GOLEIRO EXPULSO (${escapeHtml(p.name)})!</strong> Jogo pausado: escolha 1 jogador de linha no campo e seu goleiro reserva no Banco (ele entrará direto no GOL).`
                    : `${uiIcon("card-red", 15)} <strong>EXPULSÃO (${escapeHtml(p.name)})!</strong> Jogo pausado para reorganizar o time no campinho ou fazer substituições.`,
                );
              },
            );
            cardRand = 1;
          }
          if (cardRand < 0.025) {
            playSound(soundMiss);
            addLog(
              `🟥 RUA! CARTÃO VERMELHO PARA ${p.name}! Entrada dura e o árbitro expulsa o nosso jogador!`,
              "log-card-red",
            );
            if (matchRng.next() < currentReferee.varChance) {
              clearInterval(simInterval);
              setSimControlsDisabled(true);
              let expelledByVar = false;
              try {
                await delay(getEventDelayMs(2000));
                if (!isSimulationActive) return;
                addLog(
                  `📺 VAR CHAMOU! O árbitro vai à cabine revisar a expulsão de ${p.name}...`,
                  "log-neutral",
                );

                await delay(getEventDelayMs(3000));
                if (!isSimulationActive) return;
                if (matchRng.next() < currentReferee.cardCancelRate) {
                  homeCards.push(stampMinute({ id: p.id, name: p.name, type: "yellow" }));
                  if (hasYellow) {
                    await presentSpecial(
                      {
                        kind: EVENT_KINDS.EXPULSAO,
                        level: LEVEL_SPECIAL,
                        minute,
                        side: "user",
                        player: p.name,
                        playerId: p.id,
                        varReview: true,
                      },
                      () => {
                        p.matchRating = Math.max(2.0, (p.matchRating || 6.0) - 1.0);
                        const wasCaptain = Boolean(p.captain);
                        p.captain = false;
                        p.isExpelled = true;
                        expelledByVar = true;
                        homeRedCards++;
                        homeCards.push(stampMinute({ id: p.id, name: p.name, type: "red" }));
                        addLog(
                          `🟨🟥 VAR retira o vermelho direto, mas como ${p.name} já tinha amarelo, leva o 2º amarelo e é expulso!`,
                          "log-card-red",
                        );
                        // Capitão só muda por escolha do treinador: avisa, não repassa sozinho.
                        if (wasCaptain)
                          addLog(
                            `<span class="pc-captain" title="Capitão">C</span> ${p.name} era o capitão: escolha o novo no Banco.`,
                            "log-neutral",
                          );
                        renderSubLists();
                      },
                      { alreadyPaused: true },
                    );
                  } else {
                    addLog(
                      `🟨 EXPULSÃO ANULADA! O árbitro retira o vermelho e aplica apenas o amarelo para ${p.name}! Ele segue em campo!`,
                      "log-card-yellow",
                    );
                    p.matchRating = Math.max(3.0, (p.matchRating || 6.0) - 0.5);
                  }
                } else {
                  await presentSpecial(
                    {
                      kind: EVENT_KINDS.EXPULSAO,
                      level: LEVEL_SPECIAL,
                      minute,
                      side: "user",
                      player: p.name,
                      playerId: p.id,
                      varReview: true,
                    },
                    () => {
                      addLog(
                        `🟥 EXPULSÃO CONFIRMADA PELO VAR! O time fica com um a menos!`,
                        "log-card-red",
                      );
                      p.matchRating = Math.max(2.0, (p.matchRating || 6.0) - 1.5);
                      const wasCaptain = Boolean(p.captain);
                      p.captain = false;
                      p.isExpelled = true;
                      expelledByVar = true;
                      homeRedCards++;
                      homeCards.push(stampMinute({ id: p.id, name: p.name, type: "red" }));
                      // Capitão só muda por escolha do treinador: avisa, não repassa sozinho.
                      if (wasCaptain)
                        addLog(
                          `<span class="pc-captain" title="Capitão">C</span> ${p.name} era o capitão: escolha o novo no Banco.`,
                          "log-neutral",
                        );
                      renderSubLists();
                    },
                    { alreadyPaused: true },
                  );
                }
              } finally {
                if (isSimulationActive) {
                  setSimControlsDisabled(false);
                  if (expelledByVar) {
                    triggerMatchAlertPause(
                      isGoalkeeper(p)
                        ? `${uiIcon("card-red", 15)} <strong>GOLEIRO EXPULSO (${escapeHtml(p.name)})!</strong> Jogo pausado: escolha 1 jogador de linha no campo e seu goleiro reserva no Banco (ele entrará direto no GOL).`
                        : `${uiIcon("card-red", 15)} <strong>EXPULSÃO (${escapeHtml(p.name)})!</strong> Jogo pausado para reorganizar o time no campinho ou fazer substituições.`,
                    );
                  } else if (!isPaused && !isMatchEnded && !(isHalfTime && !secondHalfStarted && startBtn?.style?.display !== "none")) {
                    scheduleSimInterval();
                  }
                }
              }
            } else {
              await presentSpecial(
                {
                  kind: EVENT_KINDS.EXPULSAO,
                  level: LEVEL_SPECIAL,
                  minute,
                  side: "user",
                  player: p.name,
                  playerId: p.id,
                },
                () => {
                  addLog(`O time fica com um a menos!`, "log-card-red");
                  p.matchRating = Math.max(2.0, (p.matchRating || 6.0) - 1.5);
                  const wasCaptain = Boolean(p.captain);
                  p.captain = false;
                  p.isExpelled = true;
                  homeRedCards++;
                  homeCards.push(stampMinute({ id: p.id, name: p.name, type: "red" }));
                  // Capitão só muda por escolha do treinador: avisa, não repassa sozinho.
                  if (wasCaptain)
                    addLog(
                      `<span class="pc-captain" title="Capitão">C</span> ${p.name} era o capitão: escolha o novo no Banco.`,
                      "log-neutral",
                    );
                  renderSubLists();
                  triggerMatchAlertPause(
                    isGoalkeeper(p)
                      ? `${uiIcon("card-red", 15)} <strong>GOLEIRO EXPULSO (${escapeHtml(p.name)})!</strong> Jogo pausado: escolha 1 jogador de linha no campo e seu goleiro reserva no Banco (ele entrará direto no GOL).`
                      : `${uiIcon("card-red", 15)} <strong>EXPULSÃO (${escapeHtml(p.name)})!</strong> Jogo pausado para reorganizar o time no campinho ou fazer substituições.`,
                  );
                },
              );
            }
          } else if (cardRand < 0.30) {
            p.matchRating = Math.max(3.0, (p.matchRating || 6.0) - 0.5);
            homeCards.push(stampMinute({ id: p.id, name: p.name, type: "yellow" }));
            addLog(
              `🟨 ${say("yellow", { player: p.name }, matchRng)}`,
              "log-card-yellow",
            );
            flashStageHighlight("amarelo", p.name);
          } else if (cardRand < 1) {
            addLog(
              say("foul", { player: p.name }, matchRng),
              "log-foul",
            );
          }
          updateStatsUI();
        } else if (!isHome && onPitch.length > 0) {
          let idx = matchRng.int(0, onPitch.length - 1);
          let p = onPitch[idx];
          awayFouls++;
          let cardRand = matchRng.next();
          const hasYellow = awayCards.some((c) => c.id === p.id && c.type === "yellow");
          if (cardRand >= 0.025 && cardRand < 0.30 && hasYellow) {
            await presentSpecial(
              {
                kind: EVENT_KINDS.EXPULSAO,
                level: LEVEL_SPECIAL,
                minute,
                side: "opp",
                player: p.name,
                playerId: p.id,
              },
              () => {
                addLog(
                  `🟨🟥 SEGUNDO AMARELO para ${p.name} do ${currentOpponent.name}! Estão com um a menos!`,
                  "log-card-red",
                );
                p.isExpelled = true;
                awayRedCards++;
                awayCards.push(stampMinute({ id: p.id, name: p.name, type: "red" }));
              },
            );
            cardRand = 1;
          }
          if (cardRand < 0.025) {
            playSound(soundGoal);
            addLog(
              `🟥 EXPULSO! ${p.name} do ${currentOpponent.name} faz falta violenta e leva o vermelho direto!`,
              "log-card-red",
            );
            if (matchRng.next() < currentReferee.varChance) {
              clearInterval(simInterval);
              setSimControlsDisabled(true);
              try {
                await delay(getEventDelayMs(2000));
                if (!isSimulationActive) return;
                addLog(
                  `📺 VAR CHAMOU! O árbitro revisa o cartão vermelho de ${p.name}...`,
                  "log-neutral",
                );

                await delay(getEventDelayMs(3000));
                if (!isSimulationActive) return;
                if (matchRng.next() < currentReferee.cardCancelRate) {
                  awayCards.push(stampMinute({ id: p.id, name: p.name, type: "yellow" }));
                  if (hasYellow) {
                    await presentSpecial(
                      {
                        kind: EVENT_KINDS.EXPULSAO,
                        level: LEVEL_SPECIAL,
                        minute,
                        side: "opp",
                        player: p.name,
                        playerId: p.id,
                        varReview: true,
                      },
                      () => {
                        p.isExpelled = true;
                        awayRedCards++;
                        awayCards.push(stampMinute({ id: p.id, name: p.name, type: "red" }));
                        addLog(
                          `🟨🟥 VAR retira o vermelho direto, mas ${p.name} já tinha amarelo e é expulso!`,
                          "log-card-red",
                        );
                      },
                      { alreadyPaused: true },
                    );
                  } else {
                    addLog(
                      `🟨 CARTÃO CANCELADO! O árbitro retira o vermelho e aplica só o amarelo para ${p.name}. Ele continua na partida!`,
                      "log-card-yellow",
                    );
                  }
                } else {
                  await presentSpecial(
                    {
                      kind: EVENT_KINDS.EXPULSAO,
                      level: LEVEL_SPECIAL,
                      minute,
                      side: "opp",
                      player: p.name,
                      playerId: p.id,
                      varReview: true,
                    },
                    () => {
                      addLog(
                        `🟥 DECISÃO MANTIDA PELO VAR! ${p.name} vai para o chuveiro mais cedo! Estão com um a menos!`,
                        "log-card-red",
                      );
                      p.isExpelled = true;
                      awayRedCards++;
                      awayCards.push(stampMinute({ id: p.id, name: p.name, type: "red" }));
                    },
                    { alreadyPaused: true },
                  );
                }
              } finally {
                if (isSimulationActive) {
                  setSimControlsDisabled(false);
                  if (!isPaused && !isMatchEnded && !(isHalfTime && !secondHalfStarted && startBtn?.style?.display !== "none")) {
                    scheduleSimInterval();
                  }
                }
              }
            } else {
              await presentSpecial(
                {
                  kind: EVENT_KINDS.EXPULSAO,
                  level: LEVEL_SPECIAL,
                  minute,
                  side: "opp",
                  player: p.name,
                  playerId: p.id,
                },
                () => {
                  addLog(`Estão com um a menos!`, "log-card-red");
                  p.isExpelled = true;
                  awayRedCards++;
                  awayCards.push(stampMinute({ id: p.id, name: p.name, type: "red" }));
                },
              );
            }
          } else if (cardRand < 0.30) {
            awayCards.push(stampMinute({ id: p.id, name: p.name, type: "yellow" }));
            addLog(
              `🟨 ${say("oppYellow", { player: p.name, away: currentOpponent.name }, matchRng)}`,
              "log-card-yellow",
            );
            flashStageHighlight("amarelo", p.name);
          } else if (cardRand < 1) {
            addLog(
              say("oppFoul", { player: p.name, away: currentOpponent.name }, matchRng),
              "log-foul",
            );
          }
          updateStatsUI();
        }
      } else {
        let isHome = matchRng.next() > 0.5;
        let targetPlayers = (isHome ? homeActivePlayers : awayActivePlayers).filter(
          (px) => px && !px.isExpelled && !homeInjuriesList.some((inj) => isHome && inj.id === px.id),
        );
        if (targetPlayers.length > 0) {
          let sortedPlayers = [...targetPlayers].sort(
            (a, b) => a.currentStamina - b.currentStamina,
          );
          let p = matchRng.pick(sortedPlayers.slice(0, 3));

          let riskFactor = 1;
          if (p.currentStamina < 50) riskFactor = 2;
          if (p.currentStamina < 30) riskFactor = 4;
          if (p.currentStamina < 15) riskFactor = 6;

          const injuryRoll = minute >= 5 && matchRng.next() * 10 < riskFactor;
          // O lance é sorteado antes do relógio chegar nele: quem o treinador tirou durante
          // a contagem já está no banco, sem lesão nem cansaço em campo (sem sorteio a mais).
          if (isHome) await waitForClockB();
          if (isHome && p.substitutedOut) {
            // nada a narrar
          } else if (injuryRoll) {
            if (isGoalkeeper(p)) return;

            p.currentStamina = Math.max(5, p.currentStamina - 10);
            p.isInjured = true;
            if (isHome) {
              homeInjuriesList.push({ id: p.id, name: p.name });
              homeFitnessTracker[p.id] = p.currentStamina;
              playSound(soundWhistle);
              addLog(
                `🚑 LESÃO MUSCULAR! O esforço pesou. ${p.name} sente uma fisgada e desaba no gramado!`,
                "log-injury",
              );
              const injSlotIdx = homeActivePlayers.indexOf(p);
              triggerMatchAlertPause(
                homeSubs < 5
                  ? `${uiIcon("medical", 15)} <strong>JOGO PAUSADO — LESÃO!</strong> ${escapeHtml(p.name)} se machucou e já está selecionado no campo. Escolha um reserva no Banco para substituí-lo ou clique em Retomar.`
                  : `${uiIcon("medical", 15)} <strong>JOGO PAUSADO — LESÃO!</strong> ${escapeHtml(p.name)} se machucou (5 substituições já utilizadas). Ajuste o time ou clique em Retomar.`,
                homeSubs < 5 ? injSlotIdx : -1,
              );
            } else {
              addLog(
                `🚑 Jogo parado! ${p.name} do ${currentOpponent.name} sentiu uma lesão muscular por desgaste.`,
                "log-injury",
              );
            }
          } else {
            const lossAmount = isGoalkeeper(p) ? 1 : 5;
            p.currentStamina = Math.max(5, p.currentStamina - lossAmount);
            if (isHome) homeFitnessTracker[p.id] = p.currentStamina;
            if ((minute >= 35 && p.currentStamina <= 75) || p.currentStamina <= 65) {
              addLog(
                `😰 ${say("tired", { player: p.name }, matchRng)}`,
                "log-chance",
              );
              flashStageHighlight("exaustao", p.name);
            }
          }
        }
      }
    } else if (rand >= 53 && rand < 72) {
      if (matchRng.next() > 0.3) {
        const pl = (n, sing, plur) => `${n} ${n === 1 ? sing : plur}`;
        const totalTackles = homeTackles + awayTackles;
        const totalFouls = homeFouls + awayFouls;
        const totalCrosses = homeCrosses + awayCrosses;
        const totalOffsides = homeOffsides + awayOffsides;
        const leader = homeScore > awayScore ? userTeamName : currentOpponent.name;
        const late = minute >= 70;
        const talk =
          homeScore === awayScore
            ? late
              ? "O empate vai ficando no placar e quem errar agora paga caro."
              : "Jogo muito estudado: ninguém quer dar o primeiro espaço."
            : late
              ? `O relógio joga a favor do ${leader}, que administra a vantagem.`
              : `O ${leader} controla o jogo com o placar na mão.`;
        // Mesmos oito assuntos e mesmo sorteio de sempre; "ok" cala o que desmentiria o jogo.
        const recentAction = homeShots + awayShots !== shotsAtLanceStart || minute - lastShotMinute < 10;
        const statComments = [
          { ok: true, say: homePossession >= 55
            ? [`O jogo passa pelos nossos pés: ${homePossession}% de posse de bola.`, `Quem dita o jogo somos nós, com ${homePossession}% de posse.`]
            : homePossession <= 45
              ? [`O adversário tem mais a bola: ${100 - homePossession}% de posse para eles.`, `Corremos atrás da bola neste momento: só ${homePossession}% de posse.`]
              : [`Meio-campo muito disputado: ${homePossession}% de posse para nós, ${100 - homePossession}% para eles.`, `Ninguém é dono da bola: posse de ${homePossession}% a ${100 - homePossession}%.`] },
          { ok: totalTackles >= 3, say: [`As defesas estão levando a melhor até aqui: já são ${totalTackles} desarmes na partida.`, `Muita disputa no chão: ${homeTackles} desarmes nossos e ${awayTackles} deles.`] },
          { ok: homePasses > 0 && awayPasses > 0, say: [`O toque de bola dita o ritmo: ${pl(homePasses, "passe nosso", "passes nossos")} contra ${awayPasses} do adversário.`, `Já trocamos ${pl(homePasses, "passe", "passes")} na partida; eles, ${awayPasses}.`] },
          { ok: totalFouls >= 6, say: [`Partida muito pegada! Já são ${totalFouls} faltas marcadas por ${currentReferee.name}.`, `O apito não para: ${totalFouls} faltas até agora.`] },
          { ok: !recentAction && homeShots > 0, say: [`Pouca emoção nas áreas nestes minutos. São ${pl(homeShots, "finalização nossa", "finalizações nossas")} contra ${awayShots} deles.`, `O jogo esfriou um pouco. Em finalizações, ${homeShots} nossas e ${awayShots} deles.`] },
          { ok: totalCrosses >= 6, say: [`Muitas bolas alçadas na área: já são ${totalCrosses} cruzamentos.`, `O caminho tem sido pelos lados: ${totalCrosses} cruzamentos na partida.`] },
          { ok: totalOffsides >= 3, say: [`As linhas defensivas estão altas: ${totalOffsides} impedimentos até agora.`, `O assistente trabalha bastante: ${totalOffsides} impedimentos marcados.`] },
          { ok: !recentAction, say: [talk] },
        ];
        const comment = pickNoRepeat(matchRng, statComments, "statComments");
        const spoken = comment.say[statTurn++ % comment.say.length];
        if (comment.ok && !/(^|\D)0 (desarmes|passes)/.test(spoken)) addLog(`🎙️ Narrador: "${spoken}"`, "log-neutral");
      }
    }
    if (!whistleAtEnd && stoppageMinute === 0 && minute !== 45 && minute !== 90) {
      let auxStatsChanged = false;
      if (auxStatsRng.next() < 0.48) {
        const homeFoulBias =
          userTactics.marking === "tight" || userTactics.pressure === "high"
            ? 0.56
            : userTactics.marking === "zone"
              ? 0.44
              : 0.5;
        if (auxStatsRng.next() < homeFoulBias) homeFouls++;
        else awayFouls++;
        auxStatsChanged = true;
      }
      if (auxStatsRng.next() < 0.24) {
        const homeCornerBias = Math.max(0.25, Math.min(0.75, homePossession / 100));
        if (auxStatsRng.next() < homeCornerBias) {
          if (homeCorners === homeCornersAtLanceStart) {
            homeCorners++;
            addLog(
              say("cornerDeflected", {}, matchRng),
              "log-neutral",
            );
            auxStatsChanged = true;
          }
        } else if (awayCorners === awayCornersAtLanceStart) {
          awayCorners++;
          addLog(
            say("oppCornerDeflected", { away: currentOpponent.name }, matchRng),
            "log-neutral",
          );
          auxStatsChanged = true;
        }
      }
      if (auxStatsChanged) updateStatsUI();
    }
    renderSubLists();
  };

  let statTurn = 0;
  let shotsAtLanceStart = 0;
  let homeCornersAtLanceStart = 0;
  let awayCornersAtLanceStart = 0;
  let lastShotMinute = -99;
  const runMinute = async () => {
    const fromMinute = minute;
    shotsAtLanceStart = homeShots + awayShots;
    homeCornersAtLanceStart = homeCorners;
    awayCornersAtLanceStart = awayCorners;
    const tacticsSnapshot = Object.freeze({
      style: currentPlaystyle,
      posture: userTactics.posture,
      pressure: userTactics.pressure,
      rhythm: userTactics.rhythm,
      marking: userTactics.marking,
    });
    lanceChanceProbs = null;
    lanceCapture = lanceRegisterEnabled ? [] : null;
    lancePreview = lanceRegisterEnabled ? { from: fromMinute, tactics: tacticsSnapshot } : null;
    try {
      await runMinuteImpl();
    } finally {
      if (homeShots + awayShots !== shotsAtLanceStart) lastShotMinute = minute;
      if (lanceRegisterEnabled) {
        const cut =
          (isHalfTime && !secondHalfStarted && stoppageMinute >= firstHalfAdded) ||
          isMatchEnded;
        lanceRegisters.push(
          Object.freeze({
            from: fromMinute,
            to: minute,
            stoppage: stoppageMinute,
            whistle: Boolean(cut),
            possession: homePossession,
            chance: Object.freeze({
              user: lanceChanceProbs ? lanceChanceProbs.home : null,
              opp: lanceChanceProbs ? lanceChanceProbs.away : null,
            }),
            tactics: tacticsSnapshot,
            score: Object.freeze({ user: homeScore, opp: awayScore }),
            reds: Object.freeze({ user: homeRedCards, opp: awayRedCards }),
            events: Object.freeze(cut ? [] : [...(lanceCapture || [])]),
          }),
        );
      }
      lanceCapture = null;
      lanceChanceProbs = null;
      lancePreview = null;
    }
  };

  const stepMinute = async () => {
    clockInstant = true;
    revealBuffer = { logs: [], sounds: [], after: [] };
    try {
      await runMinute();
    } finally {
      clockMinute = minute;
      clockStoppage = stoppageMinute;
      flushReveal();
      clockInstant = false;
    }
  };

  startBtn.onclick = () => {
    logInfo("MATCH", `Apito inicial acionado (halfTime=${isHalfTime}, minute=${minute})`);
    if (opponentSelect) opponentSelect.disabled = true;
    isPaused = false;
    userPaused = false;
    // Frase do apito conforme o momento: início, volta do intervalo ou retomada
    // depois de uma parada (expulsão, lesão, pausa). Só texto; o motor não muda.
    const restartKind = !kickedOff ? "kickoff" : isHalfTime && !secondHalfStarted ? "second-half" : "resume";
    kickedOff = true;
    if (isHalfTime && !secondHalfStarted) {
      secondHalfStarted = true;
      minute = 45;
      stoppageMinute = 0;
      clockMinute = 45;
      clockStoppage = 0;
    }
    clearSelection();
    startBtn.style.display = "none";
    const exitBtn = document.getElementById("closeSimBtn");
    if (exitBtn) exitBtn.style.display = "none";
    pauseSimBtn.style.display = "block";
    setIconLabel(pauseSimBtn, "pause", "Pausar");
    pauseSimBtn.style.background = "var(--warning)";
    pauseSimBtn.style.color = "#000";
    setSimControlsDisabled(false);
    renderSubLists();
    hideMatchCard();
    playSound(soundWhistle);
    renderClock();
    addLog(
      {
        kickoff: () => { const [home, away] = byVenue(userTeamName, currentOpponent.name); return say("kickoff", { home, away }, matchRng); },
        "second-half": () => say("secondHalf", {}, matchRng),
        resume: () => "Bola rolando de novo! O jogo recomeça.",
      }[restartKind](),
      "log-neutral",
      // Retomada é ação do usuário: aparece na hora, fora do buffer do lance.
      { immediate: restartKind === "resume" },
    );
    scheduleSimInterval();
  };
  const closeSimBtnEl = document.getElementById("closeSimBtn");
  closeSimBtnEl.style.display = "";
  closeSimBtnEl.onclick = async () => {
    clearInterval(simInterval);
    if (currentMatchMinute() > 0 && !isMatchEnded) {
      const proceed = await showCustomModal(
        `O jogo está rolando aos ${formatMatchMinute(minute, stoppageMinute)} com o placar de ${scoreText()}. Se você sair agora, todo o progresso, gols e estatísticas desta partida serão perdidos. Deseja realmente abandonar o jogo?`,
        "confirm",
        "btn-danger",
      );
      if (!proceed) {
        const waitingHalfTimeRestart =
          isHalfTime && !secondHalfStarted && startBtn.style.display !== "none";
        if (!waitingHalfTimeRestart && !isPaused && isSimulationActive) {
          scheduleSimInterval();
        }
        return;
      }
    }
    closeSimulationView();
  };

  // Inicialização Visual completa ANTES de exibir a tela de simulação (evita flash genérico)
  renderSubLists();
  updateStatsUI();
  renderClock(0);
  startBtn.style.display = "block";
  switchMainView("simulation");
  return {
    seed: matchSeed,
    stepMinute,
    getClockMinute: () => clockMinute,
    getClockHistory: () => [...clockHistory],
    getClockState: () => ({
      minute: clockMinute,
      stoppage: clockStoppage,
      target: clockTargetB,
      targetStep: clockTargetStep,
      buffering: revealBuffer !== null,
      instant: clockInstant,
      paused: isPaused,
      halfTime: isHalfTime,
      ended: isMatchEnded,
      holdingSpecial: stagePresenter?.isHolding?.() || false,
    }),
    getLanceRegisters: () => [...lanceRegisters],
    getSnapshot: () => ({
      seed: matchSeed,
      minute,
      stoppageMinute,
      firstHalfAdded,
      secondHalfAdded,
      isHalfTime,
      isMatchEnded,
      homeScore,
      awayScore,
      referee: currentReferee?.name || null,
      homeScorers: [...homeScorers],
      awayScorers: [...awayScorers],
      homeAssists: [...homeAssists],
      awayAssists: [...awayAssists],
      homeCards: [...homeCards],
      awayCards: [...awayCards],
      homeInjuries: [...homeInjuriesList],
      substitutions: substitutions.map((sub) => ({ ...sub })),
      homeRatings: Object.fromEntries(
        [...homeActivePlayers, ...homeBench]
          .filter((p) => p && homePlayedIds.has(p.id))
          .map((p) => [p.name, Number((p.matchRating || 6.0).toFixed(1))]),
      ),
      stats: {
        homePossession,
        awayPossession: 100 - homePossession,
        homeShots,
        awayShots,
        homeShotsOnTarget,
        awayShotsOnTarget,
        homePasses,
        awayPasses,
        homePassesCompleted,
        awayPassesCompleted,
        homeCorners,
        awayCorners,
        homeOffsides,
        awayOffsides,
        homeFouls,
        awayFouls,
        homeTackles,
        awayTackles,
        homeSaves,
        awaySaves,
        homeXG: Number(homeXG.toFixed(2)),
        awayXG: Number(awayXG.toFixed(2)),
      },
      logs: [...logEntries],
      tacticalNotes: [...tacticalNotes],
    }),
    stop: closeSimulationView,
  };
  } finally {
    _openingMatch = false;
  }
}

export async function openFIFAMatchSimulation(fifaEvent, coachInfo) {
  coachInfo = coachInfo || (await Storage.getCoachInfo()) || { currentDate: "2025-09-02" };
  const isTournament = fifaEvent.type === "tournament";
  const tournamentKind =
    fifaEvent.tournamentKind || (isTournament ? "continental" : "qualifiers");
  const isFemale = coachInfo.gender === "female";

  const intlData = await getOrInitInternationalData();
  const userNationObj = resolveNation(coachInfo.nationalTeam);
  const userNatCode = userNationObj?.code || null;

  const clubCallUps = await detectClubCallUps(
    squad,
    intlData,
    isFemale,
    userNatCode,
  );
  intlData.lastCallUps = clubCallUps.map((c) => ({
    playerId: c.player.id,
    name: c.player.name,
    nationCode: c.nation.code,
    nationName: c.nation.name,
    isStarter: c.isStarter,
    date: coachInfo.currentDate,
  }));

  const overlay = document.createElement("div");
  overlay.id = "fifaSimOverlay";
  overlay.style.cssText = `
    position: fixed;
    top: 0;
    left: 0;
    width: 100vw;
    height: 100vh;
    background: rgba(15, 23, 42, 0.98);
    backdrop-filter: blur(12px);
    z-index: 11000;
    display: flex;
    justify-content: center;
    align-items: center;
    overflow-y: auto;
    color: #fff;
    font-family: var(--font-sans);
    padding: 24px;
    box-sizing: border-box;
  `;

  const plan = generateConfederationMatchday(
    fifaEvent.type,
    tournamentKind,
    intlData,
    careerRNG("intl-matchday", coachInfo.currentDate, fifaEvent.type, tournamentKind),
  );
  const confedKeys = Object.keys(CONFEDERATIONS);
  let activeConfedFilter =
    plan.mode === "continental"
      ? userNationObj?.confed ||
        (coachInfo.calendarType === "br" ? "CONMEBOL" : "UEFA")
      : "ALL";
  let currentRoundIdx = 0;
  let currentPhaseIdx = 0;
  const maxPhases =
    plan.mode === "world_cup"
      ? plan.phases.length
      : plan.mode === "continental"
        ? 3
        : 0;

  const simulationHistory = [];
  const coachRoundResults = [];

  const container = document.createElement("div");
  container.style.cssText = `
    width: 100%;
    max-width: 920px;
    max-height: 92vh;
    overflow-y: auto;
    background: #0f0f0f;
    border: 1px solid rgba(245, 158, 11, 0.3);
    border-radius: 16px;
    padding: 26px;
    box-shadow: 0 20px 40px rgba(0, 0, 0, 0.6), inset 0 1px 0 rgba(255,255,255,0.05);
    display: flex;
    flex-direction: column;
    gap: 16px;
  `;
  overlay.appendChild(container);
  document.body.appendChild(overlay);

  const nationFlagHtml = (code, size = 20) => {
    const nat = getNationByCode(code);
    if (!nat?.iso) return uiIcon("globe", 15);
    return `<img src="https://flagcdn.com/${size}x${Math.round(size * 0.75)}/${nat.iso}.png" alt="${escapeHtml(nat.code)}" onerror="this.style.display='none'" style="width:${size}px;height:auto;border-radius:2px;vertical-align:middle;">`;
  };

  const nationLabel = (code) => escapeHtml(getNationByCode(code)?.name || code);

  function renderClubCallUpBanner() {
    if (clubCallUps.length === 0) {
      return `
        <div style="background:rgba(16,185,129,0.08);border:1px solid rgba(16,185,129,0.25);border-radius:10px;padding:10px 14px;font-size:0.8rem;color:#a7f3d0;">
          <strong>Seu Clube na Data FIFA:</strong> Nenhum atleta do seu elenco foi convocado nesta janela — todo o elenco descansará para 100% de energia.
        </div>
      `;
    }
    const chips = clubCallUps
      .map((c) => {
        const roleTag = c.isStarter ? "Titular" : "Reserva";
        const tagBg = c.isStarter
          ? "rgba(245,158,11,0.22);color:#fbbf24"
          : "rgba(148,163,184,0.18);color:#cbd5e1";
        return `
          <span style="display:inline-flex;align-items:center;gap:6px;background:var(--surface-2);border:1px solid var(--border-strong);border-radius:999px;padding:4px 10px;font-size:0.75rem;">
            ${nationFlagHtml(c.nation.code, 16)}
            <strong>${escapeHtml(c.player.name)}</strong>
            <span style="color:#888;">(${escapeHtml(c.nation.code)})</span>
            <span style="padding:1px 6px;border-radius:999px;font-size:0.7rem;font-weight:700;background:${tagBg};">${roleTag}</span>
          </span>
        `;
      })
      .join("");
    return `
      <div style="background:rgba(245,158,11,0.07);border:1px solid rgba(245,158,11,0.25);border-radius:10px;padding:10px 14px;">
        <div style="font-size:0.78rem;font-weight:800;color:var(--accent);margin-bottom:7px;text-transform:uppercase;">
          Convocados do Seu Clube (${clubCallUps.length})
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;">${chips}</div>
      </div>
    `;
  }

  function renderHeader() {
    const yearStr = String(coachInfo.currentDate || "2024").split("-")[0];
    const kindLabel =
      tournamentKind === "world_cup"
        ? "Copa do Mundo"
        : tournamentKind === "continental"
          ? "Torneios Continentais"
          : tournamentKind === "nations_league"
            ? "Liga das Nações"
            : tournamentKind === "friendlies"
              ? "Amistosos FIFA"
              : "Eliminatórias por Confederação";
    container.innerHTML = `
      <div style="display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid rgba(245, 158, 11, 0.2); padding-bottom: 14px; gap: 12px; flex-wrap: wrap;">
        <div style="display: flex; align-items: center; gap: 12px;">
          <div style="width: 48px; height: 48px; background: rgba(245,158,11,0.1); border-radius: 50%; display: flex; align-items: center; justify-content: center; border: 1px solid var(--accent); color: var(--accent);">
            <i data-lucide="globe" style="width: 26px; height: 26px;"></i>
          </div>
          <div>
            <h2 style="margin: 0; font-size: 1.45rem; color: #fff; font-weight: 800; letter-spacing: 0.4px;">DATA FIFA &bull; SELEÇÕES</h2>
            <div style="font-size: 0.82rem; color: var(--accent); margin-top: 2px; font-weight: 700; text-transform: uppercase;">
              ${escapeHtml(fifaEvent.name)} &bull; ${escapeHtml(kindLabel)}
            </div>
          </div>
        </div>
        <div style="text-align: right;">
          <div style="font-size: 0.7rem; color: #888;">ANO / JANELA</div>
          <div style="font-size: 1.05rem; font-weight: 800; color: #fff;">${escapeHtml(yearStr)}</div>
        </div>
      </div>
      <p style="color: #bbb; font-size: 0.86rem; line-height: 1.45; margin: 0;">
        ${escapeHtml(fifaEvent.desc || "")}
      </p>
      ${renderClubCallUpBanner()}
    `;
  }

  function getDisplayContext() {
    if (plan.mode === "short") {
      const roundObj = plan.rounds[currentRoundIdx];
      return {
        title: roundObj.name,
        matches: roundObj.matches || [],
        confedChampion: null,
      };
    }
    if (plan.mode === "world_cup") {
      const phaseObj = plan.phases[currentPhaseIdx];
      return {
        title: phaseObj.name,
        matches: phaseObj.matches || [],
        confedChampion: null,
      };
    }
    const tourney =
      plan.confedTournaments[activeConfedFilter] ||
      plan.confedTournaments.CONMEBOL;
    const phaseObj = tourney?.phases?.[currentPhaseIdx];
    if (!phaseObj) {
      const lastPhase = tourney?.phases?.[tourney.phases.length - 1];
      const finalMatch = lastPhase?.matches?.[0];
      return {
        title: `${tourney?.title || activeConfedFilter} — Concluído`,
        matches: [],
        confedChampion: finalMatch?.winnerCode || null,
      };
    }
    return {
      title: phaseObj.name,
      matches: phaseObj.matches || [],
      confedChampion: null,
    };
  }

  function getAllActiveMatchesForCurrentStep() {
    if (plan.mode === "short") {
      return plan.rounds[currentRoundIdx]?.matches || [];
    }
    if (plan.mode === "world_cup") {
      return plan.phases[currentPhaseIdx]?.matches || [];
    }
    const all = [];
    confedKeys.forEach((ck) => {
      const t = plan.confedTournaments[ck];
      const phase = t?.phases?.[currentPhaseIdx];
      if (phase && Array.isArray(phase.matches)) {
        phase.matches.forEach((m) => all.push(m));
      }
    });
    return all;
  }

  function advanceKnockoutRound() {
    if (plan.mode === "world_cup") {
      const cur = plan.phases[currentPhaseIdx];
      const next = plan.phases[currentPhaseIdx + 1];
      if (cur && next) {
        next.matches = [];
        for (let i = 0; i + 1 < cur.matches.length; i += 2) {
          next.matches.push({
            homeCode: cur.matches[i].winnerCode || cur.matches[i].homeCode,
            awayCode:
              cur.matches[i + 1].winnerCode || cur.matches[i + 1].homeCode,
            confed: "WORLD",
          });
        }
      }
      currentPhaseIdx++;
      return;
    }

    if (plan.mode === "continental") {
      confedKeys.forEach((ck) => {
        const t = plan.confedTournaments[ck];
        const cur = t?.phases?.[currentPhaseIdx];
        const next = t?.phases?.[currentPhaseIdx + 1];
        if (cur && next && Array.isArray(cur.matches) && cur.matches.length > 0) {
          next.matches = [];
          for (let i = 0; i + 1 < cur.matches.length; i += 2) {
            next.matches.push({
              homeCode: cur.matches[i].winnerCode || cur.matches[i].homeCode,
              awayCode:
                cur.matches[i + 1].winnerCode || cur.matches[i + 1].homeCode,
              confed: ck,
            });
          }
        }
      });
      currentPhaseIdx++;
    }
  }

  function formatMatchScoreStr(res) {
    if (!res) return "VS";
    let scoreStr = `<strong>${res.homeScore}</strong> - <strong>${res.awayScore}</strong>`;
    if (res.penalties) {
      scoreStr = `<strong>${res.homeScore}</strong> (${res.penalties.home}) - (${res.penalties.away}) <strong>${res.awayScore}</strong>`;
    }
    return scoreStr;
  }

  function hasMoreSteps() {
    if (plan.mode === "short") return currentRoundIdx < plan.rounds.length - 1;
    return currentPhaseIdx < maxPhases - 1;
  }

  async function showSpectatorSimulation() {
    renderHeader();

    // Filtros por confederação (Eliminatórias curtas ou Torneios Continentais)
    if (plan.mode === "short" && tournamentKind === "qualifiers") {
      const bar = document.createElement("div");
      bar.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;";
      const tabs = ["ALL", ...confedKeys];
      tabs.forEach((key) => {
        const btn = document.createElement("button");
        btn.type = "button";
        const isActive = activeConfedFilter === key;
        btn.style.cssText = `padding:6px 12px;border-radius:999px;border:1px solid ${isActive ? "var(--accent)" : "#2a2a2a"};background:${isActive ? "rgba(245,158,11,0.18)" : "var(--surface-2)"};color:${isActive ? "var(--accent)" : "#bbb"};font-size:0.74rem;font-weight:700;cursor:pointer;`;
        btn.textContent =
          key === "ALL" ? "Todas Confederações" : CONFEDERATIONS[key].shortName;
        btn.onclick = () => {
          activeConfedFilter = key;
          showSpectatorSimulation();
        };
        bar.appendChild(btn);
      });
      container.appendChild(bar);
    } else if (plan.mode === "continental") {
      const bar = document.createElement("div");
      bar.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;";
      confedKeys.forEach((key) => {
        const btn = document.createElement("button");
        btn.type = "button";
        const isActive = activeConfedFilter === key;
        btn.style.cssText = `padding:6px 12px;border-radius:999px;border:1px solid ${isActive ? "var(--accent)" : "#2a2a2a"};background:${isActive ? "rgba(245,158,11,0.18)" : "var(--surface-2)"};color:${isActive ? "var(--accent)" : "#bbb"};font-size:0.74rem;font-weight:700;cursor:pointer;`;
        btn.textContent = CONFEDERATIONS[key].shortName;
        btn.onclick = () => {
          activeConfedFilter = key;
          showSpectatorSimulation();
        };
        bar.appendChild(btn);
      });
      container.appendChild(bar);
    }

    const ctx = getDisplayContext();
    const visibleMatches =
      plan.mode === "short" && activeConfedFilter !== "ALL"
        ? ctx.matches.filter((m) => m.confed === activeConfedFilter)
        : ctx.matches;

    const roundTitle = document.createElement("h3");
    roundTitle.style.cssText =
      "color: var(--accent); margin: 4px 0 0 0; font-size: 1.05rem; text-transform: uppercase; font-weight: 800;";
    roundTitle.innerText = ctx.title;
    container.appendChild(roundTitle);

    const matchesList = document.createElement("div");
    matchesList.style.cssText =
      "display: flex; flex-direction: column; gap: 8px; max-height: 330px; overflow-y: auto; padding-right: 4px;";
    container.appendChild(matchesList);

    if (ctx.confedChampion) {
      matchesList.innerHTML = `
        <div style="background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.35);border-radius:10px;padding:18px;text-align:center;">
          <div style="font-size:0.75rem;color:#fbbf24;text-transform:uppercase;font-weight:800;">Campeão Definido</div>
          <div style="margin-top:8px;font-size:1.15rem;font-weight:900;display:inline-flex;align-items:center;gap:8px;">
            ${nationFlagHtml(ctx.confedChampion, 24)} ${nationLabel(ctx.confedChampion)} ${uiIcon("trophy", 20)}
          </div>
        </div>
      `;
    } else if (visibleMatches.length === 0) {
      matchesList.innerHTML = `<div style="padding:18px;text-align:center;color:#777;">Nenhum confronto disponível neste filtro.</div>`;
    } else {
      visibleMatches.forEach((m, idx) => {
        const matchEl = document.createElement("div");
        matchEl.id = `spectator-match-${idx}`;
        matchEl.style.cssText = `
          background: var(--surface-2);
          border: 1px solid ${m.played ? "rgba(245, 158, 11, 0.35)" : "rgba(255,255,255,0.06)"};
          border-radius: 8px;
          padding: 10px 16px;
          display: flex;
          flex-direction: column;
          gap: 6px;
          transition: border-color 0.25s ease, background-color 0.25s ease, transform 0.25s ease;
        `;
        const confTag =
          m.confed && CONFEDERATIONS[m.confed]
            ? `<span style="font-size:0.7rem;color:#888;border:1px solid var(--border-strong);border-radius:4px;padding:1px 5px;margin-right:6px;">${escapeHtml(CONFEDERATIONS[m.confed].shortName)}</span>`
            : "";
        const scoreContent = m.played ? formatMatchScoreStr(m.score) : "VS";
        const rowHtml = `
          <div style="width:100%;display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <div style="flex:1;display:flex;align-items:center;justify-content:flex-end;gap:6px;font-weight:700;font-size:0.9rem;">
              ${confTag}<span>${nationLabel(m.homeCode)}</span>${nationFlagHtml(m.homeCode, 20)}
            </div>
            <div id="score-${idx}" style="margin:0 16px;color:var(--accent);font-weight:900;font-size:1.05rem;min-width:74px;text-align:center;">${scoreContent}</div>
            <div style="flex:1;display:flex;align-items:center;justify-content:flex-start;gap:6px;font-weight:700;font-size:0.9rem;">
              ${nationFlagHtml(m.awayCode, 20)}<span>${nationLabel(m.awayCode)}</span>
            </div>
          </div>
        `;
        let detailsHtml = "";
        if (m.played && m.score) {
          const hGoals =
            m.score.homeGoals
              .map((g) => `${escapeHtml(g.scorer)} ${g.min}'`)
              .join(", ") || "-";
          const aGoals =
            m.score.awayGoals
              .map((g) => `${escapeHtml(g.scorer)} ${g.min}'`)
              .join(", ") || "-";
          detailsHtml = `
            <div style="width:100%;display:flex;justify-content:space-between;font-size:0.72rem;color:#888;border-top:1px dashed rgba(255,255,255,0.06);padding-top:4px;">
              <div style="flex:1;text-align:right;padding-right:10px;">${hGoals}</div>
              <div style="width:74px;"></div>
              <div style="flex:1;text-align:left;padding-left:10px;">${aGoals}</div>
            </div>
          `;
        }
        matchEl.innerHTML = rowHtml + detailsHtml;
        matchesList.appendChild(matchEl);
      });
    }

    const actionArea = document.createElement("div");
    actionArea.style.cssText =
      "display: flex; justify-content: flex-end; gap: 10px; margin-top: 6px;";
    container.appendChild(actionArea);

    const stepAllMatches = getAllActiveMatchesForCurrentStep();
    const alreadySimulated =
      stepAllMatches.length > 0 && stepAllMatches.every((m) => m.played);

    if (alreadySimulated) {
      const nextBtn = document.createElement("button");
      nextBtn.className = "btn-primary";
      nextBtn.style.cssText =
        "padding: 12px 24px; font-weight: bold; border-radius: 8px; cursor: pointer; text-transform: uppercase;";
      if (hasMoreSteps()) {
        nextBtn.innerText = isTournament
          ? "Avançar de Fase →"
          : "Ir para a Rodada 2 →";
        nextBtn.onclick = () => {
          if (isTournament) advanceKnockoutRound();
          else currentRoundIdx++;
          showSpectatorSimulation();
        };
      } else {
        if (isTournament) setIconLabel(nextBtn, "trophy", "Concluir Torneio FIFA");
        else nextBtn.innerText = "Concluir Data FIFA →";
        nextBtn.onclick = finishFIFADate;
      }
      actionArea.appendChild(nextBtn);
    } else {
      const simBtn = document.createElement("button");
      simBtn.className = "btn-warning";
      simBtn.style.cssText =
        "padding: 12px 24px; font-weight: bold; border-radius: 8px; cursor: pointer; text-transform: uppercase;";
      simBtn.innerText = "Simular Confrontos →";
      actionArea.appendChild(simBtn);

      simBtn.onclick = async () => {
        simBtn.disabled = true;
        simBtn.innerText = "Simulando Rodada...";

        const stepResults = [];
        for (const m of stepAllMatches) {
          const res = await simulateNationalMatch(
            m.homeCode,
            m.awayCode,
            squad,
            intlData,
            {
              isFemale,
              allowPenalties: isTournament,
              userNationalTeam: userNatCode,
              rngKey: `${coachInfo.currentDate}|${currentRoundIdx}|${currentPhaseIdx}`,
            },
          );
          stepResults.push({ m, res });
        }

        const visibleSet = new Set(visibleMatches);
        for (let min = 15; min <= 90; min += 25) {
          visibleMatches.forEach((vm, idx) => {
            const pair = stepResults.find((x) => x.m === vm);
            const scoreEl = document.getElementById(`score-${idx}`);
            if (!pair || !scoreEl) return;
            const curH = pair.res.homeGoals.filter((g) => g.min <= min).length;
            const curA = pair.res.awayGoals.filter((g) => g.min <= min).length;
            scoreEl.innerHTML = `<span style="color:#aaa;font-size:0.75rem;font-weight:normal;margin-right:4px;">${min}'</span><strong>${curH}</strong> - <strong>${curA}</strong>`;
          });
          await new Promise((resolve) => setTimeout(resolve, 220));
        }

        stepResults.forEach(({ m, res }) => {
          m.played = true;
          m.score = res;
          m.winnerCode = res.winnerCode;
          simulationHistory.push({
            phaseName: ctx.title,
            homeCode: m.homeCode,
            awayCode: m.awayCode,
            home: res.homeName,
            away: res.awayName,
            homeScore: res.homeScore,
            awayScore: res.awayScore,
            confed: m.confed,
            scoreText:
              `${res.homeScore} x ${res.awayScore}` +
              (res.penalties
                ? ` (Pen: ${res.penalties.home}-${res.penalties.away})`
                : ""),
          });
          if (visibleSet.has(m)) {
            // Re-renderização abaixo garante atualização limpa de todos os placares e goleadores
          }
        });

        showSpectatorSimulation();
      };
    }

    if (window.lucide) window.lucide.createIcons();
  }

  async function showCoachSimulation() {
    renderHeader();

    const stepAllMatches = getAllActiveMatchesForCurrentStep();
    let userMatch = stepAllMatches.find(
      (m) => m.homeCode === userNatCode || m.awayCode === userNatCode,
    );

    if (!userMatch) {
      const specMsg = document.createElement("div");
      specMsg.style.cssText =
        "background: rgba(245, 158, 11, 0.12); border: 1px solid rgba(245, 158, 11, 0.35); border-radius: 8px; padding: 10px 14px; text-align: center; color: #fbbf24; font-size: 0.84rem; font-weight: bold;";
      specMsg.innerText = `Sua seleção (${nationLabel(userNatCode)}) não disputa esta fase. Acompanhe os confrontos restantes abaixo.`;
      container.appendChild(specMsg);
      await new Promise((resolve) => setTimeout(resolve, 900));
      showSpectatorSimulation();
      return;
    }

    const ctx = getDisplayContext();
    const userPack = await buildNationalSquad23(
      userNatCode,
      squad,
      intlData.userCallUps?.[userNatCode] || null,
      isFemale,
      intlData.userFormation || "4-3-3",
    );
    const startersStrip = userPack.starters
      .slice(0, 11)
      .map(
        (p) =>
          `<span style="background:var(--surface-2);border:1px solid #292929;border-radius:6px;padding:2px 7px;font-size:0.7rem;"><strong style="color:var(--accent);">${escapeHtml(p.assignedPos || p.aptitude?.[0] || "MC")}</strong> ${escapeHtml(p.name)}</span>`,
      )
      .join("");

    const panelGrid = document.createElement("div");
    panelGrid.style.cssText =
      "display: grid; grid-template-columns: 3fr 2fr; gap: 16px; margin-top: 4px;";
    container.appendChild(panelGrid);

    const leftPanel = document.createElement("div");
    leftPanel.style.cssText =
      "background: var(--surface-2); border: 1px solid rgba(245, 158, 11, 0.25); border-radius: 12px; padding: 18px; display: flex; flex-direction: column; gap: 12px;";
    panelGrid.appendChild(leftPanel);

    leftPanel.innerHTML = `
      <h3 style="color: var(--accent); margin: 0; font-size: 1rem; text-transform: uppercase; font-weight: 800; text-align: center; border-bottom: 1px solid var(--border-strong); padding-bottom: 8px;">
        SEU CONFRONTO &bull; ${escapeHtml(ctx.title)}
      </h3>
      <div style="display: flex; justify-content: space-between; align-items: center; padding: 10px 0;">
        <div style="flex: 1; text-align: center;">
          <div style="margin-bottom: 6px;">${nationFlagHtml(userMatch.homeCode, 40)}</div>
          <div style="font-weight: bold; font-size: 1.05rem; color: ${userMatch.homeCode === userNatCode ? "var(--accent)" : "#fff"};">${nationLabel(userMatch.homeCode)}</div>
        </div>
        <div id="coachScoreEl" style="font-size: 1.75rem; font-weight: 900; color: var(--warning); min-width: 100px; text-align: center;">VS</div>
        <div style="flex: 1; text-align: center;">
          <div style="margin-bottom: 6px;">${nationFlagHtml(userMatch.awayCode, 40)}</div>
          <div style="font-weight: bold; font-size: 1.05rem; color: ${userMatch.awayCode === userNatCode ? "var(--accent)" : "#fff"};">${nationLabel(userMatch.awayCode)}</div>
        </div>
      </div>
      <div style="background:#0b0b0b;border:1px solid var(--surface-2);border-radius:8px;padding:8px;">
        <div style="font-size:0.7rem;color:#888;text-transform:uppercase;font-weight:700;margin-bottom:5px;">Escalação Titular (${escapeHtml(intlData.userFormation || "4-3-3")} &bull; OVR ${userPack.avgOvr})</div>
        <div style="display:flex;flex-wrap:wrap;gap:4px;">${startersStrip}</div>
      </div>
      <div id="coachLogEl" style="background:#090909; border:1px solid var(--border-strong); border-radius:8px; height:120px; overflow-y:auto; padding:10px; font-size:0.82rem; color:#ccc; display:flex; flex-direction:column; gap:4px; line-height:1.4;">
        <div style="color: #666; text-align: center; margin-top: 34px;">Aguardando apito inicial...</div>
      </div>
    `;

    const rightPanel = document.createElement("div");
    rightPanel.style.cssText =
      "background: var(--surface-2); border: 1px solid rgba(255,255,255,0.06); border-radius: 12px; padding: 14px; display: flex; flex-direction: column; gap: 8px;";
    panelGrid.appendChild(rightPanel);
    rightPanel.innerHTML = `<h4 style="margin:0 0 4px 0; color:#888; font-size:0.78rem; text-transform:uppercase; font-weight:bold; border-bottom: 1px solid var(--border-strong); padding-bottom: 5px;">OUTROS CONFRONTOS DA RODADA</h4>`;

    const rightMatchesList = document.createElement("div");
    rightMatchesList.style.cssText =
      "display: flex; flex-direction: column; gap: 6px; max-height: 290px; overflow-y: auto;";
    rightPanel.appendChild(rightMatchesList);

    const otherMatches = stepAllMatches.filter((m) => m !== userMatch).slice(0, 12);
    otherMatches.forEach((m, idx) => {
      const matchEl = document.createElement("div");
      matchEl.style.cssText =
        "background: var(--surface-2); border-radius: 6px; padding: 7px 10px; display: flex; justify-content: space-between; align-items: center; font-size: 0.78rem; font-weight: 700;";
      matchEl.innerHTML = `
        <span style="flex:1;text-align:right;padding-right:5px;">${nationLabel(m.homeCode)}</span>
        <span id="aside-score-${idx}" style="color:var(--accent);min-width:48px;text-align:center;">VS</span>
        <span style="flex:1;text-align:left;padding-left:5px;">${nationLabel(m.awayCode)}</span>
      `;
      rightMatchesList.appendChild(matchEl);
    });

    const actionArea = document.createElement("div");
    actionArea.style.cssText =
      "display: flex; justify-content: flex-end; margin-top: 8px;";
    const simBtn = document.createElement("button");
    simBtn.className = "btn-warning";
    simBtn.style.cssText =
      "padding: 12px 24px; font-weight: bold; border-radius: 8px; cursor: pointer; text-transform: uppercase;";
    simBtn.innerText = "Comandar Seleção na Rodada →";
    actionArea.appendChild(simBtn);
    container.appendChild(actionArea);

    if (window.lucide) window.lucide.createIcons();

    simBtn.onclick = async () => {
      simBtn.disabled = true;
      simBtn.innerText = "Simulando Jogos...";

      const coachLogEl = document.getElementById("coachLogEl");
      coachLogEl.innerHTML = `<div>${uiIcon("ball", 13)} <strong>0' Apita o árbitro! Rola a bola na Data FIFA!</strong></div>`;

      const stepResults = [];
      for (const m of stepAllMatches) {
        const res = await simulateNationalMatch(
          m.homeCode,
          m.awayCode,
          squad,
          intlData,
          {
            isFemale,
            allowPenalties: isTournament,
            userNationalTeam: userNatCode,
            rngKey: `${coachInfo.currentDate}|${currentRoundIdx}|${currentPhaseIdx}`,
          },
        );
        stepResults.push({ m, res });
      }

      const userPair = stepResults.find((x) => x.m === userMatch);
      const userRes = userPair.res;

      const events = [];
      userRes.homeGoals.forEach((g) => {
        events.push({
          min: g.min,
          text: `${uiIcon("ball", 13)} <strong>GOL (${escapeHtml(userRes.homeName)})!</strong> ${escapeHtml(g.scorer)} marca aos ${g.min}'!`,
        });
      });
      userRes.awayGoals.forEach((g) => {
        events.push({
          min: g.min,
          text: `${uiIcon("ball", 13)} <strong>GOL (${escapeHtml(userRes.awayName)})!</strong> ${escapeHtml(g.scorer)} marca aos ${g.min}'!`,
        });
      });

      const narratives = [
        "Pressão alta e recuperação importante no meio-campo.",
        "Grande defesa do goleiro evitando o gol adversário!",
        "Substituição tática para manter a intensidade da seleção.",
      ];
      [18, 49, 74].forEach((mMin, i) => {
        events.push({
          min: mMin,
          text: `${uiIcon("clock", 12)} ${mMin}' &bull; ${narratives[i]}`,
        });
      });
      events.sort((a, b) => a.min - b.min);

      for (let min = 15; min <= 90; min += 15) {
        const activeEvents = events.filter((e) => e.min <= min);
        coachLogEl.innerHTML =
          activeEvents.map((e) => `<div>${e.text}</div>`).join("") +
          `<div style="color:var(--accent);font-weight:bold;text-align:center;padding:4px 0;">--- ${min}' ---</div>`;
        coachLogEl.scrollTop = coachLogEl.scrollHeight;

        const curH = userRes.homeGoals.filter((g) => g.min <= min).length;
        const curA = userRes.awayGoals.filter((g) => g.min <= min).length;
        document.getElementById("coachScoreEl").innerHTML =
          `<strong>${curH}</strong> - <strong>${curA}</strong>`;

        otherMatches.forEach((om, idx) => {
          const pair = stepResults.find((x) => x.m === om);
          const asideEl = document.getElementById(`aside-score-${idx}`);
          if (pair && asideEl) {
            const oh = pair.res.homeGoals.filter((g) => g.min <= min).length;
            const oa = pair.res.awayGoals.filter((g) => g.min <= min).length;
            asideEl.innerText = `${oh} - ${oa}`;
          }
        });
        await new Promise((resolve) => setTimeout(resolve, 220));
      }

      document.getElementById("coachScoreEl").innerHTML =
        formatMatchScoreStr(userRes);
      coachLogEl.innerHTML += `<div style="color:var(--warning);font-weight:bold;text-align:center;padding:8px 0;">${uiIcon("trophy", 15)} FIM DE JOGO!</div>`;
      coachLogEl.scrollTop = coachLogEl.scrollHeight;

      stepResults.forEach(({ m, res }) => {
        m.played = true;
        m.score = res;
        m.winnerCode = res.winnerCode;
        const idxAside = otherMatches.indexOf(m);
        if (idxAside >= 0) {
          const asideEl = document.getElementById(`aside-score-${idxAside}`);
          if (asideEl) {
            asideEl.innerText =
              `${res.homeScore} - ${res.awayScore}` +
              (res.penalties
                ? ` (${res.penalties.home}-${res.penalties.away})`
                : "");
          }
        }
        simulationHistory.push({
          phaseName: ctx.title,
          homeCode: m.homeCode,
          awayCode: m.awayCode,
          home: res.homeName,
          away: res.awayName,
          homeScore: res.homeScore,
          awayScore: res.awayScore,
          confed: m.confed,
          scoreText:
            `${res.homeScore} x ${res.awayScore}` +
            (res.penalties
              ? ` (Pen: ${res.penalties.home}-${res.penalties.away})`
              : ""),
        });
      });

      const userIsHome = userMatch.homeCode === userNatCode;
      const myG = userIsHome ? userRes.homeScore : userRes.awayScore;
      const oppG = userIsHome ? userRes.awayScore : userRes.homeScore;
      const matchResChar =
        userRes.winnerCode === userNatCode
          ? "V"
          : userRes.winnerCode === null
            ? "E"
            : "D";
      coachRoundResults.push({
        home: userRes.homeName,
        away: userRes.awayName,
        oppTeam: userIsHome ? userRes.awayName : userRes.homeName,
        userScore: myG,
        oppScore: oppG,
        score: `${myG} x ${oppG}`,
        result: matchResChar,
      });

      simBtn.style.display = "none";
      const nextBtn = document.createElement("button");
      nextBtn.className = "btn-primary";
      nextBtn.style.cssText =
        "padding: 12px 24px; font-weight: bold; border-radius: 8px; cursor: pointer; text-transform: uppercase;";

      if (hasMoreSteps()) {
        nextBtn.innerText = isTournament
          ? "Avançar de Fase →"
          : "Ir para a Rodada 2 →";
        nextBtn.onclick = () => {
          if (isTournament) advanceKnockoutRound();
          else currentRoundIdx++;
          showCoachSimulation();
        };
      } else {
        if (isTournament) setIconLabel(nextBtn, "trophy", "Concluir Copa de Seleções");
        else nextBtn.innerText = "Concluir Data FIFA →";
        nextBtn.onclick = finishFIFADate;
      }
      actionArea.appendChild(nextBtn);
    };
  }

  async function finishFIFADate() {
    renderHeader();
    container.innerHTML += `<div style="text-align:center; padding: 20px; color:#888;"><div style="margin-bottom:6px;">${uiIcon("gear", 24)}</div>Atualizando Ranking FIFA, histórico e retorno dos convocados...</div>`;

    const yearNum = parseInt(
      String(coachInfo.currentDate || "2024").split("-")[0],
      10,
    );

    // Persiste resultados recentes & campeões
    intlData.recentResults = [
      ...(intlData.recentResults || []),
      ...simulationHistory.map((item) => ({
        phaseName: item.phaseName,
        homeCode: item.homeCode,
        awayCode: item.awayCode,
        homeName: item.home,
        awayName: item.away,
        homeScore: item.homeScore,
        awayScore: item.awayScore,
        confed: item.confed,
        date: coachInfo.currentDate,
      })),
    ].slice(-60);

    if (!Array.isArray(intlData.history)) intlData.history = [];
    if (isTournament && plan.mode === "world_cup") {
      const finalPhase = plan.phases[plan.phases.length - 1];
      const fm = finalPhase?.matches?.[0];
      if (fm?.winnerCode) {
        const runnerCode =
          fm.winnerCode === fm.homeCode ? fm.awayCode : fm.homeCode;
        intlData.history.unshift({
          year: yearNum,
          title: fifaEvent.name,
          confed: "WORLD",
          championCode: fm.winnerCode,
          championName: getNationByCode(fm.winnerCode)?.name || fm.winnerCode,
          runnerUpCode: runnerCode,
          runnerUpName: getNationByCode(runnerCode)?.name || runnerCode,
        });
      }
    } else if (isTournament && plan.mode === "continental") {
      confedKeys.forEach((ck) => {
        const t = plan.confedTournaments[ck];
        const finalPhase = t?.phases?.[t.phases.length - 1];
        const fm = finalPhase?.matches?.[0];
        if (fm?.winnerCode) {
          const runnerCode =
            fm.winnerCode === fm.homeCode ? fm.awayCode : fm.homeCode;
          intlData.history.unshift({
            year: yearNum,
            title: t.title,
            confed: ck,
            championCode: fm.winnerCode,
            championName: getNationByCode(fm.winnerCode)?.name || fm.winnerCode,
            runnerUpCode: runnerCode,
            runnerUpName: getNationByCode(runnerCode)?.name || runnerCode,
          });
        }
      });
    }
    intlData.history = intlData.history.slice(0, 40);

    if (!userNatCode) {
      intlData.jobOffers = generateNationalJobOffers(
        coachInfo,
        squad,
        intlData,
      );
      if (
        intlData.jobOffers.length > 0 &&
        createRNG(`${coachInfo.currentDate || "fifa"}-offers`).next() < 0.5
      ) {
        const topOffer = intlData.jobOffers[0];
        await Storage.appendInboxMessage({
          id: `nat-offer-${topOffer.code}-${coachInfo.currentDate}`,
          type: "info",
          category: "match",
          icon: "globe",
          color: "#38bdf8",
          title: `Convite de Seleção: ${topOffer.name}`,
          desc: `A federação da ${topOffer.name} demonstrou interesse no seu trabalho para o próximo ciclo.`,
          longDesc: `Após acompanhar seu desempenho no clube, federações internacionais entraram em contato — entre elas a seleção <strong>${escapeHtml(topOffer.name)}</strong> (${CONFEDERATIONS[topOffer.confed]?.shortName || topOffer.confed}).<br><br>Confira todas as propostas disponíveis na aba <strong>Seleções &gt; Carreira &amp; Convocação</strong>.`,
          actionLabel: "VER PROPOSTAS",
          actionView: "international",
          savedDate: formatGameDateShort(coachInfo.currentDate),
        });
      }
    }
    await Storage.saveInternationalData(intlData);

    // Impacto real da Data FIFA sobre o elenco do clube
    const dutyReport = applyInternationalDutyToClubSquad(squad, clubCallUps, {
      isTournament,
      rngKey: coachInfo.currentDate,
    });
    await saveToLocal();

    const d = parseGameDate(coachInfo.currentDate);
    const advanceDays = advanceAfterFIFAWindow(coachInfo, isTournament);
    d.setDate(d.getDate() + advanceDays);
    const dutyLeague = await Storage.getLeagueData();
    const seasonOver =
      dutyLeague && coachInfo.teamFile && !getNextUserFixture(dutyLeague, coachInfo.teamFile, coachInfo);
    coachInfo.currentDate = seasonOver
      ? capAtNextSeason(coachInfo.currentDate, toGameDateStr(d), dutyLeague, coachInfo)
      : toGameDateStr(d);
    coachInfo.trainingUsed = false;
    await advanceMarketAndSave(coachInfo, saveToLocal);

    if (userNatCode && coachRoundResults.length > 0) {
      const history = (await Storage.getMatchHistory()) || [];
      coachRoundResults.forEach((cr, idx) => {
        history.push({
          home: cr.home,
          away: cr.away,
          oppTeam: cr.oppTeam,
          userScore: cr.userScore,
          oppScore: cr.oppScore,
          score: cr.score,
          result: cr.result,
          date: coachInfo.currentDate.split("-").reverse().join("/"),
          compType: "fifa",
          timestamp: Date.now() + idx * 0.001,
        });
      });
      await Storage.saveMatchHistory(history.slice(-100));
    }

    const dutyLines =
      dutyReport.length > 0
        ? dutyReport
            .map((r) => {
              const injTxt = r.injured
                ? ` • <span style="color:#ff5555;">Lesão na seleção!</span>`
                : "";
              const statTxt =
                r.gamesPlayed > 0
                  ? `${r.gamesPlayed} jogo(s)${r.goals ? `, ${r.goals} gol(s)` : ""}`
                  : "Não entrou em campo (viagem)";
              return `<li><strong>${escapeHtml(r.name)}</strong> (${escapeHtml(r.nationName)}): ${statTxt} • Energia: <strong>${r.fitnessAfter}%</strong>${injTxt}</li>`;
            })
            .join("")
        : `<li>Nenhum atleta do clube convocado — todo o elenco recuperou energia para 100%.</li>`;

    await Storage.appendInboxMessage({
      id: `fifa-return-${coachInfo.currentDate}`,
      type: dutyReport.some((r) => r.injured) ? "warning" : "info",
      category: "squad",
      icon: "globe",
      color: "var(--accent)",
      title: `Retorno Data FIFA: ${fifaEvent.name}`,
      desc:
        dutyReport.length > 0
          ? `${dutyReport.length} convocado(s) retornaram ao clube após compromissos internacionais.`
          : "Janela internacional encerrada sem convocados do clube — elenco 100% recuperado.",
      longDesc: `Confira o relatório físico do departamento médico após o fim de <strong>${escapeHtml(fifaEvent.name)}</strong>:<ul style="margin:8px 0 0 18px;padding:0;line-height:1.55;">${dutyLines}</ul>`,
      actionLabel: "VER ELENCO",
      actionView: "table",
      savedDate: formatGameDateShort(coachInfo.currentDate),
    });

    overlay.remove();

    const injuredCount = dutyReport.filter((r) => r.injured).length;
    const modalSummary =
      dutyReport.length > 0
        ? `${dutyReport.length} atleta(s) convocado(s) retornaram com desgaste proporcional aos minutos em campo${injuredCount > 0 ? ` (${injuredCount} com lesão)` : ""}. Os demais jogadores do clube descansaram para 100%.`
        : `Nenhum jogador do clube foi convocado nesta janela; todo o elenco está 100% recuperado para a sequência da temporada.`;

    showCustomModal(
      `<h3>Período de Seleções Finalizado!</h3>${modalSummary}`,
      "alert",
      "btn-primary",
    );

    const { updateDashboardCoach, renderApp } = await import("../ui/render.js");
    updateDashboardCoach(coachInfo);
    renderApp();
  }

  if (userNatCode) {
    showCoachSimulation();
  } else {
    showSpectatorSimulation();
  }
}
