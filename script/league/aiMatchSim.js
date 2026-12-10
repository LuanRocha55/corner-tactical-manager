export const AI_BASE_EXPECTED_GOALS = 1.3;
export const AI_STRENGTH_COEFFICIENT = 0.06;
export const AI_HOME_FACTOR = 1.12;
export const AI_AWAY_FACTOR = 0.9;
export const AI_NEUTRAL_FACTOR = 1;
export const AI_MIN_EXPECTED_GOALS = 0.15;
export const AI_MAX_EXPECTED_GOALS = 3.2;
export const AI_MAX_GOALS = 7;

export const PENALTY_BASE_CONVERSION = 0.75;
export const PENALTY_OVR_COEFFICIENT = 0.004;
export const PENALTY_MIN_CONVERSION = 0.65;
export const PENALTY_MAX_CONVERSION = 0.85;
export const PENALTY_REGULAR_ROUNDS = 5;
export const PENALTY_MAX_SUDDEN_DEATH_ROUNDS = 20;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function expectedGoals(attOvr, defOvr, venue) {
  const venueFactor =
    venue === "home"
      ? AI_HOME_FACTOR
      : venue === "away"
        ? AI_AWAY_FACTOR
        : venue === "neutral"
          ? AI_NEUTRAL_FACTOR
          : null;
  if (venueFactor === null) {
    throw new RangeError(`Unsupported venue: ${venue}`);
  }

  return clamp(
    AI_BASE_EXPECTED_GOALS *
      Math.exp(AI_STRENGTH_COEFFICIENT * (attOvr - defOvr)) *
      venueFactor,
    AI_MIN_EXPECTED_GOALS,
    AI_MAX_EXPECTED_GOALS,
  );
}

export function samplePoisson(lambda, rng) {
  if (!Number.isFinite(lambda) || lambda < 0) {
    throw new RangeError("lambda must be a finite non-negative number");
  }
  if (!rng || typeof rng.next !== "function") {
    throw new TypeError("rng.next must be a function");
  }

  const threshold = Math.exp(-lambda);
  let product = 1;
  let goals = 0;
  while (product > threshold && goals < AI_MAX_GOALS) {
    product *= rng.next();
    if (product > threshold) goals++;
  }
  return goals;
}

export function simulateAiMatch(homeOvr, awayOvr, rng, { neutral = false } = {}) {
  return {
    homeGoals: samplePoisson(
      expectedGoals(homeOvr, awayOvr, neutral ? "neutral" : "home"),
      rng,
    ),
    awayGoals: samplePoisson(
      expectedGoals(awayOvr, homeOvr, neutral ? "neutral" : "away"),
      rng,
    ),
  };
}

export function simulatePenaltyShootout(homeOvr, awayOvr, rng) {
  const homeConversion = clamp(
    PENALTY_BASE_CONVERSION + PENALTY_OVR_COEFFICIENT * (homeOvr - awayOvr),
    PENALTY_MIN_CONVERSION,
    PENALTY_MAX_CONVERSION,
  );
  const awayConversion = clamp(
    PENALTY_BASE_CONVERSION + PENALTY_OVR_COEFFICIENT * (awayOvr - homeOvr),
    PENALTY_MIN_CONVERSION,
    PENALTY_MAX_CONVERSION,
  );
  const takePenalty = (conversion) => (rng.next() < conversion ? 1 : 0);

  let homePen = 0;
  let awayPen = 0;
  let homeTaken = 0;
  let awayTaken = 0;

  for (let round = 0; round < PENALTY_REGULAR_ROUNDS; round++) {
    homeTaken++;
    homePen += takePenalty(homeConversion);
    if (homePen > awayPen + PENALTY_REGULAR_ROUNDS - awayTaken) {
      return [homePen, awayPen];
    }
    // Depois da cobrança do mandante, o visitante pode já ter vencido:
    // sem esta checagem ele cobraria uma cobrança a mais (e consumiria RNG).
    if (awayPen > homePen + PENALTY_REGULAR_ROUNDS - homeTaken) {
      return [homePen, awayPen];
    }

    awayTaken++;
    awayPen += takePenalty(awayConversion);
    if (awayPen > homePen + PENALTY_REGULAR_ROUNDS - homeTaken) {
      return [homePen, awayPen];
    }
  }

  if (homePen !== awayPen) return [homePen, awayPen];

  for (let round = 0; round < PENALTY_MAX_SUDDEN_DEATH_ROUNDS; round++) {
    homePen += takePenalty(homeConversion);
    awayPen += takePenalty(awayConversion);
    if (homePen !== awayPen) return [homePen, awayPen];
  }

  // Resolve the capped edge case with a seeded draw weighted by both teams.
  const homeTiebreakChance =
    homeConversion / (homeConversion + awayConversion);
  if (rng.next() < homeTiebreakChance) homePen++;
  else awayPen++;
  return [homePen, awayPen];
}
