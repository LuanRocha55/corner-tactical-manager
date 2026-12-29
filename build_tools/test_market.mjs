// Regras do Mercado (script/core/transferEngine.js): janela, anúncios, negociação,
// empréstimos, pré-contrato, propostas, migração de save e índice de jogadores.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
globalThis.localStorage ||= { getItem: () => null, setItem() {}, removeItem() {} };
const E = await import("../script/core/transferEngine.js");
const { setCareerSeed } = await import("../script/core/rng.js");
const index = JSON.parse(fs.readFileSync(path.join(root, "data/marketIndex.json"), "utf8"));

setCareerSeed(424242);
const TODAY = "2026-01-26";
const player = (o = {}) => ({ key: "x.json#1", ovr: 80, age: 26, value: 20e6, clubOvr: 80, southAmerican: false, ...o });
const me = (id, o = {}) => ({ id, name: `J${id}`, number: id + 1, aptitude: ["MC"], ovr: 78, age: 25, marketValue: 10e6, status: id < 11 ? "titular" : "reserva", stats: {}, ...o });
const squadOf = (n = 20) => Array.from({ length: n }, (_, i) => me(i + 1, i === 0 ? { aptitude: ["GOL"] } : {}));
const coachOf = (o = {}) => ({ currentDate: TODAY, calendarType: "eu", teamName: "Meu Clube", budget: 50e6, transferBudget: 37.5e6, proposals: [], ...o });
/** Acha um jogador de teste na situação pedida. */
const find = (status, base = {}) => {
  for (let i = 0; i < 4000; i++) {
    const p = player({ key: `t.json#${i}`, ...base });
    const l = E.buildListing(p, TODAY);
    if (l.status === status) return [p, l];
  }
  throw new Error(`nenhum ${status}`);
};

test("janela: fecha no último dia do mês de janela e nada quando fechada", () => {
  assert.equal(E.windowCloseDate(TODAY, "eu"), "2026-01-31");
  assert.equal(E.windowCloseDate("2026-04-10", "eu"), null);
});

test("datas: fim de temporada e chegada do pré-contrato", () => {
  assert.equal(E.seasonEnd("2026-01-26", "eu"), "2026-06-30");
  assert.equal(E.seasonEnd("2026-08-01", "eu"), "2027-06-30");
  assert.equal(E.seasonEnd("2026-08-01", "br"), "2026-12-31");
  assert.equal(E.arrivalDate(2026 * 12 + 5), "2026-07-01");
  assert.equal(E.arrivalDate(2026 * 12 + 11), "2027-01-01");
});

test("anúncio: mesma semente, mesmo resultado; pré-contrato só nos 6 meses finais", () => {
  const p = player();
  const [a, b] = [TODAY, "2026-03-02"].map((d) => E.buildListing(p, d));
  assert.deepEqual([a.status, a.ask, a.endMonth], [b.status, b.ask, b.endMonth], "não muda dentro do semestre");
  for (let i = 0; i < 3000; i++) {
    const l = E.buildListing(player({ key: `c#${i}` }), TODAY);
    assert.ok(l.ask > 0 && l.loanFee > 0 && l.monthsLeft >= 0);
    assert.equal(l.status === "pre", l.monthsLeft <= 6);
  }
});

test("anúncio: destaque do time raramente está à venda e não sai por empréstimo", () => {
  let star = 0;
  let normal = 0;
  for (let i = 0; i < 3000; i++) {
    const s = E.buildListing(player({ key: `s#${i}`, ovr: 88 }), TODAY).status;
    assert.notEqual(s, "loan");
    if (s === "sale") star++;
    if (E.buildListing(player({ key: `s#${i}`, ovr: 78 }), TODAY).status === "sale") normal++;
  }
  assert.ok(star * 2 < normal, `${star} destaques e ${normal} comuns à venda`);
});

test("clube: preço pedido fecha, metade ofende e a contraproposta sempre é aceita", () => {
  const [p, l] = find("sale");
  let t = E.offerToClub(E.startTalk({ key: p.key, listing: l, date: TODAY }), l, p, { form: "buy", value: l.ask });
  assert.equal(t.stage, "player");
  t = E.offerToClub(E.startTalk({ key: p.key, listing: l, date: TODAY }), l, p, { form: "buy", value: l.ask * 0.3 });
  assert.equal(t.stage, "dead");
  assert.equal(E.talkBlockedUntil(t), "2026-02-25");
  t = E.offerToClub(E.startTalk({ key: p.key, listing: l, date: TODAY }), l, p, { form: "buy", value: l.ask * 0.84 });
  assert.equal(t.stage, "club");
  assert.equal(t.patience, 2);
  assert.ok(t.counter.value <= l.ask * 1.01);
  E.offerToClub(t, l, p, { form: "buy", value: t.counter.value });
  assert.equal(t.stage, "player");
});

test("clube: três rodadas ruins encerram a conversa", () => {
  const [p, l] = find("sale");
  const t = E.startTalk({ key: p.key, listing: l, date: TODAY });
  let n = 0;
  while (t.stage === "club" && n++ < 10) E.offerToClub(t, l, p, { form: "buy", value: l.ask * 0.84 });
  assert.equal(t.stage, "dead");
  assert.ok(n <= 3);
});

test("repetir a mesma oferta depois de recarregar dá a mesma resposta", () => {
  const [p, l] = find("sale");
  const run = () => E.offerToClub(E.startTalk({ key: p.key, listing: l, date: TODAY }), l, p, { form: "buy", value: l.ask * 0.9 });
  assert.deepEqual(run(), run());
});

test("parcelas: metade agora, metade depois, sem perder centavo", () => {
  assert.deepEqual(E.dealCost({ value: 9_999_999, installments: 2 }), { now: 5_000_000, later: 4_999_999 });
  assert.deepEqual(E.dealCost({ value: 10e6, installments: 1 }, 1e6), { now: 11e6, later: 0 });
});

test("jogador: aceita o que pede, não vem para clube muito mais fraco", () => {
  const [p, l] = find("sale");
  const t = E.offerToClub(E.startTalk({ key: p.key, listing: l, date: TODAY }), l, p, { form: "buy", value: l.ask });
  const d = E.playerDemand(t, l, p, { avgOvr: 80 });
  const ok = E.offerToPlayer(structuredClone(t), l, p, { avgOvr: 80 }, { wage: d.wage, months: 36 });
  assert.equal(ok.stage, "done");
  assert.equal(ok.contract.wage, d.wage);
  const no = E.offerToPlayer(structuredClone(t), l, p, { avgOvr: 66 }, { wage: d.wage * 9, months: 36 });
  assert.equal(no.stage, "dead");
});

test("pré-contrato: pula o clube, cobra luvas e o jogador chega no fim do contrato", () => {
  const [p, l] = find("pre");
  const t = E.startTalk({ key: p.key, listing: l, date: TODAY });
  assert.equal(t.stage, "player");
  assert.ok(E.playerDemand(t, l, p, { avgOvr: 80 }).signing > 0);
  const squad = squadOf();
  const coach = coachOf();
  E.ensureMarketState(coach).preContracts.push({ key: p.key, player: me(1, { name: "Novo" }), from: "Outro", arrives: "2026-07-01", contract: { wage: 90000, months: 36 } });
  coach.currentDate = "2026-06-30";
  assert.equal(E.processMarketTick(coach, squad).length, 0);
  coach.currentDate = "2026-07-03";
  assert.deepEqual(E.processMarketTick(coach, squad).map((n) => n.kind), ["arrival"]);
  const novo = squad.at(-1);
  assert.equal(novo.name, "Novo");
  assert.equal(novo.id, 21);
  assert.ok(coach.signedPlayers.includes(p.key));
  assert.equal(E.processMarketTick(coach, squad).length, 0, "não chega duas vezes");
});

test("empréstimo de saída: sai do elenco, joga, volta uma vez e o id não se repete", () => {
  const coach = coachOf();
  const squad = squadOf();
  E.ensureMarketState(coach);
  E.sendOnLoan(coach, squad, { playerId: 20, from: "Outro", option: 0 });
  assert.equal(squad.length, 19);
  assert.equal(E.nextPlayerId(squad, coach), 21);
  coach.currentDate = "2026-06-01";
  E.processMarketTick(coach, squad);
  const l = coach.market.loansOut[0];
  assert.ok(l.games > 5 && l.noteSum / l.games > 5.5 && l.noteSum / l.games < 8);
  coach.currentDate = "2026-08-01";
  assert.deepEqual(E.processMarketTick(coach, squad).map((n) => n.kind), ["loanBack"]);
  assert.equal(squad.filter((p) => p.id === 20).length, 1);
  assert.equal(coach.market.loansOut.length, 0);
});

test("empréstimo de chegada: vai embora no prazo, ou fica se o elenco está no mínimo", () => {
  const coach = coachOf({ signedPlayers: ["a#1"], currentDate: "2026-07-01" });
  const squad = [...squadOf(), me(50, { loan: { key: "a#1", from: "Dono", until: "2026-06-30", option: 0 } })];
  E.processMarketTick(coach, squad, { canLeave: () => false });
  assert.equal(squad.at(-1).loan.until, "2026-07-31");
  coach.currentDate = "2026-08-01";
  assert.deepEqual(E.processMarketTick(coach, squad).map((n) => n.kind), ["loanEnd"]);
  assert.equal(squad.length, 20);
  assert.deepEqual(coach.signedPlayers, []);
});

test("2ª parcela sai do caixa uma única vez no mês certo", () => {
  const coach = coachOf();
  E.ensureMarketState(coach).payables.push({ name: "X", amount: 5e6, month: 2026 * 12 + 6 });
  coach.currentDate = "2026-06-28";
  E.processMarketTick(coach, squadOf());
  assert.equal(coach.budget, 50e6);
  coach.currentDate = "2026-07-02";
  E.processMarketTick(coach, squadOf());
  E.processMarketTick(coach, squadOf());
  assert.equal(coach.budget, 45e6);
});

test("propostas: preço baixo atrai mais, emprestado não recebe, prazo respeita a janela", () => {
  const cheap = { ...me(3), transferStatus: "transfer", askPrice: 8e6 };
  const dear = { ...me(4), transferStatus: "transfer", askPrice: 30e6 };
  assert.ok(E.saleInterest(cheap) > E.saleInterest(dear));
  const clubs = [{ name: "Clube A", file: "a.json", ovr: 78 }, { name: "Clube B", file: "b.json", ovr: 77 }];
  // Sorteio diário (chance semanal composta em 7 dias): 4 jogadores baratos em
  // 31 dias esperam ~10 propostas (45% por semana cada).
  const cheaps = [3, 6, 7, 8].map((id) => ({ ...me(id), transferStatus: "transfer", askPrice: 8e6 }));
  let got = 0;
  for (let d = 1; d <= 31; d++) {
    const coach = coachOf({ currentDate: `2026-01-${String(d).padStart(2, "0")}` });
    E.ensureMarketState(coach);
    const list = E.rollProposals(coach, [...cheaps, { ...me(5), transferStatus: "transfer", loan: {} }], clubs);
    assert.ok(list.every((p) => p.playerId !== 5 && p.deadline <= "2026-01-31"));
    got += list.length;
  }
  assert.ok(got > 3 && got < 20, `${got} propostas em 31 dias`);
  assert.equal(E.rollProposals(coachOf({ currentDate: "2026-04-01" }), [cheap], clubs).length, 0);
});

test("contraproposta de venda: aceita até o limite, encerra quando passa muito", () => {
  const mk = () => ({ id: 7, from: "A", value: 10e6, patience: 3, round: 1, log: [{ who: "club", value: 10e6 }] });
  const a = mk();
  assert.equal(E.counterProposal(a, 10.5e6, TODAY), "aceito");
  assert.equal(a.value, 10.5e6);
  const b = mk();
  assert.equal(E.counterProposal(b, 50e6, TODAY), "longe");
  assert.ok(b.value >= 10e6);
  assert.equal(E.counterProposal(b, 50e6, TODAY), "encerrada");
});

test("migração: save antigo ganha coach.market e as propostas antigas ganham prazo", () => {
  const coach = { currentDate: TODAY, proposals: [{ id: 1, playerId: 2, from: "A", value: 5, type: "Compra", date: "2026-01-20" }] };
  const m = E.ensureMarketState(coach);
  assert.equal(m.schema, E.MARKET_SCHEMA);
  assert.deepEqual([m.watch, m.preContracts, m.loansOut, m.payables, m.history], [[], [], [], [], []]);
  assert.equal(coach.proposals[0].patience, 3);
  assert.equal(coach.proposals[0].deadline, "2026-02-03");
  const once = structuredClone(coach);
  E.ensureMarketState(coach);
  assert.deepEqual(coach, once, "rodar de novo não muda nada");
});

test("vs titular: compara com o pior titular da posição e aponta as duas mais fracas", () => {
  const squad = [me(1, { aptitude: ["GOL"], ovr: 85 }), me(2, { aptitude: ["ZE"], ovr: 80 }), me(3, { aptitude: ["ZD"], ovr: 74 }), me(12, { aptitude: ["ZAG"], ovr: 90 })];
  const lv = E.starterLevels(squad);
  assert.equal(lv.ZAG, 74);
  assert.equal(lv.GOL, 85);
  assert.equal(lv.CA, null);
  assert.equal(E.weakestPositions(lv).length, 2);
});

test("movimentações: estáveis, sem repetir jogador e só com a janela aberta", () => {
  const clubs = index.clubs.map(([file, name, league, ovr]) => ({ file, name, league, ovr }));
  const players = index.players.map(([c, id, name, age, ovr, , value]) => ({ key: `${clubs[c].file}#${id}`, name, age, ovr, value, club: clubs[c].file, clubName: clubs[c].name, league: clubs[c].league }));
  const a = E.worldTransfers(players, clubs, TODAY, "eu");
  assert.deepEqual(a, E.worldTransfers(players, clubs, TODAY, "eu"));
  assert.equal(new Set(a.map((t) => t.key)).size, a.length);
  assert.ok(a.every((t) => t.from !== t.to));
  assert.deepEqual(E.worldTransfers(players, clubs, "2026-01-25", "eu"), a.filter((t) => t.date <= "2026-01-25"), "o passado não muda");
  assert.equal(E.worldTransfers(players, clubs, "2026-04-10", "eu").length, 0);
});

test("movimentações: contratar alguém não reescreve os negócios já anunciados", () => {
  const clubs = index.clubs.map(([file, name, league, ovr]) => ({ file, name, league, ovr }));
  const players = index.players.map(([c, id, name, age, ovr, , value]) => ({ key: `${clubs[c].file}#${id}`, name, age, ovr, value, club: clubs[c].file, clubName: clubs[c].name, league: clubs[c].league }));
  const before = E.worldTransfers(players, clubs, TODAY, "eu");
  const mine = players.find((p) => p.ovr >= 70 && !before.some((t) => t.key === p.key)).key;
  assert.deepEqual(E.worldTransfers(players, clubs, TODAY, "eu", { skipKeys: new Set([mine]) }), before);
  const out = E.worldTransfers(players, clubs, TODAY, "eu", { skipKeys: new Set([before[3].key]) });
  assert.deepEqual(out, before.filter((t) => t.key !== before[3].key));
});

test("janela fechou: conversa de compra cai, pré-contrato continua", () => {
  const coach = coachOf({ currentDate: "2026-08-20" });
  const m = E.ensureMarketState(coach);
  m.talks.a = E.startTalk({ key: "a", listing: { status: "sale" }, date: "2026-08-20" });
  m.talks.b = E.startTalk({ key: "b", listing: { status: "pre" }, date: "2026-08-20" });
  E.processMarketTick(coach, squadOf());
  assert.deepEqual(Object.keys(m.talks), ["a", "b"]);
  coach.currentDate = "2026-12-05";
  E.processMarketTick(coach, squadOf());
  assert.deepEqual(Object.keys(m.talks), ["b"]);
});

test("emprestado volta com o contrato que correu", () => {
  const coach = coachOf();
  const squad = squadOf();
  squad[15].contractMonths = 14;
  squad[16].contractMonths = 3;
  for (const i of [16, 15]) E.sendOnLoan(coach, squad, { playerId: squad[i].id, from: "Outro" });
  coach.currentDate = "2026-07-01";
  E.processMarketTick(coach, squad);
  assert.equal(squad.find((p) => p.name === "J16").contractMonths, 8);
  assert.equal(squad.find((p) => p.name === "J17").contractMonths, 1);
});

test("índice do Mercado está em dia com data/teams", () => {
  const { buildMarketIndex, serialize } = createRequire(import.meta.url)("./build_market_index.js");
  const cur = fs.readFileSync(path.join(root, "data/marketIndex.json"), "utf8").replace(/\r\n/g, "\n");
  assert.equal(cur === serialize(buildMarketIndex()), true, "rode node build_tools/build_market_index.js");
});
