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
  return `<span class="${cls}" style="background: ${color}; color: #000;" title="Nota na Partida: ${val.toFixed(1).replace(".", ",")}">${val.toFixed(1).replace(".", ",")}</span>`;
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
