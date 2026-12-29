import { normalizeStr } from "./appUtils.js";
import { TEAM_CRESTS } from "./teamCrestData.js";

/**
 * Traduz abreviações e nomes fictícios (ex.: EA FC Serie A / Premier League)
 * para nomes oficiais pesquisáveis nos provedores de escudos.
 */
const SEARCH_ALIAS_MAP = new Map(
  Object.entries({
    "man utd": "Manchester United",
    "man city": "Manchester City",
    spurs: "Tottenham Hotspur",
    "nottm forest": "Nottingham Forest",
    "nott m forest": "Nottingham Forest",
    wolves: "Wolverhampton Wanderers",
    "newcastle utd": "Newcastle United",
    brighton: "Brighton & Hove Albion",
    "west ham": "West Ham United",
    "leeds utd": "Leeds United",
    ipswich: "Ipswich Town",
    "bergamo calcio": "Atalanta",
    latium: "Lazio",
    "lombardia fc": "Inter Milan",
    "milano fc": "AC Milan",
    ol: "Olympique Lyonnais",
    om: "Olympique de Marseille",
    "paris sg": "Paris Saint-Germain",
    "havre ac": "Le Havre",
    strasbourg: "RC Strasbourg",
    montpellier: "Montpellier HSC",
    leverkusen: "Bayer Leverkusen",
    frankfurt: "Eintracht Frankfurt",
    mgladbach: "Borussia Monchengladbach",
    "m gladbach": "Borussia Monchengladbach",
    heidenheim: "1. FC Heidenheim",
    "d alaves": "Deportivo Alaves",
    "r valladolid cf": "Real Valladolid",
    "rc celta": "Celta Vigo",
    az: "AZ Alkmaar",
    psv: "PSV Eindhoven",
    idv: "Independiente del Valle",
    "atletico-mg": "Atletico Mineiro",
    "athletico-pr": "Athletico Paranaense",
    "inter miami cf": "Inter Miami",
    "nycfc": "New York City FC",
    "whitecaps fc": "Vancouver Whitecaps",
    "sounders fc": "Seattle Sounders",
    "sporting kc": "Sporting Kansas City",
    "sj earthquakes": "San Jose Earthquakes",
    "red bulls": "New York Red Bulls",
    "fk bodo glimt": "Bodo/Glimt",
    "bodo glimt": "Bodo/Glimt",
    "bayern de munique": "Bayern Munich",
    "fc bayern munchen": "Bayern Munich",
    "inter milan": "Inter Milan",
    "ac milan": "AC Milan",
    psg: "Paris Saint-Germain",
  }),
);

function cleanClubNameForKey(name) {
  return String(name || "")
    .replace(/\s*\(Fem\)\s*$/i, "")
    .trim();
}

export function expandTeamAlias(teamName) {
  const cleaned = cleanClubNameForKey(teamName);
  const norm = normalizeStr(cleaned);
  return SEARCH_ALIAS_MAP.get(norm) || cleaned;
}

/**
 * Mapa curado com IDs oficiais do API-Sports CDN (media.api-sports.io/football/teams/{id}.png)
 * permitindo exibição instantânea de escudos reais nas principais ligas e clubes femininos equivalentes.
 */
const RAW_APISPORTS_IDS = {
  // Premier League (20)
  "AFC Bournemouth": 35,
  Arsenal: 42,
  "Aston Villa": 66,
  Brentford: 55,
  Brighton: 51,
  "Brighton & Hove Albion": 51,
  Chelsea: 49,
  "Crystal Palace": 52,
  Everton: 45,
  Fulham: 36,
  Ipswich: 57,
  "Ipswich Town": 57,
  "Leicester City": 46,
  Liverpool: 40,
  "Man Utd": 33,
  "Manchester United": 33,
  "Manchester City": 50,
  "Man City": 50,
  "Newcastle Utd": 34,
  "Newcastle United": 34,
  "Nott'm Forest": 65,
  "Nottingham Forest": 65,
  Southampton: 41,
  Spurs: 47,
  Tottenham: 47,
  "Tottenham Hotspur": 47,
  "West Ham": 48,
  "West Ham United": 48,
  Wolves: 39,
  "Wolverhampton Wanderers": 39,

  // LaLiga EA Sports (20)
  "Athletic Club": 531,
  "Atlético de Madrid": 530,
  "Atletico Madrid": 530,
  "CA Osasuna": 727,
  Osasuna: 727,
  "CD Leganés": 537,
  "D. Alavés": 542,
  "Deportivo Alaves": 542,
  "FC Barcelona": 529,
  Barcelona: 529,
  "Getafe CF": 546,
  "Girona FC": 547,
  "R. Valladolid CF": 720,
  "Real Valladolid": 720,
  "Rayo Vallecano": 728,
  "RC Celta": 538,
  "Celta de Vigo": 538,
  "RCD Espanyol": 540,
  "RCD Mallorca": 798,
  "Real Betis": 543,
  "Real Madrid": 541,
  "Real Sociedad": 548,
  "Sevilla FC": 536,
  "UD Las Palmas": 534,
  "Valencia CF": 532,
  "Villarreal CF": 533,

  // Bundesliga (18)
  "1. FSV Mainz 05": 164,
  "Borussia Dortmund": 165,
  "FC Augsburg": 170,
  "FC Bayern München": 157,
  "Bayern de Munique": 157,
  "Bayern Munich": 157,
  "FC St. Pauli": 186,
  Frankfurt: 169,
  "Eintracht Frankfurt": 169,
  Heidenheim: 180,
  "Holstein Kiel": 191,
  Leverkusen: 168,
  "Bayer Leverkusen": 168,
  "M'gladbach": 163,
  "Borussia Monchengladbach": 163,
  "RB Leipzig": 173,
  "SC Freiburg": 160,
  "SV Werder Bremen": 162,
  "TSG Hoffenheim": 167,
  "Union Berlin": 182,
  "VfB Stuttgart": 172,
  "VfL Bochum 1848": 176,
  "VfL Wolfsburg": 161,

  // Serie A Enilive (20)
  "AS Roma": 497,
  Roma: 497,
  "Bergamo Calcio": 499,
  Atalanta: 499,
  Bologna: 500,
  Cagliari: 490,
  Como: 895,
  Empoli: 511,
  Fiorentina: 502,
  Genoa: 495,
  "Hellas Verona": 504,
  Juventus: 496,
  Latium: 487,
  Lazio: 487,
  Lecce: 867,
  "Lombardia FC": 505,
  "Inter Milan": 505,
  "Milano FC": 489,
  "AC Milan": 489,
  Monza: 1579,
  Parma: 523,
  "SSC Napoli": 492,
  Napoli: 492,
  Torino: 503,
  Udinese: 494,
  Venezia: 517,

  // Ligue 1 McDonald's (18)
  "AJ Auxerre": 108,
  "Angers SCO": 77,
  "AS Monaco": 91,
  "AS Saint-Étienne": 1063,
  "FC Nantes": 83,
  "Havre AC": 111,
  "Le Havre": 111,
  "LOSC Lille": 79,
  Montpellier: 82,
  "OGC Nice": 84,
  OL: 80,
  "Olympique Lyonnais": 80,
  OM: 81,
  "Olympique de Marseille": 81,
  "Paris SG": 85,
  PSG: 85,
  "Paris Saint-Germain": 85,
  "RC Lens": 116,
  "Stade Brestois 29": 106,
  "Stade de Reims": 93,
  "Stade Rennais FC": 94,
  Strasbourg: 95,
  "Toulouse FC": 96,

  // Liga Portugal (principais)
  "SL Benfica": 211,
  "FC Porto": 212,
  "Sporting CP": 228,
  "SC Braga": 217,
  "Vitória SC": 224,

  // Eredivisie (principais)
  Ajax: 194,
  PSV: 197,
  "PSV Eindhoven": 197,
  Feyenoord: 209,
  AZ: 201,
  "AZ Alkmaar": 201,
  "FC Twente": 415,
  "FC Utrecht": 207,

  // Escócia, Turquia, Bélgica, Áustria, Suíça, Grécia, Ucrânia, Croácia, Tchéquia, Noruega, Dinamarca
  Celtic: 247,
  Rangers: 257,
  Galatasaray: 645,
  Fenerbahçe: 611,
  Beşiktaş: 549,
  Trabzonspor: 998,
  "Club Brugge": 569,
  "RSC Anderlecht": 554,
  "Red Bull Salzburg": 571,
  "BSC Young Boys": 565,
  "FC Basel 1893": 551,
  "Olympiacos FC": 553,
  Panathinaikos: 617,
  "PAOK FC": 619,
  "AEK Athens": 575,
  "Shakhtar Donetsk": 550,
  "Dynamo Kyiv": 572,
  "Dinamo Zagreb": 620,
  "Slavia Praha": 560,
  "Sparta Praha": 628,
  "F.C. København": 400,
  "FK Bodø/Glimt": 327,

  // Arábia Saudita & MLS
  "Al Hilal": 2939,
  "Al Nassr": 2932,
  "Al Ittihad": 2938,
  "Al Ahli": 2929,
  "Inter Miami CF": 9568,
  "Inter Miami": 9568,
  "LA Galaxy": 1605,
  LAFC: 1616,
  "Atlanta United": 1608,
  "New York City FC": 1604,

  // América do Sul (Libertadores, Argentina, Brasil)
  "River Plate": 435,
  "Boca Juniors": 451,
  Estudiantes: 450,
  Independiente: 453,
  "Vélez Sarsfield": 438,
  "San Lorenzo": 460,
  "Rosario Central": 437,
  Talleres: 456,
  "Newell's": 457,
  "Colo-Colo": 2315,
  Peñarol: 2348,
  Nacional: 2356,
  Flamengo: 127,
  Palmeiras: 121,
  "Vasco da Gama": 133,
  Fluminense: 124,
  Botafogo: 120,
  "São Paulo": 126,
  Corinthians: 131,
  Grêmio: 130,
  Internacional: 119,
  Cruzeiro: 135,
  "Atlético Mineiro": 1062,
  "Athletico-PR": 134,
  Santos: 128,
  Fortaleza: 154,
  Bahia: 118,
};

export const TEAM_APISPORTS_IDS = new Map();
for (const [name, id] of Object.entries(RAW_APISPORTS_IDS)) {
  TEAM_APISPORTS_IDS.set(normalizeStr(name), id);
}

// Escudos oficiais ESPN CDN para clubes brasileiros (Série A e Série B completos - 40 clubes) e aliases
const RAW_ESPN_TEAM_IDS = {
  // Brasileirão Série A (20 clubes)
  "Athletico-PR": 3458,
  "Athletico Paranaense": 3458,
  "Atlético-MG": 7632,
  "Atlético Mineiro": 7632,
  Bahia: 9967,
  Botafogo: 6086,
  Chapecoense: 9318,
  Corinthians: 874,
  Coritiba: 3456,
  Cruzeiro: 2022,
  Flamengo: 819,
  Fluminense: 3445,
  Grêmio: 6273,
  Internacional: 1936,
  Mirassol: 9169,
  Palmeiras: 2029,
  "Red Bull Bragantino": 6079,
  "RB Bragantino": 6079,
  Bragantino: 6079,
  Remo: 4936,
  Santos: 2674,
  "São Paulo": 2026,
  "Vasco da Gama": 3454,
  Vasco: 3454,
  Vitória: 3457,

  // Brasileirão Série B (20 clubes)
  "América Mineiro": 6154,
  "América-MG": 6154,
  Athletic: 20851,
  "Atlético Goianiense": 10357,
  "Atlético-GO": 10357,
  Avaí: 9966,
  "Botafogo-SP": 10281,
  "Botafogo SP": 10281,
  CRB: 9970,
  Ceará: 9969,
  Criciúma: 9971,
  Cuiabá: 17313,
  Fortaleza: 6272,
  Goiás: 3395,
  Juventude: 6270,
  Londrina: 17333,
  Novorizontino: 18127,
  Náutico: 7633,
  "Operário PR": 18187,
  "Operário-PR": 18187,
  "Ponte Preta": 3459,
  Sport: 7635,
  "Sport Recife": 7635,
  "São Bernardo": 11268,
  "Vila Nova": 9973,
};

export const TEAM_ESPN_IDS = new Map();
for (const [name, id] of Object.entries(RAW_ESPN_TEAM_IDS)) {
  TEAM_ESPN_IDS.set(normalizeStr(name), id);
}

const CREST_BY_NAME = new Map(
  Object.entries(TEAM_CRESTS).map(([name, ref]) => [normalizeStr(name).trim(), ref]),
);

function crestUrl(ref) {
  if (typeof ref === "number") return `https://a.espncdn.com/i/teamlogos/soccer/500/${ref}.png`;
  if (/^d\d+$/.test(ref)) return `https://a.espncdn.com/i/teamlogos/soccer/500-dark/${ref.slice(1)}.png`;
  return ref;
}

export function getTeamBadgeFallbackUrls(teamName) {
  if (!teamName) return [];
  const cleaned = cleanClubNameForKey(teamName);
  const normCleaned = normalizeStr(cleaned);
  const expanded = expandTeamAlias(cleaned);
  const normExpanded = normalizeStr(expanded);

  const candidates = [];
  const pushUnique = (url) => {
    if (url && !candidates.includes(url)) candidates.push(url);
  };

  // Nome exato primeiro (com o "(Fem)"): evita trocar clubes de nome parecido,
  // como Athletic Club (Bilbao) e Athletic (MG).
  const curated =
    CREST_BY_NAME.get(normalizeStr(String(teamName)).trim()) ??
    CREST_BY_NAME.get(normCleaned) ??
    CREST_BY_NAME.get(normExpanded);
  if (curated !== undefined) {
    pushUnique(crestUrl(curated));
    if (/^d\d+$/.test(curated)) pushUnique(crestUrl(Number(curated.slice(1))));
  }

  // Prioriza ESPN CDN (confiável e sem bloqueio cross-origin) antes da API-Sports
  const directEspn = TEAM_ESPN_IDS.get(normCleaned);
  if (directEspn) {
    pushUnique(`https://a.espncdn.com/i/teamlogos/soccer/500/${directEspn}.png`);
  }
  const byAliasEspn = TEAM_ESPN_IDS.get(normExpanded);
  if (byAliasEspn) {
    pushUnique(`https://a.espncdn.com/i/teamlogos/soccer/500/${byAliasEspn}.png`);
  }

  const direct = TEAM_APISPORTS_IDS.get(normCleaned);
  if (direct) {
    pushUnique(`https://media.api-sports.io/football/teams/${direct}.png`);
  }
  const byAlias = TEAM_APISPORTS_IDS.get(normExpanded);
  if (byAlias) {
    pushUnique(`https://media.api-sports.io/football/teams/${byAlias}.png`);
  }

  return candidates;
}

export function getInstantTeamBadgeUrl(teamName) {
  return getTeamBadgeFallbackUrls(teamName)[0] || null;
}
