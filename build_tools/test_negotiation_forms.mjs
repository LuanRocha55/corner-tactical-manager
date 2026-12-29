// Empréstimo de chegada e pré-contrato pela mesa de negociação (dealDesk.js),
// com rodadas e resposta no dia seguinte, como a compra definitiva.
import test from "node:test";
import assert from "node:assert/strict";

globalThis.localStorage ||= { getItem: () => null, setItem() {}, removeItem() {} };
const D = await import("../script/core/dealDesk.js");
const E = await import("../script/core/transferEngine.js");
const { setCareerSeed } = await import("../script/core/rng.js");

const POS = ["GOL", "LD", "ZE", "ZD", "LE", "VOL", "MC", "MEI", "PE", "CA", "PD", "GOL", "PD", "MC", "ZE", "CA"];
const makeSquad = () => POS.map((pos, i) => ({
  id: i + 1, name: `J${i + 1}`, number: i + 1, aptitude: [pos], ovr: 80 - (i > 10 ? 8 : 0), baseOvr: 80 - (i > 10 ? 8 : 0), age: 25,
  marketValue: 10_000_000, contractMonths: 24, status: i < 11 ? "titular" : "reserva", group: "principal", matchesPlayed: 0,
}));
const makeCoach = (extra = {}) => {
  const coach = { currentDate: "2026-01-08", calendarType: "br", teamName: "Vasco", budget: 40_000_000, transferBudget: 20_000_000, transactions: [], proposals: [], ...extra };
  E.ensureMarketState(coach);
  return coach;
};
const target = (extra = {}) => ({ id: 5, name: "Alvo", aptitude: ["PE"], ovr: 79, age: 24, marketValue: 10_000_000, clubName: "Bahia", clubFile: "bahia.json", number: 7, marketAsk: 12_000_000, marketStatus: "loan", ...extra });
// Contrato até junho de 2026: chega em 01/07/2026.
const listing = (extra = {}) => ({ loanFee: 600_000, optionValue: 11_500_000, wage: 45_000, endMonth: 2026 * 12 + 5, ...extra });
const forward = (coach, squad, n = 1) => { coach.currentDate = D.addDays(coach.currentDate, n); return D.advanceDeals(coach, squad); };
const loanTerms = (value, form = "loan") => ({ value, form, payment: "one", extra: { id: "none" } });
test.beforeEach(() => setCareerSeed(1234));

test("empréstimo: o clube responde no dia seguinte e o jogador chega até o fim da temporada", () => {
  const squad = makeSquad(), coach = makeCoach();
  const { deal } = D.draftPurchase(coach, target(), { form: "loan", listing: listing(), squad });
  assert.equal(deal.form, "loan");
  assert.equal(D.clubAsk(deal), 600_000, "parte da taxa da lista");
  assert.ok(D.respond(coach, squad, deal, "counter", loanTerms(600_000)).ok);
  assert.equal(deal.state, "waiting");
  assert.equal(deal.replyDue, "2026-01-09");
  assert.equal(D.advanceDeals(coach, squad).changed, false, "no mesmo dia não há resposta");
  const out = forward(coach, squad);
  assert.equal(deal.stage, "player");
  assert.equal(deal.demand.years, 0, "empréstimo não tem anos de contrato");
  assert.match(out.messages[0].title, /aceitou/);
  const before = coach.budget;
  const res = D.respond(coach, squad, deal, "accept");
  assert.ok(res.ok, res.reason);
  const p = squad.find((x) => x.dealId === deal.id);
  assert.equal(p.loan.until, "2026-12-31");
  assert.equal(p.loan.option, 0);
  assert.equal(p.loan.from, "Bahia");
  assert.equal(p.loan.key, deal.key);
  assert.equal(p.contractMonths, 12);
  assert.equal(before - coach.budget, 600_000, "paga só a taxa");
  assert.equal(coach.market.history[0].type, "Empréstimo");
  assert.ok(coach.signedPlayers.includes(deal.key));
  assert.equal(coach.dealDesk.deals.length, 0);
});

test("empréstimo com opção: a forma se escolhe na 1ª oferta e o preço da opção vem da lista", () => {
  const squad = makeSquad(), coach = makeCoach();
  const { deal } = D.draftPurchase(coach, target(), { form: "loan", listing: listing(), squad });
  assert.equal(D.respond(coach, squad, deal, "counter", loanTerms(480_000, "loanOption")).ok, true);
  assert.equal(deal.form, "loanOption");
  assert.equal(D.clubAsk(deal), 480_000, "com opção o clube pede 80% da taxa");
  forward(coach, squad);
  assert.equal(deal.stage, "player");
  assert.ok(D.respond(coach, squad, deal, "accept").ok);
  const p = squad.find((x) => x.dealId === deal.id);
  assert.equal(p.loan.option, 11_500_000);
  assert.equal(coach.market.history[0].type, "Empréstimo com opção");
});

test("empréstimo: pedido baixo gasta paciência e o clube nunca pede mais que a lista", () => {
  const squad = makeSquad(), coach = makeCoach();
  const { deal } = D.draftPurchase(coach, target(), { form: "loan", listing: listing(), squad });
  D.respond(coach, squad, deal, "counter", loanTerms(200_000));
  forward(coach, squad);
  assert.equal(deal.stage, "club");
  assert.equal(deal.patience, 2);
  assert.ok(deal.offer.value <= 600_000);
  assert.equal(deal.offer.form, "loan");
  assert.equal(deal.steps.at(-1).form, "loan");
});

test("empréstimo e compra seguem fechados com a janela fechada", () => {
  const coach = makeCoach({ currentDate: "2026-04-10" });
  assert.match(D.draftPurchase(coach, target(), { form: "loan", listing: listing() }).error, /janela/);
  assert.match(D.draftPurchase(coach, target()).error, /janela/);
  assert.match(D.draftPurchase(makeCoach(), target(), { form: "loan" }).error, /dados do Mercado/);
});

test("pré-contrato: assina com a janela fechada, paga as luvas e entra em preContracts", () => {
  const squad = makeSquad(), coach = makeCoach({ currentDate: "2026-04-10" });
  const { deal, error } = D.draftPurchase(coach, target({ marketStatus: "pre" }), { form: "pre", listing: listing(), squad });
  assert.ok(deal, error);
  assert.equal(deal.stage, "player", "começa com o jogador");
  assert.equal(deal.state, "draft");
  assert.equal(deal.arrives, "2026-07-01");
  assert.equal(deal.signing, 180_000, "luvas = 4 salários da lista");
  assert.equal(coach.dealDesk.deals.length, 0, "rascunho não entra no save");
  const { wage, years, role } = deal.demand;
  assert.ok(D.respond(coach, squad, deal, "counter", { wage, years, role }).ok);
  assert.equal(deal.state, "waiting");
  assert.equal(D.advanceDeals(coach, squad).changed, false);
  const before = coach.budget;
  const out = forward(coach, squad);
  assert.equal(coach.dealDesk.deals.length, 0, "fechou na resposta, sem cair pela janela fechada");
  assert.match(out.messages[0].title, /Pré-contrato/);
  const pre = coach.market.preContracts[0];
  assert.equal(pre.key, deal.key);
  assert.equal(pre.from, "Bahia");
  assert.equal(pre.arrives, "2026-07-01");
  assert.deepEqual(pre.contract, { wage, months: years * 12, signing: 180_000 });
  assert.equal(before - coach.budget, 180_000);
  assert.ok(coach.transactions.some((t) => t.desc === "Luvas do pré-contrato: Alvo"));
  assert.equal(squad.length, 16, "ainda não chegou");
  assert.match(D.draftPurchase(coach, target(), { form: "pre", listing: listing() }).error, /já fechou/);
  // A chegada é a do Mercado de sempre.
  coach.currentDate = "2026-07-01";
  E.processMarketTick(coach, squad);
  assert.equal(squad.length, 17);
  assert.equal(squad.at(-1).name, "Alvo");
  assert.equal(squad.at(-1).contractMonths, years * 12);
  assert.equal(squad.at(-1).promisedRole, role, "o papel combinado chega com ele");
  assert.equal(coach.market.preContracts.length, 0);
});

test("pré-contrato: pedido do Mercado antigo (+10%) e aceitar assina na hora", () => {
  const squad = makeSquad(), coach = makeCoach();
  const pre = D.draftPurchase(coach, target(), { form: "pre", listing: listing(), squad }).deal;
  const m = pre.market;
  const old = (form) => E.playerDemand({ key: pre.key, date: coach.currentDate, form }, { wage: 45_000 }, { ovr: m.ovr, clubOvr: m.clubOvr }, { avgOvr: m.avgOvr });
  assert.equal(pre.demand.wage, old("pre").wage, "mesmo pedido do motor antigo");
  assert.ok(Math.abs(old("pre").wage - old("loan").wage - 4_500) <= 1_000, "pré-contrato pede 10% da lista a mais");
  const res = D.respond(coach, squad, pre, "accept");
  assert.ok(res.ok, res.reason);
  assert.equal(coach.market.preContracts.length, 1);
  assert.equal(coach.market.preContracts[0].contract.wage, pre.demand.wage);
  assert.equal(coach.dealDesk.deals.length, 0);
});

test("empréstimo: pedido do jogador vem do Mercado antigo, fecha com 97% e não baixa", () => {
  const squad = makeSquad(), coach = makeCoach();
  const { deal } = D.draftPurchase(coach, target(), { form: "loan", listing: listing({ ovr: 79, clubOvr: 78, avgOvr: 78 }), squad });
  D.respond(coach, squad, deal, "counter", loanTerms(600_000));
  forward(coach, squad);
  const old = E.playerDemand({ key: deal.key, date: "2026-01-08", form: "loan" }, { wage: 45_000 }, { ovr: 79, clubOvr: 78 }, { avgOvr: 78 });
  assert.equal(deal.demand.wage, old.wage);
  assert.equal(deal.interest, old.interest);
  const asked = deal.demand.wage;
  D.respond(coach, squad, deal, "counter", { wage: Math.round(asked * 0.9), years: 0, role: deal.demand.role });
  forward(coach, squad);
  assert.equal(deal.stage, "player", "90% não fecha");
  assert.equal(deal.demand.wage, asked, "o pedido não baixa");
  D.respond(coach, squad, deal, "counter", { wage: Math.ceil(asked * 0.97), years: 0, role: deal.demand.role });
  forward(coach, squad);
  assert.ok(squad.some((p) => p.dealId === deal.id), "97% fecha");
});

test("interesse zero: o jogador recusa e a conversa acaba", () => {
  const squad = makeSquad(), coach = makeCoach({ currentDate: "2026-04-10" });
  const strong = listing({ ovr: 92, clubOvr: 85, avgOvr: 76 });
  const { deal } = D.draftPurchase(coach, target(), { form: "pre", listing: strong, squad });
  assert.equal(deal.interest, 0);
  const res = D.respond(coach, squad, deal, "accept");
  assert.equal(res.ok, false);
  assert.equal(res.ended, true);
  assert.match(res.messages[0].desc, /Não quero jogar nesse nível agora/);
  assert.equal(coach.market.preContracts.length, 0);
  assert.equal(coach.dealDesk.deals.length, 0);
  // Pela resposta do dia seguinte também.
  const other = makeCoach({ currentDate: "2026-04-10" });
  const d2 = D.draftPurchase(other, target(), { form: "pre", listing: strong, squad }).deal;
  D.respond(other, squad, d2, "counter", { wage: d2.demand.wage * 2, years: d2.demand.years, role: d2.demand.role });
  const out = forward(other, squad);
  assert.match(out.messages[0].desc, /Não quero jogar nesse nível agora/);
  assert.equal(other.market.preContracts.length, 0);
});

test("pré-contrato encerrado com a janela fechada bloqueia por 30 dias e diz até quando", () => {
  const squad = makeSquad(), coach = makeCoach({ currentDate: "2026-04-10" });
  const { deal } = D.draftPurchase(coach, target(), { form: "pre", listing: listing(), squad });
  D.respond(coach, squad, deal, "counter", { wage: Math.round(deal.demand.wage * 0.5), years: deal.demand.years, role: deal.demand.role });
  forward(coach, squad);
  assert.equal(deal.state, "yours");
  const out = forward(coach, squad, 5); // passa o prazo de resposta
  assert.equal(coach.dealDesk.deals.length, 0);
  const msg = out.messages.find((m) => /Prazo vencido/.test(m.title));
  assert.ok(msg);
  assert.doesNotMatch(msg.longDesc, /próxima janela/);
  assert.match(msg.longDesc, /a partir de/);
  const again = D.draftPurchase(coach, target(), { form: "pre", listing: listing(), squad });
  assert.match(again.error, /a partir de/);
  coach.currentDate = D.addDays("2026-04-16", 29);
  assert.ok(D.draftPurchase(coach, target(), { form: "pre", listing: listing(), squad }).error, "ainda bloqueado no 29º dia");
  coach.currentDate = D.addDays("2026-04-16", 30);
  assert.ok(D.draftPurchase(coach, target(), { form: "pre", listing: listing(), squad }).deal, "libera no 30º dia, como no Mercado antigo");
});

test("pré-contrato recusado por você também bloqueia sem janela", () => {
  const squad = makeSquad(), coach = makeCoach({ currentDate: "2026-04-10" });
  const { deal } = D.draftPurchase(coach, target(), { form: "pre", listing: listing(), squad });
  D.respond(coach, squad, deal, "counter", { wage: Math.round(deal.demand.wage * 0.5), years: deal.demand.years, role: deal.demand.role });
  forward(coach, squad);
  D.respond(coach, squad, deal, "reject");
  assert.equal(coach.dealDesk.blocks[0].until, D.addDays("2026-04-11", 29));
});

test("pré-contrato sem caixa nem crédito não assina", () => {
  const squad = makeSquad(), coach = makeCoach({ currentDate: "2026-04-10", budget: -1e9 });
  const { deal } = D.draftPurchase(coach, target(), { form: "pre", listing: listing(), squad });
  const res = D.respond(coach, squad, deal, "accept");
  assert.equal(res.ok, false);
  assert.equal(coach.market.preContracts.length, 0);
});

test("contraproposta inválida não grava nada", () => {
  const squad = makeSquad(), coach = makeCoach();
  const { deal } = D.draftPurchase(coach, target(), { form: "loan", listing: listing(), squad });
  assert.equal(D.respond(coach, squad, deal, "counter", loanTerms(0)).ok, false);
  assert.equal(D.respond(coach, squad, deal, "counter", loanTerms(500_000, "cash")).ok, false);
  assert.equal(coach.dealDesk.deals.length, 0);
});

test("conversa antiga em market.talks continua na janela antiga; nova vai para a mesa", () => {
  const coach = makeCoach();
  const key = "bahia.json#5";
  assert.equal(E.legacyTalk(coach.market, key), null, "sem conversa, abre a mesa");
  const talk = E.startTalk({ key, listing: { status: "loan", loanFee: 600_000 }, form: "loan", date: coach.currentDate });
  coach.market.talks[key] = talk;
  assert.equal(E.legacyTalk(coach.market, key), null, "conversa sem nenhuma rodada também vai para a mesa");
  talk.log.push({ who: "me", stage: "club", form: "loan", value: 300_000, date: coach.currentDate });
  assert.equal(E.legacyTalk(coach.market, key), talk, "empréstimo em andamento abre a janela antiga");
  const pre = E.startTalk({ key, listing: { status: "pre" }, date: coach.currentDate });
  pre.log.push({ who: "me", stage: "player", wage: 50_000, months: 36, date: coach.currentDate });
  coach.market.talks[key] = pre;
  assert.equal(E.legacyTalk(coach.market, key), pre, "pré-contrato em andamento também");
  coach.market.talks[key] = { ...talk, form: "buy", stage: "club" };
  assert.equal(E.legacyTalk(coach.market, key), null, "compra na etapa do clube já ia para a mesa");
  coach.market.talks[key] = { ...talk, stage: "dead" };
  assert.equal(E.legacyTalk(coach.market, key), null, "conversa encerrada não reabre");
});

test("negociação de save antigo, sem forma, segue como compra definitiva", () => {
  const squad = makeSquad(), coach = makeCoach();
  const { deal } = D.draftPurchase(coach, target({ marketStatus: "sale" }));
  delete deal.form;
  assert.equal(D.formOf(deal), "cash");
  assert.equal(D.clubAsk(deal), 12_000_000);
  assert.equal(D.dealCash(deal, { value: 10e6, payment: "two" }), 5e6);
  assert.ok(D.respond(coach, squad, deal, "counter", { value: 11_900_000, payment: "one", extra: { id: "none" } }).ok);
  forward(coach, squad);
  assert.equal(deal.stage, "player");
  assert.ok(deal.demand.years >= 2);
});
