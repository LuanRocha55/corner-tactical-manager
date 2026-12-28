import { dbgToast, showToast } from "./uiUtils.js";
import { showScreen } from "./views.js";
import { initCareerEvents } from "./uiEvents.js";
import { loadTeams } from "./teams.js";
import { installUiScale } from "./uiScale.js";
import { Storage } from "../core/appStorage.js";
import { installLogger, logInfo, logError } from "../core/appLogger.js";

let _mainCalled = false;

// Fim do carregamento direto para o Painel: libera as telas escondidas pela
// classe boot-jump (posta no <html> pelo index.html antes do primeiro desenho).
function endBootJump() {
  if (typeof document !== "undefined") document.documentElement?.classList?.remove("boot-jump");
}

export async function main() {
  if (_mainCalled) {
    console.warn("main() chamado mais de uma vez — ignorado.");
    return;
  }
  _mainCalled = true;
  installUiScale();
  installLogger();
  logInfo("INIT", "Sistema inicializado");
  dbgToast("Iniciando sistema...", "#333");
  try {
    Storage.requestPersistence().catch(() => {});
    // 0. Inicialização de Slots (MIGRAÇÃO)
    const activeSlot = await Storage.getActiveSlot();
    const slots = await Storage.getSlots();
    if (slots.length === 0) {
      const coach = await Storage.getCoachInfo();
      if (coach) {
        await Storage.saveSlotsList([
          {
            id: "default",
            name: "Carreira Principal",
            teamFile: coach.teamFile,
            teamName: coach.teamName,
            date: coach.startDate || new Date().toLocaleDateString("pt-BR"),
            lastPlayed: Date.now(),
          },
        ]);
      }
    }

    // Carreiras em arquivo (npm run jogar ou Electron): sobrevivem a troca de endereço.
    await Storage.syncSaves();

    // 1. Carrega os times
    let teams = [];
    try {
      dbgToast("Carregando lista de times...", "#333");
      teams = await loadTeams();
      logInfo("INIT", `Times carregados: ${teams.length}`);
      dbgToast(`${teams.length} times carregados`, "#1a5c2a");
    } catch (e) {
      logError("INIT", "Erro ao carregar times", { message: e?.message });
      dbgToast("Erro ao carregar times: " + e.message, "#8b4000");
    }

    // 2. Inicializa os eventos do menu
    initCareerEvents(teams);

    // 4. Inicializa o menu principal ou pula para o Dashboard
    const jumpToDash = localStorage.getItem("fut_jump_to_dash");
    if (jumpToDash === "true") {
      localStorage.removeItem("fut_jump_to_dash");
      
      const { initSystem } = await import("../core/appCore.js");
      const { setupEventListeners } = await import("./uiEvents.js");
      const { render, updateDashboardCoach } = await import("./render.js");
      const { switchMainView } = await import("./views.js");

      await initSystem();
      const coach = await Storage.getCoachInfo();
      
      showScreen("mainApp");
      await setupEventListeners();

      // Carreira nova: o elenco chega na ordem do arquivo (por OVR), o que
      // colocava atacantes na zaga e zagueiros no ataque até o treinador
      // clicar em Auto-Escalar. Escala o melhor XI uma única vez.
      if (coach?.pendingAutoLineup) {
        try {
          const { autoFillTeam } = await import("../tactics/pitchTactics.js");
          autoFillTeam();
        } catch (e) {
          logError("INIT", "Falha na auto-escalação inicial", { message: e?.message });
        }
        delete coach.pendingAutoLineup;
        await Storage.saveCoachInfo(coach);
      }
      switchMainView("dashboard");
      
      if (coach) await updateDashboardCoach(coach);
      render();
      endBootJump();
      dbgToast("Carreira iniciada!", "#1a5c2a");
    } else {
      showScreen("mainMenuScreen");
      dbgToast("Menu pronto!", "#1a5c2a");
    }
  } catch (error) {
    endBootJump();
    logError("INIT", "Erro crítico no Main", { message: error?.message, stack: error?.stack });
    showToast(`Erro crítico ao iniciar: ${error.message}`, "error", 6000);
    dbgToast("ERRO CRÍTICO: " + error.message, "#8b0000", 30000);
    console.error("Erro crítico no Main:", error);
  }
}
