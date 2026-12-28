import { dbgToast, showToast } from "./uiUtils.js";
import { exportPitchPng } from "./pngExport.js";
import { clearZones } from "./zones.js";
import {
  switchMainView,
  showScreen,
  goBackView,
  getCurrentView,
} from "./views.js";
import {
  renderApp,
  render,
  updateDashboardCoach,
  resetTrainingSlots,
} from "./render.js";
import {
  squad,
  formations,
  initSystem,
  downloadJSON,
  resetFormationAlignment,
  saveToLocal,
  saveTacticsToLocal,
  healSquad,
} from "../core/appCore.js";
import {
  autoFillTeam,
} from "../tactics/pitchTactics.js";
import { openPreMatch } from "../match/preMatch.js";
import { showCustomModal } from "./uiModal.js";
import { backButtonInner, setBackButton } from "./backNav.js";

// OVR do time com 1 casa decimal (data-ovr), como era lido antes do OVR
// passar a ser exibido como inteiro. Cai no texto se o atributo faltar.
function readTeamOverall() {
  const el = document.getElementById("teamOverall");
  if (!el) return NaN;
  return parseFloat(String(el.dataset?.ovr ?? el.innerText ?? "").replace(",", "."));
}
import { normalizeStr, escapeHtml } from "../core/appUtils.js";
import { initEditorEvents } from "../player/playerEditor.js";
import {
  initTableEvents,
} from "./uiTableView.js";
import { initLeagueEvents } from "../league/leagueMain.js";
import { renderLeagueData } from "../league/leagueRenderer.js";
import { Storage } from "../core/appStorage.js";
import { resetMoves } from "../core/clubMoves.js";
import { resetWorld } from "../core/clubRosters.js";
import {
  toggleFitFilter,
  toggleSwapMode,
  resetFitFilter,
  resetSwapState,
} from "./state.js";
import { initTransferMarket } from "../core/transferMarket.js";
import { loadTeams, renderVisualTeams } from "./teams.js";
import {
  syncSquadWithAPI,
  parseImportedSquadFile,
  getActiveSyncSource,
  buildGlobalSquadsFromDataset,
  computeSquadClubOvr,
} from "../core/squadSync.js";
import { AppLogger, logInfo, logError } from "../core/appLogger.js";
import { isApiNativeLeague } from "../core/leagueCatalog.js";

async function openDiagnosticsModal() {
  const logs = AppLogger.getLogs();
  const errCount = logs.filter((e) => e.level === "ERROR").length;
  const warnCount = logs.filter((e) => e.level === "WARN").length;
  const currentTeam = document.getElementById("dashTeamName")?.innerText || "--";
  const currentFormation = document.getElementById("formationSelect")?.value || "--";
  const recentText = escapeHtml(
    logs.length > 0
      ? AppLogger.formatLogsText({ team: currentTeam, formation: currentFormation })
          .split("\n")
          .slice(-85)
          .join("\n")
      : "Nenhum log registrado nesta sessão.",
  );

  const res = await showCustomModal(
    `
      <div style="text-align: left; min-width: 320px; max-width: 720px;">
        <h3 style="color: #fff; margin: 0 0 10px 0;">LOGS DE DIAGNÓSTICO</h3>
        <div style="display: flex; gap: 12px; font-size: 0.75rem; color: #aaa; margin-bottom: 10px;">
          <span>Total: <strong style="color:#fff;">${logs.length}</strong></span>
          <span>Avisos: <strong style="color:#ffaa00;">${warnCount}</strong></span>
          <span>Erros: <strong style="color:#ff4444;">${errCount}</strong></span>
        </div>
        <pre style="background: #0d0d0d; border: 1px solid #2b2b2b; border-radius: 8px; padding: 10px; max-height: 280px; overflow: auto; font-size: 0.7rem; line-height: 1.4; color: #d1d5db; white-space: pre-wrap; word-break: break-word; margin-bottom: 14px;">${recentText}</pre>
        <div style="display: flex; gap: 8px; flex-wrap: wrap;">
          <button id="copyLogsBtn" class="btn-secondary" style="flex: 1; padding: 10px;">COPIAR</button>
          <button id="downloadLogsBtn" class="btn-primary" style="flex: 1; padding: 10px;">BAIXAR (.TXT)</button>
          <button id="clearLogsBtn" class="btn-danger" style="flex: 1; padding: 10px;">LIMPAR</button>
          <button id="modalBackBtn" class="btn-secondary" style="flex: 1; padding: 10px;">FECHAR</button>
        </div>
      </div>
    `,
    "custom",
  );

  if (res === "cleared_logs") {
    logInfo("LOGS", "Logs de diagnóstico limpos pelo usuário");
    await openDiagnosticsModal();
  }
}

function downloadBackupObject(payload, filename) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  Storage.markBackupTimestamp();
}

function triggerJsonFileImport() {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.style.display = "none";
    document.body.appendChild(input);

    let settled = false;
    const cleanup = () => {
      window.removeEventListener("focus", onWindowFocus);
      input.remove();
    };
    const finish = (val) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(val);
    };
    const onWindowFocus = () => {
      setTimeout(() => {
        if (!settled && (!input.files || input.files.length === 0)) {
          finish({ imported: false, cancelled: true });
        }
      }, 400);
    };

    input.addEventListener("cancel", () =>
      finish({ imported: false, cancelled: true }),
    );
    window.addEventListener("focus", onWindowFocus);

    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      if (!file) {
        finish({ imported: false, cancelled: true });
        return;
      }
      try {
        const text = await file.text();
        const res = await Storage.importSaveBundle(text);
        showToast(
          res.type === "full"
            ? `${res.count} carreira(s) restaurada(s) do backup!`
            : "Carreira restaurada do backup!",
          "success",
          4000,
        );
        await showCustomModal(
          res.type === "full"
            ? `Backup completo restaurado com sucesso! <strong>${res.count} carreira(s)</strong> importada(s).`
            : `Carreira <strong>${escapeHtml(res.importedSlots?.[0]?.teamName || "Backup")}</strong> restaurada com sucesso${res.playerCount ? ` (${res.playerCount} jogadores)` : ""}!`,
          "alert",
          "btn-primary",
        );
        finish({ imported: true, res });
      } catch (err) {
        logError("BACKUP", "Falha ao importar backup", err);
        showToast(`Erro ao importar backup: ${err.message}`, "error", 5000);
        await showCustomModal(
          `Não foi possível restaurar o backup: ${escapeHtml(err.message)}`,
          "alert",
          "btn-danger",
        );
        finish({ imported: false, error: err });
      }
    });

    input.click();
  });
}

async function openSettingsModal() {
  dbgToast("Abrindo configurações...", "#333");
  const currentKey = localStorage.getItem("FUT_API_KEY") || "";
  const errCount = AppLogger.getErrorCount();
  const activeTeamFile = await Storage.getCurrentTeamFile();
  const health = await Storage.getPersistenceStatus();
  const backendLabel = health.idbHealthy
    ? health.mirrorAvailable
      ? "IndexedDB + Espelho Local"
      : "IndexedDB"
    : health.mirrorAvailable
      ? "Espelho Local (Fallback)"
      : "Memória da Sessão";
  const lastBackupLabel = health.lastBackupAt
    ? new Date(health.lastBackupAt).toLocaleString("pt-BR")
    : "Ainda não realizado";

  const choice = await showCustomModal(
    `
    <div class="settings-modal-panel">
      <h3 style="color:var(--text); margin: 0 0 18px 0; font-size: 1.45rem; letter-spacing: 1px;">CONFIGURAÇÕES</h3>

      <div class="storage-health-card">
        <div class="storage-health-row">
          <span>Proteção de Dados</span>
          <span class="storage-health-badge ${health.persisted ? "storage-health-badge--ok" : "storage-health-badge--warn"}">
            ${health.persisted ? "Protegido pelo Navegador" : "Padrão"}
          </span>
        </div>
        <div class="storage-health-row">
          <span>Motor Ativo</span>
          <strong style="color:var(--text);">${escapeHtml(backendLabel)}</strong>
        </div>
        <div class="storage-health-row">
          <span>Carreiras Salvas</span>
          <strong style="color:var(--accent);">${health.slotCount}</strong>
        </div>
        <div class="storage-health-row">
          <span>Último Backup (.JSON)</span>
          <strong style="color:var(--text);">${escapeHtml(lastBackupLabel)}</strong>
        </div>
      </div>

      <div class="settings-action-list">

        ${
          activeTeamFile
            ? `<button id="syncSaveClubsBtn" class="settings-action-btn settings-action-btn--accent">
                <i data-lucide="refresh-cw"></i> ATUALIZAR ELENCOS DO SAVE ATUAL
              </button>`
            : ""
        }

        <button id="exportFullBackupBtn" class="settings-action-btn settings-action-btn--accent">
          <i data-lucide="download"></i> EXPORTAR BACKUP COMPLETO (.JSON)
        </button>

        <button id="importSaveBackupBtn" class="settings-action-btn settings-action-btn--info">
          <i data-lucide="upload"></i> IMPORTAR SAVE / BACKUP (.JSON)
        </button>

        <button id="editSquadsBtn" class="settings-action-btn settings-action-btn--info">
          <i data-lucide="key"></i> CONFIGURAR CHAVE API-FOOTBALL ${currentKey ? "(ATIVA)" : ""}
        </button>

        <button id="viewLogsBtn" class="settings-action-btn settings-action-btn--neutral">
          <i data-lucide="terminal"></i> LOGS DE DIAGNÓSTICO (${errCount} ${errCount === 1 ? "erro" : "erros"})
        </button>

        <button id="resetAllDataBtn" class="settings-action-btn settings-action-btn--danger">
          <i data-lucide="trash-2"></i> RESETAR TUDO
        </button>
      </div>

      <button id="modalBackBtn" type="button" class="btn-secondary btn-back" style="padding: 10px 20px; width: 100%; margin: 0;"><i data-lucide="x" class="btn-back-icon" aria-hidden="true"></i><span class="btn-back-label">Fechar</span></button>
    </div>
  `,
    "custom",
  );

  if (choice === "export_full_backup") {
    const bundle = await Storage.exportFullBackup();
    downloadBackupObject(bundle, `ctm_backup_completo_${Date.now()}.json`);
    showToast(
      `Backup completo exportado (${bundle.slots.length} carreira(s)).`,
      "success",
    );
    await openSettingsModal();
    return;
  } else if (choice === "import_backup") {
    await triggerJsonFileImport();
    await openSettingsModal();
    return;
  } else if (choice === "confirm_reset") {
    const confirmReset = await showCustomModal(
      `
      <div style="text-align:center; padding: 10px;">
        <div style="color: #ff4444; margin-bottom: 15px;"><svg class="ui-svg-icon" viewBox="0 0 24 24" width="44" height="44" aria-hidden="true"><path d="M12 3L2 20h20L12 3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 9v5M12 17h.01" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg></div>
        <h2 style="color: #fff; margin-bottom: 10px;">TEM CERTEZA?</h2>
        <p style="color: #aaa; margin-bottom: 20px; line-height: 1.5;">Esta ação apagará <strong>todos os seus saves</strong>, carreiras e configurações permanentemente. Não há como desfazer.</p>
      </div>
    `,
      "confirm",
      "btn-danger",
    );

    if (confirmReset) {
      dbgToast("Resetando sistema...", "#8b0000");
      localStorage.clear();
      await Storage.clearAll();
      window.location.reload();
    } else {
      await openSettingsModal();
    }
  } else if (choice === "edit_squads") {
    const keyInput = await showCustomModal(
      `Informe sua chave da <strong>API-Football</strong> para sincronização de elencos e escudos (deixe vazio e confirme para remover):`,
      "prompt",
      "btn-primary",
    );
    if (keyInput !== null) {
      const trimmed = keyInput.trim();
      if (trimmed) {
        localStorage.setItem("FUT_API_KEY", trimmed);
        await showCustomModal("Chave da API-Football salva com sucesso!", "alert", "btn-primary");
      } else {
        localStorage.removeItem("FUT_API_KEY");
        await showCustomModal("Chave da API-Football removida.", "alert", "btn-secondary");
      }
    }
  } else if (choice === "view_logs") {
    await openDiagnosticsModal();
  } else if (choice === "sync_save_clubs" && activeTeamFile) {
    const coachInfo = (await Storage.getCoachInfo()) || {};
    const teamsList = await Storage.getTeamsList();
    const clubMeta = teamsList.find((t) => t.file === activeTeamFile);
    const clubName = coachInfo.teamName || clubMeta?.name || "Seu Clube";
    const clubLeague = clubMeta?.league || "";
    const clubOvr = readTeamOverall() || clubMeta?.ovr || 75;

    const isNative = isApiNativeLeague(clubLeague);
    const syncHint = isNative
      ? `Seu clube pertence a uma liga fora do EA FC (${escapeHtml(clubLeague || "API Nativa")}): usa <strong>100% API ao vivo</strong> (sem comparativo com base global EA FC); demais ligas licenciadas usam a base global.`
      : "Usa API ao vivo (API-Football / ESPN) com fallback automático para a Base Global EA FC local.";

    const ok = await showCustomModal(
      `Deseja atualizar os elencos de <strong>todos os clubes</strong> deste save (incluindo <strong>${escapeHtml(clubName)}</strong>)?<br><br><small style="color:var(--text-muted);">${syncHint}</small>`,
      "confirm",
      "btn-primary",
    );
    if (!ok) return;

    showToast(`Atualizando elencos de ${clubName} e clubes globais...`, "info", 4000);
    try {
      const globalRes = await buildGlobalSquadsFromDataset(teamsList);
      const mergedMap = { ...(globalRes.customSquads || {}) };
      const syncedClub = await syncSquadWithAPI(clubName, clubOvr, { league: clubLeague });

      if (Array.isArray(syncedClub) && syncedClub.length > 0) {
        mergedMap[activeTeamFile] = {
          squad: syncedClub,
          ovr: computeSquadClubOvr(syncedClub, clubOvr),
          name: clubName,
          source: syncedClub.source || "Sync Save",
        };
        squad.length = 0;
        squad.push(...syncedClub);
        autoFillTeam();
        await saveToLocal();
      }
      await Storage.saveCustomSquads(mergedMap);
      if (syncedClub?.length > 0) {
        // O seu elenco também voltou ao real: as negociações da carreira deixam de valer.
        const coach = await Storage.getCoachInfo();
        if (coach) {
          resetMoves(coach);
          await Storage.saveCoachInfo(coach);
          await resetWorld(coach);
        }
      }
      renderApp();

      const usedSrc = escapeHtml(syncedClub?.source || "Base Global EA FC");
      showToast("Elencos do save atualizados!", "success");
      await showCustomModal(
        `Elenco de <strong>${escapeHtml(clubName)}</strong> atualizado com <strong>${syncedClub.length} jogadores</strong> via <strong>${usedSrc}</strong>, e <strong>${Object.keys(mergedMap).length} clubes</strong> atualizados na base deste save.`,
        "alert",
        "btn-primary",
      );
    } catch (err) {
      logError("SYNC", "Falha ao atualizar elencos no save", err);
      showToast(`Erro na sincronização: ${err.message}`, "error", 5000);
      await showCustomModal(
        `Não foi possível atualizar os elencos: ${escapeHtml(err.message)}`,
        "alert",
        "btn-danger",
      );
    }
  }
}

let isEditorInitialized = false;
let isAppInitialized = false;
let _globalNavShortcutsBound = false;
let _builtInFormationOptionsHtml = null;
let _isSyncingSquad = false;

async function syncSaveUIState() {
  const formationSelect = document.getElementById("formationSelect");
  if (formationSelect) {
    if (_builtInFormationOptionsHtml === null) {
      _builtInFormationOptionsHtml = formationSelect.innerHTML;
    } else {
      formationSelect.innerHTML = _builtInFormationOptionsHtml;
    }

    Object.keys(formations || {}).forEach((fmtName) => {
      if (![...formationSelect.options].some((o) => o.value === fmtName)) {
        const opt = document.createElement("option");
        opt.value = opt.innerText = fmtName;
        formationSelect.appendChild(opt);
      }
    });

    const savedFormation = await Storage.getCurrentFormation();
    if (savedFormation && [...formationSelect.options].some((o) => o.value === savedFormation)) {
      formationSelect.value = savedFormation;
    } else {
      formationSelect.value = "4-3-3";
      await Storage.setCurrentFormation("4-3-3");
    }
  }

  ["tableSearchInput", "tablePosFilter", "benchSearchInput", "transferSearchInput", "transferMinOvr"].forEach(
    (id) => {
      const el = document.getElementById(id);
      if (el) el.value = "";
    },
  );
  const transferResults = document.getElementById("transferResultsList");
  if (transferResults) transferResults.innerHTML = "";

  resetTrainingSlots();
  resetFitFilter();
  resetSwapState();

  const fitFilterBtn = document.getElementById("toggleFitFilterBtn");
  if (fitFilterBtn) {
    fitFilterBtn.setAttribute("aria-pressed", "false");
    fitFilterBtn.classList.remove("toggle-pill-active");
    fitFilterBtn.style.background = "";
    fitFilterBtn.style.color = "";
  }
  const swapModeBtn = document.getElementById("toggleSwapModeBtn");
  if (swapModeBtn) {
    swapModeBtn.setAttribute("aria-pressed", "false");
    swapModeBtn.classList.remove("toggle-pill-swap-active");
    swapModeBtn.style.background = "";
    swapModeBtn.style.color = "";
  }
}

export async function setupEventListeners() {
  await syncSaveUIState();

  if (isAppInitialized) {
    initTableEvents();
    initTransferMarket();
    return;
  }
  isAppInitialized = true;

  if (!isEditorInitialized) {
    initEditorEvents();
    isEditorInitialized = true;
  }
  initTableEvents();
  initTransferMarket();

  window.addEventListener("viewChanged", (e) => {
    switchMainView(e.detail);
  });

  const navLinks = {
    navDashboardBtn: "dashboard",
    navPitchBtn: "pitch",
    navTableBtn: "table",
    navTrainingBtn: "training",
    dashToPitchBtn: "pitch",
    dashToTableBtn: "table",
    dashToTransferBtn: "transfer",
    dashToTrainingBtn: "training",
    dashToFinanceBtn: "finance",
    dashToLeagueBtn: "league",
    dashToTeamStatsBtn: "teamStats",
    dashToInboxBtn: "inbox",
    navInboxDashboardBtn: "dashboard",
    navTeamStatsDashboardBtn: "dashboard",
    navLeagueDashboardBtn: "dashboard",
  };

  // Mercado: em "Minhas Vendas" o Voltar retorna à busca; na busca, ao Painel.
  document.getElementById("navTransferDashboardBtn")?.addEventListener("click", (e) => {
    if (e.currentTarget.dataset.backTo === "marketSearch") {
      document.getElementById("transferTabBuyBtn")?.click();
    } else {
      switchMainView("dashboard");
    }
  });

  Object.entries(navLinks).forEach(([id, view]) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener("click", () => {
      switchMainView(view);
    });
    if (id === "dashToInboxBtn") {
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          switchMainView("inbox");
        }
      });
    }
  });

  if (!_globalNavShortcutsBound) {
    _globalNavShortcutsBound = true;
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      const openModal = document.querySelector("#customModal.show");
      if (openModal) return;
      if (getCurrentView() === "playerDetail") {
        e.preventDefault();
        goBackView("dashboard");
      }
    });
  }

  document
    .getElementById("headerBrandBtn")
    ?.addEventListener("click", () => switchMainView("dashboard"));

  document.querySelectorAll("#globalNavBar .global-nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.nav;
      if (target) switchMainView(target);
    });
  });

  // Menu ⋯ do cabeçalho: Treinador, Config, Logs e Sair.
  const headerMenuBtn = document.getElementById("headerMenuBtn");
  const headerMenu = document.getElementById("headerMenu");
  const setHeaderMenu = (open) => {
    if (!headerMenuBtn || !headerMenu) return;
    headerMenu.hidden = !open;
    headerMenuBtn.setAttribute("aria-expanded", String(open));
  };
  headerMenuBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    setHeaderMenu(headerMenu.hidden);
  });
  headerMenu?.addEventListener("click", (e) => {
    if (e.target.closest(".header-menu-item")) setHeaderMenu(false);
  });
  document.addEventListener("click", (e) => {
    if (headerMenu && !headerMenu.hidden && !e.target.closest(".header-menu-wrap")) setHeaderMenu(false);
  });
  // Tab para fora do bloco do menu também fecha.
  document.querySelector(".header-menu-wrap")?.addEventListener("focusout", (e) => {
    if (headerMenu && !headerMenu.hidden && !e.currentTarget.contains(e.relatedTarget)) setHeaderMenu(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && headerMenu && !headerMenu.hidden) {
      setHeaderMenu(false);
      headerMenuBtn?.focus();
    }
  });

  document
    .getElementById("headerSettingsBtn")
    ?.addEventListener("click", () => openSettingsModal());

  document
    .getElementById("headerLogsBtn")
    ?.addEventListener("click", () => openDiagnosticsModal());

  document
    .getElementById("headerHomeBtn")
    ?.addEventListener("click", async () => {
      const leave = await showCustomModal(
        "Voltar ao Menu Principal? Seu progresso já é salvo automaticamente.",
        "confirm",
        "btn-danger",
      );
      if (leave) showScreen("mainMenuScreen");
    });

  // Eventos das Abas do Mercado
  document.getElementById("transferTabBuyBtn")?.addEventListener("click", () => {
    document.getElementById("marketBuySection").style.display = "grid";
    document.getElementById("marketSellSection").style.display = "none";
    document.getElementById("transferTabBuyBtn").className = "btn-primary";
    document.getElementById("transferTabSellBtn").className = "btn-secondary";
    setBackButton(document.getElementById("navTransferDashboardBtn"), "dashboard");
  });

  document.getElementById("transferTabSellBtn")?.addEventListener("click", async () => {
    document.getElementById("marketBuySection").style.display = "none";
    document.getElementById("marketSellSection").style.display = "grid";
    document.getElementById("transferTabBuyBtn").className = "btn-secondary";
    document.getElementById("transferTabSellBtn").className = "btn-primary";
    setBackButton(document.getElementById("navTransferDashboardBtn"), "marketSearch");

    // Atualizar lista de vendas e propostas
    const { renderMyTransferMarketHub } = await import("../core/transferMarket.js");
    await renderMyTransferMarketHub();
  });

  document
    .getElementById("healSquadBtn")
    ?.addEventListener("click", async () => {
      const proceed = await showCustomModal(
        "Deseja curar todos os jogadores lesionados e limpar as suspensões da equipe?",
        "confirm",
        "btn-primary",
      );
      if (proceed) {
        const healed = healSquad();
        if (healed) {
          renderApp();
          showCustomModal(
            "O Departamento Médico foi esvaziado com sucesso!",
            "alert",
            "btn-primary",
          );
        } else {
          showCustomModal(
            "Nenhum jogador precisava de cuidados médicos.",
            "alert",
            "btn-secondary",
          );
        }
      }
    });

  document
    .getElementById("simulateMatchBtn")
    ?.addEventListener("click", () => openPreMatch());

  const syncBtn = document.getElementById("syncSquadBtn");
  syncBtn?.addEventListener("click", async () => {
    if (_isSyncingSquad) return;
    const currentTeam = document.getElementById("dashTeamName")?.innerText;
    const currentOvr = readTeamOverall() || 75;

    if (!currentTeam || currentTeam === "--") return;

    const activeTeamFile = await Storage.getCurrentTeamFile();
    const teamsList = activeTeamFile ? await Storage.getTeamsList() : [];
    const clubMeta = teamsList.find((t) => t.file === activeTeamFile);
    const clubLeague = clubMeta?.league || "";
    const isApiNative = isApiNativeLeague(clubLeague);

    const safeTeam = escapeHtml(currentTeam);
    const providerLabel = isApiNative
      ? "API ao vivo (100% API — sem comparativo com base EA FC)"
      : getActiveSyncSource() === "api-football"
        ? "API-Football (com chave configurada)"
        : "TheSportsDB / ESPN (gratuito) + base EA FC";

    const confirmSync = await showCustomModal(
      `Deseja sincronizar o elenco do <strong>${safeTeam}</strong>?<br><br><small style="color: var(--text-muted);">Fonte: <strong>${providerLabel}</strong>. Isso substituirá os jogadores atuais pelos atletas retornados pela API.</small>`,
      "confirm",
      "btn-primary",
    );

    if (confirmSync) {
      _isSyncingSquad = true;
      syncBtn.disabled = true;
      syncBtn.style.opacity = "0.4";
      showToast(`Sincronizando elenco de ${currentTeam}...`, "info");
      try {
        const newPlayers = await syncSquadWithAPI(currentTeam, currentOvr, {
          league: clubLeague,
        });
        if (newPlayers && newPlayers.length > 0) {
          squad.length = 0;
          squad.push(...newPlayers);

          autoFillTeam();
          await saveToLocal();
          renderApp();

          const usedSource = escapeHtml(newPlayers.source || providerLabel);
          showToast(`Elenco atualizado com ${newPlayers.length} jogadores!`, "success");
          await showCustomModal(
            `Sucesso! O elenco do <strong>${safeTeam}</strong> foi atualizado com ${newPlayers.length} jogadores via <strong>${usedSource}</strong>.`,
            "alert",
            "btn-primary",
          );
        }
      } catch (error) {
        showToast(`Falha na sincronização: ${error.message}`, "error", 5000);
        await showCustomModal(
          `Erro na sincronização: ${escapeHtml(error.message)}`,
          "alert",
          "btn-danger",
        );
      } finally {
        _isSyncingSquad = false;
        syncBtn.disabled = false;
        syncBtn.style.opacity = "1";
      }
    }
  });

  const importSquadBtn = document.getElementById("importSquadBtn");
  const importSquadInput = document.getElementById("importSquadInput");
  if (importSquadBtn && importSquadInput) {
    importSquadBtn.addEventListener("click", () => importSquadInput.click());
    importSquadInput.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;

      const currentOvr = readTeamOverall() || 75;
      try {
        const text = await file.text();
        const importedPlayers = parseImportedSquadFile(text, file.name, currentOvr);
        const safeFileName = escapeHtml(file.name);
        const confirmImport = await showCustomModal(
          `Importar <strong>${importedPlayers.length} jogadores</strong> de <strong>${safeFileName}</strong>?<br><br><small style="color: #888;">O elenco atual será substituído e salvo automaticamente.</small>`,
          "confirm",
          "btn-primary",
        );

        if (confirmImport) {
          squad.length = 0;
          squad.push(...importedPlayers);
          autoFillTeam();
          await saveToLocal();
          renderApp();
          showCustomModal(
            `Elenco atualizado! ${importedPlayers.length} jogadores importados de <strong>${safeFileName}</strong>.`,
            "alert",
            "btn-primary",
          );
        }
      } catch (err) {
        showCustomModal(
          `Erro ao importar elenco: ${escapeHtml(err.message)}`,
          "alert",
          "btn-danger",
        );
      } finally {
        e.target.value = "";
      }
    });
  }

  document
    .getElementById("saveTacticBtn")
    ?.addEventListener("click", async () => {
      const select = document.getElementById("formationSelect");
      if (!select) return;
      const currentFormat = select.value;
      const newName = await showCustomModal(
        "Digite um nome para sua nova Formação (ex: 4-1-3-2 Atacante):",
        "prompt",
        "btn-primary",
      );

      if (newName && newName.trim() !== "") {
        const name = newName.trim();
        if (formations[name]) {
          await showCustomModal(
            "Já existe uma formação com esse nome! Escolha um nome diferente.",
            "alert",
            "btn-danger",
          );
          return;
        }
        formations[name] = JSON.parse(
          JSON.stringify(formations[currentFormat]),
        );
        await saveTacticsToLocal();

        const opt = document.createElement("option");
        opt.value = opt.innerText = name;
        select.appendChild(opt);
        select.value = name;
        await Storage.setCurrentFormation(name);
      }
    });

  const formationSelect = document.getElementById("formationSelect");
  if (formationSelect) {
    formationSelect.addEventListener("change", async (e) => {
      await Storage.setCurrentFormation(e.target.value);
      resetFormationAlignment(e.target.value);
      render();
    });
  }

  initLeagueEvents();

  const fitFilterBtn = document.getElementById("toggleFitFilterBtn");
  if (fitFilterBtn) {
    fitFilterBtn.addEventListener("click", () => {
      const isFitOnly = toggleFitFilter();
      fitFilterBtn.setAttribute("aria-pressed", String(Boolean(isFitOnly)));
      fitFilterBtn.classList.toggle("toggle-pill-active", Boolean(isFitOnly));
      render();
    });
  }
  const swapModeBtn = document.getElementById("toggleSwapModeBtn");
  if (swapModeBtn) {
    swapModeBtn.addEventListener("click", () => {
      const active = toggleSwapMode();
      clearZones();
      swapModeBtn.setAttribute("aria-pressed", String(Boolean(active)));
      swapModeBtn.classList.toggle("toggle-pill-swap-active", Boolean(active));
      if (active) {
        showToast("Modo troca ativo: clique em dois jogadores para trocar.", "info", 3000);
      }
      render();
    });
  }
  const benchSortSelect = document.getElementById("benchSortSelect");
  if (benchSortSelect) benchSortSelect.onchange = render;

  const autoFillBtn = document.getElementById("autoFillBtn");
  if (autoFillBtn) {
    autoFillBtn.onclick = () => {
      autoFillTeam();
      render();
    };
  }

  const exportJsonBtn = document.getElementById("exportJsonBtn");
  if (exportJsonBtn) exportJsonBtn.onclick = downloadJSON;

  document.getElementById("exportImageBtn")?.addEventListener("click", () => {
    if (typeof html2canvas === "undefined") {
      showCustomModal(
        "Exportação de imagem indisponível offline (biblioteca html2canvas não carregada).",
        "alert",
        "btn-warning",
      );
      return;
    }
    exportPitchPng({
      html2canvasFn: html2canvas,
      formation: document.getElementById("formationSelect")?.value || "4-3-3",
    }).catch((err) => {
      console.error("Exportação PNG falhou:", err);
      showCustomModal("Não foi possível gerar o PNG da Prancheta.", "alert", "btn-warning");
    });
  });

  document
    .getElementById("benchSearchInput")
    ?.addEventListener("input", () => {
      render();
    });

  document
    .getElementById("benchList")
    ?.addEventListener("wheel", function (e) {
      if (e.deltaY !== 0) {
        e.preventDefault();
        this.scrollLeft += e.deltaY;
      }
    });
}

export function initCareerEvents(teams) {
  // Menu Principal
  const newGameBtn = document.getElementById("menuNewGameBtn");
  if (newGameBtn)
    newGameBtn.onclick = () => {
      dbgToast("Indo para criação do treinador...", "#1a3a5c");
      showScreen("coachCreationScreen");
    };

  const loadGameBtn = document.getElementById("menuLoadGameBtn");
  if (loadGameBtn)
    loadGameBtn.onclick = async () => {
      dbgToast("Abrindo gerenciador de saves...", "#333");
      const slots = await Storage.getSlots();
      dbgToast(`Encontrados ${slots.length} slots`, "#333");
      let slotsHtml = `
      <div class="load-game-modal">
        <h3 style="color:var(--text); margin: 0 0 18px 0; text-align: center;">Carregar Carreira</h3>
        <div class="load-game-list">
    `;

      if (slots.length === 0) {
        slotsHtml += `<p style="color:var(--text-muted); text-align:center; padding: 20px;">Nenhuma carreira encontrada no navegador. Você pode iniciar um Novo Jogo ou importar um backup (.JSON).</p>`;
      } else {
        slots
          .sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0))
          .forEach((s) => {
            slotsHtml += `
          <div class="save-slot-card" data-id="${escapeHtml(s.id)}">
            <div class="save-slot-info">
              <div class="save-slot-name">${escapeHtml(s.name)}</div>
              <div class="save-slot-meta">${escapeHtml(s.teamName)} • ${escapeHtml(s.date)}</div>
            </div>
            <div class="save-slot-actions">
              <button class="select-save-btn save-slot-btn-play" data-id="${escapeHtml(s.id)}">JOGAR</button>
              <button class="export-save-btn save-slot-btn-export" data-id="${escapeHtml(s.id)}" title="Exportar backup desta carreira">BACKUP</button>
              <button class="delete-save-btn save-slot-btn-delete" data-id="${escapeHtml(s.id)}">Excluir</button>
            </div>
          </div>
        `;
          });
      }

      slotsHtml += `
        </div>
        <div class="load-game-footer">
          <button id="importSaveBackupBtn" class="settings-action-btn settings-action-btn--info" style="flex: 1; margin: 0; padding: 11px 14px;">
            <i data-lucide="upload"></i> IMPORTAR BACKUP (.JSON)
          </button>
          <button id="modalBackBtn" type="button" class="btn-secondary btn-back" data-back-to="mainMenu" style="flex: 1; margin: 0; padding: 11px 14px;">${backButtonInner("mainMenu")}</button>
        </div>
      </div>`;

      const result = await showCustomModal(slotsHtml, "custom");
      if (result === "import_backup") {
        await triggerJsonFileImport();
        loadGameBtn.click();
        return;
      }

      if (result && result.startsWith("export:")) {
        const slotId = result.split(":")[1];
        const bundle = await Storage.exportSlot(slotId);
        const safeTeam = (bundle.slotMeta?.teamName || bundle.coach?.teamName || "carreira")
          .replace(/[^a-z0-9]/gi, "_")
          .toLowerCase();
        downloadBackupObject(bundle, `ctm_save_${safeTeam}_${Date.now()}.json`);
        showToast("Backup da carreira exportado!", "success");
        loadGameBtn.click();
        return;
      }

      if (result && result.startsWith("delete:")) {
        const slotId = result.split(":")[1];
        const confirmDel = await showCustomModal(
          "Tem certeza que deseja excluir esta carreira? Esta ação não pode ser desfeita.",
          "confirm",
          "btn-danger",
        );
        if (confirmDel) {
          await Storage.deleteSlot(slotId);
        }
        loadGameBtn.click(); // Reabrir o modal
        return;
      }

      if (result && result.startsWith("load:")) {
        const slotId = result.split(":")[1];
        await Storage.setActiveSlot(slotId);

        const updatedSlots = await Storage.getSlots();
        const slotIdx = updatedSlots.findIndex((x) => x.id === slotId);
        if (slotIdx !== -1) {
          updatedSlots[slotIdx].lastPlayed = Date.now();
          await Storage.saveSlotsList(updatedSlots);
        }

        const initResult = await initSystem();
        if (initResult === true) {
          const coachInfo = await Storage.getCoachInfo();
          if (coachInfo) {
            // PATCH para saves antigos (Economia e Calendário)
            let coachChanged = false;
            if (!coachInfo.currentDate) {
              coachInfo.currentDate = "2025-07-01";
              coachChanged = true;
            }
            if (coachInfo.budget === undefined) {
              coachInfo.budget = 80000000;
              coachChanged = true;
            }
            if (coachChanged) await Storage.saveCoachInfo(coachInfo);
            showScreen("mainApp");
            await setupEventListeners();
            switchMainView("dashboard");
            updateDashboardCoach(coachInfo);
            render();
          }
        } else {
          await showCustomModal(
            `Erro ao inicializar save: ${escapeHtml(String(initResult))}`,
            "alert",
            "btn-danger",
          );
        }
      }
    };

  const settingsBtn = document.getElementById("menuSettingsBtn");
  if (settingsBtn) {
    settingsBtn.style.opacity = "1";
    settingsBtn.onclick = () => openSettingsModal();
  }

  const backToMenuBtn = document.getElementById("backToMenuBtn");
  if (backToMenuBtn) backToMenuBtn.onclick = () => showScreen("mainMenuScreen");

  const exitBtn = document.getElementById("menuExitBtn");
  if (exitBtn)
    exitBtn.onclick = async () => {
      const ok = await showCustomModal("Deseja realmente sair?", "confirm", "btn-danger");
      if (ok) window.close();
    };
  const nextBtn = document.getElementById("goToTeamSelectBtn");
  if (nextBtn)
    nextBtn.onclick = async () => {
      const name = document.getElementById("setupCoachName")?.value?.trim();
      if (!name) {
        await showCustomModal("Por favor, digite o nome do treinador.", "alert", "btn-warning");
        return;
      }
      dbgToast("Indo para seleção de time...", "#1a3a5c");
      const loadedTeams = Array.isArray(teams) && teams.length > 0 ? teams : await loadTeams();
      if (!loadedTeams || loadedTeams.length === 0) {
        await showCustomModal(
          "Não foi possível carregar a lista de clubes (<code>data/teamsList.json</code>). Verifique se o servidor local está rodando e recarregue a página.",
          "alert",
          "btn-danger",
        );
        return;
      }
      renderVisualTeams(loadedTeams);
      showScreen("teamSelectionScreen");
    };

  const backBtn = document.getElementById("backToCoachBtn");
  if (backBtn) backBtn.onclick = () => showScreen("coachCreationScreen");
}
