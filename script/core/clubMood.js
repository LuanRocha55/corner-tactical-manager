/**
 * Clima dos quatro grupos do clube (0 a 100, 50 = neutro) e o que cada um muda
 * na gestão: diretoria na verba, torcida na bilheteria, elenco na renovação e
 * funcionários no treino. Diretoria e torcida continuam em careerEvents.js; aqui
 * entram o elenco e os funcionários e a aplicação de efeitos nos quatro juntos.
 */
import { applyConfidenceChange, checkUltimato } from "./careerEvents.js";

export const MOOD_NEUTRAL = 50;
export const MOOD_GROUPS = [
  { key: "board", label: "Diretoria", field: "boardConfidence" },
  { key: "crowd", label: "Torcida", field: "crowdConfidence" },
  { key: "squad", label: "Elenco", field: "squadConfidence" },
  { key: "staff", label: "Funcionários", field: "staffConfidence" },
];

// Efeito nos extremos (clima 0 e clima 100); no 50 nada muda.
const BOARD_ALLOWANCE = { low: -0.2, high: 0.1 };
const CROWD_GATE = { low: -0.15, high: 0.15 };
const SQUAD_REFUSAL = { low: 0.1, high: -0.1 };
const STAFF_TRAINING = { low: -0.1, high: 0.1 };

const clamp = (v) => Math.min(100, Math.max(0, Math.round(v)));

/** Valor do clima; campo ausente ou inválido (save antigo) vale 50. */
function moodValue(value) {
  if (value === null || value === undefined || value === "") return MOOD_NEUTRAL;
  const n = Number(value);
  return Number.isFinite(n) ? clamp(n) : MOOD_NEUTRAL;
}

const slope = (value, { low, high }) => {
  const t = (moodValue(value) - MOOD_NEUTRAL) / MOOD_NEUTRAL;
  if (!t) return 0;
  return t < 0 ? -t * low : t * high;
};

export function getClubMood(coach) {
  return Object.fromEntries(MOOD_GROUPS.map((g) => [g.key, moodValue(coach?.[g.field])]));
}

/** Aplica { board, crowd, squad, staff } de uma vez. Muda o coach; quem chama grava. */
export function applyGroupEffects(coach, effects = {}, { source = "clube", message = "", at } = {}) {
  if (!coach) return;
  for (const { key, field } of MOOD_GROUPS) {
    const delta = Math.round(Number(effects[key]) || 0);
    if (!delta) continue;
    if (key === "board" || key === "crowd") {
      applyConfidenceChange(coach, { source, delta, target: key, message, at });
    } else {
      coach[field] = clamp(moodValue(coach[field]) + delta);
    }
  }
  if (effects.board) checkUltimato(coach);
}

/** Virada de mês: elenco e funcionários voltam 1 ponto em direção a 50. */
export function relaxMood(coach, months = 1) {
  for (const field of ["squadConfidence", "staffConfidence"]) {
    const v = moodValue(coach[field]);
    const step = Math.min(Math.abs(v - MOOD_NEUTRAL), Math.max(0, months));
    coach[field] = v > MOOD_NEUTRAL ? v - step : v + step;
  }
}

/** Verba que a diretoria libera de fato, sem passar do caixa. */
export function getTransferAllowance(coach) {
  const base = Math.max(0, Number(coach?.transferBudget) || 0);
  const cash = Math.max(0, Number(coach?.budget) || 0);
  return Math.min(cash, Math.round(base * (1 + slope(coach?.boardConfidence, BOARD_ALLOWANCE))));
}

export const getGateMultiplier = (coach) => 1 + slope(coach?.crowdConfidence, CROWD_GATE);

/** Pontos somados à chance de o jogador recusar a renovação. */
export const getRefusalShift = (coach) => slope(coach?.squadConfidence, SQUAD_REFUSAL);

export const getTrainingMultiplier = (coach) => 1 + slope(coach?.staffConfidence, STAFF_TRAINING);

const percent = (v) => `${v > 0 ? "+" : "−"}${Math.abs(Math.round(v * 100))}%`;

/** O que cada grupo está mudando agora, em texto curto para a tela. */
export function describeMoodEffects(coach) {
  const allowance = slope(coach?.boardConfidence, BOARD_ALLOWANCE);
  const gate = slope(coach?.crowdConfidence, CROWD_GATE);
  const refusal = slope(coach?.squadConfidence, SQUAD_REFUSAL);
  const training = slope(coach?.staffConfidence, STAFF_TRAINING);
  const text = (v, label) => (Math.round(v * 100) ? `${percent(v)} ${label}` : "Sem efeito agora");
  return {
    board: text(allowance, "na verba"),
    crowd: text(gate, "na bilheteria"),
    squad: text(refusal, "de recusa ao renovar"),
    staff: text(training, "no treino"),
  };
}
