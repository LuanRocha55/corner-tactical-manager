import { dbgToast, showToast } from "./uiUtils.js";
import { highlightZones, clearZones } from "./zones.js";
import { switchMainView, showScreen } from "./views.js";
import { handleSubstitution, initDragAndDrop } from "./dragDrop.js";
import {
  renderApp,
  render,
  renderBench,
  renderMatchHistory,
  renderTeamStats,
  renderPitchPlayers,
  updateTeamStatsUI,
  renderTeamChemistry,
  updateDashboardCoach,
} from "./render.js";

import {
  squad,
  formations,
  ALL_POSITIONS,
  initSystem,
  performSwap,
  downloadJSON,
  resetFormationAlignment,
  calculateOVR,
  saveToLocal,
  healSquad,
  matchHistory,
  matchInfo,
  ensureCaptain,
} from "../core/appCore.js";
import {
  getEfootballPosition,
  checkPositionFit,
  swapTitulares,
  handlePlayerMove,
  autoFillTeam,
} from "../tactics/pitchTactics.js";
import { openMatchSimulation } from "../simulation/simMain.js";
import {
  getRatingColor,
  getStarsHTML,
  getFormHTML,
  getMatchStatusHTML,
  drawRadar,
  normalizeTeamName,
} from "./uiGraphics.js";
import { showCustomModal } from "./uiModal.js";
import { backButtonInner } from "./backNav.js";
import { normalizeStr, escapeHtml } from "../core/appUtils.js";
import { initEditorEvents, openMenu } from "../player/playerEditor.js";
import {
  initTableEvents,
  isTableView,
  renderTable,
  setTableView,
} from "./uiTableView.js";
import { initLeagueEvents, autoInitLeague } from "../league/leagueMain.js";
import { renderLeagueData } from "../league/leagueRenderer.js";
import { Storage } from "../core/appStorage.js";
import { generateSeed, setCareerSeed } from "../core/rng.js";
import { assignInitialContracts } from "../core/financeEngine.js";
import {
  getTeamBadge,
  getCompetitionBadge,
  getInstantTeamBadgeUrl,
  getTeamBadgeFallbackUrls,
  getInstantLeagueBadgeUrl,
  getLeagueBadgeFallbackUrls,
} from "../core/badgeService.js";
import {
  getLeagueInfo,
  getLeagueDisplayName,
  isFemaleLeague,
  matchesLeagueSearch,
} from "../core/leagueCatalog.js";
import {
  buildGlobalSquadsFromDataset,
  syncLeagueClubsWithAPI,
} from "../core/squadSync.js";

let _badgeCache = JSON.parse(localStorage.getItem("fut_badge_cache") || "{}");
let _leagueBadgeMap = JSON.parse(
  localStorage.getItem("fut_league_logo_cache") || "{}",
);
if (Object.keys(_leagueBadgeMap).length === 0) _leagueBadgeMap = null;
let _pendingLeagueFetch = null;

const LEAGUE_COLORS = {
  "Premier League": "#3d195b",
  "English Premier League": "#3d195b",
  "Barclays WSL": "#3d195b",
  "LaLiga EA Sports": "#ee2e31",
  "Spanish La Liga": "#ee2e31",
  "Liga F": "#ee2e31",
  Bundesliga: "#d90429",
  "German Bundesliga": "#d90429",
  GPFBL: "#d90429",
  "Serie A TIM": "#02c39a",
  "Italian Serie A": "#02c39a",
  "Ligue 1 Uber Eats": "#f9c200",
  "French Ligue 1": "#f9c200",
  "Arkema PL": "#f9c200",
  "Brasileirão Série A": "#009c3b",
  "Brazilian Serie A": "#009c3b",
  "Brasileirão Série B": "#fdd835",
  NWSL: "#0077c8",
  "Copa Libertadores": "#ffb703",
  "Copa Sudamericana": "#fb8500",
  "UEFA Champions League": "#003399",
};

const LEAGUE_ICON_NAMES = {
  "Premier League": "crown",
  "LaLiga EA Sports": "trophy",
  Bundesliga: "shield",
  "Serie A TIM": "star",
  "Ligue 1 Uber Eats": "gem",
  "Brasileirão Série A": "trophy",
};

let _setupSyncWired = false;
function wireSetupSyncInputs() {
  if (_setupSyncWired || typeof document === "undefined") return;
  const patchInput = document.getElementById("setupGlobalPatchInput");
  const patchLabel = document.getElementById("setupGlobalPatchLabel");
  if (!patchInput) return;
  _setupSyncWired = true;

  document.querySelectorAll('input[name="setupSquadSyncMode"]').forEach((radio) => {
    radio.addEventListener("change", () => {
      if (radio.checked && radio.value === "custom_patch") {
        patchInput.click();
      }
    });
  });

  patchInput.addEventListener("change", () => {
    const file = patchInput.files?.[0];
    if (patchLabel) {
      patchLabel.textContent = file
        ? `Selecionado: ${file.name}`
        : "Arquivo .CSV ou .JSON multi-clube";
      patchLabel.style.color = file ? "var(--accent)" : "#888";
    }
  });
}

export async function loadTeams() {
  wireSetupSyncInputs();
  try {
    const teams = await Storage.getTeamsList();
    if (!teams || teams.length === 0) throw new Error("Lista de times vazia.");

    const teamSelect = document.getElementById("teamSelect");
    const simOpponentSelect = document.getElementById("simOpponentSelect");

    if (teamSelect) {
      teamSelect.innerHTML = "";
      teams
        .sort((a, b) => a.name.localeCompare(b.name))
        .forEach((t) => {
          const opt = document.createElement("option");
          opt.value = t.file;
          opt.innerText = t.name;
          teamSelect.appendChild(opt);
        });
      teamSelect.value = (await Storage.getCurrentTeamFile()) || "vasco.json";
    }

    if (simOpponentSelect) {
      simOpponentSelect.innerHTML =
        '<option value="generic">Adversário Genérico (OVR 65)</option>';
      const sortedTeams = teams.sort((a, b) => a.name.localeCompare(b.name));
      sortedTeams.forEach((t) => {
        const opt = document.createElement("option");
        opt.value = t.file;
        opt.innerText = `${t.name} (${t.league ? getLeagueDisplayName(t.league) : "Extra"})`;
        simOpponentSelect.appendChild(opt);
      });

      const setupTeamSelect = document.getElementById("setupTeamSelect");
      if (setupTeamSelect) {
        setupTeamSelect.innerHTML =
          '<option value="">-- Selecione um Clube --</option>';

        const leagues = {};
        sortedTeams.forEach((t) => {
          const leagueName = t.league || "Outros";
          if (!leagues[leagueName]) leagues[leagueName] = [];
          leagues[leagueName].push(t);
        });

        Object.keys(leagues)
          .sort((a, b) =>
            getLeagueDisplayName(a).localeCompare(getLeagueDisplayName(b), "pt-BR"),
          )
          .forEach((league) => {
            const group = document.createElement("optgroup");
            group.label = getLeagueDisplayName(league).toUpperCase();
            leagues[league].forEach((t) => {
              const opt = document.createElement("option");
              opt.value = t.file;
              opt.innerText = t.name;
              group.appendChild(opt);
            });
            setupTeamSelect.appendChild(group);
          });
      }
    }
    return teams;
  } catch (error) {
    console.error("Erro ao carregar lista de times:", error);
    return [];
  }
}

export async function fetchTeamBadge(teamName, leagueName = "") {
  return await getTeamBadge(teamName, leagueName);
}

export async function getLeagueBadgeMap() {
  // Agora o badgeService lida com isso individualmente ou via cache central
  return {};
}

function showImgWithFallback(img) {
  if (!img) return;
  const fallback = img.nextElementSibling;
  if (img.naturalWidth > 1) {
    img.style.display = "block";
    if (fallback) fallback.style.display = "none";
  } else {
    img.style.display = "none";
    if (fallback) fallback.style.display = "flex";
  }
}

function getTriedUrlsSet(img) {
  try {
    return new Set(JSON.parse(img.dataset.triedUrls || "[]"));
  } catch {
    return new Set();
  }
}

function recordTriedUrl(img, url) {
  const set = getTriedUrlsSet(img);
  if (url) set.add(url);
  img.dataset.triedUrls = JSON.stringify(Array.from(set));
  return set;
}

async function advanceTeamBadgeFallback(img) {
  if (!img || !img.isConnected) return;
  const currentSrc = img.getAttribute("src") || "";
  const tried = recordTriedUrl(img, currentSrc);
  const name = img.dataset.name;
  const league = img.dataset.league || "";
  const candidates = getTeamBadgeFallbackUrls(name);
  const nextInstant = candidates.find((u) => !tried.has(u));
  if (nextInstant) {
    img.src = nextInstant;
    return;
  }
  if (img.dataset.asyncTried === "1") return;
  img.dataset.asyncTried = "1";
  const asyncUrl = await getTeamBadge(name, league, { skipInstant: true });
  if (asyncUrl && img.isConnected && !getTriedUrlsSet(img).has(asyncUrl)) {
    img.src = asyncUrl;
  }
}

async function advanceLeagueLogoFallback(img) {
  if (!img || !img.isConnected) return;
  const currentSrc = img.getAttribute("src") || "";
  const tried = recordTriedUrl(img, currentSrc);
  const name = img.dataset.league;
  const candidates = getLeagueBadgeFallbackUrls(name);
  const nextInstant = candidates.find((u) => !tried.has(u));
  if (nextInstant) {
    img.src = nextInstant;
    return;
  }
  if (img.dataset.asyncTried === "1") return;
  img.dataset.asyncTried = "1";
  const asyncUrl = await getCompetitionBadge(name, { skipInstant: true });
  if (asyncUrl && img.isConnected && !getTriedUrlsSet(img).has(asyncUrl)) {
    img.src = asyncUrl;
  }
}

function wireBadgeImg(img, onFail) {
  if (!img || img.dataset.badgeWired === "1") return;
  img.dataset.badgeWired = "1";
  img.addEventListener("load", () => {
    if (img.naturalWidth > 1) {
      showImgWithFallback(img);
    } else {
      img.style.display = "none";
      if (img.nextElementSibling) img.nextElementSibling.style.display = "flex";
      onFail(img);
    }
  });
  img.addEventListener("error", () => {
    img.style.display = "none";
    if (img.nextElementSibling) img.nextElementSibling.style.display = "flex";
    onFail(img);
  });

  if (img.getAttribute("src") && img.complete) {
    if (img.naturalWidth > 1) {
      showImgWithFallback(img);
    } else {
      onFail(img);
    }
  }
}

export function loadBadgesLazy() {
  const imgs = document.querySelectorAll(".team-badge-img[data-name]");
  const queueImage = (img) => {
    wireBadgeImg(img, advanceTeamBadgeFallback);
    const name = img.dataset.name;
    const league = img.dataset.league || "";
    const skipInstant = img.dataset.instantFailed === "1";
    if (!skipInstant && img.getAttribute("src")) return;
    if (img.dataset.loaded) return;
    img.dataset.loaded = "1";
    getTeamBadge(name, league, { skipInstant }).then((url) => {
      if (url && img.isConnected && !getTriedUrlsSet(img).has(url)) {
        img.dataset.instantFailed = "0";
        img.src = url;
      }
    });
  };

  if (typeof IntersectionObserver === "undefined") {
    imgs.forEach(queueImage);
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        observer.unobserve(entry.target);
        queueImage(entry.target);
      });
    },
    { rootMargin: "150px" },
  );
  imgs.forEach((img) => observer.observe(img));
}

export function loadLeagueLogosLazy() {
  const imgs = document.querySelectorAll(".league-logo-img[data-league]");
  imgs.forEach(async (img) => {
    wireBadgeImg(img, advanceLeagueLogoFallback);
    const skipInstant = img.dataset.instantFailed === "1";
    if (!skipInstant && img.getAttribute("src")) return;
    if (img.dataset.loaded) return;
    img.dataset.loaded = "1";
    const name = img.dataset.league;
    const url = await getCompetitionBadge(name, { skipInstant });
    if (url && img.isConnected && !getTriedUrlsSet(img).has(url)) {
      img.dataset.instantFailed = "0";
      img.src = url;
    }
  });
}

export function renderVisualTeams(teams) {
  const container = document.getElementById("teamSelectionScreen");
  if (!container) return;

  if (!teams || teams.length === 0) {
    dbgToast("Lista de times está vazia. Verifique data/teamsList.json", "#8b4000");
    console.error("renderVisualTeams: teams list is empty");
    return;
  }

  const leagues = {};
  teams.forEach((t) => {
    const l = t.league || "Outros";
    if (!leagues[l]) leagues[l] = [];
    leagues[l].push(t);
  });
  const leagueNames = Object.keys(leagues);

  const maleLeaguesCount = leagueNames.filter((l) => !isFemaleLeague(l)).length;
  const femaleLeaguesCount = leagueNames.filter((l) => isFemaleLeague(l)).length;
  const maleTeamsCount = leagueNames
    .filter((l) => !isFemaleLeague(l))
    .reduce((sum, l) => sum + leagues[l].length, 0);
  const femaleTeamsCount = leagueNames
    .filter((l) => isFemaleLeague(l))
    .reduce((sum, l) => sum + leagues[l].length, 0);

  function renderStepper(activeStep) {
    const steps = [
      { id: 1, label: "1. Modalidade" },
      { id: 2, label: "2. Campeonato" },
      { id: 3, label: "3. Clube" },
    ];
    return `
      <div class="ts-stepper" aria-label="Etapas de seleção">
        ${steps
          .map((s, idx) => {
            const cls =
              s.id < activeStep ? "done" : s.id === activeStep ? "active" : "";
            const sep = idx < steps.length - 1 ? '<span class="ts-step-sep">→</span>' : "";
            return `<span class="ts-step ${cls}">${s.label}</span>${sep}`;
          })
          .join("")}
      </div>
    `;
  }

  function showGenderSelection() {
    container.innerHTML = `
      <div class="ts-screen-wrap">
        <div class="ts-gender-wrap">
          ${renderStepper(1)}
          <div class="ts-gender-header">
            <h1 class="ts-title">SELECIONE A <span class="text-accent">MODALIDADE</span></h1>
            <p class="ts-subtitle">Escolha o universo do futebol que deseja comandar nesta carreira</p>
          </div>

          <div class="ts-gender-grid">
            <div id="selectMaleBtn" class="ts-gender-card ts-gender-card--male" role="button" tabindex="0">
              <div class="ts-gender-icon-ring">
                <i data-lucide="users" style="width:38px;height:38px;"></i>
              </div>
              <div style="pointer-events:none;">
                <h2 class="ts-gender-card-title">MASCULINO</h2>
                <p class="ts-gender-card-desc">Ligas tradicionais, Champions, Libertadores e Brasileirão</p>
              </div>
              <div class="ts-gender-meta">${maleLeaguesCount} ${maleLeaguesCount === 1 ? "liga" : "ligas"} • ${maleTeamsCount} ${maleTeamsCount === 1 ? "clube" : "clubes"}</div>
              <span class="ts-gender-cta">Explorar Ligas →</span>
            </div>

            <div id="selectFemaleBtn" class="ts-gender-card ts-gender-card--female" role="button" tabindex="0">
              <div class="ts-gender-icon-ring">
                <i data-lucide="star" style="width:38px;height:38px;"></i>
              </div>
              <div style="pointer-events:none;">
                <h2 class="ts-gender-card-title">FEMININO</h2>
                <p class="ts-gender-card-desc">NWSL, Barclays WSL, Liga F e estrelas mundiais</p>
              </div>
              <div class="ts-gender-meta">${femaleLeaguesCount} ${femaleLeaguesCount === 1 ? "liga" : "ligas"} • ${femaleTeamsCount} ${femaleTeamsCount === 1 ? "clube" : "clubes"}</div>
              <span class="ts-gender-cta">Explorar Ligas →</span>
            </div>
          </div>

          <button id="backToCoachBtnSelect" type="button" class="ts-back-btn btn-back" data-back-to="coachProfile">${backButtonInner("coachProfile")}</button>
        </div>
      </div>
    `;

    if (window.lucide) window.lucide.createIcons();

    document.getElementById("backToCoachBtnSelect").onclick = (e) => {
      e.preventDefault();
      showScreen("coachCreationScreen");
    };

    const maleBtn = document.getElementById("selectMaleBtn");
    maleBtn.onclick = (e) => {
      e.preventDefault();
      dbgToast("Abrindo Universo Masculino...", "var(--accent)");
      showLeagueGrid("male");
    };

    const femaleBtn = document.getElementById("selectFemaleBtn");
    femaleBtn.onclick = (e) => {
      e.preventDefault();
      dbgToast("Abrindo Universo Feminino...", "#f43f5e");
      showLeagueGrid("female");
    };
  }

  // ── TELA 1: Seleção de Campeonato ─────────────────────────────────────
  function showLeagueGrid(gender = "male") {
    const accentHex = gender === "female" ? "#f43f5e" : "var(--accent)";
    container.innerHTML = `
      <div class="ts-screen-wrap">
        <div class="ts-topbar">
          <div class="ts-topbar-left">
            <button id="backToGenderBtn" type="button" class="ts-back-btn btn-back" data-back-to="gender">${backButtonInner("gender")}</button>
            <div>
              <h1 class="ts-title ts-title-sm">ESCOLHA O <span style="color:${accentHex};">CAMPEONATO</span></h1>
              <p class="ts-subtitle" style="margin-top:3px;font-size:0.84rem;">Selecione uma liga para ver os clubes disponíveis</p>
            </div>
          </div>
          <div class="ts-topbar-right">
            ${renderStepper(2)}
          </div>
        </div>

        <div class="ts-toolbar">
          <div class="ts-search-wrap">
            <i data-lucide="search" class="ts-search-icon"></i>
            <input type="text" id="leagueSearchInput" class="ts-search-input"
              placeholder="Buscar campeonato ou país (ex: Brasil, Inglaterra, 2ª Div...)">
          </div>
          <span id="leagueCountPill" class="ts-count-pill">0 ligas</span>
        </div>

        <div id="leagueGrid" class="ts-league-grid"></div>
      </div>
    `;

    if (window.lucide) window.lucide.createIcons();

    document.getElementById("backToGenderBtn").onclick = () =>
      showGenderSelection();

    const leagueGrid = document.getElementById("leagueGrid");
    const leagueSearch = document.getElementById("leagueSearchInput");
    const leagueCountPill = document.getElementById("leagueCountPill");

    function renderLeagueCards(filter = "") {
      leagueGrid.innerHTML = "";

      const sortedLeagueNames = leagueNames
        .filter((l) => {
          const isFemLeague = isFemaleLeague(l);
          const matchesGender = gender === "female" ? isFemLeague : !isFemLeague;
          const matchesFilter = matchesLeagueSearch(l, filter);
          return matchesGender && matchesFilter;
        })
        .sort((a, b) => {
          const avgA =
            leagues[a].reduce((s, t) => s + (t.ovr || 75), 0) / leagues[a].length;
          const avgB =
            leagues[b].reduce((s, t) => s + (t.ovr || 75), 0) / leagues[b].length;
          return avgB - avgA;
        });

      if (leagueCountPill) {
        leagueCountPill.textContent = `${sortedLeagueNames.length} ${sortedLeagueNames.length === 1 ? "liga" : "ligas"}`;
      }

      if (sortedLeagueNames.length === 0) {
        leagueGrid.innerHTML = `
          <div class="ts-empty-state">
            Nenhum campeonato encontrado para esta busca/modalidade.
          </div>
        `;
      }

      sortedLeagueNames.forEach((l) => {
        const count = leagues[l].length;
        const avgOvr = Math.round(
          leagues[l].reduce((s, t) => s + (t.ovr || 75), 0) / count,
        );
        const info = getLeagueInfo(l);
        const color =
          info.color ||
          LEAGUE_COLORS[l] ||
          (gender === "female" ? "#f43f5e" : "#10e58c");
        const displayName = info.displayName || l;
        const showRawSub = displayName !== l;
        const flagHtml = info.iso
          ? `<img src="https://flagcdn.com/${encodeURIComponent(info.iso)}.svg" width="14" height="10" style="border-radius:2px;object-fit:cover;flex-shrink:0;" alt="${escapeHtml(info.country)}">`
          : "";
        const countryHtml = info.country
          ? `<div class="ts-league-country">${flagHtml}<span>${escapeHtml(info.country)}</span></div>`
          : "";
        const rawSubHtml = showRawSub
          ? `<div class="ts-league-raw">${escapeHtml(l)}</div>`
          : "";
        const initials = l
          .split(" ")
          .map((w) => w[0])
          .filter(Boolean)
          .join("")
          .substring(0, 3)
          .toUpperCase();
        const instantLogo = getInstantLeagueBadgeUrl(l);
        const srcAttr = instantLogo
          ? `src="${escapeHtml(instantLogo)}" data-instant="1"`
          : "";

        const card = document.createElement("div");
        card.className = "ts-league-card";
        card.style.setProperty("--card-accent", color);
        card.innerHTML = `
          <div class="ts-league-logo-box">
            <img class="league-logo-img ts-league-logo-img" data-league="${escapeHtml(l)}" ${srcAttr}
              referrerpolicy="no-referrer"
              style="display:none;"
              onerror="this.style.display='none';if(this.nextElementSibling)this.nextElementSibling.style.display='flex';if(this.dataset.instant==='1'){this.dataset.instantFailed='1';delete this.dataset.loaded;}"
              onload="if(this.naturalWidth>1){this.style.display='block';if(this.nextElementSibling)this.nextElementSibling.style.display='none';}else{this.style.display='none';if(this.nextElementSibling)this.nextElementSibling.style.display='flex';}">
            <div class="league-logo-fallback ts-league-logo-fallback" style="display:flex;">
              ${LEAGUE_ICON_NAMES[l] ? `<i data-lucide="${LEAGUE_ICON_NAMES[l]}" style="width:20px;height:20px;"></i>` : escapeHtml(initials)}
            </div>
          </div>
          <div class="ts-league-name">${escapeHtml(displayName)}</div>
          ${countryHtml}
          ${rawSubHtml}
          <div class="ts-league-pills">
            <span class="ts-pill">${count} ${count === 1 ? "time" : "times"}</span>
            <span class="ts-pill ts-pill-ovr">OVR ${avgOvr}</span>
          </div>
        `;
        card.onclick = () => showTeamsOfLeague(l, leagues[l], gender);
        leagueGrid.appendChild(card);
      });

      loadLeagueLogosLazy();
    }

    renderLeagueCards();
    leagueSearch.addEventListener("input", () =>
      renderLeagueCards(leagueSearch.value),
    );
  }

  // ── TELA 2: Times do Campeonato ────────────────────────────────────────
  function showTeamsOfLeague(leagueName, teamsList, gender) {
    const info = getLeagueInfo(leagueName);
    const displayLeagueName = info.displayName || leagueName;
    const instantLeagueLogo = getInstantLeagueBadgeUrl(leagueName);
    const color =
      info.color ||
      LEAGUE_COLORS[leagueName] ||
      (gender === "female" ? "#f43f5e" : "#10e58c");
    const avgLeagueOvr = teamsList.length
      ? Math.round(teamsList.reduce((s, t) => s + (t.ovr || 75), 0) / teamsList.length)
      : 75;
    const headerFlagHtml = info.iso
      ? `<img src="https://flagcdn.com/${encodeURIComponent(info.iso)}.svg" width="15" height="11" style="border-radius:2px;object-fit:cover;" alt="${escapeHtml(info.country)}">`
      : "";
    const palette = [
      "#10e58c",
      "#38bdf8",
      "#f97316",
      "#a855f7",
      "#f59e0b",
      "#ec4899",
      "#14b8a6",
      "#f43f5e",
      "#84cc16",
      "#6366f1",
    ];
    const getColor = (name) => palette[name.charCodeAt(0) % palette.length];
    const ovrColor = (o) =>
      o >= 85
        ? "#38bdf8"
        : o >= 80
          ? "#10e58c"
          : o >= 74
            ? "#a3e635"
            : o >= 68
              ? "#f59e0b"
              : o >= 62
                ? "#fb923c"
                : "#f43f5e";

    container.innerHTML = `
      <div class="ts-screen-wrap">
        <div class="ts-topbar">
          <div class="ts-topbar-left">
            <button id="backToLeaguesBtn" type="button" class="ts-back-btn btn-back" data-back-to="leagues">${backButtonInner("leagues")}</button>
            <div style="display:flex;align-items:center;gap:12px;">
              <div class="ts-league-header-badge">
                <img class="league-logo-img" data-league="${escapeHtml(leagueName)}" ${instantLeagueLogo ? `src="${escapeHtml(instantLeagueLogo)}" data-instant="1"` : ""}
                  referrerpolicy="no-referrer"
                  style="max-width:36px;max-height:36px;object-fit:contain;display:none;"
                  onerror="this.style.display='none';if(this.nextElementSibling)this.nextElementSibling.style.display='flex';if(this.dataset.instant==='1'){this.dataset.instantFailed='1';delete this.dataset.loaded;}"
                  onload="if(this.naturalWidth>1){this.style.display='block';if(this.nextElementSibling)this.nextElementSibling.style.display='none';}else{this.style.display='none';if(this.nextElementSibling)this.nextElementSibling.style.display='flex';}">
                <div class="league-logo-fallback" style="width:32px;height:32px;background:${color}22;border:1px solid ${color}66;color:${color};border-radius:8px;font-size:0.75rem;font-weight:900;display:flex;align-items:center;justify-content:center;">${escapeHtml(displayLeagueName.split(" ").map((w) => w[0]).filter(Boolean).join("").substring(0, 3).toUpperCase())}</div>
              </div>
              <div>
                <h2 class="ts-league-header-title">${escapeHtml(displayLeagueName)}</h2>
                <div class="ts-league-header-meta">
                  ${headerFlagHtml}
                  ${info.country ? `<span>${escapeHtml(info.country)}</span><span>•</span>` : ""}
                  <span>${teamsList.length} ${teamsList.length === 1 ? "clube" : "clubes"}</span>
                  <span>•</span>
                  <span style="color:${color};font-weight:800;">Média OVR ${avgLeagueOvr}</span>
                </div>
              </div>
            </div>
          </div>

          <div class="ts-topbar-right">
            ${renderStepper(3)}
            <div class="ts-search-wrap" style="min-width:210px;">
              <i data-lucide="search" class="ts-search-icon"></i>
              <input type="text" id="teamSearchInput" class="ts-search-input ts-search-input--compact" placeholder="Buscar clube...">
            </div>
            <span id="teamCountPill" class="ts-count-pill">${teamsList.length} ${teamsList.length === 1 ? "clube" : "clubes"}</span>
          </div>
        </div>

        <div id="teamCardsGrid" class="ts-team-grid"></div>
      </div>
    `;

    if (window.lucide) window.lucide.createIcons();

    document.getElementById("backToLeaguesBtn").onclick = () =>
      showLeagueGrid(gender);

    const grid = document.getElementById("teamCardsGrid");
    const searchEl = document.getElementById("teamSearchInput");
    const countPill = document.getElementById("teamCountPill");

    function renderCards(filter = "") {
      const filtered = teamsList
        .filter((t) => t.name.toLowerCase().includes(filter.toLowerCase()))
        .sort((a, b) => (b.ovr || 0) - (a.ovr || 0));
      grid.innerHTML = "";
      if (countPill) {
        countPill.textContent = `${filtered.length} ${filtered.length === 1 ? "clube" : "clubes"}`;
      }
      if (filtered.length === 0) {
        grid.innerHTML = `<div class="ts-empty-state">Nenhum clube encontrado para "<strong>${escapeHtml(filter)}</strong>".</div>`;
        return;
      }
      filtered.forEach((team) => {
        const tc = getColor(team.name);
        const ovr = team.ovr || 75;
        const badgeColor = ovrColor(ovr);
        const initials = team.name
          .split(" ")
          .map((w) => w[0])
          .filter(Boolean)
          .join("")
          .substring(0, 3)
          .toUpperCase();
        const instantBadge = getInstantTeamBadgeUrl(team.name);
        const srcAttr = instantBadge
          ? `src="${escapeHtml(instantBadge)}" data-instant="1"`
          : "";

        const card = document.createElement("div");
        card.className = "ts-team-card";
        card.style.setProperty("--card-accent", color);
        card.innerHTML = `
          <div class="ts-team-crest-stage">
            <img class="team-badge-img"
              data-name="${escapeHtml(team.name)}"
              data-league="${escapeHtml(leagueName)}"
              ${srcAttr}
              referrerpolicy="no-referrer"
              style="width:52px;height:52px;object-fit:contain;display:none;"
              onerror="this.style.display='none';if(this.nextElementSibling)this.nextElementSibling.style.display='flex';if(this.dataset.instant==='1'){this.dataset.instantFailed='1';delete this.dataset.loaded;}"
              onload="if(this.naturalWidth>1){this.style.display='block';if(this.nextElementSibling)this.nextElementSibling.style.display='none';}else{this.style.display='none';if(this.nextElementSibling)this.nextElementSibling.style.display='flex';}">
            <div class="team-badge-fallback" style="width:52px;height:52px;background:${tc}22;border:2px solid ${tc}55;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:0.9rem;font-weight:900;color:${tc};">${escapeHtml(initials)}</div>
          </div>
          <div class="ts-team-name">${escapeHtml(team.name)}</div>
          <div class="ts-ovr-badge" style="background:${badgeColor}1a;border:1px solid ${badgeColor}4d;color:${badgeColor};">OVR ${ovr}</div>
        `;
        card.onclick = () => finalizeCareerSetup(team);
        grid.appendChild(card);
      });

      loadLeagueLogosLazy();
      loadBadgesLazy();
    }

    renderCards();
    searchEl.addEventListener("input", () =>
      renderCards(searchEl.value.trim()),
    );
  }

  // ── Início: mostra a tela de seleção de gênero ────────────────────────
  showGenderSelection();
}

function createSyncProgressOverlay(titleText, showSkip = false) {
  let cancelRequested = false;
  const existing = document.getElementById("setupSyncProgressOverlay");
  if (existing) existing.remove();

  const overlay = document.createElement("div");
  overlay.id = "setupSyncProgressOverlay";
  overlay.className = "ts-sync-overlay";

  overlay.innerHTML = `
    <div class="ts-sync-card">
      <div class="ts-sync-title">${escapeHtml(titleText)}</div>
      <div id="setupSyncStatusText" class="ts-sync-status">Preparando elencos...</div>
      <div class="ts-sync-track">
        <div id="setupSyncBarFill" class="ts-sync-fill"></div>
      </div>
      <div id="setupSyncCounterText" class="ts-sync-counter">0%</div>
      ${
        showSkip
          ? '<button id="setupSyncSkipBtn" type="button" class="btn-secondary" style="padding:8px 16px;border-radius:8px;font-size:0.78rem;font-weight:700;cursor:pointer;">Concluir agora (usar base nos restantes)</button>'
          : ""
      }
    </div>
  `;
  document.body.appendChild(overlay);

  const skipBtn = document.getElementById("setupSyncSkipBtn");
  if (skipBtn) {
    skipBtn.onclick = () => {
      cancelRequested = true;
      skipBtn.disabled = true;
      skipBtn.textContent = "Finalizando...";
    };
  }

  return {
    update(pct, statusText, counterText = "") {
      const bar = document.getElementById("setupSyncBarFill");
      const st = document.getElementById("setupSyncStatusText");
      const ct = document.getElementById("setupSyncCounterText");
      if (bar) bar.style.width = `${Math.max(4, Math.min(100, Math.round(pct)))}%`;
      if (st && statusText) st.textContent = statusText;
      if (ct) ct.textContent = counterText || `${Math.round(pct)}%`;
    },
    isCancelled: () => cancelRequested,
    close: () => overlay.remove(),
  };
}

let _isCreatingCareer = false;

export async function finalizeCareerSetup(selectedTeam) {
  if (_isCreatingCareer) return;
  _isCreatingCareer = true;
  showToast(`Criando carreira com ${selectedTeam.name}...`, "info", 4000);
  dbgToast(`Selecionado: ${selectedTeam.name}`, "var(--accent)");
  dbgToast("Criando novo save...", "#1a3a5c");
  let progressUI = null;
  try {
    const coachName = document.getElementById("setupCoachName").value;
    const formation = document.getElementById("setupFormationSelect").value;
    const checkedStyle = document.querySelector(
      'input[name="setupPlaystyle"]:checked',
    );
    const playstyle = checkedStyle ? checkedStyle.value : "possession";
    const syncMode =
      document.querySelector('input[name="setupSquadSyncMode"]:checked')
        ?.value || "default";
    const patchFile =
      document.getElementById("setupGlobalPatchInput")?.files?.[0] || null;

    // 1. Criar o slot primeiro para gravar customSquads isolado neste save
    const slotId = await Storage.createSlot(
      `Carreira: ${coachName}`,
      selectedTeam.file,
      selectedTeam.name,
    );

    // 2. Sincronização opcional multi-clube / global antes de carregar os elencos
    if (syncMode === "global_csv" || (syncMode === "custom_patch" && patchFile)) {
      progressUI = createSyncProgressOverlay(
        syncMode === "custom_patch"
          ? "Importando Patch Global de Elencos"
          : "Atualizando Elencos Globais (EA FC)",
        false,
      );
      const allTeams = await Storage.getTeamsList();
      const patchText = patchFile ? await patchFile.text() : null;
      const syncRes = await buildGlobalSquadsFromDataset(
        allTeams,
        patchText,
        patchFile?.name || "",
        ({ current, total, updatedCount, teamName }) => {
          const pct = total > 0 ? (current / total) * 100 : 100;
          progressUI?.update(
            pct,
            `Processando ${teamName}...`,
            `${current}/${total} clubes analisados (${updatedCount} atualizados)`,
          );
        },
      );
      await Storage.saveCustomSquads(syncRes.customSquads || {});
      dbgToast(`${syncRes.updatedCount} clubes sincronizados no save!`, "#00aaff");
    } else if (syncMode === "league_api") {
      progressUI = createSyncProgressOverlay(
        `Sincronizando Liga (${getLeagueDisplayName(selectedTeam.league || "")})`,
        true,
      );
      const allTeams = await Storage.getTeamsList();
      const leagueTeams = allTeams.filter(
        (t) => t.league === selectedTeam.league,
      );
      progressUI.update(10, "Preparando base global e conectando API...", `0/${leagueTeams.length} da liga`);
      const apiRes = await syncLeagueClubsWithAPI(leagueTeams, {
        includeGlobalCsvBase: true,
        allTeamsList: allTeams,
        shouldCancel: () => progressUI?.isCancelled?.() || false,
        onProgress: ({ done, total, teamName, syncedCount }) => {
          const pct = 10 + (total > 0 ? (done / total) * 85 : 85);
          progressUI?.update(
            pct,
            `Sincronizando ${teamName}...`,
            `${done}/${total} clubes da liga (${syncedCount} atualizados via API)`,
          );
        },
      });
      await Storage.saveCustomSquads(apiRes.customSquads || {});
      dbgToast(`${apiRes.syncedCount}/${apiRes.totalLeagueTeams} clubes sincronizados na liga!`, "#00aaff");
    }

    // 3. Carregar elenco real do clube escolhido (preferindo elenco sincronizado se houver)
    const customUserClub = await Storage.getCustomClubSquad(selectedTeam.file);
    let userInitialSquad = null;
    let teamOvr = selectedTeam.ovr || 75;

    if (customUserClub && Array.isArray(customUserClub.squad) && customUserClub.squad.length > 0) {
      userInitialSquad = customUserClub.squad;
      if (customUserClub.ovr) teamOvr = customUserClub.ovr;
    } else {
      const squadRes = await fetch(`data/teams/${selectedTeam.file}`, {
        cache: "no-store",
      });
      if (!squadRes.ok) throw new Error("Falha ao carregar elenco do time.");
      const teamSquad = await squadRes.json();
      userInitialSquad = teamSquad.squad || teamSquad;
    }

    const { getStartingBudget } = await import("../core/appUtils.js");
    const initialBudget = getStartingBudget(teamOvr);

    // Clubes sul-americanos usam o calendário de janeiro a dezembro
    const isBr = /brasileir|brasil|libertadores|sudamericana|conmebol/i.test(
      selectedTeam.league || "",
    );
    const calendarType = isBr ? "br" : "eu";

    const coachData = {
      name: coachName,
      teamFile: selectedTeam.file,
      teamName: selectedTeam.name,
      specialty: formation,
      playstyle: playstyle,
      squadSourceMode: syncMode,
      startDate: new Date().toLocaleDateString("pt-BR"),
      currentDate: isBr ? "2026-01-01" : "2025-07-01",
      budget: initialBudget,
      calendarType: calendarType,
      careerSeed: generateSeed(),
      archivedNews: [],
      proposals: [],
      pendingAutoLineup: true,
      boardConfidence: 50,
      crowdConfidence: 50,
      confidenceLastChange: {
        source: "inicio",
        delta: 0,
        target: "ambas",
        message: "Carreira iniciada: confiança da diretoria e da torcida em 50.",
        at: isBr ? "2026-01-01" : "2025-07-01",
      },
      seasonObjectives: [],
      events: { pending: null, history: [], seasonAgenda: [], rngSeed: 0, season: null },
      careerSchema: 2,
      ultimatoActive: false,
      ultimatoTriggeredCount: 0,
    };

    // 4. Salvar tudo no Storage
    await Storage.saveCoachInfo(coachData);
    // Liga, copa e continental da carreira nova já sorteiam com a semente dela.
    setCareerSeed(coachData.careerSeed);
    assignInitialContracts(userInitialSquad);
    await Storage.setCurrentTeamFile(selectedTeam.file);
    await Storage.setCurrentFormation(formation);
    await Storage.saveSquad(userInitialSquad);

    // 5. Inicialização da liga (usando OVRs atualizados dos elencos do save)
    progressUI?.update(96, "Gerando campeonato e copas...", "Quase pronto");
    dbgToast("Gerando campeonato...", "#333");
    await autoInitLeague();

    dbgToast("Reiniciando sistema...", "#333");
    progressUI?.close();

    // 6. Define flag para pular o menu e recarrega
    localStorage.setItem("fut_jump_to_dash", "true");
    document.body.style.opacity = "0";
    document.body.style.transition = "opacity 0.5s";
    setTimeout(() => {
      window.location.reload();
    }, 500);
  } catch (e) {
    progressUI?.close();
    _isCreatingCareer = false;
    dbgToast("Erro ao salvar carreira: " + e.message, "#8b0000", 20000);
    console.error("Erro no finalizeCareerSetup:", e);
    await showCustomModal(
      `Erro ao criar carreira: ${String(e.message || "Erro desconhecido").replace(/</g, "&lt;")}`,
      "alert",
      "btn-danger",
    );
  }
}
