const ZONES = ["defesa", "meio", "ataque", "area"];

const SIDE_EVENT_TYPES = new Set([
  "chance",
  "chute-para-fora",
  "defesa",
  "trave",
  "gol",
  "escanteio",
  "erro-forcado",
]);

const OUTCOME_PRIORITY = {
  gol: 6,
  trave: 5,
  defesa: 4,
  "chute-para-fora": 3,
  escanteio: 3,
  "erro-forcado": 2,
  vermelho: 2,
  amarelo: 1,
  lesao: 1,
  exaustao: 0,
  chance: 0,
};

function detectAnuladoVar(events) {
  let lastGolIdx = -1;
  let lastVarIdx = -1;
  events.forEach((ev, i) => {
    if (ev.type === "gol") lastGolIdx = i;
    if (ev.type === "var") lastVarIdx = i;
  });
  return lastVarIdx > lastGolIdx && lastGolIdx >= 0;
}

function resolveOutcome(events) {
  if (!Array.isArray(events) || events.length === 0) return null;
  if (detectAnuladoVar(events)) return "var";
  let best = null;
  let bestScore = -1;
  for (const ev of events) {
    const score = OUTCOME_PRIORITY[ev.type];
    if (score !== undefined && score > bestScore) {
      best = ev.type;
      bestScore = score;
    }
  }
  if (best === "gol") return "gol";
  return best;
}

function isShotOutcome(outcome) {
  return (
    outcome === "gol" ||
    outcome === "defesa" ||
    outcome === "trave" ||
    outcome === "chute-para-fora"
  );
}

const OUTCOME_LABELS = {
  gol: { label: "Gol!", danger: 4, zone: "area" },
  defesa: { label: "Defesa do goleiro", danger: 3, zone: "area" },
  trave: { label: "Na trave", danger: 3, zone: "area" },
  "chute-para-fora": { label: "Chute para fora", danger: 2, zone: "area" },
  escanteio: { label: "Escanteio", danger: 1, zone: "area" },
  chance: { label: "Avancando", danger: 2, zone: "area" },
  "erro-forcado": { label: "Roubada na pressao alta", danger: 2, zone: "ataque" },
  vermelho: { label: "Expulsao", danger: 2, zone: "meio" },
  amarelo: { label: "Falta e cartao amarelo", danger: 1, zone: "meio" },
  var: { label: "Revisao do VAR", danger: 1, zone: "meio" },
  lesao: { label: "Jogo parado", danger: 0, zone: "meio" },
  exaustao: { label: "Jogo parado", danger: 0, zone: "meio" },
};

export function territoryForRegister(register) {
  const from = Number(register?.from) || 0;
  const to = Number(register?.to) || from;
  const k = Math.max(0, to - from);
  if (k === 0) return [];
  const possession = Number(register?.possession) || 50;
  const userMinutes = Math.max(0, Math.min(k, Math.round((k * possession) / 100)));
  const oppMinutes = k - userMinutes;
  const events = Array.isArray(register?.events) ? register.events : [];
  const tactics = register?.tactics || {};
  const chance = register?.chance || {};

  let lanceSide = null;
  for (const ev of events) {
    if (SIDE_EVENT_TYPES.has(ev.type) && (ev.side === "user" || ev.side === "opp")) {
      lanceSide = ev.side;
    }
  }

  const sides = [];
  if (lanceSide === "opp") {
    for (let i = 0; i < userMinutes; i++) sides.push("user");
    for (let i = 0; i < oppMinutes; i++) sides.push("opp");
  } else if (lanceSide === "user") {
    for (let i = 0; i < oppMinutes; i++) sides.push("opp");
    for (let i = 0; i < userMinutes; i++) sides.push("user");
  } else if (userMinutes <= oppMinutes) {
    for (let i = 0; i < userMinutes; i++) sides.push("user");
    for (let i = 0; i < oppMinutes; i++) sides.push("opp");
  } else {
    for (let i = 0; i < oppMinutes; i++) sides.push("opp");
    for (let i = 0; i < userMinutes; i++) sides.push("user");
  }

  const outcome = resolveOutcome(events);
  const shotOutcome = isShotOutcome(outcome);
  const seenSide = { user: false, opp: false };

  function baseZoneIndex(side) {
    let idx = 1;
    const holderChance = side === "user" ? Number(chance.user) || 0 : Number(chance.opp) || 0;
    if (holderChance >= 25) idx += 1;
    if (side === "user") {
      if (tactics.posture === "offensive") idx += 1;
      else if (tactics.posture === "defensive") idx -= 1;
    }
    return Math.max(0, Math.min(2, idx));
  }

  return sides.map((side, position) => {
    const minute = from + position + 1;
    const isLast = position === sides.length - 1;
    const isFirstOfSide = !seenSide[side];
    seenSide[side] = true;

    if (minute === 45 && to === 45) {
      return { minute, side, zone: "meio", danger: 0, label: "Intervalo" };
    }
    if (minute === 90 && to === 90) {
      return { minute, side, zone: "meio", danger: 0, label: "Fim de jogo" };
    }

    if (isLast && outcome && OUTCOME_LABELS[outcome]) {
      const info = OUTCOME_LABELS[outcome];
      return { minute, side, zone: info.zone, danger: info.danger, label: info.label };
    }

    if (!isLast && shotOutcome && lanceSide && side === lanceSide && position === sides.length - 2) {
      return { minute, side, zone: "area", danger: 3, label: "Ataque perigoso" };
    }

    const baseIdx = baseZoneIndex(side);
    if (isFirstOfSide) {
      return {
        minute,
        side,
        zone: ZONES[Math.max(0, baseIdx - 1)],
        danger: 0,
        label: "Saida de bola",
      };
    }

    const zone = ZONES[baseIdx];
    let label = "Bola segura";
    let danger = baseIdx === 1 ? 1 : 0;
    if (baseIdx === 2) {
      if (side === "user" && tactics.posture === "offensive") {
        label = "Pressao";
        danger = 3;
      } else {
        label = "Avancando";
        danger = 2;
      }
    }
    return { minute, side, zone, danger, label };
  });
}
