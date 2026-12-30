export const CONFEDERATIONS = {
  UEFA: {
    id: "UEFA",
    name: "UEFA (Europa)",
    shortName: "Europa",
    tournamentName: "Eurocopa",
    color: "#5b9cf6",
  },
  CONMEBOL: {
    id: "CONMEBOL",
    name: "CONMEBOL (América do Sul)",
    shortName: "Am. do Sul",
    tournamentName: "Copa América",
    color: "var(--accent)",
  },
  CONCACAF: {
    id: "CONCACAF",
    name: "CONCACAF (América do Norte e Central)",
    shortName: "Am. Norte/Central",
    tournamentName: "Copa Ouro",
    color: "var(--action)",
  },
  CAF: {
    id: "CAF",
    name: "CAF (África)",
    shortName: "África",
    tournamentName: "Copa Africana de Nações",
    color: "#ff8a5b",
  },
  AFC: {
    id: "AFC",
    name: "AFC (Ásia)",
    shortName: "Ásia",
    tournamentName: "Copa da Ásia",
    color: "#c084fc",
  },
  OFC: {
    id: "OFC",
    name: "OFC (Oceania)",
    shortName: "Oceania",
    tournamentName: "Copa da Oceania",
    color: "#5eead4",
  },
};

export const NATIONS = [
  // UEFA (20)
  { code: "ESP", name: "Espanha", enNames: ["Spain"], iso: "es", confed: "UEFA", baseRating: 87, fifaPoints: 1877 },
  { code: "FRA", name: "França", enNames: ["France"], iso: "fr", confed: "UEFA", baseRating: 88, fifaPoints: 1859 },
  { code: "ENG", name: "Inglaterra", enNames: ["England", "United Kingdom"], iso: "gb-eng", confed: "UEFA", baseRating: 86, fifaPoints: 1821 },
  { code: "POR", name: "Portugal", enNames: ["Portugal"], iso: "pt", confed: "UEFA", baseRating: 85, fifaPoints: 1756 },
  { code: "NED", name: "Holanda", enNames: ["Holland", "Netherlands"], iso: "nl", confed: "UEFA", baseRating: 84, fifaPoints: 1747 },
  { code: "BEL", name: "Bélgica", enNames: ["Belgium"], iso: "be", confed: "UEFA", baseRating: 82, fifaPoints: 1740 },
  { code: "GER", name: "Alemanha", enNames: ["Germany"], iso: "de", confed: "UEFA", baseRating: 85, fifaPoints: 1703 },
  { code: "ITA", name: "Itália", enNames: ["Italy"], iso: "it", confed: "UEFA", baseRating: 83, fifaPoints: 1729 },
  { code: "CRO", name: "Croácia", enNames: ["Croatia"], iso: "hr", confed: "UEFA", baseRating: 81, fifaPoints: 1707 },
  { code: "SUI", name: "Suíça", enNames: ["Switzerland"], iso: "ch", confed: "UEFA", baseRating: 79, fifaPoints: 1625 },
  { code: "DEN", name: "Dinamarca", enNames: ["Denmark"], iso: "dk", confed: "UEFA", baseRating: 80, fifaPoints: 1617 },
  { code: "AUT", name: "Áustria", enNames: ["Austria"], iso: "at", confed: "UEFA", baseRating: 79, fifaPoints: 1589 },
  { code: "TUR", name: "Turquia", enNames: ["Turkey", "Türkiye"], iso: "tr", confed: "UEFA", baseRating: 78, fifaPoints: 1552 },
  { code: "NOR", name: "Noruega", enNames: ["Norway"], iso: "no", confed: "UEFA", baseRating: 79, fifaPoints: 1510 },
  { code: "SWE", name: "Suécia", enNames: ["Sweden"], iso: "se", confed: "UEFA", baseRating: 77, fifaPoints: 1549 },
  { code: "POL", name: "Polônia", enNames: ["Poland"], iso: "pl", confed: "UEFA", baseRating: 77, fifaPoints: 1525 },
  { code: "UKR", name: "Ucrânia", enNames: ["Ukraine"], iso: "ua", confed: "UEFA", baseRating: 77, fifaPoints: 1554 },
  { code: "SRB", name: "Sérvia", enNames: ["Serbia"], iso: "rs", confed: "UEFA", baseRating: 78, fifaPoints: 1506 },
  { code: "SCO", name: "Escócia", enNames: ["Scotland"], iso: "gb-sct", confed: "UEFA", baseRating: 75, fifaPoints: 1478 },
  { code: "CZE", name: "República Tcheca", enNames: ["Czech Republic", "Czechia"], iso: "cz", confed: "UEFA", baseRating: 76, fifaPoints: 1492 },

  // CONMEBOL (10)
  { code: "ARG", name: "Argentina", enNames: ["Argentina"], iso: "ar", confed: "CONMEBOL", baseRating: 87, fifaPoints: 1867 },
  { code: "BRA", name: "Brasil", enNames: ["Brazil"], iso: "br", confed: "CONMEBOL", baseRating: 87, fifaPoints: 1775 },
  { code: "URU", name: "Uruguai", enNames: ["Uruguay"], iso: "uy", confed: "CONMEBOL", baseRating: 83, fifaPoints: 1695 },
  { code: "COL", name: "Colômbia", enNames: ["Colombia"], iso: "co", confed: "CONMEBOL", baseRating: 81, fifaPoints: 1694 },
  { code: "ECU", name: "Equador", enNames: ["Ecuador"], iso: "ec", confed: "CONMEBOL", baseRating: 77, fifaPoints: 1560 },
  { code: "PAR", name: "Paraguai", enNames: ["Paraguay"], iso: "py", confed: "CONMEBOL", baseRating: 75, fifaPoints: 1455 },
  { code: "CHI", name: "Chile", enNames: ["Chile"], iso: "cl", confed: "CONMEBOL", baseRating: 75, fifaPoints: 1469 },
  { code: "VEN", name: "Venezuela", enNames: ["Venezuela"], iso: "ve", confed: "CONMEBOL", baseRating: 74, fifaPoints: 1475 },
  { code: "PER", name: "Peru", enNames: ["Peru"], iso: "pe", confed: "CONMEBOL", baseRating: 73, fifaPoints: 1483 },
  { code: "BOL", name: "Bolívia", enNames: ["Bolivia"], iso: "bo", confed: "CONMEBOL", baseRating: 69, fifaPoints: 1312 },

  // CONCACAF (8)
  { code: "USA", name: "Estados Unidos", enNames: ["United States", "USA"], iso: "us", confed: "CONCACAF", baseRating: 78, fifaPoints: 1664 },
  { code: "CAN", name: "Canadá", enNames: ["Canada"], iso: "ca", confed: "CONCACAF", baseRating: 79, fifaPoints: 1515 },
  { code: "MEX", name: "México", enNames: ["Mexico"], iso: "mx", confed: "CONCACAF", baseRating: 77, fifaPoints: 1627 },
  { code: "PAN", name: "Panamá", enNames: ["Panama"], iso: "pa", confed: "CONCACAF", baseRating: 73, fifaPoints: 1504 },
  { code: "CRC", name: "Costa Rica", enNames: ["Costa Rica"], iso: "cr", confed: "CONCACAF", baseRating: 72, fifaPoints: 1468 },
  { code: "JAM", name: "Jamaica", enNames: ["Jamaica"], iso: "jm", confed: "CONCACAF", baseRating: 74, fifaPoints: 1398 },
  { code: "HON", name: "Honduras", enNames: ["Honduras"], iso: "hn", confed: "CONCACAF", baseRating: 70, fifaPoints: 1326 },
  { code: "SLV", name: "El Salvador", enNames: ["El Salvador"], iso: "sv", confed: "CONCACAF", baseRating: 68, fifaPoints: 1290 },

  // CAF (10)
  { code: "MAR", name: "Marrocos", enNames: ["Morocco"], iso: "ma", confed: "CAF", baseRating: 81, fifaPoints: 1688 },
  { code: "SEN", name: "Senegal", enNames: ["Senegal"], iso: "sn", confed: "CAF", baseRating: 80, fifaPoints: 1637 },
  { code: "NGA", name: "Nigéria", enNames: ["Nigeria"], iso: "ng", confed: "CAF", baseRating: 79, fifaPoints: 1482 },
  { code: "CIV", name: "Costa do Marfim", enNames: ["Côte d'Ivoire", "Ivory Coast"], iso: "ci", confed: "CAF", baseRating: 78, fifaPoints: 1478 },
  { code: "EGY", name: "Egito", enNames: ["Egypt"], iso: "eg", confed: "CAF", baseRating: 77, fifaPoints: 1513 },
  { code: "ALG", name: "Argélia", enNames: ["Algeria"], iso: "dz", confed: "CAF", baseRating: 77, fifaPoints: 1495 },
  { code: "CMR", name: "Camarões", enNames: ["Cameroon"], iso: "cm", confed: "CAF", baseRating: 76, fifaPoints: 1465 },
  { code: "GHA", name: "Gana", enNames: ["Ghana"], iso: "gh", confed: "CAF", baseRating: 76, fifaPoints: 1354 },
  { code: "TUN", name: "Tunísia", enNames: ["Tunisia"], iso: "tn", confed: "CAF", baseRating: 74, fifaPoints: 1464 },
  { code: "MLI", name: "Mali", enNames: ["Mali"], iso: "ml", confed: "CAF", baseRating: 76, fifaPoints: 1460 },

  // AFC (8)
  { code: "JPN", name: "Japão", enNames: ["Japan"], iso: "jp", confed: "AFC", baseRating: 80, fifaPoints: 1652 },
  { code: "KOR", name: "Coreia do Sul", enNames: ["Korea Republic", "South Korea"], iso: "kr", confed: "AFC", baseRating: 78, fifaPoints: 1585 },
  { code: "IRN", name: "Irã", enNames: ["Iran", "IR Iran"], iso: "ir", confed: "AFC", baseRating: 76, fifaPoints: 1635 },
  { code: "AUS", name: "Austrália", enNames: ["Australia"], iso: "au", confed: "AFC", baseRating: 74, fifaPoints: 1544 },
  { code: "KSA", name: "Arábia Saudita", enNames: ["Saudi Arabia"], iso: "sa", confed: "AFC", baseRating: 72, fifaPoints: 1406 },
  { code: "QAT", name: "Catar", enNames: ["Qatar"], iso: "qa", confed: "AFC", baseRating: 71, fifaPoints: 1474 },
  { code: "CHN", name: "China", enNames: ["China PR", "China"], iso: "cn", confed: "AFC", baseRating: 70, fifaPoints: 1257 },
  { code: "UZB", name: "Uzbequistão", enNames: ["Uzbekistan"], iso: "uz", confed: "AFC", baseRating: 72, fifaPoints: 1424 },

  // OFC (4)
  { code: "NZL", name: "Nova Zelândia", enNames: ["New Zealand"], iso: "nz", confed: "OFC", baseRating: 70, fifaPoints: 1265 },
  { code: "FIJ", name: "Fiji", enNames: ["Fiji"], iso: "fj", confed: "OFC", baseRating: 63, fifaPoints: 1060 },
  { code: "TAH", name: "Taiti", enNames: ["Tahiti"], iso: "pf", confed: "OFC", baseRating: 62, fifaPoints: 1030 },
  { code: "SOL", name: "Ilhas Salomão", enNames: ["Solomon Islands"], iso: "sb", confed: "OFC", baseRating: 62, fifaPoints: 1045 },
];

const _lookupMap = new Map();
const _norm = (val) =>
  String(val || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

const ISO2_ALIAS = {
  gb: "ENG",
  uk: "ENG",
  br: "BRA",
  ar: "ARG",
  fr: "FRA",
  de: "GER",
  es: "ESP",
  pt: "POR",
  it: "ITA",
  nl: "NED",
  be: "BEL",
  uy: "URU",
  co: "COL",
  cl: "CHI",
  ec: "ECU",
  py: "PAR",
  pe: "PER",
  ve: "VEN",
  bo: "BOL",
  hr: "CRO",
  ch: "SUI",
  dk: "DEN",
  at: "AUT",
  tr: "TUR",
  no: "NOR",
  se: "SWE",
  pl: "POL",
  ua: "UKR",
  rs: "SRB",
  cz: "CZE",
  us: "USA",
  ca: "CAN",
  mx: "MEX",
  pa: "PAN",
  cr: "CRC",
  jm: "JAM",
  hn: "HON",
  sv: "SLV",
  ma: "MAR",
  sn: "SEN",
  ng: "NGA",
  ci: "CIV",
  eg: "EGY",
  dz: "ALG",
  cm: "CMR",
  gh: "GHA",
  tn: "TUN",
  ml: "MLI",
  jp: "JPN",
  kr: "KOR",
  ir: "IRN",
  au: "AUS",
  sa: "KSA",
  qa: "QAT",
  cn: "CHN",
  uz: "UZB",
  nz: "NZL",
  fj: "FIJ",
  pf: "TAH",
  sb: "SOL",
};

NATIONS.forEach((n) => {
  _lookupMap.set(_norm(n.code), n);
  _lookupMap.set(_norm(n.name), n);
  _lookupMap.set(_norm(n.iso), n);
  (n.enNames || []).forEach((en) => _lookupMap.set(_norm(en), n));
});

export function getNationByCode(code) {
  if (!code) return null;
  return _lookupMap.get(_norm(code)) || null;
}

export function resolveNation(raw) {
  if (!raw) return null;
  const key = _norm(raw);
  if (_lookupMap.has(key)) return _lookupMap.get(key);
  if (ISO2_ALIAS[key]) return _lookupMap.get(_norm(ISO2_ALIAS[key])) || null;
  return null;
}

export function getNationsByConfed(confed) {
  if (!confed || confed === "ALL") return [...NATIONS];
  return NATIONS.filter((n) => n.confed === confed);
}

export function getAllNations() {
  return [...NATIONS];
}

// Preposição com artigo antes do nome do país ("Técnico do Brasil", "da Argentina",
// "de Portugal", "dos Estados Unidos"). Fora da tabela: "da" se o nome termina em "a", senão "do".
const NATION_PREPOSITION = {
  do: ["Brasil", "Uruguai", "Equador", "Paraguai", "Chile", "Peru", "Canadá", "México", "Panamá", "Marrocos", "Senegal", "Egito", "Mali", "Japão", "Irã", "Catar", "Uzbequistão", "Taiti"],
  dos: ["Estados Unidos"],
  das: ["Ilhas Salomão"],
  de: ["Portugal", "Honduras", "El Salvador", "Camarões", "Gana", "Fiji"],
};
const _prepByName = new Map(
  Object.entries(NATION_PREPOSITION).flatMap(([prep, names]) => names.map((n) => [n, prep])),
);

export function nationWithPreposition(name) {
  const n = String(name || "").trim();
  if (!n) return "";
  const prep = _prepByName.get(n) || (/a$/i.test(n) ? "da" : "do");
  return `${prep} ${n}`;
}

/** Bandeira guardada no jogo (assets/flags), sem internet. */
export function nationFlagUrl(nation) {
  return nation?.iso ? `assets/flags/${nation.iso}.svg` : "";
}

/** Vagas da Copa do Mundo por confederação, pelo ranking. */
export const WORLD_CUP_QUOTAS = Object.freeze({ UEFA: 6, CONMEBOL: 4, CONCACAF: 2, CAF: 2, AFC: 1, OFC: 1 });
