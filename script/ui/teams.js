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
import {
  getTeamBadge,
  getCompetitionBadge,
  getInstantTeamBadgeUrl,
  getInstantLeagueBadgeUrl,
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

const LEAGUE_EMOJIS = {
  "Premier League": "🦁",
  "LaLiga EA Sports": "🏆",
  Bundesliga: "🛡️",
  "Serie A TIM": "⭐",
  "Ligue 1 Uber Eats": "💎",
  "Brasileirão Série A": "🇧🇷",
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

export function loadBadgesLazy() {
  const imgs = document.querySelectorAll(".team-badge-img[data-name]");
  const queueImage = (img) => {
    const name = img.dataset.name;
    const league = img.dataset.league || "";
    const skipInstant = img.dataset.instantFailed === "1";
    if (!skipInstant && img.getAttribute("src")) return;
    if (img.dataset.loaded) return;
    img.dataset.loaded = "1";
    getTeamBadge(name, league, { skipInstant }).then((url) => {
      if (url && img.isConnected) {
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
    const skipInstant = img.dataset.instantFailed === "1";
    if (!skipInstant && img.getAttribute("src")) return;
    if (img.dataset.loaded) return;
    img.dataset.loaded = "1";
    const name = img.dataset.league;
    const url = await getCompetitionBadge(name, { skipInstant });
    if (url && img.isConnected) {
      img.dataset.instantFailed = "0";
      img.src = url;
    }
  });
}

export function renderVisualTeams(teams) {
  const container = document.getElementById("teamSelectionScreen");
  if (!container) return;

  if (!teams || teams.length === 0) {
    dbgToast("⚠️ Lista de times está vazia. Verifique data/teamsList.json", "#8b4000");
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

  function showGenderSelection() {
    container.innerHTML = `
      <div style="width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#050505;gap:40px;padding:20px;position:relative;z-index:100;">
        <div style="text-align:center;margin-bottom:20px;">
          <h1 style="color:#fff;margin:0;font-size:3rem;font-weight:900;letter-spacing:-1px;">SELECIONE A <span style="color:var(--accent);">MODALIDADE</span></h1>
          <p style="color:#666;margin-top:10px;font-size:1.1rem;">Escolha o universo do futebol que deseja gerenciar</p>
        </div>
        
        <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(300px, 1fr));gap:30px;max-width:800px;width:100%;">
          <div id="selectMaleBtn" style="cursor:pointer;background:#0f0f0f;border:1px solid #222;border-radius:24px;padding:40px;text-align:center;transition:all 0.3s;display:flex;flex-direction:column;align-items:center;gap:20px;pointer-events:auto;">
            <div style="width:80px;height:80px;background:var(--accent)18;border-radius:50%;display:flex;align-items:center;justify-content:center;border:2px solid var(--accent)44;pointer-events:none;">
              <i data-lucide="users" style="width:40px;height:40px;color:var(--accent);"></i>
            </div>
            <div style="pointer-events:none;">
              <h2 style="color:#fff;margin:0;font-size:1.8rem;">MASCULINO</h2>
              <p style="color:#555;margin-top:5px;font-size:0.9rem;">Ligas tradicionais, Champions e Brasileirão</p>
            </div>
          </div>
          
          <div id="selectFemaleBtn" style="cursor:pointer;background:#0f0f0f;border:1px solid #222;border-radius:24px;padding:40px;text-align:center;transition:all 0.3s;display:flex;flex-direction:column;align-items:center;gap:20px;pointer-events:auto;">
            <div style="width:80px;height:80px;background:#ff006618;border-radius:50%;display:flex;align-items:center;justify-content:center;border:2px solid #ff006644;pointer-events:none;">
              <i data-lucide="star" style="width:40px;height:40px;color:#ff0066;"></i>
            </div>
            <div style="pointer-events:none;">
              <h2 style="color:#fff;margin:0;font-size:1.8rem;">FEMININO</h2>
              <p style="color:#555;margin-top:5px;font-size:0.9rem;">NWSL, WSL, Liga F e craques mundiais</p>
            </div>
          </div>
        </div>
        
        <button id="backToCoachBtnSelect" style="background:transparent;border:1px solid #333;color:#666;padding:12px 24px;border-radius:12px;cursor:pointer;font-size:0.9rem;margin-top:20px;">← VOLTAR AO PERFIL</button>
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
      dbgToast("⚡ Abrindo Universo Masculino...", "var(--accent)");
      showLeagueGrid("male");
    };

    const femaleBtn = document.getElementById("selectFemaleBtn");
    femaleBtn.onclick = (e) => {
      e.preventDefault();
      dbgToast("💖 Abrindo Universo Feminino...", "#ff0066");
      showLeagueGrid("female");
    };
  }

  // ── TELA 1: Seleção de Campeonato ─────────────────────────────────────
  function showLeagueGrid(gender = "male") {
    container.innerHTML = `
            <div style="width:100%;height:100%;display:flex;flex-direction:column;overflow:hidden;background:#050505;">
                <div style="padding:30px 40px 20px;flex-shrink:0;display:flex;justify-content:space-between;align-items:center;">
                    <div>
                        <h1 style="color:#fff;margin:0;font-size:2.2rem;font-weight:900;">ESCOLHA O <span style="color:${gender === "female" ? "#ff0066" : "var(--accent)"};">CAMPEONATO</span></h1>
                        <p style="color:#555;margin-top:5px;font-size:0.85rem;">Selecione uma liga para ver os times disponíveis</p>
                    </div>
                    <button id="backToGenderBtn" style="background:transparent;border:1px solid #333;color:#666;padding:10px 20px;border-radius:8px;cursor:pointer;font-size:0.85rem;">← MODALIDADE</button>
                </div>

                <input type="text" id="leagueSearchInput" placeholder="🔍 Buscar campeonato ou país (ex: Inglaterra, Suíça, 2ª Div...)"
                    style="margin:0 40px 15px;padding:10px 16px;background:#111;border:1px solid #222;color:#fff;border-radius:8px;font-size:0.9rem;outline:none;flex-shrink:0;width:calc(100% - 80px);">

                <div id="leagueGrid" style="flex:1;overflow-y:auto;padding:0 30px 30px;display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:14px;align-content:start;">
                </div>
            </div>
        `;

    document.getElementById("backToGenderBtn").onclick = () =>
      showGenderSelection();

    const leagueGrid = document.getElementById("leagueGrid");
    const leagueSearch = document.getElementById("leagueSearchInput");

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

      if (sortedLeagueNames.length === 0) {
        leagueGrid.innerHTML = `
          <div style="grid-column: 1 / -1; text-align: center; padding: 50px; color: #666;">
            <p>Nenhum campeonato encontrado para esta modalidade.</p>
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
          (gender === "female" ? "#ff0066" : "#00ff88");
        const displayName = info.displayName || l;
        const showRawSub = displayName !== l;
        const flagHtml = info.iso
          ? `<img src="https://flagcdn.com/${encodeURIComponent(info.iso)}.svg" width="14" height="10" style="border-radius:2px;object-fit:cover;flex-shrink:0;" alt="${escapeHtml(info.country)}">`
          : "";
        const countryHtml = info.country
          ? `<div style="display:flex;align-items:center;justify-content:center;gap:5px;font-size:0.68rem;color:#9ca3af;margin-top:4px;">${flagHtml}<span>${escapeHtml(info.country)}</span></div>`
          : "";
        const rawSubHtml = showRawSub
          ? `<div style="font-size:0.62rem;color:#555;margin-top:2px;">${escapeHtml(l)}</div>`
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
        card.style.cssText = `
          padding: 18px 14px 16px; cursor: pointer; border-radius: 14px;
          border: 1px solid rgba(255,255,255,0.07); background: #0f0f0f;
          transition: all 0.22s; position: relative; overflow: hidden;
          display: flex; flex-direction: column; align-items: center;
          text-align: center; min-height: 175px;
        `;
        card.innerHTML = `
          <div style="position:absolute;top:0;left:0;right:0;height:4px;background:linear-gradient(90deg,${color},${color}66);"></div>
          <div style="width:56px;height:56px;flex-shrink:0;margin-bottom:10px;display:flex;align-items:center;justify-content:center;">
            <img class="league-logo-img" data-league="${escapeHtml(l)}" ${srcAttr}
              referrerpolicy="no-referrer"
              style="max-width:56px;max-height:56px;object-fit:contain;display:${instantLogo ? "block" : "none"};"
              onerror="this.style.display='none';if(this.nextElementSibling)this.nextElementSibling.style.display='flex';if(this.dataset.instant==='1'){this.dataset.instantFailed='1';delete this.dataset.loaded;}"
              onload="this.style.display='block';if(this.nextElementSibling)this.nextElementSibling.style.display='none';">
            <div class="league-logo-fallback" style="width:52px;height:52px;border-radius:50%;background:${color}22;border:2px solid ${color}55;display:${instantLogo ? "none" : "flex"};align-items:center;justify-content:center;font-size:1.3rem;font-weight:900;color:${color};">
              ${LEAGUE_EMOJIS[l] || escapeHtml(initials)}
            </div>
          </div>
          <div style="font-weight:900;color:#fff;font-size:0.88rem;line-height:1.3;word-break:break-word;overflow-wrap:break-word;width:100%;">${escapeHtml(displayName)}</div>
          ${countryHtml}
          ${rawSubHtml}
          <div style="display:flex;flex-wrap:wrap;justify-content:center;gap:6px;margin-top:auto;padding-top:10px;">
            <span style="font-size:0.65rem;color:#777;background:#1a1a1a;padding:2px 7px;border-radius:5px;">${count} times</span>
            <span style="font-size:0.65rem;color:${color};background:${color}18;padding:2px 7px;border-radius:5px;border:1px solid ${color}33;">OVR ${avgOvr}</span>
          </div>
        `;
        card.addEventListener("mouseenter", () => {
          card.style.borderColor = color;
          card.style.background = `${color}0a`;
          card.style.transform = "translateY(-3px)";
          card.style.boxShadow = `0 8px 25px ${color}18`;
        });
        card.addEventListener("mouseleave", () => {
          card.style.borderColor = "rgba(255,255,255,0.07)";
          card.style.background = "#0f0f0f";
          card.style.transform = "";
          card.style.boxShadow = "";
        });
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
      (gender === "female" ? "#ff0066" : "#00ff88");
    const palette = [
      "#00ff88",
      "#00aaff",
      "#ff6b35",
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
        ? "#00f2ff"
        : o >= 80
          ? "#00ff88"
          : o >= 74
            ? "#a3e635"
            : o >= 68
              ? "#ffcc00"
              : o >= 62
                ? "#ff8800"
                : "#ff4444";

    container.innerHTML = `
            <div style="width:100%;height:100%;display:flex;flex-direction:column;overflow:hidden;background:#050505;">
                <div style="padding:20px 40px 15px;flex-shrink:0;display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #111;gap:12px;flex-wrap:wrap;">
                    <div style="display:flex;align-items:center;gap:16px;">
                        <button id="backToLeaguesBtn" style="background:transparent;border:1px solid #333;color:#888;padding:8px 16px;border-radius:8px;cursor:pointer;font-size:0.8rem;white-space:nowrap;">← Campeonatos</button>
                        <div style="display:flex;align-items:center;gap:12px;">
                            <div style="width:40px;height:40px;display:flex;align-items:center;justify-content:center;flex-shrink:0;">
                                <img class="league-logo-img" data-league="${escapeHtml(leagueName)}" ${instantLeagueLogo ? `src="${escapeHtml(instantLeagueLogo)}" data-instant="1"` : ""}
                                  referrerpolicy="no-referrer"
                                  style="max-width:40px;max-height:40px;object-fit:contain;display:${instantLeagueLogo ? "block" : "none"};"
                                  onerror="this.style.display='none';if(this.nextElementSibling)this.nextElementSibling.style.display='flex';if(this.dataset.instant==='1'){this.dataset.instantFailed='1';delete this.dataset.loaded;}"
                                  onload="this.style.display='block';if(this.nextElementSibling)this.nextElementSibling.style.display='none';">
                                <div class="league-logo-fallback" style="width:6px;height:28px;background:${color};border-radius:3px;display:${instantLeagueLogo ? "none" : "flex"};"></div>
                            </div>
                            <div>
                                <h2 style="color:#fff;margin:0;font-size:1.4rem;font-weight:900;">${escapeHtml(displayLeagueName)}</h2>
                                <p style="color:#777;margin:3px 0 0;font-size:0.8rem;">${teamsList.length} times • clique para selecionar</p>
                            </div>
                        </div>
                    </div>
                    <input type="text" id="teamSearchInput" placeholder="🔍 Buscar time..."
                        style="width:220px;padding:9px 14px;background:#111;border:1px solid #222;color:#fff;border-radius:8px;font-size:0.85rem;outline:none;">
                </div>
                <div id="teamCardsGrid" style="flex:1;overflow-y:auto;padding:20px 30px 30px;display:grid;grid-template-columns:repeat(auto-fill,minmax(155px,1fr));gap:12px;align-content:start;">
                </div>
            </div>
        `;

    document.getElementById("backToLeaguesBtn").onclick = () =>
      showLeagueGrid(gender);

    const grid = document.getElementById("teamCardsGrid");
    const searchEl = document.getElementById("teamSearchInput");

    function renderCards(filter = "") {
      const filtered = teamsList
        .filter((t) => t.name.toLowerCase().includes(filter.toLowerCase()))
        .sort((a, b) => (b.ovr || 0) - (a.ovr || 0));
      grid.innerHTML = "";
      if (filtered.length === 0) {
        grid.innerHTML = `<div style="grid-column: 1 / -1; text-align: center; padding: 40px 20px; color: #888; font-size: 0.9rem;">Nenhum clube encontrado para "<strong>${escapeHtml(filter)}</strong>".</div>`;
        return;
      }
      filtered.forEach((team) => {
        const tc = getColor(team.name);
        const ovr = team.ovr || 75;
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
        card.style.cssText = `padding:16px 12px;text-align:center;cursor:pointer;border-radius:12px;border:1px solid rgba(255,255,255,0.07);background:#0f0f0f;transition:all 0.2s;position:relative;overflow:hidden;`;
        card.innerHTML = `
          <div style="position:absolute;top:0;left:0;right:0;height:3px;background:${color};opacity:0.7;"></div>
          <div class="team-badge-wrap" style="width:60px;height:60px;margin:0 auto 10px;position:relative;display:flex;align-items:center;justify-content:center;">
            <img class="team-badge-img"
              data-name="${escapeHtml(team.name)}"
              data-league="${escapeHtml(leagueName)}"
              ${srcAttr}
              referrerpolicy="no-referrer"
              style="width:60px;height:60px;object-fit:contain;display:${instantBadge ? "block" : "none"};"
              onerror="this.style.display='none';if(this.nextElementSibling)this.nextElementSibling.style.display='flex';if(this.dataset.instant==='1'){this.dataset.instantFailed='1';delete this.dataset.loaded;}"
              onload="this.style.display='block';if(this.nextElementSibling)this.nextElementSibling.style.display='none';">
            <div class="team-badge-fallback" style="width:60px;height:60px;background:${tc}22;border:2px solid ${tc}55;border-radius:50%;display:${instantBadge ? "none" : "flex"};align-items:center;justify-content:center;font-size:0.95rem;font-weight:900;color:${tc};">${escapeHtml(initials)}</div>
          </div>
          <div style="font-weight:800;color:#fff;font-size:0.82rem;line-height:1.3;margin-bottom:7px;word-break:break-word;">${escapeHtml(team.name)}</div>
          <div style="display:inline-block;padding:3px 9px;border-radius:10px;background:${ovrColor(ovr)}18;border:1px solid ${ovrColor(ovr)}44;font-size:0.68rem;font-weight:900;color:${ovrColor(ovr)};">OVR ${ovr}</div>
        `;
        card.addEventListener("mouseenter", () => {
          card.style.borderColor = color;
          card.style.transform = "translateY(-3px)";
          card.style.boxShadow = `0 6px 20px ${color}18`;
        });
        card.addEventListener("mouseleave", () => {
          card.style.borderColor = "rgba(255,255,255,0.07)";
          card.style.transform = "";
          card.style.boxShadow = "";
        });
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
  overlay.style.cssText =
    "position:fixed;inset:0;background:rgba(5,5,5,0.92);backdrop-filter:blur(8px);z-index:12000;display:flex;align-items:center;justify-content:center;padding:20px;";

  overlay.innerHTML = `
    <div style="width:100%;max-width:480px;background:#111;border:1px solid rgba(0,255,136,0.35);border-radius:16px;padding:28px;text-align:center;color:#fff;font-family:'Outfit',sans-serif;">
      <div style="font-size:1.15rem;font-weight:900;color:var(--accent);margin-bottom:6px;">${escapeHtml(titleText)}</div>
      <div id="setupSyncStatusText" style="font-size:0.85rem;color:#ccc;margin-bottom:16px;">Preparando elencos...</div>
      <div style="width:100%;height:10px;background:#1d1d1d;border-radius:999px;overflow:hidden;border:1px solid #2b2b2b;margin-bottom:10px;">
        <div id="setupSyncBarFill" style="width:5%;height:100%;background:linear-gradient(90deg,var(--accent),#00aaff);transition:width 0.2s;"></div>
      </div>
      <div id="setupSyncCounterText" style="font-size:0.75rem;color:#888;margin-bottom:16px;">0%</div>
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
  dbgToast(`🏟️ Selecionado: ${selectedTeam.name}`, "var(--accent)");
  dbgToast("💾 Criando novo save...", "#1a3a5c");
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
      dbgToast(`🌍 ${syncRes.updatedCount} clubes sincronizados no save!`, "#00aaff");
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
      dbgToast(`🌐 ${apiRes.syncedCount}/${apiRes.totalLeagueTeams} clubes sincronizados na liga!`, "#00aaff");
    }

    // 3. Carregar elenco real do clube escolhido (preferindo elenco sincronizado se houver)
    const customUserClub = await Storage.getCustomClubSquad(selectedTeam.file);
    let userInitialSquad = null;
    let teamOvr = selectedTeam.ovr || 75;

    if (customUserClub && Array.isArray(customUserClub.squad) && customUserClub.squad.length > 0) {
      userInitialSquad = customUserClub.squad;
      if (customUserClub.ovr) teamOvr = customUserClub.ovr;
    } else {
      const squadRes = await fetch(`data/teams/${selectedTeam.file}`);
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
      currentDate: isBr ? "2024-01-01" : "2024-07-01",
      budget: initialBudget,
      calendarType: calendarType,
      archivedNews: [],
      proposals: [],
    };

    // 4. Salvar tudo no Storage
    await Storage.saveCoachInfo(coachData);
    await Storage.setCurrentTeamFile(selectedTeam.file);
    await Storage.setCurrentFormation(formation);
    await Storage.saveSquad(userInitialSquad);

    // 5. Inicialização da liga (usando OVRs atualizados dos elencos do save)
    progressUI?.update(96, "Gerando campeonato e copas...", "Quase pronto");
    dbgToast("🏆 Gerando campeonato...", "#333");
    await autoInitLeague();

    dbgToast("🔄 Reiniciando sistema...", "#333");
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
    dbgToast("❌ Erro ao salvar carreira: " + e.message, "#8b0000", 20000);
    console.error("Erro no finalizeCareerSetup:", e);
    await showCustomModal(
      `Erro ao criar carreira: ${String(e.message || "Erro desconhecido").replace(/</g, "&lt;")}`,
      "alert",
      "btn-danger",
    );
  }
}
