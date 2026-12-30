/**
 * fifaCalendar.js - Módulo de gerenciamento de Datas FIFA e Torneios de Seleções (Ciclo de 4 anos + Confederações)
 */

import { parseGameDate, normalizeCalendarType, toGameDateStr } from "./appUtils.js";
import { careerRNG } from "./rng.js";

const isSouthAmCalendar = (calendarType) =>
  normalizeCalendarType(calendarType) === "br";

export function getMajorTournamentForYear(year) {
  const y = Number(year) || 2026;
  const mod = ((y % 4) + 4) % 4;
  if (mod === 2) {
    return {
      tournamentKind: "world_cup",
      name: `Copa do Mundo FIFA ${y}`,
      desc: "O maior torneio de seleções do planeta! 16 seleções classificadas das 6 confederações em busca do título mundial.",
    };
  }
  if (mod === 0) {
    return {
      tournamentKind: "continental",
      name: `Copas Continentais ${y}`,
      desc: "Eurocopa, Copa América, Copa Ouro, Copa Africana, Copa da Ásia e Copa da Oceania em disputa simultânea por confederação!",
    };
  }
  return {
    tournamentKind: "nations_league",
    name: `Liga das Nações & Torneios Regionais ${y}`,
    desc: "Finais regionais por confederação valendo pontos no Ranking FIFA mundial.",
  };
}

export function getSeasonWeek(currentDateStr, calendarType = "europe") {
  if (!currentDateStr) return 1;
  const d = parseGameDate(currentDateStr);
  const year = d.getFullYear();
  let startYear = year;

  let startDate;
  const isSouthAm = isSouthAmCalendar(calendarType);

  if (isSouthAm) {
    startDate = new Date(year, 0, 1);
  } else {
    if (d.getMonth() < 6) {
      startYear = year - 1;
    }
    startDate = new Date(startYear, 6, 1);
  }

  const diffTime = Math.abs(d - startDate);
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  const week = Math.floor(diffDays / 7) + 1;
  return Math.min(52, Math.max(1, week));
}

export function getFIFAEvent(currentDateStr, calendarType = "europe") {
  const week = getSeasonWeek(currentDateStr, calendarType);
  const year = currentDateStr ? parseGameDate(currentDateStr).getFullYear() : 2026;
  const isSouthAm = isSouthAmCalendar(calendarType);

  if (isSouthAm) {
    if (week === 12) {
      return {
        week,
        type: "short",
        tournamentKind: "qualifiers",
        name: "Eliminatórias por Confederação (Data FIFA)",
        desc: "Calendário de clubes pausado. Cada confederação disputa 2 rodadas oficiais de Eliminatórias.",
      };
    }
    if (week >= 23 && week <= 25) {
      return {
        week,
        type: "tournament",
        ...getMajorTournamentForYear(year),
      };
    }
    if (week === 36 || week === 41 || week === 46) {
      return {
        week,
        type: "short",
        tournamentKind: week === 46 ? "friendlies" : "qualifiers",
        name: week === 46 ? "Amistosos Internacionais (Data FIFA)" : "Eliminatórias por Confederação (Data FIFA)",
        desc: "Calendário de clubes pausado para jogos oficiais de seleções divididos por confederação.",
      };
    }
  } else {
    if (week === 10 || week === 15 || week === 20) {
      return {
        week,
        type: "short",
        tournamentKind: "qualifiers",
        name: "Eliminatórias por Confederação (Data FIFA)",
        desc: "Calendário de clubes pausado. Seleções disputam qualificações dentro de suas confederações.",
      };
    }
    if (week === 38) {
      return {
        week,
        type: "short",
        tournamentKind: "friendlies",
        name: "Amistosos Internacionais (Data FIFA)",
        desc: "Calendário de clubes pausado para amistosos preparatórios globais.",
      };
    }
    if (week >= 49 && week <= 51) {
      return {
        week,
        type: "tournament",
        ...getMajorTournamentForYear(year),
      };
    }
  }

  return null;
}

export function generateFIFAMatches(type, rng = careerRNG("fifa-matches", type)) {
  const potencies = [
    "Brasil", "Argentina", "França", "Inglaterra",
    "Alemanha", "Espanha", "Portugal", "Itália",
    "Holanda", "Bélgica", "Uruguai", "Colômbia",
    "Croácia", "Marrocos", "Senegal", "Japão",
  ];

  if (type === "short") {
    const round1 = [];
    const round2 = [];
    const shuffled = [...potencies].sort(() => 0.5 - rng.next());

    for (let i = 0; i < 8; i++) {
      round1.push({
        home: shuffled[i * 2],
        away: shuffled[i * 2 + 1],
        dayOffset: 2,
      });
      round2.push({
        home: shuffled[(i * 2 + 2) % 16],
        away: shuffled[(i * 2 + 3) % 16],
        dayOffset: 5,
      });
    }
    return [round1, round2];
  } else {
    const shuffled = [...potencies].sort(() => 0.5 - rng.next());
    const roundOf16 = [];
    for (let i = 0; i < 8; i++) {
      roundOf16.push({
        home: shuffled[i * 2],
        away: shuffled[i * 2 + 1],
        dayOffset: 2,
      });
    }

    return [
      { name: "Oitavas de Final", matches: roundOf16, dayOffset: 2 },
      { name: "Quartas de Final", matches: [], dayOffset: 6 },
      { name: "Semifinais", matches: [], dayOffset: 10 },
      { name: "Grande Final", matches: [], dayOffset: 14 },
    ];
  }
}

/**
 * Quantos dias o calendário anda depois de um jogo do clube.
 *
 * Antes todo jogo valia uma semana inteira: 38 rodadas + Copa + continental +
 * Datas FIFA passavam de 60 semanas e a temporada terminava no ano seguinte.
 * Agora a liga marca as semanas (fim de semana) e Copa/continental são jogos
 * de meio de semana (+3 dias dentro da mesma semana). `coach.weekDayOffset`
 * guarda quantos dias da semana atual já foram usados (0 = início da semana).
 *
 * @returns {{ days: number, newWeek: boolean }}
 */
export function advanceAfterMatch(coach, compType = "league") {
  const offset = Math.max(0, Math.min(6, Number(coach?.weekDayOffset) || 0));
  const isMidweek = compType === "cup" || compType === "continental";
  let days;
  let nextOffset;
  let newWeek;
  if (isMidweek) {
    // No máximo um jogo de meio de semana por semana, sempre deixando >= 3 dias até o próximo.
    if (offset + 3 <= 4) {
      days = 3;
      nextOffset = offset + 3;
      newWeek = false;
    } else {
      days = Math.max(3, 7 - offset);
      nextOffset = (offset + days) % 7;
      newWeek = true;
    }
  } else {
    const remaining = 7 - offset;
    // Garante descanso mínimo de 3 dias inclusive em saves antigos já salvos com offset >= 5.
    days = remaining >= 3 ? remaining : remaining + 3;
    nextOffset = 0;
    newWeek = true;
  }
  if (coach) coach.weekDayOffset = nextOffset;
  return { days, newWeek };
}

/**
 * Dias que uma Data FIFA consome (fecha a semana atual e, em torneio, mais 2).
 */
export function advanceAfterFIFAWindow(coach, isTournament = false) {
  const offset = Math.max(0, Math.min(6, Number(coach?.weekDayOffset) || 0));
  if (coach) coach.weekDayOffset = 0;
  const remaining = 7 - offset;
  return (remaining >= 3 ? remaining : remaining + 3) + (isTournament ? 14 : 0);
}

/**
 * Data de início de temporada: 1º de janeiro (calendário sul-americano) ou
 * 1º de julho (europeu) do ano-base da liga.
 */
export function getSeasonStartDate(baseYear, calendarType = "europe") {
  const y = Number(baseYear) || 2026;
  return isSouthAmCalendar(calendarType) ? `${y}-01-01` : `${y}-07-01`;
}

/** Início da temporada seguinte à da liga, ou null se a liga não diz o ano-base. */
export function getNextSeasonStart(league, coach) {
  const baseYear = Number(league?.baseYear);
  if (!baseYear) return null;
  return getSeasonStartDate(baseYear + 1, coach?.calendarType || (Number(league.startMonth) === 0 ? "br" : "eu"));
}

/**
 * Com a temporada do clube encerrada, o relógio para no início da próxima: a
 * virada leva a data para esse dia, e passar dele faria o tempo voltar.
 * Datas no formato AAAA-MM-DD; nunca devolve antes de `fromISO`.
 */
export function capAtNextSeason(fromISO, toISO, league, coach) {
  const limit = getNextSeasonStart(league, coach);
  if (!limit || toISO <= limit) return toISO;
  return fromISO > limit ? fromISO : limit;
}

/** Primeiro dia da próxima Data FIFA depois de `fromDate` (até 200 dias), ou null. */
export function nextFifaStart(fromDate, calendarType = "europe") {
  const day = (n) => {
    const d = parseGameDate(fromDate);
    d.setDate(d.getDate() + n);
    return toGameDateStr(d);
  };
  for (let i = 1; i <= 200; i++) {
    const iso = day(i);
    const ev = getFIFAEvent(iso, calendarType);
    if (ev && !getFIFAEvent(day(i - 1), calendarType)) return { iso, ev };
  }
  return null;
}
