import { calculateOVR, applyStatDeltaToOvr, syncPlayerOvrFromForm } from "./appCore.js";
import { calculateMarketValue, isGoalkeeper } from "./appUtils.js";
import { careerRNG } from "./rng.js";

export const TEAM_TRAINING_PLANS = {
  equilibrado: {
    key: "equilibrado",
    label: "Equilibrado",
    intensityMult: 1.0,
    staminaDelta: 4,
    desc: "+4% energia no elenco • Evolução padrão",
  },
  regenerativo: {
    key: "regenerativo",
    label: "Regenerativo & DM",
    intensityMult: 0.75,
    staminaDelta: 18,
    desc: "+18% energia no elenco • Ideal pós-maratona",
  },
  intensivo: {
    key: "intensivo",
    label: "Alta Intensidade",
    intensityMult: 1.35,
    staminaDelta: -7,
    desc: "+35% ganho de treino/XP • -7% energia no elenco",
  },
  tatico: {
    key: "tatico",
    label: "Tático & Moral",
    intensityMult: 1.12,
    staminaDelta: -3,
    desc: "+12% treino • Recupera moral/forma de até 2 atletas",
  },
};

export const STAT_LABELS = {
  vel: "Velocidade",
  fin: "Finalização",
  pas: "Passe",
  dri: "Drible",
  def: "Defesa",
  fis: "Físico",
  sta: "Estamina",
  ref: "Reflexos",
  pos: "Posicionamento",
  alc: "Alcance",
  seg: "Segurança",
  esp: "Espalmada",
};

const ADJACENT_POS_MAP = {
  ZE: ["ZD", "LE", "VOL"],
  ZD: ["ZE", "LD", "VOL"],
  LE: ["ME", "PE", "ZE"],
  LD: ["MD", "PD", "ZD"],
  VOL: ["MC", "ZE", "ZD"],
  MC: ["VOL", "MEI", "ME", "MD"],
  ME: ["PE", "LE", "MC", "MEI"],
  MD: ["PD", "LD", "MC", "MEI"],
  MEI: ["MC", "SA", "PE", "PD"],
  PE: ["ME", "SA", "PD", "CA"],
  PD: ["MD", "SA", "PE", "CA"],
  SA: ["CA", "MEI", "PE", "PD"],
  CA: ["SA", "PE", "PD"],
};

export function getAdjacentTrainablePositions(player) {
  if (!player || isGoalkeeper(player)) return [];
  const current = new Set(player.aptitude || []);
  const main = player.aptitude?.[0] || "MC";
  const pool = ADJACENT_POS_MAP[main] || ["MC", "MEI", "VOL"];
  return pool.filter((p) => !current.has(p));
}

export function getTargetStatsForFocus(player, focus) {
  const isGK = isGoalkeeper(player);
  const fRaw = String(focus || "fisico").trim();
  if (fRaw.toLowerCase().startsWith("pos:")) {
    return [];
  }
  const f = fRaw.toLowerCase();
  if (isGK) {
    if (f === "fisico") return ["sta", "vel", "alc"];
    return ["ref", "pos", "alc", "seg", "esp"];
  }
  if (f === "ataque") return ["vel", "fin", "dri"];
  if (f === "finalizacao") return ["fin", "dri"];
  if (f === "meio") return ["pas", "dri", "fis"];
  if (f === "armacao") return ["pas", "dri"];
  if (f === "defesa") return ["def", "fis", "sta"];
  if (f === "marcacao") return ["def", "fis"];
  if (f === "velocidade") return ["vel", "sta"];
  return ["sta", "fis", "vel"];
}

/**
 * Retorna a categoria de potencial de desenvolvimento do jogador com base na idade
 * @param {number} age
 * @returns {string}
 */
export function getEvolutionPotential(age) {
  const a = parseInt(age) || 25;
  if (a <= 21) return "Jovem Promessa";
  if (a <= 28) return "Auge Técnico";
  if (a <= 32) return "Experiente";
  return "Veterano";
}

/**
 * Calcula o multiplicador de velocidade de evolução de um jogador
 * @param {Object} player Atleta a ser analisado
 * @param {Array} squad Elenco completo
 * @returns {number} Multiplicador final de probabilidade
 */
export function getEvolutionSpeedMultiplier(player, squad) {
  const age = parseInt(player.age) || 25;

  // 1. Multiplicador Base por Idade
  let ageMult = 1.0;
  if (age <= 21) {
    ageMult = 1.0; // Jovens evoluem a todo vapor
  } else if (age <= 28) {
    ageMult = 0.55; // Auge tático cresce de forma regular
  } else if (age <= 32) {
    ageMult = 0.18; // Experientes crescem lentamente
  } else {
    ageMult = 0.04; // Veteranos raramente evoluem atributos, focam em manutenção
  }

  // 2. Modificador por Nota Média (Desempenho)
  let ratingMult = 1.0;
  const avgRating = player.avgRating || 6.0;
  const played = player.matchesPlayed || 0;

  if (played > 0) {
    if (avgRating >= 7.5) {
      ratingMult = 1.30; // Desempenho excelente (+30% de boost)
    } else if (avgRating >= 7.0) {
      ratingMult = 1.15; // Desempenho ótimo (+15% de boost)
    } else if (avgRating < 6.0) {
      ratingMult = 0.70; // Desempenho ruim (-30% de penalidade)
    }
  }

  // 3. Modificador por Frequência de Jogos (Ritmo)
  let freqMult = 1.0;
  const validSquad = (squad || []).filter(Boolean);
  const maxMatches = Math.max(...validSquad.map((pl) => pl.matchesPlayed || 0), 1);
  const freq = played / maxMatches;

  if (played === 0) {
    freqMult = 0.30; // Sem ritmo nenhum de jogo (-70% de penalidade)
  } else if (freq >= 0.7) {
    freqMult = 1.25; // Titular absoluto (+25% de boost)
  } else if (freq < 0.3) {
    freqMult = 0.60; // Pouquíssimo aproveitado (-40% de penalidade)
  }

  return ageMult * ratingMult * freqMult;
}

/**
 * Executa o treinamento de um único jogador
 * @param {Object} player Jogador a treinar
 * @param {string} focus Foco de treino ('ataque', 'meio', 'defesa', 'goleiro', 'fisico')
 * @param {Array} squad Elenco total para cálculo de ritmo
 * @returns {Array} Lista de atributos que aumentaram: [{ attr, label, oldVal, newVal }]
 */
export function trainPlayer(player, focus, squad, options = {}) {
  if (!player) return [];
  const isGK = isGoalkeeper(player);
  const intensityMult = Number(options.intensityMult) || 1.0;
  const focusStr = String(focus || "fisico").trim();
  // Treino com a semente da carreira (semana do treino + jogador + foco).
  const trainRng = careerRNG("training", options.dateKey ?? "", player.id, focusStr);

  const baseChance = 0.40; // 40% de chance base semanal por atributo
  const speedMult = getEvolutionSpeedMultiplier(player, squad);
  const finalChance = baseChance * speedMult * intensityMult;

  // Treinamento especial: Adaptação a uma nova posição secundária
  if (focusStr.toLowerCase().startsWith("pos:") && !isGK) {
    const targetPos = focusStr.slice(4).trim().toUpperCase();
    if (!targetPos) return [];
    if (!player.posTrainXp || typeof player.posTrainXp !== "object") {
      player.posTrainXp = {};
    }
    const apts = Array.isArray(player.aptitude) ? player.aptitude : ["MC"];
    if (apts.includes(targetPos)) return [];

    const xpGain = Math.max(25, Math.min(70, Math.round(48 * Math.max(0.45, speedMult) * intensityMult)));
    player.posTrainXp[targetPos] = (Number(player.posTrainXp[targetPos]) || 0) + xpGain;
    player.lastTrainingGain = {
      focus: focusStr,
      xpGained: [{ attr: targetPos, label: `Adaptação ${targetPos}`, addedXp: xpGain, currentXp: Math.min(100, player.posTrainXp[targetPos]) }],
    };

    if (player.posTrainXp[targetPos] >= 100) {
      apts.push(targetPos);
      player.aptitude = apts;
      delete player.posTrainXp[targetPos];
      return [
        {
          attr: "pos",
          label: "Nova Posição Dominada",
          oldVal: apts[0] || "MC",
          newVal: targetPos,
          isNewPos: true,
        },
      ];
    }
    return [];
  }

  const targetStats = getTargetStatsForFocus(player, focusStr);
  const upgrades = [];
  const xpGained = [];
  const stats = player.stats || {};
  if (!player.trainingXp || typeof player.trainingXp !== "object") {
    player.trainingXp = {};
  }

  const pos = player.aptitude?.[0] || null;
  const beforeCalc = calculateOVR(stats, 0, isGK, pos);

  targetStats.forEach((attr) => {
    if (stats[attr] !== undefined && stats[attr] < 99) {
      if (trainRng.next() < finalChance) {
        const oldVal = stats[attr];
        stats[attr]++;
        player.trainingXp[attr] = 0;
        upgrades.push({
          attr,
          label: STAT_LABELS[attr] || attr.toUpperCase(),
          oldVal,
          newVal: stats[attr],
        });
      } else {
        const xpAdd = Math.max(
          15,
          Math.min(65, Math.round(38 * Math.max(0.35, speedMult) * intensityMult)),
        );
        player.trainingXp[attr] = (Number(player.trainingXp[attr]) || 0) + xpAdd;
        if (player.trainingXp[attr] >= 100) {
          player.trainingXp[attr] -= 100;
          const oldVal = stats[attr];
          stats[attr]++;
          upgrades.push({
            attr,
            label: STAT_LABELS[attr] || attr.toUpperCase(),
            oldVal,
            newVal: stats[attr],
            viaXp: true,
          });
        }
        xpGained.push({
          attr,
          label: STAT_LABELS[attr] || attr.toUpperCase(),
          addedXp: xpAdd,
          currentXp: player.trainingXp[attr],
        });
      }
    }
  });

  player.lastTrainingGain = { focus: focusStr, xpGained };

  if (upgrades.length > 0) {
    const afterCalc = calculateOVR(stats, 0, isGK, pos);
    const safeDelta = Math.max(upgrades.length * 0.25, afterCalc - beforeCalc);
    applyStatDeltaToOvr(player, beforeCalc, beforeCalc + safeDelta);

    // Atualizar Valor de Mercado a partir do OVR base (sem forma temporária)
    player.marketValue = calculateMarketValue(player.baseOvr ?? player.ovr, player.age || 25);
  }

  return upgrades;
}

/**
 * Executa a sessão semanal de treinamento
 * @param {Array} squad Elenco de jogadores
 * @param {Array} slots Slots de treinamento [{ playerId, focus }]
 * @param {Object} options { intensityMult }
 * @returns {Array} Log de evolução: [{ playerName, upgrades: [...], xpGained: [...] }]
 */
export function runWeeklyTraining(squad, slots, options = {}) {
  const evolutionLogs = [];
  const seenIds = new Set();
  const validSquad = (squad || []).filter(Boolean);

  slots.forEach((slot) => {
    if (!slot || !slot.playerId) return;
    const key = String(slot.playerId);
    if (seenIds.has(key)) return;
    seenIds.add(key);

    const player = validSquad.find((p) => String(p.id) === key);
    if (!player || player.matchStatus === "injury") return;

    const upgrades = trainPlayer(player, slot.focus, validSquad, options);
    const xpGained = player.lastTrainingGain?.xpGained || [];
    if (upgrades.length > 0 || xpGained.length > 0) {
      evolutionLogs.push({
        playerName: player.name,
        playerId: player.id,
        focus: slot.focus,
        upgrades,
        xpGained,
      });
    }
  });

  return evolutionLogs;
}

/**
 * Aplica o plano coletivo semanal de treino físico/tático em todo o elenco.
 */
export function applyTeamTrainingPlan(squad, planKey = "equilibrado", options = {}) {
  const plan = TEAM_TRAINING_PLANS[planKey] || TEAM_TRAINING_PLANS.equilibrado;
  const valid = (squad || []).filter((p) => p && p.matchStatus !== "injury");

  valid.forEach((p) => {
    const curFit = Number.isFinite(Number(p.fitness)) ? Number(p.fitness) : 100;
    p.fitness = Math.max(35, Math.min(100, Math.round(curFit + plan.staminaDelta)));
  });

  const formBoostedNames = [];
  if (plan.key === "tatico") {
    const candidates = [...valid]
      .filter((p) => (Number(p.form) || 0) < 2)
      .sort((a, b) => (Number(a.form) || 0) - (Number(b.form) || 0));
    for (const p of candidates.slice(0, 2)) {
      p.form = Math.min(2, (Number(p.form) || 0) + 1);
      syncPlayerOvrFromForm(p);
      formBoostedNames.push(p.name);
    }
  } else if (plan.key === "intensivo") {
    const youngCandidate = valid.find(
      (p) => (parseInt(p.age, 10) || 25) <= 23 && (Number(p.form) || 0) < 2,
    );
    if (youngCandidate && careerRNG("training-plan", options.dateKey ?? "", youngCandidate.id).next() < 0.65) {
      youngCandidate.form = Math.min(2, (Number(youngCandidate.form) || 0) + 1);
      syncPlayerOvrFromForm(youngCandidate);
      formBoostedNames.push(youngCandidate.name);
    }
  }

  return {
    planKey: plan.key,
    planLabel: plan.label,
    intensityMult: plan.intensityMult,
    staminaDelta: plan.staminaDelta,
    affectedCount: valid.length,
    formBoostedNames,
  };
}

/**
 * Sugere automaticamente os melhores atletas e focos para os 3 slots individuais.
 */
export function suggestBestTrainingSlots(squad, count = 3) {
  const valid = (squad || []).filter((p) => p && p.matchStatus !== "injury");
  const ranked = [...valid].sort((a, b) => {
    const score = (p) => {
      const age = parseInt(p.age, 10) || 25;
      const ageScore = age <= 21 ? 45 : age <= 24 ? 32 : age <= 27 ? 18 : 4;
      const ovr = Number(p.ovr ?? p.rating ?? 75);
      const upside = Math.max(0, 95 - ovr);
      const playedBonus = Math.min(20, (p.matchesPlayed || 0) * 2);
      return ageScore + upside * 0.8 + playedBonus;
    };
    return score(b) - score(a);
  });

  const pickFocus = (p) => {
    if (isGoalkeeper(p)) return "Goleiro";
    const pos = p.aptitude?.[0] || "MC";
    if (["ZE", "ZD", "LE", "LD"].includes(pos)) return "Defesa";
    if (["VOL", "MC", "MEI", "ME", "MD"].includes(pos)) return "Meio";
    return "Ataque";
  };

  return ranked.slice(0, count).map((p) => ({
    playerId: String(p.id),
    focus: pickFocus(p),
  }));
}
