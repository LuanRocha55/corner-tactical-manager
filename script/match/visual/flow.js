const IMPULSES = {
  "chute-para-fora": 1,
  defesa: 1.5,
  trave: 1.5,
  escanteio: 0.5,
  gol: 2.5,
  "erro-forcado": 1,
};

const ICON_BY_EVENT_TYPE = {
  gol: "gol",
  amarelo: "amarelo",
  vermelho: "expulsao",
  lesao: "lesao",
};

function signFor(side) {
  if (side === "user") return 1;
  if (side === "opp") return -1;
  return 0;
}

function detectAnuladoVar(events) {
  let lastGolIdx = -1;
  let lastVarIdx = -1;
  events.forEach((ev, i) => {
    if (ev.type === "gol") lastGolIdx = i;
    if (ev.type === "var") lastVarIdx = i;
  });
  return lastVarIdx > lastGolIdx && lastGolIdx >= 0;
}

function lanceImpulses(register) {
  const events = Array.isArray(register?.events) ? register.events : [];
  const impulses = new Map();
  const anulado = detectAnuladoVar(events);
  let anuladoSide = null;
  for (const ev of events) {
    if (ev.type === "gol" && anulado && !anuladoSide) anuladoSide = ev.side;
    if (anulado && ev.type === "gol") continue;
    const base = IMPULSES[ev.type];
    if (base === undefined) continue;
    const sign = signFor(ev.side);
    if (sign === 0) continue;
    const key = `${ev.type}:${ev.side}`;
    if (!impulses.has(key)) impulses.set(key, base * sign);
  }
  if (anulado && anuladoSide) {
    impulses.set(`gol-anulado:${anuladoSide}`, 1.5 * signFor(anuladoSide));
  }
  return [...impulses.values()];
}

function lanceIcons(register) {
  const events = Array.isArray(register?.events) ? register.events : [];
  const anulado = detectAnuladoVar(events);
  const icons = [];
  const seen = new Set();
  for (const ev of events) {
    if (ev.type === "gol" && anulado) continue;
    const iconType = ICON_BY_EVENT_TYPE[ev.type];
    if (!iconType) continue;
    const key = `${iconType}:${ev.side}`;
    if (seen.has(key)) continue;
    seen.add(key);
    icons.push({ type: iconType, side: ev.side ?? null });
  }
  if (anulado) {
    const gol = events.find((e) => e.type === "gol");
    icons.push({ type: "gol-anulado", side: gol?.side ?? null });
  }
  return icons;
}

export function flowForRegisters(registers) {
  const list = Array.isArray(registers) ? registers : [];
  const byMinute = new Map();

  function ensureMinute(minute) {
    if (!byMinute.has(minute)) byMinute.set(minute, { minute, value: 0, icons: [] });
    return byMinute.get(minute);
  }

  for (const register of list) {
    const from = Number(register?.from) || 0;
    const to = Number(register?.to) || from;
    const possession = Number(register?.possession) || 50;
    const chanceUser = Number(register?.chance?.user) || 0;
    const chanceOpp = Number(register?.chance?.opp) || 0;
    const expected = 0.5 * ((possession - 50) / 50) + 0.5 * ((chanceUser - chanceOpp) / 22);
    for (let m = from + 1; m <= to; m++) {
      ensureMinute(m).value += expected;
    }
  }

  const covered = new Set(byMinute.keys());

  for (const register of list) {
    const to = Number(register?.to) || 0;
    const impulses = lanceImpulses(register);
    if (impulses.length > 0 && to >= 1) {
      for (const impulse of impulses) {
        if (covered.has(to - 1)) ensureMinute(to - 1).value += impulse * 0.4;
        if (covered.has(to)) ensureMinute(to).value += impulse;
        for (let k = 1; to + k <= 90; k++) {
          const decayed = impulse * Math.pow(0.55, k);
          if (Math.abs(decayed) < 0.0001) break;
          if (covered.has(to + k)) ensureMinute(to + k).value += decayed;
        }
      }
    }

    const icons = lanceIcons(register);
    if (icons.length > 0 && to >= 1) {
      const entry = ensureMinute(to);
      for (const icon of icons) entry.icons.push({ minute: to, type: icon.type, side: icon.side });
    }
  }

  const minutes = [...byMinute.values()]
    .filter((e) => e.minute >= 1 && e.minute <= 90)
    .sort((a, b) => a.minute - b.minute)
    .map((e) => ({
      minute: e.minute,
      value: Math.max(-4, Math.min(4, e.value)),
      icons: e.icons,
    }));

  const allIcons = minutes.flatMap((e) => e.icons);

  function peakFor(lo, hi) {
    let user = 0;
    let opp = 0;
    for (const e of minutes) {
      if (e.minute < lo || e.minute > hi) continue;
      if (e.value > user) user = e.value;
      if (e.value < opp) opp = e.value;
    }
    return { user, opp };
  }

  const blocks15 = [];
  for (let b = 0; b < 6; b++) {
    const blockFrom = b * 15 + 1;
    const blockTo = b * 15 + 15;
    let sum = 0;
    for (const e of minutes) {
      if (e.minute >= blockFrom && e.minute <= blockTo) sum += e.value;
    }
    blocks15.push({
      from: blockFrom,
      to: blockTo,
      sum,
      label: sum > 2 ? "usuario melhor" : sum < -2 ? "adversario melhor" : "Equilibrado",
    });
  }

  return {
    minutes,
    icons: allIcons,
    peaks: {
      firstHalf: peakFor(1, 45),
      secondHalf: peakFor(46, 90),
    },
    blocks15,
  };
}
