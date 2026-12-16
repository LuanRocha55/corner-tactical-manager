// Temas das competições (rodada 2, A8). Todas as ligas, copas e continentais têm tema:
// cores e imagem vêm de build_tools/competition_themes.json (gerados em
// css/competitionThemes.css, assets/competitions e competitionThemeMap.js).
import { COMPETITION_THEME_BY_NAME } from "./competitionThemeMap.js";
import { getLeagueDisplayName } from "../core/leagueCatalog.js";

export const COMPETITION_THEMES = Object.freeze([...new Set(Object.values(COMPETITION_THEME_BY_NAME))]);

/** Id do tema pelo nome exibido ou cru; competição desconhecida usa o tema "nacional". */
export function getCompetitionTheme(competitionName) {
  const name = String(competitionName || "").trim();
  return COMPETITION_THEME_BY_NAME[name] || COMPETITION_THEME_BY_NAME[getLeagueDisplayName(name)] || "nacional";
}
