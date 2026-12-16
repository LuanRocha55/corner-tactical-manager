import { Storage } from "../core/appStorage.js";
import { showCustomModal } from "../ui/uiModal.js";
import { getRatingColor, getMatchNoteColor } from "../ui/uiGraphics.js";
import { renderApp, switchMainView } from "../ui/uiMain.js";
import { simulateCurrentRound } from "../league/leagueMain.js";
import { escapeHtml, isGoalkeeper, formatMoney, formatGameDateShort } from "../core/appUtils.js";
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

export const handleMatchPostGame = async ({
  compTheme = "",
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

  const formatColList = (obj, icon, emptyText) =>
    Object.keys(obj).length > 0
      ? Object.entries(obj)
          .map(
            ([name, count]) =>
              `${icon} ${escapeHtml(name)} ${count > 1 ? `(${count})` : ""}`,
          )
          .join("<br>")
      : emptyText;

  let scorersHTML =
    '<div style="display: flex; justify-content: space-around; font-size: 0.8rem; margin-bottom: 15px; text-align: left; background: #1a1a1a; padding: 10px; border-radius: 8px;">';
  scorersHTML += `<div><strong style="color: #fff;">Gols (${escapeHtml(leftName)}):</strong><br>`;
  scorersHTML += formatColList(leftScorers, "⚽", "Nenhum");
  scorersHTML += `<br><br><strong style="color: #fff;">Assistências (${escapeHtml(leftName)}):</strong><br>`;
  scorersHTML += formatColList(leftAssists, "👟", "Nenhuma");
  scorersHTML += "</div>";

  scorersHTML += `<div><strong style="color: #fff;">Gols (${escapeHtml(rightName)}):</strong><br>`;
  scorersHTML += formatColList(rightScorers, "⚽", "Nenhum");
  scorersHTML += `<br><br><strong style="color: #fff;">Assistências (${escapeHtml(rightName)}):</strong><br>`;
  scorersHTML += formatColList(rightAssists, "👟", "Nenhuma");
  scorersHTML += "</div></div>";

  // Faixa do resultado no tema da competição (rodada 2, A9); amistoso sem tema.
  const themeAttrs = compTheme ? ` class="postmatch-result comp-themed" data-comp-theme="${escapeHtml(compTheme)}"` : ` class="postmatch-result"`;
  let reportHTML = `<div${themeAttrs} style="text-align: center; margin-bottom: 15px;">
    <h3 style="color: ${compTheme ? "inherit" : "var(--accent)"}; margin: 0 0 5px 0;">Fim de Partida!</h3>
    <p style="font-size: 1.2rem; font-weight: bold; margin: 0;">${escapeHtml(leftName)} ${scoreDisplay} ${escapeHtml(rightName)}</p>
  </div>
  <div style="text-align: center; margin-bottom: 15px; color: var(--warning); font-weight: bold;">
    🌟 MVP da Partida: ${escapeHtml(bestPlayer.name)} (${((bestPlayer.rating || 60) / 10).toFixed(1).replace(".", ",")})
  </div>
  ${scorersHTML}
  <div style="max-height: 350px; overflow-y: auto; text-align: left; background: #1a1a1a; padding: 10px; border-radius: 8px; font-size: 0.9rem;">`;

  // Notas do pós-jogo: maior nota da partida primeiro; empate segue GOL → CA.
  sortByDisplayPosition(playersReport, (r) => r.pos)
    .sort((a, b) => b.rating - a.rating)
    .forEach((p) => {
    reportHTML += `<div style="display: flex; justify-content: space-between; padding: 8px 5px; border-bottom: 1px solid #333;">
      <span>${escapeHtml(p.name)}</span>
      <strong style="color: ${getMatchNoteColor((p.rating || 60) / 10)}">${((p.rating || 60) / 10).toFixed(1).replace(".", ",")}</strong>
  </div>`;
  });
  reportHTML += `</div>`;

  await showCustomModal(reportHTML, "alert", "btn-primary");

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
    const updatedUserDiv =
      updatedLeague && updatedLeague.divisions
        ? updatedLeague.divisions.find((d) => d.table.some((t) => t.isUser))
        : updatedLeague;

    if (
      updatedLeague &&
      updatedUserDiv &&
      updatedUserDiv.rounds &&
      updatedLeague.currentRound <= updatedUserDiv.rounds.length
    ) {
      const playNext = await showCustomModal(
        "Rodada da Liga finalizada! Deseja ir para a Prancheta Tática se preparar para o PRÓXIMO JOGO?",
        "confirm",
        "btn-primary",
      );
      if (playNext) {
        closeSimulationView();
        switchMainView("pitch");
        return;
      }
    }

    closeSimulationView();
    await switchMainView("league");
    await showCustomModal(
      "Rodada finalizada com sucesso! A tabela da Liga foi atualizada.",
      "alert",
      "btn-primary",
    );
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
    closeSimulationView();
    renderApp();
    showCustomModal(
      "Resultado registrado! Os demais jogos desta fase da Copa serão disputados junto com a próxima rodada da Liga.",
      "alert",
      "btn-primary",
    );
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
    closeSimulationView();
    renderApp();
    showCustomModal(
      "Resultado registrado! Os demais jogos desta fase continental serão disputados junto com a próxima rodada da Liga.",
      "alert",
      "btn-primary",
    );
    return;
  }

  closeSimulationView();
  renderApp();
};
