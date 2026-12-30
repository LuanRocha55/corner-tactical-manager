import { escapeHtml, isGoalkeeper } from "../core/appUtils.js";
import { createRNG } from "../core/rng.js";

export const startPenaltyShootout = ({
  homeActivePlayers,
  awayActivePlayers,
  matchInfo,
  currentOpponentName,
  homeScore,
  awayScore,
  isActive,
  isSimulationActive,
  addLog,
  delay,
  playSound,
  soundGoal,
  soundMiss,
  soundWhistle,
  scoreEl,
  isUserHome = true,
  showFinalizeButton,
  onComplete,
  rng = null,
}) => {
  const activeRng = rng || createRNG();
  let cancelled = false;
  let timerId = null;

  const isAlive = () => {
    if (cancelled) return false;
    if (typeof isActive === "function") return Boolean(isActive());
    if (isSimulationActive !== undefined) return Boolean(isSimulationActive);
    return true;
  };

  addLog(
    "O juiz aponta para a marca da cal! Vamos para a emocionante DISPUTA DE PÊNALTIS!",
    "log-chance",
  );

  let homePenScore = 0;
  let awayPenScore = 0;
  let homeKicks = 0;
  let awayKicks = 0;
  let isHomeTurn = true;

  const homeOnPitch = (homeActivePlayers || []).filter((p) => p && !p.isExpelled);
  const awayOnPitch = (awayActivePlayers || []).filter((p) => p && !p.isExpelled);
  const byPenaltySkill = (a, b) =>
    (b.detailedStats?.penalties ?? b.stats?.fin ?? 50) -
    (a.detailedStats?.penalties ?? a.stats?.fin ?? 50);

  const homeKickers = [
    ...homeOnPitch.filter((p) => !isGoalkeeper(p)).sort(byPenaltySkill),
    ...homeOnPitch.filter(isGoalkeeper),
  ];
  const awayKickers = [
    ...awayOnPitch.filter((p) => !isGoalkeeper(p)).sort(byPenaltySkill),
    ...awayOnPitch.filter(isGoalkeeper),
  ];
  if (awayKickers.length === 0) awayKickers.push({ name: "Cobrador adversário", stats: {} });
  if (homeKickers.length === 0) homeKickers.push({ name: "Cobrador", stats: {} });

  const homeGK = homeOnPitch.find(isGoalkeeper) || homeOnPitch[0] || { name: "o goleiro", stats: {} };
  const awayGK = awayOnPitch.find(isGoalkeeper) || awayOnPitch[0] || { name: "o goleiro", stats: {} };

  const executePenalty = async () => {
    if (!isAlive()) return;

    const isHome = isHomeTurn;
    const teamName = escapeHtml(
      isHome ? matchInfo.home || "Seu Time" : currentOpponentName,
    );
    const kicker = isHome
      ? homeKickers[homeKicks % homeKickers.length]
      : awayKickers[awayKicks % awayKickers.length];
    const gk = isHome ? awayGK : homeGK;

    const safeKickerName = escapeHtml(kicker.name);
    const safeGkName = escapeHtml(gk.name);

    addLog(
      `Vai para a cobrança ${safeKickerName} pelo ${teamName}...`,
      "log-neutral",
    );
    await delay(2000);
    if (!isAlive()) return;

    const fin = kicker.detailedStats?.penalties ?? kicker.stats?.fin ?? kicker.stats?.sho ?? 50;
    const ref = isGoalkeeper(gk) ? (gk.stats?.ref || 50) : 20;

    const chance = Math.max(55, Math.min(92, 75 + (fin - ref) * 0.45));
    const goal = activeRng.next() * 100 < chance;

    if (goal) {
      playSound(soundGoal);
      addLog(
        `GOOOOOOOL! ${safeKickerName} bate com categoria e estufa a rede!`,
        "log-goal",
      );
      if (isHome) homePenScore++;
      else awayPenScore++;
    } else {
      playSound(soundMiss);
      if (activeRng.next() > 0.5) {
        addLog(
          `DEFENDEU ${safeGkName}! O paredão vai buscar no cantinho!`,
          "log-foul",
        );
      } else {
        addLog(`PRA FORAAAAA! ${safeKickerName} isola a cobrança!`, "log-foul");
      }
    }

    if (isHome) homeKicks++;
    else awayKicks++;

    if (scoreEl) {
      // "home" é o time do usuário; no placar, o mandante fica à esquerda.
      scoreEl.innerText = isUserHome
        ? `${homeScore} (${homePenScore}) x (${awayPenScore}) ${awayScore}`
        : `${awayScore} (${awayPenScore}) x (${homePenScore}) ${homeScore}`;
    }

    const diff = homePenScore - awayPenScore;
    const homeRem = 5 - homeKicks;
    const awayRem = 5 - awayKicks;

    let finished = false;
    if (homeKicks <= 5 && awayKicks <= 5) {
      if (diff > Math.max(0, awayRem)) finished = true;
      if (-diff > Math.max(0, homeRem)) finished = true;
      if (homeKicks === 5 && awayKicks === 5 && diff !== 0) finished = true;
    } else if (homeKicks === awayKicks && diff !== 0) {
      finished = true;
    }

    if (finished) {
      await delay(2000);
      if (!isAlive()) return;
      const winner = escapeHtml(
        diff > 0 ? matchInfo.home || "Seu Time" : currentOpponentName,
      );
      addLog(
        `FIM DAS COBRANÇAS! O ${winner} VENCE A DISPUTA DE PÊNALTIS!`,
        "log-goal",
      );
      playSound(soundWhistle);
      const result = { home: homePenScore, away: awayPenScore };
      if (typeof onComplete === "function") {
        onComplete(result);
      } else if (typeof showFinalizeButton === "function") {
        window.simPenalties = result;
        showFinalizeButton();
      }
    } else {
      isHomeTurn = !isHomeTurn;
      timerId = setTimeout(executePenalty, 2500);
    }
  };

  timerId = setTimeout(executePenalty, 2500);

  return () => {
    cancelled = true;
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  };
};
