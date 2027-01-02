/** Elenco: colunas das três visões, filtro por linha, ordem e jogos como titular/reserva. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.window ??= globalThis;
globalThis.document ??= { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} };

const c = await import("../script/ui/squadColumns.js");
const { recordStarters, withoutPartnerships } = await import("../script/core/partnerships.js");
const { openSaleTalk, advanceDeals } = await import("../script/core/dealDesk.js");

const make = (id, extra = {}) => ({
  id, name: `J${id}`, age: 25, ovr: 70 + id, baseOvr: 70 + id, form: 0, aptitude: ["MC"], status: "titular",
  stats: { vel: 70, fin: 60, pas: 80, dri: 75, def: 50, fis: 65, sta: 70 }, ...extra,
});

test("filtro por linha usa só a posição natural", () => {
  const line = (...aptitude) => c.lineOf({ aptitude });
  assert.deepEqual(
    [line("GOL"), line("GL"), line("LD", "PD"), line("ZE"), line("VOL", "ZE"), line("MEI", "CA"), line("PE"), line("CA")],
    ["GOL", "GOL", "DEF", "DEF", "MID", "MID", "ATT", "ATT"],
  );
});

test("toda coluna com título ordena, e o empate fica com o maior OVR nos dois sentidos", () => {
  const players = [make(1), make(3), make(2)];
  for (const [view, [, columns]] of Object.entries(c.VIEWS)) {
    for (const [key, label, , , value] of columns) {
      assert.equal(Boolean(label), Boolean(value), `${view}/${key}`);
      if (value) assert.equal(c.sortPlayers(players, view, key, true).length, 3);
    }
  }
  for (const desc of [false, true]) assert.deepEqual(c.sortPlayers(players, "geral", "age", desc).map((p) => p.id), [3, 2, 1]);
  assert.deepEqual(c.sortPlayers(players, "geral", "name", true).map((p) => p.id), [3, 2, 1]);
});

test("titular e reserva: registro novo separa, save antigo mostra traço e nunca fica negativo", () => {
  const squad = [make(1), make(2), make(3)];
  recordStarters(squad, [1, 2], "liga", [1, 3]);
  squad[0].matchesPlayed = 1;
  squad[2].matchesPlayed = 1;
  assert.deepEqual(c.appearances(squad[0]), { starts: 1, bench: 0 });
  // Rodada simulada: titular sem nota conta como titular e não como reserva.
  assert.deepEqual(c.appearances(squad[1]), { starts: 1, bench: 0 });
  assert.deepEqual(c.appearances(squad[2]), { starts: 0, bench: 1 });
  assert.equal(c.appearances({ matchesPlayed: 9, starts: 1 }), null);
  assert.deepEqual(c.appearances({}), { starts: 0, bench: 0 });
  assert.equal("benchGames" in withoutPartnerships(squad[2]), false);
});

test("volta de empréstimo zera os jogos vindos do banco", () => {
  const player = { ...make(9), matchesPlayed: 20, starts: 12, benchGames: 8, contractMonths: 30 };
  const coach = { currentDate: "2026-07-02", calendarType: "eu", budget: 1e6, proposals: [], dealDesk: { loans: [{ id: "x", player, club: "A", until: "2026-07-01", since: "2026-01-10", form: "loan" }] } };
  const squad = [make(1), make(2)];
  advanceDeals(coach, squad);
  const back = squad.find((p) => p.name === "J9");
  assert.ok(back, "voltou ao elenco");
  assert.deepEqual(c.appearances(back), { starts: 0, bench: 0 });
  assert.equal(back.benchGames, 0);
});

test("contrato: mês do fim e abertura da renovação saem da data da carreira", () => {
  assert.equal(c.monthAfter("2026-01-08", 11), "dez 2026");
  assert.equal(c.monthAfter("2026-12-31", 1), "jan 2027");
  assert.equal(c.renewalText({ contractMonths: 12 }, "2026-01-08"), "aberta");
  assert.equal(c.renewalText({ contractMonths: 21 }, "2026-01-08"), "abre em out 2026");
});

test("amarelos e jogos sem sofrer gol somam a temporada; SG só vale para goleiro", () => {
  const compStats = { liga: { yellowCards: 3, cleanSheets: 2 }, copa: { yellowCards: 1, cleanSheets: 1 } };
  assert.equal(c.seasonYellows({ compStats }), 4);
  assert.equal(c.cleanSheets({ aptitude: ["GOL"], compStats }), 3);
  assert.equal(c.cleanSheets({ aptitude: ["CA"], compStats }), null);
});

test("mercado do menu só trava depois que você responde ao clube", () => {
  const deal = (club, ...who) => ({ kind: "sell", playerId: 7, club, steps: who.map((w) => ({ who: w })) });
  const coach = { dealDesk: { deals: [deal("A", "club")] } };
  assert.equal(openSaleTalk(coach, 7).answered, false);
  coach.dealDesk.deals.push(deal("B", "club", "you"));
  assert.deepEqual(openSaleTalk(coach, 7), { playerId: 7, club: "B", answered: true });
  assert.equal(openSaleTalk(coach, 8), null);
  assert.equal(openSaleTalk(null, 7), null);
});

test("menu da linha não oferece Venda rápida nem Rescindir", () => {
  const source = fs.readFileSync(new URL("../script/ui/uiTableView.js", import.meta.url), "utf8");
  assert.doesNotMatch(source, /sellPlayer|releasePlayer/);
});
