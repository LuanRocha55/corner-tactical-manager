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
