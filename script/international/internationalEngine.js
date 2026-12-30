import { Storage } from "../core/appStorage.js";
import { careerRNG } from "../core/rng.js";
import {
  CONFEDERATIONS,
  NATIONS,
  getNationByCode,
  resolveNation,
} from "./nationsData.js";
import { buildNationalSquad23 } from "./nationalSquads.js";
import { calculateMatchPowers } from "../simulation/simTactics.js";
import { calculateClubAverageOvr } from "../core/financeEngine.js";
import { formatGameDateShort, escapeHtml } from "../core/appUtils.js";

function createInitialIntlState() {
  return {
    rankings: NATIONS.map((n) => ({
      code: n.code,
      name: n.name,
      iso: n.iso,
      confed: n.confed,
      rating: n.baseRating,
      points: n.fifaPoints,
      matches: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      gf: 0,
      ga: 0,
    })).sort((a, b) => b.points - a.points),
    history: [],
    recentResults: [],
    userCallUps: {},
    userFormation: "4-3-3",
    jobOffers: [],
    lastCallUps: [],
  };
}

export async function getOrInitInternationalData() {
  const existing = await Storage.getInternationalData();
  if (existing && Array.isArray(existing.rankings) && existing.rankings.length > 0) {
    return existing;
  }
  const init = createInitialIntlState();
  await Storage.saveInternationalData(init);
  return init;
}

export function generateNationalJobOffers(coachInfo, userSquad = [], intlData = null) {
  const clubOvr = calculateClubAverageOvr(userSquad);
  const currentCode = resolveNation(coachInfo?.nationalTeam)?.code || null;

  let eligible = NATIONS.filter((n) => n.code !== currentCode);
  if (clubOvr >= 83) {
    eligible = eligible.filter((n) => n.baseRating >= 74);
  } else if (clubOvr >= 77) {
    eligible = eligible.filter((n) => n.baseRating >= 70 && n.baseRating <= 84);
  } else {
    eligible = eligible.filter((n) => n.baseRating <= 78);
  }
  if (eligible.length < 4) eligible = NATIONS.filter((n) => n.code !== currentCode);

  const picked = [];
  const usedConfeds = new Set();
  const offersRng = careerRNG("intl-job-offers", coachInfo?.currentDate, intlData?.offerRefreshCount ?? 0);
  const shuffled = [...eligible].sort(() => offersRng.next() - 0.5);

  // Prioriza variedade entre confederações
  for (const n of shuffled) {
    if (picked.length >= 4) break;
    if (!usedConfeds.has(n.confed)) {
      usedConfeds.add(n.confed);
      picked.push(n);
    }
  }
  for (const n of shuffled) {
    if (picked.length >= 4) break;
    if (!picked.some((p) => p.code === n.code)) picked.push(n);
  }

  const rankMap = new Map((intlData?.rankings || []).map((r, i) => [r.code, i + 1]));
  return picked.map((n) => ({
    code: n.code,
    name: n.name,
    iso: n.iso,
    confed: n.confed,
    baseRating: n.baseRating,
    fifaRank: rankMap.get(n.code) || 30,
  }));
}

export async function acceptNationalTeamJob(nationCode, userSquad = []) {
  const nation = getNationByCode(nationCode);
  if (!nation) return null;

  const coach = (await Storage.getCoachInfo()) || {};
  coach.nationalTeam = nation.code;
  await Storage.saveCoachInfo(coach);

  const intl = await getOrInitInternationalData();
  if (!intl.userCallUps) intl.userCallUps = {};
  if (!Array.isArray(intl.userCallUps[nation.code]) || intl.userCallUps[nation.code].length === 0) {
    const squadInfo = await buildNationalSquad23(
      nation.code,
      userSquad,
      null,
      coach.gender === "female",
      intl.userFormation || "4-3-3",
    );
    intl.userCallUps[nation.code] = squadInfo.squad23.map((p) => p.poolKey);
  }
  intl.jobOffers = [];
  await Storage.saveInternationalData(intl);

  const savedDate = coach.currentDate
    ? formatGameDateShort(coach.currentDate)
    : undefined;
  await Storage.appendInboxMessage({
    id: `nat-accept-${nation.code}-${Date.now()}`,
    type: "info",
    category: "match",
    icon: "flag",
    color: "#38bdf8",
    title: `Novo Cargo: Técnico da Seleção (${nation.name})`,
    desc: `A federação oficializou sua contratação como comandante da ${nation.name}.`,
    longDesc: `Parabéns, Treinador! Você agora acumula o comando da seleção <strong>${escapeHtml(nation.name)}</strong> (${CONFEDERATIONS[nation.confed]?.shortName || nation.confed}).<br><br>Acesse a aba <strong>Seleções &gt; Carreira &amp; Convocação</strong> para definir seus 23 convocados e a escalação titular antes das próximas Datas FIFA.`,
    actionLabel: "IR PARA SELEÇÕES",
    actionView: "international",
    savedDate,
  });

  return nation;
}

export async function resignNationalTeamJob() {
  const coach = (await Storage.getCoachInfo()) || {};
  const prev = getNationByCode(coach.nationalTeam);
  coach.nationalTeam = null;
  await Storage.saveCoachInfo(coach);

  if (prev) {
    const savedDate = coach.currentDate
      ? formatGameDateShort(coach.currentDate)
      : undefined;
    await Storage.appendInboxMessage({
      id: `nat-resign-${prev.code}-${Date.now()}`,
      type: "info",
      category: "match",
      icon: "flag",
      color: "var(--warning)",
      title: `Saída da Seleção (${prev.name})`,
      desc: `Você deixou o comando da seleção ${prev.name}.`,
      longDesc: `Você oficializou seu desligamento da seleção <strong>${escapeHtml(prev.name)}</strong> e segue focado no trabalho no clube.`,
      savedDate,
    });
  }
}

export async function saveUserCallUps(nationCode, poolKeys, formation = "4-3-3") {
  const intl = await getOrInitInternationalData();
  if (!intl.userCallUps) intl.userCallUps = {};
  intl.userCallUps[nationCode] = [...new Set(poolKeys)].slice(0, 23);
  if (formation) intl.userFormation = formation;
  await Storage.saveInternationalData(intl);
  return intl;
}

function getSortedCodesForConfed(confed, intlData) {
  const rankingOrder = new Map((intlData?.rankings || []).map((r, i) => [r.code, i]));
  return NATIONS.filter((n) => n.confed === confed)
    .sort((a, b) => (rankingOrder.get(a.code) ?? 99) - (rankingOrder.get(b.code) ?? 99))
    .map((n) => n.code);
}

export function generateConfederationMatchday(
  eventType,
  tournamentKind,
  intlData,
  rng = careerRNG("intl-matchday", eventType, tournamentKind),
) {
  const confedList = Object.keys(CONFEDERATIONS);

  if (eventType === "short") {
    if (tournamentKind === "friendlies") {
      const pool = [...NATIONS].sort(() => 0.5 - rng.next()).map((n) => n.code);
      const r1 = [];
      const r2 = [];
      for (let i = 0; i + 1 < Math.min(24, pool.length); i += 2) {
        r1.push({ homeCode: pool[i], awayCode: pool[i + 1], confed: "FRIENDLY" });
      }
      const pool2 = [...pool].reverse();
      for (let i = 0; i + 1 < Math.min(24, pool2.length); i += 2) {
        if (pool2[i] !== pool2[i + 1]) {
          r2.push({ homeCode: pool2[i], awayCode: pool2[i + 1], confed: "FRIENDLY" });
        }
      }
      return {
        mode: "short",
        tournamentKind: "friendlies",
        rounds: [
          { name: "Rodada 1 — Amistosos Globais", matches: r1 },
          { name: "Rodada 2 — Amistosos Globais", matches: r2 },
        ],
      };
    }

    // Eliminatórias divididas estritamente por confederação
    const r1 = [];
    const r2 = [];
    for (const confed of confedList) {
      const codes = getSortedCodesForConfed(confed, intlData).sort(() => 0.5 - rng.next());
      const evenLen = codes.length - (codes.length % 2);
      for (let i = 0; i < evenLen; i += 2) {
        r1.push({ homeCode: codes[i], awayCode: codes[i + 1], confed });
      }
      const shifted = codes.slice(1).concat(codes[0]);
      for (let i = 0; i < evenLen; i += 2) {
        if (shifted[i] !== shifted[i + 1]) {
          r2.push({ homeCode: shifted[i], awayCode: shifted[i + 1], confed });
        }
      }
    }
    return {
      mode: "short",
      tournamentKind: "qualifiers",
      rounds: [
        { name: "Rodada 1 — Eliminatórias por Confederação", matches: r1 },
        { name: "Rodada 2 — Eliminatórias por Confederação", matches: r2 },
      ],
    };
  }

  // Torneios Maiores
  if (tournamentKind === "world_cup") {
    const quotas = { UEFA: 6, CONMEBOL: 4, CONCACAF: 2, CAF: 2, AFC: 1, OFC: 1 };
    const qualified = [];
    for (const [confed, qty] of Object.entries(quotas)) {
      qualified.push(...getSortedCodesForConfed(confed, intlData).slice(0, qty));
    }
    const seeded = qualified.slice(0, 16);
    const round16 = [];
    for (let i = 0; i < 8; i++) {
      round16.push({
        homeCode: seeded[i],
        awayCode: seeded[15 - i],
        confed: "WORLD",
      });
    }
    return {
      mode: "world_cup",
      tournamentKind: "world_cup",
      phases: [
        { name: "Oitavas de Final — Copa do Mundo", matches: round16 },
        { name: "Quartas de Final — Copa do Mundo", matches: [] },
        { name: "Semifinais — Copa do Mundo", matches: [] },
        { name: "Grande Final Mundial", matches: [] },
      ],
    };
  }

  // Torneios Continentais / Liga das Nações simultâneos em cada confederação
  const confedTournaments = {};
  for (const confed of confedList) {
    const size = confed === "OFC" ? 4 : 8;
    const teams = getSortedCodesForConfed(confed, intlData).slice(0, size);
    const firstMatches = [];
    for (let i = 0; i < teams.length / 2; i++) {
      firstMatches.push({
        homeCode: teams[i],
        awayCode: teams[teams.length - 1 - i],
        confed,
      });
    }
    const phases =
      size === 4
        ? [
            { name: `Semifinais — ${CONFEDERATIONS[confed].tournamentName}`, matches: firstMatches },
            { name: `Final — ${CONFEDERATIONS[confed].tournamentName}`, matches: [] },
          ]
        : [
            { name: `Quartas de Final — ${CONFEDERATIONS[confed].tournamentName}`, matches: firstMatches },
            { name: `Semifinais — ${CONFEDERATIONS[confed].tournamentName}`, matches: [] },
            { name: `Final — ${CONFEDERATIONS[confed].tournamentName}`, matches: [] },
          ];
    confedTournaments[confed] = {
      confed,
      title: CONFEDERATIONS[confed].tournamentName,
      phases,
    };
  }

  return {
    mode: "continental",
    tournamentKind,
    confedTournaments,
  };
}

function pickRealScorer(starters, rng) {
  const outfield = (starters || []).filter((p) => p && !p.isExpelled);
  const atk = outfield.filter((p) => ["CA", "SA", "PE", "PD", "MEI"].includes(p.aptitude?.[0]));
  const mid = outfield.filter((p) => ["MC", "ME", "MD", "VOL"].includes(p.aptitude?.[0]));
  const r = rng.next();
  if (r < 0.68 && atk.length) return atk[Math.floor(rng.next() * atk.length)].name;
  if (r < 0.9 && mid.length) return mid[Math.floor(rng.next() * mid.length)].name;
  return outfield[Math.floor(rng.next() * outfield.length)]?.name || "Atleta";
}

/** Ranking FIFA depois do jogo; devolve o código do vencedor (null no empate). Sem sorteio. */
function applyNationalScore(intlData, homeCode, awayCode, homeScore, awayScore, penalties) {
  // Atualiza Ranking FIFA em intlData
  if (intlData && Array.isArray(intlData.rankings)) {
    const hRow = intlData.rankings.find((r) => r.code === homeCode);
    const aRow = intlData.rankings.find((r) => r.code === awayCode);
    if (hRow && aRow) {
      hRow.matches++;
      aRow.matches++;
      hRow.gf += homeScore;
      hRow.ga += awayScore;
      aRow.gf += awayScore;
      aRow.ga += homeScore;

      const expectedH = 1 / (1 + Math.pow(10, (aRow.points - hRow.points) / 400));
      let actualH = 0.5;
      if (homeScore > awayScore) {
        actualH = 1;
        hRow.wins++;
        aRow.losses++;
      } else if (awayScore > homeScore) {
        actualH = 0;
        aRow.wins++;
        hRow.losses++;
      } else {
        hRow.draws++;
        aRow.draws++;
      }

      const delta = Math.round(25 * (actualH - expectedH));
      hRow.points = Math.max(800, Math.round(hRow.points + delta));
      aRow.points = Math.max(800, Math.round(aRow.points - delta));
      intlData.rankings.sort((a, b) => b.points - a.points);
    }
  }

  if (homeScore !== awayScore) return homeScore > awayScore ? homeCode : awayCode;
  if (!penalties) return null;
  return penalties.home > penalties.away ? homeCode : awayCode;
}

/** Jogo que o usuário comandou na partida: mesmo resultado e ranking de simulateNationalMatch, com o placar dado. */
export function recordNationalMatch(homeCode, awayCode, intlData, { homeScore, awayScore, homeGoals = [], awayGoals = [], penalties = null }) {
  return {
    homeCode,
    awayCode,
    homeName: getNationByCode(homeCode)?.name || homeCode,
    awayName: getNationByCode(awayCode)?.name || awayCode,
    homeScore,
    awayScore,
    homeGoals,
    awayGoals,
    penalties,
    winnerCode: applyNationalScore(intlData, homeCode, awayCode, homeScore, awayScore, penalties),
  };
}

export async function simulateNationalMatch(
  homeCode,
  awayCode,
  userSquad = [],
  intlData = null,
  { isFemale = false, allowPenalties = false, userNationalTeam = null, rngKey = "" } = {},
) {
  // Jogo de seleções com a semente da carreira (data/rodada + confronto).
  const rng = careerRNG("intl-match", rngKey, homeCode, awayCode);
  const userNatCode = resolveNation(userNationalTeam)?.code || null;
  const homeFormation = homeCode === userNatCode ? intlData?.userFormation || "4-3-3" : "4-3-3";
  const awayFormation = awayCode === userNatCode ? intlData?.userFormation || "4-3-3" : "4-4-2";

  const [homePack, awayPack] = await Promise.all([
    buildNationalSquad23(
      homeCode,
      userSquad,
      homeCode === userNatCode ? intlData?.userCallUps?.[homeCode] : null,
      isFemale,
      homeFormation,
    ),
    buildNationalSquad23(
      awayCode,
      userSquad,
      awayCode === userNatCode ? intlData?.userCallUps?.[awayCode] : null,
      isFemale,
      awayFormation,
    ),
  ]);

  const hp = calculateMatchPowers(homePack.starters, homeFormation, "balanced");
  const ap = calculateMatchPowers(awayPack.starters, awayFormation, "balanced");

  const diffHome = (hp.atk - ap.def) * 0.045;
  const diffAway = (ap.atk - hp.def) * 0.045;
  const lambdaH = Math.max(0.35, Math.min(3.6, 1.35 + diffHome));
  const lambdaA = Math.max(0.35, Math.min(3.4, 1.15 + diffAway));

  const sampleGoals = (lambda) => {
    const L = Math.exp(-lambda);
    let k = 0;
    let p = 1;
    do {
      k++;
      p *= rng.next();
    } while (p > L);
    return Math.min(7, k - 1);
  };

  const homeScore = sampleGoals(lambdaH);
  const awayScore = sampleGoals(lambdaA);

  let penalties = null;
  if (allowPenalties && homeScore === awayScore) {
    let hpPen = Math.floor(rng.next() * 3) + 3;
    let apPen = Math.floor(rng.next() * 3) + 3;
    while (hpPen === apPen) {
      apPen = Math.floor(rng.next() * 3) + 3;
    }
    penalties = { home: hpPen, away: apPen };
  }

  const homeGoals = Array.from({ length: homeScore }, () => ({
    scorer: pickRealScorer(homePack.starters, rng),
    min: Math.floor(rng.next() * 90) + 1,
  })).sort((a, b) => a.min - b.min);

  const awayGoals = Array.from({ length: awayScore }, () => ({
    scorer: pickRealScorer(awayPack.starters, rng),
    min: Math.floor(rng.next() * 90) + 1,
  })).sort((a, b) => a.min - b.min);

  const winnerCode = applyNationalScore(intlData, homeCode, awayCode, homeScore, awayScore, penalties);

  return {
    homeCode,
    awayCode,
    homeName: homePack.nation.name,
    awayName: awayPack.nation.name,
    homeScore,
    awayScore,
    homeGoals,
    awayGoals,
    penalties,
    winnerCode,
    homeAvgOvr: homePack.avgOvr,
    awayAvgOvr: awayPack.avgOvr,
  };
}
