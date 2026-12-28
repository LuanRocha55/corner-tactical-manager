// Carta da torcida: chega ao Inbox depois de um resultado que mexe de verdade
// com a confiança dela. Não altera confiança nem consome o sorteio das partidas.
import { escapeHtml, parseGameDate } from "./appUtils.js";
import { careerRNG } from "./rng.js";

const MIN_CHANGE = 3;
const MIN_DAYS = 7;
const LOW_CROWD = 35;

const OPENINGS = {
  winHome: [
    (score, opp) => `${score} contra ${opp}, na nossa casa! A gente saiu do estádio sem voz e de alma lavada.`,
    (score, opp) => `que jogo contra ${opp}! ${score} e a arquibancada em festa. É esse time que a gente quer ver.`,
    (score, opp) => `fazer ${score} contra ${opp} em casa é para contar a semana inteira.`,
  ],
  winAway: [
    (score, opp) => `${score} contra ${opp}, na casa deles! Quem viajou voltou cantando a estrada toda.`,
    (score, opp) => `que atuação contra ${opp}! Fazer ${score} fora de casa é coisa de time grande.`,
    (score, opp) => `fazer ${score} contra ${opp} no campo deles é para contar a semana inteira.`,
  ],
  lossHome: [
    (score, opp) => `perder de ${score} contra ${opp} em casa não dá. A gente foi apoiar e saiu de cabeça baixa.`,
    (score, opp) => `esse ${score} contra ${opp} na nossa casa doeu. Faltou luta, e isso a arquibancada não perdoa.`,
  ],
  lossAway: [
    (score, opp) => `perder de ${score} contra ${opp} não dá. Quem viajou para apoiar merecia mais.`,
    (score, opp) => `esse ${score} contra ${opp} doeu. Dá para perder fora de casa, mas não desse jeito.`,
  ],
};

const place = (isHome) => (isHome ? "em casa" : "fora de casa");

function daysSince(from, to) {
  return from ? Math.round((parseGameDate(to) - parseGameDate(from)) / 86400000) : Infinity;
}

/**
 * Mensagem da carta, ou null quando o resultado não pede uma. `change` é quanto
 * a confiança da torcida mudou de fato. Anota no técnico a data da última carta.
 */
export function writeFanLetter(coach, { date, opponent, isHome, userScore, oppScore, change, nextGame = null }) {
  if (!coach || !date || Math.abs(change) < MIN_CHANGE) return null;
  const elapsed = daysSince(coach.lastFanLetterDate, date);
  if (elapsed >= 0 && elapsed < MIN_DAYS) return null;
  coach.lastFanLetterDate = date;

  const won = change > 0;
  const score = `${Math.max(userScore, oppScore)} x ${Math.min(userScore, oppScore)}`;
  const options = OPENINGS[`${won ? "win" : "loss"}${isHome ? "Home" : "Away"}`];
  const opening = careerRNG("fan-letter", date, opponent).pick(options)(score, opponent);
  const next = nextGame && `contra ${nextGame.opponent}, ${place(nextGame.isHome)}`;
  const wish = won
    ? next ? `Agora é manter a pegada ${next}.` : "Agora é manter a pegada."
    : next ? `O jogo ${next}, é para mostrar outra postura.` : "No próximo jogo, queremos ver outra postura.";
  const closing = won
    ? "Conta com a gente!"
    : coach.crowdConfidence < LOW_CROWD ? "A nossa paciência está acabando." : "Conta com a gente, mas queremos resposta em campo!";

  return {
    id: `fan-letter-${date}`,
    type: "info",
    category: "management",
    icon: "pen-line",
    color: won ? "var(--rating-high)" : "var(--warning)",
    title: `Carta da torcida depois ${won ? "da goleada" : `da derrota por ${score}`}`,
    desc: escapeHtml(nextGame ? `Querem vitória ${place(nextGame.isHome)} contra ${nextGame.opponent}` : won ? "A arquibancada está em festa" : "A arquibancada cobra uma resposta"),
    longDesc: ["Professor,", opening, wish, closing].map(escapeHtml).join("<br>"),
    savedDate: date,
    fans: { name: `Torcida Unida ${coach.teamName || ""}`.trim(), crowd: coach.crowdConfidence, change },
  };
}
