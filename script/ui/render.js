import { dbgToast } from "./uiUtils.js";
import { highlightZones, clearZones } from "./zones.js";
// switchMainView is accessed via window.switchMainView to avoid circular dependency with views.js
import { initDragAndDrop } from "./dragDrop.js";
import {
  squad,
  formations,
  ALL_POSITIONS,
  performSwap,
  calculateOVR,
  ensureCaptain,
} from "../core/appCore.js";
import {
  getEfootballPosition,
  checkPositionFit,
  swapTitulares,
  toVisualPitchCoords,
} from "../tactics/pitchTactics.js";
import {
  getRatingColor,
  getStarsHTML,
  getFormHTML,
  getMatchStatusHTML,
  drawRadar,
  renderStatsNumbers,
  normalizeTeamName,
  getTeamLogoHTML,
} from "./uiGraphics.js";
import { showCustomModal } from "./uiModal.js";
import { openMenu } from "../player/playerEditor.js";
import { isTableView, renderTable } from "./uiTableView.js";
import { Storage } from "../core/appStorage.js";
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

  const titulares = [];
  for (let i = 0; i < 11; i++) {
    titulares.push(squad[i] || null);
  }

  const reservas = squad.slice(11).filter((p) => p !== null && p !== undefined);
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

  // 8. Atualiza Dashboard se visível
  const dashView = document.getElementById("dashboardView");
  if (dashView && dashView.style.display !== "none") {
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
      `${p.name}, ${p.aptitude?.[0] || "??"}, OVR ${pRating.toFixed(1)}`,
    );
    res.innerHTML = `<div style="display: flex; justify-content: space-between; width: 100%; align-items: center; position: relative;">${mStatusHtml}<span style="font-size: 0.65rem; background: #222; padding: 2px 4px; border-radius: 4px; border: 1px solid #444; font-weight: 800; margin-left: ${mStatusHtml ? "12px" : "0"};">${escapeHtml(p.aptitude?.[0] || "??")}</span><div style="display: flex; align-items: center; gap: 4px;">${getFormHTML(p.form)} <span style="background: ${getRatingColor(pRating)}; color: #000; font-size: 0.7rem; font-weight: 900; padding: 2px 4px; border-radius: 4px;">${pRating.toFixed(1)}</span></div></div><svg class="player-silhouette" viewBox="0 0 24 24"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/></svg><div style="margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; width: 100%;"><strong>${escapeHtml(p.name)}</strong></div><div style="width: 90%; height: 5px; background: rgba(0,0,0,0.6); border: 1px solid rgba(0,0,0,0.8); border-radius: 2px; overflow: hidden; margin: 6px auto;"><div style="height: 100%; width: ${fitLevel}%; background: ${fitColor}; transition: width 0.3s ease;"></div></div><div style="font-size: 0.6rem; color: #888; margin-top: 2px;">Nº ${p.number || "--"} | ${p.age || "--"}A | <span style="color:var(--accent); font-weight:bold;">${formatMoney(getPlayerMarketValue(p))}</span></div>`;
    res.onclick = () => {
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

export function renderTeamStats() {
  const goalsBody = document.getElementById("teamStatsGoalsBody");
  const assistsBody = document.getElementById("teamStatsAssistsBody");
  const matchesBody = document.getElementById("teamStatsMatchesBody");
  const ratingBody = document.getElementById("teamStatsRatingBody");
  const cardsBody = document.getElementById("teamStatsCardsBody");
  const tacklesBody = document.getElementById("teamStatsTacklesBody");

  if (!goalsBody) return;

  const renderList = (
    container,
    list,
    valueKey,
    valueLabel,
    valueColor,
    formatValue = null,
    isRating = false,
  ) => {
    container.innerHTML = "";
    const frag = document.createDocumentFragment();

    // Filtra jogadores com valor > 0 antes de renderizar
    const visibleList = list
      .filter((p) => {
        const val = p[valueKey] || 0;
        return isRating ? p.matchesPlayed > 0 : val > 0;
      })
      .slice(0, 15);

    visibleList.forEach((p, i) => {
      const val = formatValue ? formatValue(p[valueKey]) : p[valueKey];

      let displayColor = valueColor;
      if (isRating && p[valueKey]) {
        displayColor = getRatingColor(p[valueKey] * 10);
      }

      const tr = document.createElement("tr");
      tr.innerHTML = `
                <td style="font-weight: bold; color: ${i < 3 ? "var(--warning)" : "#aaa"}; width: 40px;">${i + 1}º</td>
                <td style="text-align: left; font-weight: bold; color: #fff;">
                    ${escapeHtml(p.name)}
                    <span style="font-size: 0.65rem; color: #888; margin-left: 5px; font-weight: normal;">${escapeHtml(p.aptitude?.[0] || "?")}</span>
                </td>
                <td style="font-weight: 900; color: ${displayColor}; font-size: 1.1rem; width: 60px;">${val}</td>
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

  const topScorers = [...validSquad].sort((a, b) => (b.goals || 0) - (a.goals || 0));
  renderList(goalsBody, topScorers, "goals", "Gols", "var(--accent)");

  const topAssists = [...validSquad].sort(
    (a, b) => (b.assists || 0) - (a.assists || 0),
  );
  renderList(assistsBody, topAssists, "assists", "Assis.", "#00aaff");

  const topMatches = [...validSquad].sort(
    (a, b) => (b.matchesPlayed || 0) - (a.matchesPlayed || 0),
  );
  renderList(matchesBody, topMatches, "matchesPlayed", "Jogos", "#4caf50");

  const topRating = [...validSquad]
    .filter((p) => p.matchesPlayed > 0)
    .sort((a, b) => (b.avgRating || 0) - (a.avgRating || 0));
  renderList(
    ratingBody,
    topRating,
    "avgRating",
    "Nota",
    "var(--warning)",
    (val) => val.toFixed(1),
    true,
  );

  const topCards = [...validSquad].sort(
    (a, b) => (b.yellowCards || 0) - (a.yellowCards || 0),
  );
  renderList(cardsBody, topCards, "yellowCards", "CA", "var(--danger)");

  if (tacklesBody) {
    const topTackles = [...validSquad].sort(
      (a, b) => (b.tackles || 0) - (a.tackles || 0),
    );
    renderList(tacklesBody, topTackles, "tackles", "Desar.", "#9c27b0");
  }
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
      `${p.name}, ${currentZone}, OVR ${displayRating.toFixed(1)}`,
    );
    el.style.cssText = `top: ${visualCoords.t}%; left: ${visualCoords.l}%;`;

    el.innerHTML = `
      <div class="player-card-header">
        <span class="player-card-pos">${currentZone}</span>
        <div class="p-form">${getFormHTML(p.form)}</div>
        <span class="player-card-ovr" style="background: ${getRatingColor(displayRating)}">${displayRating.toFixed(1)}</span>
      </div>
      <div class="player-card-photo">
        <svg viewBox="0 0 24 24"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/></svg>
      </div>
      <div class="player-card-name-row">
        <div class="player-card-name">${escapeHtml(p.name)}</div>
        <div class="player-card-status-icons">
          ${getMatchStatusHTML(p.matchStatus)}
          ${p.captain ? '<div class="captain-armband-mini">C</div>' : ""}
        </div>
      </div>
      <div class="player-card-stamina">
        <div class="player-card-stamina-fill" style="width: ${fitLevel}%; background: ${fitColorBar};"></div>
      </div>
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
  if (ageEl) ageEl.innerText = (stats.totalAge / titularesCount).toFixed(1);

  const ovrEl = document.getElementById("teamOverall");
  if (ovrEl) {
    ovrEl.innerText = avgRating.toFixed(1);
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
    psEl.innerText = topStyle;
    psEl.title = topStyle;
  }
}

export function renderTeamChemistry(titulares, format, formatName) {
  const svg = document.getElementById("chemistryLines");
  if (!svg || titulares.length === 0) return;

  const linesCounts = formatName.split("-").map(Number);
  const outfieldPlayers = [];

  titulares.forEach((p, i) => {
    if (!p || !format || !format[i]) return;
    if (format[i].l > 14)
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
  if (styleEl) styleEl.innerText = `DNA: ${info.playstyle}`;
  if (teamEl) teamEl.innerText = normalizeTeamName(info.teamName) || "--";
  if (teamLogoEl && info.teamName) {
    teamLogoEl.innerHTML = getTeamLogoHTML(info.teamName, "", 32);
    loadBadgesLazy();
  }
  if (budgetEl) budgetEl.innerText = formatMoney(info.budget || 0);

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
}

export async function getNewsList(info, includeArchived = false) {
  const news = [];
  const history = await Storage.getMatchHistory();
  const leagueData = await Storage.getLeagueData();

  // 0. HistÃ³rico de Partidas (Ãºltimas 3)
  if (history && history.length > 0) {
    // Jogos de seleções (Data FIFA) não são do clube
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
        icon: resIcon,
        color: resColor,
        title: `${resText}: ${scoreDisplay}`,
        desc: `Pós-jogo: ${homeName} vs ${awayName} (${compName}).`,
        longDesc: `Prezado Treinador,<br><br>A partida válida pela <strong>${compName}</strong> entre <strong>${homeName}</strong> e <strong>${awayName}</strong> terminou em <strong>${scoreDisplay}</strong>.<br><br>Nossa análise indica que a equipe se comportou de forma ${m.result === "V" ? "excelente, com grande entrega coletiva" : m.result === "D" ? "abaixo do esperado, precisamos revisar os pontos táticos" : "regular, com equilíbrio entre os times"}. O placar de <strong>${scoreDisplay}</strong> reflete o que vimos em campo.<br><br>Seguimos focados na preparação para o próximo compromisso.`,
        actionLabel: "VER TABELA",
        actionView: "league",
      });
    });
  }

  // 1. Propostas Individuais â€” sempre dinÃ¢mico pois mudam a cada rodada
  if (info.proposals && info.proposals.length > 0) {
    info.proposals.forEach((prop) => {
      news.push({
        id: `prop-${prop.id}`,
        type: "proposal",
        icon: "shopping-bag",
        color: "var(--accent)",
        title: `Proposta: ${prop.playerName}`,
        desc: `${prop.from} oferece ${formatMoney(prop.value)} pelo atleta.`,
        longDesc: `Recebemos uma proposta oficial do <strong>${prop.from}</strong> pelo jogador <strong>${prop.playerName}</strong>.<br><br>O valor oferecido é de <strong>${formatMoney(prop.value)}</strong> na modalidade de <strong>${prop.type === "Compra" ? "Transferência Definitiva" : "Empréstimo"}</strong>.<br><br>O mercado está aguardando sua posição. Você pode aceitar, recusar ou tentar negociar termos melhores diretamente na central de transferências.`,
        actionLabel: "NEGOCIAR AGORA",
        actionView: "negotiation",
        secondaryAction: () => renderNegotiation(prop.playerId, prop.id, false),
      });
    });
  }

  // 2. PrÃ³ximo Jogo / Data FIFA
  const fifaEvent = getFIFAEvent(
    info.currentDate,
    info.calendarType || "europe",
  );
  if (fifaEvent) {
    const isTournament = fifaEvent.type === "tournament";
    news.push({
      id: "fifa-match-alert",
      type: "match",
      icon: isTournament ? "globe" : "flag",
      color: "#00aaff",
      title: fifaEvent.name,
      desc: isTournament
        ? "O maior torneio de seleções do planeta!"
        : "O calendário de clubes está pausado para as datas internacionais.",
      longDesc: `Prezado Treinador,<br><br>O calendário oficial de clubes está temporariamente suspenso para a realização do período de seleções nacionais.<br><br><strong>Evento:</strong> ${fifaEvent.name}<br><strong>Status:</strong> Ativo<br><br>${isTournament ? "As maiores seleções do mundo disputam a fase final da Copa Internacional. São 16 seleções disputando o título máximo em jogos mata-mata eletrizantes!" : "Seus atletas de elite viajaram para representar suas respectivas seleções. Esta semana é uma excelente oportunidade para descansar e regenerar o elenco."}<br><br>Clique abaixo para simular as rodadas internacionais.`,
      actionLabel: isTournament
        ? "SIMULAR COPA INTERNACIONAL"
        : "SIMULAR DATA FIFA",
      actionView: "simulation",
      secondaryAction: () =>
        import("../simulation/simMain.js").then((m) => m.openMatchSimulation()),
    });
  } else if (leagueData && !leagueData.finished) {
    const userDiv = getUserDivision(leagueData, info.teamFile);
    const round = userDiv?.rounds?.[leagueData.currentRound - 1];
    const userMatch = round?.find(
      (m) => m.home === info.teamFile || m.away === info.teamFile,
    );
    if (userMatch) {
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
        icon: "trophy",
        color: "var(--warning)",
        title: `Rodada ${leagueData.currentRound}: ${opponent}`,
        desc: `Enfrentaremos o ${opponent} ${stadium} pela ${leagueName}.`,
        longDesc: `O clima no vestiário é de foco total para o próximo confronto contra o <strong>${opponent}</strong>, válido pela <strong>${leagueName}</strong> — Rodada ${leagueData.currentRound}.<br><br>Jogaremos <strong>${stadium}</strong>. Nossa equipe de análise já mapeou os pontos fortes e fracos do adversário. É essencial que a prancheta tática esteja definida e que os jogadores estejam em plenas condições físicas.<br><br>A torcida já está mobilizada para este importante duelo!`,
        actionLabel: "IR PARA O JOGO",
        actionView: "simulation",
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
          `<span style="background: ${r >= 7 ? "var(--rating-high)" : r >= 6 ? "var(--warning)" : "#ff4444"}; color: #000; padding: 2px 6px; border-radius: 4px; font-weight: bold; margin-right: 5px;">${r.toFixed(1)}</span>`,
      )
      .join(" ");
    news.push({
      id: `performance-top`,
      type: "info",
      icon: "trending-up",
      color: "var(--accent)",
      title: `Destaque: ${safeName}`,
      desc: `Melhor média recente: ${(p.ratingHistory.reduce((s, v) => s + v, 0) / p.ratingHistory.length).toFixed(1)} — notas: ${p.ratingHistory.join(" | ")}`,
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

let _newsFeedToken = 0;
async function renderNewsFeed(info) {
  const feed = document.getElementById("newsFeed");
  if (!feed) return;
  // Várias chamadas simultâneas limpavam o feed antes do await e depois
  // todas adicionavam itens: as notícias apareciam repetidas 2-3 vezes.
  const token = ++_newsFeedToken;

  const news = await getNewsList(info);
  if (token !== _newsFeedToken) return;
  feed.innerHTML = "";

  if (news.length === 0) {
    feed.innerHTML = `<div style="text-align: center; color: #444; padding: 40px; font-size: 0.8rem;">Sem novas mensagens no momento.</div>`;
    return;
  }

  news.forEach((item) => {
    const title = fixEncoding(item.title);
    const desc = fixEncoding(item.desc);
    const msg = document.createElement("div");
    msg.style.cssText = `background: #181818; border-left: 3px solid ${item.color}; padding: 12px 15px; border-radius: 8px; display: flex; align-items: flex-start; gap: 15px; transition: all 0.2s; cursor: pointer; border-top: 1px solid #222; border-right: 1px solid #222; border-bottom: 1px solid #222;`;

    msg.onmouseover = () => (msg.style.background = "#202020");
    msg.onmouseout = () => (msg.style.background = "#181818");

    msg.innerHTML = `
      <div style="background: color-mix(in srgb, ${item.color} 15%, transparent); padding: 8px; border-radius: 8px;">
        <i data-lucide="${item.icon}" style="width: 1.2rem; height: 1.2rem; color: ${item.color};"></i>
      </div>
      <div style="flex: 1;">
        <div style="font-weight: bold; color: #fff; font-size: 0.85rem; margin-bottom: 3px;">${title}</div>
        <div style="font-size: 0.75rem; color: #999; line-height: 1.4;">${desc}</div>
      </div>
    `;

    msg.onclick = () => {
      import("./views.js").then((m) => {
        m.switchMainView("inbox", { selectedId: item.id });
      });
    };

    feed.appendChild(msg);
  });

  if (window.lucide) window.lucide.createIcons();
}

export async function renderInbox(selectedId = null, showArchived = false) {
  const sidebar = document.getElementById("inboxSidebarList");
  const content = document.getElementById("inboxEmailContent");
  if (!sidebar || !content) return;

  const coach = await Storage.getCoachInfo();

  // Lê o inbox persistido (histórico real salvo)
  const persistedInbox = await Storage.getInbox();

  // Lê também as mensagens dinâmicas atuais (propostas ativas) que não são persistidas
  const allDynamic = await getNewsList(coach, true);
  const dynamicProposals = allDynamic.filter((n) => n.type === "proposal");

  // Merge: propostas dinâmicas + histórico persistido (sem duplicar por id)
  const persistedIds = new Set(persistedInbox.map((m) => m.id));
  const merged = [
    ...dynamicProposals.filter((p) => !persistedIds.has(p.id)),
    ...persistedInbox,
  ].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

  // Filtro por estado arquivado
  const archivedIds = new Set(coach.archivedNews || []);
  let news = showArchived
    ? merged.filter((n) => archivedIds.has(n.id))
    : merged.filter((n) => !archivedIds.has(n.id));

  // Header com toggle
  const sidebarContainer = sidebar.parentElement;
  let toggleContainer = document.getElementById("inboxArchiveToggle");
  if (!toggleContainer) {
    toggleContainer = document.createElement("div");
    toggleContainer.id = "inboxArchiveToggle";
    toggleContainer.style.cssText =
      "padding: 10px 15px; border-bottom: 1px solid #222; display: flex; justify-content: space-between; align-items: center; background: #111;";
    sidebarContainer.insertBefore(toggleContainer, sidebar);
  }

  toggleContainer.innerHTML = `
    <span style="font-size: 0.65rem; color: #555; font-weight: 800; text-transform: uppercase;">${showArchived ? "Arquivados" : "Caixa de Entrada"} <span style="color:#333;">(${news.length})</span></span>
    <div style="display: flex; gap: 8px;">
      ${!showArchived && news.length > 0 ? `<button id="btnMarkAllRead" style="background: transparent; border: 1px solid #333; color: #888; font-size: 0.6rem; padding: 4px 8px; border-radius: 4px; cursor: pointer; font-weight: bold; transition: all 0.2s;" onmouseover="this.style.color='#fff'; this.style.borderColor='#555'" onmouseout="this.style.color='#888'; this.style.borderColor='#333'">MARCAR TODAS COMO LIDAS</button>` : ""}
      <button id="btnToggleArchive" style="background: transparent; border: 1px solid #333; color: var(--accent); font-size: 0.6rem; padding: 4px 8px; border-radius: 4px; cursor: pointer; font-weight: bold;">
        ${showArchived ? "VER ATIVOS" : "VER ARQUIVO"}
      </button>
    </div>
  `;
  document.getElementById("btnToggleArchive").onclick = () =>
    renderInbox(null, !showArchived);

  const btnMarkAll = document.getElementById("btnMarkAllRead");
  if (btnMarkAll) {
    btnMarkAll.onclick = async () => {
      const coachInfo = await Storage.getCoachInfo();
      if (!coachInfo.archivedNews) coachInfo.archivedNews = [];
      news.forEach((n) => {
        if (!coachInfo.archivedNews.includes(n.id)) {
          coachInfo.archivedNews.push(n.id);
        }
      });
      await Storage.saveCoachInfo(coachInfo);
      renderInbox(null, showArchived);
    };
  }

  sidebar.innerHTML = "";
  if (news.length === 0) {
    sidebar.innerHTML = `<div style="text-align: center; color: #444; padding: 40px; font-size: 0.7rem;">${showArchived ? "Nenhum arquivado" : "Caixa vazia"}</div>`;
    content.innerHTML = `<div style="flex: 1; display: flex; align-items: center; justify-content: center; color: #333;">Selecione uma mensagem</div>`;
    return;
  }

  let selectedItem = news.find((n) => n.id === selectedId) || news[0];

  news.forEach((item) => {
    const isSelected = item.id === selectedItem.id;
    const title = fixEncoding(item.title);
    const desc = fixEncoding(item.desc);
    const dateLabel =
      item.savedDate || item.timestamp
        ? `<div style="font-size:0.65rem; color:#444; margin-top:4px;">${item.savedDate || new Date(item.timestamp).toLocaleDateString("pt-BR")}</div>`
        : "";

    const msg = document.createElement("div");
    msg.style.cssText = `
      padding: 14px 15px;
      border-radius: 8px;
      cursor: pointer;
      transition: all 0.2s;
      border: 1px solid ${isSelected ? "var(--accent)" : "#1e1e1e"};
      background: ${isSelected ? "rgba(0,255,136,0.05)" : "#181818"};
      margin-bottom: 6px;
      border-left: 3px solid ${item.color || "#333"};
    `;
    msg.onclick = () => renderInbox(item.id, showArchived);
    msg.innerHTML = `
      <div style="font-weight: bold; color: ${isSelected ? "var(--accent)" : "#fff"}; font-size: 0.8rem; margin-bottom: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${title}</div>
      <div style="font-size: 0.7rem; color: #666; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${desc}</div>
      ${dateLabel}
    `;
    sidebar.appendChild(msg);
  });

  // Renderizar Conteúdo
  content.innerHTML = `
    <div style="padding: 30px; display: flex; flex-direction: column; height: 100%;">
      <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 20px; border-bottom: 1px solid #222; padding-bottom: 15px;">
        <div style="display: flex; gap: 15px; align-items: center;">
          <div style="background: color-mix(in srgb, ${selectedItem.color} 15%, transparent); padding: 12px; border-radius: 12px;">
            <i data-lucide="${selectedItem.icon}" style="width: 1.8rem; height: 1.8rem; color: ${selectedItem.color};"></i>
          </div>
          <div>
            <h2 style="color: #fff; margin: 0 0 5px 0; font-size: 1.4rem; font-weight: 800;">${fixEncoding(selectedItem.title)}</h2>
            <div style="color: #555; font-size: 0.73rem;">
              <span style="color: #888;">${selectedItem.savedDate || (selectedItem.timestamp ? new Date(selectedItem.timestamp).toLocaleDateString("pt-BR") : "Hoje")}</span>
              <span style="margin: 0 8px;">·</span>
              <span style="text-transform: uppercase; font-size: 0.65rem; font-weight: 800; color: ${selectedItem.color};">${selectedItem.type || "info"}</span>
            </div>
          </div>
        </div>
        <button onclick="window.switchMainView('dashboard')" style="background: transparent; border: 1px solid #333; color: #888; padding: 7px 14px; border-radius: 6px; font-size: 0.65rem; cursor: pointer; transition: all 0.2s;" onmouseover="this.style.borderColor='var(--accent)'; this.style.color='var(--accent)'" onmouseout="this.style.borderColor='#333'; this.style.color='#888'">VOLTAR</button>
      </div>

      <div style="flex: 1; overflow-y: auto; color: #bbb; line-height: 1.8; font-size: 1rem; padding-right: 10px;">
        <p>${selectedItem.longDesc || selectedItem.desc}</p>
        <div style="margin-top: 25px; border-top: 1px solid #222; padding-top: 15px; color: #555; font-size: 0.8rem;">
          Atenciosamente,<br>
          <strong style="color: #888;">Diretoria Executiva</strong><br>
          ${escapeHtml(coach?.team || "Corner Tactical FC")}
        </div>
      </div>

      <div style="margin-top: 20px; padding-top: 15px; border-top: 1px solid #222; display: flex; gap: 10px; justify-content: flex-end;">
        ${
          selectedItem.actionLabel
            ? `<button id="inboxActionBtn" class="btn-primary" style="padding: 12px 25px; font-weight: 900; font-size: 0.8rem; letter-spacing: 1px; width: auto; margin: 0;">${selectedItem.actionLabel}</button>`
            : ""
        }
        <button id="inboxDownloadBtn" style="width: 140px; height: 45px; background: transparent; border: 1px solid #333; color: #aaa; border-radius: 8px; font-weight: bold; cursor: pointer; font-size: 0.8rem; transition: all 0.2s; display: flex; align-items: center; justify-content: center; gap: 6px;" onmouseover="this.style.color='#fff'; this.style.borderColor='#555'" onmouseout="this.style.color='#aaa'; this.style.borderColor='#333'">
          <i data-lucide="download" style="width: 1rem; height: 1rem;"></i> SALVAR .TXT
        </button>
        <button id="inboxArchiveBtn" style="width: 140px; height: 45px; background: #222; border: 1px solid #333; color: #fff; border-radius: 8px; font-weight: bold; cursor: pointer; font-size: 0.8rem; transition: all 0.2s; display: flex; align-items: center; justify-content: center;" onmouseover="this.style.background='#333'" onmouseout="this.style.background='#222'">${showArchived ? "RESTAURAR" : "ARQUIVAR"}</button>
      </div>
    </div>
  `;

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
      const dateStr =
        selectedItem.savedDate ||
        (selectedItem.timestamp
          ? new Date(selectedItem.timestamp).toLocaleDateString("pt-BR")
          : "Hoje");
      const clubSignOff = coach?.team || "Corner Tactical FC";
      const fileContent = `DE: Diretoria Executiva\nDATA: ${dateStr}\nASSUNTO: ${selectedItem.title}\n\n${textContent}\n\nAtenciosamente,\nDiretoria Executiva - ${clubSignOff}`;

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
      const coach2 = await Storage.getCoachInfo();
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
      renderInbox(null, showArchived);
    };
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

  // 2. Marcar Futuro (Baseado na Round atual e no salto de 7 dias)
  if (leagueData && !leagueData.finished && info.teamFile) {
    const userFile = info.teamFile;
    const currentRound = leagueData.currentRound || 1;
    // Tenta pegar a primeira divisão ou o objeto raiz
    const rounds = getUserDivision(leagueData, userFile)?.rounds || [];

    for (let r = currentRound; r <= rounds.length; r++) {
      const weekDiff = r - currentRound;
      const matchDate = parseGameDate(info.currentDate);
      matchDate.setDate(matchDate.getDate() + weekDiff * 7);

      if (matchDate.getMonth() === month && matchDate.getFullYear() === year) {
        const roundMatches = rounds[r - 1];
        if (roundMatches) {
          const userMatch = roundMatches.find(
            (m) => m.home === userFile || m.away === userFile,
          );
          if (userMatch) {
            const d = matchDate.getDate();
            if (!matchEvents[d]) {
              matchEvents[d] = {
                opponent:
                  userMatch.home === userFile
                    ? getLeagueTeamName(leagueData, userMatch.away)
                    : getLeagueTeamName(leagueData, userMatch.home),
                isFuture: true,
              };
            }
          }
        }
      }
      // Se já passou do mês atual, para de procurar
      if (
        matchDate.getFullYear() > year ||
        (matchDate.getFullYear() === year && matchDate.getMonth() > month)
      )
        break;
    }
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
      "font-size: 0.55rem; color: #333; font-weight: 900; padding: 2px 0;";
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
      if (match.isFuture) {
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
      transition: all 0.2s;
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
      if (!isToday && match) {
        dotColor = match.isFuture
          ? "var(--accent)"
          : match.result === "V"
            ? "var(--rating-high)"
            : "#ff4444";
      }
      dot.style.cssText = `position: absolute; bottom: 2px; width: 4px; height: 4px; background: ${dotColor}; border-radius: 50%;`;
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
  coach.budget = (coach.budget || 0) + value;
  if (!coach.transactions) coach.transactions = [];
  coach.transactions.push({
    type: "revenue",
    desc: `Venda de ${player.name} para ${buyer}`,
    amount: value,
    date: coach.currentDate
      ? formatGameDateShort(coach.currentDate)
      : new Date().toLocaleDateString("pt-BR"),
  });
  coach.proposals = (coach.proposals || []).filter((x) => x.playerId !== playerId);
  await Storage.saveCoachInfo(coach);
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
    list.innerHTML = `<p style="color: #444; text-align: center; padding: 30px;">Sem propostas pendentes.</p>`;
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

export async function renderPlayerDetail(playerId) {
  const container = document.getElementById("playerDetailView");
  if (!container) return;

  const p = squad.find((x) => x && x.id === playerId);
  if (!p) return;

  const isGK = isGoalkeeper(p);
  const pRating = getEffectiveOvr(p);
  const rColor = getRatingColor(pRating);
  const formNum = Number(p.form) || 0;
  const formDeltaStr = formNum !== 0 ? `${formNum > 0 ? "+" : ""}${(formNum * 1.5).toFixed(1)}` : "";
  const formBadgeHtml =
    formNum !== 0
      ? `<span style="background: rgba(255,255,255,0.06); border: 1px solid #333; color: #bbb; padding: 4px 8px; border-radius: 4px; font-size: 0.75rem; font-weight: 700; display: inline-flex; align-items: center; gap: 5px;">${getFormHTML(p.form)} Base ${Math.round(p.baseOvr ?? pRating)} (${formDeltaStr})</span>`
      : `<span style="display: inline-flex; align-items: center;">${getFormHTML(p.form)}</span>`;
  const mainPos = p.aptitude?.[0] || "CA";
  const styleText =
    Array.isArray(p.playstyles) && p.playstyles.length > 0
      ? p.playstyles.join(", ")
      : p.playstyle || "N/A";

  container.innerHTML = `
    <div style="height: 100%; display: flex; flex-direction: column; background: #080808; border-radius: 15px; overflow: hidden; border: 1px solid var(--border);">
      
      <!-- Top Bar: Nome e Botão Voltar -->
      <div style="padding: 25px 40px; background: linear-gradient(90deg, #111 0%, #080808 100%); display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #222;">
        <div style="display: flex; align-items: center; gap: 20px; min-width: 0; flex: 1;">
          <div style="background: ${rColor}; color: #000; width: 60px; height: 60px; border-radius: 12px; display: flex; align-items: center; justify-content: center; font-size: 1.8rem; font-weight: 900; box-shadow: 0 0 20px color-mix(in srgb, ${rColor} 28%, transparent); flex-shrink: 0;">
            ${pRating.toFixed(1)}
          </div>
          <div style="overflow: hidden; min-width: 0;">
            <h1 style="margin: 0; color: #fff; font-size: 2rem; font-weight: 900; letter-spacing: -1px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(p.name.toUpperCase())}</h1>
            <div style="display: flex; align-items: center; gap: 10px; margin-top: 5px;">
              <span style="background: #222; color: var(--accent); padding: 4px 10px; border-radius: 4px; font-weight: 800; font-size: 0.8rem; flex-shrink: 0;">${escapeHtml(mainPos)}</span>
              ${formBadgeHtml}
              <span style="color: #666; font-size: 0.85rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(p.nationality || "BR")} | ${p.age || 25} Anos | Camisa ${p.number || 99}</span>
            </div>
          </div>
        </div>
        <button onclick="window.goBackView ? window.goBackView('dashboard') : window.switchMainView('dashboard')" style="background: #222; border: 1px solid #333; color: #fff; width: 120px; height: 45px; border-radius: 8px; font-weight: bold; cursor: pointer; transition: all 0.2s; flex-shrink: 0; display: flex; align-items: center; justify-content: center; gap: 8px; margin-left: 20px;" onmouseover="this.style.background='#333'" onmouseout="this.style.background='#222'">
          <i data-lucide="arrow-left" style="width: 1rem; height: 1rem;"></i>
          VOLTAR
        </button>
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
             <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 20px;">
               <div style="text-align: center; background: rgba(255,255,255,0.02); padding: 20px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.03);">
                 <div style="color: var(--accent); font-size: 1.8rem; font-weight: 900;">${p.goals || 0}</div>
                 <div style="color: #555; font-size: 0.65rem; text-transform: uppercase; margin-top: 5px;">Gols Marcados</div>
               </div>
               <div style="text-align: center; background: rgba(255,255,255,0.02); padding: 20px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.03);">
                 <div style="color: #00aaff; font-size: 1.8rem; font-weight: 900;">${p.assists || 0}</div>
                 <div style="color: #555; font-size: 0.65rem; text-transform: uppercase; margin-top: 5px;">Assistências</div>
               </div>
               <div style="text-align: center; background: rgba(255,255,255,0.02); padding: 20px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.03);">
                 <div style="color: var(--warning); font-size: 1.8rem; font-weight: 900;">${p.avgRating ? p.avgRating.toFixed(1) : "--"}</div>
                 <div style="color: #555; font-size: 0.65rem; text-transform: uppercase; margin-top: 5px;">Nota Média</div>
               </div>
             </div>
          </div>
        </div>

        <!-- Coluna 3: Contrato e Gestão -->
        <div style="display: flex; flex-direction: column; gap: 20px;">
          <div style="background: #111; border: 1px solid #222; border-radius: 15px; padding: 25px;">
            <h4 style="color: #888; font-size: 0.7rem; text-transform: uppercase; letter-spacing: 2px; margin-bottom: 25px;">Contrato</h4>
            <div style="display: flex; flex-direction: column; gap: 20px;">
              <div>
                <label style="color: #444; font-size: 0.65rem; text-transform: uppercase; display: block; margin-bottom: 5px;">Valor de Mercado</label>
                <div style="color: var(--accent); font-size: 1.6rem; font-weight: 900;">${formatMoney(getPlayerMarketValue(p))}</div>
              </div>
              <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px;">
                <div>
                  <label style="color: #444; font-size: 0.6rem; text-transform: uppercase;">Mercado</label>
                  <div style="color: #fff; font-size: 0.85rem; font-weight: bold; margin-top: 2px;">${p.transferStatus === "transfer" ? "À VENDA" : p.transferStatus === "loan" ? "EMPRÉSTIMO" : "INTOCÁVEL"}</div>
                </div>
                <div>
                  <label style="color: #444; font-size: 0.6rem; text-transform: uppercase;">Vínculo</label>
                  <div style="color: #fff; font-size: 0.85rem; font-weight: bold; margin-top: 2px;">${Math.floor((p.contractMonths || 24) / 12)}a ${(p.contractMonths || 24) % 12}m</div>
                </div>
              </div>
              <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px;">
                <div>
                  <label style="color: #444; font-size: 0.6rem; text-transform: uppercase;">Estilo</label>
                  <div style="color: var(--warning); font-size: 0.85rem; font-weight: bold; margin-top: 2px;">${escapeHtml(styleText)}</div>
                </div>
                <div>
                  <label style="color: #444; font-size: 0.6rem; text-transform: uppercase;">Salário</label>
                  <div style="color: #fff; font-size: 0.85rem; font-weight: bold; margin-top: 2px;">${formatMoney(getPlayerMarketValue(p) * 0.005)} /mês</div>
                </div>
              </div>
              <div>
                <label style="color: #444; font-size: 0.6rem; text-transform: uppercase; display: block; margin-bottom: 8px;">Condição Física (${Math.floor(p.fitness || 100)}%)</label>
                <div style="width: 100%; height: 6px; background: #222; border-radius: 4px; overflow: hidden;">
                  <div style="width: ${p.fitness || 100}%; height: 100%; background: var(--accent); box-shadow: 0 0 10px color-mix(in srgb, var(--accent) 65%, transparent);"></div>
                </div>
              </div>
            </div>
          </div>

          <!-- Ações e Opções de Mercado -->
          <div style="background: #111; border: 1px solid #222; border-radius: 15px; padding: 25px;">
            <h4 style="color: #888; font-size: 0.7rem; text-transform: uppercase; letter-spacing: 2px; margin-bottom: 20px;">Gestão</h4>
            
            <div style="display: flex; flex-direction: column; gap: 15px;">
              <button id="detailSellBtn" class="btn-primary" style="padding: 18px; font-weight: 900; font-size: 0.85rem; border-radius: 12px;">VENDER AGORA (80%)</button>
              
              <div>
                <select id="detailMarketStatusSelect" style="width: 100%; padding: 12px; background: #1a1a1a; border: 1px solid #333; color: #fff; border-radius: 10px; outline: none; font-size: 0.85rem;">
                  <option value="none" ${p.transferStatus === "none" ? "selected" : ""}>Status: Intocável</option>
                  <option value="transfer" ${p.transferStatus === "transfer" ? "selected" : ""}>Status: Listar Venda</option>
                  <option value="loan" ${p.transferStatus === "loan" ? "selected" : ""}>Status: Listar Empréstimo</option>
                </select>
              </div>
              <button id="detailReleaseBtn" style="background: transparent; border: 1px solid var(--danger); color: var(--danger); padding: 12px; border-radius: 10px; font-weight: bold; cursor: pointer; font-size: 0.75rem; transition: all 0.2s;" onmouseover="this.style.background='rgba(255,0,0,0.05)'" onmouseout="this.style.background='transparent'">RESCINDIR CONTRATO</button>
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

  // Eventos de Gestão
  const { sellPlayer, releasePlayer } =
    await import("../player/playerEditor.js");

  document.getElementById("detailSellBtn").onclick = () => sellPlayer(p.id);
  document.getElementById("detailReleaseBtn").onclick = () =>
    releasePlayer(p.id);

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
    container.innerHTML = `<div style="padding: 40px; text-align: center;"><p style="color: #666;">Jogador não encontrado.</p><button onclick="switchMainView('transfer')" class="btn-primary" style="width: auto; margin-top: 20px;">VOLTAR</button></div>`;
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
              <div style="color: var(--accent); font-weight: 800; font-size: 0.8rem; margin-top: 5px; text-transform: uppercase;">${escapeHtml(player.aptitude ? player.aptitude[0] : "---")} | ${escapeHtml(player.nationality || "---")}</div>
              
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
            <h3 style="color: #fff; font-size: 0.75rem; margin-bottom: 15px; text-transform: uppercase; letter-spacing: 1px; color: #555;">Último Desempenho</h3>
            <div style="display: flex; gap: 8px;">
               ${(player.ratingHistory || []).map((r) => (r > 10 ? r / 10 : r)).map((r) => `<div style="background: ${getRatingColor(r * 10)}; color: #000; width: 35px; height: 35px; border-radius: 6px; display: flex; align-items: center; justify-content: center; font-weight: 900; font-size: 0.8rem;">${r.toFixed(1)}</div>`).join("")}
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
             <p style="color: #555; max-width: 400px; line-height: 1.6;">${isBuying ? `Aguardando sua proposta oficial para ser apresentada ao <strong>${escapeHtml(player.clubName || "clube detentor")}</strong>.` : `O <strong>${escapeHtml(proposal ? proposal.from : "clube interessado")}</strong> apresentou os termos abaixo para a liberação imediata do atleta.`}</p>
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
              <div style="display: flex; justify-content: space-between; margin-top: 10px; font-size: 0.65rem; color: #444;">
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
            <div style="display: flex; align-items: center; gap: 10px; color: #555; font-size: 0.7rem;">
               <i data-lucide="info" style="width: 1rem; height: 1rem;"></i>
               <span>Seu orçamento atual: <strong style="color: var(--accent);">${formatMoney(coach.budget || 0)}</strong></span>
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
      const roll = Math.random();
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
        if (Math.random() < successChance) {
          coach.budget -= offerValue;
          if (!coach.transactions) coach.transactions = [];
          coach.transactions.push({
            type: "expense",
            desc: `Contratação de ${player.name} (${player.clubName || "Livre"})`,
            amount: offerValue,
            date: coach.currentDate
              ? formatGameDateShort(coach.currentDate)
              : new Date().toLocaleDateString("pt-BR"),
          });
          if (signedKey) {
            if (!coach.signedPlayers) coach.signedPlayers = [];
            coach.signedPlayers.push(signedKey);
          }
          await Storage.saveCoachInfo(coach);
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

export function resetTrainingSlots() {
  trainingSlots = [
    { playerId: null, focus: "Fisico" },
    { playerId: null, focus: "Fisico" },
    { playerId: null, focus: "Fisico" },
  ];
}

export async function renderTraining() {
  const { getEvolutionPotential, runWeeklyTraining } =
    await import("../core/training.js");
  const coach = await Storage.getCoachInfo();

  if (!coach) return;

  // Status semanal
  const badge = document.getElementById("trainingStatusBadge");
  const runBtn = document.getElementById("runTrainingBtn");
  const trainingUsed = coach.trainingUsed || false;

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

  const validSquad = squad.filter(Boolean);

  // Renderizar Slots
  for (let i = 0; i < 3; i++) {
    const slotEl = document.getElementById(`tSlot${i + 1}`);
    if (!slotEl) continue;

    const slot = trainingSlots[i];
    const player = slot.playerId
      ? validSquad.find((p) => p.id === parseInt(slot.playerId, 10))
      : null;

    if (!player) {
      // Slot Vazio (sempre ordena cópia, nunca muta o squad global)
      let selectOptions = `<option value="">-- Selecionar Jogador --</option>`;
      [...validSquad]
        .sort((a, b) => a.name.localeCompare(b.name))
        .forEach((p) => {
          const isSelectedElsewhere = trainingSlots.some(
            (s, idx) => idx !== i && s.playerId === p.id.toString(),
          );
          if (!isSelectedElsewhere) {
            const pOvr = Math.round(p.ovr ?? p.rating ?? 75);
            selectOptions += `<option value="${p.id}">${escapeHtml(p.name)} (${escapeHtml(p.aptitude?.[0] || "?")} - OVR ${pOvr})</option>`;
          }
        });

      slotEl.innerHTML = `
        <div style="font-weight: 800; color: #555; font-size: 0.8rem; text-transform: uppercase; letter-spacing: 1px;">Slot 0${i + 1}</div>
        <div style="margin: auto 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; color: #444;">
          <i data-lucide="user-plus" style="width: 2.5rem; height: 2.5rem; color: #333;"></i>
          <span style="font-size: 0.85rem; font-weight: 600;">Nenhum jogador escalado</span>
        </div>
        <select data-slot="${i}" class="slot-player-select" style="width: 100%; padding: 10px; background: #1a1a1a; border: 1px solid #333; color: #fff; border-radius: 8px; font-size: 0.85rem; outline: none; cursor: pointer;" ${trainingUsed ? "disabled" : ""}>
          ${selectOptions}
        </select>
      `;
    } else {
      // Slot Preenchido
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

      slotEl.innerHTML = `
        <button data-slot="${i}" class="slot-remove-btn" style="display: ${trainingUsed ? "none" : "block"}; position: absolute; top: 12px; right: 15px; background: transparent; border: none; color: #ff4444; font-size: 1.3rem; cursor: pointer; font-weight: bold; opacity: 0.7; transition: opacity 0.2s;" onmouseover="this.style.opacity=1" onmouseout="this.style.opacity=0.7" ${trainingUsed ? "disabled" : ""}>&times;</button>
        <div style="font-weight: 800; color: var(--accent); font-size: 0.8rem; text-transform: uppercase; letter-spacing: 1px;">Slot 0${i + 1}</div>
        
        <div style="text-align: center; display: flex; flex-direction: column; gap: 4px; margin: 10px 0;">
          <strong style="color: #fff; font-size: 1.15rem; word-break: break-word;">${escapeHtml(player.name)}</strong>
          <span style="font-size: 0.75rem; color: #aaa; font-weight: bold; text-transform: uppercase;">
            ${escapeHtml(player.aptitude?.[0] || "?")} • OVR ${playerOvr} • ${player.age} anos
          </span>
        </div>

        <div style="display: flex; flex-direction: column; gap: 8px; background: rgba(255,255,255,0.01); padding: 10px; border-radius: 10px; border: 1px solid #222; margin-bottom: auto;">
          <div style="display: flex; justify-content: space-between; font-size: 0.75rem;">
            <span style="color: #666;">Desenvolvimento:</span>
            <strong style="color: ${potentialColor};">${potential}</strong>
          </div>
          <div style="display: flex; justify-content: space-between; font-size: 0.75rem;">
            <span style="color: #666;">Ritmo de Jogo:</span>
            <strong style="color: #fff;">${player.matchesPlayed || 0} jogos (${rhythm}%)</strong>
          </div>
          <div style="display: flex; justify-content: space-between; font-size: 0.75rem;">
            <span style="color: #666;">Nota Média:</span>
            <strong style="color: ${getRatingColor((player.avgRating || 6.0) * 10)};">${(player.avgRating || 6.0).toFixed(1)}</strong>
          </div>
        </div>

        <div style="display: flex; flex-direction: column; gap: 5px; text-align: left;">
          <label style="font-size: 0.7rem; color: #555; font-weight: 800; text-transform: uppercase;">Foco do Treinamento</label>
          <select data-slot="${i}" class="slot-focus-select" style="width: 100%; padding: 8px 10px; background: #1a1a1a; border: 1px solid #333; color: #fff; border-radius: 8px; font-size: 0.85rem; outline: none; cursor: pointer;" ${trainingUsed ? "disabled" : ""}>
            <option value="Fisico" ${slot.focus === "Fisico" ? "selected" : ""}>🏃‍♂️ Físico (Sta, ${isGK ? "Vel, Alc" : "Fis, Vel"})</option>
            ${
              isGK
                ? `
              <option value="Goleiro" ${slot.focus === "Goleiro" ? "selected" : ""}>🧤 Goleiro (Ref, Pos, Alc, Seg, Esp)</option>
            `
                : `
              <option value="Ataque" ${slot.focus === "Ataque" ? "selected" : ""}>⚡ Ataque (Vel, Fin, Dri)</option>
              <option value="Meio" ${slot.focus === "Meio" ? "selected" : ""}>🧠 Meio-Campo (Pas, Dri, Fis)</option>
              <option value="Defesa" ${slot.focus === "Defesa" ? "selected" : ""}>🛡️ Defesa (Def, Fis, Sta)</option>
            `
            }
          </select>
        </div>
      `;
    }
  }

  // Renderizar Tabela
  const tbody = document.getElementById("trainingRosterBody");
  if (tbody) {
    tbody.innerHTML = "";

    const sortedSquad = [...validSquad].sort(
      (a, b) => (b.ovr ?? b.rating ?? 0) - (a.ovr ?? a.rating ?? 0),
    );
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

      const slotIndex = trainingSlots.findIndex(
        (s) => s.playerId === player.id.toString(),
      );

      let actionBtn = "";
      if (slotIndex !== -1) {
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
        <td><span style="font-weight: 800; color: #aaa;">${escapeHtml(player.aptitude?.[0] || "?")}</span></td>
        <td>${player.age} anos</td>
        <td><strong style="color: ${getRatingColor(pOvr)}; font-size: 1rem;">${Math.round(pOvr)}</strong></td>
        <td>${player.matchesPlayed || 0} jogos <span style="font-size: 0.7rem; color: #666; margin-left: 4px;">(${rhythm}%)</span></td>
        <td><strong style="color: ${getRatingColor(avg * 10)};">${avg.toFixed(1)}</strong></td>
        <td><span style="color: ${potentialColor}; font-weight: bold; font-size: 0.75rem;">${potential.toUpperCase()}</span></td>
        <td>${actionBtn}</td>
      `;
      tbody.appendChild(tr);
    });
  }

  // Event Listeners
  if (!trainingUsed) {
    // Escalar Jogador
    document.querySelectorAll(".slot-player-select").forEach((el) => {
      el.addEventListener("change", (e) => {
        const slotIdx = parseInt(e.target.dataset.slot, 10);
        trainingSlots[slotIdx].playerId = e.target.value || null;
        trainingSlots[slotIdx].focus = "Fisico"; // Reset do foco
        renderTraining();
      });
    });

    // Mudar Foco
    document.querySelectorAll(".slot-focus-select").forEach((el) => {
      el.addEventListener("change", (e) => {
        const slotIdx = parseInt(e.target.dataset.slot, 10);
        trainingSlots[slotIdx].focus = e.target.value;
      });
    });

    // Remover Jogador
    document.querySelectorAll(".slot-remove-btn").forEach((el) => {
      el.addEventListener("click", (e) => {
        const slotIdx = parseInt(e.target.dataset.slot, 10);
        trainingSlots[slotIdx].playerId = null;
        renderTraining();
      });
    });

    // Quick train Roster button
    document.querySelectorAll(".quick-train-btn").forEach((el) => {
      el.addEventListener("click", (e) => {
        const playerId = e.target.dataset.playerId;
        const firstEmptySlot = trainingSlots.findIndex((s) => !s.playerId);
        if (firstEmptySlot !== -1) {
          trainingSlots[firstEmptySlot].playerId = playerId;
          trainingSlots[firstEmptySlot].focus = "Fisico";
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

      const proceed = await showCustomModal(
        `Deseja iniciar a sessão semanal de treinos para os <strong>${selectedSlots.length}</strong> atletas escalados?<br><br><small style="color: #aaa;">Isso consumirá a sessão desta semana.</small>`,
        "confirm",
        "btn-primary",
      );

      if (proceed) {
        dbgToast("⚡ Simulando treinamentos...", "#f59e0b");
        const logs = runWeeklyTraining(squad, selectedSlots);

        // Registrar consumo no coach
        coach.trainingUsed = true;
        await Storage.saveCoachInfo(coach);
        await Storage.saveSquad(squad);

        // Criar modal de resultados extremamente premium
        let reportHtml = `
          <div style="text-align: center; max-width: 500px; max-height: 480px; overflow-y: auto; padding-right: 5px;">
          <div style="font-size: 2.5rem; margin-bottom: 10px;">⚡</div>
          <h2 style="color: #fff; margin-bottom: 20px; font-weight: 900; letter-spacing: -0.5px;">BOLETIM DE <span style="color: #f59e0b;">EVOLUÇÃO</span></h2>
        `;

        if (logs.length === 0) {
          reportHtml += `
            <p style="color: #bbb; line-height: 1.6; font-size: 0.95rem; margin-bottom: 20px;">
            A sessão de treinos foi concluída de forma regular. Os atletas trabalharam duro, mas nenhum obteve aumento de atributos significativo nesta rodada.<br><br>
            <span style="color: #666;">Continue mantendo-os ativos em partidas e sob rotina constante de treinos para aumentar as chances de evolução!</span>
            </p>
          `;
        } else {
          reportHtml += `
            <div style="display: flex; flex-direction: column; gap: 15px; text-align: left; margin-bottom: 20px;">
          `;

          logs.forEach((log) => {
            const p = squad.find((pl) => pl.id === log.playerId);
            const upgradedStatStrings = log.upgrades
              .map(
                (u) => `
              <div style="display: flex; justify-content: space-between; align-items: center; background: rgba(255,255,255,0.02); padding: 6px 12px; border-radius: 8px; font-size: 0.82rem; border: 1px solid rgba(255,255,255,0.03);">
                <span style="color: #aaa;">${u.label}</span>
              <span style="font-weight: 800; color: #00ff88;">${u.oldVal} ➔ ${u.newVal} <span style="font-size: 0.7rem; margin-left: 2px;">▲</span></span>
              </div>
            `,
              )
              .join("");

            reportHtml += `
              <div style="background: #111; border: 1px solid var(--border); border-radius: 12px; padding: 15px;">
                <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #222; padding-bottom: 8px; margin-bottom: 10px;">
                  <strong style="color: #fff; font-size: 0.95rem;">${escapeHtml(log.playerName)}</strong>
                  <span style="background: color-mix(in srgb, var(--accent) 12%, transparent); border: 1px solid color-mix(in srgb, var(--accent) 25%, transparent); color: var(--accent); padding: 2px 8px; border-radius: 8px; font-size: 0.7rem; font-weight: 900;">
                    OVR ${Math.round(p?.ovr ?? p?.rating ?? 75)}
                  </span>
                </div>
                <div style="display: flex; flex-direction: column; gap: 6px;">
                  ${upgradedStatStrings}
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

        // Limpar slots locais para a próxima vez
        trainingSlots.forEach((s) => (s.playerId = null));

        // Recarregar tela
        renderTraining();
        renderApp();
      }
    };
  }

  if (window.lucide) window.lucide.createIcons();
}

export async function renderFinances() {
  const container = document.getElementById("financeView");
  if (!container) return;

  const coachInfo = await Storage.getCoachInfo();
  if (!coachInfo) return;

  const budget = coachInfo.budget || 0;
  const history = (await Storage.getMatchHistory()) || [];
  const transactions = coachInfo.transactions || [];

  // Agrupa transações por tipo
  const revenues = transactions.filter((t) => t.type === "revenue");
  const expenses = transactions.filter((t) => t.type === "expense");
  const totalRevenue = revenues.reduce((s, t) => s + (t.amount || 0), 0);
  const totalExpense = expenses.reduce((s, t) => s + (t.amount || 0), 0);
  const balance = totalRevenue - totalExpense;
  const balanceColor = balance >= 0 ? "var(--accent)" : "#ff4444";

  const formatVal = (v) => {
    const isNegative = v < 0;
    const abs = Math.abs(v);
    const sign = isNegative ? "-" : "";
    if (abs >= 1e9) return `${sign}€${(abs / 1e9).toFixed(2)}B`;
    if (abs >= 1e6) return `${sign}€${(abs / 1e6).toFixed(2)}M`;
    if (abs >= 1e3) return `${sign}€${(abs / 1e3).toFixed(1)}K`;
    return `${sign}€${abs.toFixed(0)}`;
  };

  const statCard = (label, value, color, icon) => `
    <div style="background:#111; border:1px solid color-mix(in srgb, ${color} 22%, transparent); border-radius:14px; padding:22px 25px; display:flex; flex-direction:column; gap:8px; position:relative; overflow:hidden;">
      <div style="position:absolute; top:15px; right:18px; opacity:0.1; color:${color};"><i data-lucide="${icon}" style="width: 3.5rem; height: 3.5rem;"></i></div>
      <div style="font-size:0.75rem; color:#777; text-transform:uppercase; letter-spacing:1.5px; font-weight:800;">${label}</div>
      <div style="font-size:2rem; font-weight:900; color:${color}; letter-spacing:-0.5px;">${value}</div>
    </div>
  `;

  const txRow = (t) => {
    const isRev = t.type === "revenue";
    const color = isRev ? "var(--accent)" : "#ff4444";
    const sign = isRev ? "+" : "-";
    return `
      <div style="display:flex; align-items:center; justify-content:space-between; padding:14px 18px; background:#0d0d0d; border-radius:10px; border:1px solid #1a1a1a; transition: background 0.2s;" onmouseover="this.style.background='#151515'" onmouseout="this.style.background='#0d0d0d'">
        <div style="display:flex; align-items:center; gap:14px;">
          <div style="width:10px; height:10px; border-radius:50%; background:${color}; flex-shrink:0;"></div>
          <div>
            <div style="font-size:0.95rem; font-weight:700; color:#fff; letter-spacing:0.3px;">${escapeHtml(t.desc || "Transação")}</div>
            <div style="font-size:0.75rem; color:#666; margin-top:4px; font-weight:500;">${escapeHtml(t.date || "")}</div>
          </div>
        </div>
        <div style="font-size:1.1rem; font-weight:900; color:${color}; letter-spacing:0.5px;">${sign}${formatVal(t.amount || 0)}</div>
      </div>
    `;
  };

  const txList =
    transactions.length > 0
      ? [...transactions].reverse().map(txRow).join("")
      : `<div style="text-align:center; padding:40px; color:#666; font-size:0.95rem; font-weight:500; letter-spacing:0.5px;">Ainda não há registros financeiros contabilizados nesta temporada.</div>`;

  container.innerHTML = `
    <div style="max-width:1100px; margin:0 auto; padding:25px; display:flex; flex-direction:column; gap:24px;">

      <!-- Header -->
      <div style="display:flex; align-items:center; justify-content:space-between; background:#111; padding:22px 28px; border-radius:16px; border:1px solid var(--border);">
        <div style="display:flex; align-items:center; gap:16px;">
          <div style="width:56px; height:56px; background:rgba(34,211,238,0.1); border-radius:50%; display:flex; align-items:center; justify-content:center; border:1px solid rgba(34,211,238,0.25);">
            <i data-lucide="landmark" style="width:30px; height:30px; color:#22d3ee;"></i>
          </div>
          <div>
            <h1 style="margin:0; font-size:2rem; font-weight:900; color:#fff; letter-spacing:-0.5px;">Departamento Financeiro</h1>
            <div style="font-size:0.85rem; color:#666; margin-top:4px; text-transform:uppercase; letter-spacing:1.5px; font-weight:700;">Balanço Anual • ${escapeHtml(coachInfo.teamName || "")}</div>
          </div>
        </div>
        <button onclick="window.switchMainView('dashboard')" style="background:#1a1a1a; border:1px solid #333; color:#888; padding:12px 24px; border-radius:10px; cursor:pointer; font-size:0.85rem; font-weight:800; display:flex; align-items:center; gap:8px; transition:all 0.2s;" onmouseover="this.style.color='#fff'; this.style.borderColor='#555'; this.style.background='#222'" onmouseout="this.style.color='#888'; this.style.borderColor='#333'; this.style.background='#1a1a1a'">
          <i data-lucide="arrow-left" style="width: 1.1rem; height: 1.1rem;"></i> VOLTAR
        </button>
      </div>

      <!-- KPI Cards -->
      <div class="finance-kpi-grid">
        ${statCard("Orçamento Atual", formatVal(budget), "#22d3ee", "wallet")}
        ${statCard("Receitas (Entradas)", formatVal(totalRevenue), "var(--accent)", "trending-up")}
        ${statCard("Despesas (Saídas)", formatVal(totalExpense), "#ff4444", "trending-down")}
        ${statCard("Resultado Operacional", (balance >= 0 ? "+" : "") + formatVal(balance), balanceColor, "activity")}
      </div>

      <!-- Gráfico de Barra Simples (Receita vs Despesa) -->
      ${
        totalRevenue + totalExpense > 0
          ? `
      <div style="background:#111; border:1px solid var(--border); border-radius:14px; padding:22px 25px;">
        <h3 style="margin:0 0 20px 0; font-size:0.8rem; color:#777; text-transform:uppercase; letter-spacing:1.5px; font-weight:800;">Demonstrativo Gráfico</h3>
        <div style="display:flex; flex-direction:column; gap:12px;">
          <div style="display:flex; align-items:center; gap:14px;">
            <div style="font-size:0.85rem; color:var(--accent); width:85px; text-align:right; font-weight:800; letter-spacing:0.5px;">ENTRADAS</div>
            <div style="flex:1; background:#1a1a1a; border-radius:8px; height:32px; overflow:hidden;">
              <div style="height:100%; width:${totalRevenue + totalExpense > 0 ? Math.round((totalRevenue / (totalRevenue + totalExpense)) * 100) : 0}%; background:var(--accent); border-radius:8px; transition:width 0.8s ease; display:flex; align-items:center; padding-left:12px;">
                <span style="font-size:0.8rem; font-weight:900; color:#000;">${formatVal(totalRevenue)}</span>
              </div>
            </div>
          </div>
          <div style="display:flex; align-items:center; gap:14px;">
            <div style="font-size:0.85rem; color:#ff4444; width:85px; text-align:right; font-weight:800; letter-spacing:0.5px;">SAÍDAS</div>
            <div style="flex:1; background:#1a1a1a; border-radius:8px; height:32px; overflow:hidden;">
              <div style="height:100%; width:${totalRevenue + totalExpense > 0 ? Math.round((totalExpense / (totalRevenue + totalExpense)) * 100) : 0}%; background:#ff4444; border-radius:8px; transition:width 0.8s ease; display:flex; align-items:center; padding-left:12px;">
                <span style="font-size:0.8rem; font-weight:900; color:#fff;">${formatVal(totalExpense)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
      `
          : ""
      }

      <!-- Histórico de Transações -->
      <div style="background:#111; border:1px solid var(--border); border-radius:14px; padding:22px 25px; flex:1;">
        <h3 style="margin:0 0 18px 0; font-size:0.8rem; color:#777; text-transform:uppercase; letter-spacing:1.5px; font-weight:800;">Extrato de Transações</h3>
        <div style="display:flex; flex-direction:column; gap:10px; max-height:380px; overflow-y:auto; padding-right:6px;">
          ${txList}
        </div>
      </div>
    </div>
  `;

  if (window.lucide) window.lucide.createIcons();
}
