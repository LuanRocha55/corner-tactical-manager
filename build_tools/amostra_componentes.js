// Amostra da fundação: jogadores fixos, só para ver Linha e Card nas duas resoluções.
import { renderPlayerRow, renderPlayerCard } from "../script/ui/cardComponents.js";

const jogadores = [
  { name: "José Luis Rodríguez", aptitude: ["LD"], age: 29, captain: true, fitness: 100, form: 1,
    ovr: 78, stats: { vel: 82, fin: 61, pas: 72, dri: 70, def: 81, fis: 76 } },
  { name: "Léo Jardim", aptitude: ["GOL"], age: 31, fitness: 92, form: 0,
    ovr: 78, stats: { alc: 79, seg: 77, esp: 70, ref: 82, vel: 55, pos: 78 } },
  { name: "Philippe Coutinho", aptitude: ["MEI"], age: 33, fitness: 64, form: 2,
    ovr: 77, stats: { vel: 66, fin: 79, pas: 84, dri: 83, def: 45, fis: 60 } },
  { name: "Pablo Vegetti", aptitude: ["CA"], age: 37, fitness: 35, form: -1,
    ovr: 76, stats: { vel: 58, fin: 82, pas: 64, dri: 68, def: 40, fis: 81 } },
];

document.getElementById("amostraLinhas").innerHTML = jogadores
  .map((p, i) => renderPlayerRow(p, { extraClass: i === 0 ? "is-selected" : "" }))
  .join("");
document.getElementById("amostraCards").innerHTML = jogadores
  .slice(0, 2)
  .map((p) => renderPlayerCard(p))
  .join("");
