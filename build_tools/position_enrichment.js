"use strict";

/**
 * Posições detalhadas para elencos que vêm da ESPN.
 *
 * A ESPN muitas vezes só diz "D", "M" ou "F". O FotMob (página do elenco,
 * campo positionIdsDesc) traz "LB", "CAM,ST" etc. para a maioria dos jogadores.
 * Aqui as duas fontes são combinadas de forma automática:
 *  - o setor (goleiro/defesa/meio/ataque) vem da ESPN, que reflete o elenco atual;
 *  - o detalhe e o lado vêm do FotMob (posições em ordem, a principal primeiro);
 *  - o que continuar sem lado é distribuído para equilibrar o elenco.
 * O pé preferido (strSide) da TheSportsDB substitui o sorteio quando existe.
 */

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
const POSITION_CODES = {
  GK: "GK",
  CB: "CB",
  LB: "LB",
  LWB: "LB",
  RB: "RB",
  RWB: "RB",
  CDM: "CDM",
  DM: "CDM",
  CM: "CM",
  CAM: "CAM",
  AM: "CAM",
  LM: "LW",
  RM: "RW",
  LW: "LW",
  RW: "RW",
  ST: "ST",
  CF: "ST",
};

function parsePositionText(text) {
  const code = POSITION_CODES[String(text || "").trim().toUpperCase()];
  if (code) {
    const side = ["LB", "LW"].includes(code) ? "L" : ["RB", "RW"].includes(code) ? "R" : null;
    return { pos: code, sector: SECTOR_OF[code], side, vague: false };
  }
  const t = normalize(text).replace(/-/g, " ");
  if (!t) return null;
  const side = /\bleft\b/.test(t) ? "L" : /\bright\b/.test(t) ? "R" : null;

  if (/goal ?keeper|keeper/.test(t)) return { pos: "GK", sector: "GK", side: null, vague: false };
  if (/(centre|center|central) ?(back|defender)/.test(t)) return { pos: "CB", sector: "DEF", side: null, vague: false };
  if (/(full|wing)? ?back\b/.test(t) && side) {
    return { pos: side === "L" ? "LB" : "RB", sector: "DEF", side, vague: false };
  }
  if (/(full|wing) ?back\b/.test(t)) return { pos: null, sector: "DEF", side: null, vague: true, fullback: true };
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
  if (!tsdb) return { pos: espnPos, source: "espn" };

  const sector = SECTOR_OF[espnPos] || "MID";
  const texts = Array.isArray(tsdb.positions) && tsdb.positions.length ? tsdb.positions : [tsdb.strPosition];
  const fromPos = texts.map(parsePositionText);
  const fromDesc = parseDescriptionPosition(tsdb.strDescriptionEN);
  const candidates = [...fromPos, fromDesc].filter(Boolean);

  if (sector === "GK") return { pos: "GK", source: "espn" };

  // 0) A fonte confirma a posição da ESPN
  if (candidates.some((c) => c.pos === espnPos)) return { pos: espnPos, source: "espn" };

  // 1) Detalhe da fonte no mesmo setor da ESPN (a principal vem primeiro)
  const exact = candidates.find((c) => c.pos && c.sector === sector);
  if (exact) return { pos: exact.pos, source: "thesportsdb" };

  // ESPN já deu a posição completa e a fonte não tem nada do mesmo setor: mantém
  if (espn?.detailed) return { pos: espnPos, source: "espn" };

  // 2) Setor diferente, mas com lado (ex.: ESPN "defensor" + TSDB "Right Winger" = lateral-direito)
  const sided = candidates.find((c) => c.side);
  if (sided && sector === "DEF") return { pos: sided.side === "L" ? "LB" : "RB", source: "thesportsdb-lado" };
  if (sided && sector === "FWD") return { pos: sided.side === "L" ? "LW" : "RW", source: "thesportsdb-lado" };

  // 2b) Defensor que a fonte chama de lateral sem lado: lateral, lado a definir
  if (sector === "DEF" && candidates.some((c) => c.fullback)) {
    return { pos: espnPos === "LB" || espnPos === "RB" ? espnPos : "RB", needsSide: "DEF", source: "lateral" };
  }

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
  for (const e of entries.filter((x) => x.needsSide === "DEF")) {
    const left = count("LB");
    const right = count("RB");
    if (left < right) e.pos = "LB";
    else if (right < left) e.pos = "RB";
    else e.pos = e.foot === "Left" ? "LB" : "RB";
    e.needsSide = null;
  }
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
  // "Léo" x "Léo Jardim", "Robert" x "Robert Renan": um nome contém o outro
  const subset = tsdbPlayers.filter((p) => {
    const tp = normalize(p.strPlayer).split(" ");
    const [a, b] = tp.length <= parts.length ? [tp, parts] : [parts, tp];
    return a.length > 0 && a.every((w) => b.includes(w));
  });
  if (subset.length === 1) return subset[0];
  if (parts.length === 1) {
    const single = tsdbPlayers.filter((p) => normalize(p.strPlayer).split(" ").includes(n));
    if (single.length === 1) return single[0];
  }
  return null;
}

// ---------------------------------------------------------------------------
// Cobertura de lados: todo elenco precisa de alguém que jogue de LB, RB, LW e RW.
// Dado da fonte vem antes (posições secundárias do FotMob); só o que faltar é
// coberto com o jogador mais natural do setor vizinho, usando o pé para o lado.
// A posição principal nunca muda: a função que falta entra como secundária.

const WIDE_ROLES = ["LB", "RB", "LW", "RW"];

// Para cada função: faixas de candidatos, da mais natural para a menos.
// foot = pé que combina com o lado (null = qualquer).
const COVER_TIERS = {
  LB: [
    { from: ["RB"], foot: "Left" },
    { from: ["CB"], foot: "Left" },
    { from: ["LW"], foot: null },
    { from: ["RB"], foot: null },
    { from: ["CB", "CDM"], foot: null },
  ],
  RB: [
    { from: ["LB"], foot: "Right" },
    { from: ["CB"], foot: "Right" },
    { from: ["RW"], foot: null },
    { from: ["LB"], foot: null },
    { from: ["CB", "CDM"], foot: null },
  ],
  LW: [
    { from: ["RW"], foot: null },
    { from: ["ST", "CAM"], foot: "Left" },
    { from: ["ST", "CAM"], foot: null },
    { from: ["CM", "LB"], foot: null },
  ],
  RW: [
    { from: ["LW"], foot: null },
    { from: ["ST", "CAM"], foot: "Right" },
    { from: ["ST", "CAM"], foot: null },
    { from: ["CM", "RB"], foot: null },
  ],
};

/**
 * entries: [{ pos, alt: string[], foot, ovr?, name? }]. Acrescenta em alt a função que
 * faltar. Devolve [{ role, name, from }] com o que foi coberto.
 */
function ensureWideCoverage(entries) {
  const covers = (role) => entries.some((e) => e.pos === role || (e.alt || []).includes(role));
  const used = new Set();
  const added = [];
  for (const role of WIDE_ROLES) {
    if (covers(role)) continue;
    let pick = null;
    for (const tier of COVER_TIERS[role]) {
      const pool = entries
        .filter((e) => !used.has(e) && tier.from.includes(e.pos))
        .filter((e) => !tier.foot || e.foot === tier.foot || e.foot === "Both")
        .sort((a, b) => (b.ovr || 0) - (a.ovr || 0) || String(a.name).localeCompare(String(b.name)));
      if (pool.length) {
        pick = pool[0];
        break;
      }
    }
    if (!pick) continue;
    pick.alt = [...(pick.alt || []).filter((a) => a !== role), role];
    used.add(pick);
    added.push({ role, name: pick.name, from: pick.pos });
  }
  return added;
}

// ---------------------------------------------------------------------------
// FotMob (gratuito, sem API oficial): busca o id do clube e lê a página do elenco.
const FOTMOB_BASE = "https://www.fotmob.com";
// Competições brasileiras no FotMob. A busca mostra a liga em andamento (às vezes o estadual),
// então vale qualquer uma delas. Serve para não pegar homônimos de fora (Athletic Club, Sporting).
const FOTMOB_LEAGUE_PATTERN =
  /s[eé]rie [a-d]\b|brasileir|paulista|goiano|mineiro|carioca|ga[uú]cho|paranaense|catarinense|baiano|pernambucano|cearense|alagoano|potiguar|paraense|capixaba|sergipano|maranhense|piauiense|amazonense|mato-grossense|copa do (brasil|nordeste)/i;
// Gentílico do estado no nome do clube ("América Mineiro" = "América-MG")
const STATE_DEMONYMS = { mineiro: "MG", goianiense: "GO", paranaense: "PR", paulista: "SP", carioca: "RJ", baiano: "BA", catarinense: "SC" };

const slugify = (s) => normalize(s).replace(/ /g, "-") || "team";

/** Termos de busca: o nome da ESPN e a variante sem hífen. */
function fotmobSearchTerms(teamName) {
  const name = String(teamName || "").trim();
  const terms = [name];
  // "Botafogo-SP" -> "Botafogo SP" (nunca só "Botafogo", que é outro clube)
  const spaced = name.replace(/-/g, " ").trim();
  if (spaced !== name) terms.push(spaced);
  const words = spaced.split(/\s+/);
  const last = normalize(words[words.length - 1]);
  if (words.length > 1 && STATE_DEMONYMS[last]) terms.push(`${words.slice(0, -1).join(" ")}-${STATE_DEMONYMS[last]}`);
  const demonym = Object.keys(STATE_DEMONYMS).find((k) => STATE_DEMONYMS[k] === words[words.length - 1].toUpperCase());
  if (words.length > 1 && demonym) terms.push(`${words.slice(0, -1).join(" ")} ${demonym[0].toUpperCase()}${demonym.slice(1)}`);
  if (/^red bull /i.test(spaced)) terms.push(spaced.replace(/^red bull /i, ""));
  return [...new Set(terms)];
}

function pickFotmobTeam(searchResult, teamName) {
  const sugg = (Array.isArray(searchResult) ? searchResult : [searchResult])
    .flatMap((g) => g?.suggestions || [])
    .filter((x) => x?.type === "team" && x.id);
  const br = sugg.filter((x) => FOTMOB_LEAGUE_PATTERN.test(String(x.leagueName || "")));
  const names = fotmobSearchTerms(teamName).map(normalize);
  const exact = br.find((x) => names.includes(normalize(x.name)));
  if (exact) return exact;
  // Sem nome idêntico: o nome do FotMob precisa ter todas as palavras de um dos termos
  // ("Bragantino" -> "RB Bragantino"); o contrário não vale ("Botafogo SP" não vira "Botafogo").
  const hasAll = (cand, term) => term.split(" ").every((w) => cand.split(" ").includes(w));
  return br.find((x) => names.some((n) => hasAll(normalize(x.name), n))) || null;
}

/** Acha os jogadores do elenco no JSON da página (__NEXT_DATA__). */
function parseFotmobSquadHtml(html) {
  const m = String(html || "").match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return [];
  let data;
  try {
    data = JSON.parse(m[1]);
  } catch {
    return [];
  }
  const out = new Map();
  const walk = (o) => {
    if (!o || typeof o !== "object") return;
    if (Array.isArray(o)) return o.forEach(walk);
    if (o.name && o.id != null && ("positionIdsDesc" in o || "positionIds" in o || "positionId" in o) && !/coach/i.test(o.role?.key || "")) {
      const prev = out.get(o.id);
      if (!prev || (!prev.positions.length && o.positionIdsDesc)) {
        const positions = String(o.positionIdsDesc || "")
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean);
        out.set(o.id, { strPlayer: o.name, strPosition: positions[0] || "", positions, shirtNumber: o.shirtNumber ?? null, strSide: null });
      }
    }
    Object.values(o).forEach(walk);
  };
  walk(data);
  return [...out.values()];
}

/**
 * Busca o elenco de um clube brasileiro no FotMob. Devolve [] se não encontrar; nunca lança.
 * fetchJson/fetchText devolvem null em erro.
 */
async function fetchFotmobSquad(teamName, { fetchJson, fetchText } = {}) {
  try {
    let team = null;
    const seen = [];
    for (const term of fotmobSearchTerms(teamName)) {
      const res = await fetchJson(`${FOTMOB_BASE}/api/data/search/suggest?term=${encodeURIComponent(term)}&lang=en`);
      if (res === null) seen.push(`${term}: sem resposta`);
      for (const g of Array.isArray(res) ? res : [res]) {
        for (const x of g?.suggestions || []) if (x?.type === "team") seen.push(`${x.name} (${x.leagueName || "?"})`);
      }
      team = pickFotmobTeam(res, teamName);
      if (team) break;
    }
    if (!team) {
      const empty = [];
      empty.fotmobCandidates = seen.slice(0, 6);
      return empty;
    }
    const html = await fetchText(`${FOTMOB_BASE}/teams/${encodeURIComponent(team.id)}/squad/${slugify(team.name)}`);
    const squad = parseFotmobSquadHtml(html);
    squad.fotmobTeam = team.name;
    return squad;
  } catch {
    return [];
  }
}

module.exports = {
  WIDE_ROLES,
  ensureWideCoverage,
  fotmobSearchTerms,
  pickFotmobTeam,
  parseFotmobSquadHtml,
  fetchFotmobSquad,
  parsePositionText,
  parseDescriptionPosition,
  resolvePosition,
  balanceSides,
  matchTsdbPlayer,
};
