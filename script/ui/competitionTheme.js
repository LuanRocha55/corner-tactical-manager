// Temas das competições (rodada 2, A8). Mapa fixo pelo nome exibido da competição;
// as cores ficam em base.css (--theme-<id>-1/2) e o padrão em components.css.
// Sem tema: Outras, amistosos e pré-temporada usam os tokens de base.
const THEME_BY_COMPETITION = {
  "Champions League": "ucl",
  "UEFA Champions League": "ucl",
  "LaLiga (Espanha)": "laliga",
  "Bundesliga (Alemanha)": "bundesliga",
  "Premier League (Inglaterra)": "premier",
  "Ligue 1 (França)": "ligue1",
  "Serie A (Itália)": "seriea",
  "Brasileirão Série A": "brasileirao",
  "Copa do Brasil": "copabr",
};

export const COMPETITION_THEMES = Object.freeze([...new Set(Object.values(THEME_BY_COMPETITION))]);

/** Id do tema da competição, ou "" quando ela não tem tema próprio. */
export function getCompetitionTheme(competitionName) {
  return THEME_BY_COMPETITION[String(competitionName || "").trim()] || "";
}
