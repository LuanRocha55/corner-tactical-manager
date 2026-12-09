// Main entry point for the League module
export { initLeagueEvents, updateMonthUI } from "./leagueEvents.js";
export {
  simulateCurrentRound,
  autoInitLeague,
  getAutoLeagueType,
  formatMatchDate,
  formatMatchDateISO,
  getMatchDate,
  getMatchDateISO,
  buildUserSeasonSchedule,
  getNextUserFixture,
  repairNationalCupIfNeeded,
  resolveLeagueCountry,
  isSouthAmericanLeague,
  isEuropeanLeague,
  getNationalCupName,
} from "./leagueCore.js";
