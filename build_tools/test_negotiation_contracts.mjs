// Ligações entre a Negociação, a Federação e o clima do clube.
import test from "node:test";
import assert from "node:assert/strict";
import { addDays, advanceDeals, draftPurchase, projectBudget, respond } from "../script/core/dealDesk.js";
import { openDebt, payDebt } from "../script/core/federation.js";
import { toFreeAgentEntries } from "../script/core/financeEngine.js";
import { checkRolePromises, describeRolePromise } from "../script/core/rolePromises.js";
import { setCareerSeed } from "../script/core/rng.js";

const makeSquad = () => Array.from({ length: 16 }, (_, i) => ({
  id: i + 1, name: `J${i + 1}`, aptitude: [i % 11 ? "MC" : "GOL"], ovr: 80 - i, baseOvr: 80 - i, age: 25,
  marketValue: 10_000_000, contractMonths: 24, status: i < 11 ? "titular" : "reserva", group: "principal", matchesPlayed: 0,
}));
const makeCoach = (extra = {}) => ({ currentDate: "2026-01-08", calendarType: "br", teamName: "Vasco", budget: 60_000_000, transferBudget: 20_000_000, transactions: [], ...extra });
const target = { id: 5, name: "Alvo", aptitude: ["PE"], ovr: 79, age: 24, marketValue: 10_000_000, clubName: "Bahia", clubFile: "bahia.json", number: 7 };
const terms = (value) => ({ value, form: "cash", payment: "one", extra: { id: "none" } });
const nextDay = (coach, squad) => { coach.currentDate = addDays(coach.currentDate, 1); return advanceDeals(coach, squad); };
function ban(coach) {
  const { debt } = openDebt(coach, { kind: "player", creditor: "Ex-jogador", amount: 1_000_000 });
  Object.assign(debt, { stage: "ban", banAt: coach.currentDate });
  return debt;
}
test.beforeEach(() => setCareerSeed(1234));

test("transfer ban: não abre compra nova; quitar a dívida libera", () => {
  const coach = makeCoach();
  const debt = ban(coach);
  assert.match(draftPurchase(coach, target).error, /transfer ban/);
  assert.ok(payDebt(coach, debt.id).ok);
  assert.ok(draftPurchase(coach, target).deal);
});

test("transfer ban: rascunho já aberto não é enviado", () => {
  const squad = makeSquad(), coach = makeCoach();
  const { deal } = draftPurchase(coach, target);
  ban(coach);
  assert.match(respond(coach, squad, deal, "counter", terms(12_000_000)).reason, /transfer ban/);
  assert.equal(coach.dealDesk.deals.length, 0);
});

test("transfer ban: proposta enviada antes, na etapa do jogador, não assina sozinha", () => {
  const run = (banned) => {
    const squad = makeSquad(), coach = makeCoach();
    const { deal } = draftPurchase(coach, target);
    respond(coach, squad, deal, "counter", terms(30_000_000));
    nextDay(coach, squad);
    assert.equal(deal.stage, "player");
    respond(coach, squad, deal, "counter", { wage: deal.demand.wage * 2, years: deal.demand.years, role: deal.demand.role });
    const budget = coach.budget;
    const debt = banned ? ban(coach) : null;
    const out = nextDay(coach, squad);
    return { squad, coach, debt, out, spent: budget - coach.budget };
  };
  assert.equal(run(false).squad.length, 17, "sem bloqueio, assina");
  const { squad, coach, debt, out, spent } = run(true);
  assert.equal(squad.length, 16);
  assert.equal(spent, 0);
  assert.match(out.messages[0].title, /Negociação cancelada/);
  payDebt(coach, debt.id);
  assert.ok(draftPurchase(coach, target).deal, "volta na mesma janela");
});

test("transfer ban: vender continua permitido", () => {
  const squad = makeSquad();
  const coach = makeCoach({ proposals: [{ id: 77, playerId: 9, playerName: "J9", from: "Porto", value: 10_000_000, type: "Compra", date: "2026-01-08" }] });
  ban(coach);
  advanceDeals(coach, squad);
  assert.ok(respond(coach, squad, coach.dealDesk.deals[0], "accept").ok);
  assert.equal(squad.length, 15);
});

test("verba da Negociação acompanha a Diretoria", () => {
  const verba = (boardConfidence) => projectBudget(makeCoach({ boardConfidence }), 0).verba;
  assert.equal(verba(50), 20_000_000);
  assert.equal(verba(0), 16_000_000);
  assert.equal(verba(100), 22_000_000);
});

const promised = (role, playedGames, extra = {}) => {
  const squad = makeSquad(), coach = makeCoach({ squadConfidence: 50 });
  Object.assign(squad[12], { promisedRole: role, ...extra });
  const messages = [];
  for (let g = 0; g < 5; g++) messages.push(...checkRolePromises(coach, squad, { 1: 7, ...(g < playedGames ? { 13: 7 } : {}) }));
  return { mood: coach.squadConfidence, messages, player: squad[12], coach, squad };
};

test("papel prometido: titular que joga pouco derruba o Elenco e avisa uma vez a cada 5 jogos", () => {
  const { mood, messages, player } = promised("titular", 2);
  assert.equal(mood, 48);
  assert.equal(messages.length, 1);
  assert.match(messages[0].desc, /Jogou 2/);
  assert.equal(player.roleCheck, undefined);
});

test("papel prometido: cumprido, reserva, lesionado ou sem promessa não mudam nada", () => {
  assert.equal(promised("titular", 3).mood, 50);
  assert.equal(promised("rotacao", 1).mood, 50);
  assert.equal(promised("rotacao", 0).mood, 48);
  assert.equal(promised("reserva", 0).mood, 50);
  assert.equal(promised(undefined, 0).mood, 50);
  assert.equal(promised("titular", 0, { matchStatus: "injury" }).mood, 50);
  assert.equal(describeRolePromise("reserva"), "");
});

test("papel prometido: data que avança sem jogo não conta", () => {
  const squad = makeSquad(), coach = makeCoach();
  squad[12].promisedRole = "titular";
  for (let i = 0; i < 10; i++) assert.deepEqual(checkRolePromises(coach, squad, {}), []);
  assert.equal(squad[12].roleCheck, undefined);
});

test("papel prometido: some quando o jogador fica sem clube", () => {
  const [entry] = toFreeAgentEntries([{ ...makeSquad()[0], promisedRole: "titular", roleCheck: { games: 1, played: 0 } }], "2026-01-08", "Vasco");
  assert.equal(entry.player.promisedRole, undefined);
  assert.equal(entry.player.roleCheck, undefined);
});
