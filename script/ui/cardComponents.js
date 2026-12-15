import {
  getRatingColor,
  getMatchNoteColor,
  getFormHTML,
  getMatchStatusHTML,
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
