const test = require("node:test");
const assert = require("node:assert/strict");

const modulesPromise = Promise.all([
  import("../script/league/aiMatchSim.js"),
  import("../script/core/rng.js"),
]);

test("expectedGoals e samplePoisson respeitam seus limites", async () => {
  const [{ expectedGoals, samplePoisson }, { createRNG }] = await modulesPromise;

  assert.equal(expectedGoals(75, 75, "home"), 1.3 * 1.12);
  assert.equal(expectedGoals(75, 75, "away"), 1.3 * 0.9);
  assert.equal(expectedGoals(75, 75, "neutral"), 1.3);
  assert.equal(expectedGoals(10000, -10000, "home"), 3.2);
  assert.equal(expectedGoals(-10000, 10000, "away"), 0.15);
  assert.throws(() => expectedGoals(75, 75, "unknown"), RangeError);
  assert.equal(samplePoisson(0, createRNG(1)), 0);
  assert.equal(samplePoisson(1000, createRNG(1)), 7);
  for (let i = 0; i < 1000; i++) {
    const goals = samplePoisson(3.2, createRNG(i));
    assert.ok(goals >= 0 && goals <= 7);
  }
});

test("simulações de partida e pênaltis repetem com a mesma semente", async () => {
  const [{ simulateAiMatch, simulatePenaltyShootout }, { createRNG }] =
    await modulesPromise;

  assert.deepEqual(
    simulateAiMatch(82, 74, createRNG("same-match-seed")),
    simulateAiMatch(82, 74, createRNG("same-match-seed")),
  );
  assert.deepEqual(
    simulatePenaltyShootout(82, 74, createRNG("same-penalty-seed")),
    simulatePenaltyShootout(82, 74, createRNG("same-penalty-seed")),
  );
});

test("20.000 partidas equilibradas mantêm proporções e média de gols", async () => {
  const [{ simulateAiMatch }, { createRNG }] = await modulesPromise;
  const count = 20000;
  const rng = createRNG("balanced-league-stats");
  let homeWins = 0;
  let draws = 0;
  let goals = 0;

  for (let i = 0; i < count; i++) {
    const { homeGoals, awayGoals } = simulateAiMatch(75, 75, rng);
    goals += homeGoals + awayGoals;
    if (homeGoals > awayGoals) homeWins++;
    else if (homeGoals === awayGoals) draws++;
  }

  assert.ok(homeWins / count >= 0.4 && homeWins / count <= 0.48);
  assert.ok(draws / count >= 0.22 && draws / count <= 0.3);
  assert.ok(goals / count >= 2.3 && goals / count <= 2.9);
});

test("20.000 partidas favorecem o elenco mais forte sem zerar suas derrotas", async () => {
  const [{ simulateAiMatch }, { createRNG }] = await modulesPromise;
  const count = 20000;
  const rng = createRNG("strong-home-team");
  let wins = 0;
  let losses = 0;

  for (let i = 0; i < count; i++) {
    const { homeGoals, awayGoals } = simulateAiMatch(85, 70, rng);
    if (homeGoals > awayGoals) wins++;
    else if (homeGoals < awayGoals) losses++;
  }

  assert.ok(wins / count > 0.85);
  assert.ok(losses / count >= 0.01);
});

test("campo neutro não cria vantagem estatística para o mandante", async () => {
  const [{ simulateAiMatch }, { createRNG }] = await modulesPromise;
  const count = 20000;
  const rng = createRNG("neutral-field");
  let homeWins = 0;
  let awayWins = 0;

  for (let i = 0; i < count; i++) {
    const { homeGoals, awayGoals } = simulateAiMatch(75, 75, rng, {
      neutral: true,
    });
    if (homeGoals > awayGoals) homeWins++;
    else if (awayGoals > homeGoals) awayWins++;
  }

  assert.ok(Math.abs(homeWins / count - awayWins / count) < 0.02);
});

test("pênaltis terminam sem empate e respeitam cinco cobranças iniciais", async () => {
  const [{ simulatePenaltyShootout }, { createRNG }] = await modulesPromise;

  for (let i = 0; i < 500; i++) {
    const [homePen, awayPen] = simulatePenaltyShootout(
      85,
      70,
      createRNG(`penalty-${i}`),
    );
    assert.notEqual(homePen, awayPen);
  }

  let earlyDraws = 0;
  const earlyResult = simulatePenaltyShootout(75, 75, {
    next: () => (earlyDraws++ % 2 === 0 ? 0 : 0.99),
  });
  assert.deepEqual(earlyResult, [4, 0]);
  assert.equal(earlyDraws, 7);

  let regularDraws = 0;
  const regularResult = simulatePenaltyShootout(75, 75, {
    next: () => (regularDraws++ < 9 ? 0 : 0.99),
  });
  assert.deepEqual(regularResult, [5, 4]);
  assert.equal(regularDraws, 10);

  let cappedDraws = 0;
  const cappedResult = simulatePenaltyShootout(75, 75, {
    next: () => {
      cappedDraws++;
      return 0;
    },
  });
  assert.deepEqual(cappedResult, [26, 25]);
  assert.equal(cappedDraws, 51);

  const runCappedShootout = (homeOvr, awayOvr, finalDraw) => {
    let draws = 0;
    const result = simulatePenaltyShootout(homeOvr, awayOvr, {
      next: () => (++draws === 51 ? finalDraw : 0.99),
    });
    assert.equal(draws, 51);
    return result;
  };

  assert.deepEqual(runCappedShootout(85, 70, 0.52), [1, 0]);
  assert.deepEqual(runCappedShootout(70, 85, 0.48), [0, 1]);
});

test("pênaltis da IA: visitante já vencido após cobrança do mandante não cobra a mais", async () => {
  const [{ simulatePenaltyShootout }] = await modulesPromise;
  // 0 = gol, 0.99 = erro (conversão de 75% com OVRs iguais).
  // Rodadas 1–3: 3x3. Rodada 4: mandante erra, visitante faz 4x3.
  // Rodada 5: mandante erra e o visitante já venceu (4 > 3 + 0 restantes),
  // então a quinta cobrança do visitante não pode sair.
  const sequence = [0, 0, 0, 0, 0, 0, 0.99, 0, 0.99];
  let draws = 0;
  const result = simulatePenaltyShootout(75, 75, {
    next: () => (draws++, sequence[draws - 1] ?? 0),
  });
  assert.deepEqual(result, [3, 4]);
  assert.equal(draws, 9, "visitante não cobra a quinta após já ter vencido");
});

test("agência tática: normalização neutra e compatível com saves antigos", async () => {
  const { normalizeMatchTactics, getTacticsModifiers, MATCH_TACTIC_DEFAULTS } =
    await import("../script/match/matchTactics.js");
  assert.deepEqual(normalizeMatchTactics(null), MATCH_TACTIC_DEFAULTS);
  assert.deepEqual(normalizeMatchTactics({}), MATCH_TACTIC_DEFAULTS);
  assert.deepEqual(normalizeMatchTactics({ posture: "ofensiva", pressure: "ALTA", rhythm: "x", marking: 42 }), {
    posture: "offensive", pressure: "high", rhythm: "normal", marking: "zona",
  });
  const neutral = getTacticsModifiers(MATCH_TACTIC_DEFAULTS);
  assert.equal(neutral.ownChance, 1);
  assert.equal(neutral.oppChance, 1);
  assert.equal(neutral.staminaDrain, 1);
  assert.equal(neutral.oppStaminaDrain, 1);
  assert.equal(neutral.forcedErrorRate, 0);
});

test("agência tática: postura ofensiva aumenta as chances dos dois lados (e defensiva diminui)", async () => {
  const { chanceProbabilities } = await import("../script/match/matchTactics.js");
  const powers = { atk: 80, def: 80, chanceMod: 1.08, awayChanceMod: 0.85 };
  const neutral = chanceProbabilities(powers, powers, 1.05, null);
  const offensive = chanceProbabilities(powers, powers, 1.05, { posture: "offensive" });
  const defensive = chanceProbabilities(powers, powers, 1.05, { posture: "defensive" });
  assert.ok(offensive.home > neutral.home, `casa ${offensive.home} > ${neutral.home}`);
  assert.ok(offensive.away > neutral.away, `fora ${offensive.away} > ${neutral.away}`);
  assert.ok(defensive.home < neutral.home);
  assert.ok(defensive.away < neutral.away);
});

test("agência tática: pressão alta aumenta erro forçado e cansaço; narração explica a causa", async () => {
  const { getTacticsModifiers, causalSuffix } = await import("../script/match/matchTactics.js");
  const medium = getTacticsModifiers({ pressure: "medium" });
  const high = getTacticsModifiers({ pressure: "high" });
  const low = getTacticsModifiers({ pressure: "low" });
  assert.ok(high.forcedErrorRate > medium.forcedErrorRate);
  assert.ok(high.staminaDrain > medium.staminaDrain);
  assert.ok(high.oppChance < medium.oppChance);
  assert.ok(low.oppChance > medium.oppChance);
  assert.ok(low.staminaDrain < medium.staminaDrain);
  assert.match(causalSuffix({ side: "for", tactics: { pressure: "high" } }), /erro forçado pela pressão alta/);
  assert.match(causalSuffix({ side: "against", tactics: { posture: "offensive" } }), /postura ofensiva/);
  assert.equal(causalSuffix({ side: "for", tactics: null }), "");
});

test("agência tática: substituição mostra efeito esperado e muda o cálculo", async () => {
  const { describeSubstitutionEffect } = await import("../script/match/matchTactics.js");
  const stats = (ovr) => ({ vel: ovr, fin: ovr, pas: ovr, dri: ovr, def: ovr, fis: ovr, sta: 80 });
  const tiredStarter = {
    id: 8, name: "Vasco - Titular Cansado", aptitude: ["MC"], currentStamina: 55,
    stats: stats(75),
  };
  const freshReserve = {
    id: 18, name: "Vasco - Reserva_descansado", aptitude: ["MC"], currentStamina: 100,
    stats: stats(88),
  };
  const effect = describeSubstitutionEffect(tiredStarter, freshReserve, "MC");
  assert.ok(effect.attackDelta > 2, `ataque ${effect.attackDelta}`);
  assert.ok(effect.staminaDelta >= 8);
  assert.match(effect.lines.join(" "), /descansado/);
  assert.match(effect.summary, /fortalecer/);

  const reverse = describeSubstitutionEffect(freshReserve, tiredStarter, "MC");
  assert.ok(reverse.attackDelta < 0);
  assert.match(reverse.summary, /enfraquecer/);

  const outOfPosition = describeSubstitutionEffect(
    tiredStarter,
    { ...freshReserve, aptitude: ["GOL"] },
    "MC",
  );
  assert.match(outOfPosition.lines.join(" "), /improvisado/);
});

test("F2: prévia aponta setor e lado trocados; troca de posição estima a queda de OVR", async () => {
  const { describeSubstitutionEffect, describePositionMove, isSideSwap } = await import("../script/match/matchTactics.js");
  const zag = { name: "Zagueiro", aptitude: ["ZD"], stats: {} };
  const ata = { name: "Atacante", aptitude: ["CA"], stats: {} };
  const le = { name: "Lateral E", aptitude: ["LE"], stats: {}, ovr: 80 };
  assert.match(describeSubstitutionEffect(zag, ata, "ZD").lines[0], /Setor trocado: sai defensor, entra atacante na vaga de ZD/);
  assert.match(describeSubstitutionEffect({ ...le, name: "LD" , aptitude: ["LD"] }, le, "LD").lines.join(" "), /Lado trocado: Lateral E é LE e vai jogar como LD/);
  assert.doesNotMatch(describeSubstitutionEffect(zag, { ...zag, name: "Outro" }, "ZD").lines.join(" "), /Setor trocado|Lado trocado/);
  assert.equal(isSideSwap("PE", "PD"), true);
  assert.equal(isSideSwap("PE", "CA"), false);
  const move = describePositionMove(le, "LD");
  assert.equal(move.outOfPosition, true);
  assert.equal(move.sideSwap, true);
  assert.equal(move.estOvr, 68);
  assert.match(move.text, /fora de posição \(lado trocado\), OVR 80 → ~68/);
  assert.equal(describePositionMove(le, "LE").outOfPosition, false);
});

test("F2: combinação contraditória de estilo/postura/pressão/ritmo alerta sem bloquear", async () => {
  const { tacticsConflicts } = await import("../script/match/matchTactics.js");
  assert.equal(tacticsConflicts("retranca", { posture: "offensive" }).length, 1);
  assert.equal(tacticsConflicts("retranca", { posture: "offensive", pressure: "high" }).length, 2);
  assert.match(tacticsConflicts("ataque total", { posture: "defensive" })[0], /Ataque Total com postura defensiva/);
  assert.match(tacticsConflicts("possession", { rhythm: "high" })[0], /Posse com ritmo alto/);
  assert.deepEqual(tacticsConflicts("possession", {}), []);
  assert.deepEqual(tacticsConflicts("contra ataque", { posture: "defensive", pressure: "low" }), []);
});

test("agência tática: prompt do intervalo sugere decisão e permite ignorar", async () => {
  const { halftimeDecisionPrompt } = await import("../script/match/matchTactics.js");
  const losing = halftimeDecisionPrompt(0, 2);
  assert.match(losing, /INTERVALO/);
  assert.match(losing, /postura ofensiva/);
  assert.match(losing, /ignore/i);
  assert.match(halftimeDecisionPrompt(2, 0), /postura defensiva/);
  assert.match(halftimeDecisionPrompt(1, 1), /ignore/i);
});
