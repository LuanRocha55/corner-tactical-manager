// Ligação do Mercado (transferEngine.js) com a mesa de negociação (dealDesk.js):
// um prazo só, uma volta de empréstimo só, preço da lista respeitado e ids únicos.
import test from "node:test";
import assert from "node:assert/strict";

globalThis.localStorage ||= { getItem: () => null, setItem() {}, removeItem() {} };
const E = await import("../script/core/transferEngine.js");
const D = await import("../script/core/dealDesk.js");
const { setCareerSeed } = await import("../script/core/rng.js");

const makeSquad = () => Array.from({ length: 20 }, (_, i) => ({
  id: i + 1, name: `J${i + 1}`, number: i + 1, aptitude: [i === 0 || i === 19 ? "GOL" : "MC"], ovr: 78, age: 25,
  marketValue: 10e6, contractMonths: 24, status: i < 11 ? "titular" : "reserva", stats: {},
}));
const makeCoach = (extra = {}) => {
  const coach = { currentDate: "2026-01-08", calendarType: "br", teamName: "Meu Clube", budget: 80e6, transferBudget: 60e6, transactions: [], proposals: [], ...extra };
  E.ensureMarketState(coach);
  return coach;
};
const proposal = (extra = {}) => ({ id: 77, playerId: 15, playerName: "J15", from: "Sporting", value: 700_000, type: "Empréstimo com opção", option: 10.5e6, date: "2026-01-08", ...extra });
const target = (extra = {}) => ({ id: 5, name: "Alvo", aptitude: ["MC"], ovr: 78, age: 25, marketValue: 10e6, clubName: "Bahia", clubFile: "bahia.json", number: 7, marketAsk: 15e6, marketStatus: "none", ...extra });
const cash = (value) => ({ value, form: "cash", payment: "one", extra: { id: "none" } });
test.beforeEach(() => setCareerSeed(1234));

test("proposta na mesa vence uma vez só, pela mesa", () => {
  const squad = makeSquad(), coach = makeCoach({ proposals: [proposal()] });
  D.advanceDeals(coach, squad);
  assert.equal(coach.proposals[0].deadline, coach.dealDesk.deals[0].deadline);
  coach.currentDate = "2026-01-15";
  E.processMarketTick(coach, squad);
  assert.equal(coach.proposals.length, 1, "o Mercado não apaga antes da mesa");
  const out = D.advanceDeals(coach, squad);
  assert.deepEqual(out.messages.map((m) => /Prazo vencido/.test(m.title)), [true]);
  assert.equal(coach.dealDesk.refused.length, 0, "vencer não conta como recusa");
});

test("empréstimo com opção mantém a taxa e a opção, e o jogador volta uma vez", () => {
  const squad = makeSquad(), coach = makeCoach({ proposals: [proposal()] });
  D.advanceDeals(coach, squad);
  assert.ok(D.respond(coach, squad, coach.dealDesk.deals[0], "accept").ok);
  assert.equal(coach.budget, 80e6 + 700_000);
  assert.equal(coach.dealDesk.loans[0].option, 10.5e6);
  assert.equal(coach.market.loansOut.length, 0);
  assert.equal(coach.market.history[0].type, "Empréstimo com opção");
  coach.dealDesk.loans[0].option = 0; // sem a opção, a volta é certa
  coach.currentDate = "2027-01-02";
  for (let i = 0; i < 2; i++) {
    E.processMarketTick(coach, squad);
    D.advanceDeals(coach, squad);
  }
  assert.equal(squad.filter((p) => p.name === "J15").length, 1);
});

test("id novo não repete o de quem está emprestado pela mesa", () => {
  const squad = makeSquad(), coach = makeCoach({ proposals: [proposal({ playerId: 20, playerName: "J20" })] });
  D.advanceDeals(coach, squad);
  assert.ok(D.respond(coach, squad, coach.dealDesk.deals[0], "accept").ok);
  assert.equal(E.nextPlayerId(squad, coach), 21);
});

test("compra segue o preço da lista: valor de mercado não basta, preço pedido fecha", () => {
  const tryBuy = (value) => {
    const squad = makeSquad(), coach = makeCoach();
    const { deal } = D.draftPurchase(coach, target());
    D.respond(coach, squad, deal, "counter", cash(value));
    coach.currentDate = "2026-01-09";
    D.advanceDeals(coach, squad);
    return { squad, coach, deal };
  };
  const low = tryBuy(10e6).deal;
  assert.equal(low.stage, "club");
  assert.ok(low.offer.value > 10e6 && low.offer.value <= 15e6, "a contraproposta não passa do preço pedido");
  const { squad, coach, deal } = tryBuy(15e6);
  assert.equal(deal.stage, "player");
  assert.ok(D.respond(coach, squad, deal, "accept").ok);
  const p = squad.find((x) => x.name === "Alvo");
  assert.ok(!("marketAsk" in p) && !("marketStatus" in p));
  assert.deepEqual([coach.market.history[0].name, coach.market.history[0].value], ["Alvo", 15e6]);
  assert.ok(coach.signedPlayers.includes("bahia.json#5"), "sai da lista do Mercado");
});
