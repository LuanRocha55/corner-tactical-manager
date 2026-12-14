import { dbgToast } from "./uiUtils.js";
import { highlightZones, clearZones } from "./zones.js";
// switchMainView is accessed via window.switchMainView to avoid circular dependency with views.js
import { initDragAndDrop, consumeSuppressClick } from "./dragDrop.js";
import {
  getStaminaColor,
  renderPosPill,
  renderOvrBadge,
  formatOvr,
  renderEmptyState,
  renderStaminaBar,
  renderStatusBadges,
  renderMatchNoteBadge,
} from "./cardComponents.js";
import {
  squad,
  formations,
  ALL_POSITIONS,
  performSwap,
  calculateOVR,
  ensureCaptain,
  formatAcademyPotential,
  saveToLocal,
} from "../core/appCore.js";
import {
  getEfootballPosition,
  checkPositionFit,
  swapTitulares,
  toVisualPitchCoords,
} from "../tactics/pitchTactics.js";
import {
  getRatingColor,
  getMatchNoteColor,
  getStarsHTML,
  getFormHTML,
  getMatchStatusHTML,
  drawRadar,
  renderStatsNumbers,
  normalizeTeamName,
  getTeamLogoHTML,
} from "./uiGraphics.js";
import { showCustomModal } from "./uiModal.js";
import { backButtonHtml } from "./backNav.js";
import { careerRNG } from "../core/rng.js";
import { groupForNewSigning, eligibleStarters } from "../core/squadGroups.js";
import {
  getConfidence,
  applyConfidenceChange,
  isUltimatoActive,
} from "../core/careerEvents.js";
import {
  getPendingEvent,
  findEvent,
  canChooseEvent,
  resolveEventChoice,
  getEventSummary,
} from "../core/careerEvents.js";

// Tentativas de negociação na sessão: repetir a mesma oferta sorteia de novo.
const _negotiationAttempts = new Map();
function nextNegotiationAttempt(key) {
  const n = (_negotiationAttempts.get(key) || 0) + 1;
  _negotiationAttempts.set(key, n);
  return n;
}
import { getBackTarget } from "./views.js";
import { openMenu } from "../player/playerEditor.js";
import { isTableView, renderTable } from "./uiTableView.js";
import { Storage, formatInboxGameDate } from "../core/appStorage.js";
import {
  showOnlyFitPlayers,
  isSwapMode,
  swapSelectedPlayerId,
  setSwapSelectedPlayer,
} from "./state.js";
import { loadBadgesLazy, loadLeagueLogosLazy } from "./teams.js";
import {
  formatMoney,
  formatGameDate,
  isTransferWindowOpen,
  parseGameDate,
  formatGameDateShort,
  getPlayerMarketValue,
  getTransferWindowMonthsLabel,
  escapeHtml,
  isGoalkeeper,
  getEffectiveOvr,
  normalizeStr,
} from "../core/appUtils.js";
import { getFIFAEvent, getSeasonWeek } from "../core/fifaCalendar.js";
import {
  buildUserSeasonSchedule,
  getNextUserFixture,
} from "../league/leagueCore.js";
import {
  formatTacticalStylePt,
  formatNationalityPt,
  formatPlaystylePt,
  formatPlayerPlaystylesPt,
  porCompeticao,
  validoPorCompeticao,
} from "../core/i18nPtBr.js";
import {
  FINANCE_CATEGORIES,
  calculateMonthlyPayroll,
  calculateClubAverageOvr,
  calculateMonthlySponsorAndTV,
  ensureFinanceFields,
  recordFinanceTransaction,
  getContractRenewalCost,
  getPlayerMonthlyWage,
  canRenewContract,
  CONTRACT_RENEWAL_WINDOW_MONTHS,
} from "../core/financeEngine.js";

/** Divisão da liga em que está o time do usuário (não necessariamente a 1ª). */
function getUserDivision(leagueData, teamFile) {
  if (!leagueData) return null;
  const divs = leagueData.divisions || [leagueData];
  return (
    divs.find((d) => (d.table || []).some((t) => t.isUser || t.id === teamFile)) ||
    divs[0]
  );
}

/**
 * Nome do time a partir do id da tabela (o nome do arquivo, ex.
 * "afcbournemouth.json"). Antes o id era exibido direto nas notícias.
 */
function getLeagueTeamName(leagueData, id) {
  if (!id) return "";
  const pools = [];
  if (leagueData) {
    (leagueData.divisions || [leagueData]).forEach((d) => pools.push(d.table || []));
    if (leagueData.cup?.teams) pools.push(leagueData.cup.teams);
    if (leagueData.continentalCup?.teams) pools.push(leagueData.continentalCup.teams);
  }
  for (const pool of pools) {
    const t = pool.find((x) => x.id === id);
    if (t && t.name) return normalizeTeamName(t.name);
  }
  return normalizeTeamName(String(id).replace(/\.json$/i, ""));
}

// Função tradutora para limpar mensagens velhas corrompidas salvas no Banco de Dados
const fixEncoding = (str) => {
  if (typeof str !== "string") return str;
  try {
    if (str.includes("Ã") || str.includes("â") || str.includes("ð")) {
      return decodeURIComponent(escape(str));
    }
  } catch (e) {}
  return str;
};

export function renderApp() {
  render();
}

let _renderToken = 0;

export async function render() {
  const token = ++_renderToken;
  const data = await Storage.getLeagueData();
  if (token !== _renderToken) return;
  if (!squad || squad.length === 0) return;

  ensureCaptain();

  const formatName =
    document.getElementById("formationSelect")?.value || "4-3-3";
  const format =
    formations[formatName] ||
    formations["4-3-3"] ||
    Object.values(formations)[0];

  const eligibleTitulares = eligibleStarters(squad);
  const titulares = [];
  for (let i = 0; i < 11; i++) {
    titulares.push(eligibleTitulares[i] || null);
  }

  const reservas = squad
    .slice(11)
    .filter((p) => p !== null && p !== undefined && p.group !== "B");
  const benchSortValue = document.getElementById("benchSortSelect")?.value || "rating";

  // 1. Limpa o campo e reconstroi com grid-cells (necessário para highlightZones)
  const pitch = document.getElementById("pitch");
  if (pitch) {
    const GRID_POSITIONS = [
      ["GOL", "LE", "LE", "ME", "ME", "PE", "PE"],
      ["GOL", "ZE", "VOL", "MC", "MEI", "SA", "CA"],
      ["GOL", "ZD", "VOL", "MC", "MEI", "SA", "CA"],
      ["GOL", "LD", "LD", "MD", "MD", "PD", "PD"],
    ];

    // Lógica para unir blocos da mesma posição (Grid Spanning)
    const cells = [];
    const visited = Array.from({ length: 4 }, () => Array(7).fill(false));

    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 7; c++) {
        if (visited[r][c]) continue;
        const pos = GRID_POSITIONS[r][c];

        // 1. Calcula a largura (span horizontal)
        let w = 0;
        while (
          c + w < 7 &&
          GRID_POSITIONS[r][c + w] === pos &&
          !visited[r][c + w]
        )
          w++;

        // 2. Calcula a altura (span vertical) para essa largura
        let h = 0;
        while (r + h < 4) {
          let rowMatch = true;
          for (let i = 0; i < w; i++) {
            if (GRID_POSITIONS[r + h][c + i] !== pos || visited[r + h][c + i]) {
              rowMatch = false;
              break;
            }
          }
          if (!rowMatch) break;
          h++;
        }

        // Marcar como visitado
        for (let i = 0; i < h; i++) {
          for (let j = 0; j < w; j++) {
            visited[r + i][c + j] = true;
          }
        }

        cells.push({ pos, r: r + 1, c: c + 1, h, w });
      }
    }

    const gridCellsHTML = cells
      .map(
        (cell) =>
          `<div class="grid-cell" data-pos="${cell.pos}" style="grid-row: ${cell.r} / span ${cell.h}; grid-column: ${cell.c} / span ${cell.w};">${cell.pos}</div>`,
      )
      .join("");

    pitch.innerHTML = `
      <div class="pitch-grid">${gridCellsHTML}</div>
      <div class="pitch-lines">
        <div class="half-way-line"></div>
        <div class="center-circle"></div>
        <div class="center-spot"></div>
        <div class="penalty-box left"><div class="goal-box"></div></div>
        <div class="penalty-box right"><div class="goal-box"></div></div>
      </div>
      <svg id="chemistryLines" style="position:absolute;top:0;left:0;width:100%;height:100%;pointer-events:none;z-index:1;"></svg>
    `;
    clearZones();
    pitch.classList.toggle("swap-mode-active", isSwapMode);
  }
  const benchListEl = document.getElementById("benchList");
  if (benchListEl) {
    benchListEl.classList.toggle("swap-mode-active", isSwapMode);
  }

  // 2. Renderiza Titulares
  const teamStats = renderPitchPlayers(titulares, format, squad);

  if (isSwapMode && swapSelectedPlayerId !== null) {
    const selectedSwapPlayer = squad.find(
      (x) => x && x.id === swapSelectedPlayerId,
    );
    if (selectedSwapPlayer) highlightZones(selectedSwapPlayer);
  }

  // 3. Atualiza UI de Estatísticas e Radar
  const activeTitularesCount = titulares.filter(Boolean).length;
  updateTeamStatsUI(teamStats, activeTitularesCount);

  // 4. Renderiza Química
  renderTeamChemistry(titulares, format, formatName);

  // 5. Renderiza Histórico e Banco
  renderMatchHistory(data);
  renderBench(reservas, benchSortValue);

  // 6. Finalização
  initDragAndDrop();
  if (isTableView) renderTable();
  if (window.lucide) window.lucide.createIcons();

  // 7. Carrega logos reais
  loadBadgesLazy();
  loadLeagueLogosLazy();

  // 8. Atualiza o cabeçalho fixo (caixa, data, clube) em qualquer tela:
  // ele fica fora do Painel, então renovação, venda etc. já refletem no caixa.
  if (document.getElementById("dashBudget")) {
    const coach = await Storage.getCoachInfo();
    if (coach) await updateDashboardCoach(coach);
  }
}

function handleClickSwap(clickedPlayer) {
  if (!clickedPlayer) return;
  if (swapSelectedPlayerId === null) {
    if (
      clickedPlayer.status !== "titular" &&
      (clickedPlayer.matchStatus === "red" || clickedPlayer.matchStatus === "injury")
    ) {
      showCustomModal(
        "Jogadores suspensos ou machucados não podem ser escalados.",
        "alert",
        "btn-danger",
      );
      return;
    }
    setSwapSelectedPlayer(clickedPlayer.id);
    render();
    return;
  }

  if (swapSelectedPlayerId === clickedPlayer.id) {
    setSwapSelectedPlayer(null);
    render();
    return;
  }

  const firstPlayer = squad.find((x) => x && x.id === swapSelectedPlayerId);
  setSwapSelectedPlayer(null);
  if (!firstPlayer) {
    render();
    return;
  }

  const firstIdx = squad.indexOf(firstPlayer);
  const secondIdx = squad.indexOf(clickedPlayer);
  const firstIsStarter = firstIdx !== -1 && firstIdx < 11;
  const secondIsStarter = secondIdx !== -1 && secondIdx < 11;

  if (firstIsStarter && secondIsStarter) {
    swapTitulares(firstPlayer.id, clickedPlayer.id);
    render();
    return;
  }

  if (!firstIsStarter && !secondIsStarter) {
    if (clickedPlayer.matchStatus === "red" || clickedPlayer.matchStatus === "injury") {
      showCustomModal(
        "Jogadores suspensos ou machucados não podem ser escalados.",
        "alert",
        "btn-danger",
      );
      return;
    }
    setSwapSelectedPlayer(clickedPlayer.id);
    render();
    return;
  }

  const starter = firstIsStarter ? firstPlayer : clickedPlayer;
  const reserve = firstIsStarter ? clickedPlayer : firstPlayer;
  if (reserve.matchStatus === "red" || reserve.matchStatus === "injury") {
    showCustomModal(
      "Jogadores suspensos ou machucados não podem ser escalados.",
      "alert",
      "btn-danger",
    );
    return;
  }
  performSwap(starter.id, reserve.id);
  render();
}

export function renderBench(reservas, benchSortValue) {
  const bench = document.getElementById("benchList");
  if (!bench) return;
  bench.innerHTML = "";

  let reservasDisplay = reservas.filter(Boolean);
  if (showOnlyFitPlayers) {
    reservasDisplay = reservasDisplay.filter(
      (p) => p.matchStatus !== "red" && p.matchStatus !== "injury",
    );
  }

  const benchSearchTerm = normalizeStr(
    document.getElementById("benchSearchInput")?.value || "",
  );
  if (benchSearchTerm) {
    reservasDisplay = reservasDisplay.filter((p) => {
      const posStr = (p.aptitude || []).join(" ");
      return (
        normalizeStr(p.name).includes(benchSearchTerm) ||
        normalizeStr(posStr).includes(benchSearchTerm)
      );
    });
  }

  const getOvrVal = (p) => getEffectiveOvr(p);
  const getPosIdx = (p) => {
    const idx = ALL_POSITIONS.indexOf(p?.aptitude?.[0]);
    return idx === -1 ? 99 : idx;
  };

  reservasDisplay.sort((a, b) => {
    if (benchSortValue === "rating") {
      return getOvrVal(b) - getOvrVal(a);
    }
    if (benchSortValue === "aptos") {
      const aFit = a.matchStatus !== "red" && a.matchStatus !== "injury";
      const bFit = b.matchStatus !== "red" && b.matchStatus !== "injury";
      if (aFit !== bFit) {
        return bFit - aFit;
      }
      return getOvrVal(b) - getOvrVal(a);
    }
    return getPosIdx(a) - getPosIdx(b);
  });

  if (reservasDisplay.length === 0) {
    bench.innerHTML = `<div style="padding: 18px 24px; color: #888; font-size: 0.8rem; width: 100%; text-align: center;">Nenhum reserva corresponde aos filtros atuais.</div>`;
    return;
  }

  const benchFragment = document.createDocumentFragment();
  reservasDisplay.forEach((p) => {
    const res = document.createElement("div");
    const isGK = isGoalkeeper(p);
    const pRating = getEffectiveOvr(p);
    const mStatusHtml = getMatchStatusHTML(p.matchStatus);
    const fitLevel = p.fitness !== undefined ? p.fitness : 100;
    const fitColor =
      fitLevel > 70
        ? "var(--accent)"
        : fitLevel > 40
          ? "var(--warning)"
          : "var(--danger)";
    const swapSelClass =
      isSwapMode && swapSelectedPlayerId === p.id ? "swap-selected" : "";
    res.className = `reserve-item ${swapSelClass}`.trim();
    res.dataset.id = p.id;
    res.setAttribute("tabindex", "0");
    res.setAttribute("role", "button");
    res.setAttribute(
      "aria-label",
      `${p.name}, ${p.aptitude?.[0] || "??"}, OVR ${formatOvr(pRating)}`,
    );
    res.innerHTML = `
      <div class="reserve-card-top">
        ${renderPosPill(p.aptitude?.[0] || "??")}
        ${renderStatusBadges(p, { showForm: true, showCaptain: true, showMatchStatus: true })}
        ${renderOvrBadge(pRating, 1)}
      </div>
      <svg class="player-silhouette" viewBox="0 0 24 24"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/></svg>
      <div class="reserve-card-name" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</div>
      ${renderStaminaBar(fitLevel)}
      <div class="reserve-card-meta">Nº ${p.number || "--"} | ${p.age || "--"}A | <span style="color:var(--accent); font-weight:bold;">${formatMoney(getPlayerMarketValue(p))}</span></div>
    `;
    res.onclick = () => {
      if (consumeSuppressClick()) return;
      if (isSwapMode) handleClickSwap(p);
      else openMenu(p.id);
    };
    res.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        if (isSwapMode) handleClickSwap(p);
        else openMenu(p.id);
      }
    };
    benchFragment.appendChild(res);
  });
  bench.appendChild(benchFragment);
}

export function renderMatchHistory(data) {
  const history =
    data && data.matchHistory ? data.matchHistory : window.matchHistory || [];
  const histContainer = document.getElementById("matchHistoryList");
  if (!histContainer) return;

  histContainer.innerHTML = "";
  if (history.length === 0) {
    histContainer.innerHTML = `<div style="text-align: center; color: #888; padding: 20px; font-size: 0.8rem;">Nenhuma partida disputada ainda.</div>`;
    return;
  }

  [...history]
    .reverse()
    .slice(0, 10)
    .forEach((m) => {
      const item = document.createElement("div");
      item.className = "history-item";
      const isWin = m.userScore > m.oppScore;
      const isDraw = m.userScore === m.oppScore;
      const statusClass = isWin ? "win" : isDraw ? "draw" : "loss";
      const statusLabel = isWin ? "V" : isDraw ? "E" : "D";

      item.innerHTML = `
            <div class="history-status ${statusClass}">${statusLabel}</div>
            <div class="history-info">
                <div class="history-teams">${m.userTeam || "Time"} <span>${m.userScore} - ${m.oppScore}</span> ${m.oppTeam || "Opo."}</div>
                <div class="history-meta">${m.competition || "Amistoso"} | ${m.date || ""}</div>
            </div>
        `;
      histContainer.appendChild(item);
    });
}

export async function renderTeamStats(compFilter = "all") {
  const goalsBody = document.getElementById("teamStatsGoalsBody");
  const assistsBody = document.getElementById("teamStatsAssistsBody");
  const matchesBody = document.getElementById("teamStatsMatchesBody");
  const ratingBody = document.getElementById("teamStatsRatingBody");
  const cardsBody = document.getElementById("teamStatsCardsBody");
  const tacklesBody = document.getElementById("teamStatsTacklesBody");
  const contribBody = document.getElementById("teamStatsContribBody");
  const filtersEl = document.getElementById("teamStatsCompFilters");
  const summaryEl = document.getElementById("teamStatsKpiSummary");

  if (!goalsBody) return;

  const compLabels = [
    { key: "all", label: "Todas" },
    { key: "league", label: "Liga" },
    { key: "cup", label: "Copa" },
    { key: "continental", label: "Continental" },
    { key: "friendly", label: "Amistosos" },
  ];

  if (filtersEl) {
    filtersEl.innerHTML = compLabels
      .map(
        (c) =>
          `<button type="button" data-comp="${c.key}" style="padding: 6px 14px; border-radius: 999px; font-size: 0.78rem; font-weight: 800; cursor: pointer; border: 1px solid ${compFilter === c.key ? "var(--accent)" : "#333"}; background: ${compFilter === c.key ? "rgba(0,255,136,0.14)" : "#151515"}; color: ${compFilter === c.key ? "var(--accent)" : "#aaa"}; transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease;">${c.label}</button>`,
      )
      .join("");
    filtersEl.querySelectorAll("button").forEach((btn) => {
      btn.onclick = () => renderTeamStats(btn.dataset.comp || "all");
    });
  }

  const allHistory = ((await Storage.getMatchHistory()) || []).filter(
    (m) => m && (m.result === "V" || m.result === "E" || m.result === "D"),
  );
  const filteredMatches =
    compFilter === "all"
      ? allHistory
      : allHistory.filter((m) => (m.compType || "league") === compFilter);

  if (summaryEl) {
    const totalM = filteredMatches.length;
    const wins = filteredMatches.filter((m) => m.result === "V").length;
    const draws = filteredMatches.filter((m) => m.result === "E").length;
    const losses = filteredMatches.filter((m) => m.result === "D").length;
    const winPct = totalM > 0 ? Math.round(((wins * 3 + draws) / (totalM * 3)) * 100) : 0;

    let gf = 0;
    let ga = 0;
    let cleanSheets = 0;
    let xgFor = 0;
    let xgAgainst = 0;
    let xgMatches = 0;
    let possSum = 0;
    let possMatches = 0;

    filteredMatches.forEach((m) => {
      if (Number.isFinite(Number(m.userScore)) && Number.isFinite(Number(m.oppScore))) {
        gf += Number(m.userScore);
        ga += Number(m.oppScore);
        if (Number(m.oppScore) === 0) cleanSheets++;
      }
      if (m.matchStats) {
        if (Number.isFinite(Number(m.matchStats.homeXG))) {
          xgFor += Number(m.matchStats.homeXG);
          xgAgainst += Number(m.matchStats.awayXG || 0);
          xgMatches++;
        }
        if (Number.isFinite(Number(m.matchStats.homePossession))) {
          possSum += Number(m.matchStats.homePossession);
          possMatches++;
        }
      }
    });

    const avgXG = xgMatches > 0 ? (xgFor / xgMatches).toFixed(2).replace(".", ",") : "--";
    const avgXGA = xgMatches > 0 ? (xgAgainst / xgMatches).toFixed(2).replace(".", ",") : "--";
    const avgPoss = possMatches > 0 ? `${Math.round(possSum / possMatches)}%` : "--";
    const formBadges = filteredMatches
      .slice(-5)
      .reverse()
      .map((m) => {
        const bg = m.result === "V" ? "var(--accent)" : m.result === "E" ? "var(--warning)" : "#ff4444";
        const fg = m.result === "D" ? "#fff" : "#000";
        return `<span title="${escapeHtml(m.score || "")} (${escapeHtml(m.date || "")})" style="background:${bg}; color:${fg}; width:24px; height:24px; border-radius:6px; display:inline-flex; align-items:center; justify-content:center; font-size:0.75rem; font-weight:900;">${m.result}</span>`;
      })
      .join("");

    const kpiBox = (lbl, val, color = "#fff", sub = "") => `
      <div style="background:#141414; border:1px solid #2b2b2b; border-radius:10px; padding:10px 14px; display:flex; flex-direction:column; gap:3px;">
        <span style="font-size:0.64rem; color:#777; text-transform:uppercase; font-weight:800; letter-spacing:0.6px;">${lbl}</span>
        <strong style="font-size:1.15rem; color:${color}; font-weight:900;">${val}</strong>
        ${sub ? `<span style="font-size:0.68rem; color:#666;">${sub}</span>` : ""}
      </div>
    `;

    summaryEl.innerHTML = `
      <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap:10px;">
        ${kpiBox("Campanha (V-E-D)", `${wins}-${draws}-${losses}`, "var(--accent)", `${totalM} jogos • ${winPct}% aprov.`)}
        ${kpiBox("Gols Pró / Contra", `${gf} : ${ga}`, "#fff", `Saldo: ${gf - ga >= 0 ? "+" : ""}${gf - ga}`)}
        ${kpiBox("Clean Sheets", `${cleanSheets}`, "#22d3ee", "Jogos sem sofrer gols")}
        ${kpiBox('<span class="keep-case">xG</span> Médio (Pr / Co)', `${avgXG} / ${avgXGA}`, "var(--warning)", "Expectativa por jogo")}
        ${kpiBox("Posse Média", `${avgPoss}`, "#00aaff", xgMatches > 0 ? `${xgMatches} jogos com dados` : "Sem dados ainda")}
        <div style="background:#141414; border:1px solid #2b2b2b; border-radius:10px; padding:10px 14px; display:flex; flex-direction:column; gap:6px;">
          <span style="font-size:0.64rem; color:#777; text-transform:uppercase; font-weight:800; letter-spacing:0.6px;">Forma Recente</span>
          <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap;">${formBadges || '<span style="font-size:0.75rem; color: #8a8a8a;">Sem jogos</span>'}</div>
        </div>
      </div>
    `;
  }

  const getMetric = (p, metric) => {
    const cs = compFilter !== "all" ? p.compStats?.[compFilter] : null;
    if (compFilter !== "all") {
      if (!cs) return 0;
      if (metric === "matchesPlayed") return cs.matches || 0;
      if (metric === "avgRating") return cs.matches > 0 ? (cs.sumRatings || 0) / cs.matches : 0;
      if (metric === "contrib") return (cs.goals || 0) + (cs.assists || 0);
      if (metric === "cards") return (cs.yellowCards || 0) + (cs.redCards || 0) * 2;
      return cs[metric] || 0;
    }
    if (metric === "contrib") return (p.goals || 0) + (p.assists || 0);
    if (metric === "cards") return (p.seasonYellowCards ?? p.yellowCards ?? 0) + (p.redCards || 0);
    return p[metric] || 0;
  };

  const renderList = (
    container,
    list,
    metricKey,
    valueColor,
    formatValue = null,
    isRating = false,
  ) => {
    if (!container) return;
    container.innerHTML = "";
    const frag = document.createDocumentFragment();

    const visibleList = list
      .filter((p) => {
        const matches = getMetric(p, "matchesPlayed");
        const val = getMetric(p, metricKey);
        return isRating ? matches > 0 : val > 0;
      })
      .slice(0, 15);

    visibleList.forEach((p, i) => {
      const rawVal = getMetric(p, metricKey);
      const val = formatValue ? formatValue(rawVal, p) : rawVal;

      let displayColor = valueColor;
      if (isRating && rawVal) {
        displayColor = getMatchNoteColor(rawVal);
      }

      const tr = document.createElement("tr");
      tr.className = "is-clickable";
      tr.onclick = () => openMenu(p.id);
      tr.innerHTML = `
        <td style="font-weight: bold; color: ${i < 3 ? "var(--warning)" : "#aaa"}; width: 40px;">${i + 1}º</td>
        <td style="text-align: left; font-weight: bold; color: #fff;">
          ${escapeHtml(p.name)}
          <span style="font-size: 0.65rem; color: #888; margin-left: 5px; font-weight: normal;">${escapeHtml(p.aptitude?.[0] || "?")}</span>
        </td>
        <td style="font-weight: 900; color: ${displayColor}; font-size: 1.05rem; width: 64px;">${val}</td>
      `;
      frag.appendChild(tr);
    });

    if (frag.childNodes.length === 0) {
      container.innerHTML = `<tr><td colspan="3" style="padding: 20px; color: #888; text-align: center;">Nenhum registro.</td></tr>`;
    } else {
      container.appendChild(frag);
    }
  };

  const validSquad = squad.filter(Boolean);

  renderList(
    goalsBody,
    [...validSquad].sort((a, b) => getMetric(b, "goals") - getMetric(a, "goals")),
    "goals",
    "var(--accent)",
  );
  renderList(
    assistsBody,
    [...validSquad].sort((a, b) => getMetric(b, "assists") - getMetric(a, "assists")),
    "assists",
    "#00aaff",
  );
  renderList(
    matchesBody,
    [...validSquad].sort((a, b) => getMetric(b, "matchesPlayed") - getMetric(a, "matchesPlayed")),
    "matchesPlayed",
    "#4caf50",
  );
  renderList(
    ratingBody,
    [...validSquad].sort((a, b) => getMetric(b, "avgRating") - getMetric(a, "avgRating")),
    "avgRating",
    "var(--warning)",
    (val) => val.toFixed(1).replace(".", ","),
    true,
  );
  renderList(
    cardsBody,
    [...validSquad].sort((a, b) => getMetric(b, "cards") - getMetric(a, "cards")),
    "cards",
    "var(--danger)",
    (_v, p) => {
      const y =
        compFilter !== "all"
          ? p.compStats?.[compFilter]?.yellowCards || 0
          : p.seasonYellowCards ?? p.yellowCards ?? 0;
      const r =
        compFilter !== "all" ? p.compStats?.[compFilter]?.redCards || 0 : p.redCards || 0;
      return r > 0 ? `${y} / ${r}V` : `${y}`;
    },
  );
  renderList(
    tacklesBody,
    [...validSquad].sort((a, b) => getMetric(b, "tackles") - getMetric(a, "tackles")),
    "tackles",
    "#9c27b0",
  );
  renderList(
    contribBody,
    [...validSquad].sort((a, b) => getMetric(b, "contrib") - getMetric(a, "contrib")),
    "contrib",
    "#00e5ff",
  );
}

export function renderPitchPlayers(titulares, format, squad) {
  const pitch = document.getElementById("pitch");
  const pitchFragment = document.createDocumentFragment();

  let stats = {
    totalRating: 0,
    totalAge: 0,
    fitCount: 0,
    destrosCount: 0,
    canhotosCount: 0,
    ambiCount: 0,
    estrangeirosCount: 0,
    totalVel: 0,
    totalFin: 0,
    totalPas: 0,
    totalDri: 0,
    totalDef: 0,
    totalFis: 0,
    totalSta: 0,
    outfieldCount: 0,
    playstylesCount: {},
  };

  titulares.forEach((p, i) => {
    if (!p || !format || !format[i]) return;
    const { t: topPos = 50, l: leftPos = 50 } = format[i];
    const currentZone = getEfootballPosition(topPos, leftPos);
    const fitClass = checkPositionFit(p, currentZone);
    const isGK = isGoalkeeper(p);
    const pRating = getEffectiveOvr(p);
    let displayRating = pRating;

    if (fitClass === "fit-warning") {
      displayRating =
        isGoalkeeper(p) || currentZone === "GOL"
          ? 1.0
          : Math.max(1.0, pRating - 2.5);
    }

    const fitLevel = p.fitness !== undefined ? p.fitness : 100;
    const fitColorBar =
      fitLevel > 70
        ? "var(--accent)"
        : fitLevel > 40
          ? "var(--warning)"
          : "var(--danger)";
    const liveStatusClass =
      p.matchStatus === "red"
        ? "is-suspended"
        : p.matchStatus === "injury"
          ? "is-injured"
          : "";

    stats.totalRating += displayRating;
    stats.totalAge += p.age || 25;
    if (fitClass === "fit-perfect") stats.fitCount++;
    if (p.foot === "Canhoto") stats.canhotosCount++;
    else if (p.foot === "Ambidestro") stats.ambiCount++;
    else stats.destrosCount++;

    if (!isGK) {
      const s = p.stats || {};
      stats.totalVel += s.vel || s.pac || s.spd || 50;
      stats.totalFin += s.fin || s.sho || s.atk || 50;
      stats.totalPas += s.pas || 50;
      stats.totalDri += s.dri || s.atk || 50;
      stats.totalDef += s.def || 50;
      stats.totalFis += s.fis || s.phy || s.str || 50;
      stats.totalSta += s.sta || s.stm || 50;
      stats.outfieldCount++;
    }

    if (p.nationality && p.nationality !== "BR") stats.estrangeirosCount++;
    if (p.playstyle)
      stats.playstylesCount[p.playstyle] =
        (stats.playstylesCount[p.playstyle] || 0) + 1;

    const swapSelClass =
      isSwapMode && swapSelectedPlayerId === p.id ? "swap-selected" : "";
    const visualCoords = toVisualPitchCoords(topPos, leftPos);
    const el = document.createElement("div");
    el.className = `player player-card ${fitClass} ${liveStatusClass} ${swapSelClass}`.trim();
    el.dataset.id = p.id;
    el.setAttribute("tabindex", "0");
    el.setAttribute("role", "button");
    el.setAttribute(
      "aria-label",
      `${p.name}, ${currentZone}, OVR ${formatOvr(displayRating)}`,
    );
    el.style.cssText = `top: ${visualCoords.t}%; left: ${visualCoords.l}%;`;

    el.innerHTML = `
      <div class="player-card-header">
        ${renderPosPill(currentZone)}
        ${renderStatusBadges(p, { showForm: true, showCaptain: false, showMatchStatus: false })}
        ${renderOvrBadge(displayRating, 1)}
      </div>
      <div class="player-card-photo">
        <svg viewBox="0 0 24 24"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/></svg>
      </div>
      <div class="player-card-name-row">
        <div class="player-card-name" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</div>
        ${renderStatusBadges(p, { showForm: false, showCaptain: true, showMatchStatus: true })}
      </div>
      ${renderStaminaBar(fitLevel)}
    `;

    el.draggable = !isSwapMode;
    if (!isSwapMode) {
      el.ondragstart = (e) => {
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("playerId", p.id);
        }
        highlightZones(p);
      };
      el.ondragend = clearZones;
    }
    el.onclick = () => {
      if (consumeSuppressClick()) return;
      if (isSwapMode) handleClickSwap(p);
      else openMenu(p.id);
    };
    el.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        if (isSwapMode) handleClickSwap(p);
        else openMenu(p.id);
      }
    };

    if (!isSwapMode) {
      // Drop zone logic for swapping
      el.ondragover = (e) => {
        e.preventDefault();
        el.classList.add("drag-over-player");
      };
      el.ondragleave = () => el.classList.remove("drag-over-player");
      el.ondrop = (e) => {
        e.preventDefault();
        e.stopPropagation();
        el.classList.remove("drag-over-player");
        clearZones();
        setSwapSelectedPlayer(null);
        const draggedId = e.dataTransfer?.getData("playerId");
        if (draggedId && draggedId !== p.id.toString()) {
          swapTitulares(parseInt(draggedId, 10), p.id);
          render();
        } else {
          const reserveId = e.dataTransfer?.getData("reserveId");
          if (reserveId) {
            const resPlayer = squad.find((x) => x && x.id === parseInt(reserveId, 10));
            if (
              resPlayer &&
              (resPlayer.matchStatus === "red" ||
                resPlayer.matchStatus === "injury")
            ) {
              showCustomModal(
                "Jogadores suspensos ou machucados não podem ser escalados.",
                "alert",
                "btn-danger",
              );
              return;
            }
            performSwap(p.id, parseInt(reserveId, 10));
            render();
          }
        }
      };
    }

    pitchFragment.appendChild(el);
  });
  if (pitch) pitch.appendChild(pitchFragment);
  return stats;
}

export function updateTeamStatsUI(stats, titularesCount) {
  if (titularesCount === 0) return;

  const divBy = stats.outfieldCount > 0 ? stats.outfieldCount : 1;
  const avgStats = {
    vel: Math.round(stats.totalVel / divBy),
    fin: Math.round(stats.totalFin / divBy),
    pas: Math.round(stats.totalPas / divBy),
    dri: Math.round(stats.totalDri / divBy),
    def: Math.round(stats.totalDef / divBy),
    fis: Math.round(stats.totalFis / divBy),
    sta: Math.round(stats.totalSta / divBy),
  };

  drawRadar("teamRadarChart", avgStats);

  const avgRating = stats.totalRating / titularesCount;
  const starsEl = document.getElementById("teamStars");
  if (starsEl) starsEl.innerText = getStarsHTML(avgRating);

  const ageEl = document.getElementById("teamAge");
  if (ageEl) ageEl.innerText = (stats.totalAge / titularesCount).toFixed(1).replace(".", ",");

  const ovrEl = document.getElementById("teamOverall");
  if (ovrEl) {
    // Exibe inteiro; o valor com 1 casa (o mesmo de antes) fica em data-ovr
    // para a lógica que lê o OVR do time (uiEvents), sem mudar o resultado.
    ovrEl.dataset.ovr = avgRating.toFixed(1);
    ovrEl.innerText = formatOvr(avgRating);
    ovrEl.style.color = getRatingColor(avgRating);
  }

  const fitEl = document.getElementById("teamFitness");
  if (fitEl) {
    fitEl.innerText = `${stats.fitCount}/${titularesCount}`;
    fitEl.style.color =
      stats.fitCount === titularesCount
        ? "var(--rating-top)"
        : stats.fitCount >= 8
          ? "var(--rating-high)"
          : "var(--warning)";
  }

  const footEl = document.getElementById("teamFoot");
  if (footEl)
    footEl.innerText = `${stats.destrosCount}D | ${stats.canhotosCount}C${stats.ambiCount > 0 ? ` | ${stats.ambiCount}A` : ""}`;

  const atkEl = document.getElementById("teamAtk");
  if (atkEl) {
    atkEl.innerText = avgStats.fin;
    atkEl.style.color = getRatingColor(avgStats.fin);
  }

  const defEl = document.getElementById("teamDef");
  if (defEl) {
    defEl.innerText = avgStats.def;
    defEl.style.color = getRatingColor(avgStats.def);
  }

  const forEl = document.getElementById("teamForeigners");
  if (forEl) forEl.innerText = stats.estrangeirosCount;

  let topStyle = "--",
    maxCount = 0;
  for (const [style, count] of Object.entries(stats.playstylesCount)) {
    if (count > maxCount) {
      maxCount = count;
      topStyle = style;
    }
  }
  const psEl = document.getElementById("teamPlaystyle");
  if (psEl) {
    const displayTopStyle = topStyle === "--" ? "--" : formatPlaystylePt(topStyle);
    psEl.innerText = displayTopStyle;
    psEl.title = displayTopStyle;
  }
}

export function renderTeamChemistry(titulares, format, formatName) {
  const svg = document.getElementById("chemistryLines");
  if (!svg || titulares.length === 0) return;

  const numericMatch = String(formatName || "").match(/\d+(?:-\d+)+/);
  const linesCounts = numericMatch ? numericMatch[0].split("-").map(Number) : [4, 3, 3];
  const outfieldPlayers = [];

  titulares.forEach((p, i) => {
    if (!p || !format || !format[i]) return;
    if (i > 0 && getEfootballPosition(format[i].t, format[i].l) !== "GOL")
      outfieldPlayers.push({
        player: p,
        index: i,
        t: format[i].t,
        l: format[i].l,
      });
  });

  outfieldPlayers.sort((a, b) => a.l - b.l);
  const lines = [];
  let currentIndex = 0;
  linesCounts.forEach((count) => {
    const currentLine = outfieldPlayers.slice(
      currentIndex,
      currentIndex + count,
    );
    if (currentLine.length > 0) lines.push(currentLine);
    currentIndex += count;
  });

  const drawChemLine = (p1, p2) => {
    const fit1 = checkPositionFit(p1.player, getEfootballPosition(p1.t, p1.l));
    const fit2 = checkPositionFit(p2.player, getEfootballPosition(p2.t, p2.l));
    let stroke = "var(--rating-bad)",
      width = "1",
      dash = "4,4",
      op = "0.3";

    if (fit1 === "fit-perfect" && fit2 === "fit-perfect") {
      stroke = "var(--rating-high)";
      width = "3";
      dash = "none";
      op = "0.6";
    } else if (fit1 === "fit-perfect" || fit2 === "fit-perfect") {
      stroke = "var(--rating-mid)";
      width = "2";
      dash = "6,4";
      op = "0.5";
    }

    const v1 = toVisualPitchCoords(p1.t, p1.l);
    const v2 = toVisualPitchCoords(p2.t, p2.l);
    const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
    line.setAttribute("x1", v1.l + "%");
    line.setAttribute("y1", v1.t + "%");
    line.setAttribute("x2", v2.l + "%");
    line.setAttribute("y2", v2.t + "%");
    line.setAttribute("stroke", stroke);
    line.setAttribute("stroke-width", width);
    line.setAttribute("stroke-dasharray", dash);
    line.style.opacity = op;
    svg.appendChild(line);
  };

  lines.forEach((lineGroup) => {
    lineGroup.sort((a, b) => a.t - b.t);
    for (let k = 0; k < lineGroup.length - 1; k++) {
      drawChemLine(lineGroup[k], lineGroup[k + 1]);
    }
  });
}

export async function updateDashboardCoach(info) {
  const nameEl = document.getElementById("dashCoachName");
  const styleEl = document.getElementById("dashCoachStyle");
  const teamEl = document.getElementById("dashTeamName");
  const teamLogoEl = document.getElementById("dashTeamLogo");
  const budgetEl = document.getElementById("dashBudget");
  const dateEl = document.getElementById("dashGameDate");
  const windowEl = document.getElementById("dashWindowStatus");

  if (nameEl) nameEl.innerText = `Treinador: ${info.name}`;
  if (styleEl) styleEl.innerText = `DNA: ${formatTacticalStylePt(info.playstyle)}`;
  if (teamEl) teamEl.innerText = normalizeTeamName(info.teamName) || "--";
  if (teamLogoEl && info.teamName) {
    teamLogoEl.innerHTML = getTeamLogoHTML(info.teamName, "", 32);
    loadBadgesLazy();
  }
  if (budgetEl) {
    budgetEl.innerText = `Caixa ${formatMoney(info.budget || 0)}`;
    budgetEl.title = Number.isFinite(Number(info.transferBudget))
      ? `Saldo em caixa do clube. Verba de transferências liberada: ${formatMoney(info.transferBudget)} (o restante fica reservado para folha e operação).`
      : "Saldo em caixa do clube.";
  }

  if (dateEl && info.currentDate) {
    dateEl.innerText = formatGameDate(info.currentDate);
    if (windowEl) {
      const isOpen = isTransferWindowOpen(
        info.currentDate,
        info.calendarType || "eu",
      );
      windowEl.innerText = `JANELA: ${isOpen ? "ABERTA" : "FECHADA"}`;
      windowEl.style.background = isOpen
        ? "rgba(0,255,136,0.15)"
        : "rgba(255,255,255,0.05)";
      windowEl.style.color = isOpen ? "var(--accent)" : "#888";
      windowEl.style.border = `1px solid ${isOpen ? "rgba(0,255,136,0.3)" : "rgba(255,255,255,0.1)"}`;
    }
  }

  renderProposals(info);
  await renderCalendar(info);
  renderNewsFeed(info);

  // Confiança da diretoria e da torcida no Painel.
  const confidence = getConfidence(info);
  if (confidence) {
    const boardEl = document.getElementById("dashBoardConfidence");
    const crowdEl = document.getElementById("dashCrowdConfidence");
    const boardFill = document.getElementById("dashBoardBarFill");
    const crowdFill = document.getElementById("dashCrowdBarFill");
    const causeEl = document.getElementById("dashConfidenceCause");
    const ultEl = document.getElementById("dashConfidenceUltimato");
    if (boardEl) boardEl.innerText = String(confidence.board);
    if (crowdEl) crowdEl.innerText = String(confidence.crowd);
    if (boardFill) boardFill.style.width = `${confidence.board}%`;
    if (crowdFill) crowdFill.style.width = `${confidence.crowd}%`;
    if (causeEl) causeEl.innerText = confidence.last?.message || "";
    if (ultEl) {
      const active = isUltimatoActive(info);
      ultEl.style.display = active ? "block" : "none";
    }
  }
}

export async function getNewsList(info, includeArchived = false) {
  const news = [];
  const history = await Storage.getMatchHistory();
  const leagueData = await Storage.getLeagueData();
  const existingInbox = await Storage.getInbox();
  const gameDateStr = info?.currentDate
    ? formatGameDateShort(info.currentDate)
    : undefined;
  const hasPersistedMatchReports = existingInbox.some(
    (m) => m.type === "match-result",
  );

  // 0. Fallback para saves antigos que ainda não tinham relatório pós-jogo salvo
  if (!hasPersistedMatchReports && history && history.length > 0) {
    const lastMatches = history
      .filter((m) => m.result === "V" || m.result === "E" || m.result === "D")
      .slice(-3)
      .reverse();
    lastMatches.forEach((m, i) => {
      let resColor = "var(--warning)";
      let resIcon = "minus-circle";
      let resText = "Empate";

      if (m.result === "V") {
        resColor = "var(--rating-high)";
        resIcon = "check-circle";
        resText = "Vitória";
      } else if (m.result === "D") {
        resColor = "#ff4444";
        resIcon = "x-circle";
        resText = "Derrota";
      }

      const compName =
        m.compType === "cup"
          ? "Copa Nacional"
          : m.compType === "continental"
            ? "Continental"
            : "Liga Nacional";
      const scoreDisplay = m.score || `${m.home} vs ${m.away}`;
      const teamName = info.teamName || "Seu Time";
      const homeName = m.home || teamName;
      const awayName = m.away || m.oppTeam || "Adversário";

      news.push({
        id: `match-${m.timestamp || i}`,
        type: "match-result",
        category: "match",
        icon: resIcon,
        color: resColor,
        title: `${resText}: ${scoreDisplay}`,
        desc: `Pós-jogo: ${homeName} vs ${awayName} (${compName}).`,
        longDesc: `Prezado Treinador,<br><br>A partida ${validoPorCompeticao(compName, "f").replace(compName, `<strong>${compName}</strong>`)} entre <strong>${homeName}</strong> e <strong>${awayName}</strong> terminou em <strong>${scoreDisplay}</strong>.`,
        actionLabel: "VER TABELA",
        actionView: "league",
        savedDate: m.date || gameDateStr,
      });
    });
  }

  // 1. Propostas Individuais — sempre dinâmico pois mudam a cada rodada
  if (info.proposals && info.proposals.length > 0) {
    info.proposals.forEach((prop) => {
      news.push({
        id: `prop-${prop.id}`,
        type: "proposal",
        category: "market",
        icon: "shopping-bag",
        color: "var(--accent)",
        title: `Proposta: ${prop.playerName}`,
        desc: `${prop.from} oferece ${formatMoney(prop.value)} pelo atleta.`,
        longDesc: `Recebemos uma proposta oficial do <strong>${prop.from}</strong> pelo jogador <strong>${prop.playerName}</strong>.<br><br>O valor oferecido é de <strong>${formatMoney(prop.value)}</strong> na modalidade de <strong>${prop.type === "Compra" ? "Transferência Definitiva" : "Empréstimo"}</strong>.<br><br>Você pode aceitar, recusar ou tentar negociar termos melhores diretamente na central de transferências.`,
        actionLabel: "NEGOCIAR AGORA",
        actionView: "negotiation",
        secondaryAction: () => renderNegotiation(prop.playerId, prop.id, false),
      });
    });
  }

  // 2. Próximo Jogo / Data FIFA / Copa / Continental
  const fifaEvent = getFIFAEvent(
    info.currentDate,
    info.calendarType || "europe",
  );
  if (fifaEvent) {
    const isTournament = fifaEvent.type === "tournament";
    news.push({
      id: `fifa-match-alert-${info.currentDate || "active"}`,
      type: "match",
      category: "match",
      icon: isTournament ? "globe" : "flag",
      color: "#00aaff",
      title: fifaEvent.name,
      desc: isTournament
        ? "Torneio de seleções ativo nesta data do calendário!"
        : "O calendário de clubes está pausado para as datas internacionais.",
      longDesc: `Prezado Treinador,<br><br>O calendário oficial de clubes está temporariamente suspenso para o período internacional.<br><br><strong>Evento:</strong> ${fifaEvent.name}<br><strong>Status:</strong> Ativo<br><br>Clique abaixo para simular ou acompanhar os jogos internacionais.`,
      actionLabel: isTournament
        ? "SIMULAR TORNEIO INTERNACIONAL"
        : "SIMULAR DATA FIFA",
      actionView: "simulation",
      savedDate: gameDateStr,
      secondaryAction: () =>
        import("../simulation/simMain.js").then((m) => m.openMatchSimulation()),
    });
  } else if (leagueData && !leagueData.finished) {
    // Fonte única (leagueCore.getNextUserFixture): o mesmo jogo que a aba
    // Liga marca como "Próximo Jogo" e que o simulador vai disputar.
    const nextFixture = getNextUserFixture(leagueData, info.teamFile, info);
    const nextKind =
      nextFixture && nextFixture.isCurrentActive ? nextFixture.type : null;
    const nextCupMatch = nextKind === "cup" ? nextFixture.match : null;
    const nextContMatch = nextKind === "continental" ? nextFixture.match : null;
    const userMatch = nextKind === "league" ? nextFixture.match : null;
    const contIdx = nextKind === "continental" ? nextFixture.index : 0;
    const userDiv = getUserDivision(leagueData, info.teamFile);

    if (nextCupMatch && nextKind === "cup") {
      const oppId = nextCupMatch.home === info.teamFile ? nextCupMatch.away : nextCupMatch.home;
      const oppName = getLeagueTeamName(leagueData, oppId);
      news.push({
        id: `next-cup-${leagueData.cup.currentPhaseIndex}`,
        type: "match",
        category: "match",
        icon: "trophy",
        color: "#22d3ee",
        title: `Copa: ${oppName}`,
        desc: `Confronto da fase ${leagueData.cup.phaseNames?.[leagueData.cup.currentPhaseIndex] || "Atual"}.`,
        longDesc: `Confronto decisivo pela Copa Nacional contra <strong>${oppName}</strong>. Ajuste sua prancheta antes do apito inicial!`,
        actionLabel: "IR PARA O JOGO",
        actionView: "simulation",
        savedDate: gameDateStr,
        secondaryAction: () =>
          import("../simulation/simMain.js").then((m) => m.openMatchSimulation()),
      });
    } else if (nextContMatch && nextKind === "continental") {
      const oppId = nextContMatch.home === info.teamFile ? nextContMatch.away : nextContMatch.home;
      const oppName = getLeagueTeamName(leagueData, oppId);
      news.push({
        id: `next-cont-${contIdx}`,
        type: "match",
        category: "match",
        icon: "globe",
        color: "#a855f7",
        title: `${leagueData.continentalCup.name}: ${oppName}`,
        desc: `Duelo continental contra ${oppName}.`,
        longDesc: `Noite continental! Nossa equipe enfrenta <strong>${oppName}</strong> pela competição continental.`,
        actionLabel: "IR PARA O JOGO",
        actionView: "simulation",
        savedDate: gameDateStr,
        secondaryAction: () =>
          import("../simulation/simMain.js").then((m) => m.openMatchSimulation()),
      });
    } else if (userMatch && nextKind === "league") {
      const opponent =
        userMatch.home === info.teamFile
          ? getLeagueTeamName(leagueData, userMatch.away)
          : getLeagueTeamName(leagueData, userMatch.home);
      const stadium =
        userMatch.home === info.teamFile ? "em casa" : "fora de casa";
      const leagueName = normalizeTeamName(userDiv.name);
      news.push({
        id: `next-match-${leagueData.currentRound}`,
        type: "match",
        category: "match",
        icon: "trophy",
        color: "var(--warning)",
        title: `Rodada ${leagueData.currentRound}: ${opponent}`,
        desc: `Enfrentaremos o ${opponent} ${stadium} ${porCompeticao(leagueName)}.`,
        longDesc: `O clima no vestiário é de foco total para o próximo confronto contra o <strong>${opponent}</strong>, ${validoPorCompeticao(leagueName).replace(leagueName, `<strong>${leagueName}</strong>`)} — Rodada ${leagueData.currentRound}.<br><br>Jogaremos <strong>${stadium}</strong>. Nossa equipe de análise já mapeou os pontos fortes e fracos do adversário.`,
        actionLabel: "IR PARA O JOGO",
        actionView: "simulation",
        savedDate: gameDateStr,
        secondaryAction: () =>
          import("../simulation/simMain.js").then((m) => m.openMatchSimulation()),
      });
    }
  }

  // 3. Desempenho de Jogador
  const validSquad = squad.filter(Boolean);
  const sortedByRating = [...validSquad]
    .filter((p) => p.ratingHistory && p.ratingHistory.length > 0)
    .sort((a, b) => {
      const avgA =
        a.ratingHistory.reduce((s, v) => s + v, 0) / a.ratingHistory.length;
      const avgB =
        b.ratingHistory.reduce((s, v) => s + v, 0) / b.ratingHistory.length;
      return avgB - avgA;
    });

  if (sortedByRating.length > 0) {
    const p = sortedByRating[0];
    const safeName = escapeHtml(p.name);
    const notes = p.ratingHistory
      .map(
        (r) =>
          `<span style="background: ${r >= 7 ? "var(--rating-high)" : r >= 6 ? "var(--warning)" : "#ff4444"}; color: #000; padding: 2px 6px; border-radius: 4px; font-weight: bold; margin-right: 5px;">${r.toFixed(1).replace(".", ",")}</span>`,
      )
      .join(" ");
    news.push({
      id: `performance-top`,
      type: "info",
      icon: "trending-up",
      color: "var(--accent)",
      title: `Destaque: ${safeName}`,
      desc: `Melhor média recente: ${(p.ratingHistory.reduce((s, v) => s + v, 0) / p.ratingHistory.length).toFixed(1).replace(".", ",")} — notas: ${p.ratingHistory.join(" | ")}`,
      longDesc: `Temos um relatório sobre o desempenho recente de <strong>${safeName}</strong>.<br><br>Nas últimas partidas, o atleta manteve uma regularidade impressionante. Confira as notas das últimas atuações:<br><br>${notes}<br><br>Este nível de consistência é fundamental para a estabilidade tática da equipe.`,
      actionLabel: "VER ELENCO",
      actionView: "table",
    });
  }

  // 4. Alerta de Desgaste
  const lowFitness = validSquad.filter(
    (p) => p.fitness < 60 && p.matchStatus === "normal",
  );
  if (lowFitness.length > 0) {
    news.push({
      id: `fitness-alert-${lowFitness
        .map((p) => p.id)
        .sort()
        .join("-")}`,
      type: "fitness",
      icon: "alert-triangle",
      color: "#ff4444",
      title: "Alerta de Desgaste Físico",
      desc: `${escapeHtml(lowFitness[0].name)}${lowFitness.length > 1 ? ` e mais ${lowFitness.length - 1}` : ""} com energia crítica.`,
      longDesc: `O departamento médico emitiu um alerta sobre a condição física dos seguintes atletas:<br><br><strong>${lowFitness.map((p) => `${escapeHtml(p.name)} (${Math.floor(p.fitness)}%)`).join("<br>")}</strong><br><br>Esses jogadores apresentam níveis críticos de fadiga e correm risco de lesão caso sejam escalados sem o devido descanso. Sugerimos um rodízio no elenco ou carga reduzida nos treinos.`,
      actionLabel: "GERENCIAR ELENCO",
      actionView: "table",
    });
  }

  // 5. Jogador em Destaque Técnico
  const star = [...validSquad].sort(
    (a, b) => (b.ovr ?? b.rating ?? 0) - (a.ovr ?? a.rating ?? 0),
  )[0];
  const starOvr = star ? Number(star.ovr ?? star.rating) || 0 : 0;
  if (star && starOvr > 85) {
    const safeStarName = escapeHtml(star.name);
    news.push({
      id: `star-${star.id}`,
      type: "info",
      icon: "star",
      color: "#f9c200",
      title: `${safeStarName} em Destaque`,
      desc: `${safeStarName} está em excelente forma técnica (OVR ${Math.round(starOvr)}).`,
      longDesc: `Temos o prazer de informar que <strong>${safeStarName}</strong> tem se destacado nos treinamentos desta semana de forma excepcional.<br><br>Com overall de <strong>${Math.round(starOvr)}</strong>, o atleta é atualmente o melhor classificado do seu elenco. A dedicação e o desempenho técnico do jogador têm elevado o nível de competitividade do grupo e servindo de inspiração para os mais jovens.`,
      actionLabel: "GERENCIAR ELENCO",
      actionView: "table",
    });
  }

  // 6. Janela de TransferÃªncias
  const isWindow = isTransferWindowOpen(info.currentDate, info.calendarType || "eu");
  if (isWindow) {
    news.push({
      id: "market-window-open",
      type: "window",
      icon: "unlock",
      color: "var(--accent)",
      title: "Janela de Transferências Aberta",
      desc: "A janela está aberta. Este é o momento de agir no mercado.",
      longDesc: `A janela de transferências foi oficialmente aberta para este período da temporada!<br><br>Este é o momento ideal para reforçar o elenco ou negociar atletas que não fazem parte dos planos futuros da comissão técnica. O mercado está aquecido e diversas oportunidades de negócio podem surgir a qualquer momento.<br><br>Fique atento às movimentações dos outros clubes e aos valores de mercado.`,
      actionLabel: "IR PARA O MERCADO",
      actionView: "transfer",
    });
  }

  // Persistir mensagens novas no inbox (sem duplicar as dinÃ¢micas de proposta)
  const persistTypes = ["match-result", "match", "fitness", "info", "window"];
  for (const n of news) {
    if (persistTypes.includes(n.type)) {
      // Remover secondaryAction antes de salvar (funÃ§Ãµes nÃ£o sÃ£o serializÃ¡veis)
      const toSave = { ...n };
      delete toSave.secondaryAction;
      await Storage.appendInboxMessage(toSave);
    }
  }

  // Filtro de arquivados
  if (includeArchived) return news;
  const archived = info.archivedNews || [];
  return news.filter((n) => !archived.includes(n.id));
}

const CATEGORY_META = {
  match: { label: "Jogos", sender: "Comissão Técnica" },
  squad: { label: "Elenco / DM", sender: "Departamento Médico & Elenco" },
  finance: { label: "Finanças", sender: "Departamento Financeiro" },
  market: { label: "Mercado", sender: "Departamento de Mercado" },
  default: { label: "Clube", sender: "Diretoria Executiva" },
};

function inferInboxCategory(n) {
  if (!n) return "squad";
  if (n.category && CATEGORY_META[n.category]) return n.category;
  if (n.type === "match-result" || n.type === "match") return "match";
  if (n.type === "proposal" || n.type === "window" || n.type === "transfer") {
    return "market";
  }
  if (n.type === "finance") return "finance";
  return "squad";
}

function updateInboxUnreadBadges(unreadCount) {
  if (typeof document === "undefined") return;
  const targets = [
    document.querySelector('#globalNavBar .global-nav-btn[data-nav="inbox"]'),
    document.getElementById("dashToInboxBtn"),
  ].filter(Boolean);

  targets.forEach((el) => {
    let badge = el.querySelector(".nav-unread-badge");
    if (unreadCount > 0) {
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "nav-unread-badge";
        el.appendChild(badge);
      }
      badge.textContent = unreadCount > 99 ? "99+" : String(unreadCount);
    } else if (badge) {
      badge.remove();
    }
  });
}

let _newsFeedToken = 0;
async function renderNewsFeed(info) {
  const feed = document.getElementById("newsFeed");
  if (!feed) return;
  // Várias chamadas simultâneas limpavam o feed antes do await e depois
  // todas adicionavam itens: as notícias apareciam repetidas 2-3 vezes.
  const token = ++_newsFeedToken;

  const news = await getNewsList(info);
  const persistedInbox = await Storage.getInbox();
  if (token !== _newsFeedToken) return;

  const archivedIds = new Set(info?.archivedNews || []);
  const readIds = new Set(info?.readNews || []);
  const seenIds = new Set(news.map((n) => n.id));
  const combinedForBadge = [
    ...news,
    ...persistedInbox.filter((m) => !seenIds.has(m.id)),
  ];
  const isUnreadItem = (n) => !readIds.has(n.id) && !n.read;
  const unreadItems = combinedForBadge.filter(
    (n) => !archivedIds.has(n.id) && isUnreadItem(n),
  );
  const unreadTotal = unreadItems.length;
  updateInboxUnreadBadges(unreadTotal);

  // O feed lista o MESMO conjunto que o contador conta: notícias do momento
  // + mensagens não lidas da caixa de entrada. Antes o contador somava
  // mensagens antigas não lidas que o feed não mostrava (ex.: "4" com 3 itens).
  const FEED_LIMIT = 8;
  const feedItems = [
    ...news,
    ...unreadItems
      .filter((m) => !seenIds.has(m.id))
      .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)),
  ];
  const visibleItems = feedItems.slice(0, FEED_LIMIT);
  const hiddenUnread = feedItems.slice(FEED_LIMIT).filter(isUnreadItem).length;

  feed.innerHTML = "";

  if (visibleItems.length === 0) {
    feed.innerHTML = `<div class="inbox-empty" style="padding: 36px 20px;">Sem novas mensagens no momento.</div>`;
    return;
  }

  visibleItems.forEach((item) => {
    const title = fixEncoding(item.title);
    const desc = fixEncoding(item.desc);
    const isUnread = !readIds.has(item.id) && !item.read;
    const itemColor = item.color || "var(--accent)";
    const dateLabel =
      formatInboxGameDate(item.savedDate || item.gameDate) ||
      formatInboxGameDate(info?.currentDate);

    const msg = document.createElement("div");
    msg.className = `news-feed-item${isUnread ? " unread" : ""}`;
    msg.style.setProperty("--item-accent", itemColor);

    msg.innerHTML = `
      <div class="news-feed-icon" style="background: color-mix(in srgb, ${itemColor} 16%, transparent); border: 1px solid color-mix(in srgb, ${itemColor} 32%, transparent);">
        <i data-lucide="${item.icon || "mail"}" style="width: 1.15rem; height: 1.15rem; color: ${itemColor};"></i>
      </div>
      <div class="news-feed-body">
        <div class="news-feed-title">
          ${isUnread ? `<span class="inbox-unread-dot" title="Não lida"></span>` : ""}
          <span>${title}</span>
        </div>
        <div class="news-feed-desc">${desc}</div>
        ${dateLabel ? `<div class="news-feed-meta">${escapeHtml(dateLabel)}</div>` : ""}
      </div>
      <i data-lucide="chevron-right" class="news-feed-arrow" style="width: 1rem; height: 1rem;"></i>
    `;

    msg.onclick = () => {
      import("./views.js").then((m) => {
        m.switchMainView("inbox", { selectedId: item.id });
      });
    };

    feed.appendChild(msg);
  });

  if (hiddenUnread > 0) {
    const more = document.createElement("div");
    more.className = "news-feed-more";
    more.setAttribute("role", "button");
    more.tabIndex = 0;
    more.style.cssText =
      "padding: 10px 14px; font-size: 0.75rem; font-weight: 700; color: var(--accent); cursor: pointer; text-align: center;";
    more.textContent = `+${hiddenUnread} não lida${hiddenUnread > 1 ? "s" : ""} na caixa de entrada`;
    more.onclick = () => {
      import("./views.js").then((m) => m.switchMainView("inbox"));
    };
    feed.appendChild(more);
  }

  if (window.lucide) window.lucide.createIcons();
}

let _inboxRenderToken = 0;
let _inboxLastSelectedId = null;
export async function renderInbox(
  selectedId = null,
  showArchived = false,
  categoryFilter = "all",
  searchQuery = "",
) {
  const sidebar = document.getElementById("inboxSidebarList");
  const content = document.getElementById("inboxEmailContent");
  if (!sidebar || !content) return;
  const inboxToken = ++_inboxRenderToken;
  const prevInboxListScroll = sidebar.scrollTop || 0;
  const prevInboxReaderBodyEl =
    content.querySelector?.(".inbox-reader-body");
  const prevInboxReaderScroll =
    selectedId && selectedId === _inboxLastSelectedId
      ? prevInboxReaderBodyEl?.scrollTop || 0
      : 0;

  const wasSearchFocused = document.activeElement?.id === "inboxSearchInput";
  const prevSelectionStart = wasSearchFocused
    ? document.activeElement.selectionStart
    : null;
  const prevSelectionEnd = wasSearchFocused
    ? document.activeElement.selectionEnd
    : null;

  const coach = (await Storage.getCoachInfo()) || {};
  const persistedInbox = await Storage.getInbox();
  const allDynamic = await getNewsList(coach, true);
  if (inboxToken !== _inboxRenderToken) return;
  const dynamicItems = allDynamic.filter((n) => n.type === "proposal");
  const dynamicActionMap = new Map(
    allDynamic
      .filter((n) => typeof n.secondaryAction === "function")
      .map((n) => [n.id, n.secondaryAction]),
  );

  const persistedIds = new Set(persistedInbox.map((m) => m.id));
  const merged = [
    ...dynamicItems.filter((p) => !persistedIds.has(p.id)),
    ...persistedInbox,
  ]
    .map((m) =>
      dynamicActionMap.has(m.id) && !m.secondaryAction
        ? { ...m, secondaryAction: dynamicActionMap.get(m.id) }
        : m,
    )
    .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

  const archivedIds = new Set(coach.archivedNews || []);
  const readIds = new Set(coach.readNews || []);

  let news = showArchived
    ? merged.filter((n) => archivedIds.has(n.id))
    : merged.filter((n) => !archivedIds.has(n.id));

  if (categoryFilter !== "all") {
    news = news.filter((n) => inferInboxCategory(n) === categoryFilter);
  }

  const normalizedSearch = normalizeStr((searchQuery || "").trim());
  if (normalizedSearch) {
    news = news.filter((n) => {
      const hay = normalizeStr(
        `${fixEncoding(n.title)} ${fixEncoding(n.desc)} ${n.longDesc || ""}`,
      );
      return hay.includes(normalizedSearch);
    });
  }

  const selectedItem =
    news.length > 0 ? news.find((n) => n.id === selectedId) || news[0] : null;

  // Marca a mensagem selecionada como lida ANTES de computar unreadCount
  if (selectedItem && !readIds.has(selectedItem.id)) {
    readIds.add(selectedItem.id);
    if (!coach.readNews) coach.readNews = [];
    if (!coach.readNews.includes(selectedItem.id)) {
      coach.readNews.push(selectedItem.id);
      if (coach.readNews.length > 200) {
        coach.readNews = coach.readNews.slice(-200);
      }
      await Storage.saveCoachInfo(coach);
    }
  }

  const unreadCount = merged.filter(
    (n) => !archivedIds.has(n.id) && !readIds.has(n.id) && !n.read,
  ).length;
  updateInboxUnreadBadges(unreadCount);

  const sidebarContainer = sidebar.parentElement;
  let toggleContainer = document.getElementById("inboxArchiveToggle");
  if (!toggleContainer) {
    toggleContainer = document.createElement("div");
    toggleContainer.id = "inboxArchiveToggle";
    toggleContainer.className = "inbox-toolbar";
    sidebarContainer.insertBefore(toggleContainer, sidebar);
  } else {
    toggleContainer.className = "inbox-toolbar";
    toggleContainer.style.cssText = "";
  }

  const catTabs = [
    { key: "all", label: "Todas" },
    { key: "match", label: "Jogos" },
    { key: "squad", label: "Elenco/DM" },
    { key: "finance", label: "Finanças" },
    { key: "market", label: "Mercado" },
    { key: "management", label: "Gestão" },
  ];

  toggleContainer.innerHTML = `
    <div class="inbox-toolbar-top">
      <span class="inbox-toolbar-label">
        ${showArchived ? "Arquivados" : "Caixa de Entrada"} (${news.length})
        ${unreadCount > 0 && !showArchived ? `<span class="inbox-unread-pill">${unreadCount} nova(s)</span>` : ""}
      </span>
      <div style="display: flex; gap: 6px;">
        ${!showArchived && unreadCount > 0 ? `<button id="btnMarkAllRead" type="button" class="inbox-mini-btn">LIDAS</button>` : ""}
        <button id="btnToggleArchive" type="button" class="inbox-mini-btn inbox-mini-btn--accent">
          ${showArchived ? "VER ATIVOS" : "ARQUIVO"}
        </button>
      </div>
    </div>
    <input type="text" id="inboxSearchInput" class="inbox-search-input"
      value="${escapeHtml(searchQuery)}" placeholder="Buscar assunto ou mensagem...">
    <div id="inboxCategoryTabs" class="inbox-cat-tabs">
      ${catTabs
        .map(
          (c) =>
            `<button type="button" data-cat="${c.key}" class="inbox-cat-pill${categoryFilter === c.key ? " active" : ""}">${c.label}</button>`,
        )
        .join("")}
    </div>
  `;

  const toggleArchiveBtn = document.getElementById("btnToggleArchive");
  if (toggleArchiveBtn) {
    toggleArchiveBtn.onclick = () =>
      renderInbox(null, !showArchived, categoryFilter, searchQuery);
  }
  toggleContainer.querySelectorAll("#inboxCategoryTabs button").forEach((b) => {
    b.onclick = () =>
      renderInbox(null, showArchived, b.dataset.cat || "all", searchQuery);
  });

  const searchInput = document.getElementById("inboxSearchInput");
  if (searchInput) {
    if (wasSearchFocused) {
      searchInput.focus();
      if (prevSelectionStart !== null && prevSelectionEnd !== null) {
        try {
          searchInput.setSelectionRange(prevSelectionStart, prevSelectionEnd);
        } catch {}
      }
    }
    searchInput.addEventListener("input", () => {
      renderInbox(selectedItem?.id || null, showArchived, categoryFilter, searchInput.value);
    });
  }

  const btnMarkAll = document.getElementById("btnMarkAllRead");
  if (btnMarkAll) {
    btnMarkAll.onclick = async () => {
      const coachInfo = (await Storage.getCoachInfo()) || {};
      if (!coachInfo.readNews) coachInfo.readNews = [];
      merged
        .filter((n) => !archivedIds.has(n.id))
        .forEach((n) => {
          if (!coachInfo.readNews.includes(n.id)) {
            coachInfo.readNews.push(n.id);
          }
        });
      await Storage.saveCoachInfo(coachInfo);
      renderInbox(selectedItem?.id || selectedId, showArchived, categoryFilter, searchQuery);
    };
  }

  sidebar.innerHTML = "";
  if (news.length === 0 || !selectedItem) {
    sidebar.innerHTML = `<div class="inbox-empty">${showArchived ? "Nenhum item arquivado" : "Nenhuma mensagem encontrada"}</div>`;
    content.innerHTML = `
      <div class="inbox-empty">
        <i data-lucide="mail-open" style="width: 3.4rem; height: 3.4rem; opacity: 0.25;"></i>
        <span>Selecione uma mensagem para ler os detalhes</span>
      </div>
    `;
    if (prevInboxListScroll > 0) sidebar.scrollTop = prevInboxListScroll;
    _inboxLastSelectedId = null;
    if (window.lucide) window.lucide.createIcons();
    return;
  }

  news.forEach((item) => {
    const isSelected = item.id === selectedItem.id;
    const isUnread = !readIds.has(item.id) && !item.read;
    const title = fixEncoding(item.title);
    const desc = fixEncoding(item.desc);
    const catKey = inferInboxCategory(item);
    const catMeta = CATEGORY_META[catKey] || CATEGORY_META.default;
    const dateLabel =
      formatInboxGameDate(item.savedDate || item.gameDate) ||
      formatInboxGameDate(coach.currentDate);

    const msg = document.createElement("div");
    msg.className = `inbox-item${isUnread ? " unread" : ""}${isSelected ? " selected" : ""}`;
    msg.style.setProperty("--item-accent", item.color || "var(--accent)");
    msg.onclick = () =>
      renderInbox(item.id, showArchived, categoryFilter, searchQuery);
    msg.innerHTML = `
      <div class="inbox-item-top">
        ${isUnread ? `<span class="inbox-unread-dot" title="Não lida"></span>` : ""}
        <div class="inbox-item-title">${title}</div>
      </div>
      <div class="inbox-item-desc">${desc}</div>
      <div class="inbox-item-meta">
        <span class="inbox-cat-tag">${escapeHtml(catMeta.label)}</span>
        ${dateLabel ? `<span>${escapeHtml(dateLabel)}</span>` : ""}
      </div>
    `;
    sidebar.appendChild(msg);
  });

  const clubNameSign = coach?.teamName || coach?.team || "Corner Tactical FC";
  const selectedColor = selectedItem.color || "var(--accent)";
  const selectedCat = inferInboxCategory(selectedItem);
  const selectedCatMeta = CATEGORY_META[selectedCat] || CATEGORY_META.default;
  // Sempre a data interna da carreira (nunca o relógio do computador)
  const selectedDate =
    formatInboxGameDate(selectedItem.savedDate || selectedItem.gameDate) ||
    formatInboxGameDate(coach.currentDate);

  // Renderizar Conteúdo
  content.innerHTML = `
    <div class="inbox-reader">
      <div class="inbox-reader-header">
        <div style="display: flex; gap: 15px; align-items: center; min-width: 0;">
          <div class="inbox-reader-icon" style="background: color-mix(in srgb, ${selectedColor} 15%, transparent); border: 1px solid color-mix(in srgb, ${selectedColor} 35%, transparent);">
            <i data-lucide="${selectedItem.icon || "mail"}" style="width: 1.7rem; height: 1.7rem; color: ${selectedColor};"></i>
          </div>
          <div style="min-width: 0;">
            <h2 class="inbox-reader-title">${fixEncoding(selectedItem.title)}</h2>
            <div class="inbox-reader-meta-row">
              <span>${escapeHtml(selectedDate)}</span>
              <span>·</span>
              <span style="text-transform: uppercase; font-size: 0.68rem; font-weight: 800; color: ${selectedColor};">${escapeHtml(selectedCatMeta.label)}</span>
            </div>
          </div>
        </div>
      </div>

      <div class="inbox-sender-bar">
        <span><strong>De:</strong> ${escapeHtml(selectedCatMeta.sender)} · ${escapeHtml(clubNameSign)}</span>
        <span><strong>Para:</strong> ${escapeHtml(coach?.name || "Treinador")}</span>
      </div>

      <div class="inbox-reader-body">
        <p style="margin-top: 0;">${selectedItem.longDesc || selectedItem.desc}</p>
        <div class="inbox-reader-signature">
          Atenciosamente,<br>
          <strong style="color: var(--text);">${escapeHtml(selectedCatMeta.sender)}</strong><br>
          ${escapeHtml(clubNameSign)}
        </div>
      ${
        selectedItem._isEventChoice
          ? `<div class="inbox-event-choices" style="margin-top:18px;border:1px solid var(--border);border-radius:10px;background:#1a1a1a;padding:14px;">
              <div style="font-size:0.78rem;color:#888;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:10px;">Escolha sua decisão</div>
              <div id="eventChoiceButtons" style="display:flex;flex-direction:column;gap:6px;">
                ${(selectedItem._choices || [])
                  .map(
                    (c) =>
                      `<button type="button" class="event-choice-btn" data-idx="${c.idx}" style="display:block;width:100%;margin:0;padding:10px 14px;background:#222;border:1px solid ${c.default ? "var(--accent)" : "#444"};color:#fff;border-radius:8px;cursor:pointer;text-align:left;${c.default ? "border-left:4px solid var(--accent);" : ""}">${c.default ? "PADRÃO  " : ""}${escapeHtml(c.label)}</button>`,
                  )
                  .join("")}
              </div>
              <div id="eventChoiceResult" style="margin-top:10px;font-size:0.82rem;color:#aaa;min-height:1.4em;"></div>
            </div>`
          : ""
      }
      </div>

      <div class="inbox-reader-footer">
        ${
          selectedItem.actionLabel
            ? `<button id="inboxActionBtn" class="btn-primary" style="padding: 11px 22px; font-weight: 900; font-size: 0.78rem; letter-spacing: 0.8px; width: auto; margin: 0;">${selectedItem.actionLabel}</button>`
            : ""
        }
        <button id="inboxDownloadBtn" type="button" class="inbox-action-btn inbox-action-btn--ghost">
          <i data-lucide="download" style="width: 0.95rem; height: 0.95rem;"></i> SALVAR .TXT
        </button>
        <button id="inboxArchiveBtn" type="button" class="inbox-action-btn inbox-action-btn--surface">
          ${showArchived ? "RESTAURAR" : "ARQUIVAR"}
        </button>
      </div>
    </div>
  `;

  if (prevInboxListScroll > 0) sidebar.scrollTop = prevInboxListScroll;
  if (prevInboxReaderScroll > 0) {
    const readerBodyEl = content.querySelector?.(".inbox-reader-body");
    if (readerBodyEl) readerBodyEl.scrollTop = prevInboxReaderScroll;
  }
  _inboxLastSelectedId = selectedItem.id;

  const actionBtn = document.getElementById("inboxActionBtn");
  if (actionBtn && selectedItem.actionView) {
    actionBtn.onclick = () => {
      if (selectedItem.actionView === "simulation" && selectedItem.secondaryAction) {
        selectedItem.secondaryAction();
        return;
      }
      window.switchMainView(selectedItem.actionView);
      if (selectedItem.secondaryAction) selectedItem.secondaryAction();
    };
  }

  const downloadBtn = document.getElementById("inboxDownloadBtn");
  if (downloadBtn) {
    downloadBtn.onclick = () => {
      const tempDiv = document.createElement("div");
      tempDiv.innerHTML = selectedItem.longDesc || selectedItem.desc;
      const textContent = tempDiv.innerText || tempDiv.textContent;
      const fileContent = `DE: ${selectedCatMeta.sender}\nDATA: ${selectedDate}\nASSUNTO: ${selectedItem.title}\n\n${textContent}\n\nAtenciosamente,\n${selectedCatMeta.sender} - ${clubNameSign}`;

      const blob = new Blob([fileContent], {
        type: "text/plain;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Email_${selectedItem.title.replace(/[^a-z0-9]/gi, "_").toLowerCase()}.txt`;
      a.click();
      URL.revokeObjectURL(url);
    };
  }

  const archiveBtn = document.getElementById("inboxArchiveBtn");
  if (archiveBtn) {
    archiveBtn.onclick = async () => {
      const coach2 = (await Storage.getCoachInfo()) || {};
      if (!coach2.archivedNews) coach2.archivedNews = [];
      if (showArchived) {
        coach2.archivedNews = coach2.archivedNews.filter(
          (id) => id !== selectedItem.id,
        );
      } else {
        if (!coach2.archivedNews.includes(selectedItem.id)) {
          coach2.archivedNews.push(selectedItem.id);
        }
      }
      await Storage.saveCoachInfo(coach2);
      renderInbox(null, showArchived, categoryFilter, searchQuery);
    };
  }

  // Escolha de evento de decisão (idempotente).
  if (selectedItem._isEventChoice) {
    const choiceContainer = document.getElementById("eventChoiceButtons");
    const resultEl = document.getElementById("eventChoiceResult");
    if (choiceContainer) {
      choiceContainer.querySelectorAll(".event-choice-btn").forEach((btn) => {
        btn.onclick = async () => {
          const idx = Number(btn.dataset.idx);
          const coach = (await Storage.getCoachInfo()) || {};
          const can = canChooseEvent(coach, selectedItem._eventId);
          if (!can.ok) {
            if (resultEl) resultEl.innerText = "Este evento não pode mais ser escolhido.";
            return;
          }
          const res = resolveEventChoice(coach, selectedItem._eventId, idx, coach.currentDate);
          if (!res || res.already) {
            if (resultEl) resultEl.innerText = "Escolha já registrada anteriormente.";
            return;
          }
          await Storage.saveCoachInfo(coach);
          await Storage.saveSquad(squad);
          if (resultEl) {
            resultEl.innerHTML = `<span style="color:var(--accent);font-weight:800;">Decisão aplicada:</span> ${res.choice.label}. ${res.applied.detail.join(", ")}.`;
          }
          btn.disabled = true;
          choiceContainer.querySelectorAll(".event-choice-btn").forEach((b) => (b.disabled = true));
          try {
            await renderInbox(selectedItem.id, showArchived, categoryFilter, searchQuery);
          } catch {}
        };
      });
    }
  }

  if (window.lucide) window.lucide.createIcons();
}

async function renderCalendar(info) {
  const grid = document.getElementById("calendarGrid");
  const title = document.getElementById("calendarMonthTitle");
  if (!grid || !title || !info.currentDate) return;

  const date = parseGameDate(info.currentDate);
  const year = date.getFullYear();
  const month = date.getMonth(); // 0-11
  const today = date.getDate();

  // --- BUSCAR JOGOS PARA O CALENDÁRIO ---
  const leagueData = await Storage.getLeagueData();
  const matchHistory = (await Storage.getMatchHistory()) || [];
  const matchEvents = {};

  // 1. Marcar Histórico (Passado)
  matchHistory.forEach((m) => {
    const parts = m.date ? m.date.split("/") : [];
    if (parts.length === 3) {
      const d = parseInt(parts[0]);
      const mIdx = parseInt(parts[1]) - 1;
      const y = parseInt(parts[2]);
      if (mIdx === month && y === year) {
        matchEvents[d] = {
          opponent: m.oppTeam || (m.home === info.teamName ? m.away : m.home),
          isFifa: m.result === "FIFA",
          result: m.result,
          isPast: true,
        };
      }
    }
  });

  // 2. Marcar Futuro: mesma fonte de datas da aba Liga (leagueCore), que
  // projeta Liga + Copa + Continental a partir da data interna da carreira.
  // Antes só a liga era projetada (+7 dias por rodada) e as datas divergiam.
  if (leagueData && !leagueData.finished && info.teamFile) {
    const schedule = buildUserSeasonSchedule(leagueData, info.teamFile, info);
    const next = getNextUserFixture(leagueData, info.teamFile, info);
    schedule
      .filter(
        (item) => !item.played && item.month === month && item.year === year,
      )
      .forEach((item) => {
        if (matchEvents[item.day]) return;
        matchEvents[item.day] = {
          opponent: normalizeTeamName(item.opponentName),
          compType: item.type,
          isFuture: true,
          isNext: Boolean(next && next.key === item.key),
        };
      });
  }

  const months = [
    "JANEIRO",
    "FEVEREIRO",
    "MARÇO",
    "ABRIL",
    "MAIO",
    "JUNHO",
    "JULHO",
    "AGOSTO",
    "SETEMBRO",
    "OUTUBRO",
    "NOVEMBRO",
    "DEZEMBRO",
  ];
  title.innerText = `${months[month]} ${year}`;

  const firstDay = new Date(year, month, 1).getDay(); // 0 (Dom) a 6 (Sáb)
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  grid.innerHTML = "";

  // Headers de Dias da Semana
  const weekDays = ["D", "S", "T", "Q", "Q", "S", "S"];
  weekDays.forEach((d) => {
    const dayHead = document.createElement("div");
    dayHead.style.cssText =
      "font-size: 0.55rem; color: #8a8a8a; font-weight: 900; padding: 2px 0;";
    dayHead.innerText = d;
    grid.appendChild(dayHead);
  });

  // Espaços vazios para o primeiro dia
  for (let i = 0; i < firstDay; i++) {
    grid.appendChild(document.createElement("div"));
  }

  const isWindowOpen = isTransferWindowOpen(
    info.currentDate,
    info.calendarType || "eu",
  );

  for (let d = 1; d <= daysInMonth; d++) {
    const dayEl = document.createElement("div");
    const isToday = d === today;
    const match = matchEvents[d];

    // Estilo Base
    let bgColor = "rgba(255,255,255,0.02)";
    let border = "1px solid rgba(255,255,255,0.04)";
    let color = "#444";
    let transform = "none";
    let boxShadow = "none";

    const cellDateStr = `${year}-${(month + 1).toString().padStart(2, "0")}-${d.toString().padStart(2, "0")}`;
    const cellFifaEvent = getFIFAEvent(
      cellDateStr,
      info.calendarType || "europe",
    );

    if (isWindowOpen) {
      bgColor = "rgba(0, 255, 136, 0.05)";
      border = "1px solid rgba(0, 255, 136, 0.1)";
      color = "#888";
    }

    if (cellFifaEvent) {
      if (cellFifaEvent.type === "tournament") {
        bgColor = "rgba(255, 170, 0, 0.12)";
        border = "1px solid var(--warning)";
        color = "var(--warning)";
      } else {
        bgColor = "rgba(0, 170, 255, 0.12)";
        border = "1px dashed #00aaff";
        color = "#00aaff";
      }
    }

    if (match) {
      if (match.isNext) {
        border = "1px solid var(--warning)";
        bgColor = "rgba(255, 170, 0, 0.12)";
        color = "#fff";
      } else if (match.isFuture) {
        border = "1px solid var(--accent)";
        bgColor = "rgba(0, 255, 136, 0.1)";
        color = "#fff";
      } else if (match.isPast) {
        const resColor =
          match.result === "V"
            ? "var(--rating-high)"
            : match.result === "D"
              ? "#ff4444"
              : "var(--warning)";
        border = `1px solid ${resColor}`;
        bgColor = `${resColor}22`;
        color = "#888";
      }
    }

    if (isToday) {
      bgColor = "var(--accent)";
      color = "#000";
      border = "1px solid var(--accent)";
      boxShadow = "0 0 15px rgba(0,255,136,0.4)";
      transform = "scale(1.1)";
      // Jogo hoje: mantém o destaque de "hoje", mas com a borda do próximo jogo
      // (antes o estilo de hoje apagava a marcação e a legenda ficava sem dia).
      if (match?.isNext) border = "2px solid var(--warning)";
    }

    const isWeekend =
      (firstDay + d - 1) % 7 === 0 || (firstDay + d - 1) % 7 === 6;
    if (isWeekend && !isToday && !isWindowOpen && !match) {
      color = "#444";
    }

    dayEl.style.cssText = `
      aspect-ratio: 1;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 0.75rem;
      font-weight: 800;
      border-radius: 6px;
      background: ${bgColor};
      border: ${border};
      color: ${color};
      transition: transform 0.2s ease, background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease, box-shadow 0.2s ease;
      transform: ${transform};
      box-shadow: ${boxShadow};
      position: relative;
      cursor: ${match ? "pointer" : "default"};
    `;

    dayEl.innerText = d;
    if (match) {
      dayEl.title = `${match.isFuture ? "Jogo contra: " : "Resultado vs: "}${match.opponent}${match.result ? ` (${match.result})` : ""}`;
    }

    // Marcador de ponto
    if (isToday || match) {
      const dot = document.createElement("div");
      let dotColor = "#000";
      if (match?.isNext) {
        dotColor = "var(--warning)";
      } else if (!isToday && match) {
        dotColor = match.isNext
          ? "var(--warning)"
          : match.isFuture
          ? "var(--accent)"
          : match.result === "V"
            ? "var(--rating-high)"
            : "#ff4444";
      }
      const dotSize = match?.isNext ? 6 : 4;
      const dotRing = match?.isNext && isToday ? " box-shadow: 0 0 0 1px #000;" : "";
      dot.style.cssText = `position: absolute; bottom: 2px; width: ${dotSize}px; height: ${dotSize}px; background: ${dotColor}; border-radius: 50%;${dotRing}`;
      dayEl.appendChild(dot);
    }

    grid.appendChild(dayEl);
  }
}

/**
 * Conclui a venda de um jogador do elenco: remove do elenco, credita o valor,
 * registra a transação na data do jogo e descarta TODAS as propostas por ele
 * (antes as outras propostas continuavam ativas e o jogador podia ser
 * "vendido" de novo).
 */
async function completePlayerSale(coach, playerId, value, buyer) {
  const idx = squad.findIndex((p) => p.id === playerId);
  if (idx === -1) {
    coach.proposals = (coach.proposals || []).filter((x) => x.playerId !== playerId);
    await Storage.saveCoachInfo(coach);
    return null;
  }
  const [player] = squad.splice(idx, 1);
  const saleDate = coach.currentDate
    ? formatGameDateShort(coach.currentDate)
    : new Date().toLocaleDateString("pt-BR");
  recordFinanceTransaction(coach, {
    type: "revenue",
    category: "transfers",
    desc: `Venda de ${player.name} para ${buyer}`,
    amount: value,
    dateStr: saleDate,
  });
  coach.proposals = (coach.proposals || []).filter((x) => x.playerId !== playerId);
  await Storage.saveCoachInfo(coach);
  await Storage.appendInboxMessage({
    id: `transfer-sale-${playerId}-${Date.now()}`,
    type: "transfer",
    category: "market",
    icon: "banknote",
    color: "var(--accent)",
    title: `Venda Fechada: ${escapeHtml(player.name)}`,
    desc: `${escapeHtml(buyer)} concluiu a transferência por ${formatMoney(value)}.`,
    longDesc: `A negociação envolvendo <strong>${escapeHtml(player.name)}</strong> com o <strong>${escapeHtml(buyer)}</strong> foi concluída por <strong>${formatMoney(value)}</strong>.`,
    actionLabel: "VER FINANÇAS",
    actionView: "finance",
    savedDate: saleDate,
  });
  const { saveToLocal, ensureCaptain: ensureCap } = await import("../core/appCore.js");
  ensureCap();
  saveToLocal();
  return player;
}

export async function renderProposals(
  info,
  containerId = "proposalsList",
  badgeId = "proposalCountBadge",
  cardId = "transferProposalsCard",
) {
  const card = document.getElementById(cardId);
  const list = document.getElementById(containerId);
  const badge = document.getElementById(badgeId);
  if (!list) return;

  const proposals = info.proposals || [];
  if (proposals.length === 0) {
    if (card) card.style.display = "none";
    list.innerHTML = renderEmptyState("inbox", "Sem propostas pendentes.", "Propostas por atletas listados para venda aparecem aqui.");
    if (window.lucide) window.lucide.createIcons();
    return;
  }

  if (card) card.style.display = "block";
  if (badge)
    badge.innerText = `${proposals.length} Pendente${proposals.length > 1 ? "s" : ""}`;
  list.innerHTML = "";

  proposals.forEach((prop) => {
    const item = document.createElement("div");
    item.style.cssText =
      "background: #1a1a1a; border: 1px solid #333; padding: 15px; border-radius: 10px; display: flex; flex-direction: column; gap: 10px;";

    item.innerHTML = `
      <div style="display: flex; justify-content: space-between; align-items: center;">
        <span style="font-size: 0.65rem; color: var(--accent); font-weight: 800; text-transform: uppercase;">PROPOSTA: ${escapeHtml(prop.type)}</span>
        <span style="font-size: 0.6rem; color: #666;">${formatGameDate(prop.date)}</span>
      </div>
      <div>
        <div style="font-weight: bold; color: #fff; font-size: 1rem;">${escapeHtml(prop.playerName)}</div>
        <div style="font-size: 0.8rem; color: #888;">Interesse de: <b style="color: #fff;">${escapeHtml(prop.from)}</b></div>
      </div>
      <div style="font-size: 1.1rem; font-weight: 900; color: var(--accent); margin: 5px 0;">${formatMoney(prop.value)}</div>
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
        <button class="accept-prop-btn btn-primary" style="padding: 8px; font-size: 0.7rem; margin:0;" data-id="${prop.id}">ACEITAR</button>
        <button class="reject-prop-btn btn-secondary" style="padding: 8px; font-size: 0.7rem; margin:0; background: #222; border: 1px solid #444; color: #888;" data-id="${prop.id}">RECUSAR</button>
      </div>
    `;
    list.appendChild(item);
  });

  // Eventos
  list.querySelectorAll(".accept-prop-btn").forEach((btn) => {
    btn.onclick = async () => {
      const id = parseInt(btn.dataset.id);
      const prop = proposals.find((x) => x.id === id);
      const coach = await Storage.getCoachInfo();

      const confirm = await showCustomModal(
        `Deseja aceitar a proposta de <b>${formatMoney(prop.value)}</b> de <b>${escapeHtml(prop.from)}</b> por <b>${escapeHtml(prop.playerName)}</b>?`,
        "confirm",
        "btn-primary",
      );
      if (confirm) {
        const sold = await completePlayerSale(coach, prop.playerId, prop.value, prop.from);
        renderApp();
        updateDashboardCoach(coach);
        showCustomModal(
          sold
            ? `Transferência concretizada! ${formatMoney(prop.value)} adicionados ao orçamento.`
            : "Este jogador não está mais no elenco. A proposta foi descartada.",
          "alert",
          "btn-primary",
        );
      }
    };
  });

  list.querySelectorAll(".reject-prop-btn").forEach((btn) => {
    btn.onclick = async () => {
      const id = parseInt(btn.dataset.id);
      const coach = await Storage.getCoachInfo();
      coach.proposals = (coach.proposals || []).filter((x) => x.id !== id);
      await Storage.saveCoachInfo(coach);
      renderApp();
      updateDashboardCoach(coach);
    };
  });

  if (window.lucide) window.lucide.createIcons();
}

let _lastPlayerDetailId = null;

export async function renderPlayerDetail(playerId) {
  const container = document.getElementById("playerDetailView");
  if (!container) return;

  const p = squad.find((x) => x && x.id === playerId);
  if (!p) return;

  const samePlayerDetail = _lastPlayerDetailId === p.id;
  const prevDetailGrid = samePlayerDetail
    ? container.querySelector?.(".player-detail-grid")
    : null;
  const prevDetailGridScroll = prevDetailGrid?.scrollTop || 0;
  _lastPlayerDetailId = p.id;

  const isGK = isGoalkeeper(p);
  const pRating = getEffectiveOvr(p);
  const rColor = getRatingColor(pRating);
  const formNum = Number(p.form) || 0;
  const formDeltaStr = formNum !== 0 ? `${formNum > 0 ? "+" : ""}${(formNum * 1.5).toFixed(1).replace(".", ",")}` : "";
  const formBadgeHtml =
    formNum !== 0
      ? `<span style="background: rgba(255,255,255,0.06); border: 1px solid #333; color: #bbb; padding: 4px 8px; border-radius: 4px; font-size: 0.75rem; font-weight: 700; display: inline-flex; align-items: center; gap: 5px;">${getFormHTML(p.form)} Base ${Math.round(p.baseOvr ?? pRating)} (${formDeltaStr})</span>`
      : `<span style="display: inline-flex; align-items: center;">${getFormHTML(p.form)}</span>`;
  const mainPos = p.aptitude?.[0] || "CA";
  const styleText = formatPlayerPlaystylesPt(p, "--");
  const natDisplay = formatNationalityPt(p.nationality || "Brasil");
  const academyPotential = formatAcademyPotential(p);
  // Temporada: compStats zera na virada; p.redCards/seasonYellowCards não, então somamos por competição.
  const seasonSum = (field) => Object.values(p.compStats || {}).reduce((s, cs) => s + (Number(cs?.[field]) || 0), 0);
  const COMP_LABEL = { league: "Liga", cup: "Copa", continental: "Continental", friendly: "Amistosos" };
  const compRows = Object.entries(p.compStats || {}).filter(([, cs]) => (Number(cs?.matches) || 0) > 0);
  const recentRatings = (p.ratingHistory || []).slice(-5);
  const secondaryPos = (p.aptitude || []).slice(1);
  const availability =
    p.matchStatus === "injury"
      ? `<span style="color: var(--danger);">Lesionado · fora por ${Number(p.injuryGames) || 1} jogo(s)</span>`
      : p.matchStatus === "red"
        ? `<span style="color: var(--danger);">Suspenso · ${Number(p.suspensionGames) || 1} jogo(s)</span>`
        : `<span style="color: var(--accent);">Disponível</span>`;
  const statTile = (value, label, color = "#fff") => `
               <div style="text-align: center; background: rgba(255,255,255,0.02); padding: 14px 6px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.03);">
                 <div style="color: ${color}; font-size: 1.5rem; font-weight: 900;">${value}</div>
                 <div style="color: #8a8a8a; font-size: 0.62rem; text-transform: uppercase; margin-top: 5px;">${label}</div>
               </div>`;
  const detailLabel = (text) => `<label style="color: #8a8a8a; font-size: 0.6rem; text-transform: uppercase; display: block; margin-bottom: 6px;">${text}</label>`;

  container.innerHTML = `
    <div style="height: 100%; display: flex; flex-direction: column; background: #080808; border-radius: 15px; overflow: hidden; border: 1px solid var(--border);">
      
      <!-- Top Bar: Nome e Botão Voltar -->
      <div style="padding: 25px 40px; background: linear-gradient(90deg, #111 0%, #080808 100%); display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #222;">
        <div style="display: flex; align-items: center; gap: 20px; min-width: 0; flex: 1;">
          <div style="background: ${rColor}; color: #000; width: 60px; height: 60px; border-radius: 12px; display: flex; align-items: center; justify-content: center; font-size: 1.8rem; font-weight: 900; box-shadow: 0 0 20px color-mix(in srgb, ${rColor} 28%, transparent); flex-shrink: 0;">
            ${formatOvr(pRating)}
          </div>
          <div style="overflow: hidden; min-width: 0;">
            <h1 style="margin: 0; color: #fff; font-size: 2rem; font-weight: 900; letter-spacing: -1px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(p.name.toUpperCase())}</h1>
              <div style="display: flex; align-items: center; gap: 10px; margin-top: 5px;">
              ${renderPosPill(mainPos)}
              ${formBadgeHtml}
              <span style="color: #666; font-size: 0.85rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(natDisplay)} | ${p.age || 25} Anos | Camisa ${p.number || 99}</span>
            </div>
          </div>
        </div>
        ${backButtonHtml(getBackTarget("dashboard"), { id: "playerDetailBackBtn", className: "player-detail-back", onclick: "window.goBackView('dashboard')", style: "background: #222; border: 1px solid #333; color: #fff; min-width: 120px; height: 45px; padding: 0 16px; border-radius: 8px; cursor: pointer; flex-shrink: 0; margin-left: 20px;" })}
      </div>

      <!-- Main Content: Três Colunas Reorganizadas -->
      <div class="player-detail-grid">
        
        <!-- Coluna 1: Perfil e Radar -->
        <div style="display: flex; flex-direction: column; gap: 20px;">
          <div style="background: #111; border: 1px solid #222; border-radius: 15px; padding: 20px; display: flex; flex-direction: column; align-items: center;">
            <h4 style="color: #888; font-size: 0.7rem; text-transform: uppercase; letter-spacing: 2px; margin-bottom: 20px;">Perfil de Atributos</h4>
            <canvas id="detailRadarChart" width="260" height="260"></canvas>
            <div id="detailStatsNumbers" style="margin-top: 25px; width: 100%;"></div>
          </div>

          <div id="detailCondition" style="background: #111; border: 1px solid #222; border-radius: 15px; padding: 20px; display: flex; flex-direction: column; gap: 14px;">
            <h4 style="color: #888; font-size: 0.7rem; text-transform: uppercase; letter-spacing: 2px; margin: 0;">Posição e Condição</h4>
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
              <div>${detailLabel("Posição natural")}${renderPosPill(mainPos)}</div>
              <div>${detailLabel("Secundárias")}${secondaryPos.length ? secondaryPos.map((pos) => renderPosPill(pos)).join(" ") : `<span style="color: #666; font-size: 0.85rem;">Nenhuma</span>`}</div>
              <div>${detailLabel("Pé")}<span style="color: #fff; font-size: 0.85rem; font-weight: bold;">${escapeHtml(p.foot || "--")}</span></div>
              <div>${detailLabel("Situação")}<span style="font-size: 0.85rem; font-weight: bold;">${availability}</span></div>
            </div>
            <div>
              ${detailLabel(`Energia (${Math.floor(p.fitness ?? 100)}%)`)}
              ${renderStaminaBar(p.fitness ?? 100)}
            </div>
            <div>
              ${detailLabel("Amarelos acumulados (3 suspendem)")}
              <span style="color: ${(Number(p.yellowCards) || 0) >= 2 ? "var(--warning)" : "#fff"}; font-size: 0.85rem; font-weight: bold;">${Number(p.yellowCards) || 0}/3${(Number(p.yellowCards) || 0) >= 2 ? " · pendurado" : ""}</span>
            </div>
          </div>
        </div>

        <!-- Coluna 2: Habilidades e Temporada -->
        <div style="display: flex; flex-direction: column; gap: 20px;">
          <div style="background: #111; border: 1px solid #222; border-radius: 15px; padding: 25px;">
            <h4 style="color: #888; font-size: 0.7rem; text-transform: uppercase; letter-spacing: 2px; margin-bottom: 25px;">Análise de Habilidades</h4>
            <div id="detailAttributeBars" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 25px 40px;">
               <!-- Injetado via JS loop -->
            </div>
          </div>

          <div style="background: #111; border: 1px solid #222; border-radius: 15px; padding: 25px;">
             <h4 style="color: #888; font-size: 0.7rem; text-transform: uppercase; letter-spacing: 2px; margin-bottom: 20px;">Estatísticas na Temporada</h4>
             <div id="detailSeasonStats" style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px;">
               ${statTile(p.matchesPlayed || 0, "Jogos")}
               ${statTile(p.goals || 0, "Gols Marcados", "var(--accent)")}
               ${statTile(p.assists || 0, "Assistências", "#00aaff")}
               ${statTile(p.avgRating ? p.avgRating.toFixed(1).replace(".", ",") : "--", "Nota Média", "var(--warning)")}
               ${statTile(seasonSum("yellowCards"), "Amarelos", "var(--warning)")}
               ${statTile(seasonSum("redCards"), "Vermelhos", "var(--danger)")}
               ${isGK ? statTile(seasonSum("cleanSheets"), "Sem sofrer gol") : statTile(p.tackles || 0, "Desarmes")}
               ${statTile(p.lastMatchRating ? Number(p.lastMatchRating).toFixed(1).replace(".", ",") : "--", "Última nota")}
             </div>
             <div style="margin-top: 18px;">
               ${detailLabel("Forma recente (últimos 5 jogos)")}
               <div id="detailRecentForm" style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                 ${recentRatings.length ? recentRatings.map((r) => renderMatchNoteBadge(r)).join("") : `<span style="color: #666; font-size: 0.85rem;">Sem jogos nesta temporada</span>`}
                 <span style="margin-left: 6px;">${getFormHTML(p.form)}</span>
               </div>
             </div>
             ${
               compRows.length
                 ? `<table id="detailCompStats" style="width: 100%; margin-top: 18px; border-collapse: collapse; font-size: 0.8rem; color: #bbb;">
                 <thead><tr style="color: #8a8a8a; font-size: 0.62rem; text-transform: uppercase; text-align: right;"><th style="text-align: left; padding: 4px 0;">Competição</th><th>J</th><th>G</th><th>A</th><th>Nota</th><th>CA</th><th>CV</th></tr></thead>
                 <tbody>${compRows
                   .map(([key, cs]) => `<tr style="text-align: right; border-top: 1px solid #222;"><td style="text-align: left; padding: 5px 0; color: #fff;">${escapeHtml(COMP_LABEL[key] || key)}</td><td>${cs.matches}</td><td>${Number(cs.goals) || 0}</td><td>${Number(cs.assists) || 0}</td><td>${(cs.sumRatings / cs.matches).toFixed(1).replace(".", ",")}</td><td>${Number(cs.yellowCards) || 0}</td><td>${Number(cs.redCards) || 0}</td></tr>`)
                   .join("")}</tbody>
               </table>`
                 : ""
             }
          </div>
        </div>

        <!-- Coluna 3: Contrato e Gestão -->
        <div style="display: flex; flex-direction: column; gap: 20px;">
          <div style="background: #111; border: 1px solid #222; border-radius: 15px; padding: 25px;">
            <h4 style="color: #888; font-size: 0.7rem; text-transform: uppercase; letter-spacing: 2px; margin-bottom: 25px;">Contrato</h4>
            <div style="display: flex; flex-direction: column; gap: 20px;">
              <div>
                <label style="color: #8a8a8a; font-size: 0.65rem; text-transform: uppercase; display: block; margin-bottom: 5px;">Valor de Mercado</label>
                <div style="color: var(--accent); font-size: 1.6rem; font-weight: 900;">${formatMoney(getPlayerMarketValue(p))}</div>
              </div>
              <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px;">
                <div>
                  <label style="color: #8a8a8a; font-size: 0.6rem; text-transform: uppercase;">Mercado</label>
                  <div style="color: #fff; font-size: 0.85rem; font-weight: bold; margin-top: 2px;">${p.transferStatus === "transfer" ? "À VENDA" : p.transferStatus === "loan" ? "EMPRÉSTIMO" : "INTOCÁVEL"}</div>
                </div>
                <div>
                  <label style="color: #8a8a8a; font-size: 0.6rem; text-transform: uppercase;">Vínculo</label>
                  <div style="color: #fff; font-size: 0.85rem; font-weight: bold; margin-top: 2px;">${Math.floor((p.contractMonths ?? 24) / 12)}a ${(p.contractMonths ?? 24) % 12}m</div>
                </div>
              </div>
              <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px;">
                <div>
                  <label style="color: #8a8a8a; font-size: 0.6rem; text-transform: uppercase;">Estilo</label>
                  <div style="color: var(--warning); font-size: 0.85rem; font-weight: bold; margin-top: 2px;">${escapeHtml(styleText)}</div>
                </div>
                <div>
                  <label style="color: #8a8a8a; font-size: 0.6rem; text-transform: uppercase;">Salário</label>
                  <div style="color: #fff; font-size: 0.85rem; font-weight: bold; margin-top: 2px;">${formatMoney(getPlayerMonthlyWage(p))} /mês</div>
                </div>
              </div>
              ${academyPotential ? `<div style="color: #bbb; font-size: 0.85rem;">Potencial estimado (base) <strong style="color: #fff;">${academyPotential}</strong></div>` : ""}
              ${p.retiresAfterSeason ? `<div style="color: var(--warning); font-size: 0.85rem;">Aposentadoria anunciada</div>` : ""}
            </div>
          </div>

          <!-- Ações e Opções de Mercado -->
          <div style="background: #111; border: 1px solid #222; border-radius: 15px; padding: 25px;">
            <h4 style="color: #888; font-size: 0.7rem; text-transform: uppercase; letter-spacing: 2px; margin-bottom: 20px;">Gestão</h4>
            
            <div style="display: flex; flex-direction: column; gap: 15px;">
              ${
                p.captain
                  ? `<button id="detailSetCaptainBtn" disabled style="background: rgba(245, 158, 11, 0.16); border: 1px solid rgba(245, 158, 11, 0.5); color: #fbbf24; padding: 12px; border-radius: 10px; font-weight: 800; font-size: 0.8rem; cursor: default;"><span class="pc-captain" aria-hidden="true">C</span> ATUAL CAPITÃO DA EQUIPE</button>`
                  : p.status === "titular"
                    ? `<button id="detailSetCaptainBtn" style="background: rgba(245, 158, 11, 0.08); border: 1px solid rgba(245, 158, 11, 0.45); color: #fbbf24; padding: 12px; border-radius: 10px; font-weight: 800; font-size: 0.8rem; cursor: pointer;"><span class="pc-captain" aria-hidden="true">C</span> DEFINIR COMO CAPITÃO</button>`
                    : `<button id="detailSetCaptainBtn" disabled style="background: #161616; border: 1px solid #2b2b2b; color: #666; padding: 12px; border-radius: 10px; font-weight: 700; font-size: 0.76rem; cursor: not-allowed;">ESCALE COMO TITULAR PARA SER CAPITÃO</button>`
              }
              <button id="detailSellBtn" class="btn-primary" style="padding: 18px; font-weight: 900; font-size: 0.85rem; border-radius: 12px;">VENDER AGORA (80%)</button>
              
              <div>
                <select id="detailMarketStatusSelect" style="width: 100%; padding: 12px; background: #1a1a1a; border: 1px solid #333; color: #fff; border-radius: 10px; outline: none; font-size: 0.85rem;">
                  <option value="none" ${p.transferStatus === "none" ? "selected" : ""}>Status: Intocável</option>
                  <option value="transfer" ${p.transferStatus === "transfer" ? "selected" : ""}>Status: Listar Venda</option>
                  <option value="loan" ${p.transferStatus === "loan" ? "selected" : ""}>Status: Listar Empréstimo</option>
                </select>
              </div>
              ${
                canRenewContract(p)
                  ? `<button id="detailRenewBtn" class="btn-secondary" style="padding: 12px; border-radius: 10px; font-weight: 800; font-size: 0.75rem;">PROPOR RENOVAÇÃO (luvas ${formatMoney(getContractRenewalCost(p))})</button>`
                  : `<button id="detailRenewBtn" class="btn-secondary" disabled title="A renovação abre com ${CONTRACT_RENEWAL_WINDOW_MONTHS} meses ou menos de contrato." style="padding: 12px; border-radius: 10px; font-weight: 700; font-size: 0.72rem;">RENOVAÇÃO A PARTIR DE ${CONTRACT_RENEWAL_WINDOW_MONTHS} MESES</button>`
              }
              <button id="detailReleaseBtn" style="background: transparent; border: 1px solid var(--danger); color: var(--danger); padding: 12px; border-radius: 10px; font-weight: bold; cursor: pointer; font-size: 0.75rem; transition: background-color 0.2s ease;" onmouseover="this.style.background='rgba(255,0,0,0.05)'" onmouseout="this.style.background='transparent'">RESCINDIR CONTRATO</button>
            </div>
          </div>
        </div>

      </div>
    </div>
  `;

  // Radar
  drawRadar("detailRadarChart", p.stats, null, isGK);
  renderStatsNumbers(p.stats, null, isGK, "detailStatsNumbers");

  // Atributos em Barra
  const barsContainer = document.getElementById("detailAttributeBars");
  const statKeys = isGK
    ? [
        { key: "alc", label: "ALCANCE" },
        { key: "seg", label: "SEGURANÇA" },
        { key: "esp", label: "ESPALMADA" },
        { key: "ref", label: "REFLEXOS" },
        { key: "vel", label: "VELOCIDADE" },
        { key: "pos", label: "POSICION." },
        { key: "sta", label: "FÔLEGO" },
      ]
    : [
        { key: "vel", label: "VELOCIDADE" },
        { key: "fin", label: "FINALIZAÇÃO" },
        { key: "pas", label: "PASSE" },
        { key: "dri", label: "DRIBLE" },
        { key: "def", label: "DEFESA" },
        { key: "fis", label: "FÍSICO" },
        { key: "sta", label: "FÔLEGO" },
      ];

  statKeys.forEach((s) => {
    const val = p.stats[s.key] || 50;
    const barColor =
      val > 85
        ? "var(--accent)"
        : val > 75
          ? "#00aaff"
          : val > 60
            ? "var(--warning)"
            : "#ff4444";

    barsContainer.innerHTML += `
      <div>
        <div style="display: flex; justify-content: space-between; margin-bottom: 8px;">
          <span style="font-size: 0.7rem; color: #888; font-weight: 800; letter-spacing: 0.5px;">${s.label}</span>
          <span style="font-size: 0.85rem; color: #fff; font-weight: 900;">${val}</span>
        </div>
        <div style="width: 100%; height: 8px; background: #1a1a1a; border-radius: 4px; overflow: hidden; border: 1px solid rgba(255,255,255,0.03);">
          <div style="width: ${val}%; height: 100%; background: ${barColor}; border-radius: 4px; box-shadow: 0 0 12px color-mix(in srgb, ${barColor} 40%, transparent);"></div>
        </div>
      </div>
    `;
  });

  if (prevDetailGridScroll > 0) {
    const newDetailGrid = container.querySelector?.(".player-detail-grid");
    if (newDetailGrid) newDetailGrid.scrollTop = prevDetailGridScroll;
  }

  // Eventos de Gestão
  const { sellPlayer, releasePlayer, renewPlayerContract } =
    await import("../player/playerEditor.js");

  document.getElementById("detailSellBtn").onclick = () => sellPlayer(p.id);
  document.getElementById("detailReleaseBtn").onclick = () =>
    releasePlayer(p.id);
  document.getElementById("detailRenewBtn").onclick = () =>
    renewPlayerContract(p.id);
  const setCapBtn = document.getElementById("detailSetCaptainBtn");
  if (setCapBtn && !setCapBtn.disabled) {
    setCapBtn.onclick = async () => {
      const { saveToLocal } = await import("../core/appCore.js");
      squad.forEach((pl) => {
        if (pl) pl.captain = pl.id === p.id;
      });
      saveToLocal();
      renderPlayerDetail(p.id);
    };
  }

  document.getElementById("detailMarketStatusSelect").onchange = async (e) => {
    const { updatePlayerData } = await import("../core/appCore.js");
    updatePlayerData(p.id, { transferStatus: e.target.value });
    renderPlayerDetail(p.id);
  };

  if (window.lucide) window.lucide.createIcons();
}

export async function renderNegotiation(
  playerId,
  propId = null,
  isBuying = false,
  externalPlayerData = null,
) {
  const container = document.getElementById("negotiationView");
  if (!container) return;

  window.switchMainView("negotiation");
  container.innerHTML = `<div style="display: flex; align-items: center; justify-content: center; height: 100%; color: var(--accent);">Carregando central de negociações...</div>`;

  const coach = await Storage.getCoachInfo();
  let player = externalPlayerData;

  if (!player) {
    if (!isBuying) {
      player = squad.find((p) => p.id === playerId);
    }
  }

  if (!player) {
    container.innerHTML = `<div style="padding: 40px; text-align: center;"><p style="color: #666;">Jogador não encontrado.</p>${backButtonHtml("transfer", { className: "btn-primary", onclick: "switchMainView('transfer')", style: "margin-top: 20px;" })}</div>`;
    return;
  }

  const proposal = propId ? (coach.proposals || []).find((p) => p.id === propId) : null;
  const ovr = parseFloat(player.ovr || player.rating) || 75;
  // Muitos jogadores não têm marketValue salvo: sem isso o slider ia de €0 a €0
  const marketValue = getPlayerMarketValue(player);
  player.marketValue = marketValue;
  const initialValue = proposal ? proposal.value : marketValue;
  const sliderMin = Math.max(50000, Math.round(initialValue * 0.5));
  const sliderMax = Math.max(sliderMin + 50000, Math.round(initialValue * 2));

  container.innerHTML = `
    <div style="padding: 30px; max-width: 1400px; margin: 0 auto; min-height: 100%; display: flex; flex-direction: column; gap: 25px;">
      
      <!-- Header -->
      <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #222; padding-bottom: 20px;">
        <div style="display: flex; align-items: center; gap: 15px;">
          <div style="background: var(--accent); width: 45px; height: 45px; border-radius: 10px; display: flex; align-items: center; justify-content: center;">
            <i data-lucide="handshake" style="color: #000; width: 1.5rem; height: 1.5rem;"></i>
          </div>
          <div>
            <h1 style="color: #fff; margin: 0; font-size: 1.5rem; font-weight: 900;">CENTRAL DE <span style="color: var(--accent);">NEGOCIAÇÃO</span></h1>
            <p style="color: #666; font-size: 0.75rem; margin: 0;">${isBuying ? "Proposta de Aquisição" : "Proposta de Venda"}</p>
          </div>
        </div>
        <button onclick="switchMainView('${isBuying ? "transfer" : "inbox"}')" style="background: transparent; border: 1px solid #333; color: #888; padding: 10px 20px; border-radius: 8px; font-weight: 800; cursor: pointer; font-size: 0.75rem;">CANCELAR E SAIR</button>
      </div>

      <!-- Grid Principal -->
      <div class="negotiation-grid">
        
        <!-- Coluna 1: Perfil do Jogador -->
        <div style="display: flex; flex-direction: column; gap: 20px;">
          <div style="background: #111; border: 1px solid #222; border-radius: 15px; overflow: hidden;">
            <div style="background: ${getRatingColor(ovr)}; height: 100px; position: relative;">
               <div style="position: absolute; bottom: -20px; left: 20px; background: #000; padding: 10px; border-radius: 12px; border: 2px solid #222; font-size: 2rem; font-weight: 900; color: ${getRatingColor(ovr)};">${ovr.toFixed(0)}</div>
            </div>
            <div style="padding: 40px 20px 20px 20px;">
              <h2 style="color: #fff; margin: 0; font-size: 1.4rem;">${escapeHtml(player.name)}</h2>
              <div style="color: var(--accent); font-weight: 800; font-size: 0.8rem; margin-top: 5px; text-transform: uppercase;">${escapeHtml(player.aptitude ? player.aptitude[0] : "---")} | ${escapeHtml(formatNationalityPt(player.nationality || "---"))}</div>
              
              <div style="margin-top: 25px; display: flex; flex-direction: column; gap: 12px;">
                <div style="display: flex; justify-content: space-between; font-size: 0.8rem;">
                  <span style="color: #666;">Idade</span>
                  <span style="color: #fff; font-weight: bold;">${player.age || 25} anos</span>
                </div>
                <div style="display: flex; justify-content: space-between; font-size: 0.8rem;">
                  <span style="color: #666;">Valor de Mercado</span>
                  <span style="color: var(--accent); font-weight: bold;">${formatMoney(marketValue)}</span>
                </div>
                <div style="display: flex; justify-content: space-between; font-size: 0.8rem;">
                  <span style="color: #666;">Clube Atual</span>
                  <span style="color: #fff; font-weight: bold;">${isBuying ? normalizeTeamName(player.clubName) || "Externo" : normalizeTeamName(coach.teamName)}</span>
                </div>
              </div>
            </div>
          </div>

          <div style="background: #111; border: 1px solid #222; border-radius: 15px; padding: 20px;">
            <h3 style="color: #fff; font-size: 0.75rem; margin-bottom: 15px; text-transform: uppercase; letter-spacing: 1px; color: #8a8a8a;">Último Desempenho</h3>
            <div style="display: flex; gap: 8px;">
               ${(player.ratingHistory || []).map((r) => (r > 10 ? r / 10 : r)).map((r) => `<div style="background: ${getMatchNoteColor(r)}; color: #000; width: 35px; height: 35px; border-radius: 6px; display: flex; align-items: center; justify-content: center; font-weight: 900; font-size: 0.8rem;">${r.toFixed(1).replace(".", ",")}</div>`).join("")}
            </div>
          </div>
        </div>

        <!-- Coluna 2: Ambiente de Reunião -->
        <div style="background: #0a0a0a; border: 1px solid #222; border-radius: 15px; display: flex; flex-direction: column; position: relative; background-image: radial-gradient(circle at center, #111 0%, #000 100%);">
          <div style="flex: 1; display: flex; align-items: center; justify-content: center; flex-direction: column; gap: 20px; padding: 40px; text-align: center;">
             <div style="width: 120px; height: 120px; border: 2px solid var(--accent); border-radius: 50%; display: flex; align-items: center; justify-content: center; background: rgba(0,255,136,0.05); box-shadow: 0 0 30px rgba(0,255,136,0.1);">
                <i data-lucide="users" style="width: 3.5rem; height: 3.5rem; color: var(--accent);"></i>
             </div>
             <h3 style="color: #fff; font-size: 1.2rem; font-weight: 800;">Os diretores estão reunidos</h3>
             <p style="color: #8a8a8a; max-width: 400px; line-height: 1.6;">${isBuying ? `Aguardando sua proposta oficial para ser apresentada ao <strong>${escapeHtml(player.clubName || "clube detentor")}</strong>.` : `O <strong>${escapeHtml(proposal ? proposal.from : "clube interessado")}</strong> apresentou os termos abaixo para a liberação imediata do atleta.`}</p>
          </div>
          
          <div style="background: rgba(0,0,0,0.4); padding: 30px; border-top: 1px solid #222; text-align: center;">
            <div style="font-size: 0.7rem; color: #666; text-transform: uppercase; letter-spacing: 2px; margin-bottom: 5px;">PROPOSTA ATUAL</div>
            <div id="negValueDisplay" style="font-size: 2.8rem; font-weight: 900; color: #fff; letter-spacing: -1px;">${formatMoney(initialValue)}</div>
          </div>
        </div>

        <!-- Coluna 3: Painel de Decisão -->
        <div style="display: flex; flex-direction: column; gap: 20px;">
          
          <div style="background: #111; border: 1px solid #222; border-radius: 15px; padding: 25px; flex: 1;">
            <h3 style="color: #fff; font-size: 1rem; margin-bottom: 25px; font-weight: 900;">Ações da Diretoria</h3>
            
            <div style="margin-bottom: 30px;">
              <label style="display: block; font-size: 0.65rem; color: #666; margin-bottom: 15px; font-weight: 800; text-transform: uppercase;">Ajustar Valor (OFERTA)</label>
              <input type="range" id="negValueSlider" min="${sliderMin}" max="${sliderMax}" step="50000" value="${initialValue}" style="width: 100%; height: 6px; background: #222; border-radius: 5px; outline: none; cursor: pointer; accent-color: var(--accent);">
              <div style="display: flex; justify-content: space-between; margin-top: 10px; font-size: 0.65rem; color: #8a8a8a;">
                <span>Min: ${formatMoney(sliderMin)}</span>
                <span>Max: ${formatMoney(sliderMax)}</span>
              </div>
            </div>

            <div style="display: flex; flex-direction: column; gap: 12px;">
              ${
                !isBuying && proposal
                  ? `
                <button id="negAcceptBtn" class="btn-primary" style="padding: 15px; font-weight: 900; letter-spacing: 1px; font-size: 0.9rem;">ACEITAR PROPOSTA</button>
                <button id="negRejectBtn" class="btn-danger" style="padding: 12px; font-weight: 800; font-size: 0.8rem; opacity: 0.8;">RECUSAR E ENCERRAR</button>
              `
                  : `
                <button id="negSubmitBtn" class="btn-primary" style="padding: 15px; font-weight: 900; letter-spacing: 1px; font-size: 0.9rem;">ENVIAR OFERTA</button>
              `
              }
              ${
                !isBuying && proposal
                  ? `<button id="negCounterBtn" style="background: transparent; border: 1px solid #333; color: #fff; padding: 12px; border-radius: 8px; font-weight: bold; cursor: pointer; font-size: 0.8rem;">FAZER CONTRA-PROPOSTA</button>`
                  : ""
              }
            </div>
          </div>

          <div style="background: rgba(255,255,255,0.02); border: 1px solid #222; border-radius: 15px; padding: 20px;">
            <div style="display: flex; align-items: center; gap: 10px; color: #8a8a8a; font-size: 0.7rem;">
               <i data-lucide="info" style="width: 1rem; height: 1rem;"></i>
               <span>Saldo em caixa (limite da oferta): <strong style="color: var(--accent);">${formatMoney(coach.budget || 0)}</strong>${Number.isFinite(Number(coach.transferBudget)) ? ` · Verba recomendada pela diretoria: <strong style="color: #00aaff;">${formatMoney(coach.transferBudget)}</strong>` : ""}</span>
            </div>
          </div>

        </div>

      </div>
    </div>
  `;

  const slider = document.getElementById("negValueSlider");
  const valueDisplay = document.getElementById("negValueDisplay");
  if (slider && valueDisplay) {
    slider.oninput = () => {
      valueDisplay.innerText = formatMoney(parseInt(slider.value));
    };
  }

  const acceptBtn = document.getElementById("negAcceptBtn");
  if (acceptBtn) {
    acceptBtn.onclick = async () => {
      const confirm = await showCustomModal(
        `Confirmar venda de <strong>${escapeHtml(player.name)}</strong> para o <strong>${escapeHtml(proposal.from)}</strong> por <strong>${formatMoney(proposal.value)}</strong>?`,
        "confirm",
        "btn-primary",
      );
      if (confirm) {
        await completePlayerSale(coach, player.id, proposal.value, proposal.from);
        await showCustomModal(
          `Venda concluída! O saldo do clube agora é ${formatMoney(coach.budget)}`,
          "alert",
          "btn-primary",
        );
        window.switchMainView("dashboard");
      }
    };
  }

  const rejectBtn = document.getElementById("negRejectBtn");
  if (rejectBtn) {
    rejectBtn.onclick = async () => {
      coach.proposals = coach.proposals.filter((p) => p.id !== propId);
      await Storage.saveCoachInfo(coach);
      await showCustomModal(
        `Proposta recusada. Os negociadores do <strong>${escapeHtml(proposal.from)}</strong> deixaram a mesa.`,
        "alert",
        "btn-secondary",
      );
      window.switchMainView("inbox");
    };
  }

  // Contra-proposta (venda): antes o botão não fazia nada
  const counterBtn = document.getElementById("negCounterBtn");
  if (counterBtn && proposal) {
    counterBtn.onclick = async () => {
      const asked = parseInt(slider.value);
      if (asked <= proposal.value) {
        await showCustomModal(
          `Sua contra-proposta é menor ou igual à oferta atual de ${formatMoney(proposal.value)}. Use "Aceitar proposta" ou aumente o valor.`,
          "alert",
          "btn-warning",
        );
        return;
      }
      // Quanto mais acima da oferta (e do valor de mercado), menor a chance
      const ratio = asked / Math.max(proposal.value, marketValue * 0.9);
      const acceptChance = Math.max(0, Math.min(0.9, 1.6 - ratio));
      const walkAwayChance = Math.max(0.1, Math.min(0.8, ratio - 1));
      const roll = careerRNG("negotiation-counter", coach.currentDate, propId, asked, nextNegotiationAttempt(`c|${propId}|${asked}`)).next();
      if (roll < acceptChance) {
        proposal.value = asked;
        await Storage.saveCoachInfo(coach);
        await showCustomModal(
          `O <strong>${escapeHtml(proposal.from)}</strong> aceitou pagar <strong>${formatMoney(asked)}</strong>! Confirme a venda para concluir.`,
          "alert",
          "btn-primary",
        );
        renderNegotiation(player.id, propId, false);
      } else if (roll < acceptChance + walkAwayChance) {
        coach.proposals = (coach.proposals || []).filter((p) => p.id !== propId);
        await Storage.saveCoachInfo(coach);
        await showCustomModal(
          `O <strong>${escapeHtml(proposal.from)}</strong> achou o valor alto demais e encerrou as negociações.`,
          "alert",
          "btn-danger",
        );
        window.switchMainView("inbox");
      } else {
        await showCustomModal(
          `O <strong>${escapeHtml(proposal.from)}</strong> recusou ${formatMoney(asked)}, mas mantém a oferta de ${formatMoney(proposal.value)}.`,
          "alert",
          "btn-warning",
        );
      }
    };
  }

  const submitBtn = document.getElementById("negSubmitBtn");
  if (submitBtn) {
    submitBtn.onclick = async () => {
      const offerValue = parseInt(slider.value);
      if (offerValue > coach.budget) {
        await showCustomModal(
          "Saldo insuficiente para realizar esta oferta.",
          "alert",
          "btn-danger",
        );
        return;
      }
      const confirm = await showCustomModal(
        `Deseja enviar oferta de <strong>${formatMoney(offerValue)}</strong> para contratar <strong>${escapeHtml(player.name)}</strong>?`,
        "confirm",
        "btn-primary",
      );
      if (confirm) {
        const signedKey = player.clubFile ? `${player.clubFile}#${player.id}` : null;
        if (signedKey && (coach.signedPlayers || []).includes(signedKey)) {
          await showCustomModal(
            `${escapeHtml(player.name)} já foi contratado pelo seu clube.`,
            "alert",
            "btn-warning",
          );
          return;
        }
        if (!isTransferWindowOpen(coach.currentDate, coach.calendarType || "eu")) {
          await showCustomModal(
            `<strong>Janela de Transferências Fechada!</strong><br><br>As negociações só são permitidas em ${getTransferWindowMonthsLabel(coach.calendarType || "eu")}.`,
            "alert",
            "btn-danger",
          );
          return;
        }
        const successChance =
          offerValue >= marketValue ? 0.9 : (offerValue / marketValue) * 0.8;
        if (careerRNG("negotiation-buy", coach.currentDate, player.id, offerValue, nextNegotiationAttempt(`b|${player.id}|${offerValue}`)).next() < successChance) {
          const buyDate = coach.currentDate
            ? formatGameDateShort(coach.currentDate)
            : new Date().toLocaleDateString("pt-BR");
          recordFinanceTransaction(coach, {
            type: "expense",
            category: "transfers",
            desc: `Contratação de ${player.name} (${player.clubName || "Livre"})`,
            amount: offerValue,
            dateStr: buyDate,
          });
          if (signedKey) {
            if (!coach.signedPlayers) coach.signedPlayers = [];
            coach.signedPlayers.push(signedKey);
          }
          await Storage.saveCoachInfo(coach);
          await Storage.appendInboxMessage({
            id: `transfer-buy-${player.id}-${Date.now()}`,
            type: "transfer",
            category: "market",
            icon: "user-plus",
            color: "#00aaff",
            title: `Reforço Anunciado: ${escapeHtml(player.name)}`,
            desc: `Contratado por ${formatMoney(offerValue)} junto ao ${escapeHtml(player.clubName || "clube anterior")}.`,
            longDesc: `O atleta <strong>${escapeHtml(player.name)}</strong> assinou contrato e já integra o elenco após acerto de <strong>${formatMoney(offerValue)}</strong>.`,
            actionLabel: "VER NA PRANCHETA",
            actionView: "pitch",
            savedDate: buyDate,
          });
          const newId =
            squad.length > 0 ? Math.max(...squad.map((x) => x.id)) + 1 : 1;
          // Limpa campos auxiliares da busca e dados do clube anterior
          const {
            computedOvr,
            computedMarketValue,
            clubFile,
            ...cleanPlayer
          } = player;
          const newPlayer = {
            ...cleanPlayer,
            id: newId,
            group: groupForNewSigning(squad),
            status: "reserva",
            matchStatus: "normal",
            captain: false,
            fitness: 100,
            form: 0,
            transferStatus: "none",
            marketValue,
            contractMonths: 36,
            number: (() => {
              const used = new Set(squad.map((x) => x.number));
              if (player.number && !used.has(player.number)) return player.number;
              for (let n = 2; n < 100; n++) if (!used.has(n)) return n;
              return 99;
            })(),
          };
          squad.push(newPlayer);
          const { saveToLocal } = await import("../core/appCore.js");
          await saveToLocal();
          if (signedKey) {
            const tm = await import("../core/transferMarket.js");
            tm.removeSignedPlayerFromResults(player.clubFile, player.id);
          }
          await showCustomModal(
            `<strong>OFERTA ACEITA!</strong><br><br>${escapeHtml(player.name)} já está integrado ao seu elenco.`,
            "alert",
            "btn-primary",
          );
          window.switchMainView("transfer");
        } else {
          await showCustomModal(
            `<strong>PROPOSTA REJEITADA!</strong><br><br>O <strong>${escapeHtml(player.clubName || "clube")}</strong> considerou a oferta muito baixa para liberar o atleta.`,
            "alert",
            "btn-danger",
          );
        }
      }
    };
  }

  if (window.lucide) window.lucide.createIcons();
}

let trainingSlots = [
  { playerId: null, focus: "Fisico" },
  { playerId: null, focus: "Fisico" },
  { playerId: null, focus: "Fisico" },
];
let _trainingRosterFilter = "all";

export function resetTrainingSlots() {
  trainingSlots = [
    { playerId: null, focus: "Fisico" },
    { playerId: null, focus: "Fisico" },
    { playerId: null, focus: "Fisico" },
  ];
  _trainingRosterFilter = "all";
}

export async function renderTraining() {
  const {
    TEAM_TRAINING_PLANS,
    STAT_LABELS,
    getEvolutionPotential,
    getEvolutionSpeedMultiplier,
    getTargetStatsForFocus,
    getAdjacentTrainablePositions,
    runWeeklyTraining,
    applyTeamTrainingPlan,
    suggestBestTrainingSlots,
  } = await import("../core/training.js");
  const coach = await Storage.getCoachInfo();

  if (!coach) return;

  const validSquad = squad.filter(Boolean);

  // Restaura slots persistidos no coach caso os locais ainda estejam vazios
  if (
    trainingSlots.every((s) => !s.playerId) &&
    Array.isArray(coach.savedTrainingSlots)
  ) {
    for (let i = 0; i < 3; i++) {
      const saved = coach.savedTrainingSlots[i];
      if (saved?.playerId) {
        trainingSlots[i] = {
          playerId: String(saved.playerId),
          focus: saved.focus || "Fisico",
        };
      }
    }
  }

  // Limpa atletas que saíram do elenco ou estão lesionados
  trainingSlots.forEach((s) => {
    if (!s.playerId) return;
    const p = validSquad.find((pl) => String(pl.id) === String(s.playerId));
    if (!p || p.matchStatus === "injury") {
      s.playerId = null;
    }
  });

  const persistSlots = async () => {
    const latest = (await Storage.getCoachInfo()) || coach;
    latest.savedTrainingSlots = trainingSlots.map((s) => ({
      playerId: s.playerId ? String(s.playerId) : null,
      focus: s.focus || "Fisico",
    }));
    await Storage.saveCoachInfo(latest);
  };

  // Status semanal
  const badge = document.getElementById("trainingStatusBadge");
  const runBtn = document.getElementById("runTrainingBtn");
  const trainingUsed = coach.trainingUsed || false;
  const activePlanKey =
    TEAM_TRAINING_PLANS[coach.teamTrainingPlan]?.key || "equilibrado";

  if (badge) {
    if (trainingUsed) {
      badge.innerText = "Treino Concluído";
      badge.style.background = "rgba(255, 68, 68, 0.15)";
      badge.style.color = "#ff4444";
      badge.style.borderColor = "rgba(255, 68, 68, 0.3)";
    } else {
      badge.innerText = "Sessão Disponível";
      badge.style.background = "rgba(245, 158, 11, 0.15)";
      badge.style.color = "#f59e0b";
      badge.style.borderColor = "rgba(245, 158, 11, 0.3)";
    }
  }

  if (runBtn) {
    runBtn.disabled = trainingUsed;
    runBtn.style.opacity = trainingUsed ? "0.5" : "1";
    runBtn.style.cursor = trainingUsed ? "not-allowed" : "pointer";
  }

  // Barra de Plano Coletivo + Auto-Escalar
  const planBarEl = document.getElementById("trainingTeamPlanBar");
  if (planBarEl) {
    const plansHtml = Object.values(TEAM_TRAINING_PLANS)
      .map((pl) => {
        const active = pl.key === activePlanKey;
        return `
          <button type="button" class="team-plan-btn" data-plan="${pl.key}" title="${escapeHtml(pl.desc)}"
            style="padding:7px 12px;border-radius:10px;border:1px solid ${active ? "#f59e0b" : "#2b2b2b"};background:${active ? "rgba(245,158,11,0.16)" : "#161616"};color:${active ? "#fbbf24" : "#bbb"};font-size:0.75rem;font-weight:800;cursor:${trainingUsed ? "not-allowed" : "pointer"};width:auto;margin:0;" ${trainingUsed ? "disabled" : ""}>
            ${escapeHtml(pl.label)}
          </button>
        `;
      })
      .join("");
    const activePlanObj = TEAM_TRAINING_PLANS[activePlanKey];
    planBarEl.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:6px;flex:1;min-width:260px;">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <span style="font-size:0.72rem;font-weight:900;color:#888;text-transform:uppercase;letter-spacing:0.6px;">Plano Coletivo:</span>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">${plansHtml}</div>
        </div>
        <div style="font-size:0.74rem;color:#9ca3af;">${escapeHtml(activePlanObj.desc)}</div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button id="autoFillTrainingBtn" type="button" class="btn-secondary" style="padding:8px 14px;font-size:0.76rem;font-weight:800;width:auto;margin:0;border-color:rgba(0,255,136,0.35);color:var(--accent);" ${trainingUsed ? "disabled" : ""}>
          <i data-lucide="sparkles" class="btn-inline-icon" aria-hidden="true"></i> Auto-Escalar Melhores
        </button>
        <button id="clearTrainingSlotsBtn" type="button" class="btn-secondary" style="padding:8px 12px;font-size:0.76rem;font-weight:700;width:auto;margin:0;" ${trainingUsed ? "disabled" : ""}>
          Limpar
        </button>
      </div>
    `;
  }

  // Renderizar Slots
  for (let i = 0; i < 3; i++) {
    const slotEl = document.getElementById(`tSlot${i + 1}`);
    if (!slotEl) continue;

    const slot = trainingSlots[i];
    const player = slot.playerId
      ? validSquad.find((p) => String(p.id) === String(slot.playerId))
      : null;

    if (!player) {
      let selectOptions = `<option value="">-- Selecionar Jogador --</option>`;
      [...validSquad]
        .filter((p) => p.matchStatus !== "injury")
        .sort((a, b) => a.name.localeCompare(b.name))
        .forEach((p) => {
          const isSelectedElsewhere = trainingSlots.some(
            (s, idx) => idx !== i && String(s.playerId) === String(p.id),
          );
          if (!isSelectedElsewhere) {
            const pOvr = Math.round(p.ovr ?? p.rating ?? 75);
            selectOptions += `<option value="${p.id}">${escapeHtml(p.name)} (${escapeHtml(p.aptitude?.[0] || "?")} • OVR ${pOvr} • ${p.age || 25}a)</option>`;
          }
        });

      slotEl.innerHTML = `
        <div style="font-weight: 800; color: #8a8a8a; font-size: 0.8rem; text-transform: uppercase; letter-spacing: 1px;">Slot 0${i + 1}</div>
        <div style="margin: auto 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; color: #8a8a8a;">
          <i data-lucide="user-plus" style="width: 2.5rem; height: 2.5rem; color: #333;"></i>
          <span style="font-size: 0.85rem; font-weight: 600;">Nenhum jogador escalado</span>
        </div>
        <select data-slot="${i}" class="slot-player-select" style="width: 100%; padding: 10px; background: #1a1a1a; border: 1px solid #333; color: #fff; border-radius: 8px; font-size: 0.85rem; outline: none; cursor: pointer;" ${trainingUsed ? "disabled" : ""}>
          ${selectOptions}
        </select>
      `;
    } else {
      const isGK = isGoalkeeper(player);
      const potential = getEvolutionPotential(player.age);
      const potentialColor =
        potential === "Jovem Promessa"
          ? "#f59e0b"
          : potential === "Auge Técnico"
            ? "#00ff88"
            : potential === "Experiente"
              ? "#00aaff"
              : "#888";

      const maxMatches = Math.max(...validSquad.map((p) => p.matchesPlayed || 0), 1);
      const rhythm = Math.round(
        ((player.matchesPlayed || 0) / maxMatches) * 100,
      );
      const playerOvr = Math.round(player.ovr ?? player.rating ?? 75);
      const speedMult = getEvolutionSpeedMultiplier(player, validSquad);
      const fitVal = Math.floor(player.fitness ?? 100);
      const adjPositions = getAdjacentTrainablePositions(player);

      const posLearnOptions = adjPositions
        .map(
          (pos) =>
            `<option value="pos:${pos}" ${slot.focus === `pos:${pos}` ? "selected" : ""}>➕ Aprender Posição: ${pos} (${Math.min(99, Number(player.posTrainXp?.[pos] || 0))}%)</option>`,
        )
        .join("");

      let xpHtml = "";
      if (String(slot.focus).toLowerCase().startsWith("pos:")) {
        const targetPos = String(slot.focus).slice(4).toUpperCase();
        const posXp = Math.min(100, Number(player.posTrainXp?.[targetPos] || 0));
        xpHtml = `
          <div style="margin-top:4px;background:#0d0d0d;border:1px solid #222;border-radius:8px;padding:7px 9px;text-align:left;">
            <div style="display:flex;justify-content:space-between;font-size:0.68rem;color:#aaa;margin-bottom:4px;">
              <span>Adaptação <strong>${escapeHtml(targetPos)}</strong></span>
              <strong style="color:#38bdf8;">${posXp}%</strong>
            </div>
            <div style="height:5px;background:#1f1f1f;border-radius:999px;overflow:hidden;">
              <div style="width:${posXp}%;height:100%;background:#38bdf8;"></div>
            </div>
          </div>
        `;
      } else {
        const tAttrs = getTargetStatsForFocus(player, slot.focus);
        const bars = tAttrs
          .map((attr) => {
            const curXp = Math.min(99, Number(player.trainingXp?.[attr] || 0));
            const curStat = player.stats?.[attr] ?? 70;
            return `
              <div style="display:flex;align-items:center;gap:6px;font-size:0.66rem;">
                <span style="width:62px;text-align:left;color:#999;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(STAT_LABELS[attr] || attr)} (${curStat})</span>
                <div style="flex:1;height:4px;background:#1f1f1f;border-radius:999px;overflow:hidden;">
                  <div style="width:${curXp}%;height:100%;background:var(--accent);"></div>
                </div>
                <span style="width:28px;text-align:right;color:#777;">${curXp}%</span>
              </div>
            `;
          })
          .join("");
        xpHtml = `<div style="display:flex;flex-direction:column;gap:4px;background:#0d0d0d;border:1px solid #222;border-radius:8px;padding:7px 9px;">${bars}</div>`;
      }

      slotEl.innerHTML = `
        <button data-slot="${i}" class="slot-remove-btn" style="display: ${trainingUsed ? "none" : "block"}; position: absolute; top: 12px; right: 15px; background: transparent; border: none; color: #ff4444; font-size: 1.3rem; cursor: pointer; font-weight: bold; opacity: 0.7; transition: opacity 0.2s;" onmouseover="this.style.opacity=1" onmouseout="this.style.opacity=0.7" ${trainingUsed ? "disabled" : ""}>&times;</button>
        <div style="font-weight: 800; color: var(--accent); font-size: 0.8rem; text-transform: uppercase; letter-spacing: 1px;">Slot 0${i + 1}</div>
        
        <div style="text-align: center; display: flex; flex-direction: column; gap: 4px; margin: 4px 0;">
          <strong style="color: #fff; font-size: 1.08rem; word-break: break-word;">${escapeHtml(player.name)}</strong>
          <div style="display:flex;justify-content:center;align-items:center;gap:6px;font-size:0.74rem;color:#aaa;font-weight:700;">
            <span>${escapeHtml((player.aptitude || ["?"]).slice(0, 3).join("/"))}</span>
            ${renderOvrBadge(playerOvr, 0)}
            <span>${player.age} anos</span>
          </div>
          <div style="padding:0 12px;">${renderStaminaBar(fitVal, true)}</div>
        </div>

        <div style="display: flex; flex-direction: column; gap: 6px; background: rgba(255,255,255,0.01); padding: 9px; border-radius: 10px; border: 1px solid #222;">
          <div style="display: flex; justify-content: space-between; font-size: 0.72rem;">
            <span style="color: #666;">Desenvolvimento:</span>
            <strong style="color: ${potentialColor};">${potential} (x${speedMult.toFixed(2).replace(".", ",")})</strong>
          </div>
          <div style="display: flex; justify-content: space-between; font-size: 0.72rem;">
            <span style="color: #666;">Ritmo de Jogo:</span>
            <strong style="color: #fff;">${player.matchesPlayed || 0} jogos (${rhythm}%)</strong>
          </div>
          <div style="display: flex; justify-content: space-between; font-size: 0.72rem;">
            <span style="color: #666;">Nota Média:</span>
            <strong style="color: ${player.matchesPlayed ? getMatchNoteColor(player.avgRating || 6.0) : "#666"};">${player.matchesPlayed ? (player.avgRating || 6.0).toFixed(1).replace(".", ",") : "--"}</strong>
          </div>
        </div>

        ${xpHtml}

        <div style="display: flex; flex-direction: column; gap: 5px; text-align: left; margin-top: auto;">
          <label style="font-size: 0.68rem; color: #8a8a8a; font-weight: 800; text-transform: uppercase;">Foco do Treinamento</label>
          <select data-slot="${i}" class="slot-focus-select" style="width: 100%; padding: 8px 10px; background: #1a1a1a; border: 1px solid #333; color: #fff; border-radius: 8px; font-size: 0.82rem; outline: none; cursor: pointer;" ${trainingUsed ? "disabled" : ""}>
            <option value="Fisico" ${slot.focus === "Fisico" ? "selected" : ""}>🏃 Físico (Sta, ${isGK ? "Vel, Alc" : "Fis, Vel"})</option>
            ${
              isGK
                ? `
              <option value="Goleiro" ${slot.focus === "Goleiro" ? "selected" : ""}>🧤 Goleiro (Ref, Pos, Alc, Seg, Esp)</option>
            `
                : `
              <option value="Ataque" ${slot.focus === "Ataque" ? "selected" : ""}>⚡ Ataque (Vel, Fin, Dri)</option>
              <option value="Finalizacao" ${slot.focus === "Finalizacao" ? "selected" : ""}>🎯 Finalização (Fin, Dri)</option>
              <option value="Meio" ${slot.focus === "Meio" ? "selected" : ""}>🧠 Meio-Campo (Pas, Dri, Fis)</option>
              <option value="Armacao" ${slot.focus === "Armacao" ? "selected" : ""}>🎭 Armação (Pas, Dri)</option>
              <option value="Defesa" ${slot.focus === "Defesa" ? "selected" : ""}>🛡️ Defesa (Def, Fis, Sta)</option>
              <option value="Marcacao" ${slot.focus === "Marcacao" ? "selected" : ""}>🚧 Marcação (Def, Fis)</option>
              <option value="Velocidade" ${slot.focus === "Velocidade" ? "selected" : ""}>💨 Velocidade (Vel, Sta)</option>
              ${posLearnOptions}
            `
            }
          </select>
        </div>
      `;
    }
  }

  // Filtros da tabela de treino
  const filtersEl = document.getElementById("trainingRosterFilters");
  if (filtersEl) {
    const opts = [
      { key: "all", label: "Todos" },
      { key: "youth", label: "Jovens (≤21)" },
      { key: "starters", label: "Titulares" },
      { key: "reserves", label: "Reservas" },
    ];
    filtersEl.innerHTML = opts
      .map((o) => {
        const active = _trainingRosterFilter === o.key;
        return `<button type="button" class="train-filter-btn" data-filter="${o.key}" style="padding:5px 11px;border-radius:999px;border:1px solid ${active ? "var(--accent)" : "#2b2b2b"};background:${active ? "rgba(0,255,136,0.12)" : "#171717"};color:${active ? "var(--accent)" : "#aaa"};font-size:0.72rem;font-weight:800;cursor:pointer;width:auto;margin:0;">${o.label}</button>`;
      })
      .join("");
    filtersEl.querySelectorAll(".train-filter-btn").forEach((btn) => {
      btn.onclick = () => {
        _trainingRosterFilter = btn.dataset.filter || "all";
        renderTraining();
      };
    });
  }

  // Renderizar Tabela
  const tbody = document.getElementById("trainingRosterBody");
  if (tbody) {
    tbody.innerHTML = "";

    let sortedSquad = [...validSquad].sort(
      (a, b) => (b.ovr ?? b.rating ?? 0) - (a.ovr ?? a.rating ?? 0),
    );
    if (_trainingRosterFilter === "youth") {
      sortedSquad = sortedSquad.filter((p) => (parseInt(p.age, 10) || 25) <= 21);
    } else if (_trainingRosterFilter === "starters") {
      sortedSquad = sortedSquad.filter((p) => p.status === "titular");
    } else if (_trainingRosterFilter === "reserves") {
      sortedSquad = sortedSquad.filter((p) => p.status !== "titular");
    }

    const maxMatches = Math.max(...validSquad.map((p) => p.matchesPlayed || 0), 1);

    sortedSquad.forEach((player) => {
      const potential = getEvolutionPotential(player.age);
      const potentialColor =
        potential === "Jovem Promessa"
          ? "var(--warning)"
          : potential === "Auge Técnico"
            ? "var(--rating-high)"
            : potential === "Experiente"
              ? "#00aaff"
              : "#888";

      const rhythm = Math.round(
        ((player.matchesPlayed || 0) / maxMatches) * 100,
      );
      const avg = player.avgRating || 6.0;
      const pOvr = Number(player.ovr ?? player.rating) || 75;
      const fitLevel = Math.floor(player.fitness ?? 100);
      const isInjured = player.matchStatus === "injury";

      const slotIndex = trainingSlots.findIndex(
        (s) => String(s.playerId) === String(player.id),
      );

      let actionBtn = "";
      if (isInjured) {
        actionBtn = `
          <span style="background: rgba(255, 68, 68, 0.14); color: #ff6666; border: 1px solid rgba(255, 68, 68, 0.3); padding: 4px 8px; border-radius: 8px; font-size: 0.68rem; font-weight: bold;">
            DM (Lesão)
          </span>
        `;
      } else if (slotIndex !== -1) {
        actionBtn = `
          <span style="background: rgba(0, 255, 136, 0.1); color: var(--accent); border: 1px solid rgba(0, 255, 136, 0.3); padding: 5px 10px; border-radius: 8px; font-size: 0.7rem; font-weight: bold; text-transform: uppercase;">
            Slot 0${slotIndex + 1}
          </span>
        `;
      } else if (trainingUsed) {
        actionBtn = `
          <button class="btn-secondary" style="padding: 5px 10px; font-size: 0.7rem; cursor: not-allowed; opacity: 0.4; margin: 0; width: auto;" disabled>
            Treinar
          </button>
        `;
      } else {
        actionBtn = `
          <button class="btn-primary quick-train-btn" data-player-id="${player.id}" style="padding: 5px 10px; font-size: 0.7rem; margin: 0; width: auto; background: var(--accent); color: #000;">
            Treinar
          </button>
        `;
      }

      const tr = document.createElement("tr");
      tr.style.cssText =
        "border-bottom: 1px solid #222; transition: background 0.2s;";
      tr.onmouseover = () => (tr.style.background = "rgba(255,255,255,0.01)");
      tr.onmouseout = () => (tr.style.background = "transparent");

      tr.innerHTML = `
        <td style="text-align: left; padding: 12px; font-weight: bold; color: #fff;">${escapeHtml(player.name)}</td>
        <td><span style="font-weight: 800; color: #aaa;">${escapeHtml((player.aptitude || ["?"]).slice(0, 2).join("/"))}</span></td>
        <td>${player.age} anos</td>
        <td><strong style="color: ${getRatingColor(pOvr)}; font-size: 1rem;">${Math.round(pOvr)}</strong></td>
        <td style="min-width: 85px;">${renderStaminaBar(fitLevel, true)}</td>
        <td>${player.matchesPlayed || 0} jogos <span style="font-size: 0.7rem; color: #666; margin-left: 4px;">(${rhythm}%)</span></td>
        <td><strong style="color: ${player.matchesPlayed ? getMatchNoteColor(avg) : "#666"};">${player.matchesPlayed ? avg.toFixed(1).replace(".", ",") : "--"}</strong></td>
        <td><span style="color: ${potentialColor}; font-weight: bold; font-size: 0.75rem;">${potential.toUpperCase()}</span></td>
        <td>${actionBtn}</td>
      `;
      tbody.appendChild(tr);
    });
  }

  // Event Listeners
  if (!trainingUsed) {
    document.querySelectorAll(".team-plan-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const latest = (await Storage.getCoachInfo()) || coach;
        latest.teamTrainingPlan = btn.dataset.plan || "equilibrado";
        await Storage.saveCoachInfo(latest);
        renderTraining();
      });
    });

    const autoBtn = document.getElementById("autoFillTrainingBtn");
    if (autoBtn) {
      autoBtn.onclick = async () => {
        const picks = suggestBestTrainingSlots(validSquad, 3);
        trainingSlots = [
          picks[0] || { playerId: null, focus: "Fisico" },
          picks[1] || { playerId: null, focus: "Fisico" },
          picks[2] || { playerId: null, focus: "Fisico" },
        ];
        await persistSlots();
        renderTraining();
      };
    }

    const clearBtn = document.getElementById("clearTrainingSlotsBtn");
    if (clearBtn) {
      clearBtn.onclick = async () => {
        resetTrainingSlots();
        await persistSlots();
        renderTraining();
      };
    }

    document.querySelectorAll(".slot-player-select").forEach((el) => {
      el.addEventListener("change", async (e) => {
        const slotIdx = parseInt(e.target.dataset.slot, 10);
        trainingSlots[slotIdx].playerId = e.target.value || null;
        trainingSlots[slotIdx].focus = "Fisico";
        await persistSlots();
        renderTraining();
      });
    });

    document.querySelectorAll(".slot-focus-select").forEach((el) => {
      el.addEventListener("change", async (e) => {
        const slotIdx = parseInt(e.target.dataset.slot, 10);
        trainingSlots[slotIdx].focus = e.target.value;
        await persistSlots();
        renderTraining();
      });
    });

    document.querySelectorAll(".slot-remove-btn").forEach((el) => {
      el.addEventListener("click", async (e) => {
        const slotIdx = parseInt(e.target.dataset.slot, 10);
        trainingSlots[slotIdx].playerId = null;
        await persistSlots();
        renderTraining();
      });
    });

    document.querySelectorAll(".quick-train-btn").forEach((el) => {
      el.addEventListener("click", async (e) => {
        const playerId = e.target.dataset.playerId;
        const firstEmptySlot = trainingSlots.findIndex((s) => !s.playerId);
        if (firstEmptySlot !== -1) {
          trainingSlots[firstEmptySlot].playerId = playerId;
          trainingSlots[firstEmptySlot].focus = "Fisico";
          await persistSlots();
          renderTraining();
        } else {
          showCustomModal(
            "Todos os 3 slots de treinamento já estão ocupados!",
            "alert",
            "btn-secondary",
          );
        }
      });
    });
  }

  // Executar Treino
  const runButton = document.getElementById("runTrainingBtn");
  if (runButton && !trainingUsed) {
    runButton.onclick = async () => {
      const selectedSlots = trainingSlots.filter((s) => s.playerId);
      if (selectedSlots.length === 0) {
        showCustomModal(
          "Por favor, selecione pelo menos um jogador para treinar!",
          "alert",
          "btn-secondary",
        );
        return;
      }

      const planObj =
        TEAM_TRAINING_PLANS[activePlanKey] || TEAM_TRAINING_PLANS.equilibrado;
      const proceed = await showCustomModal(
        `Deseja iniciar o plano semanal <strong>${escapeHtml(planObj.label)}</strong> para o elenco e treinar os <strong>${selectedSlots.length}</strong> atletas escalados?<br><br><small style="color: #aaa;">${escapeHtml(planObj.desc)}. Consome a sessão desta semana.</small>`,
        "confirm",
        "btn-primary",
      );

      if (proceed) {
        dbgToast("⚡ Simulando treinamentos...", "#f59e0b");
        const teamReport = applyTeamTrainingPlan(squad, activePlanKey, {
          dateKey: coach.currentDate,
        });
        const logs = runWeeklyTraining(squad, selectedSlots, {
          intensityMult: teamReport.intensityMult,
          dateKey: coach.currentDate,
        });

        coach.trainingUsed = true;
        coach.teamTrainingPlan = activePlanKey;
        coach.savedTrainingSlots = trainingSlots.map((s) => ({
          playerId: s.playerId ? String(s.playerId) : null,
          focus: s.focus || "Fisico",
        }));
        await Storage.saveCoachInfo(coach);
        await saveToLocal();

        const staminaTag =
          teamReport.staminaDelta >= 0
            ? `+${teamReport.staminaDelta}% energia`
            : `${teamReport.staminaDelta}% energia`;
        const moralTxt =
          teamReport.formBoostedNames.length > 0
            ? `<div style="margin-top:4px;color:#00ff88;">Moral em alta: ${teamReport.formBoostedNames.map(escapeHtml).join(", ")}</div>`
            : "";

        let reportHtml = `
          <div style="text-align: center; max-width: 520px; max-height: 500px; overflow-y: auto; padding-right: 5px;">
          <div style="font-size: 2.3rem; margin-bottom: 6px;">⚡</div>
          <h2 style="color: #fff; margin-bottom: 12px; font-weight: 900; letter-spacing: -0.5px;">BOLETIM DE <span style="color: #f59e0b;">EVOLUÇÃO</span></h2>
          <div style="background:#141414;border:1px solid #2b2b2b;border-radius:10px;padding:10px 14px;margin-bottom:16px;font-size:0.8rem;color:#cbd5e1;">
            <strong>Plano ${escapeHtml(teamReport.planLabel)}:</strong> ${staminaTag} aplicada em ${teamReport.affectedCount} atletas disponíveis.
            ${moralTxt}
          </div>
        `;

        if (logs.length === 0) {
          reportHtml += `
            <p style="color: #bbb; line-height: 1.6; font-size: 0.92rem; margin-bottom: 20px;">
            Sessão concluída! Nenhum atleta atingiu o limite de evolução desta semana.
            </p>
          `;
        } else {
          reportHtml += `<div style="display: flex; flex-direction: column; gap: 12px; text-align: left; margin-bottom: 18px;">`;
          logs.forEach((log) => {
            const p = squad.find((pl) => pl && pl.id === log.playerId);
            const upgradedRows = (log.upgrades || [])
              .map((u) =>
                u.isNewPos
                  ? `<div style="display:flex;justify-content:space-between;align-items:center;background:rgba(56,189,248,0.08);padding:6px 10px;border-radius:8px;font-size:0.82rem;border:1px solid rgba(56,189,248,0.25);">
                      <span style="color:#7dd3fc;">Nova Posição Aprendida</span>
                      <span style="font-weight:900;color:#38bdf8;">+ ${escapeHtml(String(u.newVal))} ★</span>
                    </div>`
                  : `<div style="display:flex;justify-content:space-between;align-items:center;background:rgba(255,255,255,0.02);padding:6px 10px;border-radius:8px;font-size:0.82rem;border:1px solid rgba(255,255,255,0.05);">
                      <span style="color:#aaa;">${escapeHtml(u.label)}</span>
                      <span style="font-weight:800;color:#00ff88;">${u.oldVal} → ${u.newVal} ▲</span>
                    </div>`,
              )
              .join("");

            const xpRows = (log.xpGained || [])
              .map(
                (x) => `
                  <div style="display:flex;justify-content:space-between;align-items:center;background:rgba(255,255,255,0.015);padding:5px 10px;border-radius:8px;font-size:0.76rem;">
                    <span style="color:#888;">${escapeHtml(x.label)}</span>
                    <span style="color:#fbbf24;font-weight:700;">+${x.addedXp}% XP (${x.currentXp}/100)</span>
                  </div>
                `,
              )
              .join("");

            reportHtml += `
              <div style="background: #111; border: 1px solid var(--border); border-radius: 12px; padding: 14px;">
                <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #222; padding-bottom: 8px; margin-bottom: 8px;">
                  <strong style="color: #fff; font-size: 0.95rem;">${escapeHtml(log.playerName)}</strong>
                  <span style="background: color-mix(in srgb, var(--accent) 12%, transparent); border: 1px solid color-mix(in srgb, var(--accent) 25%, transparent); color: var(--accent); padding: 2px 8px; border-radius: 8px; font-size: 0.7rem; font-weight: 900;">
                    OVR ${Math.round(p?.ovr ?? p?.rating ?? 75)}
                  </span>
                </div>
                <div style="display: flex; flex-direction: column; gap: 5px;">
                  ${upgradedRows}
                  ${xpRows}
                </div>
              </div>
            `;
          });
          reportHtml += `</div>`;
        }

        reportHtml += `
          <button id="modalBackBtn" class="btn-primary" style="width: 100%; padding: 12px; border-radius: 8px; font-weight: bold; background: #f59e0b; color: #000; border: none;">CONCLUIR SESSÃO</button>
          </div>
        `;

        await showCustomModal(reportHtml, "custom");

        renderTraining();
        renderApp();
      }
    };
  }

  if (window.lucide) window.lucide.createIcons();
}

export async function renderFinances(categoryFilter = "all") {
  const container = document.getElementById("financeView");
  if (!container) return;

  const coachInfo = await Storage.getCoachInfo();
  if (!coachInfo) return;

  ensureFinanceFields(coachInfo);
  const budget = coachInfo.budget || 0;
  const transferBudget = coachInfo.transferBudget || 0;
  // A verba é a parte do caixa que a diretoria libera para reforços (começa
  // em 75%; o resto fica reservado para folha e operação). Antes os dois
  // números apareciam sem relação explícita (ex.: €80M x €60M).
  const transferPct =
    budget > 0 ? Math.round((transferBudget / budget) * 100) : 0;
  const transferBudgetNote =
    budget > 0
      ? `${transferPct}% do caixa liberado pela diretoria; ${formatMoney(Math.max(0, budget - transferBudget))} reservados para folha e operação`
      : "Disponível para reforços";
  const transactions = coachInfo.transactions || [];
  const payrollMonthly = calculateMonthlyPayroll(squad);
  const clubOvr = calculateClubAverageOvr(squad);
  const sponsorMonthly = calculateMonthlySponsorAndTV(clubOvr);
  const projectedMonthly = sponsorMonthly - payrollMonthly;

  const revenues = transactions.filter((t) => t.type === "revenue");
  const expenses = transactions.filter((t) => t.type === "expense");
  const totalRevenue = revenues.reduce((s, t) => s + (t.amount || 0), 0);
  const totalExpense = expenses.reduce((s, t) => s + (t.amount || 0), 0);
  const balance = totalRevenue - totalExpense;
  const balanceColor = balance >= 0 ? "var(--accent)" : "#ff4444";

  // Mesmo formato de dinheiro do resto do jogo (€80,0M), via formatMoney.
  const formatVal = (v) => formatMoney(v);

  const statCard = (label, value, color, icon, sub = "") => `
    <div style="background:#111; border:1px solid color-mix(in srgb, ${color} 22%, transparent); border-radius:14px; padding:18px 20px; display:flex; flex-direction:column; gap:6px; position:relative; overflow:hidden;">
      <div style="position:absolute; top:12px; right:14px; opacity:0.1; color:${color};"><i data-lucide="${icon}" style="width: 3rem; height: 3rem;"></i></div>
      <div style="font-size:0.7rem; color:#777; text-transform:uppercase; letter-spacing:1.2px; font-weight:800;">${label}</div>
      <div style="font-size:1.65rem; font-weight:900; color:${color}; letter-spacing:-0.5px;">${value}</div>
      ${sub ? `<div style="font-size:0.7rem; color:#666;">${sub}</div>` : ""}
    </div>
  `;

  const catTotals = Object.keys(FINANCE_CATEGORIES).map((key) => {
    const catTxs = transactions.filter((t) => (t.category || "other") === key);
    const rev = catTxs.filter((t) => t.type === "revenue").reduce((s, t) => s + (t.amount || 0), 0);
    const exp = catTxs.filter((t) => t.type === "expense").reduce((s, t) => s + (t.amount || 0), 0);
    return { key, label: FINANCE_CATEGORIES[key], net: rev - exp, volume: rev + exp };
  });

  const filteredTransactions =
    categoryFilter === "all"
      ? transactions
      : transactions.filter((t) => (t.category || "other") === categoryFilter);

  const txRow = (t) => {
    const isRev = t.type === "revenue";
    const color = isRev ? "var(--accent)" : "#ff4444";
    const sign = isRev ? "+" : "-";
    const catLabel = FINANCE_CATEGORIES[t.category || "other"] || "Outros";
    return `
      <div style="display:flex; align-items:center; justify-content:space-between; padding:12px 16px; background:#0d0d0d; border-radius:10px; border:1px solid #1a1a1a; gap:12px;">
        <div style="display:flex; align-items:center; gap:12px; min-width:0;">
          <div style="width:9px; height:9px; border-radius:50%; background:${color}; flex-shrink:0;"></div>
          <div style="min-width:0;">
            <div style="font-size:0.9rem; font-weight:700; color:#fff; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(t.desc || "Transação")}</div>
            <div style="font-size:0.72rem; color:#666; margin-top:3px; display:flex; align-items:center; gap:8px;">
              <span>${escapeHtml(t.date || "")}</span>
              <span style="background:#1a1a1a; border:1px solid #2b2b2b; color:#999; padding:1px 6px; border-radius:4px; font-size:0.62rem; font-weight:800; text-transform:uppercase;">${catLabel}</span>
            </div>
          </div>
        </div>
        <div style="font-size:1.05rem; font-weight:900; color:${color}; flex-shrink:0;">${sign}${formatVal(t.amount || 0)}</div>
      </div>
    `;
  };

  const txList =
    filteredTransactions.length > 0
      ? [...filteredTransactions].reverse().map(txRow).join("")
      : `<div style="text-align:center; padding:36px; color:#666; font-size:0.9rem;">Nenhuma movimentação registrada nesta categoria.</div>`;

  const catFiltersHtml = [
    { key: "all", label: "Todas" },
    ...Object.entries(FINANCE_CATEGORIES).map(([key, label]) => ({ key, label })),
  ]
    .map(
      (c) =>
        `<button type="button" class="fin-cat-btn" data-cat="${c.key}" style="padding: 5px 11px; border-radius: 999px; font-size: 0.72rem; font-weight: 800; cursor: pointer; border: 1px solid ${categoryFilter === c.key ? "var(--accent)" : "#2f2f2f"}; background: ${categoryFilter === c.key ? "rgba(0,255,136,0.12)" : "#171717"}; color: ${categoryFilter === c.key ? "var(--accent)" : "#888"};">${c.label}</button>`,
    )
    .join("");

  container.innerHTML = `
    <div style="max-width:1120px; margin:0 auto; padding:22px; display:flex; flex-direction:column; gap:20px;">

      <!-- Header -->
      <div style="display:flex; align-items:center; justify-content:space-between; background:#111; padding:20px 26px; border-radius:16px; border:1px solid var(--border);">
        <div style="display:flex; align-items:center; gap:16px;">
          <div style="width:52px; height:52px; background:rgba(34,211,238,0.1); border-radius:50%; display:flex; align-items:center; justify-content:center; border:1px solid rgba(34,211,238,0.25);">
            <i data-lucide="landmark" style="width:28px; height:28px; color:#22d3ee;"></i>
          </div>
          <div>
            <h1 style="margin:0; font-size:1.85rem; font-weight:900; color:#fff; letter-spacing:-0.5px;">Departamento Financeiro</h1>
            <div style="font-size:0.8rem; color:#666; margin-top:4px; text-transform:uppercase; letter-spacing:1.3px; font-weight:700;">Balanço & Projeção • ${escapeHtml(coachInfo.teamName || "")}</div>
          </div>
        </div>
        ${backButtonHtml("dashboard", { id: "financeBackBtn", className: "finance-back", onclick: "window.switchMainView('dashboard')", style: "background:#1a1a1a; border:1px solid #333; color:#888; padding:10px 20px; border-radius:10px; cursor:pointer; font-size:0.82rem;" })}
      </div>

      <!-- KPI Cards -->
      <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(195px, 1fr)); gap:14px;">
        ${statCard("Saldo em Caixa", formatVal(budget), "#22d3ee", "wallet", "Todo o dinheiro do clube (inclui a verba)")}
        ${statCard("Verba Transferências", formatVal(transferBudget), "#00aaff", "shopping-bag", transferBudgetNote)}
        ${statCard("Folha Salarial / Mês", formatVal(payrollMonthly), "#ff8844", "users", `${squad.filter(Boolean).length} atletas no elenco`)}
        ${statCard("Patrocínio & TV / Mês", formatVal(sponsorMonthly), "var(--accent)", "tv", `Receita recorrente (OVR ${Math.round(clubOvr)})`)}
        ${statCard("Resultado Temporada", (balance >= 0 ? "+" : "") + formatVal(balance), balanceColor, "activity", `Saldo mensal proj.: ${projectedMonthly >= 0 ? "+" : ""}${formatVal(projectedMonthly)}`)}
      </div>

      <!-- Demonstrativo por Categoria -->
      <div style="background:#111; border:1px solid var(--border); border-radius:14px; padding:18px 22px;">
        <h3 style="margin:0 0 14px 0; font-size:0.76rem; color:#777; text-transform:uppercase; letter-spacing:1.4px; font-weight:800;">Balanço por Categoria</h3>
        <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap:10px;">
          ${catTotals
            .map((c) => {
              const col = c.net > 0 ? "var(--accent)" : c.net < 0 ? "#ff4444" : "#666";
              const s = c.net > 0 ? "+" : "";
              return `<div style="background:#161616; border:1px solid #252525; border-radius:10px; padding:10px 12px;">
                <div style="font-size:0.65rem; color:#777; font-weight:800; text-transform:uppercase;">${c.label}</div>
                <div style="font-size:1.05rem; font-weight:900; color:${col}; margin-top:4px;">${s}${formatVal(c.net)}</div>
              </div>`;
            })
            .join("")}
        </div>
      </div>

      <!-- Histórico de Transações com Filtro -->
      <div style="background:#111; border:1px solid var(--border); border-radius:14px; padding:20px 24px; flex:1;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:14px;">
          <h3 style="margin:0; font-size:0.78rem; color:#777; text-transform:uppercase; letter-spacing:1.5px; font-weight:800;">Extrato de Transações (${filteredTransactions.length})</h3>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">${catFiltersHtml}</div>
        </div>
        <div style="display:flex; flex-direction:column; gap:8px; max-height:360px; overflow-y:auto; scrollbar-gutter:stable; padding-right:6px;">
          ${txList}
        </div>
      </div>
    </div>
  `;

  container.querySelectorAll(".fin-cat-btn").forEach((btn) => {
    btn.onclick = () => renderFinances(btn.dataset.cat || "all");
  });

  if (window.lucide) window.lucide.createIcons();
}
