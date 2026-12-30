// Prancheta: o que a tela mostra é a mesma conta da partida, e o rival também tem estilo.
import test from "node:test";
import assert from "node:assert/strict";
import * as Board from "../script/tactics/boardModel.js";
import {
  calculateMatchPowers,
  getTacticalPositions,
  rivalPlan,
  rivalPlaystyle,
} from "../script/simulation/simTactics.js";
import { MATCH_TACTIC_DEFAULTS, chanceProbabilities, slotEfficiency } from "../script/match/matchTactics.js";

let id = 0;
const player = (pos, ovr = 75, extra = {}) => ({
  id: ++id, name: `Jogador ${id}`, aptitude: [].concat(pos), ovr, rating: ovr, baseOvr: ovr,
  fitness: 100, form: 0, matchStatus: "normal", foot: "Destro",
  stats: { vel: 70, fin: 70, pas: 70, dri: 70, def: 70, fis: 70 }, ...extra,
});
const XI = ["GOL", "LE", "ZE", "ZD", "LD", "VOL", "MC", "MC", "PE", "PD", "CA"];
const eleven = (ovr = 75, positions = XI) => positions.map((p) => player(p, ovr));
const slots433 = () => getTacticalPositions("4-3-3").map((s) => ({ t: s.y, l: s.x }));

test("fora de posição: a nota na vaga usa o mesmo rendimento da partida", () => {
  const ca = player("CA", 80);
  for (const zone of ["CA", "PE", "ZD", "GOL"]) {
    assert.equal(Board.fitAt(ca, zone), slotEfficiency(ca, zone).efficiency);
    assert.equal(Board.ovrAt(ca, zone), Math.round(80 * slotEfficiency(ca, zone).efficiency), zone);
  }
  assert.equal(Board.fitAt(ca, "CA"), 1);
  assert.ok(Board.fitAt(ca, "ZD") < Board.fitAt(ca, "PE"));
});

test("força em campo: a tela repete o cálculo do motor", () => {
  const xi = eleven().map((p) => ({ ...p, currentStamina: 100 }));
  const slots = slots433();
  for (const style of ["possession", "contra ataque", "ataque total", "retranca"]) {
    const a = Board.boardPowers(xi, slots, style);
    const b = calculateMatchPowers(xi, "4-3-3", style, { "4-3-3": slots });
    for (const k of ["atk", "def", "control"]) assert.equal(a[k], b[k], `${style} ${k}`);
  }
});

test("vaga na borda do campo (0) não vira meio de campo", () => {
  const custom = { X: slots433() };
  custom.X[10] = { ...custom.X[10], t: 0 };
  assert.equal(getTacticalPositions("X", custom)[10].y, 0);
});

test("estilo do rival sai do confronto, sem sorteio", () => {
  const user = eleven(75);
  assert.equal(rivalPlaystyle(eleven(62), user), "retranca");
  assert.equal(rivalPlaystyle(eleven(88), user), "ataque total");
  assert.equal(rivalPlaystyle(eleven(73), user), "contra ataque");
  assert.equal(rivalPlaystyle(eleven(77), user), "possession");
  // O mando pesa: o mesmo time que se segura fora joga mais solto em casa.
  assert.equal(rivalPlaystyle(eleven(73), user, { rivalAtHome: true }), "possession");
});

test("plano do rival: onze vagas, sem repetir jogador e sempre igual", () => {
  const rival = eleven(74, ["GOL", "ZE", "ZD", "LE", "LD", "MC", "MC", "ME", "MD", "CA", "CA"]);
  const plan = rivalPlan(rival, eleven(75));
  assert.equal(new Set(plan.order).size, 11);
  assert.ok(plan.order.every((i) => i >= 0 && i < 11));
  assert.deepEqual(rivalPlan(rival, eleven(75)), plan);
});

test("chances: o estilo do rival conta para os dois lados", () => {
  const xi = eleven();
  const powers = (style) => calculateMatchPowers(xi, "4-3-3", style, { "4-3-3": slots433() });
  const p = (style) => chanceProbabilities(powers("possession"), powers(style), 1, MATCH_TACTIC_DEFAULTS);
  assert.notDeepEqual(p("retranca"), p("ataque total"));
});

test("Arrumar: mover guarda o ponto de partida e voltar desfaz a alteração", () => {
  const slots = slots433();
  const base = slots433();
  assert.equal(Board.isAltered(slots, base), false);
  Board.moveSlot(slots, 7, { t: 40, l: 60 });
  Board.moveSlot(slots, 7, { t: 30, l: 65 });
  assert.equal(Board.isAltered(slots, base), true);
  assert.deepEqual(Board.baseSlots(slots), base, "sem padrão do jogo, usa bt/bl");
});

test("reservas e avisos: suspenso fica fora das sugestões e fora de posição vira aviso", () => {
  const xi = eleven();
  const slots = slots433();
  const zone = Board.zoneOf(slots[10]);
  const ok = player(zone, 80);
  const out = player(zone, 90, { matchStatus: "red" });
  const best = Board.bestForSlot(xi, slots, "possession", 10, [out, ok].filter((p) => !Board.isOut(p)));
  assert.equal((best[0].player ?? best[0].p).id, ok.id);
  xi[10] = player("ZD", 80);
  assert.ok(JSON.stringify(Board.boardAlerts(xi, slots)).includes(xi[10].name.split(" ").pop()));
});

test("nome de tática nova não repete", () => {
  const first = Board.nextTacticName("4-3-3", { "4-3-3": [] });
  assert.equal(first, "4-3-3 (1)");
  assert.equal(new Set([first, Board.nextTacticName(first, { "4-3-3": [], [first]: [] })]).size, 2);
});
