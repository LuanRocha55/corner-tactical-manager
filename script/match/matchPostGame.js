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

// Estatísticas em 3 grupos, como na tela do jogo: mandante à esquerda, seu time em verde.
function formatStatGroupsHtml(matchStats, isUserHome, cards = [0, 0]) {
  if (!matchStats) {
    return `<div class="mx-empty">Estatísticas detalhadas indisponíveis para esta partida.</div>`;
  }
  const pair = (userVal, oppVal) => (isUserHome ? [userVal, oppVal] : [oppVal, userVal]);
  const userPoss = Number(matchStats.homePossession) || 0;
  const n = (v) => Number(v) || 0;
  const row = (label, [l, r], { pct = false, dec = false, lowGood = false } = {}) => {
    const fmt = (v) => (dec ? Number(v).toFixed(2).replace(".", ",") : `${v}${pct ? "%" : ""}`);
    const total = l + r;
    const lPct = pct ? l : total > 0 ? (l / total) * 100 : 50;
    const better = l === r ? 0 : (l > r) !== lowGood ? -1 : 1;
    const [lCls, rCls] = isUserHome ? ["user", "opp"] : ["opp", "user"];
    const bar = total > 0
      ? `<span class="sim-stat-bar"><span class="sim-stat-seg ${lCls}" style="width: ${lPct.toFixed(1)}%"></span><span class="sim-stat-seg ${rCls}" style="width: ${(100 - lPct).toFixed(1)}%"></span></span>`
      : `<span class="sim-stat-bar empty"></span>`;
    return `<div class="mx-st"><span class="mx-v${better < 0 ? " w" : ""}">${escapeHtml(fmt(l))}</span><span class="mx-l"><span class="sim-stat-label">${label}</span>${bar}</span><span class="mx-v${better > 0 ? " w" : ""}">${escapeHtml(fmt(r))}</span></div>`;
  };
  const group = (title, rows) => `<div class="mx-grp"><h4>${title}</h4>${rows.join("")}</div>`;
  return [
    group("Ataque", [
      row("Posse de bola", pair(userPoss, 100 - userPoss), { pct: true }),
      row("Finalizações", pair(n(matchStats.homeShots), n(matchStats.awayShots))),
      row("No alvo", pair(n(matchStats.homeShotsOnTarget), n(matchStats.awayShotsOnTarget))),
      row('<span class="keep-case">xG</span>', pair(n(matchStats.homeXG), n(matchStats.awayXG)), { dec: true }),
    ]),
    group("Construção e defesa", [
      row("Passes", pair(n(matchStats.homePasses), n(matchStats.awayPasses))),
      row("Defesas", pair(n(matchStats.homeSaves), n(matchStats.awaySaves))),
      row("Escanteios", pair(n(matchStats.homeCorners), n(matchStats.awayCorners))),
    ]),
    group("Disciplina", [
      row("Faltas", pair(n(matchStats.homeFouls), n(matchStats.awayFouls)), { lowGood: true }),
      row("Cartões", pair(cards[0], cards[1]), { lowGood: true }),
    ]),
  ].join("");
}

const PM_ICON = {
  gol: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#fff"/><path d="M12 7.5l3.4 2.5-1.3 4h-4.2l-1.3-4z" fill="#0b1220"/><path d="M12 2.5v5M21 9.6l-5.6.4M17.8 20l-3.7-6M6.2 20l3.7-6M3 9.6l5.6.4" stroke="#0b1220" stroke-width="1.4"/></svg>',
  ast: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 15.5c3 0 5-1 6.5-4l1.5-3 5 3.5c1.5 1 4 1.3 5 2.7.6.8.5 2.3-.5 2.3H3.5A1.5 1.5 0 0 1 3 15.5z" fill="#fff"/><path d="M3 19h18" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg>',
  sub: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.5" fill="#fff"/><path d="M9 17V7M6 10l3-3 3 3" stroke="#2ee59d" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M15 7v10M12 14l3 3 3-3" stroke="#e5484d" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

// Rivais que saíram não estão mais em awayActivePlayers: nota pela mesma fórmula
// do adversário, com sorteio isolado da semente (não toca no sorteio da partida).
// Na liga entram nas notas como os demais; o pós-jogo não repete quem já está na lista.
export function opponentLeaversReport({ substitutions = [], present = [], awayScorers = [], isWin, isDraw, matchSeed }) {
  const have = new Set(present.map((p) => p.name));
  const rng = createRNG(((matchSeed ?? 0) ^ 0x0ff5ab1e) >>> 0);
  return substitutions
    .filter((sub) => sub.side !== "home" && sub.outName && !have.has(sub.outName))
    .map((sub) => {
      const r = 60 + (!isWin && !isDraw ? 5 : 0) - (isWin ? 5 : 0) + awayScorers.filter((n) => n === sub.outName).length * 15;
      return { name: sub.outName, pos: sub.outPos || "MC", rating: Math.max(30, Math.min(100, Math.round(r + (rng.next() * 15 - 7.5)))) };
    });
}

// Coluna de notas: titulares na ordem de posição e, embaixo, quem entrou.
// ev = { goals: {nome: n}, assists: {nome: n}, cards: {nome: tipo}, outAt: {nome: "70'"}, inAt: {nome: "64'"} }
function renderRatingsColumn(teamName, players, ev) {
  const sorted = sortByDisplayPosition([...(players || [])], (r) => r.pos);
  const starters = sorted.filter((p) => !ev.inAt[p.name]);
  const entered = sorted.filter((p) => ev.inAt[p.name]);
  const icons = (name) =>
    [
      ev.outAt[name] || ev.inAt[name] ? PM_ICON.sub : "",
      ev.cards[name] ? `<span class="mx-yc${ev.cards[name] === "red" ? " red" : ""}"></span>` : "",
      ...Array(ev.assists[name] || 0).fill(PM_ICON.ast),
      ...Array(ev.goals[name] || 0).fill(PM_ICON.gol),
    ].join("");
  const rowHtml = (p) => {
    const val = (p.rating || 60) / 10;
    const when = ev.inAt[p.name] ? ` <small>entrou ${ev.inAt[p.name]}</small>` : ev.outAt[p.name] ? ` <small>saiu ${ev.outAt[p.name]}</small>` : "";
    return `<div class="mx-pr"><span class="mx-pp">${escapeHtml(p.pos || "JOG")}</span><span class="mx-pn">${escapeHtml(p.name)}${when}</span><span class="mx-pi">${icons(p.name)}</span><span class="mx-note" style="background: ${getMatchNoteColor(val)};">${val.toFixed(1).replace(".", ",")}</span></div>`;
  };
  const body = sorted.length
    ? starters.map(rowHtml).join("") + (entered.length ? `<div class="mx-pin">Entraram</div>${entered.map(rowHtml).join("")}` : "")
    : `<div class="mx-empty">Sem notas registradas.</div>`;
  // Com muitas trocas (mais de 13 linhas) a lista aperta para caber sem rolar.
  const dense = sorted.length > 13 ? " dense" : "";
  return `<section class="mx-box mx-notes${dense}"><h4 class="mx-h4">Notas · ${escapeHtml(teamName)}</h4><div class="mx-plist">${body}</div></section>`;
}

// Liga: posição antes e depois e a vizinhança na tabela, como na maquete.
export function leagueChangeHtml({ competitionName, leagueBefore, updatedLeague }) {
  const div =
    (updatedLeague?.divisions || []).find((d) => (d.table || []).some((t) => t.isUser)) ||
    (updatedLeague?.divisions || [])[0] ||
    updatedLeague;
  const sorted = sortStandingRows(div?.table || []);
  const idx = sorted.findIndex((t) => t.isUser);
  if (idx < 0) return "";
  const pos = idx + 1;
  const delta = (leagueBefore?.pos || pos) - pos;
  const cls = delta > 0 ? "up" : delta < 0 ? "down" : "flat";
  const deltaText = delta > 0
    ? `▲ ${delta} ${delta === 1 ? "posição" : "posições"}`
    : delta < 0
      ? `▼ ${-delta} ${delta === -1 ? "posição" : "posições"}`
      : `= era ${pos}º`;
  const from = Math.max(0, Math.min(idx - 1, sorted.length - 3));
  const rows = sorted.slice(from, from + 3).map((t, k) => {
    const gd = t.gd > 0 ? `+${t.gd}` : `${t.gd ?? 0}`;
    return `<tr class="${t.isUser ? "me" : ""}"><td>${from + k + 1}º</td><td>${escapeHtml(t.name)}</td><td class="n">${t.pts ?? 0}</td><td class="n">${gd}</td></tr>`;
  });
  return `<div class="mx-chg"><h4 class="mx-h4">O que mudou na tabela · ${escapeHtml(competitionName || div?.name || "Liga")}</h4>
    <div class="mx-chg-row"><div class="mx-chg-pos ${cls}"><b>${pos}º</b><span>${deltaText}</span>${leagueBefore ? `<small>antes ${leagueBefore.pos}º</small>` : ""}</div>
    <table class="mx-chg-tb"><thead><tr><th>#</th><th>Time</th><th class="n">Pts</th><th class="n">Saldo</th></tr></thead><tbody>${rows.join("")}</tbody></table></div></div>`;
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
  matchEvents = {},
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
    awayPlayers = [
      ...awayPlayers,
      ...opponentLeaversReport({ substitutions: matchEvents?.substitutions || [], present: awayPlayers, awayScorers: awayScorers || [], isWin, isDraw, matchSeed }),
    ];
    const postMatchView = document.getElementById("postMatchView");
    const postMatchBand = document.getElementById("postMatchBand");
    const postMatchBody = document.getElementById("postMatchBody");
    if (!postMatchView || !postMatchBand || !postMatchBody) {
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

    // Faixa: competição · rodada/fase · estádio, e a tag de fim à direita (maquete).
    const bandItems = [phaseLabel, aggregateText && `Agregado ${aggregateText}`, `Estádio do ${leftName}`].filter(Boolean);
    postMatchBand.innerHTML = `<b>${escapeHtml(displayCompTitle)}</b>${bandItems.map((t) => `<i>·</i><span>${escapeHtml(t)}</span>`).join("")}<em class="mx-endtag">Fim de partida</em>`;

    // Eventos por lado na ordem do placar; "home" do motor é sempre o usuário.
    const evs = matchEvents || {};
    const sideEvents = (userSide) => {
      const goalsList = (userSide ? evs.homeGoals : evs.awayGoals) || [];
      const cardsList = (userSide ? evs.homeCards : evs.awayCards) || [];
      const subs = (evs.substitutions || []).filter((sub) => (sub.side === "home") === userSide);
      const count = (arr) => arr.reduce((acc, k) => (k ? ((acc[k] = (acc[k] || 0) + 1), acc) : acc), {});
      return {
        goalsList,
        goals: count(goalsList.map((g) => g.name)),
        assists: count(goalsList.map((g) => g.assist)),
        cards: Object.fromEntries(cardsList.map((c) => [c.name, c.type])),
        outAt: Object.fromEntries(subs.map((sub) => [sub.outName, sub.label])),
        inAt: Object.fromEntries(subs.map((sub) => [sub.inName, sub.label])),
        cardCount: cardsList.length,
      };
    };
    const [leftEv, rightEv] = isUserHome ? [sideEvents(true), sideEvents(false)] : [sideEvents(false), sideEvents(true)];
    const chips = (ev, scorersObj) => {
      const list = ev.goalsList.length
        ? ev.goalsList.map((g) => `<span class="mx-gchip">${PM_ICON.gol}<b>${escapeHtml(g.name)}</b> ${escapeHtml(g.label)}${g.assist ? ` <small>· ast. ${escapeHtml(g.assist)}</small>` : ""}</span>`)
        : Object.entries(scorersObj || {}).map(([name, c]) => `<span class="mx-gchip">${PM_ICON.gol}<b>${escapeHtml(name)}</b>${c > 1 ? ` (${c})` : ""}</span>`);
      return list.join("");
    };
    const userTag = (name) => (name === userTeamName ? " · seu time" : "");

    const mvpVal = (overallBest.rating || 60) / 10;
    const mvpColor = getMatchNoteColor(mvpVal);
    const [leftPlayersReport, rightPlayersReport] = isUserHome
      ? [playersReport, awayPlayers]
      : [awayPlayers, playersReport];

    const impactHtml =
      compType === "league" && updatedLeague
        ? leagueChangeHtml({ competitionName: displayCompTitle, leagueBefore, updatedLeague })
        : "";
    const otherImpact = impactHtml
      ? ""
      : buildCompetitionImpactHtml({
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
    const penLine = leftPen !== null && rightPen !== null ? `<small class="mx-pens">pên. ${leftPen} × ${rightPen}</small>` : "";

    postMatchBody.innerHTML = `
      <section class="mx-box mx-hero">
        <div class="mx-hs l">
          <div class="mx-hid"><div><b>${escapeHtml(leftName)}</b><small>Mandante${userTag(leftName)}</small></div><span class="mx-hcrest">${getTeamLogoHTML(leftName, displayCompTitle, 52)}</span></div>
          <div class="mx-gchips">${chips(leftEv, leftScorers)}</div>
        </div>
        <div class="mx-hc">
          <div class="mx-hscore">${leftScore} × ${rightScore}</div>${penLine}
          <div class="mx-mvp" title="Melhor em campo"><span>★ MVP</span><b>${escapeHtml(overallBest.name)}</b><span class="mx-note" style="background: ${mvpColor};">${mvpVal.toFixed(1).replace(".", ",")}</span></div>
        </div>
        <div class="mx-hs r">
          <div class="mx-hid"><span class="mx-hcrest">${getTeamLogoHTML(rightName, displayCompTitle, 52)}</span><div><b>${escapeHtml(rightName)}</b><small>Visitante${userTag(rightName)}</small></div></div>
          <div class="mx-gchips">${chips(rightEv, rightScorers)}</div>
        </div>
      </section>
      <div class="mx-main3 mx-pgrid">
        ${renderRatingsColumn(leftName, leftPlayersReport, leftEv)}
        <section class="mx-box mx-pc">
          <h4 class="mx-h4">Estatísticas da partida</h4>
          <div class="mx-pstats">${formatStatGroupsHtml(matchStats, isUserHome, [leftEv.cardCount, rightEv.cardCount])}</div>
          ${evs.flowSvg ? `<h4 class="mx-h4">Fluxo da partida</h4><div class="mx-pflow">${evs.flowSvg}</div>` : ""}
          ${impactHtml || otherImpact}
          <div class="mx-pact"><button type="button" id="postMatchConfirmBtn" class="mx-btn mx-btn-green">Confirmar e voltar ao Painel</button></div>
        </section>
        ${renderRatingsColumn(rightName, rightPlayersReport, rightEv)}
      </div>
    `;

    switchMainView("postmatch");
    import("../ui/teams.js").then((m) => m.loadBadgesLazy?.()).catch(() => {});

    const postMatchConfirmBtn = document.getElementById("postMatchConfirmBtn");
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
    // Quem saiu também jogou: conta nas notas da liga como os demais.
    awayPlayersReport.push(
      ...opponentLeaversReport({ substitutions: matchEvents?.substitutions || [], present: awayPlayersReport, awayScorers: awayScorers || [], isWin, isDraw, matchSeed }),
    );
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
