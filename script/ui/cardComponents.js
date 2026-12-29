import {
  getRatingColor,
  getMatchNoteColor,
  getFormHTML,
  getMatchStatusHTML,
  uiIcon,
} from "./uiGraphics.js";
import { escapeHtml } from "../core/appUtils.js";

/**
 * Cor unificada de barra de estamina/energia em todas as telas do jogo.
 */
export function getStaminaColor(fit) {
  const val = Number(fit ?? 100);
  if (val > 70) return "var(--accent)";
  if (val > 40) return "var(--warning)";
  return "var(--danger)";
}

/**
 * Pill padronizada de posição tática.
 */
export function renderPosPill(pos, muted = false) {
  return `<span class="pc-pos${muted ? " pc-pos-muted" : ""}">${escapeHtml(pos || "?")}</span>`;
}

// Rótulos curtos (3 letras) dos atributos, na ordem de desempate.
const ATTR_SHORT = { vel: "Vel", fin: "Fin", pas: "Pas", dri: "Dri", def: "Def", fis: "Fís", sta: "Fôl", alc: "Alc", seg: "Seg", esp: "Esp", ref: "Ref", pos: "Pos" };

/**
 * Os n atributos mais fortes do jogador, ex.: [{ key: "fin", label: "Fin", val: 85 }].
 */
export function topAttributes(p, n = 2) {
  const stats = p?.stats || {};
  return Object.keys(ATTR_SHORT)
    .filter((key) => stats[key] !== null && stats[key] !== "" && Number.isFinite(Number(stats[key])))
    .map((key) => ({ key, label: ATTR_SHORT[key], val: Math.round(Number(stats[key])) }))
    .sort((a, b) => b.val - a.val)
    .slice(0, n);
}

/**
 * Estado vazio padrão (ícone + título + dica), usado no Mercado.
 */
export function renderEmptyState(icon, title, hint = "") {
  return `<div class="empty-state" role="status">
    <i data-lucide="${icon}" class="empty-state-icon" aria-hidden="true"></i>
    <p class="empty-state-title">${title}</p>
    ${hint ? `<small class="empty-state-hint">${hint}</small>` : ""}
  </div>`;
}

/**
 * OVR exibido: sempre inteiro (formato único do jogo). Notas de partida
 * continuam com uma casa decimal (renderMatchNoteBadge).
 */
export function formatOvr(ovr) {
  return String(Math.round(Number(ovr) || 0));
}

// Ordem de exibição por posição (rodada 2, C4): de trás para a frente, goleiro
// primeiro e CA por último. Não confundir com ALL_POSITIONS (appCore), que
// entra em sorteio e não pode mudar de ordem.
export const DISPLAY_POSITION_ORDER = [
  "GOL", "LD", "ZD", "ZAG", "ZE", "LE", "VOL", "MC", "MD", "ME", "MEI", "PD", "PE", "SA", "CA",
];

export function displayPositionIndex(pos) {
  const i = DISPLAY_POSITION_ORDER.indexOf(pos === "GL" ? "GOL" : pos);
  return i === -1 ? DISPLAY_POSITION_ORDER.length : i;
}

/** Cópia ordenada só para exibir: o motor percorre os titulares pela ordem do array. */
export function sortByDisplayPosition(list, posOf = (p) => p?.aptitude?.[0]) {
  return [...(list || [])].sort((a, b) => displayPositionIndex(posOf(a)) - displayPositionIndex(posOf(b)));
}

/**
 * Badge sólido padronizado de OVR (qualidade do atleta: 40-99).
 * O 2º parâmetro (casas decimais) ficou só por compatibilidade: o OVR é inteiro.
 */
export function renderOvrBadge(ovr, _decimals = 0, extraClass = "") {
  const val = Number(ovr) || 0;
  const color = getRatingColor(val);
  const cls = extraClass ? `pc-ovr ${extraClass}` : "pc-ovr";
  return `<span class="${cls}" style="background: ${color};" title="OVR: ${formatOvr(val)}">${formatOvr(val)}</span>`;
}

/**
 * Badge sólido padronizado de Nota de Desempenho em partida (0.0-10.0).
 */
export function renderMatchNoteBadge(note, extraClass = "") {
  const val = Number(note) || 6.0;
  const color = getMatchNoteColor(val);
  const cls = extraClass ? `pc-ovr pc-note ${extraClass}` : "pc-ovr pc-note";
  return `<span class="${cls}" style="background: ${color};" title="Nota na Partida: ${val.toFixed(1).replace(".", ",")}">${val.toFixed(1).replace(".", ",")}</span>`;
}

/**
 * Barra padronizada de energia com cor coerente (>70% verde, >40% amarelo, <=40% vermelho).
 */
export function renderStaminaBar(fit = 100, showPct = false) {
  const val = Math.max(0, Math.min(100, Math.floor(Number(fit ?? 100))));
  const color = getStaminaColor(val);
  const bar = `<div class="pc-stamina" title="Energia: ${val}%"><div class="pc-stamina-fill" style="width: ${val}%; background: ${color};"></div></div>`;
  if (!showPct) return bar;
  return `<div class="pc-stamina-wrap">${bar}<span class="pc-stamina-pct" style="color: ${color};">${val}%</span></div>`;
}

/**
 * Faixa estática de status do jogador (cartão/lesão, capitão e seta de forma).
 */
export function renderStatusBadges(
  player,
  { showForm = false, showCaptain = true, showMatchStatus = true } = {},
) {
  if (!player) return "";
  const parts = [];
  if (showForm) {
    const formHtml = getFormHTML(player.form);
    if (formHtml) parts.push(`<span class="pc-form">${formHtml}</span>`);
  }
  if (showMatchStatus) {
    const mHtml = getMatchStatusHTML(player.matchStatus);
    if (mHtml) parts.push(mHtml);
  }
  if (showCaptain && player.captain) {
    parts.push(`<span class="pc-captain" title="Capitão">C</span>`);
  }
  if (parts.length === 0) return "";
  return `<span class="pc-badges">${parts.join("")}</span>`;
}

/* ==========================================================================
   Componentes de jogador da fundação (estrutura das 11 telas, fatia 0).
   Linha (raiz Brasfoot) e Card (eFootball), reaproveitados em todas as telas.
   Só apresentação: leem o jogador e não mudam nada nele.
   ========================================================================== */

const CARD_ATTRS = [
  { key: "vel", fallback: "pac", label: "VEL" },
  { key: "fin", fallback: "sho", label: "FIN" },
  { key: "pas", fallback: "pas", label: "PAS" },
  { key: "dri", fallback: "dri", label: "DRI" },
  { key: "def", fallback: "def", label: "DEF" },
  { key: "fis", fallback: "phy", label: "FÍS" },
];
const CARD_ATTRS_GK = [
  { key: "alc", fallback: "div", label: "ALC" },
  { key: "seg", fallback: "han", label: "SEG" },
  { key: "esp", fallback: "kic", label: "ESP" },
  { key: "ref", fallback: "ref", label: "REF" },
  { key: "vel", fallback: "spd", label: "VEL" },
  { key: "pos", fallback: "pos", label: "POS" },
];

function playerPos(p) {
  return (Array.isArray(p?.aptitude) && p.aptitude[0]) || p?.pos || "?";
}

function playerOvr(p) {
  return formatOvr(p?.ovr ?? p?.rating);
}

/** Os seis atributos do card, na ordem fixa, com os dois mais fortes marcados. */
export function cardAttributes(p) {
  const stats = p?.stats || {};
  const isGK = playerPos(p) === "GL" || playerPos(p) === "GOL";
  const list = (isGK ? CARD_ATTRS_GK : CARD_ATTRS)
    .map((a) => ({ label: a.label, val: Number(stats[a.key] ?? stats[a.fallback]) }))
    .filter((a) => Number.isFinite(a.val))
    .map((a) => ({ ...a, val: Math.round(a.val), strong: false }));
  [...list].sort((a, b) => b.val - a.val).slice(0, 2).forEach((a) => { a.strong = true; });
  return list;
}

function energyHtml(p) {
  const val = Math.max(0, Math.min(100, Math.floor(Number(p?.fitness ?? 100))));
  const low = val <= 40;
  return `<span class="pr-energy${low ? " is-low" : ""}" title="Energia: ${val}%">
    <span class="pr-energy-bar"><span class="pr-energy-fill" style="width:${val}%"></span></span>
    <span class="pr-energy-pct">${val}%</span>${getFormHTML(p?.form)}
  </span>`;
}

/** Linha: posição, nome com bandeira e C, OVR, energia com seta de forma e dois fortes. */
export function renderPlayerRow(p, { flagHtml = "", extraClass = "" } = {}) {
  if (!p) return "";
  const strong = topAttributes(p, 2)
    .map((a) => `<span class="pr-attr">${escapeHtml(a.label.toUpperCase())} <b>${a.val}</b></span>`)
    .join("");
  return `<div class="player-row${extraClass ? ` ${escapeHtml(extraClass)}` : ""}">
    <span class="pr-pos">${escapeHtml(playerPos(p))}</span>
    <span class="pr-name"><span class="pr-name-text">${escapeHtml(p.name || "--")}</span>${flagHtml}${p.captain ? '<span class="pr-captain" title="Capitão">C</span>' : ""}</span>
    <span class="pr-ovr">${renderOvrBadge(playerOvr(p))}</span>
    ${energyHtml(p)}
    <span class="pr-strong">${strong}</span>
  </div>`;
}

/** Card: OVR grande, posição, nome, idade e seis atributos em 3x2 (dois fortes em verde). */
export function renderPlayerCard(p, { flagHtml = "", extraClass = "" } = {}) {
  if (!p) return "";
  const attrs = cardAttributes(p)
    .map((a) => `<div class="pcard-attr${a.strong ? " is-strong" : ""}"><span>${a.label}</span><b>${a.val}</b></div>`)
    .join("");
  const age = Number.isFinite(Number(p.age)) ? `${Math.round(Number(p.age))} anos` : "";
  return `<div class="pcard${extraClass ? ` ${escapeHtml(extraClass)}` : ""}">
    <div class="pcard-head">
      <span class="pcard-ovr" style="color: ${getRatingColor(playerOvr(p))};">${playerOvr(p)}</span>
      <div class="pcard-id">
        <span class="pcard-name">${escapeHtml(p.name || "--")}</span>
        <span class="pcard-meta">${escapeHtml(playerPos(p))}${age ? ` · ${age}` : ""}${flagHtml}</span>
      </div>
    </div>
    <div class="pcard-attrs">${attrs}</div>
  </div>`;
}

/* ==========================================================================
   Habilidades específicas (além dos 6 atributos macro): diferenciam atletas
   da mesma posição no Elenco, Ficha, Mercado, Ligas e Seleções.
   100% determinístico (hash FNV-1a puro — nunca toca em matchRng/careerRNG).
   ========================================================================== */

export const SPECIFIC_SKILL_META = {
  acceleration: { label: "Arrancada", group: "pace" },
  sprintSpeed: { label: "Velocidade", group: "pace" },
  finishing: { label: "Finalização", group: "shoot" },
  positioning: { label: "Posicionamento", group: "pos" },
  longShots: { label: "Chute de Longe", group: "long" },
  shotPower: { label: "Força do Chute", group: "power" },
  headingAccuracy: { label: "Cabeceio", group: "air" },
  penalties: { label: "Pênaltis", group: "set" },
  vision: { label: "Visão de Jogo", group: "crea" },
  crossing: { label: "Cruzamento", group: "cross" },
  shortPassing: { label: "Passe Curto", group: "pass" },
  longPassing: { label: "Bola Longa", group: "longpass" },
  freeKickAccuracy: { label: "Bola Parada", group: "set" },
  curve: { label: "Curva", group: "curve" },
  dribbling: { label: "Drible", group: "dri" },
  ballControl: { label: "Controle de Bola", group: "ctrl" },
  agility: { label: "Agilidade", group: "agi" },
  composure: { label: "Frieza", group: "comp" },
  interceptions: { label: "Interceptação", group: "int" },
  defAwareness: { label: "Marcação", group: "mark" },
  standingTackle: { label: "Desarme", group: "tackle" },
  slidingTackle: { label: "Carrinho", group: "tackle" },
  strength: { label: "Força Física", group: "str" },
  jumping: { label: "Impulsão", group: "air" },
  stamina: { label: "Fôlego", group: "sta" },
  aggression: { label: "Agressividade", group: "agg" },
  pivot: { label: "Pivô", group: "pivot" },
  // Goleiro
  gkReflexes: { label: "Reflexos", group: "gkref" },
  gkDiving: { label: "Alcance", group: "gkdiv" },
  gkPositioning: { label: "Posicionamento", group: "gkpos" },
  gkHandling: { label: "Segurança", group: "gkhan" },
  gkKicking: { label: "Reposição Longa", group: "gkkic" },
  gkReactions: { label: "Reação", group: "gkrea" },
};

const POS_SKILL_WEIGHTS = {
  ATT: {
    finishing: 1.08, positioning: 1.06, sprintSpeed: 1.04, acceleration: 1.04,
    dribbling: 1.05, ballControl: 1.03, headingAccuracy: 1.06, strength: 1.03,
    longShots: 1.04, shotPower: 1.03, composure: 1.02, pivot: 1.08,
    crossing: 0.92, standingTackle: 0.7, interceptions: 0.7, slidingTackle: 0.65,
    defAwareness: 0.7,
  },
  WING: {
    acceleration: 1.07, sprintSpeed: 1.07, dribbling: 1.08, crossing: 1.07,
    agility: 1.04, ballControl: 1.04, finishing: 1.03, curve: 1.02,
    longShots: 1.0, positioning: 1.0, standingTackle: 0.7, interceptions: 0.7,
  },
  MID: {
    vision: 1.08, shortPassing: 1.07, longPassing: 1.08, ballControl: 1.05,
    dribbling: 1.04, longShots: 1.04, composure: 1.04, stamina: 1.02,
    interceptions: 1.0, standingTackle: 0.98, curve: 1.0,
  },
  DM: {
    standingTackle: 1.09, interceptions: 1.09, defAwareness: 1.07, longPassing: 1.05,
    strength: 1.05, aggression: 1.03, stamina: 1.04, shortPassing: 1.02,
    slidingTackle: 1.0, composure: 1.0,
  },
  FB: {
    crossing: 1.09, sprintSpeed: 1.06, acceleration: 1.06, stamina: 1.05,
    standingTackle: 1.05, interceptions: 1.04, dribbling: 1.02, defAwareness: 1.02,
    slidingTackle: 1.0,
  },
  CB: {
    standingTackle: 1.09, interceptions: 1.09, defAwareness: 1.08, headingAccuracy: 1.07,
    strength: 1.07, jumping: 1.04, longPassing: 1.03, slidingTackle: 1.0,
    aggression: 1.0,
  },
};

function posBucketForSkills(pos) {
  if (pos === "GOL" || pos === "GL") return "GK";
  if (["CA", "SA"].includes(pos)) return "ATT";
  if (["PE", "PD", "ME", "MD"].includes(pos)) return "WING";
  if (["VOL"].includes(pos)) return "DM";
  if (["LE", "LD"].includes(pos)) return "FB";
  if (["ZE", "ZD", "ZAG"].includes(pos)) return "CB";
  return "MID";
}

function fnv1aHash(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

const clampSkill = (v) => Math.max(25, Math.min(99, Math.round(Number(v) || 50)));

function isUniformDetailedTemplate(det) {
  if (!det || typeof det !== "object") return true;
  const keys = Object.keys(det);
  if (keys.length < 10) return true;
  // Assinatura exata do template fixo gerado pela API nativa em squadSync.js
  if (
    det.shortPassing - det.longPassing === 3 &&
    det.standingTackle - det.slidingTackle === 3 &&
    det.defAwareness - det.standingTackle === -1
  ) {
    return true;
  }
  const vals = keys.map((k) => Number(det[k])).filter((n) => Number.isFinite(n));
  if (vals.length < 6) return true;
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  return max - min <= 2;
}

const ARCHETYPE_BOOSTS = {
  ATT: [
    { name: "Velocidade e Drible", boosts: { acceleration: 7, sprintSpeed: 6, dribbling: 6, agility: 5, headingAccuracy: -6, strength: -5 } },
    { name: "Velocidade e Finalização", boosts: { sprintSpeed: 7, acceleration: 6, finishing: 6, positioning: 5, headingAccuracy: -5, longPassing: -4 } },
    { name: "Força e Cabeceio", boosts: { strength: 8, headingAccuracy: 9, jumping: 7, shotPower: 5, agility: -6, acceleration: -5 } },
    { name: "Finalização e Posicionamento", boosts: { finishing: 8, positioning: 8, composure: 6, reactions: 5, sprintSpeed: -4, strength: -3 } },
    { name: "Pivô e Perna Ruim", boosts: { strength: 7, ballControl: 7, shortPassing: 5, composure: 5, sprintSpeed: -5, longShots: -3 }, wf: 4 },
    { name: "Chute de Longe", boosts: { longShots: 9, shotPower: 8, curve: 6, finishing: 4, headingAccuracy: -6, standingTackle: -4 } },
  ],
  WING: [
    { name: "Velocidade e Drible", boosts: { acceleration: 7, sprintSpeed: 6, dribbling: 7, agility: 6, headingAccuracy: -6, strength: -5 } },
    { name: "Cruzamento e Velocidade", boosts: { crossing: 9, sprintSpeed: 6, curve: 6, stamina: 5, longShots: -4, strength: -4 } },
    { name: "Ponta Finalizador", boosts: { finishing: 7, positioning: 6, longShots: 5, ballControl: 4, crossing: -5, standingTackle: -3 }, wf: 4 },
    { name: "Drible e Criatividade", boosts: { dribbling: 8, ballControl: 6, vision: 6, agility: 5, sprintSpeed: -3, strength: -5 } },
  ],
  MID: [
    { name: "Armação e Visão", boosts: { vision: 8, shortPassing: 7, ballControl: 5, composure: 5, strength: -5, slidingTackle: -5 } },
    { name: "Bola Longa e Passe", boosts: { longPassing: 9, vision: 6, curve: 6, shortPassing: 4, acceleration: -5, agility: -4 } },
    { name: "Chute de Longe", boosts: { longShots: 9, shotPower: 8, finishing: 5, curve: 4, standingTackle: -5, interceptions: -4 } },
    { name: "Box-to-Box", boosts: { stamina: 8, standingTackle: 6, interceptions: 5, shortPassing: 4, curve: -4, freeKickAccuracy: -4 } },
  ],
  DM: [
    { name: "Desarme e Interceptação", boosts: { standingTackle: 8, interceptions: 8, defAwareness: 6, slidingTackle: 5, finishing: -6, crossing: -5 } },
    { name: "Construtor e Bola Longa", boosts: { longPassing: 9, shortPassing: 6, vision: 6, composure: 5, aggression: -5, slidingTackle: -5 } },
    { name: "Força e Combate", boosts: { strength: 8, aggression: 8, stamina: 6, standingTackle: 5, curve: -6, vision: -4 } },
  ],
  FB: [
    { name: "Lateral Cruzador", boosts: { crossing: 9, curve: 6, stamina: 5, shortPassing: 4, strength: -4, headingAccuracy: -5 } },
    { name: "Velocidade e Drible", boosts: { acceleration: 7, sprintSpeed: 7, dribbling: 6, agility: 5, headingAccuracy: -6, strength: -5 } },
    { name: "Lateral Marcador", boosts: { standingTackle: 8, interceptions: 7, defAwareness: 6, strength: 5, crossing: -5, dribbling: -5 } },
  ],
  CB: [
    { name: "Desarme e Interceptação", boosts: { standingTackle: 8, interceptions: 8, defAwareness: 6, slidingTackle: 5, longPassing: -4, agility: -4 } },
    { name: "Força e Cabeceio", boosts: { headingAccuracy: 9, strength: 8, jumping: 7, aggression: 5, sprintSpeed: -4, shortPassing: -4 } },
    { name: "Zagueiro Construtor", boosts: { longPassing: 9, shortPassing: 7, composure: 6, ballControl: 5, aggression: -5, slidingTackle: -4 } },
  ],
};

function applyPlaystyleNudges(skills, playstyles) {
  const list = (Array.isArray(playstyles) ? playstyles : []).map((s) =>
    String(s || "").toLowerCase().replace(/\+$/, "").trim(),
  );
  const bump = (key, amt) => {
    if (skills[key] !== undefined) skills[key] = clampSkill(skills[key] + amt);
  };
  for (const ps of list) {
    if (ps.includes("precision header") || ps.includes("aerial") || ps.includes("power header")) {
      bump("headingAccuracy", 5); bump("jumping", 4);
    } else if (ps.includes("quick step") || ps.includes("rapid")) {
      bump("acceleration", 4); bump("sprintSpeed", 4);
    } else if (ps.includes("trickster") || ps.includes("technical") || ps.includes("first touch")) {
      bump("dribbling", 4); bump("ballControl", 4); bump("agility", 3);
    } else if (ps.includes("finesse") || ps.includes("low driven")) {
      bump("finishing", 4); bump("curve", 3); bump("composure", 3);
    } else if (ps.includes("power shot")) {
      bump("shotPower", 5); bump("longShots", 5);
    } else if (ps.includes("whipped pass")) {
      bump("crossing", 6); bump("curve", 4);
    } else if (ps.includes("long ball pass") || ps.includes("pinged pass")) {
      bump("longPassing", 6); bump("vision", 3);
    } else if (ps.includes("incisive pass") || ps.includes("tiki taka")) {
      bump("shortPassing", 5); bump("vision", 4);
    } else if (ps.includes("intercept") || ps.includes("anticipate")) {
      bump("interceptions", 5); bump("standingTackle", 3); bump("defAwareness", 3);
    } else if (ps.includes("block") || ps.includes("jockey")) {
      bump("defAwareness", 5); bump("standingTackle", 4);
    } else if (ps.includes("slide tackle")) {
      bump("slidingTackle", 6);
    } else if (ps.includes("bruiser") || ps.includes("enforcer")) {
      bump("strength", 5); bump("aggression", 4);
    } else if (ps.includes("relentless")) {
      bump("stamina", 6);
    } else if (ps.includes("dead ball")) {
      bump("freeKickAccuracy", 7); bump("curve", 4); bump("penalties", 4);
    }
  }
}

/**
 * Resolve todas as habilidades específicas (0..99), Perna Ruim (1..5), Fintas (1..5)
 * e um indicador booleano se vieram da base real ou foram diferenciadas por perfil.
 */
export function resolvePlayerDetailedSkills(player) {
  const pos = playerPos(player);
  const bucket = posBucketForSkills(pos);
  const stats = player?.stats || {};
  const ovr = Math.round(Number(player?.ovr ?? player?.rating) || 70);
  const det = player?.detailedStats || null;
  const h = fnv1aHash(`${player?.name || "jogador"}|${pos}`);

  if (bucket === "GK") {
    const gkRef = clampSkill(stats.ref ?? ovr);
    const gkDiv = clampSkill(stats.alc ?? ovr);
    const gkHan = clampSkill(stats.seg ?? ovr);
    const gkPos = clampSkill(stats.pos ?? ovr);
    const gkKic = clampSkill(det?.longPassing ?? stats.esp ?? ovr);
    const gkRea = clampSkill(det?.reactions ?? Math.round((gkRef + gkPos) / 2));
    const jumping = clampSkill(det?.jumping ?? Math.round((gkDiv + ovr) / 2));
    const weakFoot = Math.max(1, Math.min(5, Number(player?.weakFoot) || (player?.foot === "Ambidestro" ? 5 : 2 + (h % 2))));
    const skillMoves = 1;
    return {
      isGK: true,
      bucket,
      skills: { gkReflexes: gkRef, gkDiving: gkDiv, gkPositioning: gkPos, gkHandling: gkHan, gkKicking: gkKic, gkReactions: gkRea, jumping },
      weakFoot,
      skillMoves,
      archetypeName: null,
    };
  }

  const base = {
    acceleration: clampSkill(det?.acceleration ?? stats.vel ?? ovr),
    sprintSpeed: clampSkill(det?.sprintSpeed ?? stats.vel ?? ovr),
    finishing: clampSkill(det?.finishing ?? stats.fin ?? ovr),
    positioning: clampSkill(det?.positioning ?? stats.fin ?? ovr),
    longShots: clampSkill(det?.longShots ?? stats.fin ?? ovr),
    shotPower: clampSkill(det?.shotPower ?? stats.fin ?? ovr),
    headingAccuracy: clampSkill(det?.headingAccuracy ?? stats.fis ?? ovr - 4),
    penalties: clampSkill(det?.penalties ?? stats.fin ?? ovr),
    vision: clampSkill(det?.vision ?? stats.pas ?? ovr),
    crossing: clampSkill(det?.crossing ?? stats.pas ?? ovr),
    shortPassing: clampSkill(det?.shortPassing ?? stats.pas ?? ovr),
    longPassing: clampSkill(det?.longPassing ?? stats.pas ?? ovr),
    freeKickAccuracy: clampSkill(det?.freeKickAccuracy ?? stats.pas ?? ovr - 5),
    curve: clampSkill(det?.curve ?? stats.pas ?? ovr - 3),
    dribbling: clampSkill(det?.dribbling ?? stats.dri ?? ovr),
    ballControl: clampSkill(det?.ballControl ?? stats.dri ?? ovr),
    agility: clampSkill(det?.agility ?? stats.dri ?? ovr),
    composure: clampSkill(det?.composure ?? stats.dri ?? ovr - 2),
    reactions: clampSkill(det?.reactions ?? ovr),
    interceptions: clampSkill(det?.interceptions ?? stats.def ?? ovr),
    defAwareness: clampSkill(det?.defAwareness ?? stats.def ?? ovr),
    standingTackle: clampSkill(det?.standingTackle ?? stats.def ?? ovr),
    slidingTackle: clampSkill(det?.slidingTackle ?? stats.def ?? ovr),
    strength: clampSkill(det?.strength ?? stats.fis ?? ovr),
    jumping: clampSkill(det?.jumping ?? stats.fis ?? ovr),
    stamina: clampSkill(det?.stamina ?? stats.sta ?? ovr),
    aggression: clampSkill(det?.aggression ?? stats.fis ?? ovr),
  };

  let weakFoot = Number(player?.weakFoot) || 0;
  let skillMoves = Number(player?.skillMoves) || 0;
  let archetypeName = null;

  if (isUniformDetailedTemplate(det)) {
    const pool = ARCHETYPE_BOOSTS[bucket] || ARCHETYPE_BOOSTS.MID;
    const chosen = pool[h % pool.length];
    archetypeName = chosen.name;
    const capHigh = Math.min(99, ovr + 11);
    for (const [k, delta] of Object.entries(chosen.boosts)) {
      if (base[k] !== undefined) base[k] = Math.min(capHigh, clampSkill(base[k] + delta));
    }
    applyPlaystyleNudges(base, player?.playstyles);
    for (const k of Object.keys(base)) {
      if (base[k] > capHigh) base[k] = capHigh;
    }
    if (chosen.wf && !weakFoot) weakFoot = chosen.wf;
  }

  if (player?.foot === "Ambidestro") weakFoot = 5;
  if (weakFoot < 1 || weakFoot > 5) weakFoot = 2 + (h % 3); // 2..4
  if (skillMoves < 1 || skillMoves > 5) {
    skillMoves =
      bucket === "WING" ? 3 + (h % 2) : bucket === "ATT" || bucket === "MID" ? 2 + (h % 2) : 2;
  }

  base.pivot = clampSkill(base.strength * 0.55 + base.ballControl * 0.45);
  return { isGK: false, bucket, skills: base, weakFoot, skillMoves, archetypeName };
}

/** Rótulo curto em PT-BR do perfil técnico do jogador para diferenciá-lo dos colegas de posição. */
export function getPlayerArchetype(player) {
  const { isGK, bucket, skills, weakFoot, archetypeName } = resolvePlayerDetailedSkills(player);
  if (isGK) {
    const pairs = [
      { key: "gkReflexes", label: "Goleiro de Reflexos" },
      { key: "gkDiving", label: "Goleiro Elástico" },
      { key: "gkPositioning", label: "Goleiro Posicionado" },
      { key: "gkHandling", label: "Mão Firme" },
      { key: "gkKicking", label: "Boa Reposição" },
    ];
    return pairs.sort((a, b) => skills[b.key] - skills[a.key])[0].label;
  }
  if (archetypeName) return archetypeName;

  if (bucket === "ATT") {
    if (skills.strength >= 76 && skills.headingAccuracy >= 74) return "Força e Cabeceio";
    if (skills.strength >= 74 && skills.ballControl >= 75 && weakFoot >= 4) return "Pivô e Perna Ruim";
    if (skills.longShots >= 78 && skills.shotPower >= 78) return "Chute de Longe";
    if (skills.sprintSpeed >= 80 && skills.dribbling >= 78) return "Velocidade e Drible";
    if (skills.sprintSpeed >= 79 && skills.finishing >= 76) return "Velocidade e Finalização";
    if (skills.finishing >= 75 && skills.positioning >= 75) return "Finalização e Posicionamento";
    return "Atacante Completo";
  }
  if (bucket === "WING") {
    if (skills.crossing >= 78 && skills.sprintSpeed >= 78) return "Cruzamento e Velocidade";
    if (skills.finishing >= 77 && skills.positioning >= 76) return "Ponta Finalizador";
    if (skills.dribbling >= 80 && skills.vision >= 76) return "Drible e Criatividade";
    return "Velocidade e Drible";
  }
  if (bucket === "CB") {
    if (skills.headingAccuracy >= 78 && skills.strength >= 79) return "Força e Cabeceio";
    if (skills.longPassing >= 74 && skills.composure >= 74) return "Zagueiro Construtor";
    return "Desarme e Interceptação";
  }
  if (bucket === "DM") {
    if (skills.longPassing >= 76 && skills.vision >= 72) return "Construtor e Bola Longa";
    if (skills.strength >= 78 && skills.aggression >= 76) return "Força e Combate";
    return "Desarme e Interceptação";
  }
  if (bucket === "FB") {
    if (skills.crossing >= 76 && skills.stamina >= 76) return "Lateral Cruzador";
    if (skills.sprintSpeed >= 80 && skills.dribbling >= 74) return "Velocidade e Drible";
    return "Lateral Marcador";
  }
  if (skills.longShots >= 77 && skills.shotPower >= 75) return "Chute de Longe";
  if (skills.longPassing >= 78 && skills.shortPassing >= 78) return "Bola Longa e Passe";
  if (skills.vision >= 77 && skills.shortPassing >= 77) return "Armação e Visão";
  return "Box-to-Box";
}

/** Retorna arquétipo + top N habilidades específicas não-redundantes do jogador. */
export function getTopSpecificSkills(player, n = 3) {
  const { isGK, bucket, skills, weakFoot, skillMoves } = resolvePlayerDetailedSkills(player);
  const weights = POS_SKILL_WEIGHTS[bucket] || {};
  const candidates = isGK
    ? ["gkReflexes", "gkDiving", "gkPositioning", "gkHandling", "gkKicking", "gkReactions", "jumping"]
    : [
        "acceleration", "sprintSpeed", "finishing", "positioning", "longShots", "shotPower",
        "headingAccuracy", "vision", "crossing", "shortPassing", "longPassing", "freeKickAccuracy",
        "curve", "dribbling", "ballControl", "agility", "composure", "interceptions",
        "defAwareness", "standingTackle", "slidingTackle", "strength", "jumping", "stamina", "aggression",
        ...(bucket === "ATT" && skills.strength >= 74 && skills.ballControl >= 72 ? ["pivot"] : []),
      ];

  const scored = candidates
    .filter((key) => SPECIFIC_SKILL_META[key] && Number.isFinite(skills[key]))
    .map((key) => ({
      key,
      label: SPECIFIC_SKILL_META[key].label,
      group: SPECIFIC_SKILL_META[key].group,
      val: skills[key],
      score: skills[key] * (weights[key] || 0.9),
    }))
    .sort((a, b) => b.score - a.score || b.val - a.val);

  const picked = [];
  const usedGroups = new Set();
  for (const item of scored) {
    if (picked.length >= n) break;
    if (usedGroups.has(item.group)) continue;
    usedGroups.add(item.group);
    picked.push({ key: item.key, label: item.label, val: item.val });
  }
  return {
    archetype: getPlayerArchetype(player),
    skills: picked,
    weakFoot,
    skillMoves,
  };
}

/**
 * As n habilidades específicas de maior nota da ficha, sem peso de posição: quem
 * abre o perfil encontra ali os mesmos números. Empate fica com a que mais importa na posição.
 */
export function bestSpecificSkills(player, n = 2) {
  const { bucket, skills } = resolvePlayerDetailedSkills(player);
  const weights = POS_SKILL_WEIGHTS[bucket] || {};
  return Object.keys(skills)
    .filter((key) => SPECIFIC_SKILL_META[key] && Number.isFinite(skills[key]))
    .map((key) => ({ key, label: SPECIFIC_SKILL_META[key].label, val: skills[key] }))
    .sort((a, b) => b.val - a.val || (weights[b.key] || 0.9) - (weights[a.key] || 0.9))
    .slice(0, n);
}

/** As duas melhores habilidades específicas, uma por linha: cartas da Prancheta e do banco. */
export function renderTopSkills(player) {
  return `<div class="top-skills">${bestSpecificSkills(player)
    .map((sk) => `<div title="${escapeHtml(sk.label)} ${sk.val}"><span>${escapeHtml(sk.label)}</span><b>${sk.val}</b></div>`)
    .join("")}</div>`;
}

/**
 * Card padrão do jogador (Prancheta e banco de reservas). Titular mostra o básico:
 * posição, forma, OVR, nome e energia. O reserva acrescenta as duas melhores
 * habilidades, que ajudam a escolher quem entra, e a linha de número, idade e valor.
 */
export function renderLineupCard(player, { pos, rating, bench = false, meta = "" }) {
  const name = escapeHtml(player.name);
  return `
      <div class="player-card-header">
        ${renderPosPill(pos)}
        ${renderStatusBadges(player, { showForm: true, showCaptain: false, showMatchStatus: false })}
        ${renderOvrBadge(rating, 1)}
      </div>
      <div class="player-card-name-row">
        <div class="player-card-name" title="${name}">${name}</div>
        ${renderStatusBadges(player, { showForm: false, showCaptain: true, showMatchStatus: true })}
      </div>
      ${bench ? renderTopSkills(player) : ""}
      ${renderStaminaBar(player.fitness !== undefined ? player.fitness : 100)}
      ${meta ? `<div class="player-card-meta">${meta}</div>` : ""}`;
}

/** Pílulas compactas com perfil técnico + habilidades específicas (zero emojis). */
export function renderSpecificSkillPills(
  player,
  { limit = 3, showArchetype = true, showWeakFoot = true, compact = false } = {},
) {
  if (!player) return "";
  const { archetype, skills, weakFoot } = getTopSpecificSkills(player, limit);
  const isGK = posBucketForSkills(playerPos(player)) === "GK";
  const tone = (v) => (v >= 80 ? " is-high" : v >= 72 ? " is-good" : "");
  const parts = [];
  if (showArchetype && archetype) {
    parts.push(`<span class="spec-archetype">${escapeHtml(archetype)}</span>`);
  }
  skills.forEach((sk) => {
    parts.push(
      `<span class="spec-pill${tone(sk.val)}">${escapeHtml(sk.label)} <b>${sk.val}</b></span>`,
    );
  });
  if (showWeakFoot && !isGK && weakFoot >= 4) {
    parts.push(
      `<span class="spec-pill spec-pill-wf" title="Perna ruim: ${weakFoot} de 5">PR ${weakFoot}/5 ${uiIcon("star", 10)}</span>`,
    );
  }
  return `<div class="spec-skills-wrap${compact ? " is-compact" : ""}">${parts.join("")}</div>`;
}

/** Grade detalhada por categoria para Ficha do Jogador e comparação inline no Mercado. */
export function renderDetailedSkillsGrid(player, { showMetaBar = true } = {}) {
  if (!player) return "";
  const { isGK, skills, weakFoot, skillMoves } = resolvePlayerDetailedSkills(player);
  const barColor = (val) =>
    val >= 82 ? "var(--accent)" : val >= 74 ? "#38bdf8" : val >= 62 ? "var(--warning)" : "#f87171";
  const row = (key) => {
    const val = skills[key];
    if (!Number.isFinite(val)) return "";
    const meta = SPECIFIC_SKILL_META[key];
    return `<div class="spec-stat-row">
      <div class="spec-stat-head"><span>${escapeHtml(meta?.label || key)}</span><b>${val}</b></div>
      <div class="spec-stat-bar"><i style="width:${val}%;background:${barColor(val)};"></i></div>
    </div>`;
  };
  const cats = isGK
    ? [
        { title: "Atributos de Goleiro", keys: ["gkReflexes", "gkDiving", "gkPositioning", "gkHandling", "gkKicking", "gkReactions", "jumping"] },
      ]
    : [
        { title: "Finalização & Área", keys: ["finishing", "positioning", "shotPower", "longShots", "headingAccuracy", "penalties", "pivot"] },
        { title: "Criação & Passe", keys: ["vision", "shortPassing", "longPassing", "crossing", "freeKickAccuracy", "curve"] },
        { title: "Drible & Mobilidade", keys: ["acceleration", "sprintSpeed", "dribbling", "ballControl", "agility", "composure"] },
        { title: "Defesa & Físico", keys: ["standingTackle", "interceptions", "defAwareness", "slidingTackle", "strength", "jumping", "stamina", "aggression"] },
      ];
  const stars = (n) =>
    Array(Math.max(0, Math.min(5, n))).fill(uiIcon("star", 10)).join("") +
    Array(Math.max(0, 5 - n)).fill(uiIcon("star-outline", 10)).join("");
  const metaBar =
    !showMetaBar || isGK
      ? ""
      : `<div class="spec-meta-bar">
        <span><b>Perfil:</b> ${escapeHtml(getPlayerArchetype(player))}</span>
        <span><b>Perna Ruim:</b> ${stars(weakFoot)} (${weakFoot}/5)</span>
        <span><b>Fintas:</b> ${stars(skillMoves)} (${skillMoves}/5)</span>
      </div>`;
  return `${metaBar}<div class="spec-detail-grid${isGK ? " is-gk" : ""}">
    ${cats.map((c) => `<div class="spec-cat-card"><div class="spec-cat-title">${escapeHtml(c.title)}</div>${c.keys.map(row).join("")}</div>`).join("")}
  </div>`;
}
