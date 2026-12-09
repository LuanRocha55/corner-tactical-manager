/**
 * i18nPtBr.js
 * Padronização de rótulos de exibição (DNA tático, nacionalidades e estilos de jogo)
 * para português sem alterar as chaves internas salvas nos elencos/saves.
 */

const TACTICAL_STYLE_PT = {
  possession: "Posse de Bola",
  posse: "Posse de Bola",
  "posse de bola": "Posse de Bola",
  "contra ataque": "Contra-Ataque",
  "contra-ataque": "Contra-Ataque",
  counter: "Contra-Ataque",
  "counter attack": "Contra-Ataque",
  "ataque total": "Ataque Total",
  gegenpress: "Pressão Alta",
  "high press": "Pressão Alta",
  retranca: "Retranca",
  catenaccio: "Retranca",
  defensive: "Defensivo",
  balanced: "Equilibrado",
  equilibrado: "Equilibrado",
  "tiki-taka": "Tiki-Taka",
  "tiki taka": "Tiki-Taka",
};

const NATIONALITY_PT = {
  afghanistan: "Afeganistão",
  albania: "Albânia",
  algeria: "Argélia",
  andorra: "Andorra",
  angola: "Angola",
  "antigua and barbuda": "Antígua e Barbuda",
  argentina: "Argentina",
  armenia: "Armênia",
  australia: "Austrália",
  austria: "Áustria",
  azerbaijan: "Azerbaijão",
  bangladesh: "Bangladesh",
  barbados: "Barbados",
  belarus: "Bielorrússia",
  belgium: "Bélgica",
  benin: "Benim",
  bermuda: "Bermudas",
  bolivia: "Bolívia",
  "bosnia and herzegovina": "Bósnia e Herzegovina",
  brazil: "Brasil",
  brasil: "Brasil",
  bra: "Brasil",
  br: "Brasil",
  bulgaria: "Bulgária",
  "burkina faso": "Burkina Faso",
  burundi: "Burundi",
  cameroon: "Camarões",
  canada: "Canadá",
  "cape verde": "Cabo Verde",
  "cape verde islands": "Cabo Verde",
  "central african republic": "República Centro-Africana",
  chad: "Chade",
  chile: "Chile",
  "china pr": "China",
  china: "China",
  "chinese taipei": "Taiwan",
  colombia: "Colômbia",
  comoros: "Comores",
  congo: "Congo",
  "congo dr": "RD Congo",
  "dr congo": "RD Congo",
  "costa rica": "Costa Rica",
  croatia: "Croácia",
  cuba: "Cuba",
  "curaçao": "Curaçao",
  curacao: "Curaçao",
  cyprus: "Chipre",
  "czech republic": "República Tcheca",
  czechia: "Tchéquia",
  "côte d'ivoire": "Costa do Marfim",
  "cote d'ivoire": "Costa do Marfim",
  "ivory coast": "Costa do Marfim",
  denmark: "Dinamarca",
  "dominican republic": "República Dominicana",
  ecuador: "Equador",
  egypt: "Egito",
  "el salvador": "El Salvador",
  england: "Inglaterra",
  eng: "Inglaterra",
  "equatorial guinea": "Guiné Equatorial",
  estonia: "Estônia",
  "faroe islands": "Ilhas Faroé",
  finland: "Finlândia",
  france: "França",
  fra: "França",
  gabon: "Gabão",
  gambia: "Gâmbia",
  georgia: "Geórgia",
  germany: "Alemanha",
  ger: "Alemanha",
  ghana: "Gana",
  gibraltar: "Gibraltar",
  greece: "Grécia",
  grenada: "Granada",
  guatemala: "Guatemala",
  guinea: "Guiné",
  "guinea-bissau": "Guiné-Bissau",
  guyana: "Guiana",
  haiti: "Haiti",
  holland: "Holanda",
  netherlands: "Holanda",
  ned: "Holanda",
  honduras: "Honduras",
  "hong kong": "Hong Kong",
  hungary: "Hungria",
  iceland: "Islândia",
  india: "Índia",
  indonesia: "Indonésia",
  iran: "Irã",
  iraq: "Iraque",
  israel: "Israel",
  italy: "Itália",
  ita: "Itália",
  jamaica: "Jamaica",
  japan: "Japão",
  jpn: "Japão",
  jordan: "Jordânia",
  kenya: "Quênia",
  "korea republic": "Coreia do Sul",
  "south korea": "Coreia do Sul",
  kor: "Coreia do Sul",
  kosovo: "Kosovo",
  latvia: "Letônia",
  lebanon: "Líbano",
  liberia: "Libéria",
  libya: "Líbia",
  lithuania: "Lituânia",
  luxembourg: "Luxemburgo",
  madagascar: "Madagáscar",
  malawi: "Malaui",
  malaysia: "Malásia",
  mali: "Mali",
  malta: "Malta",
  mauritania: "Mauritânia",
  mexico: "México",
  mex: "México",
  moldova: "Moldávia",
  montenegro: "Montenegro",
  montserrat: "Montserrat",
  morocco: "Marrocos",
  mar: "Marrocos",
  mozambique: "Moçambique",
  namibia: "Namíbia",
  "new zealand": "Nova Zelândia",
  niger: "Níger",
  nigeria: "Nigéria",
  "north macedonia": "Macedônia do Norte",
  "northern ireland": "Irlanda do Norte",
  norway: "Noruega",
  pakistan: "Paquistão",
  palestine: "Palestina",
  panama: "Panamá",
  paraguay: "Paraguai",
  par: "Paraguai",
  peru: "Peru",
  per: "Peru",
  philippines: "Filipinas",
  poland: "Polônia",
  pol: "Polônia",
  portugal: "Portugal",
  por: "Portugal",
  "puerto rico": "Porto Rico",
  "republic of ireland": "Irlanda",
  ireland: "Irlanda",
  romania: "Romênia",
  russia: "Rússia",
  rwanda: "Ruanda",
  "saudi arabia": "Arábia Saudita",
  scotland: "Escócia",
  sco: "Escócia",
  senegal: "Senegal",
  sen: "Senegal",
  serbia: "Sérvia",
  "sierra leone": "Serra Leoa",
  slovakia: "Eslováquia",
  slovenia: "Eslovênia",
  somalia: "Somália",
  "south africa": "África do Sul",
  spain: "Espanha",
  esp: "Espanha",
  "sri lanka": "Sri Lanka",
  "st. kitts and nevis": "São Cristóvão e Névis",
  "st. lucia": "Santa Lúcia",
  suriname: "Suriname",
  sweden: "Suécia",
  switzerland: "Suíça",
  sui: "Suíça",
  syria: "Síria",
  tajikistan: "Tajiquistão",
  tanzania: "Tanzânia",
  thailand: "Tailândia",
  togo: "Togo",
  "trinidad and tobago": "Trinidad e Tobago",
  tunisia: "Tunísia",
  turkey: "Turquia",
  "türkiye": "Turquia",
  turkiye: "Turquia",
  uganda: "Uganda",
  ukraine: "Ucrânia",
  "united arab emirates": "Emirados Árabes",
  "united states": "Estados Unidos",
  usa: "Estados Unidos",
  uruguay: "Uruguai",
  uru: "Uruguai",
  uzbekistan: "Uzbequistão",
  vanuatu: "Vanuatu",
  venezuela: "Venezuela",
  ven: "Venezuela",
  wales: "País de Gales",
  wal: "País de Gales",
  zambia: "Zâmbia",
  zimbabwe: "Zimbábue",
  arg: "Argentina",
  col: "Colômbia",
  chi: "Chile",
  ecu: "Equador",
  bol: "Bolívia",
  bel: "Bélgica",
  cro: "Croácia",
  den: "Dinamarca",
  swe: "Suécia",
  nor: "Noruega",
  tur: "Turquia",
};

const PLAYSTYLE_PT = {
  acrobatic: "Acrobático",
  "aerial fortress": "Fortaleza Aérea",
  anticipate: "Antecipação",
  block: "Bloqueio",
  bruiser: "Imposição Física",
  "chip shot": "Cavadinha",
  "cross claimer": "Saída pelo Alto",
  "dead ball": "Bola Parada",
  deflector: "Rebote Seguro",
  enforcer: "Combate Físico",
  "far reach": "Envergadura",
  "far throw": "Reposição Longa",
  "finesse shot": "Chute Colocado",
  "first touch": "Domínio Limpo",
  footwork: "Jogo com os Pés",
  gamechanger: "Decisivo",
  "goleiro defensivo": "Goleiro Defensivo",
  "incisive pass": "Passe em Profundidade",
  intercept: "Interceptação",
  inventive: "Criativo",
  jockey: "Cerca Defensiva",
  "long ball pass": "Lançamento Longo",
  "long throw": "Lateral Longo",
  "low driven shot": "Chute Rasteiro",
  "meia versátil": "Meia Versátil",
  "pinged pass": "Passe Firme",
  "power shot": "Chute Potente",
  "precision header": "Cabeceio Preciso",
  "press proven": "Resistente à Pressão",
  "quick step": "Arrancada",
  rapid: "Velocista",
  relentless: "Incansável",
  "rush out": "Saída do Gol",
  "slide tackle": "Carrinho",
  technical: "Técnico",
  "tiki taka": "Tiki-Taka",
  "tiki-taka": "Tiki-Taka",
  trickster: "Driblador",
  "whipped pass": "Cruzamento Venenoso",
  // Rótulos legados de posição/estilo
  "ponta construtor": "Ponta Construtor",
  "atacante completo": "Atacante Completo",
  "camisa 10": "Camisa 10",
  "volante marcador": "Volante Marcador",
};

export function formatTacticalStylePt(style) {
  if (!style) return "Equilibrado";
  const key = String(style).trim().toLowerCase();
  return TACTICAL_STYLE_PT[key] || String(style).trim();
}

export function formatNationalityPt(nation) {
  if (!nation || nation === "--" || nation === "---") return nation || "--";
  const raw = String(nation).trim();
  const key = raw.toLowerCase();
  return NATIONALITY_PT[key] || raw;
}

export function formatPlaystylePt(style) {
  if (!style || style === "--" || style === "N/A") return style || "--";
  const raw = String(style).trim();
  const hasPlus = raw.endsWith("+");
  const base = hasPlus ? raw.slice(0, -1).trim() : raw;
  const translated = PLAYSTYLE_PT[base.toLowerCase()];
  if (!translated) return raw;
  return hasPlus ? `${translated}+` : translated;
}

export function formatPlayerPlaystylesPt(player, emptyFallback = "--") {
  if (!player) return emptyFallback;
  if (Array.isArray(player.playstyles) && player.playstyles.length > 0) {
    return player.playstyles.map((s) => formatPlaystylePt(s)).join(", ");
  }
  if (player.playstyle) {
    return formatPlaystylePt(player.playstyle);
  }
  return emptyFallback;
}

// Competições com nome masculino ("o Brasileirão", "o Campeonato Paulista").
// Todo o resto ("a Premier League", "a Copa do Brasil", "a Libertadores") é feminino.
const MASCULINE_COMPETITION_PREFIXES = ["brasileirão", "campeonato", "paulistão", "carioca", "gauchão", "mineiro", "torneio", "mundial", "estadual", "brasileiro"];

export function competitionArticle(name) {
  const first = String(name || "").trim().toLowerCase().split(/\s+/)[0] || "";
  return MASCULINE_COMPETITION_PREFIXES.includes(first) ? "o" : "a";
}

// "pelo Brasileirão" / "pela Premier League"
export function porCompeticao(name) {
  return `${competitionArticle(name) === "o" ? "pelo" : "pela"} ${name}`;
}

// "válido pelo Brasileirão" / "válida pela Copa" concordando com a partida/confronto
export function validoPorCompeticao(name, nounGender = "m") {
  const adj = nounGender === "f" ? "válida" : "válido";
  return `${adj} ${porCompeticao(name)}`;
}
