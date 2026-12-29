// Parte do corpo de cada lesão: aparece no boletim e na ficha do Inbox.
// Não muda a duração do afastamento nem consome o sorteio dela.
import { careerRNG } from "./rng.js";

export const INJURIES = {
  coxa: { kind: "lesão muscular", name: "coxa", feminine: true, weight: 30 },
  tornozelo: { kind: "entorse", name: "tornozelo", weight: 20 },
  joelho: { kind: "entorse", name: "joelho", weight: 16 },
  panturrilha: { kind: "lesão muscular", name: "panturrilha", feminine: true, weight: 16 },
  pe: { kind: "pancada", name: "pé", weight: 10 },
  ombro: { kind: "pancada", name: "ombro", weight: 8 },
};

/** Sorteia a parte lesionada numa semente própria (`seedParts` identifica o lance). */
export function drawInjury(...seedParts) {
  const rng = careerRNG("injury-part", ...seedParts);
  const entries = Object.entries(INJURIES);
  let pick = rng.next() * entries.reduce((sum, [, i]) => sum + i.weight, 0);
  const [part] = entries.find(([, i]) => (pick -= i.weight) < 0) || entries[0];
  return { part, side: rng.next() < 0.5 ? "d" : "e" };
}

/** Textos da lesão; null em save antigo, que não guarda a parte do corpo. */
export function describeInjury(injury) {
  const info = Object.hasOwn(INJURIES, injury?.part ?? "") ? INJURIES[injury.part] : null;
  if (!info) return null;
  const right = injury.side !== "e";
  const side = info.feminine ? (right ? "direita" : "esquerda") : right ? "direito" : "esquerdo";
  const place = `${info.name} ${side}`;
  return { place, text: `${info.kind}, ${place}` };
}
