import test from "node:test";
import assert from "node:assert/strict";
import {
  advanceDeals, addDays, canWaitDay, draftPurchase, findDeal, moneyText, niceStep, pendingDeals, projectBudget,
  refusedOffers, respond, upfront, waitOneDay, windowEnd, ANSWER_DAYS, GOAL_MATCHES, ROUNDS,
} from "../script/core/dealDesk.js";
import { marketBudget } from "../script/core/transferEngine.js";
import { advanceAfterMatch } from "../script/core/fifaCalendar.js";
import { getPlayerMonthlyWage } from "../script/core/financeEngine.js";
import { setCareerSeed } from "../script/core/rng.js";

const POS = ["GOL", "LD", "ZE", "ZD", "LE", "VOL", "MC", "MEI", "PE", "CA", "PD", "GOL", "PD", "MC", "ZE", "CA"];
const makeSquad = () => POS.map((pos, i) => ({
  id: i + 1, name: `J${i + 1}`, aptitude: [pos], ovr: 80 - (i > 10 ? 8 : 0), baseOvr: 80 - (i > 10 ? 8 : 0), age: 25,
  marketValue: 10_000_000, contractMonths: 24, status: i < 11 ? "titular" : "reserva", group: "principal", matchesPlayed: 0,
}));
const makeCoach = (extra = {}) => ({ currentDate: "2026-01-08", calendarType: "br", teamName: "Vasco", budget: 40_000_000, transferBudget: 20_000_000, transactions: [], ...extra });
const offer = (extra = {}) => ({ id: 77, playerId: 11, playerName: "J11", from: "Sporting", value: 10_000_000, type: "Compra", date: "2026-01-08", ...extra });
const target = (extra = {}) => ({ id: 5, name: "Alvo", aptitude: ["PE"], ovr: 79, age: 24, marketValue: 10_000_000, clubName: "Bahia", clubFile: "bahia.json", number: 7, ...extra });
const cash = (value, extra = {}) => ({ value, form: "cash", payment: "one", extra: { id: "none" }, ...extra });
const forward = (coach, squad, n = 1) => { coach.currentDate = addDays(coach.currentDate, n); return advanceDeals(coach, squad); };
test.beforeEach(() => setCareerSeed(1234));

test("proposta recebida dá 3 dias, vale no último dia e vence depois", () => {
  const squad = makeSquad(), coach = makeCoach({ proposals: [offer()] });
  advanceDeals(coach, squad);
  assert.equal(coach.dealDesk.deals[0].deadline, "2026-01-11");
  assert.equal(coach.proposals[0].deadline, "2026-01-11");
  forward(coach, squad, ANSWER_DAYS);
  assert.equal(pendingDeals(coach).length, 1);
  const out = forward(coach, squad);
  assert.equal(coach.dealDesk.deals.length, 0);
  assert.equal(coach.proposals.length, 0);
  assert.match(out.messages[0].title, /Prazo vencido/);
});

test("proposta de save antigo ganha 3 dias a partir de agora", () => {
  const coach = makeCoach({ proposals: [offer({ date: "2025-08-01" })] });
  advanceDeals(coach, makeSquad());
  assert.equal(coach.dealDesk.deals[0].deadline, "2026-01-11");
});

test("sincronizar duas vezes no mesmo dia não muda nada", () => {
  const squad = makeSquad(), coach = makeCoach({ proposals: [offer()] });
  assert.equal(advanceDeals(coach, squad).changed, true);
  const snap = JSON.stringify(coach);
  assert.equal(advanceDeals(coach, squad).changed, false);
  assert.equal(JSON.stringify(coach), snap);
  assert.equal(advanceDeals(makeCoach(), squad).changed, false);
});

test("recusar tira o clube da mesa só até o fim da janela e guarda o histórico", () => {
  const squad = makeSquad(), coach = makeCoach({ proposals: [offer()] });
  advanceDeals(coach, squad);
  respond(coach, squad, coach.dealDesk.deals[0], "reject");
  coach.proposals.push(offer({ id: 78 }));
  forward(coach, squad);
  assert.equal(coach.proposals.length, 0, "o mesmo clube não volta nesta janela");
  coach.proposals.push(offer({ id: 79, from: "Porto" }));
  forward(coach, squad);
  assert.equal(coach.proposals.length, 1, "outro clube pode");
  assert.equal(refusedOffers(coach, "sporting")[0].value, 10_000_000);
  coach.currentDate = "2026-07-02";
  coach.proposals = [offer({ id: 80, date: "2026-07-02" })];
  advanceDeals(coach, squad);
  assert.equal(coach.proposals.length, 1, "na janela seguinte ele volta");
});

test("proposta apagada pelo Inbox vale como recusa", () => {
  const squad = makeSquad(), coach = makeCoach({ proposals: [offer()] });
  advanceDeals(coach, squad);
  coach.proposals = [];
  advanceDeals(coach, squad);
  assert.equal(coach.dealDesk.deals.length, 0);
  assert.equal(coach.dealDesk.blocks[0].club, "Sporting");
});

test("aceitar vende, paga uma vez e tira os outros interessados", () => {
  const squad = makeSquad(), coach = makeCoach({ proposals: [offer(), offer({ id: 78, from: "Porto" })] });
  advanceDeals(coach, squad);
  const deal = coach.dealDesk.deals[0];
  assert.ok(respond(coach, squad, deal, "accept").ok);
  assert.equal(coach.budget, 50_000_000);
  assert.equal(squad.some((p) => p.id === 11), false);
  assert.equal(squad[10].status, "titular");
  assert.equal(coach.dealDesk.deals.length + coach.proposals.length, 0);
  assert.equal(respond(coach, squad, deal, "accept").ok, false);
  assert.equal(coach.budget, 50_000_000);
});

test("a resposta só chega no dia seguinte e pedido impossível gasta a paciência", () => {
  const squad = makeSquad(), coach = makeCoach({ proposals: [offer()] });
  advanceDeals(coach, squad);
  const deal = coach.dealDesk.deals[0];
  respond(coach, squad, deal, "counter", cash(15_000_000));
  assert.equal(coach.proposals.length, 0, "enquanto espera, não pede resposta");
  assert.equal(advanceDeals(coach, squad).messages.length, 0);
  assert.equal(respond(coach, squad, deal, "accept").ok, false, "não responde duas vezes");
  forward(coach, squad);
  assert.equal(deal.state, "yours");
  assert.equal(deal.patience, ROUNDS - 1);
  assert.ok(["lg", "pt"].includes(deal.steps[1].signal));
  assert.equal(coach.proposals[0].id, 77);
  for (let i = 0; i < 2; i++) { respond(coach, squad, deal, "counter", cash(15_000_000)); forward(coach, squad); }
  assert.equal(findDeal(coach, deal.id), null);
  assert.ok(squad.some((p) => p.id === 11));
});

test("contraproposta dentro do teto fecha a venda na resposta", () => {
  const squad = makeSquad(), coach = makeCoach({ proposals: [offer()] });
  advanceDeals(coach, squad);
  respond(coach, squad, coach.dealDesk.deals[0], "counter", cash(10_300_000));
  const out = forward(coach, squad);
  assert.equal(out.squadChanged, true);
  assert.equal(coach.budget, 50_300_000);
});

test("elenco no mínimo não perde jogador", () => {
  const squad = makeSquad().slice(0, 11), coach = makeCoach({ proposals: [offer()] });
  advanceDeals(coach, squad);
  assert.equal(respond(coach, squad, coach.dealDesk.deals[0], "accept").ok, false);
  assert.equal(squad.length, 11);
  assert.equal(coach.budget, 40_000_000);
});

test("empréstimo não vende: o jogador volta no fim da temporada", () => {
  const squad = makeSquad(), coach = makeCoach({ proposals: [offer({ type: "Empréstimo", value: 2_000_000 })] });
  advanceDeals(coach, squad);
  respond(coach, squad, coach.dealDesk.deals[0], "accept");
  assert.equal(coach.budget, 42_000_000);
  assert.equal(coach.dealDesk.loans[0].until, "2026-12-31");
  coach.currentDate = "2027-01-01";
  advanceDeals(coach, squad);
  const back = squad.find((p) => p.name === "J11");
  assert.equal(back.age, 26);
  assert.equal(back.contractMonths, 12);
  assert.equal(coach.dealDesk.loans.length, 0);
});

function signedPurchase(terms = cash(12_500_000)) {
  const squad = makeSquad(), coach = makeCoach();
  const { deal } = draftPurchase(coach, target());
  assert.equal(coach.dealDesk.deals.length, 0, "abrir a tela não grava negociação");
  respond(coach, squad, deal, "counter", terms);
  forward(coach, squad);
  assert.equal(deal.stage, "player");
  return { squad, coach, deal };
}

test("compra: clube, depois jogador; só paga no acerto e grava o contrato", () => {
  const { squad, coach, deal } = signedPurchase(cash(12_500_000, { payment: "two" }));
  assert.equal(coach.budget, 40_000_000);
  assert.equal(deal.deadline, addDays(coach.currentDate, 4));
  const { wage, years, role } = deal.demand;
  assert.ok(respond(coach, squad, deal, "accept").ok);
  const p = squad.find((x) => x.name === "Alvo");
  assert.equal(coach.budget, 40_000_000 - 6_250_000);
  assert.equal(p.contractMonths, years * 12);
  assert.equal(p.promisedRole, role);
  assert.ok(Math.abs(getPlayerMonthlyWage(p) - wage) <= 1, "salário combinado entra na folha");
  assert.ok(draftPurchase(coach, target()).error);
  coach.currentDate = "2026-07-10";
  advanceDeals(coach, squad);
  assert.equal(coach.budget, 40_000_000 - 12_500_000, "a 2ª parcela é paga uma vez");
  advanceDeals(coach, squad);
  assert.equal(coach.budget, 27_500_000);
});

test("baixar o pedido do empresário não baixa o piso dele", () => {
  const { squad, coach, deal } = signedPurchase();
  const low = { ...deal.demand, wage: Math.round(deal.firstWage * 0.75) };
  respond(coach, squad, deal, "counter", low);
  forward(coach, squad);
  assert.equal(deal.state, "yours");
  respond(coach, squad, deal, "counter", low);
  forward(coach, squad);
  assert.equal(squad.some((p) => p.name === "Alvo"), false);
});

test("acima da verba e do caixa pode, acima do crédito não", () => {
  const over = signedPurchase();
  over.coach.transferBudget = 1_000_000;
  assert.ok(respond(over.coach, over.squad, over.deal, "accept").ok);
  const red = signedPurchase();
  red.coach.budget = 1_000_000;
  assert.ok(respond(red.coach, red.squad, red.deal, "accept").ok);
  assert.equal(red.coach.budget, 1_000_000 - upfront(red.deal.fee), "o caixa fica no vermelho");
  assert.ok(red.coach.budget < 0);
  const broke = signedPurchase();
  broke.coach.budget = 0;
  const { credit } = marketBudget(broke.coach, broke.squad);
  broke.coach.budget = upfront(broke.deal.fee) - credit - 1; // falta 1 para o crédito cobrir
  assert.equal(respond(broke.coach, broke.squad, broke.deal, "accept").ok, false);
  assert.equal(broke.squad.some((p) => p.name === "Alvo"), false);
  assert.ok(findDeal(broke.coach, broke.deal.id));
});

test("bônus por metas: paga com 20 jogos, mesmo com a contagem zerando", () => {
  const { squad, coach, deal } = signedPurchase(cash(12_500_000, { extra: { id: "bonus", amount: 500_000 } }));
  respond(coach, squad, deal, "accept");
  const p = squad.find((x) => x.name === "Alvo");
  const before = coach.budget;
  p.matchesPlayed = GOAL_MATCHES - 5;
  forward(coach, squad);
  assert.equal(coach.budget, before);
  p.matchesPlayed = 5;
  forward(coach, squad);
  assert.equal(coach.budget, before - 500_000);
  forward(coach, squad);
  assert.equal(coach.budget, before - 500_000);
});

test("porcentagem de venda futura é cobrada da venda feita por qualquer tela", () => {
  const { squad, coach, deal } = signedPurchase(cash(12_500_000, { extra: { id: "sellOn", pct: 10 } }));
  respond(coach, squad, deal, "accept");
  squad.splice(squad.findIndex((p) => p.name === "Alvo"), 1);
  coach.budget += 8_000_000;
  coach.transactions.push({ type: "revenue", category: "transfers", desc: "Venda de Alvo (mercado)", amount: 8_000_000 });
  const before = coach.budget;
  advanceDeals(coach, squad);
  assert.equal(coach.budget, before - 800_000);
});

test("fim da janela encerra o que ficou aberto; resposta já enviada ainda vale", () => {
  const squad = makeSquad(), coach = makeCoach({ currentDate: "2026-02-28", proposals: [offer({ date: "2026-02-28" }), offer({ id: 78, playerId: 9, playerName: "J9", date: "2026-02-28" })] });
  advanceDeals(coach, squad);
  respond(coach, squad, coach.dealDesk.deals[0], "counter", cash(10_300_000));
  forward(coach, squad);
  assert.equal(squad.some((p) => p.id === 11), false);
  assert.equal(squad.some((p) => p.id === 9), true);
  assert.equal(coach.dealDesk.deals.length, 0);
});

test("esperar um dia não aumenta a temporada nem pula o fechamento do mês", () => {
  const run = (types, waits) => {
    const c = { currentDate: "2026-01-01", weekDayOffset: 0 };
    types.forEach((type, i) => {
      if (waits) while (waitOneDay(c, type)); // espera o máximo permitido
      c.currentDate = addDays(c.currentDate, advanceAfterMatch(c, type).days);
    });
    return c.currentDate;
  };
  const types = ["league", "cup", "league", "league", "continental", "league"];
  assert.equal(run(types, true), run(types, false));
  assert.equal(canWaitDay({ currentDate: "2026-01-01" }, null), false);
  const c = { currentDate: "2026-01-31" };
  waitOneDay(c, "league");
  assert.equal(c.currentDate, "2026-02-01");
  assert.equal(c.lastClosedMonthIdx, 2026 * 12);
});

test("mesma semente, mesma resposta", () => {
  const run = () => {
    const squad = makeSquad(), coach = makeCoach({ proposals: [offer()] });
    advanceDeals(coach, squad);
    respond(coach, squad, coach.dealDesk.deals[0], "counter", cash(12_000_000));
    forward(coach, squad);
    return JSON.stringify(coach.dealDesk.deals);
  };
  assert.equal(run(), run());
});

test("valores, passos e janela", () => {
  assert.equal(moneyText(48_000_000), "€48 mi");
  assert.equal(moneyText(9_500_000), "€9,5 mi");
  assert.equal(moneyText(-180_000), "−€180 mil");
  assert.equal(niceStep(48_000_000), 500_000);
  assert.equal(windowEnd("2026-01-08", "br"), "2026-02-28");
  assert.equal(windowEnd("2026-07-01", "eu"), "2026-08-31");
  assert.equal(windowEnd("2026-04-01", "br"), null);
  assert.equal(upfront({ value: 100, form: "loanOption" }), 10);
  assert.equal(projectBudget(makeCoach(), -5_000_000).verba, 15_000_000);
});

test("sem elenco carregado, a mesa e as propostas ficam como estão", () => {
  const squad = makeSquad(), coach = makeCoach({ proposals: [offer()] });
  advanceDeals(coach, squad);
  const before = JSON.stringify(coach);
  assert.equal(advanceDeals(coach, []).changed, false);
  assert.equal(JSON.stringify(coach), before);
});
