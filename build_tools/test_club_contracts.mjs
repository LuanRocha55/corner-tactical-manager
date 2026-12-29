import test from "node:test";
import assert from "node:assert/strict";

import {
  applyGroupEffects,
  getClubMood,
  getGateMultiplier,
  getRefusalShift,
  getTrainingMultiplier,
  getTransferAllowance,
  relaxMood,
} from "../script/core/clubMood.js";
import {
  BAN_MAX_WINDOWS,
  addDays,
  advanceFederation,
  findDebt,
  getOpenDebts,
  getTransferBanNotice,
  isTransferBanned,
  openDebt,
  payDebt,
  splitDebt,
} from "../script/core/federation.js";
import {
  REFUSE_BRANDS,
  SLEEVE_BRANDS,
  advanceContracts,
  chooseSleeveBrand,
  closeContractsSeason,
  ensureContracts,
  exitPlayer,
  exitSponsor,
  isTopPlayer,
  monthsLeftInSeason,
  quotePlayerExit,
  quoteSponsorExit,
} from "../script/core/clubContracts.js";
import { getPlayerMonthlyWage, getRenewalRefusalChance } from "../script/core/financeEngine.js";
import { setCareerSeed } from "../script/core/rng.js";
import { getEventCatalog, rollSeasonAgenda } from "../script/core/careerEvents.js";

const makeCoach = (overrides = {}) => ({
  careerSeed: 12345,
  teamName: "Vasco",
  calendarType: "br",
  currentDate: "2026-02-10",
  budget: 50_000_000,
  transferBudget: 10_000_000,
  boardConfidence: 50,
  crowdConfidence: 50,
  transactions: [],
  ...overrides,
});

const makeSquad = () =>
  Array.from({ length: 22 }, (_, i) => ({ id: `p${i}`, name: `Jogador ${i}`, ovr: 82 - i, baseOvr: 82 - i, age: 25, contractMonths: 10 }));

const at = (coach, date, months = 0) => {
  coach.currentDate = date;
  return advanceContracts(coach, makeSquad(), months);
};

/** Coach com as mangas fechadas com a marca pedida. */
function withSleeve(brandId, overrides) {
  const coach = makeCoach(overrides);
  advanceContracts(coach, makeSquad());
  assert.ok(chooseSleeveBrand(coach, brandId).ok);
  return coach;
}

// --- Clima ---

test("clima: save antigo vale 50 nos quatro grupos e nada muda na gestão", () => {
  const coach = { transferBudget: 1000, budget: 5000 };
  assert.deepEqual(getClubMood(coach), { board: 50, crowd: 50, squad: 50, staff: 50 });
  assert.equal(getTransferAllowance(coach), 1000);
  assert.equal(getGateMultiplier(coach), 1);
  assert.equal(getRefusalShift(coach), 0);
  assert.equal(getTrainingMultiplier(coach), 1);
});

test("clima: extremos dão o peso aprovado", () => {
  const low = makeCoach({ boardConfidence: 0, crowdConfidence: 0, squadConfidence: 0, staffConfidence: 0 });
  const high = makeCoach({ boardConfidence: 100, crowdConfidence: 100, squadConfidence: 100, staffConfidence: 100 });
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);
  assert.equal(getTransferAllowance(low), 8_000_000);
  assert.equal(getTransferAllowance(high), 11_000_000);
  near(getGateMultiplier(low), 0.85);
  near(getGateMultiplier(high), 1.15);
  near(getRefusalShift(low), 0.1);
  near(getRefusalShift(high), -0.1);
  near(getTrainingMultiplier(low), 0.9);
  near(getTrainingMultiplier(high), 1.1);
});

test("clima: verba não passa do caixa", () => {
  assert.equal(getTransferAllowance(makeCoach({ budget: 3_000_000 })), 3_000_000);
});

test("clima: efeitos respeitam 0 a 100 e o mês puxa elenco e funcionários para 50", () => {
  const coach = makeCoach({ squadConfidence: 2, staffConfidence: 99, crowdConfidence: 1 });
  applyGroupEffects(coach, { crowd: -6, squad: -6, staff: 5 });
  assert.deepEqual(getClubMood(coach), { board: 50, crowd: 0, squad: 0, staff: 100 });
  relaxMood(coach, 2);
  assert.equal(coach.squadConfidence, 2);
  assert.equal(coach.staffConfidence, 98);
  coach.squadConfidence = 51;
  relaxMood(coach, 5);
  assert.equal(coach.squadConfidence, 50);
});

test("clima: elenco insatisfeito aumenta a recusa da renovação, que nunca fica negativa", () => {
  const p = makeSquad()[0];
  assert.ok(getRenewalRefusalChance(p, 0.1) > getRenewalRefusalChance(p));
  assert.ok(getRenewalRefusalChance({ ...p, ovr: 60, baseOvr: 60, age: 35 }, -0.9) >= 0);
});

// --- Patrocínio ---

test("mangas: três marcas aparecem uma vez, com a malvista pagando mais", () => {
  const coach = makeCoach();
  const first = advanceContracts(coach, makeSquad());
  assert.equal(first.messages.length, 1);
  assert.equal(first.messages[0]._contract.offerId, coach.sleeve.offer.id);
  const { pao, ventos, fumaca } = coach.sleeve.offer.monthly;
  assert.ok(fumaca > ventos && ventos > pao && pao > 0);
  assert.equal(advanceContracts(coach, makeSquad()).messages.length, 0);
});

test("mangas: cada marca mexe na diretoria e na torcida ao fechar", () => {
  for (const brand of SLEEVE_BRANDS) {
    const mood = getClubMood(withSleeve(brand.id));
    assert.equal(mood.board, 50 + brand.sign.board, brand.name);
    assert.equal(mood.crowd, 50 + brand.sign.crowd, brand.name);
  }
});

test("mangas: prazo vencido fecha com a opção padrão, e o dia do prazo ainda é do jogador", () => {
  const coach = makeCoach();
  advanceContracts(coach, makeSquad());
  const { expiresAt } = coach.sleeve.offer;
  at(coach, expiresAt);
  assert.ok(coach.sleeve.offer);
  at(coach, addDays(expiresAt, 1));
  assert.equal(coach.sleeve.contract.brandId, "ventos");
});

test("mangas: recusar as três custa 1 da diretoria e só volta na outra temporada", () => {
  const coach = makeCoach();
  advanceContracts(coach, makeSquad());
  chooseSleeveBrand(coach, REFUSE_BRANDS);
  assert.equal(coach.boardConfidence, 49);
  at(coach, "2026-05-10", 3);
  assert.equal(coach.sleeve.offer, null);
  closeContractsSeason(coach, 2027);
  at(coach, "2027-01-15");
  assert.ok(coach.sleeve.offer);
});

test("mangas: pagam uma vez por mês e terminam junto com a temporada", () => {
  const coach = withSleeve("ventos");
  const { monthly, monthsLeft } = coach.sleeve.contract;
  assert.equal(monthsLeft, 11);
  const before = coach.budget;
  assert.equal(at(coach, "2026-02-20", 0).sleeveIncome, 0);
  assert.equal(at(coach, "2026-04-02", 2).sleeveIncome, monthly * 2);
  assert.equal(coach.budget, before + monthly * 2);
  closeContractsSeason(coach, 2027);
  assert.equal(coach.budget, before + monthly * 11);
  assert.equal(coach.sleeve.contract, null);
  assert.deepEqual(closeContractsSeason(coach, 2027), []);
  assert.equal(coach.budget, before + monthly * 11);
});

test("mangas: meses que faltam seguem o calendário brasileiro e o europeu", () => {
  assert.equal(monthsLeftInSeason("2026-12-01", "br"), 1);
  assert.equal(monthsLeftInSeason("2026-07-01", "eu"), 12);
  assert.equal(monthsLeftInSeason("2026-06-01", "eu"), 1);
});

test("saída da marca: custos de 25%, 50% e 50% e efeitos de cada opção", () => {
  const coach = withSleeve("ventos");
  const quote = quoteSponsorExit(coach);
  const [deal, paid, unpaid] = quote.options;
  assert.equal(deal.cost, Math.round(quote.remaining * 0.25));
  assert.equal(paid.cost, Math.round(quote.remaining * 0.5));
  assert.equal(unpaid.cost, paid.cost);
  assert.deepEqual(unpaid.effects, { board: -5, squad: -2, staff: -3, crowd: -1 });
});

test("saída da marca: romper pagando tira do caixa e a próxima marca paga 20% menos", () => {
  const coach = withSleeve("ventos");
  const fair = coach.sleeve.contract.monthly;
  const cost = quoteSponsorExit(coach).options[1].cost;
  const before = coach.budget;
  assert.ok(exitSponsor(coach, "paid").ok);
  assert.equal(coach.budget, before - cost);
  assert.equal(at(coach, "2026-02-25").messages.length, 0);
  at(coach, "2026-03-05", 1);
  assert.ok(Math.abs(coach.sleeve.offer.monthly.ventos - fair * 0.8) <= 5000);
  chooseSleeveBrand(coach, "ventos");
  exitSponsor(coach, "paid");
  at(coach, "2026-05-05", 2);
  assert.equal(coach.sleeve.offer, null, "segundo rompimento deixa sem marca na temporada");
});

test("saída da marca: sem pagar não mexe no caixa, abre dívida e afasta marcas até quitar", () => {
  const coach = withSleeve("ventos");
  const before = coach.budget;
  assert.ok(exitSponsor(coach, "unpaid").ok);
  assert.equal(coach.budget, before);
  assert.equal(getOpenDebts(coach).length, 1);
  at(coach, "2026-03-05", 1);
  assert.equal(coach.sleeve.offer, null);
  assert.ok(payDebt(coach, coach.debts[0].id).ok);
  at(coach, "2026-03-06");
  assert.ok(coach.sleeve.offer);
});

test("acordo: resposta sai da semente, recusa não cobra nada e só repete no outro mês", () => {
  const outcomes = new Set();
  for (let seed = 1; seed <= 30; seed++) {
    setCareerSeed(seed);
    const run = () => {
      const coach = withSleeve("ventos");
      const before = { budget: coach.budget, mood: getClubMood(coach) };
      return { coach, before, result: exitSponsor(coach, "deal") };
    };
    const { coach, before, result } = run();
    assert.equal(run().result.ok, result.ok);
    outcomes.add(result.ok);
    if (result.ok) continue;
    assert.equal(coach.budget, before.budget);
    assert.deepEqual(getClubMood(coach), before.mood);
    assert.ok(quoteSponsorExit(coach).options[0].blocked);
    coach.currentDate = "2026-03-01";
    assert.equal(quoteSponsorExit(coach).options[0].blocked, null);
  }
  setCareerSeed(null);
  assert.equal(outcomes.size, 2);
});

test("saída: caixa curto bloqueia as opções pagas, nunca a de não pagar", () => {
  const coach = withSleeve("ventos");
  coach.budget = 0;
  const [deal, paid, unpaid] = quoteSponsorExit(coach).options;
  assert.ok(deal.blocked && paid.blocked);
  assert.equal(unpaid.blocked, null);
  assert.equal(exitSponsor(coach, "paid").ok, false);
  assert.ok(coach.sleeve.contract);
});

// --- Dispensa ---

test("dispensa: romper pagando custa os salários que faltam e o jogador fica sem clube", () => {
  const coach = makeCoach({ proposals: [{ playerId: "p10" }, { playerId: "p11" }] });
  const squad = makeSquad();
  const player = squad[10];
  const cost = getPlayerMonthlyWage(player) * 10;
  assert.equal(quotePlayerExit(coach, player, squad).options[1].cost, cost);
  const before = coach.budget;
  assert.ok(exitPlayer(coach, player, squad, "paid").ok);
  assert.equal(coach.budget, before - cost);
  assert.equal(coach.freeAgents.length, 1);
  assert.deepEqual(coach.proposals, [{ playerId: "p11" }]);
  assert.deepEqual(getClubMood(coach), { board: 48, crowd: 50, squad: 48, staff: 50 });
});

test("dispensa: torcida só reage aos três melhores", () => {
  const squad = makeSquad();
  assert.ok(isTopPlayer(squad[2], squad));
  assert.equal(isTopPlayer(squad[3], squad), false);
  assert.equal(quotePlayerExit(makeCoach(), squad[0], squad).options[1].effects.crowd, -4);
  assert.equal(quotePlayerExit(makeCoach(), squad[5], squad).options[1].effects.crowd, 0);
});

test("dispensa: sem pagar vira processo na Federação", () => {
  const coach = makeCoach();
  const squad = makeSquad();
  const { ok, messages } = exitPlayer(coach, squad[10], squad, "unpaid");
  assert.ok(ok);
  assert.equal(messages.length, 2);
  assert.equal(coach.debts[0].kind, "player");
  assert.equal((coach.freeAgents || []).length, 0);
});

// --- Federação ---

const withDebt = (overrides) => {
  const coach = makeCoach(overrides);
  const { debt } = openDebt(coach, { kind: "player", creditor: "Jogador", amount: 1_000_000 });
  return { coach, id: debt.id };
};

test("Federação: multa após 30 dias, transfer ban após 60, cada etapa uma vez só", () => {
  const { coach, id } = withDebt();
  const debt = () => findDebt(coach, id);
  coach.currentDate = debt().fineOn;
  assert.equal(advanceFederation(coach).length, 0);
  coach.currentDate = addDays(debt().fineOn, 1);
  assert.equal(advanceFederation(coach).length, 1);
  assert.equal(debt().due, 1_100_000);
  assert.equal(advanceFederation(coach).length, 0);
  assert.equal(isTransferBanned(coach), false);
  coach.currentDate = addDays(debt().banOn, 1);
  assert.equal(advanceFederation(coach).length, 1);
  assert.equal(debt().due, 1_100_000);
  assert.match(getTransferBanNotice(coach), /Transfer ban/);
  assert.ok(payDebt(coach, id).ok);
  assert.equal(getTransferBanNotice(coach), null);
});

test("Federação: salto grande de data aplica multa e bloqueio juntos", () => {
  const { coach, id } = withDebt();
  coach.currentDate = "2026-05-20";
  assert.equal(advanceFederation(coach).length, 2);
  assert.equal(findDebt(coach, id).stage, "ban");
});

test("Federação: bloqueio termina depois de três janelas e a dívida continua", () => {
  const { coach, id } = withDebt();
  coach.currentDate = "2026-05-20";
  advanceFederation(coach);
  let date = coach.currentDate;
  while (isTransferBanned(coach) && date < "2030-01-01") {
    date = addDays(date, 1);
    coach.currentDate = date;
    advanceFederation(coach);
  }
  assert.equal(BAN_MAX_WINDOWS, 3);
  assert.ok(date > "2027-03-01" && date < "2028-01-01", date);
  assert.equal(getOpenDebts(coach).length, 1);
  assert.ok(findDebt(coach, id).due > 0);
});

test("Federação: parcelar em 3 vezes soma o valor exato e encerra o processo", () => {
  const { coach, id } = withDebt();
  const before = coach.budget;
  assert.ok(splitDebt(coach, id).ok);
  assert.ok(coach.budget < before);
  coach.currentDate = "2026-06-01";
  advanceFederation(coach);
  assert.equal(before - coach.budget, 1_000_000);
  assert.equal(findDebt(coach, id).stage, "settled");
  assert.equal(isTransferBanned(coach), false);
});

test("Federação: parcela sem caixa leva ao transfer ban", () => {
  const { coach, id } = withDebt();
  splitDebt(coach, id);
  coach.budget = 0;
  coach.currentDate = "2026-03-20";
  advanceFederation(coach);
  assert.equal(findDebt(coach, id).stage, "ban");
  assert.ok(isTransferBanned(coach));
});

test("Federação: pagar sem caixa não muda nada, e o parcelamento acaba com o prazo", () => {
  const { coach, id } = withDebt({ budget: 10 });
  assert.equal(payDebt(coach, id).ok, false);
  assert.equal(findDebt(coach, id).due, 1_000_000);
  coach.budget = 50_000_000;
  coach.currentDate = "2026-03-20";
  assert.equal(splitDebt(coach, id).ok, false);
});

// --- Save e agenda ---

test("save: estado dos contratos sobrevive a JSON e campos faltando", () => {
  const coach = JSON.parse(JSON.stringify(withSleeve("pao")));
  ensureContracts(coach);
  assert.equal(coach.sleeve.contract.brandId, "pao");
  const old = { currentDate: "2026-02-10" };
  ensureContracts(old);
  assert.equal(old.sleeve.contract, null);
  assert.deepEqual(old.debts, []);
});

test("agenda: o patrocínio antigo continua no catálogo mas não é mais sorteado", () => {
  assert.ok(getEventCatalog().some((e) => e.id === "ev_patrocinio_extra"));
  for (let seed = 1; seed <= 40; seed++) {
    const coach = makeCoach({ careerSeed: seed });
    rollSeasonAgenda(coach, { cup: { finished: false }, baseYear: 2026, startMonth: 0 }, 2026);
    assert.ok(!coach.events.seasonAgenda.some((e) => e.id === "ev_patrocinio_extra"));
  }
});
