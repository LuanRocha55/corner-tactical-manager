/**
 * fifaCalendar.js - Módulo de gerenciamento de Datas FIFA e Torneios de Seleções (Ciclo de 4 anos + Confederações)
 */

import { parseGameDate, normalizeCalendarType } from "./appUtils.js";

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

export function generateFIFAMatches(type) {
  const potencies = [
    "Brasil", "Argentina", "França", "Inglaterra",
    "Alemanha", "Espanha", "Portugal", "Itália",
    "Holanda", "Bélgica", "Uruguai", "Colômbia",
    "Croácia", "Marrocos", "Senegal", "Japão",
  ];

  if (type === "short") {
    const round1 = [];
    const round2 = [];
    const shuffled = [...potencies].sort(() => 0.5 - Math.random());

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
    const shuffled = [...potencies].sort(() => 0.5 - Math.random());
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
