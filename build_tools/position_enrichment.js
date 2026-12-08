"use strict";

/**
 * Posições detalhadas para elencos que vêm da ESPN.
 *
 * A ESPN muitas vezes só diz "D", "M" ou "F". A TheSportsDB costuma dizer
 * "Left-Back", "Right Winger" etc., mas também erra ou é vaga ("Midfielder").
 * Aqui as duas fontes são combinadas de forma automática:
 *  - o setor (goleiro/defesa/meio/ataque) vem da ESPN, que reflete o elenco atual;
 *  - o detalhe e o lado vêm da TheSportsDB (posição, depois a descrição em inglês);
 *  - o que continuar sem lado é distribuído para equilibrar o elenco.
 * O pé preferido (strSide) da TheSportsDB substitui o sorteio quando existe.
 */

// Chave gratuita = "123". Com plano pago, defina o secret THESPORTSDB_KEY no repo.
const THESPORTSDB_KEY = (process.env.THESPORTSDB_KEY || "123").trim();
const THESPORTSDB_BASE = `https://www.thesportsdb.com/api/v1/json/${encodeURIComponent(THESPORTSDB_KEY)}`;

const normalize = (s) =>
  String(s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const SECTOR_OF = {
  GK: "GK",
  CB: "DEF",
  LB: "DEF",
  RB: "DEF",
  CDM: "MID",
  CM: "MID",
  CAM: "MID",
  LW: "FWD",
  RW: "FWD",
  ST: "FWD",
};

/**
 * Lê um texto de posição em inglês. Devolve { pos, sector, side, vague }.
 * pos é null quando o texto só dá o setor ("Defender", "Midfielder", "Winger").
 */
function parsePositionText(text) {
  const t = normalize(text).replace(/-/g, " ");
  if (!t) return null;
  const side = /\bleft\b/.test(t) ? "L" : /\bright\b/.test(t) ? "R" : null;

  if (/goal ?keeper|keeper/.test(t)) return { pos: "GK", sector: "GK", side: null, vague: false };
  if (/(centre|center|central) ?(back|defender)/.test(t)) return { pos: "CB", sector: "DEF", side: null, vague: false };
  if (/(full|wing)? ?back\b/.test(t) && side) {
    return { pos: side === "L" ? "LB" : "RB", sector: "DEF", side, vague: false };
  }
  if (/defensive midfield|holding midfield/.test(t)) return { pos: "CDM", sector: "MID", side: null, vague: false };
  if (/attacking midfield/.test(t)) return { pos: "CAM", sector: "MID", side: null, vague: false };
  if (/(central|centre|center) midfield/.test(t)) return { pos: "CM", sector: "MID", side: null, vague: false };
  if (/wing(er)?\b/.test(t) || (/midfield/.test(t) && side)) {
    if (side) return { pos: side === "L" ? "LW" : "RW", sector: "FWD", side, vague: false };
    return { pos: null, sector: "FWD", side: null, vague: true, wide: true };
  }
  if (/(centre|center) ?forward|striker|second striker/.test(t)) return { pos: "ST", sector: "FWD", side: null, vague: false };
  if (/defender|defence|defense/.test(t)) return { pos: null, sector: "DEF", side, vague: true };
  if (/midfield/.test(t)) return { pos: null, sector: "MID", side, vague: true };
  if (/forward|attack/.test(t)) return { pos: null, sector: "FWD", side, vague: true };
  return null;
}

/** Procura uma posição explícita na descrição ("plays as a left-back ..."). */
function parseDescriptionPosition(description) {
  const d = normalize(description).replace(/-/g, " ");
  if (!d) return null;
  const m = d.match(
    /\b(left|right) (back|full back|wing back|winger|wing|midfielder)\b|\b(centre|center|central) (back|defender|midfielder|forward)\b|\b(defensive|attacking) midfielder\b|\bstriker\b|\bgoalkeeper\b/,
  );
  return m ? parsePositionText(m[0]) : null;
}

/**
 * Combina ESPN e TheSportsDB para um jogador.
 * @param {{pos: string, detailed?: boolean}} espn  posição inferida da ESPN
 *        (detailed = a ESPN deu o nome completo da posição, não só "D/M/F")
 * @param {{strPosition?: string, strDescriptionEN?: string}|null} tsdb
 * @returns {{pos: string, needsSide?: string|null, source: string}}
 */
function resolvePosition(espn, tsdb) {
  const espnPos = espn?.pos || "CM";
  if (espn?.detailed || !tsdb) return { pos: espnPos, source: "espn" };

  const sector = SECTOR_OF[espnPos] || "MID";
  const fromPos = parsePositionText(tsdb.strPosition);
  const fromDesc = parseDescriptionPosition(tsdb.strDescriptionEN);
  const candidates = [fromPos, fromDesc].filter(Boolean);

  if (sector === "GK") return { pos: "GK", source: "espn" };

  // 1) Detalhe da TheSportsDB no mesmo setor da ESPN
  const exact = candidates.find((c) => c.pos && c.sector === sector);
  if (exact) return { pos: exact.pos, source: "thesportsdb" };

  // 2) Setor diferente, mas com lado (ex.: ESPN "defensor" + TSDB "Right Winger" = lateral-direito)
  const sided = candidates.find((c) => c.side);
  if (sided && sector === "DEF") return { pos: sided.side === "L" ? "LB" : "RB", source: "thesportsdb-lado" };
  if (sided && sector === "FWD") return { pos: sided.side === "L" ? "LW" : "RW", source: "thesportsdb-lado" };

  // 3) Atacante que a TSDB chama de meia ofensivo/ponta sem lado: é ponta, lado a definir
  if (sector === "FWD" && candidates.some((c) => c.wide || c.pos === "CAM" || c.sector === "MID")) {
    return { pos: espnPos === "ST" ? "LW" : espnPos, needsSide: "FWD", source: "thesportsdb-ponta" };
  }

  // 4) Meio-campista que a TSDB vê como ponta/atacante
  if (sector === "MID") {
    const fwd = candidates.find((c) => c.pos && c.sector === "FWD");
    if (fwd && (fwd.pos === "LW" || fwd.pos === "RW")) return { pos: fwd.pos, source: "thesportsdb" };
  }

  return { pos: espnPos, source: "espn" };
}

/**
 * Distribui pontas sem lado definido entre esquerda e direita para equilibrar o elenco.
 * entries: [{ pos, needsSide, foot }]; altera pos no lugar.
 */
function balanceSides(entries) {
  const count = (p) => entries.filter((e) => e.pos === p && !e.needsSide).length;
  for (const e of entries.filter((x) => x.needsSide === "FWD")) {
    const left = count("LW");
    const right = count("RW");
    if (left < right) e.pos = "LW";
    else if (right < left) e.pos = "RW";
    else e.pos = e.foot === "Left" ? "RW" : "LW"; // ponta invertido, como é comum hoje
    e.needsSide = null;
  }
  return entries;
}

function matchTsdbPlayer(fullName, tsdbPlayers) {
  if (!Array.isArray(tsdbPlayers) || tsdbPlayers.length === 0) return null;
  const n = normalize(fullName);
  const exact = tsdbPlayers.find((p) => normalize(p.strPlayer) === n);
  if (exact) return exact;
  const parts = n.split(" ");
  const last = parts[parts.length - 1];
  const sameLast = tsdbPlayers.filter((p) => {
    const tp = normalize(p.strPlayer).split(" ");
    return tp[tp.length - 1] === last;
  });
  if (sameLast.length === 1) return sameLast[0];
  if (parts.length === 1) {
    const single = tsdbPlayers.filter((p) => normalize(p.strPlayer).split(" ").includes(n));
    if (single.length === 1) return single[0];
  }
  return null;
}

/**
 * Busca o elenco de um clube na TheSportsDB (chave gratuita "3").
 * Devolve [] se não encontrar; nunca lança.
 */
async function fetchTsdbSquad(teamName, { fetchJson, country = "Brazil" } = {}) {
  try {
    const search = await fetchJson(
      `${THESPORTSDB_BASE}/searchteams.php?t=${encodeURIComponent(teamName)}`,
    );
    const teams = (search?.teams || []).filter((t) => t?.strSport === "Soccer");
    const team =
      teams.find((t) => normalize(t.strCountry) === normalize(country)) || teams[0];
    if (!team?.idTeam) return [];
    const players = await fetchJson(
      `${THESPORTSDB_BASE}/lookup_all_players.php?id=${encodeURIComponent(team.idTeam)}`,
    );
    return Array.isArray(players?.player) ? players.player : [];
  } catch {
    return [];
  }
}

module.exports = {
  THESPORTSDB_BASE,
  parsePositionText,
  parseDescriptionPosition,
  resolvePosition,
  balanceSides,
  matchTsdbPlayer,
  fetchTsdbSquad,
};
