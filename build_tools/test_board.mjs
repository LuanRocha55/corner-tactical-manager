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


globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.window ??= globalThis;
const { leagueRivalsOvr } = await import("../script/league/leagueCore.js");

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

test("setores: o gol aparece à parte e continua dentro da defesa", () => {
  const xi = eleven();
  const slots = slots433();
  xi[0].stats = { alc: 80, seg: 82, ref: 84, pos: 78 };
  const w = Board.boardPowers(xi, slots, "balanced");
  assert.equal(Math.round(w.gk), 81);
  assert.ok(w.def > Board.boardPowers(xi.map((p, i) => (i ? p : null)), slots, "balanced").def);
  assert.equal(Board.boardPowers(xi.map((p, i) => (i ? p : null)), slots, "balanced").gk, 0);
});

test("postura, pressão e ritmo: a tela multiplica as chances como a partida", () => {
  const w = Board.boardPowers(eleven(), slots433(), "contra ataque");
  const neutral = Board.boardTempo(w, "contra ataque", MATCH_TACTIC_DEFAULTS);
  assert.equal(neutral.own, w.chanceMod);
  assert.equal(neutral.rival, w.awayChanceMod);
  const tactics = { posture: "offensive", pressure: "high", rhythm: "low" };
  const tempo = Board.boardTempo(w, "contra ataque", tactics);
  const rival = { atk: 70, def: 70 };
  const plain = chanceProbabilities(w, rival, 1, MATCH_TACTIC_DEFAULTS);
  const chosen = chanceProbabilities(w, rival, 1, tactics);
  assert.ok(Math.abs(chosen.home / plain.home - tempo.own / neutral.own) < 1e-9);
  assert.ok(Math.abs(chosen.away / plain.away - tempo.rival / neutral.rival) < 1e-9);
  assert.ok(Math.abs(tempo.drain - 0.85 * 1.35 * 0.8) < 1e-9);
});

test("estrelas na liga: 3 na média, meia a cada 1,5 de OVR, de 0,5 a 5", () => {
  assert.equal(Board.leagueStars(75, 75), 3);
  assert.equal(Board.leagueStars(76.5, 75), 3.5);
  assert.equal(Board.leagueStars(73.5, 75), 2.5);
  assert.equal(Board.leagueStars(95, 75), 5);
  assert.equal(Board.leagueStars(50, 75), 0.5);
  assert.equal(Board.leagueStars(75, null), null);
  assert.equal(Board.leagueStars(0, 75), null);
});

test("média da liga: só os rivais da divisão do usuário, com as transferências", () => {
  const data = {
    rosterShift: { byClub: { b: 2 } },
    divisions: [
      { table: [{ id: "x", ovr: 60 }] },
      { table: [{ id: "me", isUser: true, ovr: 99 }, { id: "a", ovr: 74 }, { id: "b", ovr: 76 }] },
    ],
  };
  assert.equal(leagueRivalsOvr(data), 76);
  assert.equal(leagueRivalsOvr(null), null);
  assert.equal(leagueRivalsOvr({ divisions: [{ table: [{ id: "x", ovr: 60 }] }] }), null);
});

test("radar: média dos titulares de linha, sem o goleiro", () => {
  const xi = eleven();
  xi[0].stats = { vel: 1, fin: 1, pas: 1, dri: 1, def: 1, fis: 1 };
  xi[10].stats = { ...xi[10].stats, vel: 90 };
  const attrs = Board.teamAttributes(xi, slots433());
  assert.deepEqual(attrs.map((a) => a.val), [72, 70, 70, 70, 70, 70]);
  assert.deepEqual(Board.teamAttributes(xi.map(() => null), slots433()), []);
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
