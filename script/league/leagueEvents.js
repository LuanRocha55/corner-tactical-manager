import { Storage } from "../core/appStorage.js";
import { advanceSeason } from "../core/appCore.js";
import { escapeHtml } from "../core/appUtils.js";
import {
  renderLeagueData,
  renderContinental,
  renderCup,
  renderFixtures,
  renderSeasonHistory,
  renderLeagueScorers,
  updateLeagueState,
  selectedMonth,
  selectedRoundIndex,
  currentViewDivision,
} from "./leagueRenderer.js";
import { showCustomModal } from "../ui/uiModal.js";
import {
  simulateCurrentRound,
  autoInitLeague,
  createNewLeague,
  getAutoLeagueType,
  advanceCupPhase,
  advanceContinentalPhase,
} from "./leagueCore.js";

export const updateMonthUI = async () => {
  const data = await Storage.getLeagueData();
  const offset = (data && data.startMonth) || 0;
  const monthDisplay = document.getElementById("currentMonthDisplay");
  const monthNames = [
    "Janeiro",
    "Fevereiro",
    "Março",
    "Abril",
    "Maio",
    "Junho",
    "Julho",
    "Agosto",
    "Setembro",
    "Outubro",
    "Novembro",
    "Dezembro",
  ];

  if (monthDisplay) {
    const actualMonthIdx = (offset + selectedMonth) % 12;
    monthDisplay.innerText = monthNames[actualMonthIdx];
  }
};

let _leagueEventsInitialized = false;
let _leagueActionInFlight = false;

export function initLeagueEvents() {
  if (_leagueEventsInitialized) return;
  _leagueEventsInitialized = true;

  const tabTournament = document.getElementById("tabTournament");
  const tabFixtures = document.getElementById("tabFixtures");
  const tabStats = document.getElementById("tabStats");
  const tabHistory = document.getElementById("tabHistory");

  const subTabLeague = document.getElementById("subTabLeague");
  const subTabCup = document.getElementById("subTabCup");
  const subTabContinental = document.getElementById("subTabContinental");
  const tournamentSubNav = document.getElementById("tournamentSubNav");

  const contentStandings = document.getElementById("leagueStandingsContent");
  const contentCup = document.getElementById("leagueCupContent");
  const contentContinental = document.getElementById("leagueContinentalContent");
  const contentFixtures = document.getElementById("leagueFixturesContent");
  const contentStats = document.getElementById("leagueStatsContent");
  const contentHistory = document.getElementById("leagueHistoryContent");

  const statsFilter = document.getElementById("statsCompFilter");

  if (!tabTournament) return;

  const clearTabs = () => {
    [tabTournament, tabFixtures, tabStats, tabHistory].forEach((t) => {
      if (t) t.classList.remove("active");
    });
    [
      contentStandings,
      contentCup,
      contentContinental,
      contentFixtures,
      contentStats,
      contentHistory,
    ].forEach((c) => {
      if (c) c.style.display = "none";
    });
    if (tournamentSubNav) tournamentSubNav.style.display = "none";
  };

  const clearSubTabs = () => {
    [subTabLeague, subTabCup, subTabContinental].forEach((t) => {
      if (t) t.classList.remove("active");
    });
    [contentStandings, contentCup, contentContinental].forEach((c) => {
      if (c) c.style.display = "none";
    });
  };

  const activateSubTab = (tab, content, renderFn) => {
    clearSubTabs();
    if (tab) tab.classList.add("active");
    if (content) content.style.display = "block";
    if (renderFn) renderFn();
  };

  tabTournament.onclick = () => {
    clearTabs();
    tabTournament.classList.add("active");
    if (tournamentSubNav) tournamentSubNav.style.display = "grid";
    activateSubTab(subTabLeague, contentStandings, renderLeagueData);
  };

  if (subTabLeague)
    subTabLeague.onclick = () =>
      activateSubTab(subTabLeague, contentStandings, renderLeagueData);
  if (subTabCup)
    subTabCup.onclick = () => activateSubTab(subTabCup, contentCup, renderCup);
  if (subTabContinental)
    subTabContinental.onclick = () =>
      activateSubTab(subTabContinental, contentContinental, renderContinental);

  if (tabFixtures) {
    tabFixtures.onclick = () => {
      clearTabs();
      tabFixtures.classList.add("active");
      if (contentFixtures) contentFixtures.style.display = "block";
      renderFixtures(true);
    };
  }

  if (tabStats) {
    tabStats.onclick = () => {
      clearTabs();
      tabStats.classList.add("active");
      if (contentStats) contentStats.style.display = "block";
      renderLeagueScorers();
    };
  }

  if (statsFilter) {
    statsFilter.onchange = () => renderLeagueScorers();
  }

  const divSelect = document.getElementById("leagueDivisionSelect");
  if (divSelect) {
    divSelect.addEventListener("change", (e) => {
      updateLeagueState({
        currentViewDivision: parseInt(e.target.value, 10) || 0,
      });
      renderLeagueData();
    });
  }

  const monthNav = document.getElementById("monthNavigation");
  const viewModeSelect = document.getElementById("fixtureViewMode");
  const roundControl = document.getElementById("fixtureRoundControl");
  const prevRoundBtn = document.getElementById("prevRoundBtn");
  const nextRoundBtn = document.getElementById("nextRoundBtn");

  if (viewModeSelect) {
    viewModeSelect.addEventListener("change", (e) => {
      updateLeagueState({ fixtureViewMode: e.target.value });
      if (e.target.value === "month") {
        if (monthNav) monthNav.style.display = "flex";
        if (roundControl) roundControl.style.display = "none";
      } else {
        if (monthNav) monthNav.style.display = "none";
        if (roundControl) roundControl.style.display = "flex";
      }
      renderFixtures();
    });
  }

  document.getElementById("prevMonthBtn")?.addEventListener("click", () => {
    let newMonth = selectedMonth - 1;
    if (newMonth < 0) newMonth = 11;
    updateLeagueState({ selectedMonth: newMonth });
    updateMonthUI();
    renderFixtures();
  });

  document.getElementById("nextMonthBtn")?.addEventListener("click", () => {
    let newMonth = selectedMonth + 1;
    if (newMonth > 11) newMonth = 0;
    updateLeagueState({ selectedMonth: newMonth });
    updateMonthUI();
    renderFixtures();
  });

  updateMonthUI();

  if (prevRoundBtn) {
    prevRoundBtn.addEventListener("click", () => {
      if (selectedRoundIndex > 0) {
        updateLeagueState({ selectedRoundIndex: selectedRoundIndex - 1 });
        renderFixtures();
      }
    });
  }

  if (nextRoundBtn) {
    nextRoundBtn.addEventListener("click", async () => {
      const data = await Storage.getLeagueData();
      const currentDiv =
        data?.divisions?.[currentViewDivision] || data?.divisions?.[0];
      const totalRounds = currentDiv?.rounds?.length || 0;
      if (selectedRoundIndex < totalRounds - 1) {
        updateLeagueState({ selectedRoundIndex: selectedRoundIndex + 1 });
        renderFixtures();
      }
    });
  }

  if (tabHistory) {
    tabHistory.onclick = () => {
      clearTabs();
      tabHistory.classList.add("active");
      if (contentHistory) contentHistory.style.display = "block";
      renderSeasonHistory();
    };
  }

  const simRoundBtn = document.getElementById("simRoundBtn");
  if (simRoundBtn) {
    simRoundBtn.onclick = async () => {
      if (_leagueActionInFlight) return;
      _leagueActionInFlight = true;
      simRoundBtn.disabled = true;
      try {
        const notice = await simulateCurrentRound(false);
        await renderLeagueData();
        if (notice) {
          await showCustomModal(notice, "alert", "btn-primary");
        }
      } finally {
        _leagueActionInFlight = false;
        simRoundBtn.disabled = false;
      }
    };
  }

  const simCupBtn = document.getElementById("simCupBtn");
  if (simCupBtn) {
    simCupBtn.onclick = async () => {
      if (_leagueActionInFlight) return;
      _leagueActionInFlight = true;
      simCupBtn.disabled = true;
      try {
        const data = await Storage.getLeagueData();
        if (!data || !data.cup) return;
        if (data.cup.finished) {
          showCustomModal("A Copa já terminou!", "alert", "btn-warning");
          return;
        }
        const ok = advanceCupPhase(data);
        if (ok) {
          await Storage.saveLeagueData(data);
          renderCup();
          if (data.cup.finished) {
            showCustomModal(
              "GRANDE FINAL ENCERRADA! O Campeão foi definido!",
              "alert",
              "btn-warning",
            );
          } else {
            showCustomModal(
              "Fase da Copa simulada! Veja quem passou para a próxima fase.",
              "alert",
              "btn-primary",
            );
          }
        }
      } finally {
        _leagueActionInFlight = false;
        simCupBtn.disabled = false;
      }
    };
  }

  const simContinentalBtn = document.getElementById("simContinentalBtn");
  if (simContinentalBtn) {
    simContinentalBtn.onclick = async () => {
      if (_leagueActionInFlight) return;
      _leagueActionInFlight = true;
      simContinentalBtn.disabled = true;
      try {
        const data = await Storage.getLeagueData();
        if (!data || !data.continentalCup) return;
        if (data.continentalCup.finished) {
          showCustomModal("O torneio já terminou!", "alert", "btn-warning");
          return;
        }
        const ok = advanceContinentalPhase(data);
        if (ok) {
          await Storage.saveLeagueData(data);
          renderContinental();
          if (data.continentalCup.finished) {
            showCustomModal(
              "A GRANDE FINAL FOI DECIDIDA! O Campeão Continental foi coroado!",
              "alert",
              "btn-warning",
            );
          } else {
            showCustomModal(
              "Fase Continental simulada! Veja os resultados atualizados.",
              "alert",
              "btn-primary",
            );
          }
        }
      } finally {
        _leagueActionInFlight = false;
        simContinentalBtn.disabled = false;
      }
    };
  }

  const nextSeasonBtn = document.getElementById("nextSeasonBtn");
  if (nextSeasonBtn) {
    nextSeasonBtn.onclick = async () => {
      if (_leagueActionInFlight) return;
      _leagueActionInFlight = true;
      nextSeasonBtn.disabled = true;
      try {
        const proceed = await showCustomModal(
          "Avançar para a próxima temporada? Isso envelhecerá os jogadores, jovens podem evoluir, veteranos podem declinar ou se aposentar, e uma nova Liga será gerada.",
          "confirm",
          "btn-primary",
        );
        if (!proceed) return;

        const currentData = await Storage.getLeagueData();
        if (!currentData) return;

        let leagueWinner = "Nenhum";
        let cupWinnerName = "Nenhum";
        let topScorerStr = "Nenhum";

        const topDiv = currentData.divisions
          ? currentData.divisions[0]
          : currentData;
        topDiv.table.sort((a, b) => {
          if (b.pts !== a.pts) return b.pts - a.pts;
          if (b.w !== a.w) return b.w - a.w;
          if (b.gd !== a.gd) return b.gd - a.gd;
          return b.gf - a.gf;
        });

        leagueWinner = topDiv.table[0]?.name || "Nenhum";

        const qualifiedIds = (topDiv.table || []).slice(0, 4).map((t) => t.id);

        if (currentData.cup?.winner) {
          const cWinnerId = currentData.cup.winner;
          const allDivTeams = (currentData.divisions || []).flatMap((d) => d.table);
          const cWinnerObj =
            allDivTeams.find((t) => t.id === cWinnerId) ||
            currentData.cup.teams?.find((t) => t.id === cWinnerId);
          if (cWinnerObj) cupWinnerName = cWinnerObj.name;
          if (!qualifiedIds.includes(cWinnerId)) qualifiedIds.push(cWinnerId);
        }

        if (currentData.continentalCup?.winner) {
          const contWinnerId = currentData.continentalCup.winner;
          if (!qualifiedIds.includes(contWinnerId))
            qualifiedIds.push(contWinnerId);
        }

        if (currentData.scorers) {
          const scorersArr = Object.values(currentData.scorers).sort(
            (a, b) => b.goals - a.goals,
          );
          if (scorersArr.length > 0) {
            topScorerStr = `${scorersArr[0].name} (${scorersArr[0].team}) - ${scorersArr[0].goals} gols`;
          }
        }

        const baseYear = Number(currentData.baseYear) || Number.parseInt(currentData.seasonName, 10) ||
          (currentData.startMonth === 7 ? 2025 : 2026);
        if (currentData.baseYear !== baseYear) {
          currentData.baseYear = baseYear;
          await Storage.saveLeagueData(currentData);
        }
        const evolutionLog = await advanceSeason({ showModal: false, league: currentData });
        const history = (await Storage.getSeasonHistory()) || [];
        if (!history.some((entry) => entry.baseYear === baseYear)) {
          history.push({
            season: history.length + 1,
            baseYear,
            leagueWinner,
            cupWinner: cupWinnerName,
            topScorer: topScorerStr,
          });
          await Storage.saveSeasonHistory(history);
        }

        const leagueType = currentData.type || (await getAutoLeagueType());
        const gender = currentData.gender || "male";

        await createNewLeague(
          leagueType,
          currentData.divisions,
          gender,
          qualifiedIds,
        );

        let reportHTML = `
          <div style="text-align: center; margin-bottom: 20px;">
            <h2 style="color: var(--warning); margin: 0;"><svg class="ui-svg-icon" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M8 4h8v5a4 4 0 0 1-8 0V4zM8 6H5v2a3 3 0 0 0 3 3M16 6h3v2a3 3 0 0 1-3 3M12 13v4M9 20h6M10 17h4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg> Fim de Temporada!</h2>
            <p style="color: #ccc; font-size: 0.9rem; margin-top: 5px;">Confira o resumo do ano no futebol nacional.</p>
          </div>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px; margin-bottom: 20px;">
            <div style="background: #1a1a1a; padding: 15px; border-radius: 8px; border: 1px solid #333; text-align: center;">
                <h4 style="color: #888; margin: 0 0 10px 0; font-size: 0.8rem; text-transform: uppercase;">Campeão da Liga</h4>
                <div style="font-size: 1.1rem; font-weight: bold; color: var(--accent);">${escapeHtml(leagueWinner)}</div>
            </div>
            <div style="background: #1a1a1a; padding: 15px; border-radius: 8px; border: 1px solid #333; text-align: center;">
                <h4 style="color: #888; margin: 0 0 10px 0; font-size: 0.8rem; text-transform: uppercase;">Campeão da Copa</h4>
                <div style="font-size: 1.1rem; font-weight: bold; color: var(--warning);">${escapeHtml(cupWinnerName)}</div>
            </div>
            <div style="background: #1a1a1a; padding: 15px; border-radius: 8px; border: 1px solid #333; text-align: center; grid-column: 1 / span 2;">
                <h4 style="color: #888; margin: 0 0 10px 0; font-size: 0.8rem; text-transform: uppercase;">Artilheiro do Ano</h4>
                <div style="font-size: 1rem; font-weight: bold; color: #00aaff;">${escapeHtml(topScorerStr)}</div>
            </div>
          </div>
          <h4 style="color: var(--accent); margin-bottom: 10px; border-bottom: 1px solid #333; padding-bottom: 5px; font-size: 0.9rem;">Evolução do Elenco (Relatório Técnico)</h4>
          <div style="max-height: 200px; overflow-y: auto; text-align: left; font-size: 0.85rem; background: #1a1a1a; padding: 10px; border-radius: 8px;">
        `;
        if (evolutionLog.length > 0) {
          reportHTML += evolutionLog
            .map(
              (log) =>
                `<div style="padding: 8px 5px; border-bottom: 1px solid #333;">${log}</div>`,
            )
            .join("");
        } else {
          reportHTML += `<div style="padding: 8px 5px;">A temporada virou, mas nenhuma mudança drástica ocorreu no elenco.</div>`;
        }
        reportHTML += `</div>`;

        await showCustomModal(reportHTML, "alert", "btn-primary");
        renderLeagueData();
      } finally {
        _leagueActionInFlight = false;
        nextSeasonBtn.disabled = false;
      }
    };
  }

  const newLeagueBtn = document.getElementById("newLeagueBtn");
  if (newLeagueBtn) {
    newLeagueBtn.onclick = async () => {
      if (_leagueActionInFlight) return;
      _leagueActionInFlight = true;
      newLeagueBtn.disabled = true;
      newLeagueBtn.innerText = "GERANDO...";
      try {
        const existing = await Storage.getLeagueData();
        if (existing) {
          const proceed = await showCustomModal(
            "Já existe um campeonato ativo nesta carreira. Deseja gerar um novo?",
            "confirm",
            "btn-danger",
          );
          if (!proceed) return;
        }
        await autoInitLeague();
        await renderLeagueData();
        showCustomModal("Campeonatos gerados com sucesso!", "alert", "btn-primary");
      } catch (e) {
        console.error(e);
        showCustomModal(
          "Erro ao gerar campeonato: " + escapeHtml(e.message),
          "alert",
          "btn-danger",
        );
      } finally {
        _leagueActionInFlight = false;
        newLeagueBtn.disabled = false;
        newLeagueBtn.innerText = "GERAR CAMPEONATO";
      }
    };
  }
}
