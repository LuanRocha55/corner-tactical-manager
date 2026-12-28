import {
  renderApp,
  renderTeamStats,
  renderTraining,
  renderFinances,
} from "./render.js";
import { setTableView } from "./uiTableView.js";
import { showToast } from "./uiUtils.js";
import { setBackButton } from "./backNav.js";

const KNOWN_VIEWS = new Set([
  "dashboard",
  "pitch",
  "table",
  "training",
  "league",
  "international",
  "transfer",
  "finance",
  "teamStats",
  "inbox",
  "simulation",
  "prematch",
  "postmatch",
  "playerDetail",
  "negotiation",
]);

let currentMainView = "dashboard";
let previousMainView = "dashboard";
const NON_RETURNABLE_VIEWS = new Set(["playerDetail", "negotiation", "simulation", "prematch", "postmatch"]);

export function getCurrentView() {
  return currentMainView;
}

export function getPreviousView() {
  return previousMainView;
}

export function resetViewState() {
  currentMainView = "dashboard";
  previousMainView = "dashboard";
}

// Destino do Voltar das telas de detalhe (perfil do jogador): a tela de onde se
// veio, ou o Painel. O rótulo do botão usa o mesmo valor (backNav.js).
export function getBackTarget(fallback = "dashboard") {
  return previousMainView &&
    previousMainView !== currentMainView &&
    !NON_RETURNABLE_VIEWS.has(previousMainView)
    ? previousMainView
    : fallback;
}

export function goBackView(fallback = "dashboard") {
  switchMainView(getBackTarget(fallback));
}

export function switchMainView(viewName, options = {}) {
  const resolvedView = KNOWN_VIEWS.has(viewName) ? viewName : "dashboard";
  if (typeof window !== "undefined") {
    window.switchMainView = switchMainView;
    window.goBackView = goBackView;
  }

  if (
    resolvedView !== currentMainView &&
    !NON_RETURNABLE_VIEWS.has(currentMainView)
  ) {
    previousMainView = currentMainView;
  }
  currentMainView = resolvedView;

  setTableView(resolvedView === "table");

  document.querySelectorAll("#globalNavBar .global-nav-btn").forEach((btn) => {
    const isActive = btn.dataset.nav === resolvedView;
    btn.classList.toggle("active", isActive);
    if (isActive) btn.setAttribute("aria-current", "page");
    else btn.removeAttribute("aria-current");
  });

  const pitch = document.getElementById("pitch");
  const table = document.getElementById("tableView");
  const sim = document.getElementById("simulationView");
  const preMatch = document.getElementById("preMatchView");
  const postMatch = document.getElementById("postMatchView");
  const dashboard = document.getElementById("dashboardView");
  const league = document.getElementById("leagueView");
  const international = document.getElementById("internationalView");
  const teamStats = document.getElementById("teamStatsView");
  const transfer = document.getElementById("transferView");
  const inbox = document.getElementById("inboxView");
  const playerDetail = document.getElementById("playerDetailView");
  const negotiation = document.getElementById("negotiationView");
  const training = document.getElementById("trainingView");
  const finance = document.getElementById("financeView");
  const bench = document.querySelector(".bottom-bench");
  const sidebar = document.getElementById("sidebar");
  const globalHeader = document.querySelector("#mainApp .app-header");
  const mainContent = document.querySelector(".main-content");

  if (pitch) pitch.style.display = "none";
  if (table) table.style.display = "none";
  if (sim) sim.style.display = "none";
  if (preMatch) preMatch.style.display = "none";
  if (postMatch) postMatch.style.display = "none";
  if (dashboard) dashboard.style.display = "none";
  if (league) league.style.display = "none";
  if (international) international.style.display = "none";
  if (teamStats) teamStats.style.display = "none";
  if (transfer) transfer.style.display = "none";
  if (inbox) inbox.style.display = "none";
  if (playerDetail) playerDetail.style.display = "none";
  if (negotiation) negotiation.style.display = "none";
  if (training) training.style.display = "none";
  if (finance) finance.style.display = "none";
  if (globalHeader) globalHeader.style.display = "flex";
  if (mainContent) {
    mainContent.style.overflowY = "auto";
    mainContent.style.padding = "25px";
    mainContent.scrollTop = 0;
  }

  const navPitch = document.getElementById("navPitchBtn");
  const navTable = document.getElementById("navTableBtn");
  const navTraining = document.getElementById("navTrainingBtn");

  if (navPitch) navPitch.className = "btn-secondary";
  if (navTable) navTable.className = "btn-secondary";
  if (navTraining) navTraining.className = "btn-secondary";

  const handleDynamicViewError = (err) => {
    console.error(`[Nav] Falha ao abrir ${resolvedView}:`, err);
    showToast(
      `Erro ao carregar tela: ${err?.message || "falha de rede"}`,
      "error",
      4500,
    );
  };

  let viewRenderPromise;
  if (resolvedView === "simulation") {
    if (sidebar) sidebar.style.display = "none";
    if (sim) sim.style.display = "block";
    if (bench) bench.style.display = "none";
    if (globalHeader) globalHeader.style.display = "none";
    if (mainContent) {
      mainContent.style.overflowY = "hidden";
      mainContent.style.padding = "0";
    }
  } else if (resolvedView === "prematch") {
    if (sidebar) sidebar.style.display = "none";
    if (preMatch) preMatch.style.display = "grid";
    if (bench) bench.style.display = "none";
    if (globalHeader) globalHeader.style.display = "none";
    if (mainContent) {
      mainContent.style.overflowY = "hidden";
      mainContent.style.padding = "0";
    }
  } else if (resolvedView === "postmatch") {
    if (sidebar) sidebar.style.display = "none";
    if (postMatch) postMatch.style.display = "grid";
    if (bench) bench.style.display = "none";
    if (globalHeader) globalHeader.style.display = "none";
    if (mainContent) {
      mainContent.style.overflowY = "hidden";
      mainContent.style.padding = "0";
    }
  } else if (resolvedView === "table") {
    if (sidebar) sidebar.style.display = "none";
    if (table) table.style.display = "block";
    if (bench) bench.style.display = "none";
    if (navTable) navTable.className = "btn-primary";
    renderApp();
  } else if (resolvedView === "pitch") {
    // Formação, Auto-escalar, PNG/JSON e radar só na Prancheta (C6 da rodada 2).
    if (sidebar) sidebar.style.display = "flex";
    if (pitch) pitch.style.display = "block";
    if (bench) bench.style.display = "flex";
    if (navPitch) navPitch.className = "btn-primary";
    renderApp();
  } else if (resolvedView === "training") {
    if (sidebar) sidebar.style.display = "none";
    if (training) training.style.display = "block";
    if (bench) bench.style.display = "none";
    if (navTraining) navTraining.className = "btn-primary";
    renderTraining();
  } else if (resolvedView === "league") {
    if (sidebar) sidebar.style.display = "none";
    if (league) league.style.display = "block";
    if (bench) bench.style.display = "none";
    renderApp();
    viewRenderPromise = import("../league/leagueRenderer.js")
      .then((m) => m.renderLeagueData())
      .catch(handleDynamicViewError);
  } else if (resolvedView === "international") {
    if (sidebar) sidebar.style.display = "none";
    if (international) international.style.display = "block";
    if (bench) bench.style.display = "none";
    import("../international/internationalUI.js")
      .then((m) => m.renderInternationalHub())
      .catch(handleDynamicViewError);
  } else if (resolvedView === "teamStats") {
    if (sidebar) sidebar.style.display = "none";
    if (teamStats) teamStats.style.display = "block";
    if (bench) bench.style.display = "none";
    renderTeamStats();
  } else if (resolvedView === "transfer") {
    if (sidebar) sidebar.style.display = "none";
    if (transfer) transfer.style.display = "block";
    if (bench) bench.style.display = "none";

    // Resetar abas do Mercado para Comprar por padrão
    const buySec = document.getElementById("marketBuySection");
    const sellSec = document.getElementById("marketSellSection");
    if (buySec) buySec.style.display = "grid";
    if (sellSec) sellSec.style.display = "none";
    const buyBtn = document.getElementById("transferTabBuyBtn");
    const sellBtn = document.getElementById("transferTabSellBtn");
    if (buyBtn) buyBtn.className = "btn-primary";
    if (sellBtn) sellBtn.className = "btn-secondary";
    setBackButton(document.getElementById("navTransferDashboardBtn"), "dashboard");

    import("../core/transferMarket.js")
      .then((m) => m.initTransferMarket())
      .catch(handleDynamicViewError);
  } else if (resolvedView === "negotiation") {
    if (sidebar) sidebar.style.display = "none";
    if (negotiation) negotiation.style.display = "block";
    if (bench) bench.style.display = "none";
  } else if (resolvedView === "inbox") {
    if (sidebar) sidebar.style.display = "none";
    if (inbox) inbox.style.display = "block";
    if (bench) bench.style.display = "none";

    import("./render.js")
      .then((m) =>
        m.renderInbox(options.selectedId ?? null, Boolean(options.showArchived)),
      )
      .catch(handleDynamicViewError);
  } else if (resolvedView === "playerDetail") {
    if (sidebar) sidebar.style.display = "none";
    if (playerDetail) {
      playerDetail.style.display = "block";
      playerDetail.innerHTML = "";
    }
    if (bench) bench.style.display = "none";
    if (globalHeader) globalHeader.style.display = "none";
    if (mainContent) {
      mainContent.style.overflowY = "auto";
      mainContent.style.padding = "0";
    }
  } else if (resolvedView === "finance") {
    if (sidebar) sidebar.style.display = "none";
    if (finance) finance.style.display = "block";
    if (bench) bench.style.display = "none";
    renderFinances();
  } else {
    if (sidebar) sidebar.style.display = "none";
    // Painel sem rolagem: ocupa a área abaixo do cabeçalho, como as telas da partida.
    if (dashboard) dashboard.style.display = "grid";
    if (bench) bench.style.display = "none";
    if (mainContent) {
      mainContent.style.overflowY = "hidden";
      mainContent.style.padding = "0";
    }
    renderApp();
  }
  // Mesa de negociação: prazos, respostas e a faixa do Mercado (docs/NEGOCIACAO.md).
  if (typeof window !== "undefined") {
    import("./negotiationView.js")
      .then((m) => m.onViewChange(resolvedView, options))
      .catch((err) => console.error("[Negociação]", err));
  }
  if (typeof window !== "undefined" && window.lucide) window.lucide.createIcons();
  return viewRenderPromise;
}

export function showScreen(screenId) {
  const screens = [
    "mainMenuScreen",
    "coachCreationScreen",
    "teamSelectionScreen",
    "mainApp",
  ];
  const resolvedScreen = screens.includes(screenId) ? screenId : "mainMenuScreen";
  if (resolvedScreen === "mainMenuScreen") {
    resetViewState();
  }
  screens.forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.style.display = id === resolvedScreen ? "flex" : "none";
  });
  if (typeof window !== "undefined" && window.lucide) window.lucide.createIcons();
}

if (typeof window !== "undefined") {
  window.switchMainView = switchMainView;
  window.goBackView = goBackView;
}
