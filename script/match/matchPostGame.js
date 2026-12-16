import { Storage } from "../core/appStorage.js";
import { getMatchNoteColor, getTeamLogoHTML } from "../ui/uiGraphics.js";
import { renderApp, switchMainView } from "../ui/uiMain.js";
import {
  simulateCurrentRound,
  repairNationalCupIfNeeded,
} from "../league/leagueMain.js";
import {
  escapeHtml,
  isGoalkeeper,
  formatMoney,
  formatGameDate,
  formatGameDateShort,
} from "../core/appUtils.js";
import { processMatchdayFinances } from "../core/financeEngine.js";
import { createRNG } from "../core/rng.js";
import { sortByDisplayPosition } from "../ui/cardComponents.js";

/**
 * Calcula a nota final pós-jogo (0.0 a 10.0) a partir da nota ao vivo,
 * aplicando exatamente o mesmo critério usado no modal e histórico.
 */
export function computeFinalPlayerRating(
  liveRating,
  { isWin = false, isDraw = false, isDefOrGK = false, awayScore = 0 } = {},
) {
  let r = (Number(liveRating) || 6.0) * 10;
  if (isWin) r += 3;
  else if (!isDraw) r -= 3;

  if (isDefOrGK) {
    if (awayScore === 0) r += 6;
    else r -= Math.min(8, awayScore * 2);
  }
  return Math.max(30, Math.min(100, Math.round(r))) / 10;
}

// Estatísticas na mesma ordem do placar (mandante x visitante). Na simulação,
// "home" é sempre o time do usuário, então troca quando ele joga fora.
export function formatPostGameStats(matchStats, isUserHome) {
  const pair = (userVal, oppVal) => (isUserHome ? [userVal, oppVal] : [oppVal, userVal]);
  const dec = (v) => String(v).replace(".", ",");
  const userPoss = Number(matchStats.homePossession) || 0;
  const [lPoss, rPoss] = pair(userPoss, 100 - userPoss);
  const [lShots, rShots] = pair(matchStats.homeShots, matchStats.awayShots);
  const [lXG, rXG] = pair(matchStats.homeXG, matchStats.awayXG);
  return `Posse ${lPoss}% x ${rPoss}% | Chutes ${lShots} x ${rShots} | xG ${dec(lXG)} x ${dec(rXG)}`;
}

function sortStandingRows(table = []) {
  return [...table].sort((a, b) => {
    if ((b.pts || 0) !== (a.pts || 0)) return (b.pts || 0) - (a.pts || 0);
    if ((b.w || 0) !== (a.w || 0)) return (b.w || 0) - (a.w || 0);
    if ((b.gd || 0) !== (a.gd || 0)) return (b.gd || 0) - (a.gd || 0);
    return (b.gf || 0) - (a.gf || 0);
  });
}

function formatStatRowsHtml(matchStats, isUserHome) {
  if (!matchStats) {
    return `<div class="postmatch-empty">Estatísticas detalhadas indisponíveis para esta partida.</div>`;
  }
  const pair = (userVal, oppVal) => (isUserHome ? [userVal, oppVal] : [oppVal, userVal]);
  const userPoss = Number(matchStats.homePossession) || 0;
  const rows = [
    { label: "Posse de Bola", pair: pair(userPoss, 100 - userPoss), suffix: "%", isDec: false },
    { label: "Chutes", pair: pair(matchStats.homeShots || 0, matchStats.awayShots || 0), suffix: "", isDec: false },
    { label: "Chutes no Alvo", pair: pair(matchStats.homeShotsOnTarget || 0, matchStats.awayShotsOnTarget || 0), suffix: "", isDec: false },
    { label: "xG (Gols Esperados)", pair: pair(Number(matchStats.homeXG || 0), Number(matchStats.awayXG || 0)), suffix: "", isDec: true },
    { label: "Defesas", pair: pair(matchStats.homeSaves || 0, matchStats.awaySaves || 0), suffix: "", isDec: false },
    { label: "Escanteios", pair: pair(matchStats.homeCorners || 0, matchStats.awayCorners || 0), suffix: "", isDec: false },
  ];
  if (matchStats.homePasses !== undefined || matchStats.awayPasses !== undefined) {
    rows.push({ label: "Passes", pair: pair(matchStats.homePasses || 0, matchStats.awayPasses || 0), suffix: "", isDec: false });
  }
  if (matchStats.homeFouls !== undefined || matchStats.awayFouls !== undefined) {
    rows.push({ label: "Faltas", pair: pair(matchStats.homeFouls || 0, matchStats.awayFouls || 0), suffix: "", isDec: false });
  }

  return rows
    .map((row) => {
      const [lRaw, rRaw] = row.pair;
      const total = Math.max(0.01, Number(lRaw) + Number(rRaw));
      const lPct = row.label === "Posse de Bola" ? Number(lRaw) : (Number(lRaw) / total) * 100;
      const rPct = 100 - lPct;
      const fmt = (val) =>
        row.isDec ? Number(val).toFixed(2).replace(".", ",") : `${val}${row.suffix}`;
      const leftCls = isUserHome ? "user" : "opp";
      const rightCls = isUserHome ? "opp" : "user";
      return `<div class="sim-stat-row postmatch-stat-row">
        <span class="sim-stat-num">${escapeHtml(fmt(lRaw))}</span>
        <span class="sim-stat-label">${escapeHtml(row.label)}</span>
        <span class="sim-stat-num">${escapeHtml(fmt(rRaw))}</span>
        <div class="sim-stat-bar">
          <div class="sim-stat-seg ${leftCls}" style="width: ${lPct.toFixed(1)}%"></div>
          <div class="sim-stat-seg ${rightCls}" style="width: ${rPct.toFixed(1)}%"></div>
        </div>
      </div>`;
    })
    .join("");
}

function renderRatingsColumn(teamName, players, compName) {
  const sorted = sortByDisplayPosition([...(players || [])], (r) => r.pos).sort(
    (a, b) => (b.rating || 0) - (a.rating || 0),
  );
  const rowsHtml = sorted.length
    ? sorted
        .map((p) => {
          const val = (p.rating || 60) / 10;
          const noteColor = getMatchNoteColor(val);
          return `<div class="postmatch-player-row">
            <span class="postmatch-player-pos">${escapeHtml(p.pos || "JOG")}</span>
            <span class="postmatch-player-name">${escapeHtml(p.name)}</span>
            <span class="postmatch-player-note" style="background: ${noteColor};">${val.toFixed(1).replace(".", ",")}</span>
          </div>`;
        })
        .join("")
    : `<div class="postmatch-empty">Sem notas registradas.</div>`;

  return `<section class="postmatch-panel postmatch-ratings-panel">
    <div class="postmatch-panel-head">
      ${getTeamLogoHTML(teamName, compName, 22)}
      <span>${escapeHtml(teamName)}</span>
    </div>
    <div class="postmatch-ratings-list">${rowsHtml}</div>
  </section>`;
}

function buildCompetitionImpactHtml({
  compType,
  competitionName,
  phaseLabel,
  aggregateText,
  leagueBefore,
  updatedLeague,
  leagueData,
  homeScore,
  awayScore,
  userTeamName,
  oppTeamName,
}) {
  if (compType === "league" && updatedLeague) {
    const div =
      (updatedLeague.divisions || []).find((d) => (d.table || []).some((t) => t.isUser)) ||
      (updatedLeague.divisions || [])[0] ||
      updatedLeague;
    const sortedAfter = sortStandingRows(div?.table || []);
    const afterIdx = sortedAfter.findIndex((t) => t.isUser);
    const afterRow = afterIdx >= 0 ? sortedAfter[afterIdx] : null;
    if (afterRow) {
      const afterPos = afterIdx + 1;
      const leaderPts = sortedAfter[0]?.pts ?? afterRow.pts ?? 0;
      const beforePos = leagueBefore?.pos || afterPos;
      const delta = beforePos - afterPos;
      const deltaBadge =
        delta > 0
          ? `<span class="postmatch-impact-delta up">▲ Subiu ${delta} ${delta === 1 ? "posição" : "posições"}</span>`
          : delta < 0
            ? `<span class="postmatch-impact-delta down">▼ Caiu ${Math.abs(delta)} ${Math.abs(delta) === 1 ? "posição" : "posições"}</span>`
            : `<span class="postmatch-impact-delta flat">■ Manteve o ${afterPos}º lugar</span>`;
      const gdStr = afterRow.gd > 0 ? `+${afterRow.gd}` : `${afterRow.gd ?? 0}`;
      const gapStr = afterPos === 1 ? "Líder da competição" : `${leaderPts - (afterRow.pts || 0)} pts do líder`;
      return `<div class="postmatch-impact-card">
        <div class="postmatch-impact-title">O que mudou na tabela · ${escapeHtml(competitionName || div?.name || "Liga")}</div>
        <div class="postmatch-impact-main">
          <span class="postmatch-impact-pos">${afterPos}º</span>
          <div class="postmatch-impact-meta">
            <div><strong>${afterRow.pts} pts</strong> · ${afterRow.w}V ${afterRow.d}E ${afterRow.l}D · SG ${gdStr}</div>
            <div class="postmatch-impact-sub">${deltaBadge} · <span>${escapeHtml(gapStr)}</span></div>
          </div>
        </div>
      </div>`;
    }
  }

  if (compType === "cup") {
    const phaseName =
      phaseLabel ||
      leagueData?.cup?.phaseNames?.[leagueData?.cup?.currentPhaseIndex || 0] ||
      "Copa Nacional";
    const aggInfo = aggregateText
      ? `Placar agregado: ${escapeHtml(aggregateText)}`
      : `Placar do confronto: ${homeScore} x ${awayScore}`;
    return `<div class="postmatch-impact-card">
      <div class="postmatch-impact-title">Situação na Copa · ${escapeHtml(phaseName)}</div>
      <div class="postmatch-impact-meta">
        <div><strong>${escapeHtml(aggInfo)}</strong></div>
        <div class="postmatch-impact-sub">Confrontos restantes da fase são encerrados na virada de rodada.</div>
      </div>
    </div>`;
  }

  if (compType === "continental") {
    const cont = leagueData?.continentalCup;
    const phaseName = phaseLabel || cont?.phaseNames?.[cont?.currentPhaseIndex || 0] || "Torneio Continental";
    const userGroup =
      cont && (cont.currentPhaseIndex || 0) < 3 && Array.isArray(cont.groups)
        ? cont.groups.find((g) => (g.teams || []).some((t) => t.name === userTeamName || t.isUser))
        : null;
    if (userGroup) {
      const sortedGroup = sortStandingRows(userGroup.teams || []);
      const idx = sortedGroup.findIndex((t) => t.name === userTeamName || t.isUser);
      const row = idx >= 0 ? sortedGroup[idx] : null;
      if (row) {
        return `<div class="postmatch-impact-card">
          <div class="postmatch-impact-title">Grupo ${escapeHtml(userGroup.name)} · ${escapeHtml(phaseName)}</div>
          <div class="postmatch-impact-main">
            <span class="postmatch-impact-pos">${idx + 1}º</span>
            <div class="postmatch-impact-meta">
              <div><strong>${row.pts} pts</strong> · ${row.w}V ${row.d}E ${row.l}D · SG ${row.gd > 0 ? `+${row.gd}` : row.gd}</div>
              <div class="postmatch-impact-sub">${idx < 2 ? "Zona de classificação às oitavas" : "Fora do G-2 do grupo no momento"}</div>
            </div>
          </div>
        </div>`;
      }
    }
    return `<div class="postmatch-impact-card">
      <div class="postmatch-impact-title">Torneio Continental · ${escapeHtml(phaseName)}</div>
      <div class="postmatch-impact-meta">
        <div><strong>${escapeHtml(aggregateText || `${userTeamName} ${homeScore} x ${awayScore} ${oppTeamName}`)}</strong></div>
        <div class="postmatch-impact-sub">Resultado oficial registrado na competição.</div>
      </div>
    </div>`;
  }

  return `<div class="postmatch-impact-card">
    <div class="postmatch-impact-title">Amistoso Internacional</div>
    <div class="postmatch-impact-meta">
      <div><strong>Ritmo e forma física atualizados</strong></div>
      <div class="postmatch-impact-sub">Partida preparatória sem impacto em tabela de campeonato.</div>
    </div>
  </div>`;
}

export const handleMatchPostGame = async ({
  compTheme = "",
  competitionName = "",
  phaseLabel = "",
  aggregateText = "",
  matchDateISO = "",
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
  closeSimulationView,
  squad,
  applyMatchResults,
  registerMatchResult,
  liveRatings = null,
  ratingsFinalized = false,
  penaltiesResult = null,
  matchStats = null,
  rng = null,
  matchSeed = null,
}) => {
  const activeRng = rng || createRNG(matchSeed);
  const homePlayerRatings = {};
  const userTeamName = matchInfo.home || "Seu Time";
  const isUserHome = isLeagueMatch
    ? isHomeInLeague
    : isCupMatch
      ? isHomeInCup
      : isContinentalMatch
        ? isHomeInContinental
        : true;

  let compType = "friendly";
  if (isCupMatch) compType = "cup";
  else if (isContinentalMatch) compType = "continental";
  else if (isLeagueMatch) compType = "league";

  const isWin = homeScore > awayScore;
  const isDraw = homeScore === awayScore;

  const fallbackPen = window.simPenalties || null;
  window.simPenalties = null;
  const finalPenalties = penaltiesResult || fallbackPen;
  const homePenScore = finalPenalties ? finalPenalties.home : null;
  const awayPenScore = finalPenalties ? finalPenalties.away : null;

  let bestPlayer = { name: "Nenhum", rating: 0 };
  const playersReport = [];

  const validSquad = (squad || []).filter(Boolean);
  homePlayedIds.forEach((id) => {
    const p = validSquad.find((x) => x.id === id);
    if (!p) return;

    let finalRating;
    if (liveRatings && Number.isFinite(liveRatings[id])) {
      if (ratingsFinalized) {
        finalRating = Math.max(30, Math.min(100, Math.round(liveRatings[id] * 10)));
      } else {
        const isDefOrGK =
          isGoalkeeper(p) ||
          (p.aptitude && ["ZE", "ZD", "LE", "LD", "VOL"].includes(p.aptitude[0]));
        finalRating = Math.round(
          computeFinalPlayerRating(liveRatings[id], {
            isWin,
            isDraw,
            isDefOrGK,
            awayScore,
          }) * 10,
        );
      }
    } else {
      let r = 60;
      if (isWin) r += 5;
      else if (!isDraw) r -= 5;

      const goals = (homeScorersIds || []).filter((gId) => gId === id).length;
      const assists = (homeAssistsIds || []).filter((aId) => aId === id).length;
      const tackles = (homeTacklesIds || []).filter((tId) => tId === id).length;
      r += goals * 15 + assists * 8 + Math.min(10, tackles * 2);

      const hasRed = (homeCards || []).some((c) => c.id === id && c.type === "red");
      const hasYellow = (homeCards || []).some((c) => c.id === id && c.type === "yellow");
      if (hasRed) r -= 15;
      else if (hasYellow) r -= 5;

      const isDefOrGK =
        isGoalkeeper(p) ||
        (p.aptitude && ["ZE", "ZD", "LE", "LD", "VOL"].includes(p.aptitude[0]));
      if (isDefOrGK) {
        if (awayScore === 0) r += 10;
        else r -= awayScore * 3;
      }

      r += activeRng.next() * 15 - 7.5;
      finalRating = Math.max(30, Math.min(100, Math.round(r)));
    }
    homePlayerRatings[id] = finalRating / 10;

    playersReport.push({ name: p.name, rating: finalRating, pos: p.aptitude?.[0] });
    if (finalRating > bestPlayer.rating) {
      bestPlayer = { name: p.name, rating: finalRating };
    }
  });

  const countByName = (arr) =>
    (arr || []).reduce((acc, name) => {
      acc[name] = (acc[name] || 0) + 1;
      return acc;
    }, {});

  const homeScorersCount = countByName(homeScorers);
  const awayScorersCount = countByName(awayScorers);
  const homeAssistsCount = countByName(homeAssists);
  const awayAssistsCount = countByName(awayAssists);

  // Placar e colunas alinhados na ordem mandante (esquerda) x visitante (direita)
  const [leftName, rightName] = isUserHome
    ? [userTeamName, currentOpponent.name]
    : [currentOpponent.name, userTeamName];
  const [leftScore, rightScore] = isUserHome
    ? [homeScore, awayScore]
    : [awayScore, homeScore];
  const [leftPen, rightPen] = isUserHome
    ? [homePenScore, awayPenScore]
    : [awayPenScore, homePenScore];
  const [leftScorers, rightScorers] = isUserHome
    ? [homeScorersCount, awayScorersCount]
    : [awayScorersCount, homeScorersCount];
  const [leftAssists, rightAssists] = isUserHome
    ? [homeAssistsCount, awayAssistsCount]
    : [awayAssistsCount, homeAssistsCount];

  let scoreDisplay = `${leftScore} x ${rightScore}`;
  if (homePenScore !== null && awayPenScore !== null) {
    scoreDisplay = `${leftScore} (${leftPen}) - (${rightPen}) ${rightScore}`;
  }

  let leagueBefore = null;
  if (isLeagueMatch && leagueData) {
    const beforeDiv =
      (leagueData.divisions || []).find((d) => (d.table || []).some((t) => t.isUser)) ||
      (leagueData.divisions || [])[0] ||
      leagueData;
    const sortedBefore = sortStandingRows(beforeDiv?.table || []);
    const beforeIdx = sortedBefore.findIndex((t) => t.isUser);
    if (beforeIdx >= 0) {
      leagueBefore = { pos: beforeIdx + 1, pts: sortedBefore[beforeIdx].pts || 0 };
    }
  }

  if (leagueData && compType !== "friendly") {
    leagueData.lastMatchDate = currentMatchDate;
  }

  // Data interna do DIA DO JOGO: applyMatchResults avança o relógio da
  // carreira para o próximo compromisso, então o relatório, o histórico e a
  // bilheteria precisam usar a data capturada antes (antes ficavam com a data
  // do jogo seguinte).
  const matchDayISO = (await Storage.getCoachInfo())?.currentDate || null;

  await applyMatchResults(
    homePlayerRatings,
    homeScorersIds,
    homeAssistsIds,
    homeCards,
    homeInjuriesList,
    homeTacklesIds,
    homeFitnessTracker,
    compType,
    awayScore,
  );

  const coachForDate = await Storage.getCoachInfo();
  const oppOvrEst = currentOpponent?.ovr || 75;
  let matchdayRev = 0;
  if (coachForDate) {
    matchdayRev = processMatchdayFinances(coachForDate, squad, {
      isHome: isUserHome,
      compType,
      oppName: currentOpponent.name,
      oppOvr: oppOvrEst,
      isWin,
      gameDate: matchDayISO || coachForDate.currentDate,
    });
    if (matchdayRev > 0) {
      await Storage.saveCoachInfo(coachForDate);
    }
  }

  await registerMatchResult(
    userTeamName,
    currentOpponent.name,
    homeScore,
    awayScore,
    {
      isHome: isUserHome,
      compType,
      gameDate: matchDayISO || coachForDate?.currentDate || null,
      matchStats,
      mvp: bestPlayer.name,
      scorers: homeScorers,
      seed: matchSeed ?? rng?.seed ?? null,
      userMatch: true,
    },
  );

  const compLabel =
    compType === "cup"
      ? "Copa Nacional"
      : compType === "continental"
        ? "Torneio Continental"
        : compType === "friendly"
          ? "Amistoso"
          : "Liga Nacional";
  const resultLabel = isWin ? "Vitória" : isDraw ? "Empate" : "Derrota";
  const matchDayForLabel = matchDayISO || coachForDate?.currentDate;
  const savedDateLabel = matchDayForLabel
    ? formatGameDateShort(matchDayForLabel)
    : undefined;
  const statsLine = matchStats
    ? `<br><br><strong>Estatísticas:</strong> ${formatPostGameStats(matchStats, isUserHome)}`
    : "";
  const gateLine =
    matchdayRev > 0
      ? `<br><strong>Bilheteria (Mandante):</strong> +${formatMoney(matchdayRev)}`
      : "";
  await Storage.appendInboxMessage({
    id: `postmatch-${Date.now()}-${compType}`,
    type: "match-result",
    category: "match",
    icon: isWin ? "check-circle" : isDraw ? "minus-circle" : "x-circle",
    color: isWin ? "var(--rating-high)" : isDraw ? "var(--warning)" : "#ff4444",
    title: `${resultLabel}: ${leftName} ${scoreDisplay} ${rightName}`,
    desc: `${compLabel} • MVP: ${escapeHtml(bestPlayer.name)} (${((bestPlayer.rating || 60) / 10).toFixed(1).replace(".", ",")})`,
    longDesc: `Relatório oficial pós-jogo (<strong>${compLabel}</strong>):<br><br><strong>Placar:</strong> ${escapeHtml(leftName)} ${scoreDisplay} ${escapeHtml(rightName)}<br><strong>MVP:</strong> ${escapeHtml(bestPlayer.name)} (${((bestPlayer.rating || 60) / 10).toFixed(1).replace(".", ",")})<br><strong>Nossos gols:</strong> ${homeScorers.length ? escapeHtml(homeScorers.join(", ")) : "Nenhum"}${statsLine}${gateLine}`,
    actionLabel: compType === "league" ? "VER TABELA" : "VER ESTATÍSTICAS",
    actionView: compType === "league" ? "league" : "teamStats",
    savedDate: savedDateLabel,
  });

  const renderDedicatedPostMatch = async ({ awayPlayers = [], updatedLeague = null } = {}) => {
    const postMatchView = document.getElementById("postMatchView");
    const postMatchBand = document.getElementById("postMatchBand");
    const postMatchBody = document.getElementById("postMatchBody");
    const postMatchConfirmBtn = document.getElementById("postMatchConfirmBtn");

    if (!postMatchView || !postMatchBand || !postMatchBody || !postMatchConfirmBtn) {
      closeSimulationView();
      renderApp();
      return;
    }

    let overallBest = { ...bestPlayer, team: userTeamName };
    awayPlayers.forEach((p) => {
      if (p.rating > overallBest.rating) {
        overallBest = { name: p.name, rating: p.rating, team: currentOpponent.name };
      }
    });

    const displayCompTitle =
      competitionName ||
      (compType === "cup"
        ? leagueData?.cup?.name || "Copa Nacional"
        : compType === "continental"
          ? leagueData?.continentalCup?.name || "Torneio Continental"
          : compType === "league"
            ? updatedLeague?.divisions?.[0]?.name || "Liga Nacional"
            : "Amistoso Internacional");

    const effectiveTheme = compType === "friendly" ? "" : compTheme;
    if (effectiveTheme) {
      postMatchBand.classList.add("comp-themed");
      postMatchBand.dataset.compTheme = effectiveTheme;
    } else {
      postMatchBand.classList.remove("comp-themed");
      delete postMatchBand.dataset.compTheme;
    }

    const bandDate = matchDayISO ? formatGameDate(matchDayISO) : matchDateISO ? formatGameDate(matchDateISO) : "";
    const bandItems = [phaseLabel, aggregateText && `Agregado ${aggregateText}`, bandDate, `Estádio do ${leftName}`].filter(Boolean);
    postMatchBand.innerHTML = `<span class="postmatch-comp">${escapeHtml(displayCompTitle)}</span>${bandItems.map((t) => `<span class="postmatch-band-item">${escapeHtml(t)}</span>`).join("")}`;

    const formatSideEvents = (scorersObj, assistsObj) => {
      const gList = Object.entries(scorersObj || {}).map(([name, c]) => `<span class="postmatch-event-pill">⚽ ${escapeHtml(name)}${c > 1 ? ` (${c})` : ""}</span>`);
      const aList = Object.entries(assistsObj || {}).map(([name, c]) => `<span class="postmatch-event-pill assist">👟 ${escapeHtml(name)}${c > 1 ? ` (${c})` : ""}</span>`);
      const all = [...gList, ...aList];
      return all.length ? all.join("") : `<span class="postmatch-event-empty">Sem participações diretas</span>`;
    };

    const mvpVal = (overallBest.rating || 60) / 10;
    const mvpColor = getMatchNoteColor(mvpVal);
    const [leftPlayersReport, rightPlayersReport] = isUserHome
      ? [playersReport, awayPlayers]
      : [awayPlayers, playersReport];

    const impactHtml = buildCompetitionImpactHtml({
      compType,
      competitionName: displayCompTitle,
      phaseLabel,
      aggregateText,
      leagueBefore,
      updatedLeague,
      leagueData,
      homeScore,
      awayScore,
      userTeamName,
      oppTeamName: currentOpponent.name,
    });

    postMatchBody.innerHTML = `
      <section class="postmatch-hero">
        <div class="postmatch-team-side home">
          <div class="postmatch-team-head">
            <div class="postmatch-team-meta">
              <div class="postmatch-team-name">${escapeHtml(leftName)}</div>
              <div class="postmatch-team-role">Mandante</div>
            </div>
            ${getTeamLogoHTML(leftName, displayCompTitle, 52)}
          </div>
          <div class="postmatch-events-list home">${formatSideEvents(leftScorers, leftAssists)}</div>
        </div>

        <div class="postmatch-score-center">
          <div class="postmatch-score-pill">${escapeHtml(scoreDisplay)}</div>
          <div class="postmatch-mvp-badge" title="Melhor em Campo">
            <span class="postmatch-mvp-star">★ MVP</span>
            <span class="postmatch-mvp-name">${escapeHtml(overallBest.name)}</span>
            <span class="postmatch-mvp-note" style="background: ${mvpColor};">${mvpVal.toFixed(1).replace(".", ",")}</span>
          </div>
        </div>

        <div class="postmatch-team-side away">
          <div class="postmatch-team-head">
            ${getTeamLogoHTML(rightName, displayCompTitle, 52)}
            <div class="postmatch-team-meta">
              <div class="postmatch-team-name">${escapeHtml(rightName)}</div>
              <div class="postmatch-team-role">Visitante</div>
            </div>
          </div>
          <div class="postmatch-events-list away">${formatSideEvents(rightScorers, rightAssists)}</div>
        </div>
      </section>

      <div class="postmatch-grid">
        ${renderRatingsColumn(leftName, leftPlayersReport, displayCompTitle)}
        <section class="postmatch-panel postmatch-center-panel">
          <div class="postmatch-panel-head">Estatísticas da Partida</div>
          <div class="postmatch-stats-list">${formatStatRowsHtml(matchStats, isUserHome)}</div>
          ${impactHtml}
        </section>
        ${renderRatingsColumn(rightName, rightPlayersReport, displayCompTitle)}
      </div>
    `;

    switchMainView("postmatch");
    import("../ui/teams.js").then((m) => m.loadBadgesLazy?.()).catch(() => {});

    await new Promise((resolve) => {
      postMatchConfirmBtn.onclick = () => {
        closeSimulationView();
        switchMainView("dashboard");
        renderApp();
        resolve();
      };
    });
  };

  if (isLeagueMatch && leagueData) {
    leagueMatch.played = true;
    const recordedSeed = matchSeed ?? rng?.seed ?? null;
    if (recordedSeed !== null && recordedSeed !== undefined) {
      leagueMatch.seed = recordedSeed;
    }
    if (isHomeInLeague) {
      leagueMatch.homeScore = homeScore;
      leagueMatch.awayScore = awayScore;
    } else {
      leagueMatch.homeScore = awayScore;
      leagueMatch.awayScore = homeScore;
    }

    const getTeam = (id) => {
      if (leagueData.divisions) {
        for (const d of leagueData.divisions) {
          const t = (d.table || []).find((x) => x.id === id);
          if (t) return t;
        }
      }
      return leagueData.table?.find((x) => x.id === id) || null;
    };

    const homeTeam = getTeam(leagueMatch.home);
    const awayTeam = getTeam(leagueMatch.away);

    if (homeTeam && awayTeam) {
      homeTeam.p++;
      homeTeam.gf += leagueMatch.homeScore;
      homeTeam.ga += leagueMatch.awayScore;
      homeTeam.gd = homeTeam.gf - homeTeam.ga;
      awayTeam.p++;
      awayTeam.gf += leagueMatch.awayScore;
      awayTeam.ga += leagueMatch.homeScore;
      awayTeam.gd = awayTeam.gf - awayTeam.ga;

      if (leagueMatch.homeScore > leagueMatch.awayScore) {
        homeTeam.w++;
        homeTeam.pts += 3;
        awayTeam.l++;
      } else if (leagueMatch.awayScore > leagueMatch.homeScore) {
        awayTeam.w++;
        awayTeam.pts += 3;
        homeTeam.l++;
      } else {
        homeTeam.d++;
        awayTeam.d++;
        homeTeam.pts += 1;
        awayTeam.pts += 1;
      }

      if (!leagueData.scorers) leagueData.scorers = {};
      const updateScorers = (scorersArr, teamName) => {
        (scorersArr || []).forEach((name) => {
          const key = `${name} (${teamName})`;
          if (!leagueData.scorers[key])
            leagueData.scorers[key] = { name, team: teamName, goals: 0 };
          leagueData.scorers[key].goals++;
        });
      };
      updateScorers(isHomeInLeague ? homeScorers : awayScorers, homeTeam.name);
      updateScorers(isHomeInLeague ? awayScorers : homeScorers, awayTeam.name);

      if (!leagueData.assists) leagueData.assists = {};
      const updateAssists = (assistsArr, teamName) => {
        (assistsArr || []).forEach((name) => {
          const key = `${name} (${teamName})`;
          if (!leagueData.assists[key])
            leagueData.assists[key] = {
              name,
              team: teamName,
              assists: 0,
            };
          leagueData.assists[key].assists++;
        });
      };
      updateAssists(isHomeInLeague ? homeAssists : awayAssists, homeTeam.name);
      updateAssists(isHomeInLeague ? awayAssists : homeAssists, awayTeam.name);
    }

    if (!leagueData.ratings) leagueData.ratings = {};
    const updateRatings = (ratingsArr, teamName) => {
      ratingsArr.forEach((p) => {
        const key = `${p.name} (${teamName})`;
        if (!leagueData.ratings[key])
          leagueData.ratings[key] = {
            name: p.name,
            team: teamName,
            sumRatings: 0,
            matches: 0,
          };
        leagueData.ratings[key].sumRatings += p.rating / 10;
        leagueData.ratings[key].matches++;
      });
    };
    updateRatings(playersReport, userTeamName);
    const awayPlayersReport = (awayActivePlayers || []).map((p) => {
      let r = 60 + (!isWin && !isDraw ? 5 : 0) - (isWin ? 5 : 0);
      r += (awayScorers || []).filter((n) => n === p.name).length * 15;
      return {
        name: p.name,
        pos: p.aptitude?.[0] || "MC",
        rating: Math.max(
          30,
          Math.min(100, Math.round(r + (activeRng.next() * 15 - 7.5))),
        ),
      };
    });
    updateRatings(awayPlayersReport, currentOpponent.name);

    await Storage.saveLeagueData(leagueData);

    await simulateCurrentRound(true);

    const updatedLeague = await Storage.getLeagueData();
    if (updatedLeague) {
      await repairNationalCupIfNeeded(updatedLeague);
    }
    await renderDedicatedPostMatch({
      awayPlayers: awayPlayersReport,
      updatedLeague,
    });
    return;
  } else if (isCupMatch && leagueData) {
    cupMatch.played = true;
    const recordedSeed = matchSeed ?? rng?.seed ?? null;
    if (recordedSeed !== null && recordedSeed !== undefined) {
      cupMatch.seed = recordedSeed;
    }
    if (isHomeInCup) {
      cupMatch.homeScore = homeScore;
      cupMatch.awayScore = awayScore;
      if (homePenScore !== null && awayPenScore !== null) {
        cupMatch.homePen = homePenScore;
        cupMatch.awayPen = awayPenScore;
      }
    } else {
      cupMatch.homeScore = awayScore;
      cupMatch.awayScore = homeScore;
      if (homePenScore !== null && awayPenScore !== null) {
        cupMatch.homePen = awayPenScore;
        cupMatch.awayPen = homePenScore;
      }
    }
    await Storage.saveLeagueData(leagueData);
    const isolatedRng = createRNG(((matchSeed ?? 0) ^ 0x5a5a5a5a) >>> 0);
    const awayPlayersCup = (awayActivePlayers || []).map((p) => {
      let r = 60 + (!isWin && !isDraw ? 5 : 0) - (isWin ? 5 : 0);
      r += (awayScorers || []).filter((n) => n === p.name).length * 15;
      return {
        name: p.name,
        pos: p.aptitude?.[0] || "MC",
        rating: Math.max(
          30,
          Math.min(100, Math.round(r + (isolatedRng.next() * 15 - 7.5))),
        ),
      };
    });
    await renderDedicatedPostMatch({ awayPlayers: awayPlayersCup });
    return;
  } else if (isContinentalMatch && leagueData) {
    continentalMatch.played = true;
    const recordedSeed = matchSeed ?? rng?.seed ?? null;
    if (recordedSeed !== null && recordedSeed !== undefined) {
      continentalMatch.seed = recordedSeed;
    }
    if (isHomeInContinental) {
      continentalMatch.homeScore = homeScore;
      continentalMatch.awayScore = awayScore;
      if (homePenScore !== null && awayPenScore !== null) {
        continentalMatch.homePen = homePenScore;
        continentalMatch.awayPen = awayPenScore;
      }
    } else {
      continentalMatch.homeScore = awayScore;
      continentalMatch.awayScore = homeScore;
      if (homePenScore !== null && awayPenScore !== null) {
        continentalMatch.homePen = awayPenScore;
        continentalMatch.awayPen = homePenScore;
      }
    }

    const cont = leagueData.continentalCup;
    if (cont && cont.currentPhaseIndex < 3 && Array.isArray(cont.groups)) {
      const group = cont.groups.find((g) => (g.matches || []).includes(continentalMatch));
      if (group) {
        const hTeam = group.teams.find((t) => t.id === continentalMatch.home);
        const aTeam = group.teams.find((t) => t.id === continentalMatch.away);
        if (hTeam && aTeam) {
          const hs = continentalMatch.homeScore;
          const as = continentalMatch.awayScore;
          hTeam.p++;
          aTeam.p++;
          hTeam.gf += hs;
          hTeam.ga += as;
          hTeam.gd = hTeam.gf - hTeam.ga;
          aTeam.gf += as;
          aTeam.ga += hs;
          aTeam.gd = aTeam.gf - aTeam.ga;
          if (hs > as) {
            hTeam.w++;
            hTeam.pts += 3;
            aTeam.l++;
          } else if (as > hs) {
            aTeam.w++;
            aTeam.pts += 3;
            hTeam.l++;
          } else {
            hTeam.d++;
            aTeam.d++;
            hTeam.pts += 1;
            aTeam.pts += 1;
          }
        }
      }
    }
    await Storage.saveLeagueData(leagueData);
    const isolatedRng = createRNG(((matchSeed ?? 0) ^ 0x5a5a5a5a) >>> 0);
    const awayPlayersCont = (awayActivePlayers || []).map((p) => {
      let r = 60 + (!isWin && !isDraw ? 5 : 0) - (isWin ? 5 : 0);
      r += (awayScorers || []).filter((n) => n === p.name).length * 15;
      return {
        name: p.name,
        pos: p.aptitude?.[0] || "MC",
        rating: Math.max(
          30,
          Math.min(100, Math.round(r + (isolatedRng.next() * 15 - 7.5))),
        ),
      };
    });
    await renderDedicatedPostMatch({ awayPlayers: awayPlayersCont });
    return;
  }

  const isolatedRng = createRNG(((matchSeed ?? 0) ^ 0x5a5a5a5a) >>> 0);
  const awayPlayersFriendly = (awayActivePlayers || []).map((p) => {
    let r = 60 + (!isWin && !isDraw ? 5 : 0) - (isWin ? 5 : 0);
    r += (awayScorers || []).filter((n) => n === p.name).length * 15;
    return {
      name: p.name,
      pos: p.aptitude?.[0] || "MC",
      rating: Math.max(
        30,
        Math.min(100, Math.round(r + (isolatedRng.next() * 15 - 7.5))),
      ),
    };
  });
  await renderDedicatedPostMatch({ awayPlayers: awayPlayersFriendly });
};
