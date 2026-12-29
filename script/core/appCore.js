import { Storage } from "./appStorage.js";
import { careerRNG, careerSeedFor, setCareerSeed } from "./rng.js";
import {
  migrateCoachForEvents,
  initConfidence,
  applyConfidenceChange,
  checkUltimato,
  initSeasonObjectives,
  evaluateObjectives,
  rollSeasonAgenda,
  settleExpiredEvents,
  getEventRNG,
  initEventsState,
  maybeOfferMonthEvent,
} from "./careerEvents.js";
import { writeFanLetter } from "./fanLetters.js";
import { describeInjury, drawInjury } from "./injuries.js";
import { showCustomModal } from "../ui/uiModal.js";
import { runMarketTick, postMarketNews } from "./marketData.js";
import {
  calculateMarketValue,
  formatMoney,
  parseGameDate,
  toGameDateStr,
  formatGameDateShort,
  escapeHtml,
  isGoalkeeper,
  normalizePlayer,
  normalizeStr,
  getEffectiveOvr,
  getFormOvrDelta,
} from "./appUtils.js";
import { processMonthlyFinances, toFreeAgentEntries, pruneFreeAgents, calculateClubAverageOvr } from "./financeEngine.js";
import { applyGroupEffects, getClubMood } from "./clubMood.js";
import { advanceContracts, closeContractsSeason } from "./clubContracts.js";
import { checkRolePromises } from "./rolePromises.js";
import { getLeagueInfo } from "./leagueCatalog.js";
import { formatNationalityPt } from "./i18nPtBr.js";
import { advanceAfterMatch, capAtNextSeason, getSeasonStartDate } from "./fifaCalendar.js";
import { dbgToast } from "../ui/uiUtils.js";
import {
  migrateSquadGroups,
  ensureTitularesPrincipal,
  enforcePrincipalCap,
  promotePlayer,
  demotePlayer,
  GROUP_B,
} from "./squadGroups.js";

export let squad = [];
let seasonRollover = null;
export let formations = {};
export let defaultFormations = {};
export let matchInfo = {};
export let activePlayerId = null;
export let matchHistory = [];

export const ALL_POSITIONS = [
  "GOL",
  "ZE",
  "ZD",
  "LE",
  "LD",
  "ME",
  "MD",
  "VOL",
  "MC",
  "MEI",
  "PE",
  "PD",
  "SA",
  "CA",
];

export function setActivePlayerId(id) {
  activePlayerId = id;
}

export function expandAptitudes(originalAptitudes) {
  if (!originalAptitudes || !Array.isArray(originalAptitudes)) return ["CA"];
  if (originalAptitudes.includes("GOL") || originalAptitudes.includes("GL")) {
    return ["GOL"];
  }
  const expanded = new Set(originalAptitudes);

  const map = {
    ZE: ["ZD", "VOL"],
    ZD: ["ZE", "VOL"],
    LE: ["ZE", "ME"],
    LD: ["ZD", "MD"],
    VOL: ["MC", "ZE", "ZD"],
    MC: ["VOL", "MEI"],
    MEI: ["MC", "SA", "PE", "PD"],
    ME: ["LE", "PE", "MC"],
    MD: ["LD", "PD", "MC"],
    PE: ["ME", "SA", "PD"],
    PD: ["MD", "SA", "PE"],
    SA: ["CA", "MEI", "PE", "PD"],
    CA: ["SA"],
  };

  originalAptitudes.forEach((pos) => {
    if (map[pos]) {
      map[pos].forEach((sec) => expanded.add(sec));
    }
  });

  return Array.from(expanded);
}

export async function archiveNews(newsId) {
  const coach = await Storage.getCoachInfo();
  if (!coach) return;
  if (!coach.archivedNews) coach.archivedNews = [];
  if (!coach.archivedNews.includes(newsId)) {
    coach.archivedNews.push(newsId);
    await Storage.saveCoachInfo(coach);
  }
}

export async function unarchiveNews(newsId) {
  const coach = await Storage.getCoachInfo();
  if (!coach) return;
  if (coach.archivedNews) {
    coach.archivedNews = coach.archivedNews.filter(id => id !== newsId);
    await Storage.saveCoachInfo(coach);
  }
}

export function healSquad() {
  let updated = false;
  squad.forEach((p) => {
    if (!p) return;
    if (
      p.matchStatus === "injury" ||
      p.matchStatus === "red" ||
      p.matchStatus === "yellow"
    ) {
      p.matchStatus = "normal";
      delete p.suspensionGames;
      delete p.injuryGames;
      delete p.injury;
      updated = true;
    }
    if (p.yellowCards) {
      p.yellowCards = 0;
      updated = true;
    }
    if (p.fitness !== undefined && p.fitness < 100) {
      p.fitness = 100;
      updated = true;
    }
  });
  if (updated) saveToLocal();
  return updated;
}

/**
 * Atualiza os dados da partida (nome do clube do usuário, competição).
 * Antes `matchInfo` nunca era preenchido e o placar mostrava "Seu Time".
 */
export function setMatchInfo(info = {}) {
  Object.assign(matchInfo, info);
}

/**
 * Registra o resultado no histórico e salva no Storage.
 * `userScore`/`oppScore` são sempre do ponto de vista do usuário;
 * `isHome` define a ordem mandante x visitante exibida; `nextGame`
 * ({ opponent, isHome }) é o compromisso seguinte, citado na carta da torcida.
 */
export async function registerMatchResult(
  userTeam,
  oppTeam,
  userScore,
  oppScore,
  {
    isHome = true,
    compType = "league",
    gameDate = null,
    matchStats = null,
    mvp = null,
    scorers = null,
    seed = null,
    userMatch = false,
    nextGame = null,
  } = {},
) {
  const stored = (await Storage.getMatchHistory()) || matchHistory || [];
  matchHistory = Array.isArray(stored) ? stored : [];
  const home = isHome ? userTeam : oppTeam;
  const away = isHome ? oppTeam : userTeam;
  const homeScore = isHome ? userScore : oppScore;
  const awayScore = isHome ? oppScore : userScore;
  matchHistory.push({
    home,
    away,
    oppTeam,
    isHome,
    compType,
    userScore,
    oppScore,
    matchStats: matchStats || null,
    mvp: mvp || null,
    scorers: Array.isArray(scorers) ? scorers : null,
    seed: seed ?? null,
    score: `${home} ${homeScore} x ${awayScore} ${away}`,
    result: userScore > oppScore ? "V" : userScore === oppScore ? "E" : "D",
    date: gameDate
      ? formatGameDateShort(gameDate)
      : new Date().toLocaleDateString("pt-BR"),
    timestamp: Date.now(),
  });
  if (matchHistory.length > 100) matchHistory = matchHistory.slice(-100);
  await Storage.saveMatchHistory(matchHistory);

  // Impacto na confiança da diretoria e da torcida só para a partida do
  // usuário, aplicado uma única vez por resultado (idempotência via save).
  if (userMatch) {
    const coachInfo = await Storage.getCoachInfo();
    if (coachInfo) {
      initConfidence(coachInfo);
      const userScoreNum = Number(userScore) || 0;
      const oppScoreNum = Number(oppScore) || 0;
      const margin = userScoreNum - oppScoreNum;
      const matchKey = `${gameDate ?? ""}|${oppTeam}|${userScoreNum}|${oppScoreNum}`;
      if (coachInfo.confidenceLastMatchKey !== matchKey) {
        // Painel: variação da confiança "desde o último jogo" parte deste ponto.
        coachInfo.confidenceBeforeLastMatch = getClubMood(coachInfo);
        applyGroupEffects(coachInfo, { squad: Math.sign(margin) }, { source: "resultado-partida" });
        if (margin > 0) {
          // Vitória
          const crowdDelta = margin >= 3 ? 3 : 2;
          const opponentName = oppTeam;
          const msg = `vitória ${userScoreNum}x${oppScoreNum} contra ${escapeHtml(opponentName)}`;
          applyConfidenceChange(coachInfo, {
            source: "resultado-partida",
            delta: 1,
            target: "board",
            message: `Diretoria: ${msg}.`,
            at: coachInfo.currentDate,
          });
          applyConfidenceChange(coachInfo, {
            source: "resultado-partida",
            delta: crowdDelta,
            target: "crowd",
            message: `Torcida: ${msg}.`,
            at: coachInfo.currentDate,
          });
        } else if (margin < 0) {
          // Derrota
          const crowdDelta = margin <= -3 ? -3 : -2;
          const opponentName = oppTeam;
          const msg = `derrota ${userScoreNum}x${oppScoreNum} contra ${escapeHtml(opponentName)}`;
          applyConfidenceChange(coachInfo, {
            source: "resultado-partida",
            delta: -2,
            target: "board",
            message: `Diretoria: ${msg}.`,
            at: coachInfo.currentDate,
          });
          applyConfidenceChange(coachInfo, {
            source: "resultado-partida",
            delta: crowdDelta,
            target: "crowd",
            message: `Torcida: ${msg}.`,
            at: coachInfo.currentDate,
          });
        } else {
          // Empate: sem variação, não troca a causa exibida.
          coachInfo.confidenceLastMatchKey = matchKey;
          await Storage.saveCoachInfo(coachInfo);
          return;
        }
        checkUltimato(coachInfo);
        coachInfo.confidenceLastMatchKey = matchKey;
        const letter = writeFanLetter(coachInfo, {
          date: gameDate || coachInfo.currentDate,
          opponent: oppTeam,
          isHome,
          userScore: userScoreNum,
          oppScore: oppScoreNum,
          change: coachInfo.crowdConfidence - coachInfo.confidenceBeforeLastMatch.crowd,
          nextGame,
        });
        await Storage.saveCoachInfo(coachInfo);
        if (letter) await Storage.appendInboxMessage(letter);
      }
    }
  }
}

export function syncPlayerOvrFromForm(p) {
  if (!p) return;
  const base = Number(p.baseOvr ?? p.ovr ?? p.rating) || 75;
  p.baseOvr = base;
  const effective = getEffectiveOvr(p);
  p.rating = effective;
  p.ovr = Math.round(effective);
}

export function applyStatDeltaToOvr(p, prevCalc, nextCalc) {
  if (!p) return;
  const base = Number(p.baseOvr ?? p.ovr ?? p.rating) || 75;
  const delta = Number.isFinite(nextCalc - prevCalc) ? nextCalc - prevCalc : 0;
  let nextBase = Math.min(99, Math.max(40, base + delta));
  // Potencial como teto: nenhum jovem passa do academyPotential[1] da ficha,
  // nem na evolução de temporada nem no treino (ambos passam por aqui).
  const potentialMax = Array.isArray(p.academyPotential) ? Number(p.academyPotential[1]) : NaN;
  if (Number.isFinite(potentialMax) && potentialMax >= 1 && potentialMax <= 99) {
    nextBase = Math.max(40, Math.min(nextBase, potentialMax));
  }
  p.baseOvr = nextBase;
  syncPlayerOvrFromForm(p);
}

export function replaceUnavailableStarter(unavailablePlayer) {
  const idx = squad.indexOf(unavailablePlayer);
  if (idx === -1 || idx >= 11) return;
  const pos = unavailablePlayer.aptitude?.[0];
  const candidates = squad
    .map((p, i) => ({ p, i }))
    .filter(
      ({ p, i }) =>
        i >= 11 &&
        p &&
        p.group !== GROUP_B &&
        p.matchStatus !== "red" &&
        p.matchStatus !== "injury",
    );
  if (candidates.length === 0) return;

  const samePos = candidates.find(({ p }) => p.aptitude?.[0] === pos);
  const altPos = candidates.find(({ p }) => pos && p.aptitude?.includes(pos));
  const best =
    samePos ||
    altPos ||
    [...candidates].sort((a, b) => (b.p.ovr ?? 0) - (a.p.ovr ?? 0))[0];

  if (best) {
    unavailablePlayer.status = "reserva";
    best.p.status = "titular";
    [squad[idx], squad[best.i]] = [squad[best.i], squad[idx]];
  }
}

export async function applyMatchResults(
  playerRatings = {},
  scorersIds = [],
  assistsIds = [],
  cards = [],
  injuriesList = [],
  tacklesIds = [],
  playersFitness = {},
  compType = "league",
  oppScore = null,
  options = {},
) {
  const advanceCareerOnly = options?.advanceCareerOnly === true;
  const statsOnly = options?.statsOnly === true;
  let updated = advanceCareerOnly || statsOnly;
  const safeRatings = playerRatings || {};
  const safeScorers = Array.isArray(scorersIds) ? scorersIds : [];
  const safeAssists = Array.isArray(assistsIds) ? assistsIds : [];
  const safeCards = Array.isArray(cards) ? cards : [];
  const safeInjuries = Array.isArray(injuriesList) ? injuriesList : [];
  const safeTackles = Array.isArray(tacklesIds) ? tacklesIds : [];
  const safeFitness = playersFitness || {};

  const validSquad = squad.filter(Boolean);
  const playersToUpdate = advanceCareerOnly ? [] : validSquad;
  const squadMap = new Map(playersToUpdate.map((p) => [p.id, p]));
  const recoveredNames = [];
  const newlySuspended = [];
  const newlyInjured = [];

  // Cumprimento de suspensões e recuperação de lesões de jogos anteriores.
  if (!statsOnly) {
    playersToUpdate.forEach((p) => {
      if (p.matchStatus === "red" || p.matchStatus === "injury") {
        const wasInjured = p.matchStatus === "injury";
        const key = p.matchStatus === "red" ? "suspensionGames" : "injuryGames";
        const left = (p[key] ?? 1) - 1;
        if (left <= 0) {
          p.matchStatus = "normal";
          delete p[key];
          if (wasInjured) delete p.injury;
          if (wasInjured) recoveredNames.push(p.name);
        } else {
          p[key] = left;
        }
      }
    });
  }

  playersToUpdate.forEach((p) => {
    if (!p.compStats) p.compStats = {};
    if (!p.compStats[compType]) {
      p.compStats[compType] = {
        goals: 0,
        assists: 0,
        matches: 0,
        sumRatings: 0,
        tackles: 0,
        yellowCards: 0,
        redCards: 0,
        cleanSheets: 0,
      };
    } else {
      if (p.compStats[compType].yellowCards === undefined) p.compStats[compType].yellowCards = 0;
      if (p.compStats[compType].redCards === undefined) p.compStats[compType].redCards = 0;
      if (p.compStats[compType].cleanSheets === undefined) p.compStats[compType].cleanSheets = 0;
    }

    if (!statsOnly) {
      // Atualiza a energia
      let currentFit = Number.isFinite(Number(p.fitness)) ? Number(p.fitness) : 100;
      if (Number.isFinite(Number(safeFitness[p.id]))) {
        currentFit = Number(safeFitness[p.id]);
      }
      const played =
        Number.isFinite(Number(safeFitness[p.id])) &&
        safeRatings[p.id] !== undefined;
      p.fitness = Math.min(100, Math.max(0, Math.round(currentFit + (played ? 25 : 35))));
      updated = true;
    }

    // Atualiza a forma/moral preservando o baseOvr real do jogador
    if (safeRatings[p.id] !== undefined) {
      let matchRating = Number(safeRatings[p.id]);
      if (matchRating > 10) matchRating = matchRating / 10;
      matchRating = Math.round(matchRating * 10) / 10;

      p.lastMatchRating = matchRating;
      if (!p.ratingHistory) p.ratingHistory = [];
      p.ratingHistory.push(matchRating);
      if (p.ratingHistory.length > 5) p.ratingHistory.shift();

      p.matchesPlayed = (p.matchesPlayed || 0) + 1;
      p.sumRatings = (p.sumRatings || 0) + matchRating;
      p.avgRating = p.sumRatings / p.matchesPlayed;

      p.compStats[compType].matches++;
      p.compStats[compType].sumRatings += matchRating;

      if (oppScore === 0 && isGoalkeeper(p)) {
        p.cleanSheets = (p.cleanSheets || 0) + 1;
        p.compStats[compType].cleanSheets++;
      }

      let currentForm = Number.isFinite(Number(p.form)) ? Number(p.form) : 0;
      if (matchRating >= 8.0)
        currentForm = Math.min(2, currentForm + 1);
      else if (matchRating <= 5.5)
        currentForm = Math.max(-2, currentForm - 1);
      else if (currentForm !== 0)
        currentForm += currentForm > 0 ? -1 : 1;

      p.form = currentForm;
      syncPlayerOvrFromForm(p);
    }
  });

  safeScorers.forEach((id) => {
    let p = squadMap.get(id);
    if (p) {
      p.goals = (p.goals || 0) + 1;
      p.compStats[compType].goals++;
      updated = true;
    }
  });

  safeAssists.forEach((id) => {
    let p = squadMap.get(id);
    if (p) {
      p.assists = (p.assists || 0) + 1;
      p.compStats[compType].assists++;
      updated = true;
    }
  });

  safeCards.forEach((c) => {
    let p = squadMap.get(c.id);
    if (p) {
      if (c.type === "red") {
        p.matchStatus = "red";
        p.suspensionGames = 1;
        p.redCards = (p.redCards || 0) + 1;
        if (p.compStats?.[compType]) p.compStats[compType].redCards++;
        newlySuspended.push({ name: p.name, reason: "Cartão Vermelho" });
        replaceUnavailableStarter(p);
      } else if (c.type === "yellow") {
        p.yellowCards = (p.yellowCards || 0) + 1;
        p.seasonYellowCards = (p.seasonYellowCards || 0) + 1;
        if (p.compStats?.[compType]) p.compStats[compType].yellowCards++;
        if (p.yellowCards >= 3) {
          p.matchStatus = "red";
          p.suspensionGames = 1;
          p.yellowCards = 0;
          newlySuspended.push({ name: p.name, reason: "3º Cartão Amarelo" });
          replaceUnavailableStarter(p);
        }
      }
      updated = true;
    }
  });

  // Duração da lesão com a semente da carreira (data do jogo + jogador).
  const injuryDateKey = safeInjuries.length
    ? (await Storage.getCoachInfo())?.currentDate ?? ""
    : "";
  safeInjuries.forEach((inj) => {
    let p = squadMap.get(inj.id);
    if (p) {
      p.matchStatus = "injury";
      p.injuryGames = 1 + careerRNG("injury", injuryDateKey, inj.id).int(0, 2);
      p.injury = drawInjury(injuryDateKey, inj.id);
      newlyInjured.push({ name: p.name, games: p.injuryGames, ...p.injury });
      replaceUnavailableStarter(p);
      updated = true;
    }
  });

  safeTackles.forEach((id) => {
    let p = squadMap.get(id);
    if (p) {
      p.tackles = (p.tackles || 0) + 1;
      p.compStats[compType].tackles++;
      updated = true;
    }
  });

  if (updated) {
    // Avançar Calendário e Gerar Propostas
    const coach = await Storage.getCoachInfo();
    if (coach && coach.currentDate) {
      const d = parseGameDate(coach.currentDate);
      const monthIdx = (dt) => dt.getFullYear() * 12 + dt.getMonth();
      // Último mês já fechado. Antes só se comparava a data de antes e depois
      // deste jogo: se a Data FIFA (que avança 7 ou 21 dias sem jogo do clube)
      // cruzasse a virada do mês, o fechamento daquele mês era pulado.
      const lastClosed = Number.isFinite(Number(coach.lastClosedMonthIdx))
        ? Number(coach.lastClosedMonthIdx)
        : monthIdx(d);
      // Liga = fim de semana (fecha a semana); Copa/continental = meio de semana.
      const step = advanceAfterMatch(coach, compType);
      d.setDate(d.getDate() + step.days);
      // Amistoso só existe sem jogo oficial pela frente: não passa da próxima temporada.
      if (compType === "friendly") {
        const capped = capAtNextSeason(coach.currentDate, toGameDateStr(d), await Storage.getLeagueData(), coach);
        d.setTime(parseGameDate(capped).getTime());
      }
      coach.currentDate = toGameDateStr(d);
      const monthsToClose = Math.max(0, Math.min(12, monthIdx(d) - lastClosed));
      coach.lastClosedMonthIdx = monthIdx(d);

      // Reset da sessão semanal de treinamento (só quando começa outra semana)
      if (step.newWeek) coach.trainingUsed = false;

      // A cada mês virado, reduz tempo de contrato e processa finanças mensais (TV/patrocínio x folha salarial)
      // Migração única: antes desta regra o contrato parava em 0 sem efeito,
      // então saves antigos têm elencos inteiros zerados. Eles ganham de 6 a
      // 24 meses (semente da carreira), para não vencer todos juntos.
      if (!coach.contractExpiryRule) {
        validSquad.forEach((p) => {
          if (p.contractMonths === 0) {
            p.contractMonths = careerRNG("contract-migration", p.id).int(6, 24);
          }
        });
        coach.contractExpiryRule = 1;
      }
      const expiringSoon = [];
      const departedByContract = [];
      const rolledOverContracts = new Map();
      let monthlyFin = null;
      for (let m = 0; m < monthsToClose; m++) {
        validSquad.forEach((p) => {
          // Emprestado ao clube: quem manda no prazo é o empréstimo.
          if (p.loan) return;
          if (p.contractMonths === undefined) p.contractMonths = 24;
          if (p.contractMonths > 0) p.contractMonths--;
          if (p.contractMonths === 6 || p.contractMonths === 1) {
            expiringSoon.push({ id: p.id, name: p.name, months: p.contractMonths });
          }
        });
        // Contrato zerado sai na virada do mês, antes da folha desse mês.
        departedByContract.push(...releaseExpiredContracts(validSquad));
        // Quem não pôde sair (elenco no mínimo) fica prorrogado mês a mês,
        // recebendo salário, até haver reposição ou renovação.
        for (const p of rolloverExpiredContracts(validSquad)) {
          rolledOverContracts.set(p.id, p);
        }
        const fin = processMonthlyFinances(coach, validSquad, coach.currentDate);
        monthlyFin = monthlyFin
          ? {
              sponsorIncome: monthlyFin.sponsorIncome + fin.sponsorIncome,
              payrollExpense: monthlyFin.payrollExpense + fin.payrollExpense,
              netMonthly: monthlyFin.netMonthly + fin.netMonthly,
              lastPayroll: fin.payrollExpense,
            }
          : { ...fin, lastPayroll: fin.payrollExpense };
      }

      const contracts = advanceContracts(coach, validSquad, monthsToClose);
      contracts.messages.push(...checkRolePromises(coach, validSquad, advanceCareerOnly ? {} : safeRatings));
      if (monthlyFin) {
        monthlyFin.sponsorIncome += contracts.sleeveIncome;
        monthlyFin.netMonthly += contracts.sleeveIncome;
      }

      // Lista "Sem clube": vence quem passou 6 meses sem ser contratado e
      // entra quem acabou de sair por fim de contrato.
      if (monthsToClose > 0) {
        coach.freeAgents = pruneFreeAgents(coach.freeAgents, coach.currentDate);
      }
      if (departedByContract.length > 0) {
        coach.freeAgents = [
          ...(coach.freeAgents || []),
          ...toFreeAgentEntries(departedByContract, coach.currentDate, coach.teamName || ""),
        ];
        const departedIds = new Set(departedByContract.map((p) => p.id));
        coach.proposals = (coach.proposals || []).filter((x) => !departedIds.has(x.playerId));
        for (let i = expiringSoon.length - 1; i >= 0; i--) {
          if (departedIds.has(expiringSoon[i].id)) expiringSoon.splice(i, 1);
        }
        ensureCaptain();
      }

      // Mercado: prazos, empréstimos, pré-contratos e propostas por quem está à venda.
      const marketNews = await runMarketTick(coach);
      // Elenco antes do coach: quem saiu para "Sem clube" não pode ficar
      // gravado nos dois lugares se o app fechar entre as gravações.
      await saveToLocal();
      await Storage.saveCoachInfo(coach);

      const gameDateLabel = formatGameDateShort(coach.currentDate);
      await postMarketNews(marketNews, coach);
      for (const msg of contracts.messages) await Storage.appendInboxMessage(msg);

      // Oferta de evento de decisão do mês (se houver agenda da temporada).
      // Antes dela, decisões com prazo vencido recebem a opção padrão.
      try {
        const settled = await settleExpiredEvents(coach, coach.currentDate);
        if (settled.length > 0) await Storage.saveCoachInfo(coach);
      } catch (e) {
        console.error("[careerEvents] settleExpiredEvents:", e?.message);
      }
      if (monthsToClose > 0) {
        try {
          const leagueData = await Storage.getLeagueData();
          const offered = await maybeOfferMonthEvent(coach, leagueData, coach.currentDate);
          if (offered) await Storage.saveCoachInfo(coach);
        } catch (e) {
          console.error("[careerEvents] maybeOfferMonthEvent:", e?.message);
        }
      }
      if (monthlyFin) {
        const netSign = monthlyFin.netMonthly >= 0 ? "+" : "-";
        await Storage.appendInboxMessage({
          id: `finance-monthly-${coach.currentDate}`,
          type: "finance",
          category: "finance",
          icon: "landmark",
          color: monthlyFin.netMonthly >= 0 ? "var(--accent)" : "#ff4444",
          title: `Fechamento Mensal: ${netSign}${formatMoney(Math.abs(monthlyFin.netMonthly))}`,
          desc: `Patrocínio/TV: +${formatMoney(monthlyFin.sponsorIncome)} | Folha salarial: -${formatMoney(monthlyFin.payrollExpense)}`,
          longDesc: `Resumo financeiro mensal do clube:<br><br><strong>Patrocínio Máster & Direitos de TV:</strong> +${formatMoney(monthlyFin.sponsorIncome)}<br><strong>Folha Salarial Mensal:</strong> -${formatMoney(monthlyFin.payrollExpense)}<br><strong>Saldo em Caixa Atual:</strong> ${formatMoney(coach.budget)}<br><strong>Verba de Transferências:</strong> ${formatMoney(coach.transferBudget)} <em>(parte do caixa liberada para reforços)</em>`,
          actionLabel: "VER FINANÇAS",
          actionView: "finance",
          savedDate: gameDateLabel,
        });
        if (coach.budget < monthlyFin.lastPayroll * 2) {
          await Storage.appendInboxMessage({
            id: `finance-lowcash-${coach.currentDate}`,
            type: "finance",
            category: "finance",
            icon: "alert-triangle",
            color: "#ff4444",
            title: "Alerta Financeiro: Caixa em Nível Crítico",
            desc: `Saldo atual (${formatMoney(coach.budget)}) cobre menos de 2 meses de salários.`,
            longDesc: `A diretoria alerta que o caixa atual de <strong>${formatMoney(coach.budget)}</strong> está abaixo da margem segura de 2 meses da folha salarial (<strong>${formatMoney(monthlyFin.lastPayroll * 2)}</strong>). Considere negociar atletas para equilibrar as contas.`,
            actionLabel: "IR AO FINANCEIRO",
            actionView: "finance",
            savedDate: gameDateLabel,
          });
        }
      }
      if (expiringSoon.length > 0) {
        await Storage.appendInboxMessage({
          id: `contracts-alert-${coach.currentDate}`,
          type: "contract",
          category: "squad",
          icon: "file-warning",
          color: "var(--warning)",
          title: `Contratos Próximos do Fim (${expiringSoon.length})`,
          desc: expiringSoon.map((x) => `${escapeHtml(x.name)} (${x.months}m)`).join(", "),
          longDesc: `Atenção aos vínculos abaixo que estão na reta final:<br><br>${expiringSoon.map((x) => `• <strong>${escapeHtml(x.name)}</strong>: ${x.months} ${x.months === 1 ? "mês" : "meses"} restantes`).join("<br>")}`,
          actionLabel: "VER ELENCO",
          actionView: "table",
          savedDate: gameDateLabel,
        });
      }
      if (departedByContract.length > 0) {
        await Storage.appendInboxMessage({
          id: `contracts-expired-${coach.currentDate}`,
          type: "contract",
          category: "squad",
          icon: "user-minus",
          color: "var(--danger)",
          title: `Fim de Contrato (${departedByContract.length})`,
          desc: departedByContract.map((p) => escapeHtml(p.name)).join(", "),
          longDesc: `Os vínculos abaixo terminaram e os atletas deixaram o clube sem custo de transferência:<br><br>${departedByContract.map((p) => `• <strong>${escapeHtml(p.name)}</strong>`).join("<br>")}<br><br>Eles ficam por 6 meses na lista <strong>Sem clube</strong> do Mercado.`,
          actionLabel: "VER ELENCO",
          actionView: "table",
          savedDate: gameDateLabel,
        });
      }
      const rolledNow = [...rolledOverContracts.values()].filter((p) => validSquad.includes(p));
      if (rolledNow.length > 0) {
        await Storage.appendInboxMessage({
          id: `contracts-rollover-${coach.currentDate}`,
          type: "contract",
          category: "squad",
          icon: "file-clock",
          color: "var(--warning)",
          title: `Contratos Prorrogados Mês a Mês (${rolledNow.length})`,
          desc: rolledNow.map((p) => escapeHtml(p.name)).join(", "),
          longDesc: `O elenco está no mínimo (11 atletas e 1 goleiro), então estes contratos encerrados foram prorrogados por 1 mês, com salário:<br><br>${rolledNow.map((p) => `• <strong>${escapeHtml(p.name)}</strong>`).join("<br>")}<br><br>Renove o contrato ou contrate reposição: com reposição, eles saem na virada seguinte.`,
          actionLabel: "VER ELENCO",
          actionView: "table",
          savedDate: gameDateLabel,
        });
      }
      if (newlyInjured.length > 0) {
        await Storage.appendInboxMessage({
          id: `dm-injury-${coach.currentDate}-${newlyInjured.map((x) => x.name).join("-")}`,
          type: "injury",
          category: "squad",
          icon: "heart-pulse",
          color: "#ff4444",
          title: `Boletim Médico: ${newlyInjured.length} Lesão(ões)`,
          desc: newlyInjured.map((x) => `${escapeHtml(x.name)} (${x.games} jogo(s))`).join(", "),
          longDesc: `O departamento médico confirmou desfalques após a última partida:<br><br>${newlyInjured.map((x) => `• <strong>${escapeHtml(x.name)}</strong>: ${describeInjury(x).text}, previsão de afastamento de <strong>${x.games}</strong> partida(s)`).join("<br>")}`,
          actionLabel: "AJUSTAR PRANCHETA",
          actionView: "pitch",
          savedDate: gameDateLabel,
          injured: newlyInjured,
        });
      }
      if (newlySuspended.length > 0) {
        await Storage.appendInboxMessage({
          id: `dm-susp-${coach.currentDate}-${newlySuspended.map((x) => x.name).join("-")}`,
          type: "suspension",
          category: "squad",
          icon: "shield-alert",
          color: "var(--warning)",
          title: `Suspensões: ${newlySuspended.map((x) => escapeHtml(x.name)).join(", ")}`,
          desc: `Atletas suspensos automaticamente para a próxima partida.`,
          longDesc: `Os seguintes jogadores estão suspensos para o próximo compromisso:<br><br>${newlySuspended.map((x) => `• <strong>${escapeHtml(x.name)}</strong> (${escapeHtml(x.reason)})`).join("<br>")}`,
          actionLabel: "VER PRANCHETA",
          actionView: "pitch",
          savedDate: gameDateLabel,
        });
      }
      if (recoveredNames.length > 0) {
        await Storage.appendInboxMessage({
          id: `dm-fit-${coach.currentDate}-${recoveredNames.join("-")}`,
          type: "medical",
          category: "squad",
          icon: "check-circle",
          color: "var(--accent)",
          title: `Alta Médica: ${recoveredNames.map(escapeHtml).join(", ")}`,
          desc: `Atleta(s) liberado(s) pelo DM e à disposição do treinador.`,
          longDesc: `Boas notícias! O departamento médico liberou os seguintes jogadores para voltar aos gramados:<br><br>${recoveredNames.map((n) => `• <strong>${escapeHtml(n)}</strong>`).join("<br>")}`,
          actionLabel: "ESCALAR TIME",
          actionView: "pitch",
          savedDate: gameDateLabel,
        });
      }
    }
    await saveToLocal();
  }
}

export function calculateOVR(stats, form = 0, isGK = false, position = null) {
  if (!stats) return 50;

  let avg;
  if (isGK || position === "GOL" || position === "GL") {
    const alc = stats.alc ?? stats.div ?? stats.sal ?? 70;
    const seg = stats.seg ?? stats.han ?? stats.man ?? 70;
    const esp = stats.esp ?? stats.par ?? stats.rep ?? 70;
    const ref = stats.ref ?? 70;
    const pos = stats.pos ?? 70;
    const vel = stats.vel ?? stats.spd ?? 40;
    const sta = stats.sta ?? stats.stm ?? 50;

    avg = ref * 0.3 + pos * 0.25 + alc * 0.2 + seg * 0.15 + ((esp + vel + sta) / 3) * 0.1;
  } else {
    const vel = stats.vel ?? stats.pac ?? stats.spd ?? 50;
    const fin = stats.fin ?? stats.sho ?? stats.atk ?? 50;
    const pas = stats.pas ?? 50;
    const dri = stats.dri ?? stats.atk ?? 50;
    const def = stats.def ?? 50;
    const fis = stats.fis ?? stats.phy ?? stats.str ?? 50;
    const sta = stats.sta ?? stats.stm ?? 50;

    if (position === "ZE" || position === "ZD") {
      avg = def * 0.4 + fis * 0.25 + pas * 0.15 + vel * 0.1 + sta * 0.1;
    } else if (position === "LE" || position === "LD") {
      avg = def * 0.3 + vel * 0.25 + pas * 0.2 + sta * 0.15 + dri * 0.1;
    } else if (position === "VOL") {
      avg = def * 0.3 + pas * 0.25 + fis * 0.2 + sta * 0.15 + dri * 0.1;
    } else if (position === "MC") {
      avg = pas * 0.3 + dri * 0.2 + def * 0.15 + sta * 0.15 + vel * 0.1 + fin * 0.1;
    } else if (position === "MEI") {
      avg = pas * 0.35 + dri * 0.3 + fin * 0.15 + vel * 0.1 + sta * 0.1;
    } else if (position === "ME" || position === "MD") {
      avg = vel * 0.3 + dri * 0.3 + pas * 0.2 + sta * 0.1 + fin * 0.1;
    } else if (position === "PE" || position === "PD") {
      avg = vel * 0.35 + dri * 0.3 + fin * 0.2 + pas * 0.1 + sta * 0.05;
    } else if (position === "SA") {
      avg = dri * 0.3 + fin * 0.25 + pas * 0.2 + vel * 0.15 + sta * 0.1;
    } else if (position === "CA") {
      avg = fin * 0.45 + fis * 0.2 + vel * 0.15 + dri * 0.1 + sta * 0.1;
    } else {
      avg = (vel + fin + pas + dri + def + fis + sta) / 7;
    }
  }

  const formBonus = getFormOvrDelta(form);
  return Math.min(99.9, Math.max(1, avg + formBonus));
}

export function updatePlayerData(playerId, newData) {
  const p = squad.find((x) => x && x.id === playerId);
  if (p) {
    Object.assign(p, newData);
    saveToLocal();
  }
}

export function performSwap(id1, id2) {
  const idx1 = squad.findIndex((p) => p && p.id === id1);
  const idx2 = squad.findIndex((p) => p && p.id === id2);
  if (idx1 !== -1 && idx2 !== -1) {
    squad[idx1].status = idx2 < 11 ? "titular" : "reserva";
    squad[idx2].status = idx1 < 11 ? "titular" : "reserva";
    [squad[idx1], squad[idx2]] = [squad[idx2], squad[idx1]];
    ensureCaptain();
    saveToLocal();
  }
}

export function saveToLocal() {
  return Storage.saveSquad(squad, seasonRollover);
}

export function setPlayerSquadGroup(playerId, group, swapOutId = null) {
  const player = squad.find((x) => x && x.id === playerId);
  if (!player) return { ok: false, reason: "not-found" };
  let result;
  if (group === "principal") {
    const swapOut =
      swapOutId !== null && swapOutId !== undefined
        ? squad.find((x) => x && x.id === swapOutId) || null
        : null;
    result = promotePlayer(squad, player, swapOut);
  } else {
    result = demotePlayer(squad, player);
  }
  if (result.ok) {
    ensureCaptain();
    saveToLocal();
  }
  return result;
}

export function saveTacticsToLocal() {
  return Storage.saveTactics(formations);
}

export async function initSystem(initialSquad) {
  dbgToast("Carregando dados do save...", "#333");
  try {
    Object.keys(matchInfo).forEach((k) => delete matchInfo[k]);
    activePlayerId = null;

    const saved = await Storage.getSquadState();
    seasonRollover = saved.seasonRollover;
    let rawSquad = [];
    if (Array.isArray(saved.squad)) {
      squad = saved.squad.filter(Boolean).map(normalizePlayer);
      squad.forEach((p, idx) => {
        p.status = idx < 11 ? "titular" : "reserva";
      });
      console.log(`[Core] Elenco carregado do Storage: ${squad.length} jogadores.`);
    } else {
      if (initialSquad && !Array.isArray(initialSquad) && initialSquad.squad) {
        rawSquad = initialSquad.squad;
      } else {
        rawSquad = Array.isArray(initialSquad) ? initialSquad : [];
      }
      squad = rawSquad.filter(Boolean).map(normalizePlayer);
      squad.forEach((p, idx) => {
        p.status = idx < 11 ? "titular" : "reserva";
      });
      console.log(`[Core] Novo elenco inicializado: ${squad.length} jogadores.`);
      await saveToLocal();
    }

    const coach = await Storage.getCoachInfo();
    // Semente da carreira: gravada no save (saves antigos ganham uma fixa).
    if (coach) {
      const seed = careerSeedFor(coach);
      // Grava se faltava ou estava inválida, para não mudar a cada carregamento.
      if (coach.careerSeed !== seed) {
        coach.careerSeed = seed;
        await Storage.saveCoachInfo(coach);
      }
      setCareerSeed(seed);
      // --- Migração idempotente de save antigo (confiança/eventos/objetivos) ---
      migrateCoachForEvents(coach);
      initConfidence(coach);
      initSeasonObjectives(coach, null);
    } else {
      setCareerSeed(null);
    }
    const squadGroupsResult = migrateSquadGroups(squad, coach || null);
    if (squadGroupsResult.changed) {
      await saveToLocal();
      if (coach) await Storage.saveCoachInfo(coach);
    }
    if (coach && coach.teamName) {
      setMatchInfo({ home: coach.teamName });
    } else {
      const teamFile = await Storage.getCurrentTeamFile();
      const team = teamFile
        ? (await Storage.getTeamsList()).find((t) => t.file === teamFile)
        : null;
      if (team) setMatchInfo({ home: team.name, tournament: team.league });
    }
    const savedHistory = await Storage.getMatchHistory();
    matchHistory = Array.isArray(savedHistory) ? savedHistory : [];

    const res = await fetch("data/tactics.json", { cache: "no-store" });
    if (res.ok) {
      defaultFormations = await res.json();
    }
    const savedFormations = await Storage.getTactics();
    if (savedFormations && Object.keys(savedFormations).length > 0) {
      formations = savedFormations;
    } else if (Object.keys(defaultFormations).length > 0) {
      formations = JSON.parse(JSON.stringify(defaultFormations));
    } else {
      formations = {};
    }

    dbgToast("Sistema pronto!", "#1a5c2a");
    return true;
  } catch (err) {
    console.error("Erro no initSystem:", err);
    dbgToast("Erro ao iniciar: " + err.message, "#8b0000");
    return err.message;
  }
}

export function resetFormationAlignment(formatName) {
  if (defaultFormations[formatName]) {
    formations[formatName] = JSON.parse(
      JSON.stringify(defaultFormations[formatName]),
    );
    Storage.saveTactics(formations);
  }
}

export async function downloadJSON() {
  const data = await Storage.exportSlot(null, {
    squad,
    formations,
    matchHistory,
  });
  Storage.markBackupTimestamp();
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `fut_dashboard_save_${Date.now()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function getRetirementChance(player) {
  const position = player.aptitude?.[0];
  const age = Number(player.age) || 25;
  let firstAge = 34;
  if (isGoalkeeper(player)) firstAge = 37;
  else if (position === "ZE" || position === "ZD") firstAge = 35;
  else if (["LE", "LD", "ME", "MD", "PE", "PD"].includes(position)) firstAge = 33;
  return age < firstAge ? 0 : Math.min(100, 8 + (age - firstAge) * 12) / 100;
}

export function formatAcademyPotential(player) {
  const [min, max] = Array.isArray(player.academyPotential) ? player.academyPotential : [];
  return Number.isInteger(min) && Number.isInteger(max) && min >= 1 && max <= 99 && min < max
    ? min + "–" + max + " OVR"
    : "";
}

const ACADEMY_FIRST_NAMES = {
  female: ["Alice", "Bianca", "Clara", "Helena", "Inês", "Júlia", "Lara", "Luísa", "Marina", "Sofia"],
  male: ["André", "Bruno", "Daniel", "Gabriel", "Hugo", "Lucas", "Mateus", "Rafael", "Tiago", "Tomás"],
};
const ACADEMY_LAST_NAMES = ["Alves", "Costa", "Dias", "Lima", "Martins", "Mendes", "Rocha", "Silva", "Sousa", "Vieira"];

/** Nome sorteado ou, se alguém do clube já usa, a próxima combinação livre (sem gastar sorteio). */
function freeAcademyName(first, last, firstNames, usedNames) {
  const all = firstNames.flatMap((f) => ACADEMY_LAST_NAMES.map((l) => f + " " + l));
  const start = all.indexOf(first + " " + last);
  for (let i = 0; i < all.length; i++) {
    const name = all[(start + i) % all.length];
    if (!usedNames.has(normalizeStr(name))) return name;
  }
  return all[start];
}

function promoteAcademyPlayers(roster, retired, year, gender, clubCountry = "", awayPlayers = []) {
  const retiredSet = new Set(retired);
  const active = roster.filter((p) => !retiredSet.has(p));
  // Jovem da base é do país do clube, não do aposentado que repõe: usa a dica
  // da liga/divisão quando ela combina com o elenco e, senão, a nacionalidade
  // dominante entre os que ficam (no formato já usado no save).
  const nationalityCounts = new Map();
  for (const p of active) {
    if (p.nationality) nationalityCounts.set(p.nationality, (nationalityCounts.get(p.nationality) || 0) + 1);
  }
  const dominantNationality = [...nationalityCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const hintedNationality = clubCountry
    ? active.find((p) => p.nationality && normalizeStr(formatNationalityPt(p.nationality)) === normalizeStr(formatNationalityPt(clubCountry)))?.nationality || clubCountry
    : null;
  const clubNationality = hintedNationality || dominantNationality || active[0]?.nationality || roster[0]?.nationality;
  // OVR inicial da fornada deriva da força dos titulares (top 11 do clube),
  // não da média do elenco inteiro, que os reservas puxam para baixo.
  const averageOvr = calculateClubAverageOvr(roster);
  const usedNumbers = new Set(active.map((p) => Number(p.number)));
  const usedNames = new Set([...roster, ...awayPlayers].map((p) => normalizeStr(p?.name || "")));
  let nextId = Math.max(0, ...roster.map((p) => Number(p.id) || 0)) + 1;

  const vacancies = retired.map((player) => {
    const pos = player.aptitude?.[0];
    return { player, position: ALL_POSITIONS.includes(pos) ? pos : "MC" };
  });
  // A fornada garante pelo menos 2 goleiros no elenco: vagas de goleiro
  // (dos aposentados ou criadas) vão para a frente, dentro do tamanho da
  // fornada, até completar os que faltam entre os que ficam.
  const missingKeepers = Math.max(0, 2 - active.filter(isGoalkeeper).length);
  if (missingKeepers > 0) {
    const keeperVacancies = [];
    for (let i = vacancies.length - 1; i >= 0 && keeperVacancies.length < missingKeepers; i--) {
      if (vacancies[i].position === "GOL") keeperVacancies.unshift(vacancies.splice(i, 1)[0]);
    }
    while (keeperVacancies.length < missingKeepers) keeperVacancies.push({ position: "GOL" });
    vacancies.unshift(...keeperVacancies);
  }

  const coverage = new Map(ALL_POSITIONS.map((pos) => [pos, active.filter((p) => p.aptitude?.[0] === pos).length]));
  const firstNames = ACADEMY_FIRST_NAMES[gender] || ACADEMY_FIRST_NAMES.male;
  const intakeSize = Math.min(6, Math.max(3, vacancies.length, 11 - active.length));
  const emergencySize = Math.max(0, 11 - active.length - intakeSize);
  const quality = [-6, 0, 0, 6][careerRNG("academy-quality", year).int(0, 3)];
  const promoted = [];
  const emergency = [];
  const replacements = new Map();
  const extraPlayers = [];
  for (let i = 0; i < intakeSize + emergencySize; i++) {
    const fromAcademy = i < intakeSize;
    const rng = careerRNG(fromAcademy ? "academy-intake" : "emergency-signing", year, i);
    const vacancy = vacancies[i];
    const leastCovered = Math.min(...coverage.values());
    const position = vacancy?.position || rng.pick(ALL_POSITIONS.filter((pos) => coverage.get(pos) === leastCovered));
    coverage.set(position, coverage.get(position) + 1);
    const age = fromAcademy ? rng.int(16, 19) : rng.int(24, 29);
    const targetOvr = Math.min(78, Math.max(40, Math.round(averageOvr) - rng.int(8, 16)));
    const statNames = position === "GOL"
      ? ["ref", "pos", "alc", "seg", "esp", "vel", "sta"]
      : ["vel", "fin", "pas", "dri", "def", "fis", "sta"];
    const stats = Object.fromEntries(statNames.map((key) => [key, targetOvr + rng.int(-6, 6)]));
    const ovr = Math.round(calculateOVR(stats, 0, position === "GOL", position));
    let number = 1;
    while (usedNumbers.has(number) && number < 99) number++;
    usedNumbers.add(number);
    const name = freeAcademyName(rng.pick(firstNames), rng.pick(ACADEMY_LAST_NAMES), firstNames, usedNames);
    usedNames.add(normalizeStr(name));
    const player = normalizePlayer({
      id: nextId++,
      name,
      nationality: fromAcademy ? clubNationality : vacancy?.player?.nationality || clubNationality,
      number, age, ovr, stats,
      aptitude: expandAptitudes([position]),
      contractMonths: fromAcademy ? 36 : 12,
      group:
        !fromAcademy && vacancy?.player?.group === "principal"
          ? "principal"
          : "B",
    });
    if (fromAcademy) {
      const potential = Math.min(95, ovr + 15 + quality + rng.int(-2, 2));
      player.academyPotentialOvr = potential;
      player.academyPotential = [potential - rng.int(3, 6), Math.min(99, potential + rng.int(3, 6))];
      promoted.push(player);
    } else {
      emergency.push(player);
    }
    if (vacancy?.player) replacements.set(vacancy.player, player);
    else extraPlayers.push(player);
  }

  // Preserva os titulares que ficam e remove aposentados mesmo sem reposição direta.
  const nextSquad = roster.map((p) => retiredSet.has(p) ? replacements.get(p) : p).filter(Boolean);
  nextSquad.push(...extraPlayers);
  nextSquad.forEach((p, i) => { p.status = i < 11 ? "titular" : "reserva"; });
  ensureTitularesPrincipal(nextSquad);
  enforcePrincipalCap(nextSquad);
  return { nextSquad, promoted, emergency };
}

/** Vira o ano de um jogador: idade, evolução, números zerados e aposentadoria anunciada. */
function rolloverPlayer(p, nextYear, savedDate, messages) {
  const prevAge = Number(p.age) || 25;
  p.age = prevAge + 1;
  const isGK = isGoalkeeper(p);
  const pos = p.aptitude?.[0] || null;
  const stats = p.stats;
  const oldRating = Number(p.baseOvr ?? p.ovr ?? p.rating) || 75;

  if (stats) {
    const beforeCalc = calculateOVR(stats, 0, isGK, pos);
    // Evolução da temporada com a semente da carreira (jogador + idade).
    const evoRng = careerRNG("season-evolution", p.id, prevAge);
    for (const s in stats) {
      let change = 0;
      if (prevAge <= 23) change = Math.floor(evoRng.next() * 4);
      else if (prevAge <= 28) change = Math.floor(evoRng.next() * 2);
      else if (prevAge >= 33) change = -Math.floor(evoRng.next() * 3);

      stats[s] = Math.min(99, Math.max(1, stats[s] + change));
    }
    const afterCalc = calculateOVR(stats, 0, isGK, pos);
    applyStatDeltaToOvr(p, beforeCalc, afterCalc);
  }

  const updatedBase = Number(p.baseOvr ?? p.ovr ?? p.rating) || 75;
  p.marketValue = calculateMarketValue(updatedBase, p.age);

  p.matchesPlayed = 0;
  p.sumRatings = 0;
  p.avgRating = 0;
  p.goals = 0;
  p.assists = 0;
  p.yellowCards = 0;
  p.fitness = 100;
  p.form = 0;
  p.tackles = 0;
  p.compStats = {};
  p.ratingHistory = [];
  p.lastMatchRating = null;
  p.matchStatus = "normal";
  delete p.suspensionGames;
  delete p.injuryGames;
  delete p.injury;
  syncPlayerOvrFromForm(p);

  const chance = getRetirementChance(p);
  if (!p.retiresAfterSeason && chance > 0 && careerRNG("retirement", nextYear, p.id).chance(chance)) {
    p.retiresAfterSeason = nextYear;
    const name = escapeHtml(p.name);
    messages.push({
      id: "retirement-" + nextYear + "-" + p.id,
      category: "squad",
      icon: "history",
      title: "Aposentadoria anunciada: " + name,
      desc: name + " vai se aposentar ao fim desta temporada.",
      longDesc: "<strong>" + name + "</strong> anunciou que esta será sua última temporada. Planeje a reposição para a próxima.",
      actionLabel: "VER ELENCO",
      actionView: "table",
      savedDate,
    });
  }
  return Number((updatedBase - oldRating).toFixed(1));
}

/** Seus emprestados também viram o ano. A marca no empréstimo evita repetir se a virada for retomada. */
function rolloverLoansOut(coach, year, savedDate) {
  const messages = [];
  const retired = [];
  const loans = coach.market?.loansOut || [];
  const pending = loans.filter((l) => l.rolledYear !== year);
  for (const l of pending) {
    l.rolledYear = year;
    if (Number.isInteger(l.player.retiresAfterSeason) && l.player.retiresAfterSeason <= year) retired.push(l);
    else rolloverPlayer(l.player, year + 1, savedDate, messages);
  }
  if (retired.length) coach.market.loansOut = loans.filter((l) => !retired.includes(l));
  for (const { player } of retired) {
    messages.push({
      id: "retired-on-loan-" + year + "-" + player.id,
      category: "squad",
      icon: "history",
      title: "Aposentadoria: " + escapeHtml(player.name),
      desc: escapeHtml(player.name) + " encerrou a carreira ao fim do empréstimo.",
      savedDate,
    });
  }
  return { changed: pending.length > 0, messages, retired: retired.map((l) => l.player) };
}

function buildSeasonRollover(year, league, coach) {
  const evolutionLog = [];
  const messages = [];
  const roster = structuredClone(squad.filter(Boolean));
  const retired = roster.filter((p) => Number.isInteger(p.retiresAfterSeason) && p.retiresAfterSeason <= year);
  const nextYear = year + 1;
  const europeanCalendar = league?.startMonth === 7 || String(league?.seasonName ?? "").includes("/");
  // Data das mensagens da virada: a data atual do jogo no momento da virada,
  // não o início da próxima temporada no calendário. Sem data atual no save,
  // mantém a derivação antiga (nunca o relógio do sistema).
  const savedDate = coach?.currentDate
    ? formatGameDateShort(coach.currentDate)
    : getSeasonStartDate(nextYear, coach?.calendarType || (europeanCalendar ? "eu" : "br"));
  for (const p of retired) evolutionLog.push(`<svg class="ui-svg-icon" viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M5 21V4M5 4h12v9H5M9 4v9M13 4v9M5 8.5h12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg> <strong>` + escapeHtml(p.name) + "</strong> se aposentou.");
  for (const p of roster) {
    if (retired.includes(p)) continue;
    const diffNum = rolloverPlayer(p, nextYear, savedDate, messages);
    const safeName = escapeHtml(p.name);
    if (Math.abs(diffNum) > 0.1) {
      if (diffNum > 0)
        evolutionLog.push(
          `<svg class="ui-svg-icon" viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M3 17l6-6 4 4 8-8M15 7h6v6" fill="none" stroke="var(--accent, #2ee59d)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg> <span style="color: var(--accent);">Evoluiu:</span> <strong>${safeName}</strong> (+${diffNum}).`,
        );
      else
        evolutionLog.push(
          `<svg class="ui-svg-icon" viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M3 7l6 6 4-4 8 8M15 17h6v-6" fill="none" stroke="var(--danger, #e5484d)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg> <span style="color: var(--danger);">Declinou:</span> <strong>${safeName}</strong> (${diffNum}).`,
        );
    }
  }

  const userDivision = (league?.divisions || []).find((d) => d.table?.some((t) => t.isUser));
  const leagueNameForCountry = league?.name || league?.leagueName || userDivision?.name || league?.divisions?.[0]?.name || matchInfo.tournament || "";
  const catalogCountry = leagueNameForCountry ? getLeagueInfo(leagueNameForCountry).country : "";
  const clubCountry = (typeof league?.country === "string" && league.country) ||
    (catalogCountry && !["América do Sul", "Europa", "Internacional"].includes(catalogCountry) ? catalogCountry : "");
  const { nextSquad, promoted, emergency } = promoteAcademyPlayers(
    roster, retired, nextYear, league?.gender, clubCountry,
    [...(coach?.market?.loansOut || []), ...(coach?.dealDesk?.loans || [])].map((l) => l.player),
  );
  for (const p of promoted) {
    evolutionLog.push(`<svg class="ui-svg-icon" viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M12 21V11M12 13c-4 0-7-2.5-7-6 3.5 0 7 2 7 6zM12 11c0-4 3-6.5 7-6.5 0 3.5-3 6.5-7 6.5z" fill="none" stroke="var(--accent, #2ee59d)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg> <strong>` + escapeHtml(p.name) + "</strong> subiu da base (" + p.aptitude[0] + ").");
  }
  const prospects = promoted.map((p) =>
    escapeHtml(p.name) + " (" + p.aptitude[0] + ", " + p.age + " anos) · potencial estimado " + formatAcademyPotential(p),
  );
  messages.push({
    id: "academy-intake-" + nextYear,
    category: "squad",
    icon: "user-plus",
    title: "Promoções da base",
    desc: promoted.length + " jovens subiram ao elenco principal.",
    longDesc: prospects.join("<br>"),
    actionLabel: "VER ELENCO",
    actionView: "table",
    savedDate,
  });
  if (emergency.length) {
    for (const p of emergency) {
      evolutionLog.push(`<svg class="ui-svg-icon" viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg> <strong>` + escapeHtml(p.name) + "</strong> chegou como reforço emergencial.");
    }
    messages.push({
      id: "emergency-signings-" + nextYear,
      category: "squad",
      icon: "users",
      title: "Reforços emergenciais",
      desc: "O clube completou o elenco mínimo com contratos de 12 meses.",
      longDesc: emergency.map((p) => escapeHtml(p.name) + " (" + p.aptitude[0] + ")").join("<br>"),
      actionLabel: "VER ELENCO",
      actionView: "table",
      savedDate,
    });
  }
  const retiredPlayers = retired.map(({ id, name, nationality, academyPotential }) => ({
    id, name, nationality, fromAcademy: Boolean(academyPotential),
  }));
  return { nextSquad, rollover: { year, evolutionLog, messages, retiredPlayers } };
}

export async function advanceSeason({ showModal = true, league } = {}) {
  league ??= await Storage.getLeagueData();
  const coach = await Storage.getCoachInfo();
  const year = Number(league?.baseYear) || Number.parseInt(league?.seasonName, 10) || (league?.startMonth === 7 ? 2025 : 2026);
  if (seasonRollover?.year !== year) {
    const { nextSquad, rollover } = buildSeasonRollover(year, league, coach);
    const previousSquad = squad;
    squad = nextSquad;
    ensureCaptain();
    try {
      // O elenco e a virada são gravados juntos para retomar inbox e liga em caso de falha.
      await Storage.saveSquad(squad, rollover);
    } catch (error) {
      squad = previousSquad;
      throw error;
    }
    seasonRollover = rollover;
  }
  const { evolutionLog, messages, retiredPlayers } = seasonRollover;
  if (coach) {
    const expiredFreeAgents = (coach.freeAgents || []).filter(({ player }) =>
      Number.isInteger(player?.retiresAfterSeason) && player.retiresAfterSeason <= year,
    );
    const onLoan = rolloverLoansOut(coach, year, coach.currentDate ? formatGameDateShort(coach.currentDate) : "");
    const retiredIds = new Set(retiredPlayers.map((p) => p.id));
    const proposals = (coach.proposals || []).filter((p) => !retiredIds.has(p.playerId));
    const retiredHistory = [...(coach.retiredPlayers || [])];
    for (const player of [...retiredPlayers, ...onLoan.retired, ...expiredFreeAgents.map((entry) => entry.player)]) {
      if (!player.name || !player.nationality || player.fromAcademy || player.academyPotential) continue;
      const alreadyListed = retiredHistory.some((p) =>
        normalizeStr(p.name) === normalizeStr(player.name) && normalizeStr(p.nationality) === normalizeStr(player.nationality),
      );
      if (!alreadyListed) retiredHistory.push({ name: player.name, nationality: player.nationality });
    }
    if (onLoan.changed || expiredFreeAgents.length || proposals.length !== (coach.proposals || []).length ||
      retiredHistory.length !== (coach.retiredPlayers || []).length) {
      coach.freeAgents = (coach.freeAgents || []).filter((entry) => !expiredFreeAgents.includes(entry));
      coach.proposals = proposals;
      coach.retiredPlayers = retiredHistory;
      await Storage.saveCoachInfo(coach);
    }
    for (const message of onLoan.messages) await Storage.appendInboxMessage(message);
  }
  for (const message of messages) await Storage.appendInboxMessage(message);
  if (coach) {
    const contractMessages = closeContractsSeason(coach, year + 1);
    await Storage.saveCoachInfo(coach);
    for (const message of contractMessages) await Storage.appendInboxMessage(message);
  }

  // --- Determinismo de eventos: agenda da próxima temporada sorteada de uma vez na virada ---
  try {
    const leagueData = await Storage.getLeagueData();
    const nextYear = year + 1;
    const agenda = rollSeasonAgenda(coach, leagueData, nextYear);
    if (agenda.length > 0) {
      const monthNames = ["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];
      const primeira = agenda[0];
      await Storage.appendInboxMessage({
        id: `eventos-agenda-${nextYear}`,
        type: "management",
        category: "management",
        icon: "calendar",
        color: "var(--accent)",
        title: `Agenda de Eventos da Temporada ${nextYear}`,
        desc: `${agenda.length} evento(s) previsto(s) para a temporada, um por mês, com prazo para decidir.`,
        longDesc: `A diretoria traçou ${agenda.length} evento(s) de decisão para a temporada ${nextYear} (máximo 1 por mês, 4 a 6 na temporada). Cada evento tem prazo e, se não houver escolha, a opção padrão é aplicada automaticamente. O primeiro evento está previsto para ${monthNames[primeira.month]}.`,
        actionLabel: "VER EVENTOS",
        actionView: "inbox",
        savedDate: coach?.currentDate ? formatGameDateShort(coach.currentDate) : "",
      });
    }
    // Avaliação de fim de temporada dos objetivos (pela inbox).
    const fim = evaluateObjectives(coach, leagueData, "end");
    for (const r of fim) {
      await Storage.appendInboxMessage({
        id: `objetivo-fim-${r.type}-${nextYear}`,
        type: "management",
        category: "management",
        icon: r.met ? "check-circle" : "alert-triangle",
        color: r.met ? "var(--accent)" : "#ff4444",
        title: `Objetivo de Temporada (fim): ${r.label}`,
        desc: r.met ? "Cumprido" : "Não cumprido",
        longDesc: `<strong>${r.label}</strong> — ${r.target}.<br>Situação: ${r.met ? "Cumprido" : "Não cumprido"}.<br>${r.note}`,
        actionLabel: "VER OBJETIVOS",
        actionView: "inbox",
        savedDate: coach?.currentDate ? formatGameDateShort(coach.currentDate) : "",
      });
    }
    await Storage.saveCoachInfo(coach || {});
  } catch (e) {
    console.error("[careerEvents] falha ao sortear agenda/avaliar objetivos:", e?.message);
  }

  if (showModal) {
    const reportHtml = `
      <div style="text-align: center; margin-bottom: 15px;">
          <h3 style="color: var(--accent); margin: 0 0 5px 0;">Fim de Temporada!</h3>
          <p style="font-size: 1rem; color: #aaa; margin: 0;">Relatório de Desempenho e Evolução</p>
      </div>
      <div style="max-height: 350px; overflow-y: auto; text-align: left; background: #1a1a1a; padding: 15px; border-radius: 8px; font-size: 0.9rem;">
          ${evolutionLog.length > 0 ? evolutionLog.map((l) => `<div style="margin-bottom: 8px; padding-bottom: 8px; border-bottom: 1px solid #333;">${l}</div>`).join("") : "<div style='text-align: center; color: #888;'>Nenhum jogador teve alterações significativas de atributos nesta temporada.</div>"}
      </div>
    `;
    await showCustomModal(reportHtml, "alert", "btn-primary");
  }

  return evolutionLog;
}

/**
 * Garante que haja um capitão. Sem argumentos, atua no elenco salvo.
 * Com uma lista (jogadores em campo), passa a braçadeira para o jogador
 * com mais OVR que ainda está em campo e o retorna.
 */
export function ensureCaptain(players = null) {
  if (!players) {
    const valid = squad.filter(Boolean);
    if (valid.length === 0) return null;
    valid.forEach((p) => {
      if (p.status !== "titular") p.captain = false;
    });
    const starters = valid.filter((p) => p.status === "titular");
    const pool = starters.length > 0 ? starters : valid;
    const currentCaps = pool.filter((p) => p.captain);
    if (currentCaps.length > 1) {
      currentCaps.slice(1).forEach((p) => {
        p.captain = false;
      });
    }
    if (currentCaps.length >= 1) return currentCaps[0];
    const newCap = [...pool].sort(
      (a, b) => (b.ovr ?? b.rating ?? 0) - (a.ovr ?? a.rating ?? 0),
    )[0];
    if (newCap) newCap.captain = true;
    return newCap || null;
  }

  players.forEach((p) => {
    if (p && (p.isExpelled || p.substitutedOut)) p.captain = false;
  });
  const onPitch = players.filter((p) => p && !p.isExpelled && !p.substitutedOut);
  if (onPitch.length === 0) return null;
  const activeCaps = onPitch.filter((p) => p.captain);
  if (activeCaps.length > 1) {
    activeCaps.slice(1).forEach((p) => {
      p.captain = false;
    });
  }
  if (activeCaps.length >= 1) return null;
  const newCap = [...onPitch].sort(
    (a, b) => (b.ovr || b.rating || 0) - (a.ovr || a.rating || 0),
  )[0];
  newCap.captain = true;
  return newCap;
}

// Jogadores com contrato zerado que podem sair sem deixar o elenco abaixo
// de 11 atletas ou sem goleiro.
export function selectExpiredContractDepartures(list = []) {
  const remaining = list.filter(Boolean);
  const out = [];
  for (const p of list.filter(Boolean)) {
    if (p.contractMonths !== 0) continue;
    if (remaining.length <= 11) break;
    if (isGoalkeeper(p) && remaining.filter((x) => isGoalkeeper(x)).length <= 1) continue;
    remaining.splice(remaining.indexOf(p), 1);
    out.push(p);
  }
  return out;
}

// Remove do elenco quem teve o contrato encerrado. O titular que sai é
// trocado antes pelo melhor reserva, para não deslocar a escalação em campo.
export function releaseExpiredContracts(validSquad) {
  const leaving = selectExpiredContractDepartures(validSquad);
  for (const p of leaving) {
    replaceUnavailableStarter(p);
    const idx = squad.indexOf(p);
    if (idx !== -1) {
      squad.splice(idx, 1);
      if (idx < 11 && squad[10]) squad[10].status = "titular";
    }
    const vIdx = validSquad.indexOf(p);
    if (vIdx !== -1) validSquad.splice(vIdx, 1);
  }
  return leaving;
}

// Contrato zerado que não pôde sair vira prorrogação de 1 mês.
export function rolloverExpiredContracts(list = []) {
  const rolled = [];
  for (const p of list.filter(Boolean)) {
    if (p.contractMonths !== 0) continue;
    p.contractMonths = 1;
    p.contractRollover = true;
    rolled.push(p);
  }
  return rolled;
}

export function removePlayer(playerId) {
  const index = squad.findIndex((p) => p && p.id === playerId);
  if (index !== -1) {
    squad.splice(index, 1);
    if (index < 11 && squad[10]) {
      squad[10].status = "titular";
    }
    saveToLocal();
    return true;
  }
  return false;
}
