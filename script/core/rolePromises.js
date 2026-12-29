/**
 * Papel prometido na contratação ("titular", "rotacao" ou "reserva", gravado por
 * dealDesk.js em `promisedRole`). A cada 5 jogos em que o jogador esteve à
 * disposição, a promessa é conferida; se não foi cumprida, o clima do Elenco cai.
 *
 * Muda o coach e o elenco e devolve as mensagens; quem chama grava.
 */
import { applyGroupEffects } from "./clubMood.js";
import { escapeHtml, formatGameDateShort } from "./appUtils.js";

export const ROLE_CHECK_GAMES = 5;
export const ROLE_MIN_GAMES = { titular: 3, rotacao: 1 };
export const BROKEN_ROLE_EFFECT = { squad: -2 };

const ROLE_NAMES = { titular: "titular", rotacao: "jogador de rotação" };

/** O que o jogador espera, em uma frase curta; "" para quem aceitou ser reserva. */
export function describeRolePromise(role) {
  const min = ROLE_MIN_GAMES[role];
  return min ? `Ele espera jogar pelo menos ${min} de cada ${ROLE_CHECK_GAMES} jogos. Se não jogar, o Elenco perde ${-BROKEN_ROLE_EFFECT.squad} de clima.` : "";
}

/** Chamado depois de cada jogo do clube. `ratings` tem uma nota por jogador que entrou em campo. */
export function checkRolePromises(coach, squadList, ratings = {}) {
  const messages = [];
  const usedIds = new Set(Object.keys(ratings || {}));
  if (!coach || !usedIds.size) return messages;
  for (const p of (squadList || []).filter(Boolean)) {
    const min = ROLE_MIN_GAMES[p.promisedRole];
    if (!min) continue;
    const played = usedIds.has(String(p.id));
    // Lesionado ou suspenso não conta contra a promessa.
    if (!played && (p.matchStatus === "injury" || p.matchStatus === "red")) continue;
    const check = p.roleCheck || { games: 0, played: 0 };
    p.roleCheck = { games: check.games + 1, played: check.played + (played ? 1 : 0) };
    if (p.roleCheck.games < ROLE_CHECK_GAMES) continue;
    const done = p.roleCheck.played;
    delete p.roleCheck;
    if (done >= min) continue;
    applyGroupEffects(coach, BROKEN_ROLE_EFFECT, { source: "papel-prometido" });
    const name = escapeHtml(p.name);
    messages.push({
      id: `papel-${p.id}-${coach.currentDate}`,
      type: "squad",
      category: "squad",
      icon: "user-x",
      color: "var(--warning)",
      title: `${name} cobra a promessa`,
      desc: `Jogou ${done} dos últimos ${ROLE_CHECK_GAMES} jogos`,
      longDesc: `<strong>${name}</strong> assinou como <strong>${ROLE_NAMES[p.promisedRole]}</strong> e esperava jogar pelo menos ${min} de cada ${ROLE_CHECK_GAMES} jogos. Nos últimos ${ROLE_CHECK_GAMES} em que esteve à disposição, jogou ${done}.<br><br><strong>Efeito:</strong> Elenco −${-BROKEN_ROLE_EFFECT.squad}`,
      actionLabel: "VER ELENCO",
      actionView: "table",
      savedDate: formatGameDateShort(coach.currentDate),
    });
  }
  return messages;
}
