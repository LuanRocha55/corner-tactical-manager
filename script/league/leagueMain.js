// Main entry point for the League module
export { initLeagueEvents, updateMonthUI } from "./leagueEvents.js";
export {
  simulateCurrentRound,
  autoInitLeague,
  getAutoLeagueType,
  formatMatchDate,
  getMatchDate,
  repairNationalCupIfNeeded,
  resolveLeagueCountry,
  isSouthAmericanLeague,
  isEuropeanLeague,
  getNationalCupName,
} from "./leagueCore.js";
