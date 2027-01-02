// Elenco: colunas, ordem e contas das três visões, sem DOM. A tela fica em uiTableView.js.
import { canRenewContract, getPlayerMonthlyWage, CONTRACT_RENEWAL_WINDOW_MONTHS } from "../core/financeEngine.js";
import { getEffectiveOvr, getPlayerMarketValue, isGoalkeeper } from "../core/appUtils.js";
import { positionLine, primaryPosition } from "../core/squadGroups.js";
import { cardAttributes, displayPositionIndex } from "./cardComponents.js";

/** Botões do filtro: a linha da posição natural (as secundárias não contam). */
export const LINES = [["GOL", "GOL"], ["DEF", "DEF"], ["MID", "MEI"], ["ATT", "ATA"]];
export const lineOf = (p) => positionLine(primaryPosition(p));

export const strongest = (p) => cardAttributes(p).filter((a) => a.strong).sort((a, b) => b.val - a.val);
export const energyOf = (p) => Math.max(0, Math.min(100, Math.floor(Number(p.fitness ?? 100))));
export const monthsLeft = (p) => Math.max(0, Number(p.contractMonths ?? 24) || 0);
export const recentNotes = (p) => (p.ratingHistory || []).slice(-5).map((n) => (n > 10 ? n / 10 : n));
const seasonSum = (p, key) => Object.values(p.compStats || {}).reduce((sum, c) => sum + (Number(c?.[key]) || 0), 0);
export const cleanSheets = (p) => (isGoalkeeper(p) ? seasonSum(p, "cleanSheets") : null);
export const seasonYellows = (p) => seasonSum(p, "yellowCards");

/**
 * Jogos da temporada como titular e vindo do banco. Null quando parte dos jogos é de antes
 * do registro: a tela mostra traço, nunca um zero que não aconteceu.
 */
export function appearances(p) {
  const starts = Number(p.starts) || 0;
  const bench = Number(p.benchGames) || 0;
  return (Number(p.matchesPlayed) || 0) > starts + bench ? null : { starts, bench };
}

/** 0 titular, 1 reserva, 2 suspenso, 3 lesionado. */
const situationRank = (p) => (p.matchStatus === "injury" ? 3 : p.matchStatus === "red" ? 2 : p.status === "titular" ? 0 : 1);
const marketRank = (p) => (p.loan ? 3 : { transfer: 0, loan: 1 }[p.transferStatus] ?? 2);
const averageNote = (p) => {
  const notes = recentNotes(p);
  return notes.length ? notes.reduce((sum, n) => sum + n, 0) / notes.length : 0;
};

// [chave, título, largura, alinhamento, valor para ordenar, começa do maior]
const POS = ["pos", "Pos", 64, "", (p) => displayPositionIndex(p.aptitude?.[0])];
const NAME = ["name", "Jogador", 0, "", (p) => p.name || ""];
const AGE = ["age", "Idade", 62, "c", (p) => p.age || 0];
const OVR = ["rating", "OVR", 62, "c", getEffectiveOvr, true];
const GROUP = ["group", "", 112, "c"];
const MENU = ["menu", "", 48, "c"];
export const VIEWS = {
  geral: ["Geral", [
    POS, NAME, AGE, OVR,
    ["fitness", "Energia e forma", 164, "", energyOf, true],
    ["strong", "Fortes", 144, "", (p) => strongest(p)[0]?.val || 0, true],
    ["situation", "Situação", 168, "", situationRank],
    ["marketValue", "Valor", 88, "r", getPlayerMarketValue, true],
    GROUP, MENU,
  ]],
  contrato: ["Contrato", [
    POS, NAME, AGE, OVR,
    ["wage", "Salário", 112, "r", getPlayerMonthlyWage, true],
    ["until", "Contrato até", 108, "r", monthsLeft],
    ["left", "Restam", 88, "r", monthsLeft],
    ["renewal", "Renovação", 138, "", monthsLeft],
    ["market", "No mercado", 122, "", marketRank],
    GROUP, MENU,
  ]],
  temporada: ["Temporada", [
    POS, NAME, OVR,
    ["starts", "Titular", 68, "c", (p) => appearances(p)?.starts ?? -1, true],
    ["bench", "Reserva", 72, "c", (p) => appearances(p)?.bench ?? -1, true],
    ["goals", "Gols", 56, "c", (p) => p.goals || 0, true],
    ["assists", "Assist.", 64, "c", (p) => p.assists || 0, true],
    ["cleanSheets", "SG", 48, "c", (p) => cleanSheets(p) ?? -1, true],
    ["avgRating", "Nota", 60, "c", (p) => p.avgRating || 0, true],
    ["recent", "Últimos 5 jogos", 184, "", averageNote, true],
    ["yellows", "Amarelos", 78, "c", seasonYellows, true],
    GROUP, MENU,
  ]],
};
export const columnsOf = (view) => VIEWS[view][1];
export const columnOf = (view, key) => columnsOf(view).find(([k, , , , value]) => k === key && value);

/** Ordena pela coluna; empate fica com o maior OVR, nos dois sentidos. */
export function sortPlayers(players, view, key, desc) {
  const value = (columnOf(view, key) || POS)[4];
  const side = desc ? -1 : 1;
  return [...players].sort((a, b) => {
    const [x, y] = [value(a), value(b)];
    const diff = typeof x === "string" ? x.localeCompare(y) : x - y;
    return diff * side || getEffectiveOvr(b) - getEffectiveOvr(a);
  });
}

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
/** Mês e ano a `months` meses da data da carreira: "dez 2026". */
export function monthAfter(iso, months) {
  const total = Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1 + months;
  return `${MONTHS[total % 12]} ${Math.floor(total / 12)}`;
}

/** Texto da renovação: aberta, ou o mês em que abre. */
export const renewalText = (p, iso) =>
  canRenewContract(p) ? "aberta" : iso ? `abre em ${monthAfter(iso, monthsLeft(p) - CONTRACT_RENEWAL_WINDOW_MONTHS)}` : "fechada";
