// Energia dia a dia (etapa 4 do tempo dia a dia).
//
// Depois do jogo a energia não volta mais de uma vez: o total da recuperação
// (o mesmo de antes, já com o teto de 100) fica em p.energyPending e entra um
// pouco por dia, até o dia do próximo compromisso. No dia do jogo tudo já
// voltou, então o jogador entra em campo com a mesma energia de antes.

const pendingOf = (p) => Math.max(0, Math.round(Number(p?.energyPending) || 0));
const fitnessOf = (p) => (Number.isFinite(Number(p?.fitness)) ? Number(p.fitness) : 100);
const clamp = (v) => Math.min(100, Math.max(0, Math.round(v)));

/** Fim do jogo: energia com que o jogador saiu, e o que ele vai recuperar até o próximo. */
export function scheduleRecovery(p, energyAfterMatch, gain) {
  const now = clamp(energyAfterMatch);
  const pending = clamp(energyAfterMatch + gain) - now;
  p.fitness = now;
  if (pending > 0) p.energyPending = pending;
  else delete p.energyPending;
}

/**
 * Um dia de descanso. daysLeft conta de hoje até o dia do próximo compromisso,
 * com os dois incluídos: no último dia entra tudo o que falta.
 */
export function recoverOneDay(players, daysLeft) {
  const days = Math.max(1, Math.floor(Number(daysLeft) || 1));
  for (const p of players || []) {
    const pending = pendingOf(p);
    if (!pending) continue;
    const today = days === 1 ? pending : Math.round(pending / days);
    p.fitness = clamp(fitnessOf(p) + today);
    if (pending > today) p.energyPending = pending - today;
    else delete p.energyPending;
  }
}

/** Recuperação de um jogo para o outro: quem jogou e quem descansou. */
export const REST_PLAYED = 25;
export const REST_IDLE = 35;

/** Quanto recupera quem jogou a etapa duty.step e descansou nas seguintes, até a etapa dada. */
export function dutyRest(duty, step) {
  return REST_PLAYED + REST_IDLE * Math.max(0, step - duty.step - 1);
}

/** Energia de quem já jogou pela seleção na janela, ao chegar à etapa dada. */
export function dutyEnergy(duty, step) {
  return clamp(duty.fitness + dutyRest(duty, step));
}

/** Energia prevista para o dia do próximo compromisso (é a que importa nos alertas). */
export function matchDayEnergy(p) {
  return clamp(fitnessOf(p) + pendingOf(p));
}

/** Treino coletivo: o ajuste e os limites valem sobre a energia prevista, como antes da recuperação diária. */
export function shiftEnergy(p, delta, floor = 0) {
  const total = matchDayEnergy(p);
  const next = Math.max(floor, clamp(total + delta));
  p.fitness = clamp(fitnessOf(p) + next - total);
  if (next > p.fitness) p.energyPending = next - p.fitness;
  else delete p.energyPending;
}
