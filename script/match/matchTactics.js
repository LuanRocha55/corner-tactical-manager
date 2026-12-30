// Agência tática na partida (camada 1): postura, pressão, ritmo e marcação
// como multiplicadores puros sobre o cálculo de chances dos dois lados.
//
// Determinismo: este módulo não sorteia nada nem lê relógio — só transforma
// decisões já tomadas em multiplicadores. Com os valores neutros (o padrão),
// todos os multiplicadores são exatamente 1: a partida com a mesma semente
// produz o mesmo resultado de antes, sem sorteios extras de RNG.
// Sem imports do grafo do app de propósito: fica testável isolado.

export const MATCH_TACTIC_DEFAULTS = Object.freeze({
  posture: "balanced",
  pressure: "medium",
  rhythm: "normal",
  marking: "zona",
});

const ALIASES = {
  posture: {
    ofensivo: "offensive", ofensiva: "offensive", offensive: "offensive", attacking: "offensive",
    defensivo: "defensive", defensiva: "defensive", defensive: "defensive",
    equilibrado: "balanced", equilibrada: "balanced", balanced: "balanced", normal: "balanced",
  },
  pressure: {
    alta: "high", alto: "high", high: "high",
    baixa: "low", baixo: "low", low: "low",
    media: "medium", médio: "medium", medio: "medium", normal: "medium", medium: "medium",
  },
  rhythm: {
    alto: "high", alta: "high", high: "high", intenso: "high",
    baixo: "low", baixa: "low", low: "low", lento: "low",
    normal: "normal", médio: "normal", medio: "normal",
  },
  marking: {
    individual: "individual", "man-to-man": "individual",
    zona: "zona", zone: "zona", normal: "zona",
    frouxa: "frouxa", loose: "frouxa",
  },
};

function pickTactic(value, aliases, fallback) {
  if (value == null) return fallback;
  const key = String(value).trim().toLowerCase();
  return aliases[key] || fallback;
}

// Normalização idempotente: qualquer save/entrada antiga ou inválida vira o
// padrão neutro, sem exigir migração de campo novo no save.
export function normalizeMatchTactics(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  return {
    posture: pickTactic(src.posture, ALIASES.posture, MATCH_TACTIC_DEFAULTS.posture),
    pressure: pickTactic(src.pressure, ALIASES.pressure, MATCH_TACTIC_DEFAULTS.pressure),
    rhythm: pickTactic(src.rhythm, ALIASES.rhythm, MATCH_TACTIC_DEFAULTS.rhythm),
    marking: pickTactic(src.marking, ALIASES.marking, MATCH_TACTIC_DEFAULTS.marking),
  };
}

const POSTURE_MODS = {
  offensive: { ownChance: 1.3, oppChance: 1.24 },
  balanced: { ownChance: 1.0, oppChance: 1.0 },
  defensive: { ownChance: 0.7, oppChance: 0.76 },
};
const RHYTHM_MODS = {
  high: { ownChance: 1.16, oppChance: 1.16, staminaDrain: 1.25 },
  normal: { ownChance: 1.0, oppChance: 1.0, staminaDrain: 1.0 },
  low: { ownChance: 0.86, oppChance: 0.86, staminaDrain: 0.8 },
};
const PRESSURE_MODS = {
  high: { ownChance: 1.07, oppChance: 0.92, forcedErrorRate: 0.09, staminaDrain: 1.35, oppStaminaDrain: 1.12 },
  medium: { ownChance: 1.0, oppChance: 1.0, forcedErrorRate: 0, staminaDrain: 1.0, oppStaminaDrain: 1.0 },
  low: { ownChance: 0.97, oppChance: 1.04, forcedErrorRate: 0, staminaDrain: 0.85, oppStaminaDrain: 0.98 },
};
const MARKING_MODS = {
  individual: { oppChance: 0.93, staminaDrain: 1.1 },
  zona: { oppChance: 1.0, staminaDrain: 1.0 },
  frouxa: { oppChance: 1.08, staminaDrain: 0.92 },
};

export function getTacticsModifiers(rawTactics) {
  const t = normalizeMatchTactics(rawTactics);
  const posture = POSTURE_MODS[t.posture] || POSTURE_MODS.balanced;
  const rhythm = RHYTHM_MODS[t.rhythm] || RHYTHM_MODS.normal;
  const pressure = PRESSURE_MODS[t.pressure] || PRESSURE_MODS.medium;
  const marking = MARKING_MODS[t.marking] || MARKING_MODS.zona;

  return {
    ownChance: posture.ownChance * rhythm.ownChance * pressure.ownChance,
    oppChance: posture.oppChance * rhythm.oppChance * pressure.oppChance * marking.oppChance,
    forcedErrorRate: pressure.forcedErrorRate,
    staminaDrain:
      rhythm.staminaDrain * pressure.staminaDrain * marking.staminaDrain,
    oppStaminaDrain: pressure.oppStaminaDrain,
  };
}

// Mesma fórmula de chances do minuto em simCore (base 44, razões atk/def),
// com os multiplicadores táticos. Neutro => valores idênticos aos atuais.
export function chanceProbabilities(homePowers, awayPowers, venueFactor = 1, rawTactics, chanceBase = 44) {
  const mods = getTacticsModifiers(rawTactics);
  const homeRatio = Math.pow(
    Math.max(1, homePowers?.atk || 1) / Math.max(1, awayPowers?.def || 1),
    1.35,
  );
  const awayRatio = Math.pow(
    Math.max(1, awayPowers?.atk || 1) / Math.max(1, homePowers?.def || 1),
    1.35,
  );
  const venue = venueFactor ?? 1;
  // Cada time cria conforme o próprio estilo e o do rival: awayChanceMod é quanto o
  // desenho de um deixa o outro criar. Rival neutro vale 1 nos dois.
  const homeChanceMod = (homePowers?.chanceMod ?? 1.0) * venue * (awayPowers?.awayChanceMod ?? 1.0);
  const awayChanceMod = ((homePowers?.awayChanceMod ?? 1.0) / venue) * (awayPowers?.chanceMod ?? 1.0);
  return {
    home: (homeRatio / (homeRatio + 1)) * chanceBase * (homeChanceMod * mods.ownChance),
    away: (awayRatio / (awayRatio + 1)) * chanceBase * (awayChanceMod * mods.oppChance),
  };
}

/**
 * Probabilidade (%) de uma finalização virar gol: finalização do atacante
 * contra reflexo do goleiro, com leve penalidade por cansaço.
 */
export function shotGoalChance(finishing, keeperReflex, stamina = 100) {
  const staminaMult = 0.78 + Math.min(100, stamina ?? 100) / 450;
  const raw = 19 + (finishing - keeperReflex) * 0.45;
  return Math.max(7, Math.min(46, raw * staminaMult));
}

export function tacticsChangeFragments(rawTactics) {
  const t = normalizeMatchTactics(rawTactics);
  const fragments = [];
  if (t.posture === "offensive") fragments.push("postura ofensiva (mais chances dos dois lados)");
  else if (t.posture === "defensive") fragments.push("postura defensiva (menos chances dos dois lados, jogo mais fechado)");
  if (t.pressure === "high") fragments.push("pressão alta (mais erros forçados e mais cansaço)");
  else if (t.pressure === "low") fragments.push("pressão baixa (menos desgaste, adversário com mais espaço)");
  if (t.rhythm === "high") fragments.push("ritmo alto (transições rápidas e mais desgaste)");
  else if (t.rhythm === "low") fragments.push("ritmo baixo (jogo mais lento e menos desgaste)");
  if (t.marking === "individual") fragments.push("marcação individual (dificulta a saída adversária)");
  else if (t.marking === "frouxa") fragments.push("marcação frouxa (menos desgaste, adversário mais confortável)");
  return fragments;
}

export function causalSuffix({ side, tactics } = {}) {
  const t = normalizeMatchTactics(tactics);
  if (side === "for") {
    if (t.pressure === "high") return " A jogada nasceu de um erro forçado pela pressão alta na saída de bola adversária.";
    if (t.posture === "offensive") return " Veio da postura ofensiva, que empurrou o time para frente e abriu o jogo.";
    if (t.rhythm === "high") return " Veio de uma transição rápida do ritmo alto.";
    if (t.marking === "individual") return " A marcação individual travou a saída adversária e abriu o caminho do gol.";
    return "";
  }
  if (side === "against") {
    if (t.posture === "offensive") return " O contra-ataque puniu a postura ofensiva, que deixou espaço atrás.";
    if (t.marking === "frouxa") return " A marcação frouxa deixou o adversário confortável para finalizar.";
    if (t.pressure === "low") return " Com a pressão baixa, o adversário saiu jogando com facilidade até o gol.";
    return "";
  }
  return "";
}

export function halftimeDecisionPrompt(homeScore, awayScore) {
  const diff = (Number(homeScore) || 0) - (Number(awayScore) || 0);
  const suggestion =
    diff < 0
      ? "você está perdendo: considere postura ofensiva ou pressão alta no Banco"
      : diff > 0
        ? "você está vencendo: considere postura defensiva para fechar o jogo"
        : "tudo igual: ajuste postura, pressão ou ritmo se quiser mudar o jogo";
  return `INTERVALO (45'): decisão tática — ${suggestion} (o efeito é imediato na volta). Ou ignore e toque em "Rolar a Bola" para voltar como está.`;
}

// Mesma tabela de papéis de simTactics.getRole (mantida local para este
// módulo não puxar o grafo do app).
export function normalizePos(pos) {
  return pos === "GL" ? "GOL" : pos;
}

export function getRole(pos) {
  const n = normalizePos(pos);
  if (n === "GOL") return "gk";
  if (["ZE", "ZD", "LE", "LD"].includes(n)) return "def";
  if (["VOL", "MC", "MEI", "ME", "MD"].includes(n)) return "mid";
  if (["CA", "SA", "PE", "PD"].includes(n)) return "atk";
  return "mid";
}

/**
 * Rendimento do jogador na vaga: 100% numa posição dele, 85% na mesma linha, 65% em
 * outra linha e 35% com goleiro fora do gol (ou jogador de linha no gol).
 * Regra única: o motor, a Prancheta e o Auto-escalar leem daqui.
 */
export function slotEfficiency(player, slotPos) {
  const slot = normalizePos(slotPos || player?.aptitude?.[0] || "MC");
  const aptitudes = (player?.aptitude || ["MC"]).map(normalizePos);
  if (aptitudes.includes(slot)) return { slot, efficiency: 1.0 };
  const slotRole = getRole(slot);
  const playerRole = getRole(aptitudes[0] || "MC");
  if (slotRole === "gk" || playerRole === "gk") return { slot, efficiency: 0.35 };
  return { slot, efficiency: slotRole === playerRole ? 0.85 : 0.65 };
}

// Contribuição individual na mesma escala de calculateMatchPowers (atk/def/ctrl
// por jogador), usada só para explicar a troca antes de confirmar.
export function playerContribution(player, slotPos) {
  if (!player) return { atk: 0, def: 0, ctrl: 0, stamina: 0, efficiency: 0, slot: normalizePos(slotPos || "MC") };
  const { slot, efficiency } = slotEfficiency(player, slotPos);
  const s = player.stats || {};
  const stamina = Math.max(5, Math.min(100, Number(player.currentStamina ?? 100) || 100));
  const staminaFactor = 0.5 + stamina / 200;
  const isGkSlot = getRole(slot) === "gk";
  const gkDef = ((s.alc ?? 70) + (s.seg ?? 70) + (s.ref ?? 70) + (s.pos ?? 70)) / 4;
  return {
    atk: ((s.fin ?? s.sho ?? 50) * 0.55 + (s.vel ?? 50) * 0.25 + (s.dri ?? 50) * 0.2) * staminaFactor * efficiency,
    def: (isGkSlot ? gkDef : (s.def ?? s.mar ?? 50) * 0.72 + (s.fis ?? 50) * 0.28) * staminaFactor * efficiency,
    ctrl: ((s.pas ?? 50) * 0.65 + (s.dri ?? 50) * 0.35) * staminaFactor * efficiency,
    stamina,
    efficiency,
    slot,
  };
}

export function describeSubstitutionEffect(outPlayer, inPlayer, slotPos) {
  const out = playerContribution(outPlayer, slotPos);
  const into = playerContribution(inPlayer, slotPos);
  const round1 = (v) => Math.round(v * 10) / 10;
  const result = {
    attackDelta: round1(into.atk - out.atk),
    defenseDelta: round1(into.def - out.def),
    controlDelta: round1(into.ctrl - out.ctrl),
    staminaDelta: Math.round(into.stamina - out.stamina),
    lines: [],
    summary: "",
  };
  const outName = outPlayer?.name || "quem sai";
  const inName = inPlayer?.name || "quem entra";

  if (Math.abs(result.staminaDelta) >= 8) {
    result.lines.push(
      result.staminaDelta > 0
        ? `${inName} entra descansado (${Math.round(into.stamina)}% de fôlego contra ${Math.round(out.stamina)}% de ${outName})`
        : `${inName} entra com menos fôlego (${Math.round(into.stamina)}% contra ${Math.round(out.stamina)}% de ${outName})`,
    );
  }
  const labeled = [
    ["Ataque", result.attackDelta],
    ["Defesa", result.defenseDelta],
    ["Controle de bola", result.controlDelta],
  ];
  for (const [label, delta] of labeled) {
    if (delta >= 2) result.lines.push(`${label} sobe com ${inName} (+${Math.round(delta)})`);
    else if (delta <= -2) result.lines.push(`${label} cai com ${inName} (${Math.round(delta)})`);
  }
  const roleOut = getRole(outPlayer?.aptitude?.[0] || into.slot);
  const roleIn = getRole(inPlayer?.aptitude?.[0] || into.slot);
  if (roleOut !== roleIn) {
    result.lines.unshift(
      `Setor trocado: sai ${ROLE_LABEL[roleOut]}, entra ${ROLE_LABEL[roleIn]} na vaga de ${into.slot}`,
    );
  }
  if (isSideSwap(inPlayer?.aptitude?.[0], into.slot) && !(inPlayer?.aptitude || []).map(normalizePos).includes(into.slot)) {
    result.lines.unshift(`Lado trocado: ${inName} é ${inPlayer.aptitude[0]} e vai jogar como ${into.slot}`);
  }
  if (into.efficiency < 1) {
    result.lines.push(`${inName} está improvisado como ${into.slot}: rende menos que o normal nessa posição`);
  }
  const total = result.attackDelta + result.defenseDelta + result.controlDelta;
  result.summary =
    total >= 4
      ? "Troca tende a fortalecer o time."
      : total <= -4
        ? "Troca tende a enfraquecer o time."
        : "Troca equilibrada: muda pouco o equilíbrio da partida.";
  result.lines.push(result.summary);
  return result;
}

const ROLE_LABEL = Object.freeze({ gk: "goleiro", def: "defensor", mid: "meio-campista", atk: "atacante" });

function sideOf(pos) {
  const n = normalizePos(pos || "");
  if (["LE", "ZE", "ME", "PE"].includes(n)) return "E";
  if (["LD", "ZD", "MD", "PD"].includes(n)) return "D";
  return "";
}

// Mesmo papel, lado oposto (LE jogando de LD, PE de PD...).
export function isSideSwap(fromPos, toPos) {
  const a = sideOf(fromPos);
  const b = sideOf(toPos);
  return Boolean(a && b && a !== b && getRole(fromPos) === getRole(toPos));
}

// Prévia de um titular indo para outra posição: rendimento estimado em OVR.
export function describePositionMove(player, toPos) {
  const { slot, efficiency } = slotEfficiency(player, toPos);
  const ovr = Math.round(Number(player?.ovr ?? player?.rating) || 75);
  const estOvr = Math.round(ovr * efficiency);
  const natural = player?.aptitude?.[0] || "?";
  const sideSwap = isSideSwap(natural, slot) && efficiency < 1;
  const outOfPosition = efficiency < 1;
  const name = player?.name || "Jogador";
  const text = outOfPosition
    ? `${name} vai de ${natural} para ${slot}: fora de posição${sideSwap ? " (lado trocado)" : ""}, OVR ${ovr} → ~${estOvr}`
    : `${name} vai para ${slot}: posição dele, OVR ${ovr} mantido`;
  return { slot, efficiency, ovr, estOvr, outOfPosition, sideSwap, text };
}

// Combinações que se contradizem: só alerta, nunca bloqueia.
export function tacticsConflicts(style, rawTactics) {
  const t = normalizeMatchTactics(rawTactics);
  const out = [];
  if (style === "retranca" && t.posture === "offensive")
    out.push("Retranca com postura ofensiva: o estilo recua o time e a postura empurra para frente.");
  if (style === "ataque total" && t.posture === "defensive")
    out.push("Ataque Total com postura defensiva: o estilo manda atacar e a postura segura o bloco atrás.");
  if (style === "retranca" && t.pressure === "high")
    out.push("Retranca com pressão alta: a pressão adianta a marcação que a retranca quer recuada.");
  if (style === "ataque total" && t.rhythm === "low")
    out.push("Ataque Total com ritmo baixo: o estilo pede volume e o ritmo freia as transições.");
  if (style === "contra ataque" && t.rhythm === "low")
    out.push("Contra-ataque com ritmo baixo: o contra-golpe precisa de transição rápida.");
  if (style === "possession" && t.rhythm === "high")
    out.push("Posse com ritmo alto: a posse pede cadência e o ritmo alto acelera e expõe a bola.");
  return out;
}
