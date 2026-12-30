import { careerRNG } from "../core/rng.js";
import { simulateAiMatch, simulatePenaltyShootout } from "./aiMatchSim.js";
import { Storage } from "../core/appStorage.js";
import { applyMatchResults, saveToLocal, squad } from "../core/appCore.js";
import { advanceMarketAndSave } from "../core/marketData.js";
import { renderLeagueData, updateLeagueState } from "./leagueRenderer.js";
import { LEAGUES } from "./leagueConfig.js";
import { showCustomModal } from "../ui/uiModal.js";
import {
  normalizeStr,
  parseGameDate,
  toGameDateStr,
  formatGameDateShort,
  isGoalkeeper,
  normalizeCalendarType,
} from "../core/appUtils.js";
import { getLeagueInfo } from "../core/leagueCatalog.js";
import {
  getSeasonStartDate,
  getFIFAEvent,
  advanceAfterMatch,
  advanceAfterFIFAWindow,
} from "../core/fifaCalendar.js";

const FEM_KEYWORDS = [
  "Vrouwen",
  "Fem",
  "NWSL",
  "WSL",
  "Liga F",
  "GPFBL",
  "Arkema PL",
  "Nederland Vrouwen Liga",
  "Women",
  "Damen",
  "Zen",
];

const EURO_KEYWORDS = [
  "premier",
  "laliga",
  "la liga",
  "serie a",
  "serie b",
  "bundesliga",
  "ligue 1",
  "ligue 2",
  "portugal",
  "nederland",
  "belgium",
  "turkey",
  "super lig",
  "turk",
  "scotland",
  "scottish",
  "germany",
  "spain",
  "italy",
  "england",
  "france",
  "eredivisie",
  "pro league",
  "championship",
  "league one",
  "league two",
  "3. liga",
  "allsvenskan",
  "eliteserien",
  "ekstraklasa",
  "superliga",
  "cssl",
  "hellas",
  "ceska",
  "hrvatska",
  "ukrayina",
  "airtricity",
  "hypermotion",
  "finnliiga",
  "wsl",
  "liga f",
  "gpfbl",
  "arkema",
  "vrouwen",
  "damen",
];

const SOUTH_AM_KEYWORDS = [
  "brazil",
  "brasil",
  "brasileir",
  "argentina",
  "lpf",
  "libertadores",
  "sudamericana",
  "primera division",
  "dimayor",
  "uruguay",
  "chile",
  "colombia",
  "peru",
  "ecuador",
  "equador",
  "paraguay",
  "paraguai",
  "bolivia",
  "venezuela",
  "conmebol",
];

// Embaralha com o RNG da carreira (chave estável dada por quem chama).
function shuffleArray(arr, rng = careerRNG("shuffle", arr.length)) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function isFemaleTeamEntry(t) {
  const name = t?.name || "";
  const league = t?.league || "";
  return (
    name.includes("(Fem)") ||
    FEM_KEYWORDS.some((k) => league.includes(k))
  );
}

function buildCupData(
  cupTeamsInput,
  rng = careerRNG("cup-draw", (cupTeamsInput || []).map((t) => t?.id ?? t?.name).join(",")),
) {
  const validSizes = [32, 16, 8, 4, 2];
  const targetSize = validSizes.find((s) => cupTeamsInput.length >= s);
  if (!targetSize) return null;

  const cupTeams = shuffleArray(cupTeamsInput.slice(0, targetSize), rng);
  const phaseNamesBySize = {
    32: [
      "16 avos (Ida)",
      "16 avos (Volta)",
      "Oitavas (Ida)",
      "Oitavas (Volta)",
      "Quartas (Ida)",
      "Quartas (Volta)",
      "Semifinal (Ida)",
      "Semifinal (Volta)",
      "Final",
    ],
    16: [
      "Oitavas (Ida)",
      "Oitavas (Volta)",
      "Quartas (Ida)",
      "Quartas (Volta)",
      "Semifinal (Ida)",
      "Semifinal (Volta)",
      "Final",
    ],
    8: [
      "Quartas (Ida)",
      "Quartas (Volta)",
      "Semifinal (Ida)",
      "Semifinal (Volta)",
      "Final",
    ],
    4: ["Semifinal (Ida)", "Semifinal (Volta)", "Final"],
    2: ["Final"],
  };

  const phase1 = [];
  for (let i = 0; i < targetSize / 2; i++) {
    phase1.push({
      home: cupTeams[i * 2].id,
      away: cupTeams[i * 2 + 1].id,
      played: false,
      homeScore: null,
      awayScore: null,
      homePen: null,
      awayPen: null,
    });
  }

  return {
    currentPhaseIndex: 0,
    phaseNames: phaseNamesBySize[targetSize],
    teams: cupTeams,
    phases: [phase1],
    finished: false,
    winner: null,
  };
}

/**
 * Sorteio dos grupos em 4 potes (por OVR), evitando dois clubes do mesmo país
 * no mesmo grupo, como no sorteio real da Libertadores/Champions. Antes a
 * divisão era aleatória e saíam grupos como Flamengo, Palmeiras e Grêmio.
 * `countryOf(team)` devolve o país (ou null quando desconhecido).
 */
export function drawContinentalGroups(
  teams,
  groupCount,
  countryOf = () => null,
  rng = careerRNG("continental-draw", (teams || []).map((t) => t?.id ?? t?.name ?? t).join(",")),
) {
  // O sorteio é guloso e às vezes trava num grupo sem opção limpa; tenta de
  // novo e fica com o sorteio de menos repetições (normalmente zero).
  const conflicts = (groups) =>
    groups.reduce((sum, g) => {
      const cs = g.map(countryOf).filter(Boolean);
      return sum + (cs.length - new Set(cs).size);
    }, 0);
  let best = null;
  let bestConflicts = Infinity;
  for (let attempt = 0; attempt < 200 && bestConflicts > 0; attempt++) {
    const groups = drawContinentalGroupsOnce(teams, groupCount, countryOf, rng);
    const c = conflicts(groups);
    if (c < bestConflicts) {
      best = groups;
      bestConflicts = c;
    }
  }
  return best;
}

function drawContinentalGroupsOnce(teams, groupCount, countryOf, rng) {
  const sorted = [...teams].sort((a, b) => (Number(b.ovr) || 0) - (Number(a.ovr) || 0));
  const groups = Array.from({ length: groupCount }, () => []);
  for (let pot = 0; pot < 4; pot++) {
    const potTeams = shuffleArray(sorted.slice(pot * groupCount, (pot + 1) * groupCount), rng);
    for (const team of potTeams) {
      const country = countryOf(team);
      const open = groups.filter((g) => g.length === pot);
      const clean = open.filter(
        (g) => !country || !g.some((other) => countryOf(other) === country),
      );
      const pool = clean.length > 0 ? clean : open;
      pool[Math.floor(rng.next() * pool.length)].push(team);
    }
  }
  return groups;
}

function buildContinentalData(contName, contTeamsInput, countryOf = () => null, rng) {
  const groupCount =
    contTeamsInput.length >= 32
      ? 8
      : contTeamsInput.length >= 16
        ? 4
        : contTeamsInput.length >= 8
          ? 2
          : 0;
  if (groupCount === 0) return null;

  const drawn = drawContinentalGroups(contTeamsInput.slice(0, groupCount * 4), groupCount, countryOf, rng);
  const contTeamsInfo = drawn.flat();
  const groups = [];
  for (let i = 0; i < groupCount; i++) {
    const groupTeams = drawn[i].map((t) => ({
      ...t,
      pts: 0,
      p: 0,
      w: 0,
      d: 0,
      l: 0,
      gf: 0,
      ga: 0,
      gd: 0,
    }));
    const groupMatches = [
      { home: groupTeams[0].id, away: groupTeams[1].id, played: false, homeScore: null, awayScore: null, round: 1 },
      { home: groupTeams[2].id, away: groupTeams[3].id, played: false, homeScore: null, awayScore: null, round: 1 },
      { home: groupTeams[0].id, away: groupTeams[2].id, played: false, homeScore: null, awayScore: null, round: 2 },
      { home: groupTeams[3].id, away: groupTeams[1].id, played: false, homeScore: null, awayScore: null, round: 2 },
      { home: groupTeams[3].id, away: groupTeams[0].id, played: false, homeScore: null, awayScore: null, round: 3 },
      { home: groupTeams[1].id, away: groupTeams[2].id, played: false, homeScore: null, awayScore: null, round: 3 },
    ];
    groups.push({
      name: String.fromCharCode(65 + i),
      teams: groupTeams,
      matches: groupMatches,
    });
  }

  const knockoutNames =
    groupCount === 8
      ? ["Oitavas (Ida)", "Oitavas (Volta)", "Quartas (Ida)", "Quartas (Volta)", "Semifinal (Ida)", "Semifinal (Volta)", "Final"]
      : groupCount === 4
        ? ["Quartas (Ida)", "Quartas (Volta)", "Semifinal (Ida)", "Semifinal (Volta)", "Final"]
        : ["Semifinal (Ida)", "Semifinal (Volta)", "Final"];

  return {
    name: contName,
    teams: contTeamsInfo,
    groups,
    currentPhaseIndex: 0,
    phaseNames: [
      "Fase de Grupos",
      "Fase de Grupos",
      "Fase de Grupos",
      ...knockoutNames,
    ],
    phases: [],
    finished: false,
    winner: null,
  };
}

function getSeasonOriginDate(startMonth = 0, baseYear = 2026) {
  const y = Number(baseYear) || 2026;
  const m = Number.isFinite(Number(startMonth)) ? Number(startMonth) : 0;
  return new Date(y, m, 1, 12, 0, 0);
}

function getFirstSundayOnOrAfter(startDate) {
  const d = new Date(startDate.getTime());
  const shift = (7 - d.getDay()) % 7;
  d.setDate(d.getDate() + shift);
  return d;
}

/**
 * Fonte única de cálculo de datas por competição.
 * - Liga: sempre aos domingos, espaçada uniformemente ao longo da temporada.
 * - Copa Nacional: sempre às quartas-feiras (nunca colide com Liga nem Continental).
 * - Continental: sempre às quintas-feiras (nunca colide com Liga nem Copa).
 * Retorna o deslocamento em dias corridos a partir de 01/(startMonth+1)/baseYear.
 */
export function getMatchDate(
  type,
  index,
  totalRounds,
  startMonth = 0,
  baseYear = 2026,
) {
  const origin = getSeasonOriginDate(startMonth, baseYear);
  const firstSunday = getFirstSundayOnOrAfter(origin);
  const originOffset = Math.round((firstSunday - origin) / 86400000);
  const safeIdx = Math.max(0, Number(index) || 0);

  if (type === "league") {
    const safeTotal = Math.max(1, Number(totalRounds) || 38);
    const maxWeek = Math.max(safeTotal - 1, 43);
    const weekIdx =
      safeTotal <= 1
        ? 0
        : Math.floor((safeIdx * maxWeek) / (safeTotal - 1));
    return originOffset + weekIdx * 7;
  }
  if (type === "cup") {
    // Quartas-feiras (+3 dias após o domingo da semana) entre as semanas 2 e 38
    const weekIdx = 2 + Math.floor((safeIdx * 36) / 8);
    return originOffset + weekIdx * 7 + 3;
  }
  if (type === "continental") {
    // Quintas-feiras (+4 dias após o domingo da semana) entre as semanas 3 e 39
    const weekIdx = 3 + Math.floor((safeIdx * 36) / 9);
    return originOffset + weekIdx * 7 + 4;
  }
  return 9999;
}

export function getMatchDateISO(
  type,
  index,
  totalRounds,
  startMonth = 0,
  baseYear = 2026,
) {
  const offsetDays = getMatchDate(type, index, totalRounds, startMonth, baseYear);
  if (offsetDays === 9999 || !Number.isFinite(offsetDays)) return null;
  const d = getSeasonOriginDate(startMonth, baseYear);
  d.setDate(d.getDate() + offsetDays);
  return toGameDateStr(d);
}

export function formatMatchDateISO(dateISO) {
  if (!dateISO) return "";
  const d = parseGameDate(dateISO);
  const months = [
    "Jan",
    "Fev",
    "Mar",
    "Abr",
    "Mai",
    "Jun",
    "Jul",
    "Ago",
    "Set",
    "Out",
    "Nov",
    "Dez",
  ];
  return `${String(d.getDate()).padStart(2, "0")} ${months[d.getMonth()]} ${d.getFullYear()}`;
}

export function formatMatchDate(dateNumber, startMonth = 0, baseYear = 2026) {
  if (dateNumber === 9999 || !Number.isFinite(dateNumber)) return "";
  const d = getSeasonOriginDate(startMonth, baseYear);
  d.setDate(d.getDate() + dateNumber);
  return formatMatchDateISO(toGameDateStr(d));
}

function resolveScheduleTeamName(leagueData, teamId) {
  if (!teamId) return "Desconhecido";
  const allDivTeams = (leagueData?.divisions || []).flatMap((d) => d.table || []);
  const found =
    allDivTeams.find((t) => t.id === teamId) ||
    leagueData?.cup?.teams?.find((t) => t.id === teamId) ||
    leagueData?.continentalCup?.teams?.find((t) => t.id === teamId);
  if (found?.name) return found.name;
  return String(teamId)
    .replace(/\.json$/i, "")
    .replace(/_/g, " ");
}

/**
 * Fonte única do calendário completo do usuário (Liga + Copa + Continental).
 * Garante datas consistentes entre Painel, Liga e Simulador e proíbe dois jogos no mesmo dia.
 */
export function buildUserSeasonSchedule(leagueData, userTeamId, clock = null) {
  if (!leagueData || !userTeamId) return [];

  const startMonth = Number.isFinite(Number(leagueData.startMonth))
    ? Number(leagueData.startMonth)
    : 0;
  const baseYear = Number(leagueData.baseYear) || 2026;
  const divisions = leagueData.divisions || [leagueData];
  const userDiv =
    divisions.find((d) =>
      (d.table || []).some((t) => t.isUser || t.id === userTeamId),
    ) || divisions[0];
  const userTotalRounds = userDiv?.rounds?.length || 0;
  const rawItems = [];

  if (userDiv?.rounds) {
    userDiv.rounds.forEach((round, rIndex) => {
      const m = (round || []).find(
        (x) => x.home === userTeamId || x.away === userTeamId,
      );
      if (!m) return;
      rawItems.push({
        key: `league-${rIndex}`,
        type: "league",
        index: rIndex,
        compName: userDiv.name || "Liga Nacional",
        title: `Rodada ${rIndex + 1}`,
        match: m,
        dateNum: getMatchDate("league", rIndex, userTotalRounds, startMonth, baseYear),
        dateISO: getMatchDateISO("league", rIndex, userTotalRounds, startMonth, baseYear),
        isCurrentActive: rIndex === (leagueData.currentRound || 1) - 1 && !m.played,
      });
    });
  }

  if (leagueData.cup?.phases) {
    leagueData.cup.phases.forEach((phaseMatches, phaseIdx) => {
      const m = (phaseMatches || []).find(
        (x) => x.home === userTeamId || x.away === userTeamId,
      );
      if (!m) return;
      const phaseLabel =
        leagueData.cup.phaseNames?.[phaseIdx] || `Fase ${phaseIdx + 1}`;
      rawItems.push({
        key: `cup-${phaseIdx}`,
        type: "cup",
        index: phaseIdx,
        compName: leagueData.cup.name || "Copa Nacional",
        title: `${leagueData.cup.name || "Copa Nacional"} · ${phaseLabel}`,
        match: m,
        dateNum: getMatchDate("cup", phaseIdx, userTotalRounds, startMonth, baseYear),
        dateISO: getMatchDateISO("cup", phaseIdx, userTotalRounds, startMonth, baseYear),
        isCurrentActive:
          !leagueData.cup.finished &&
          phaseIdx === (leagueData.cup.currentPhaseIndex ?? 0) &&
          !m.played,
      });
    });
  }

  if (leagueData.continentalCup) {
    const cont = leagueData.continentalCup;
    (cont.groups || []).forEach((group) => {
      (group.matches || []).forEach((m) => {
        if (m.home !== userTeamId && m.away !== userTeamId) return;
        const idx = Math.max(0, (m.round || 1) - 1);
        rawItems.push({
          key: `continental-${idx}`,
          type: "continental",
          index: idx,
          compName: cont.name || "Continental",
          title: `${cont.name || "Continental"} · Rodada ${m.round}`,
          match: m,
          dateNum: getMatchDate("continental", idx, userTotalRounds, startMonth, baseYear),
          dateISO: getMatchDateISO("continental", idx, userTotalRounds, startMonth, baseYear),
          isCurrentActive:
            !cont.finished &&
            idx === (cont.currentPhaseIndex ?? 0) &&
            !m.played,
        });
      });
    });

    (cont.phases || []).forEach((phaseMatches, knockoutIdx) => {
      const phaseIdx = knockoutIdx + 3;
      const m = (phaseMatches || []).find(
        (x) => x.home === userTeamId || x.away === userTeamId,
      );
      if (!m) return;
      const phaseLabel = cont.phaseNames?.[phaseIdx] || "Mata-Mata";
      rawItems.push({
        key: `continental-${phaseIdx}`,
        type: "continental",
        index: phaseIdx,
        compName: cont.name || "Continental",
        title: `${cont.name || "Continental"} · ${phaseLabel}`,
        match: m,
        dateNum: getMatchDate("continental", phaseIdx, userTotalRounds, startMonth, baseYear),
        dateISO: getMatchDateISO("continental", phaseIdx, userTotalRounds, startMonth, baseYear),
        isCurrentActive:
          !cont.finished &&
          phaseIdx === (cont.currentPhaseIndex ?? 0) &&
          !m.played,
      });
    });
  }

  const typeOrder = { league: 0, cup: 1, continental: 2 };
  rawItems.sort(
    (a, b) =>
      a.dateNum - b.dateNum ||
      (typeOrder[a.type] ?? 9) - (typeOrder[b.type] ?? 9),
  );

  // Datas reais: as MESMAS regras do relógio da carreira (appCore/simCore):
  // liga fecha a semana, Copa/continental são meio de semana (+3 dias) e
  // Datas FIFA pausam o calendário.
  // Âncora: o próximo jogo ATIVO (o que o simulador vai disputar) cai SEMPRE
  // na data interna do treinador (clock), nos dois sentidos; os seguintes são
  // projetados para frente a partir dela e os já disputados antes dela, para
  // trás. Assim Painel, Liga, inbox e simulador sempre batem, mesmo quando a
  // IA simulou rodadas sem mexer no relógio ou quando o ano-base da liga não
  // coincide com a data inicial da carreira.
  // Sem calendarType salvo, usa o mesmo padrão do simulador/appCore ("eu").
  const calendarType = normalizeCalendarType(
    clock
      ? clock.calendarType || "eu"
      : startMonth >= 6
        ? "eu"
        : "br",
  );
  const seasonStartISO = getSeasonStartDate(baseYear, calendarType);
  // Âncora no DIA DO JOGO (matchDate); save antigo sem ele usa currentDate,
  // que nesse caso já é o dia do jogo. Com o tempo dia a dia, currentDate é
  // "hoje" e pode estar antes do jogo.
  // Data FIFA aberta (fifaWindow.js): matchDate é o dia da etapa, e o clube
  // volta a jogar em fifaWindow.end, o dia em que o pulo antigo caía.
  // Fim anterior a hoje (janela de uma temporada passada) não ancora.
  const fifaEnd =
    clock?.fifaWindow && !clock.fifaWindow.closed && typeof clock.fifaWindow.end === "string" &&
    !(typeof clock.currentDate === "string" && clock.fifaWindow.end < clock.currentDate)
      ? clock.fifaWindow.end
      : null;
  const clockDay = fifaEnd || (typeof clock?.matchDate === "string" && clock.matchDate ? clock.matchDate : clock?.currentDate);
  const clockISO =
    typeof clockDay === "string" &&
    /^\d{4}-\d{2}-\d{2}/.test(clockDay)
      ? clockDay.slice(0, 10)
      : null;
  const anchorIdx = clockISO
    ? rawItems.findIndex((it) => it.isCurrentActive && !it.match.played)
    : -1;

  const cursor = anchorIdx >= 0
    ? {
        date: parseGameDate(clockISO),
        weekDayOffset: Math.max(0, Math.min(6, Number(clock.weekDayOffset) || 0)),
      }
    : { date: parseGameDate(seasonStartISO), weekDayOffset: 0 };
  const skipFifaWindows = () => {
    for (let guard = 0; guard < 12; guard++) {
      const ev = getFIFAEvent(toGameDateStr(cursor.date), calendarType);
      if (!ev) return;
      cursor.date.setDate(
        cursor.date.getDate() +
          advanceAfterFIFAWindow(cursor, ev.type === "tournament"),
      );
    }
  };

  // Datas (Date) por índice: projeção para frente a partir da âncora (ou do
  // início da temporada, sem relógio) e para trás para os anteriores.
  const dates = new Array(rawItems.length);
  const fwdStart = anchorIdx >= 0 ? anchorIdx : 0;
  for (let i = fwdStart; i < rawItems.length; i++) {
    skipFifaWindows();
    dates[i] = new Date(cursor.date.getTime());
    const step = advanceAfterMatch(cursor, rawItems[i].type);
    cursor.date.setDate(cursor.date.getDate() + step.days);
  }
  for (let i = fwdStart - 1; i >= 0; i--) {
    const d = new Date(dates[i + 1].getTime());
    const isMid = (it) => it && (it.type === "cup" || it.type === "continental");
    // Intervalo depois do jogo i (mesmas regras de advanceAfterMatch):
    // no máximo um meio de semana por semana, sempre >= 3 dias entre jogos.
    const gap = isMid(rawItems[i])
      ? (isMid(rawItems[i - 1]) ? 4 : 3)
      : (isMid(rawItems[i - 1]) && !isMid(rawItems[i - 2]) ? 4 : 7);
    d.setDate(d.getDate() - gap);
    dates[i] = d;
  }
  const seasonStart = new Date(
    Math.min(parseGameDate(seasonStartISO).getTime(), (dates[0] || parseGameDate(seasonStartISO)).getTime()),
  );
  const usedDates = new Set();

  return rawItems.map((item, i) => {
    const played = Boolean(item.match.played);
    const dObj = new Date(dates[i].getTime());
    let iso = toGameDateStr(dObj);
    // Garante que o clube do usuário nunca tenha dois jogos na mesma data
    // (as datas já são estritamente crescentes; isto é só uma rede de segurança)
    while (usedDates.has(iso)) {
      dObj.setDate(dObj.getDate() + 1);
      iso = toGameDateStr(dObj);
    }
    usedDates.add(iso);

    const adjustedDateNum = Math.round((dObj - seasonStart) / 86400000);
    const rawRelMonth =
      (dObj.getFullYear() - baseYear) * 12 + (dObj.getMonth() - startMonth);
    const relativeMonth = ((rawRelMonth % 12) + 12) % 12;
    const homeName = resolveScheduleTeamName(leagueData, item.match.home);
    const awayName = resolveScheduleTeamName(leagueData, item.match.away);
    const isHome = item.match.home === userTeamId;
    const opponentId = isHome ? item.match.away : item.match.home;
    const opponentName = isHome ? awayName : homeName;

    return {
      ...item,
      dateNum: adjustedDateNum,
      dateISO: iso,
      dateShort: formatGameDateShort(iso),
      dateDisplay: formatMatchDateISO(iso),
      year: dObj.getFullYear(),
      month: dObj.getMonth(),
      day: dObj.getDate(),
      relativeMonth,
      homeId: item.match.home,
      awayId: item.match.away,
      homeName,
      awayName,
      isHome,
      opponentId,
      opponentName,
      played,
    };
  });
}

/**
 * Retorna o ÚNICO próximo jogo válido do clube do usuário considerando todas as competições.
 */
export function getNextUserFixture(leagueData, userTeamId, clock = null) {
  const schedule = buildUserSeasonSchedule(leagueData, userTeamId, clock);
  const activeCandidates = schedule.filter((item) => item.isCurrentActive && !item.played);
  if (activeCandidates.length > 0) return activeCandidates[0];
  return schedule.find((item) => !item.played) || null;
}

const GENERIC_REGIONS = new Set([
  "internacional",
  "resto do mundo",
  "europa",
  "america do sul",
]);

const SOUTH_AM_COUNTRIES = new Set([
  "brasil",
  "argentina",
  "colombia",
  "chile",
  "uruguai",
  "peru",
  "equador",
  "paraguai",
  "bolivia",
  "venezuela",
]);

const EURO_COUNTRIES = new Set([
  "inglaterra",
  "espanha",
  "alemanha",
  "italia",
  "franca",
  "holanda",
  "paises baixos",
  "portugal",
  "escocia",
  "belgica",
  "turquia",
  "austria",
  "suica",
  "dinamarca",
  "noruega",
  "suecia",
  "polonia",
  "republica tcheca",
  "grecia",
  "croacia",
  "ucrania",
  "irlanda",
  "finlandia",
  "hungria",
  "romenia",
  "chipre",
  "azerbaijao",
]);

export function resolveLeagueCountry(leagueName) {
  if (!leagueName) return "other";
  const info = getLeagueInfo(leagueName);
  if (info?.country) {
    const cNorm = normalizeStr(info.country);
    if (cNorm && !GENERIC_REGIONS.has(cNorm)) {
      if (cNorm === "eua / canada") return "estados unidos";
      return cNorm;
    }
  }

  const ln = normalizeStr(leagueName);
  // América do Sul ANTES da Itália ("Brasileirão Série A" contém "serie a")
  if (ln.includes("brasil") || ln.includes("brazil") || ln.includes("brasileir")) return "brasil";
  if (ln.includes("argentina") || ln.includes("lpf")) return "argentina";
  if (ln.includes("colombia") || ln.includes("dimayor")) return "colombia";
  if (ln.includes("chile")) return "chile";
  if (ln.includes("uruguay") || ln.includes("uruguai")) return "uruguai";
  if (ln.includes("peru")) return "peru";
  if (ln.includes("ecuador") || ln.includes("equador")) return "equador";
  if (ln.includes("paraguay") || ln.includes("paraguai")) return "paraguai";
  if (ln.includes("bolivia")) return "bolivia";
  if (ln.includes("venezuela")) return "venezuela";

  if (ln.includes("serie a") || ln.includes("serie b") || ln.includes("italy") || ln.includes("italia") || ln.includes("calcio")) return "italia";
  if (ln.includes("premier") || ln.includes("efl") || ln.includes("championship") || ln.includes("league one") || ln.includes("league two") || ln.includes("wsl") || ln.includes("england") || ln.includes("inglaterra")) return "inglaterra";
  if (ln.includes("laliga") || ln.includes("la liga") || ln.includes("hypermotion") || ln.includes("liga f") || ln.includes("spain") || ln.includes("espanha")) return "espanha";
  if (ln.includes("bundesliga") || ln.includes("3. liga") || ln.includes("gpfbl") || ln.includes("damen") || ln.includes("germany") || ln.includes("alemanha")) return "alemanha";
  if (ln.includes("ligue 1") || ln.includes("ligue 2") || ln.includes("arkema") || ln.includes("france") || ln.includes("franca")) return "franca";
  if (ln.includes("eredivisie") || ln.includes("nederland") || ln.includes("vrouwen liga") || ln.includes("holanda") || ln.includes("paises baixos")) return "holanda";
  if (ln.includes("liga portugal") || ln.includes("portugal")) return "portugal";
  if (ln.includes("mls") || ln.includes("nwsl") || ln.includes("estados unidos")) return "estados unidos";
  if (ln.includes("scottish") || ln.includes("scotland") || ln.includes("escocia")) return "escocia";
  if (ln.includes("pro league") || ln.includes("belgium") || ln.includes("belgica")) return "belgica";
  if (ln.includes("super lig") || ln.includes("turk") || ln.includes("turquia")) return "turquia";

  return "other";
}

export function isSouthAmericanLeague(leagueName) {
  if (!leagueName) return false;
  const country = resolveLeagueCountry(leagueName);
  if (SOUTH_AM_COUNTRIES.has(country)) return true;
  const ln = normalizeStr(leagueName);
  return SOUTH_AM_KEYWORDS.some((k) => ln.includes(k));
}

export function isEuropeanLeague(leagueName) {
  if (!leagueName) return false;
  if (isSouthAmericanLeague(leagueName)) return false;
  const country = resolveLeagueCountry(leagueName);
  if (EURO_COUNTRIES.has(country)) return true;
  const ln = normalizeStr(leagueName);
  return EURO_KEYWORDS.some((k) => ln.includes(k));
}

const CUP_NAMES_BY_COUNTRY = {
  brasil: "Copa do Brasil",
  inglaterra: "FA Cup",
  espanha: "Copa del Rey",
  alemanha: "DFB-Pokal",
  italia: "Coppa Italia",
  franca: "Coupe de France",
  holanda: "KNVB Beker",
  "paises baixos": "KNVB Beker",
  portugal: "Taça de Portugal",
  argentina: "Copa Argentina",
  "estados unidos": "US Open Cup",
  escocia: "Scottish Cup",
  belgica: "Belgian Cup",
  turquia: "Türkiye Kupası",
};

export function getNationalCupName(countryOrLeague) {
  if (!countryOrLeague) return "Copa Nacional";
  const norm = normalizeStr(countryOrLeague);
  if (CUP_NAMES_BY_COUNTRY[norm]) return CUP_NAMES_BY_COUNTRY[norm];
  const resolved = resolveLeagueCountry(countryOrLeague);
  return CUP_NAMES_BY_COUNTRY[resolved] || "Copa Nacional";
}

function buildNationalCup(userEntry, leagueName, filteredTeams, getClubOvr, rng) {
  const userCountry = resolveLeagueCountry(leagueName);
  let sameCountryPool = filteredTeams.filter((t) => {
    if (t.file === userEntry.id) return false;
    return resolveLeagueCountry(t.league || "") === userCountry;
  });

  sameCountryPool.sort((a, b) => {
    if (a.league === leagueName && b.league !== leagueName) return -1;
    if (b.league === leagueName && a.league !== leagueName) return 1;
    return getClubOvr(b.file, b.ovr) - getClubOvr(a.file, a.ovr);
  });

  // Só completa com times externos caso o país tenha menos de 4 clubes no total
  if (sameCountryPool.length + 1 < 4) {
    const existingIds = new Set(sameCountryPool.map((t) => t.file));
    existingIds.add(userEntry.id);
    const extras = filteredTeams
      .filter((t) => !existingIds.has(t.file))
      .sort((a, b) => getClubOvr(b.file, b.ovr) - getClubOvr(a.file, a.ovr));
    sameCountryPool = sameCountryPool.concat(extras.slice(0, 3 - sameCountryPool.length));
  }

  const totalDomestic = sameCountryPool.length + 1;
  const bracketSize = [32, 16, 8, 4].find((s) => totalDomestic >= s) || 4;
  const cupTeams = [
    userEntry,
    ...sameCountryPool.slice(0, bracketSize - 1).map((t) => ({
      id: t.file,
      name: t.name,
      ovr: getClubOvr(t.file, t.ovr || 70),
    })),
  ];

  const cupData = buildCupData(cupTeams, rng);
  if (cupData) {
    cupData.name = getNationalCupName(userCountry);
  }
  return cupData;
}

export const getAutoLeagueType = async () => {
  const currentTeamFile = await Storage.getCurrentTeamFile();
  if (!currentTeamFile) return "br";

  const availableTeams = await Storage.getTeamsList();

  const userTeamInfo = availableTeams.find((t) => t.file === currentTeamFile);
  if (!userTeamInfo || !userTeamInfo.league) return "br";

  const ln = normalizeStr(userTeamInfo.league);
  if (isSouthAmericanLeague(userTeamInfo.league)) return "br";
  if (ln.includes("premier") || ln.includes("england")) return "en";
  // "Bundesliga" contém "liga": precisa ser testada antes da LaLiga
  if (ln.includes("bundesliga") || ln.includes("germany")) return "de";
  if (ln.includes("serie a") || ln.includes("italy")) return "it";
  if (ln.includes("laliga") || ln.includes("la liga") || ln.includes("spain")) return "es";
  if (ln.includes("ligue 1") || ln.includes("france")) return "fr";
  if (isEuropeanLeague(userTeamInfo.league)) return "euro";
  return "br";
};

export async function autoInitLeague() {
  const currentTeamFile = await Storage.getCurrentTeamFile();
  if (!currentTeamFile) return;

  const availableTeams = await Storage.getTeamsList();
  if (!availableTeams.length) return;

  const userTeamInfo = availableTeams.find((t) => t.file === currentTeamFile);
  if (!userTeamInfo) return;

  const customSquads = await Storage.getCustomSquads();
  const getClubOvr = (file, fallback = 75) => {
    const entry = customSquads?.[file];
    const customOvr = Array.isArray(entry) ? null : Number(entry?.ovr);
    return Number.isFinite(customOvr) && customOvr > 0
      ? Math.round(customOvr)
      : fallback || 75;
  };

  const leagueName = userTeamInfo.league || "Desconhecida";
  const userTeamName = userTeamInfo.name;
  const isFemale = isFemaleTeamEntry(userTeamInfo);

  const filteredTeams = availableTeams.filter((t) =>
    isFemale ? isFemaleTeamEntry(t) : !isFemaleTeamEntry(t),
  );

  const buildDivisionFromLeagueName = (targetLeagueName, level) => {
    const includesUser = targetLeagueName === leagueName;
    let leagueTeams = filteredTeams.filter(
      (t) => t.league === targetLeagueName && (!includesUser || t.file !== currentTeamFile),
    );
    leagueTeams.sort((a, b) => getClubOvr(b.file, b.ovr) - getClubOvr(a.file, a.ovr));
    const maxNonUser = includesUser ? 19 : 20;
    if (leagueTeams.length > maxNonUser) leagueTeams = leagueTeams.slice(0, maxNonUser);

    const table = leagueTeams.map((t) => ({
      id: t.file,
      name: t.name,
      ovr: getClubOvr(t.file, t.ovr),
      pts: 0,
      p: 0,
      w: 0,
      d: 0,
      l: 0,
      gf: 0,
      ga: 0,
      gd: 0,
    }));

    if (includesUser) {
      table.push({
        id: currentTeamFile,
        name: userTeamName,
        isUser: true,
        ovr: getClubOvr(currentTeamFile, userTeamInfo.ovr || 80),
        pts: 0,
        p: 0,
        w: 0,
        d: 0,
        l: 0,
        gf: 0,
        ga: 0,
        gd: 0,
      });
    }

    const shuffledTable = shuffleArray(table, careerRNG("init-division", currentTeamFile, targetLeagueName, level));
    return {
      level,
      name: targetLeagueName,
      table: shuffledTable,
      rounds: generateFixtures(shuffledTable),
    };
  };

  const CONNECTED_LEAGUE_PYRAMIDS = [
    ["Brasileirão Série A", "Brasileirão Série B"],
  ];

  const matchedPyramid = CONNECTED_LEAGUE_PYRAMIDS.find((tiers) =>
    tiers.includes(leagueName),
  );
  const canUsePyramid =
    matchedPyramid &&
    matchedPyramid.every(
      (tierName) =>
        filteredTeams.filter((t) => t.league === tierName).length >= 10,
    );

  const divisions = canUsePyramid
    ? matchedPyramid.map((tierName, idx) =>
        buildDivisionFromLeagueName(tierName, idx + 1),
      )
    : [buildDivisionFromLeagueName(leagueName, 1)];

  const userDivIdx = divisions.findIndex((d) =>
    d.table.some((t) => t.isUser),
  );
  updateLeagueState({ currentViewDivision: userDivIdx !== -1 ? userDivIdx : 0 });

  // 2. FILTRAR COPA NACIONAL (100% doméstica quando o país possui >= 4 clubes)
  const userCupEntry = {
    id: currentTeamFile,
    name: userTeamName,
    ovr: getClubOvr(currentTeamFile, userTeamInfo.ovr || 80),
  };
  const cupData = buildNationalCup(
    userCupEntry,
    leagueName,
    filteredTeams,
    getClubOvr,
  );

  const normLeagueName = normalizeStr(leagueName);
  const isSouthAm = isSouthAmericanLeague(leagueName);
  const isEuro = isEuropeanLeague(leagueName);

  let startMonth = 0; // Jan
  let baseYear = 2026;
  let seasonName = "2026";
  if (isEuro) {
    startMonth = 7; // Agosto
    baseYear = 2025;
    seasonName = "2025/26";
  }

  let contName = "Champions League";
  if (isSouthAm) {
    contName = "Copa Libertadores";
  } else if (!isEuro) {
    contName = "Copa Continental";
  }

  const contPool = filteredTeams.filter((t) => {
    if (isSouthAm) return isSouthAmericanLeague(t.league || "");
    if (isEuro) return isEuropeanLeague(t.league || "");
    return normalizeStr(t.league || "") === normLeagueName;
  });
  contPool.sort((a, b) => getClubOvr(b.file, b.ovr) - getClubOvr(a.file, a.ovr));

  // Vagas por país, como na competição real (Brasil 8, Argentina 6, demais 4 na
  // Libertadores; 5 por país na Champions). Antes entravam os 32 de maior OVR
  // e a Libertadores tinha 24 brasileiros, 3 por grupo.
  const contSlotsFor = (country) =>
    isSouthAm ? (country === "brasil" ? 8 : country === "argentina" ? 6 : 4) : isEuro ? 5 : 32;
  const usedPerCountry = new Map();
  const pickedCont = [];
  for (const t of contPool) {
    if (pickedCont.length >= 32) break;
    const country = resolveLeagueCountry(t.league || "");
    const used = usedPerCountry.get(country) || 0;
    if (used >= contSlotsFor(country)) continue;
    usedPerCountry.set(country, used + 1);
    pickedCont.push(t);
  }
  if (pickedCont.length < 32) {
    const pickedSet = new Set(pickedCont);
    pickedCont.push(...contPool.filter((t) => !pickedSet.has(t)).slice(0, 32 - pickedCont.length));
  }
  let contTeamsInfo = pickedCont.map((t) => ({
    id: t.file,
    name: t.name,
    ovr: getClubOvr(t.file, t.ovr),
  }));

  // Garante o time do usuário e completa até 32 clubes com times do mesmo gênero se o pool regional for pequeno
  if (!contTeamsInfo.some((t) => t.id === currentTeamFile)) {
    const userEntry = {
      id: currentTeamFile,
      name: userTeamName,
      ovr: getClubOvr(currentTeamFile, userTeamInfo.ovr || 80),
    };
    if (contTeamsInfo.length >= 32) {
      contTeamsInfo[contTeamsInfo.length - 1] = userEntry;
    } else {
      contTeamsInfo.unshift(userEntry);
    }
  }

  if (contTeamsInfo.length < 32) {
    const usedCont = new Set(contTeamsInfo.map((t) => t.id));
    const extras = [...filteredTeams]
      .filter((t) => !usedCont.has(t.file))
      .sort((a, b) => getClubOvr(b.file, b.ovr) - getClubOvr(a.file, a.ovr))
      .slice(0, 32 - contTeamsInfo.length)
      .map((t) => ({ id: t.file, name: t.name, ovr: getClubOvr(t.file, t.ovr) }));
    contTeamsInfo.push(...extras);
  }

  const leagueByFile = new Map(availableTeams.map((t) => [t.file, t.league]));
  if (userTeamInfo?.league) leagueByFile.set(currentTeamFile, userTeamInfo.league);
  const continentalData = buildContinentalData(contName, contTeamsInfo, (t) => {
    const league = leagueByFile.get(t.id);
    return league ? resolveLeagueCountry(league) : null;
  });
  const autoType = await getAutoLeagueType();

  const data = {
    currentRound: 1,
    divisions,
    cup: cupData,
    continentalCup: continentalData,
    type: autoType,
    gender: isFemale ? "female" : "male",
    scorers: {},
    assists: {},
    ratings: {},
    history: [],
    startMonth,
    baseYear,
    seasonName,
  };

  await Storage.saveLeagueData(data);
  console.log(
    `[League] Auto-inicializada: ${leagueName}, ${cupData?.phaseNames?.[0] || "Sem Copa"} e ${contName}.`,
  );
}

export async function repairNationalCupIfNeeded(data) {
  if (
    !data ||
    !Array.isArray(data.divisions) ||
    data.divisions.length === 0 ||
    !data.cup ||
    data.cup.finished ||
    data.cup.currentPhaseIndex !== 0 ||
    !Array.isArray(data.cup.phases?.[0]) ||
    data.cup.phases[0].some((m) => m.played)
  ) {
    return false;
  }

  const availableTeams = await Storage.getTeamsList();
  if (!availableTeams.length) return false;

  const teamById = new Map(availableTeams.map((t) => [t.file, t]));
  const flatDivTeams = data.divisions.flatMap((d) => d.table || []);
  const userDivEntry = flatDivTeams.find((t) => t.isUser);
  const userTeamId = userDivEntry?.id || (await Storage.getCurrentTeamFile());
  const userTeamMeta = userTeamId ? teamById.get(userTeamId) : null;
  if (!userTeamMeta?.league) return false;

  const userLeague = userTeamMeta.league;
  const userCountry = resolveLeagueCountry(userLeague);
  if (!userCountry || userCountry === "other") return false;

  const isFemale =
    data.gender === "female" || isFemaleTeamEntry(userTeamMeta);
  const filteredTeams = availableTeams.filter((t) =>
    isFemale ? isFemaleTeamEntry(t) : !isFemaleTeamEntry(t),
  );
  const sameCountryCount = filteredTeams.filter(
    (t) => resolveLeagueCountry(t.league || "") === userCountry,
  ).length;
  if (sameCountryCount < 4) return false;

  const hasForeignCupClub = (data.cup.teams || []).some((ct) => {
    const meta = teamById.get(ct.id);
    if (!meta?.league) return true;
    return resolveLeagueCountry(meta.league) !== userCountry;
  });

  let changed = false;
  const customSquads = await Storage.getCustomSquads();
  const getClubOvr = (file, fallback = 75) => {
    const entry = customSquads?.[file];
    const customOvr = Array.isArray(entry) ? null : Number(entry?.ovr);
    return Number.isFinite(customOvr) && customOvr > 0
      ? Math.round(customOvr)
      : fallback || 75;
  };

  if (
    userLeague === "Brasileirão Série A" &&
    data.divisions.length === 1 &&
    data.currentRound === 1
  ) {
    const serieBTeams = filteredTeams
      .filter((t) => t.league === "Brasileirão Série B")
      .sort((a, b) => getClubOvr(b.file, b.ovr) - getClubOvr(a.file, a.ovr))
      .slice(0, 20);
    if (serieBTeams.length >= 10) {
      const serieBTable = shuffleArray(
        serieBTeams.map((t) => ({
          id: t.file,
          name: t.name,
          ovr: getClubOvr(t.file, t.ovr),
          pts: 0,
          p: 0,
          w: 0,
          d: 0,
          l: 0,
          gf: 0,
          ga: 0,
          gd: 0,
        })),
        careerRNG("repair-serie-b", data.baseYear),
      );
      data.divisions.push({
        level: 2,
        name: "Brasileirão Série B",
        table: serieBTable,
        rounds: generateFixtures(serieBTable),
      });
      changed = true;
    }
  }

  const needsFullCupUpgrade =
    sameCountryCount >= 32 && (data.cup.teams?.length || 0) < 32;

  if (hasForeignCupClub || needsFullCupUpgrade) {
    const userCupEntry = {
      id: userTeamMeta.file,
      name: userDivEntry?.name || userTeamMeta.name,
      ovr: getClubOvr(userTeamMeta.file, userTeamMeta.ovr || 80),
    };
    const rebuiltCup = buildNationalCup(
      userCupEntry,
      userLeague,
      filteredTeams,
      getClubOvr,
      careerRNG("repair-cup", data.baseYear, userLeague),
    );
    if (rebuiltCup) {
      data.cup = rebuiltCup;
      changed = true;
    }
  } else if (!data.cup.name) {
    data.cup.name = getNationalCupName(userCountry);
    changed = true;
  }

  if (
    isSouthAmericanLeague(userLeague) &&
    data.currentRound === 1 &&
    (data.type === "it" || data.startMonth === 7)
  ) {
    data.type = "br";
    data.startMonth = 0;
    data.baseYear = 2026;
    data.seasonName = "2026";
    changed = true;
  }

  let coachChanged = false;
  if (data.currentRound === 1 && Number(data.baseYear) >= 2025) {
    const coach = await Storage.getCoachInfo();
    if (
      coach &&
      typeof coach.currentDate === "string" &&
      coach.currentDate.startsWith("2024-")
    ) {
      coach.currentDate = `${data.baseYear}${coach.currentDate.slice(4)}`;
      if (typeof coach.matchDate === "string" && coach.matchDate.startsWith("2024-")) {
        coach.matchDate = `${data.baseYear}${coach.matchDate.slice(4)}`;
      }
      await Storage.saveCoachInfo(coach);
      coachChanged = true;
    }
  }

  if (changed) {
    await Storage.saveLeagueData(data);
  }
  return changed || coachChanged;
}

export async function createNewLeague(
  leagueType = "br",
  existingDivisions = null,
  gender = "male",
  qualifiedIds = [],
) {
  const myTeamName = (await Storage.getCoachInfo())?.teamName || "Meu Time";
  const myTeamId = (await Storage.getCurrentTeamFile()) || "meu_time";
  let divisions = [];

  const normType = normalizeStr(leagueType);
  const isEuro =
    ["en", "es", "it", "de", "fr", "euro"].includes(normType) ||
    (normType !== "br" && EURO_KEYWORDS.some((k) => normType.includes(k)));

  let startMonth = 0;
  let baseYear = 2026;
  let seasonName = "2026";

  const oldData = await Storage.getLeagueData();
  const resolvedGender = gender || oldData?.gender || "male";

  if (oldData && oldData.baseYear) {
    baseYear = oldData.baseYear + 1;
    if (isEuro) {
      startMonth = 7;
      const yearNum = Number(baseYear) || 2025;
      seasonName = `${yearNum}/${(yearNum + 1).toString().slice(-2)}`;
    } else {
      seasonName = `${baseYear}`;
    }
  } else if (isEuro) {
    startMonth = 7;
    baseYear = 2025;
    seasonName = "2025/26";
  }

  const allAvailableTeams = await Storage.getTeamsList();
  // Sorteios desta temporada (tabelas, divisões abstratas, copa) com a semente da carreira.
  const leagueGenRng = careerRNG("new-league", normType, resolvedGender, baseYear);
  const customSquads = await Storage.getCustomSquads();
  const getClubOvr = (file, fallback = 75) => {
    const entry = customSquads?.[file];
    const customOvr = Array.isArray(entry) ? null : Number(entry?.ovr);
    return Number.isFinite(customOvr) && customOvr > 0
      ? Math.round(customOvr)
      : fallback || 75;
  };
  const genderFilteredAll = allAvailableTeams.filter((t) =>
    resolvedGender === "female" ? isFemaleTeamEntry(t) : !isFemaleTeamEntry(t),
  );

  if (existingDivisions) {
    divisions = existingDivisions;
    // Promoção e Rebaixamento
    for (let i = 0; i < divisions.length - 1; i++) {
      const higherDiv = divisions[i];
      const lowerDiv = divisions[i + 1];
      higherDiv.table.sort(
        (a, b) => b.pts - a.pts || b.w - a.w || b.gd - a.gd || b.gf - a.gf,
      );
      lowerDiv.table.sort(
        (a, b) => b.pts - a.pts || b.w - a.w || b.gd - a.gd || b.gf - a.gf,
      );

      const maxReleg = resolveLeagueCountry(higherDiv.name) === "brasil" ? 4 : 3;
      const relegCount = Math.min(maxReleg, Math.floor(higherDiv.table.length / 4), lowerDiv.table.length);
      const relegated = higherDiv.table.splice(-relegCount, relegCount);
      const promoted = lowerDiv.table.splice(0, relegCount);

      higherDiv.table.push(...promoted);
      lowerDiv.table.push(...relegated);
    }
    divisions.forEach((div) => {
      div.table.forEach((t) => {
        t.pts = 0;
        t.p = 0;
        t.w = 0;
        t.d = 0;
        t.l = 0;
        t.gf = 0;
        t.ga = 0;
        t.gd = 0;
      });
      div.rounds = generateFixtures(div.table);
    });
  } else {
    let pool = genderFilteredAll.filter((t) => t.file !== myTeamId);

    const leaguePool = pool.filter((t) => {
      const ln = normalizeStr(t.league || "");
      if (
        normType === "br" &&
        (ln.includes("brazil") ||
          ln.includes("brasil") ||
          ln.includes("libertadores") ||
          ln.includes("sudamericana") ||
          ln.includes("primera division") ||
          ln.includes("lpf") ||
          ln.includes("colombia") ||
          ln.includes("chile") ||
          ln.includes("uruguay") ||
          ln.includes("peru") ||
          ln.includes("ecuador") ||
          ln.includes("paraguay") ||
          ln.includes("bolivia") ||
          ln.includes("venezuela") ||
          ln.includes("argentina"))
      ) {
        return true;
      }
      if (
        normType === "en" &&
        (ln.includes("premier") ||
          ln.includes("england") ||
          ln.includes("championship") ||
          ln.includes("league one") ||
          ln.includes("league two") ||
          ln.includes("wsl"))
      ) {
        return true;
      }
      if (
        normType === "es" &&
        (ln.includes("laliga") ||
          ln.includes("la liga") ||
          ln.includes("spain") ||
          ln.includes("hypermotion") ||
          ln.includes("liga f"))
      ) {
        return true;
      }
      if (
        normType === "it" &&
        !isSouthAmericanLeague(t.league || "") &&
        (ln.includes("serie a") ||
          ln.includes("italy") ||
          ln.includes("serie bkt") ||
          ln.includes("calcio"))
      ) {
        return true;
      }
      if (
        normType === "de" &&
        (ln.includes("bundesliga") ||
          ln.includes("germany") ||
          ln.includes("3. liga") ||
          ln.includes("gpfbl") ||
          ln.includes("damen"))
      ) {
        return true;
      }
      if (
        normType === "fr" &&
        (ln.includes("ligue 1") ||
          ln.includes("ligue 2") ||
          ln.includes("france") ||
          ln.includes("arkema"))
      ) {
        return true;
      }
      return false;
    });

    if (leaguePool.length > 0) pool = leaguePool;
    pool.sort((a, b) => {
      if (normType === "br") {
        const aBr = /brasileir|brazil/i.test(a.league || "");
        const bBr = /brasileir|brazil/i.test(b.league || "");
        if (aBr !== bBr) return aBr ? -1 : 1;
      }
      return getClubOvr(b.file, b.ovr) - getClubOvr(a.file, a.ovr);
    });

    let level = 1;
    while (pool.length > 0 && level <= 3) {
      const size = level === 1 ? 19 : 20;
      if (pool.length < 10) break;
      let divTeams = pool
        .splice(0, size)
        .map((t) => ({ id: t.file, name: t.name, ovr: getClubOvr(t.file, t.ovr) }));
      divTeams = shuffleArray(divTeams, leagueGenRng);

      const table = [];
      if (level === 1) {
        table.push({
          id: myTeamId,
          name: myTeamName,
          isUser: true,
          ovr: getClubOvr(myTeamId, 80),
          pts: 0,
          p: 0,
          w: 0,
          d: 0,
          l: 0,
          gf: 0,
          ga: 0,
          gd: 0,
        });
      }
      divTeams.forEach((t) =>
        table.push({
          id: t.id,
          name: t.name,
          ovr: t.ovr,
          isUser: false,
          pts: 0,
          p: 0,
          w: 0,
          d: 0,
          l: 0,
          gf: 0,
          ga: 0,
          gd: 0,
        }),
      );

      divisions.push({
        level,
        name: `${level}ª Divisão`,
        table,
        rounds: generateFixtures(table),
      });
      level++;
    }

    if (divisions.length === 0) {
      const myNorm = normalizeStr(myTeamName);
      const abstractTeams = (LEAGUES[normType] || LEAGUES["br"]).filter(
        (t) => normalizeStr(t.name) !== myNorm,
      );
      const shuf = shuffleArray(abstractTeams, leagueGenRng);
      const table = [
        {
          id: myTeamId,
          name: myTeamName,
          isUser: true,
          ovr: 80,
          pts: 0,
          p: 0,
          w: 0,
          d: 0,
          l: 0,
          gf: 0,
          ga: 0,
          gd: 0,
        },
      ];
      shuf.forEach((t) =>
        table.push({
          id: t.id,
          name: t.name,
          ovr: t.ovr,
          isUser: false,
          pts: 0,
          p: 0,
          w: 0,
          d: 0,
          l: 0,
          gf: 0,
          ga: 0,
          gd: 0,
        }),
      );
      divisions.push({
        level: 1,
        name: "1ª Divisão",
        table,
        rounds: generateFixtures(table),
      });
    }
  }

  // Gera os times da Copa Nacional (prioriza apenas times do mesmo país)
  const myTeamMeta = genderFilteredAll.find((t) => t.file === myTeamId);
  const cupCountry =
    myTeamMeta?.league
      ? resolveLeagueCountry(myTeamMeta.league)
      : normType === "br"
        ? "brasil"
        : normType === "en"
          ? "inglaterra"
          : normType === "es"
            ? "espanha"
            : normType === "it"
              ? "italia"
              : normType === "de"
                ? "alemanha"
                : normType === "fr"
                  ? "franca"
                  : "other";

  let cupPool = [];
  const usedCupIds = new Set([myTeamId]);
  divisions.forEach((d) => {
    d.table.forEach((t) => {
      if (!t.isUser && !usedCupIds.has(t.id)) {
        usedCupIds.add(t.id);
        cupPool.push({ id: t.id, name: t.name, ovr: t.ovr || 75 });
      }
    });
  });

  if (cupCountry !== "other") {
    const domesticExtras = genderFilteredAll
      .filter(
        (t) =>
          !usedCupIds.has(t.file) &&
          resolveLeagueCountry(t.league || "") === cupCountry,
      )
      .sort((a, b) => getClubOvr(b.file, b.ovr) - getClubOvr(a.file, a.ovr))
      .map((t) => {
        usedCupIds.add(t.file);
        return { id: t.file, name: t.name, ovr: getClubOvr(t.file, t.ovr || 75) };
      });
    cupPool = cupPool.concat(domesticExtras);
  }

  // Só completa com times externos se houver menos de 4 clubes no país
  if (cupPool.length + 1 < 4) {
    const extraCup = genderFilteredAll
      .filter((t) => !usedCupIds.has(t.file))
      .sort((a, b) => getClubOvr(b.file, b.ovr) - getClubOvr(a.file, a.ovr))
      .slice(0, 3 - cupPool.length)
      .map((t) => ({ id: t.file, name: t.name, ovr: getClubOvr(t.file, t.ovr || 75) }));
    cupPool = cupPool.concat(extraCup);
  }

  const cupBracketSize =
    [32, 16, 8, 4].find((s) => cupPool.length + 1 >= s) || 4;
  cupPool = shuffleArray(cupPool, leagueGenRng);
  const cupTeams = [
    { id: myTeamId, name: myTeamName, ovr: getClubOvr(myTeamId, 80) },
    ...cupPool.slice(0, cupBracketSize - 1),
  ];
  const cupData = buildCupData(cupTeams, leagueGenRng);
  if (cupData) {
    cupData.name = getNationalCupName(cupCountry);
  }

  const continentalName =
    normType === "br" ? "Copa Libertadores" : "Champions League";
  let contTeamsInfo = [];

  const allDivTeams = divisions.flatMap((d) => d.table);
  const allPrevTeamsMap = new Map();
  allDivTeams.forEach((t) => allPrevTeamsMap.set(t.id, t));
  oldData?.continentalCup?.teams?.forEach((t) => {
    if (!allPrevTeamsMap.has(t.id)) allPrevTeamsMap.set(t.id, t);
  });
  genderFilteredAll.forEach((t) => {
    if (!allPrevTeamsMap.has(t.file)) {
      allPrevTeamsMap.set(t.file, { id: t.file, name: t.name, ovr: t.ovr || 75 });
    }
  });

  if (qualifiedIds && qualifiedIds.length > 0) {
    qualifiedIds.forEach((id) => {
      const found = allPrevTeamsMap.get(id);
      if (found) {
        contTeamsInfo.push({ id: found.id, name: found.name, ovr: found.ovr || 75 });
      }
    });
  } else {
    contTeamsInfo = (divisions[0]?.table || [])
      .slice(0, 8)
      .map((t) => ({ id: t.id, name: t.name, ovr: t.ovr || 75 }));
  }

  const usedContIds = new Set(contTeamsInfo.map((t) => t.id));
  // Só clubes da mesma confederação (antes a Libertadores da 2ª temporada
  // podia receber os clubes de maior OVR do mundo inteiro).
  const sameRegion = (t) =>
    normType === "br" ? isSouthAmericanLeague(t.league || "") : isEuropeanLeague(t.league || "");
  const foreignTeams = genderFilteredAll
    .filter((t) => sameRegion(t))
    .filter((t) => !usedContIds.has(t.file) && !divisions.some((d) => d.table.some((dt) => dt.id === t.file)))
    .sort((a, b) => (b.ovr || 75) - (a.ovr || 75));

  contTeamsInfo.push(
    ...foreignTeams
      .slice(0, Math.max(0, 32 - contTeamsInfo.length))
      .map((t) => ({ id: t.file, name: t.name, ovr: t.ovr || 75 })),
  );

  if (contTeamsInfo.length < 32) {
    const stillUsed = new Set(contTeamsInfo.map((t) => t.id));
    const fallbackExtras = genderFilteredAll
      .filter((t) => !stillUsed.has(t.file))
      .slice(0, 32 - contTeamsInfo.length)
      .map((t) => ({ id: t.file, name: t.name, ovr: t.ovr || 75 }));
    contTeamsInfo.push(...fallbackExtras);
  }

  const leagueByFile = new Map(allAvailableTeams.map((t) => [t.file, t.league]));
  // Sorteio da temporada: a semente da liga inclui o ano, então os mesmos
  // classificados não repetem os grupos todo ano.
  const continentalData = buildContinentalData(
    continentalName,
    contTeamsInfo,
    (t) => {
      const league = leagueByFile.get(t.id);
      return league ? resolveLeagueCountry(league) : null;
    },
    leagueGenRng,
  );

  const leagueData = {
    currentRound: 1,
    divisions,
    cup: cupData,
    continentalCup: continentalData,
    type: leagueType,
    gender: resolvedGender,
    scorers: {},
    assists: {},
    ratings: {},
    history: [],
    startMonth,
    baseYear,
    seasonName,
  };

  let initialDivision = divisions.findIndex((d) =>
    d.table.some((t) => t.isUser),
  );
  if (initialDivision === -1) initialDivision = 0;
  updateLeagueState({ currentViewDivision: initialDivision });

  await Storage.saveLeagueData(leagueData);

  // Nova temporada: a data do treinador vai para o início do ano-base da liga.
  // Antes ela continuava de onde a temporada anterior parou (às vezes já no
  // meio do ano seguinte), e Datas FIFA e janela de transferências saíam do lugar.
  if (oldData) {
    const coach = await Storage.getCoachInfo();
    if (coach) {
      coach.currentDate = getSeasonStartDate(baseYear, coach.calendarType || (isEuro ? "eu" : "br"));
      coach.weekDayOffset = 0;
      // Data FIFA ainda aberta da temporada que acabou: descarta as etapas que
      // faltavam, para não serem jogadas no primeiro dia da temporada nova.
      delete coach.fifaWindow;
      const intl = await Storage.getInternationalData();
      const w = intl?.fifaWindow;
      if (w && !w.closed) {
        intl.fifaWindow = { v: 1, id: w.id, start: w.start, end: w.end, closed: true, discarded: true };
        await Storage.saveInternationalData(intl);
      }
      coach.trainingUsed = false;
      await advanceMarketAndSave(coach, saveToLocal);
    }
  }

  showCustomModal(
    `Liga criada com sucesso! Foram geradas ${divisions.length} divisão(ões) conectadas.`,
    "alert",
    "btn-primary",
  );
}

export function generateFixtures(teams) {
  if (!Array.isArray(teams) || teams.length < 2) {
    return [];
  }

  const teamList = [...teams];
  const hasBye = teamList.length % 2 !== 0;
  if (hasBye) {
    teamList.push({ id: "__BYE__" });
  }
  const numTeams = teamList.length;
  const firstHalfRounds = [];

  for (let i = 0; i < numTeams - 1; i++) {
    const roundFixtures = [];
    for (let j = 0; j < numTeams / 2; j++) {
      const home = teamList[j];
      const away = teamList[numTeams - 1 - j];
      if (home.id === "__BYE__" || away.id === "__BYE__") continue;

      // Alterna o mando a cada rodada. A regra antiga dependia de (i + j), e
      // como cada time anda uma posição por rodada a paridade não mudava:
      // havia clubes com 19 jogos seguidos em casa (ou fora).
      const swapHome = i % 2 === 1;
      roundFixtures.push({
        home: swapHome ? away.id : home.id,
        away: swapHome ? home.id : away.id,
        played: false,
        homeScore: null,
        awayScore: null,
      });
    }
    firstHalfRounds.push(roundFixtures);

    const lastTeam = teamList.pop();
    teamList.splice(1, 0, lastTeam);
  }

  const secondHalfRounds = firstHalfRounds.map((round) =>
    round.map((match) => ({
      home: match.away,
      away: match.home,
      played: false,
      homeScore: null,
      awayScore: null,
    })),
  );

  return [...firstHalfRounds, ...secondHalfRounds];
}

/** Força do clube na liga, com o que ele ganhou ou perdeu em transferências (clubRosters.js). */
function teamStrength(data, t, fallback = 75) {
  return (t.ovr || fallback) + (data.rosterShift?.byClub?.[t.id] || 0);
}

/** Força média dos outros clubes da divisão do usuário; null sem liga. */
export function leagueRivalsOvr(data) {
  const table = data?.divisions?.map((d) => d.table || []).find((t) => t.some((c) => c.isUser)) || [];
  const rivals = table.filter((c) => !c.isUser);
  if (!rivals.length) return null;
  return rivals.reduce((sum, c) => sum + teamStrength(data, c), 0) / rivals.length;
}

function buildTeamOvrMap(data) {
  const map = new Map();
  data.continentalCup?.teams?.forEach((t) => map.set(t.id, teamStrength(data, t)));
  data.cup?.teams?.forEach((t) => map.set(t.id, teamStrength(data, t)));
  data.divisions?.forEach((d) =>
    d.table?.forEach((t) => map.set(t.id, teamStrength(data, t))),
  );
  return map;
}

export function advanceCupPhase(
  data,
  rng = careerRNG("cup-phase", data?.baseYear, data?.cup?.name, data?.cup?.currentPhaseIndex),
) {
  if (!data?.cup || data.cup.finished) return false;

  const phaseIdx = data.cup.currentPhaseIndex;
  const matches = data.cup.phases[phaseIdx];
  if (!matches) return false;

  const ovrMap = buildTeamOvrMap(data);
  const finalPhaseIndex = data.cup.phaseNames.length - 1;
  const isFinal = phaseIdx === finalPhaseIndex;
  const isVolta = !isFinal && phaseIdx % 2 === 1;
  const isIda = !isFinal && phaseIdx % 2 === 0;

  matches.forEach((m) => {
    if (!m.played) {
      const hOvr = ovrMap.get(m.home) || 75;
      const aOvr = ovrMap.get(m.away) || 75;
      const { homeGoals: hScore, awayGoals: aScore } = simulateAiMatch(
        hOvr,
        aOvr,
        rng,
        { neutral: isFinal },
      );

      let hPen = null;
      let aPen = null;
      if (isFinal && hScore === aScore) {
        [hPen, aPen] = simulatePenaltyShootout(hOvr, aOvr, rng);
      } else if (isVolta) {
        const idaMatch = data.cup.phases[phaseIdx - 1]?.find(
          (im) => im.home === m.away && im.away === m.home,
        );
        if (idaMatch) {
          const aggHome = idaMatch.homeScore + aScore;
          const aggAway = idaMatch.awayScore + hScore;
          if (aggHome === aggAway) {
            [hPen, aPen] = simulatePenaltyShootout(hOvr, aOvr, rng);
          }
        }
      }

      m.homeScore = hScore;
      m.awayScore = aScore;
      m.homePen = hPen;
      m.awayPen = aPen;
      m.played = true;
    }
  });

  if (isIda) {
    const voltaPhase = matches.map((m) => ({
      home: m.away,
      away: m.home,
      played: false,
      homeScore: null,
      awayScore: null,
      homePen: null,
      awayPen: null,
    }));
    data.cup.phases.push(voltaPhase);
    data.cup.currentPhaseIndex++;
  } else if (isVolta) {
    const winners = [];
    matches.forEach((m) => {
      const idaMatch = data.cup.phases[phaseIdx - 1]?.find(
        (im) => im.home === m.away && im.away === m.home,
      );
      if (!idaMatch) {
        winners.push(m.homeScore >= m.awayScore ? m.home : m.away);
        return;
      }
      const aggFirstHome = idaMatch.homeScore + m.awayScore;
      const aggSecondHome = idaMatch.awayScore + m.homeScore;
      if (
        aggSecondHome > aggFirstHome ||
        (aggSecondHome === aggFirstHome && (m.homePen || 0) > (m.awayPen || 0))
      ) {
        winners.push(m.home);
      } else {
        winners.push(m.away);
      }
    });

    if (winners.length >= 2) {
      const nextPhase = [];
      for (let i = 0; i < winners.length; i += 2) {
        nextPhase.push({
          home: winners[i],
          away: winners[i + 1],
          played: false,
          homeScore: null,
          awayScore: null,
          homePen: null,
          awayPen: null,
        });
      }
      data.cup.phases.push(nextPhase);
      data.cup.currentPhaseIndex++;
    } else if (winners.length === 1) {
      data.cup.winner = winners[0];
      data.cup.finished = true;
    }
  } else if (isFinal) {
    const m = matches[0];
    data.cup.winner =
      m.homeScore > m.awayScore ||
      (m.homeScore === m.awayScore && (m.homePen || 0) > (m.awayPen || 0))
        ? m.home
        : m.away;
    data.cup.finished = true;
  }

  return true;
}

export function advanceContinentalPhase(
  data,
  rng = careerRNG(
    "continental-phase",
    data?.baseYear,
    data?.continentalCup?.name,
    data?.continentalCup?.currentPhaseIndex,
  ),
) {
  if (!data?.continentalCup || data.continentalCup.finished) return false;

  const phaseIdx = data.continentalCup.currentPhaseIndex;
  const ovrMap = buildTeamOvrMap(data);

  if (phaseIdx < 3) {
    const round = phaseIdx + 1;
    data.continentalCup.groups.forEach((group) => {
      const roundMatches = group.matches.filter((m) => m.round === round);
      roundMatches.forEach((m) => {
        if (!m.played) {
          const hOvr = ovrMap.get(m.home) || 75;
          const aOvr = ovrMap.get(m.away) || 75;
          const { homeGoals: hScore, awayGoals: aScore } = simulateAiMatch(
            hOvr,
            aOvr,
            rng,
          );
          m.homeScore = hScore;
          m.awayScore = aScore;
          m.played = true;

          const hTeam = group.teams.find((t) => t.id === m.home);
          const aTeam = group.teams.find((t) => t.id === m.away);
          if (!hTeam || !aTeam) return;
          hTeam.p++;
          aTeam.p++;
          hTeam.gf += hScore;
          hTeam.ga += aScore;
          hTeam.gd = hTeam.gf - hTeam.ga;
          aTeam.gf += aScore;
          aTeam.ga += hScore;
          aTeam.gd = aTeam.gf - aTeam.ga;
          if (hScore > aScore) {
            hTeam.w++;
            hTeam.pts += 3;
            aTeam.l++;
          } else if (aScore > hScore) {
            aTeam.w++;
            aTeam.pts += 3;
            hTeam.l++;
          } else {
            hTeam.d++;
            aTeam.d++;
            hTeam.pts += 1;
            aTeam.pts += 1;
          }
        }
      });
    });

    data.continentalCup.currentPhaseIndex++;
    if (data.continentalCup.currentPhaseIndex === 3) {
      const firsts = [];
      const seconds = [];
      data.continentalCup.groups.forEach((group) => {
        group.teams.sort(
          (a, b) => b.pts - a.pts || b.gd - a.gd || b.gf - a.gf,
        );
        firsts.push(group.teams[0].id);
        seconds.push(group.teams[1].id);
      });
      // Confronta 1º colocado de um grupo contra 2º colocado de outro grupo
      const rotatedSeconds = [...seconds.slice(1), seconds[0]];
      const oitavasIda = firsts.map((homeId, idx) => ({
        home: homeId,
        away: rotatedSeconds[idx],
        played: false,
        homeScore: null,
        awayScore: null,
        homePen: null,
        awayPen: null,
      }));
      data.continentalCup.phases = [oitavasIda];
    }
    return true;
  }

  const knockoutIdx = phaseIdx - 3;
  const matches = data.continentalCup.phases[knockoutIdx];
  if (!matches) return false;

  const finalPhaseIndex = data.continentalCup.phaseNames.length - 1;
  const isFinal = phaseIdx === finalPhaseIndex;
  const isVolta = !isFinal && knockoutIdx % 2 === 1;
  const isIda = !isFinal && knockoutIdx % 2 === 0;

  matches.forEach((m) => {
    if (!m.played) {
      const hOvr = ovrMap.get(m.home) || 75;
      const aOvr = ovrMap.get(m.away) || 75;
      const { homeGoals: hScore, awayGoals: aScore } = simulateAiMatch(
        hOvr,
        aOvr,
        rng,
        { neutral: isFinal },
      );

      let hPen = null;
      let aPen = null;
      if (isFinal && hScore === aScore) {
        [hPen, aPen] = simulatePenaltyShootout(hOvr, aOvr, rng);
      } else if (isVolta) {
        const idaMatch = data.continentalCup.phases[knockoutIdx - 1]?.find(
          (im) => im.home === m.away && im.away === m.home,
        );
        if (
          idaMatch &&
          idaMatch.homeScore + aScore === idaMatch.awayScore + hScore
        ) {
          [hPen, aPen] = simulatePenaltyShootout(hOvr, aOvr, rng);
        }
      }
      m.homeScore = hScore;
      m.awayScore = aScore;
      m.homePen = hPen;
      m.awayPen = aPen;
      m.played = true;
    }
  });

  if (isIda) {
    const volta = matches.map((m) => ({
      home: m.away,
      away: m.home,
      played: false,
      homeScore: null,
      awayScore: null,
      homePen: null,
      awayPen: null,
    }));
    data.continentalCup.phases.push(volta);
    data.continentalCup.currentPhaseIndex++;
  } else if (isVolta) {
    const winners = [];
    matches.forEach((m) => {
      const idaMatch = data.continentalCup.phases[knockoutIdx - 1]?.find(
        (im) => im.home === m.away && im.away === m.home,
      );
      if (!idaMatch) {
        winners.push(m.homeScore >= m.awayScore ? m.home : m.away);
        return;
      }
      const aggFirstHome = idaMatch.homeScore + m.awayScore;
      const aggSecondHome = idaMatch.awayScore + m.homeScore;
      if (
        aggSecondHome > aggFirstHome ||
        (aggSecondHome === aggFirstHome && (m.homePen || 0) > (m.awayPen || 0))
      ) {
        winners.push(m.home);
      } else {
        winners.push(m.away);
      }
    });
    if (winners.length >= 2) {
      const nextIda = [];
      for (let i = 0; i < winners.length; i += 2) {
        nextIda.push({
          home: winners[i],
          away: winners[i + 1],
          played: false,
          homeScore: null,
          awayScore: null,
          homePen: null,
          awayPen: null,
        });
      }
      data.continentalCup.phases.push(nextIda);
      data.continentalCup.currentPhaseIndex++;
    } else if (winners.length === 1) {
      data.continentalCup.winner = winners[0];
      data.continentalCup.finished = true;
    }
  } else if (isFinal) {
    const m = matches[0];
    data.continentalCup.winner =
      m.homeScore > m.awayScore ||
      (m.homeScore === m.awayScore && (m.homePen || 0) > (m.awayPen || 0))
        ? m.home
        : m.away;
    data.continentalCup.finished = true;
  }

  return true;
}

export async function simulateCurrentRound(silent = false) {
  const data = await Storage.getLeagueData();
  if (!data) return;

  if (!data.divisions && data.table) {
    data.divisions = [
      { level: 1, name: "1ª Divisão", table: data.table, rounds: data.rounds },
    ];
  }
  const totalRounds = Math.max(
    0,
    ...data.divisions.map((d) => (d.rounds ? d.rounds.length : 0)),
  );

  // Se a liga já acabou, ainda permite concluir Copa e Continental pendentes
  if (data.currentRound > totalRounds) {
    let advancedAny = false;
    let guard = 0;
    while (data.cup && !data.cup.finished && guard++ < 15) {
      if (!advanceCupPhase(data)) break;
      advancedAny = true;
    }
    guard = 0;
    while (data.continentalCup && !data.continentalCup.finished && guard++ < 15) {
      if (!advanceContinentalPhase(data)) break;
      advancedAny = true;
    }
    if (advancedAny) {
      await Storage.saveLeagueData(data);
      return silent
        ? null
        : "Fases finais da Copa/Continental simuladas! Você já pode avançar de temporada.";
    }
    return silent ? null : "O campeonato já terminou!";
  }

  const currentLeagueDate = getMatchDate(
    "league",
    data.currentRound - 1,
    totalRounds,
  );

  let cupGuard = 0;
  while (
    data.cup &&
    !data.cup.finished &&
    cupGuard++ < 12 &&
    getMatchDate("cup", data.cup.currentPhaseIndex, totalRounds) <= currentLeagueDate
  ) {
    if (!advanceCupPhase(data)) break;
  }

  let contGuard = 0;
  while (
    data.continentalCup &&
    !data.continentalCup.finished &&
    contGuard++ < 12 &&
    getMatchDate("continental", data.continentalCup.currentPhaseIndex, totalRounds) <= currentLeagueDate
  ) {
    if (!advanceContinentalPhase(data)) break;
  }

  let userMatch = null;
  data.divisions.forEach((div) => {
    if (data.currentRound <= div.rounds.length) {
      const teamMap = new Map(div.table.map((t) => [t.id, t]));
      const match = div.rounds[data.currentRound - 1].find(
        (m) => teamMap.get(m.home)?.isUser || teamMap.get(m.away)?.isUser,
      );
      if (match) userMatch = match;
    }
  });

  if (userMatch && !userMatch.played && !silent) {
    const proceed = await showCustomModal(
      "O seu jogo desta rodada ainda não foi jogado. Se você avançar, seu jogo também será simulado automaticamente por inteligência artificial. Deseja avançar mesmo assim?",
      "confirm",
      "btn-warning",
    );
    if (!proceed) return;
  }

  const shouldAdvanceCareer = Boolean(userMatch && !userMatch.played);
  let userMatchStats = null;

  // Jogos da IA desta rodada com a semente da carreira (temporada + rodada).
  const roundRng = careerRNG("round", data.baseYear, data.type, data.currentRound);

  if (!data.scorers) data.scorers = {};
  if (!data.assists) data.assists = {};
  if (!data.ratings) data.ratings = {};

  data.divisions.forEach((div) => {
    if (data.currentRound <= div.rounds.length) {
      const teamMap = new Map(div.table.map((t) => [t.id, t]));
      const currentMatches = div.rounds[data.currentRound - 1];
      currentMatches.forEach((match) => {
        if (!match.played) {
          const homeTeam = teamMap.get(match.home);
          const awayTeam = teamMap.get(match.away);

          if (homeTeam && awayTeam) {
            const homeOvr = teamStrength(data, homeTeam, homeTeam.isUser ? 85 : 80);
            const awayOvr = teamStrength(data, awayTeam, awayTeam.isUser ? 85 : 80);

            const { homeGoals, awayGoals } = simulateAiMatch(
              homeOvr,
              awayOvr,
              roundRng,
            );

            match.homeScore = homeGoals;
            match.awayScore = awayGoals;
            match.played = true;

            const updateScorers = (goals, team) => {
              const goalEvents = [];
              for (let i = 0; i < goals; i++) {
                const scorerName = getSimulatedScorer(team.name, roundRng);
                const key = `${scorerName} (${team.name})`;
                if (!data.scorers[key]) {
                  data.scorers[key] = {
                    name: scorerName,
                    team: team.name,
                    goals: 0,
                  };
                }
                data.scorers[key].goals++;

                const event = { assisted: false };
                goalEvents.push(event);
                if (roundRng.next() < 0.7) {
                  const assisterName = getSimulatedScorer(team.name + i, roundRng);
                  if (assisterName !== scorerName) {
                    const aKey = `${assisterName} (${team.name})`;
                    if (!data.assists[aKey]) {
                      data.assists[aKey] = {
                        name: assisterName,
                        team: team.name,
                        assists: 0,
                      };
                    }
                    data.assists[aKey].assists++;
                    event.assisted = true;
                  }
                }
              }
              return goalEvents;
            };

            const homeGoalEvents =
              homeGoals > 0 ? updateScorers(homeGoals, homeTeam) : [];
            const awayGoalEvents =
              awayGoals > 0 ? updateScorers(awayGoals, awayTeam) : [];

            const updateSimulatedRatings = (team, gf, ga) => {
              const simulatedRatings = [];
              for (let i = 0; i < 3; i++) {
                const pName = getSimulatedScorer(team.name + i + gf, roundRng);
                const key = `${pName} (${team.name})`;
                if (!data.ratings[key])
                  data.ratings[key] = {
                    name: pName,
                    team: team.name,
                    sumRatings: 0,
                    matches: 0,
                  };
                let r = 6.0 + roundRng.next() * 2.5;
                if (gf > ga) r += 0.8;
                else if (gf < ga) r -= 0.5;
                r = Math.min(10.0, r);
                data.ratings[key].sumRatings += r;
                data.ratings[key].matches++;
                simulatedRatings.push(r);
              }
              return simulatedRatings;
            };
            const homeSimulatedRatings = updateSimulatedRatings(
              homeTeam,
              homeGoals,
              awayGoals,
            );
            const awaySimulatedRatings = updateSimulatedRatings(
              awayTeam,
              awayGoals,
              homeGoals,
            );

            if (match === userMatch) {
              userMatchStats = homeTeam.isUser
                ? {
                    opponentGoals: awayGoals,
                    goalEvents: homeGoalEvents,
                    ratings: homeSimulatedRatings,
                  }
                : {
                    opponentGoals: homeGoals,
                    goalEvents: awayGoalEvents,
                    ratings: awaySimulatedRatings,
                  };
            }

            homeTeam.p++;
            homeTeam.gf += homeGoals;
            homeTeam.ga += awayGoals;
            homeTeam.gd = homeTeam.gf - homeTeam.ga;
            awayTeam.p++;
            awayTeam.gf += awayGoals;
            awayTeam.ga += homeGoals;
            awayTeam.gd = awayTeam.gf - awayTeam.ga;

            if (homeGoals > awayGoals) {
              homeTeam.w++;
              homeTeam.pts += 3;
              awayTeam.l++;
            } else if (awayGoals > homeGoals) {
              awayTeam.w++;
              awayTeam.pts += 3;
              homeTeam.l++;
            } else {
              homeTeam.d++;
              awayTeam.d++;
              homeTeam.pts += 1;
              awayTeam.pts += 1;
            }
          }
        }
      });
    }
  });

  data.currentRound++;
  await Storage.saveLeagueData(data);
  if (shouldAdvanceCareer) {
    const availablePlayers = squad.filter((player) => player && player.id != null);
    const starters = availablePlayers
      .filter((player) => player.status === "titular" && player.group !== "B")
      .slice(0, 11);
    const availableReserves = availablePlayers.filter(
      (player) =>
        player.status === "reserva" &&
        player.group !== "B" &&
        player.matchStatus !== "red" &&
        player.matchStatus !== "injury",
    );
    const participants = [...starters];

    // Reproduz a reposição do fluxo ao vivo: um titular indisponível sai da
    // escalação e só entra um reserva elegível que efetivamente cubra sua vaga.
    starters.forEach((starter, index) => {
      if (starter.matchStatus !== "red" && starter.matchStatus !== "injury") {
        return;
      }
      const position = starter.aptitude?.[0];
      let reserveIndex = availableReserves.findIndex(
        (player) => player.aptitude?.[0] === position,
      );
      if (
        reserveIndex === -1 &&
        position
      ) {
        reserveIndex = availableReserves.findIndex((player) =>
          player.aptitude?.includes(position),
        );
      }
      if (reserveIndex === -1 && availableReserves.length > 0) {
        reserveIndex = availableReserves.reduce(
          (bestIndex, player, candidateIndex, players) =>
            (player.ovr ?? 0) > (players[bestIndex].ovr ?? 0)
              ? candidateIndex
              : bestIndex,
          0,
        );
      }
      participants[index] =
        reserveIndex === -1 ? null : availableReserves.splice(reserveIndex, 1)[0];
    });

    const eligiblePlayers = participants.filter(
      (player, index, list) =>
        player &&
        player.id != null &&
        list.findIndex((candidate) => candidate?.id === player.id) === index,
    );
    const scorerIds = [];
    const assistIds = [];
    const playerRatings = {};

    if (userMatchStats && eligiblePlayers.length > 0) {
      userMatchStats.goalEvents.forEach((event) => {
        const scorerIndex = roundRng.int(0, eligiblePlayers.length - 1);
        const scorer = eligiblePlayers[scorerIndex];
        scorerIds.push(scorer.id);

        if (event.assisted && eligiblePlayers.length > 1) {
          const assistCandidates = eligiblePlayers.filter(
            (player) => player.id !== scorer.id,
          );
          const assister =
            assistCandidates[roundRng.int(0, assistCandidates.length - 1)];
          assistIds.push(assister.id);
        }
      });

      const ratingCandidates = [...eligiblePlayers];
      const simulatedRatings = [...userMatchStats.ratings];
      const participatingGoalkeeper =
        userMatchStats.opponentGoals === 0
          ? ratingCandidates.find(isGoalkeeper)
          : null;
      if (participatingGoalkeeper && simulatedRatings.length > 0) {
        playerRatings[participatingGoalkeeper.id] = simulatedRatings.shift();
        ratingCandidates.splice(
          ratingCandidates.findIndex(
            (player) => player.id === participatingGoalkeeper.id,
          ),
          1,
        );
      }
      simulatedRatings.forEach((rating) => {
        if (ratingCandidates.length === 0) return;
        const playerIndex = roundRng.int(0, ratingCandidates.length - 1);
        const [player] = ratingCandidates.splice(playerIndex, 1);
        playerRatings[player.id] = rating;
      });
    }

    await applyMatchResults(
      playerRatings,
      scorerIds,
      assistIds,
      [],
      [],
      [],
      {},
      "league",
      userMatchStats?.opponentGoals ?? null,
      { statsOnly: true, starterIds: eligiblePlayers.map((player) => player.id) },
    );
  }

  if (silent) return null;
  return data.currentRound > totalRounds
    ? "O campeonato acabou! Verifique a tabela de classificação final."
    : "Rodada finalizada com sucesso! A tabela foi atualizada.";
}

export function getSimulatedScorer(teamName, rng = careerRNG("scorer", teamName)) {
  let hash = 0;
  for (let i = 0; i < teamName.length; i++) {
    hash = teamName.charCodeAt(i) + ((hash << 5) - hash);
  }
  const surnames = [
    "Silva",
    "Santos",
    "Costa",
    "Oliveira",
    "Pereira",
    "Rodrigues",
    "Almeida",
    "Nunes",
    "Lima",
    "Gomes",
    "García",
    "Smith",
    "Müller",
    "Rossi",
  ];
  const index1 = Math.abs(hash) % surnames.length;
  const index2 = Math.abs(hash * 2) % surnames.length;

  if (rng.next() < 0.6) {
    return "J. " + surnames[index1];
  } else {
    return "M. " + surnames[index2];
  }
}
