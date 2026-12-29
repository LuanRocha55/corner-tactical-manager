import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { advanceDeals, addDays, draftPurchase, respond } from "../script/core/dealDesk.js";
import { applyMoves, clubNameKey, endLoan, findClubFile, movePlayer, resetMoves } from "../script/core/clubMoves.js";
import { loadClubRoster, pickBuyerClub, syncClubRosters } from "../script/core/clubRosters.js";
import { loadOpponentData } from "../script/match/matchEngine.js";
import { loadFullPlayer, loadMarketPlayers, loadWorldTransfers, runMarketTick } from "../script/core/marketData.js";
import { squad as appSquad } from "../script/core/appCore.js";
import { acceptProposal, completeSigning, toggleWatch, useBuyOption } from "../script/core/transferMarket.js";
import { ensureMarketState, processMarketTick } from "../script/core/transferEngine.js";
import { Storage } from "../script/core/appStorage.js";
import { setCareerSeed } from "../script/core/rng.js";

const read = (p) => JSON.parse(fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8"));
const teams = read("data/teamsList.json");
globalThis.fetch = async (url) => {
  const path = String(url).split("?")[0];
  return fs.existsSync(new URL(`../${path}`, import.meta.url)) ? { ok: true, json: async () => read(path) } : { ok: false };
};
const file = (f) => read(`data/teams/${f}`).squad;
const cash = (value) => ({ value, form: "cash", payment: "one", extra: { id: "none" } });
const coachOf = (extra = {}) => ({ currentDate: "2026-01-08", calendarType: "br", teamName: "Vasco da Gama", teamFile: "vascodagama.json", budget: 900_000_000, transferBudget: 400_000_000, transactions: [], ...extra });
const names = (list) => list.map((p) => p.name);
const best = (list) => [...list].sort((a, b) => b.ovr - a.ovr)[0];
async function career(extra) {
  await Storage.clearAll();
  setCareerSeed(1234);
  const coach = coachOf(extra);
  await Storage.setCurrentTeamFile("vascodagama.json");
  await Storage.saveCoachInfo(coach);
  return { coach, squad: file("vascodagama.json") };
}
const sell = (coach, squad, player, from, type = "Compra") => {
  coach.proposals = [{ id: 77, playerId: player.id, playerName: player.name, from, value: 10_000_000, type, date: coach.currentDate }];
  advanceDeals(coach, squad);
  return respond(coach, squad, coach.dealDesk.deals.find((d) => d.kind === "sell"), "accept");
};
const buy = (coach, squad, player, clubFile, clubName) => {
  const { deal, error } = draftPurchase(coach, { ...player, clubFile, clubName });
  assert.equal(error, undefined);
  respond(coach, squad, deal, "counter", cash(500_000_000 > player.marketValue * 2 ? player.marketValue * 2 : 500_000_000));
  coach.currentDate = addDays(coach.currentDate, 1);
  advanceDeals(coach, squad);
  assert.equal(deal.stage, "player");
  assert.ok(respond(coach, squad, deal, "accept").ok);
};

test("clube achado pelo nome, na modalidade certa", () => {
  assert.equal(findClubFile("Chelsea", teams, true), "chelseafem.json");
  assert.equal(findClubFile("Flamengo", teams, true), null, "sem time feminino na base, não cai no masculino");
  assert.equal(clubNameKey("PSG"), clubNameKey("Paris SG"));
});

test("sem negociação, o elenco do rival é exatamente o do arquivo", async () => {
  await career();
  const base = file("bahia.json");
  assert.equal(applyMoves(coachOf(), "bahia.json", base, { teams }), base);
  assert.deepEqual((await loadClubRoster("bahia.json")).squad, base);
});

for (const mode of ["Base Padrão", "base atualizada"]) {
  test(`${mode}: quem você vende joga pelo comprador e reforça o time`, async () => {
    const { coach, squad } = await career();
    if (mode !== "Base Padrão") await Storage.setCustomClubSquad("flamengo.json", file("flamengo.json").slice(0, 25), { name: "Flamengo" });
    const before = await loadOpponentData("flamengo.json");
    const star = Object.assign(squad.find((p) => p.aptitude[0] === "CA"), { ovr: 95, baseOvr: 95, rating: 95 });
    assert.ok(sell(coach, squad, star, "Flamengo").ok);
    await Storage.saveCoachInfo(coach);
    const after = await loadOpponentData("flamengo.json");
    assert.equal(after.fullSquad.length, before.fullSquad.length + 1);
    assert.ok(names(after.squad).includes(star.name), "é titular");
    assert.equal(after.squad.length, 11);
    assert.equal(after.squad.filter((p) => p.captain).length, 1);
    assert.equal(new Set(after.fullSquad.map((p) => p.id)).size, after.fullSquad.length);
    assert.equal(new Set(after.squad.map((p) => p.number)).size, 11);
    assert.ok(!names(squad).includes(star.name));
  });
  test(`${mode}: quem você compra sai do outro time, com reposição na posição`, async () => {
    const { coach, squad } = await career();
    if (mode !== "Base Padrão") await Storage.setCustomClubSquad("bahia.json", file("bahia.json"), { name: "Bahia" });
    const target = file("bahia.json").find((p) => p.status === "titular" && p.aptitude[0] === "GOL");
    buy(coach, squad, target, "bahia.json", "Bahia");
    await Storage.saveCoachInfo(coach);
    const opp = await loadOpponentData("bahia.json");
    assert.ok(!names(opp.fullSquad).includes(target.name));
    assert.ok(names(squad).includes(target.name));
    assert.equal(opp.squad.length, 11);
    assert.equal(opp.squad.filter((p) => p.aptitude[0] === "GOL").length, 1);
  });
}

test("empréstimo: joga no outro clube, não está à venda lá e volta no fim", async () => {
  const { coach, squad } = await career();
  const p = squad[4];
  assert.ok(sell(coach, squad, p, "Palmeiras", "Empréstimo").ok);
  await Storage.saveCoachInfo(coach);
  assert.equal((await loadClubRoster("palmeiras.json")).squad.find((x) => x.name === p.name).onLoan, true);
  coach.currentDate = "2027-01-01";
  advanceDeals(coach, squad);
  await Storage.saveCoachInfo(coach);
  assert.ok(!names((await loadClubRoster("palmeiras.json")).squad).includes(p.name));
  assert.equal(squad.filter((x) => x.name === p.name).length, 1);
});

test("opção de compra exercida: ele fica de vez no outro clube", () => {
  const coach = coachOf();
  movePlayer(coach, { player: { id: 3, name: "Z", ovr: 80, aptitude: ["ZE"] }, to: { name: "Porto" }, loan: true, dealId: "v1" });
  endLoan(coach, "v1", { stays: true });
  assert.equal(coach.clubMoves.in.length, 1);
  assert.equal(coach.clubMoves.in[0].loan, false);
});

test("vender e recomprar não duplica nem deixa revenda pendente", async () => {
  const { coach, squad } = await career();
  const p = squad[3];
  sell(coach, squad, p, "Flamengo");
  coach.dealDesk.sellOns.push({ id: "v77", name: p.name, club: "Flamengo", pct: 10, value: 1e6, since: coach.currentDate });
  await Storage.saveCoachInfo(coach);
  const there = (await loadClubRoster("flamengo.json")).squad.find((x) => x.name === p.name);
  buy(coach, squad, there, "flamengo.json", "Flamengo");
  await Storage.saveCoachInfo(coach);
  assert.ok(!names((await loadClubRoster("flamengo.json")).squad).includes(p.name));
  assert.equal(squad.filter((x) => x.name === p.name).length, 1);
  assert.equal(coach.dealDesk.sellOns.length, 0);
  // E pode voltar ao mesmo clube.
  sell(coach, squad, squad.find((x) => x.name === p.name), "Flamengo");
  await Storage.saveCoachInfo(coach);
  assert.equal(names((await loadClubRoster("flamengo.json")).squad).filter((n) => n === p.name).length, 1);
});

test("comprado de um clube e vendido de volta a ele aparece uma vez", async () => {
  const { coach, squad } = await career();
  const target = best(file("flamengo.json"));
  buy(coach, squad, target, "flamengo.json", "Flamengo");
  sell(coach, squad, squad.find((p) => p.name === target.name), "Flamengo");
  await Storage.saveCoachInfo(coach);
  assert.equal(names((await loadClubRoster("flamengo.json")).squad).filter((n) => n === target.name).length, 1);
});

test("save antigo: compras saem do outro time e emprestados aparecem no clube", async () => {
  const target = file("bahia.json")[2];
  const { coach, squad } = await career({ signedPlayers: [`bahia.json#${target.id}`] });
  const [lent] = squad.splice(5, 1);
  coach.dealDesk = { schema: 1, loans: [{ id: "v9", club: "Liverpool", player: lent, since: "2026-01-02", until: "2026-12-31", option: 0, extra: { id: "none" } }] };
  assert.equal(advanceDeals(coach, squad).changed, true);
  assert.equal(advanceDeals(coach, squad).changed, false, "só na primeira vez");
  await Storage.saveCoachInfo(coach);
  assert.ok(!names((await loadClubRoster("bahia.json")).squad).includes(target.name));
  assert.ok(names((await loadClubRoster("liverpool.json")).squad).includes(lent.name));
});

test("base atualizada depois da compra: vale o nome, não o id antigo", async () => {
  const { coach, squad } = await career();
  const target = file("bahia.json")[2];
  buy(coach, squad, target, "bahia.json", "Bahia");
  await Storage.saveCoachInfo(coach);
  const renumbered = file("bahia.json").reverse().map((p, i) => ({ ...p, id: i + 1 }));
  await Storage.setCustomClubSquad("bahia.json", renumbered, { name: "Bahia" });
  const now = (await loadClubRoster("bahia.json")).squad;
  assert.equal(now.length, renumbered.length - 1);
  assert.ok(!names(now).includes(target.name));
  resetMoves(coach);
  await Storage.saveCoachInfo(coach);
  assert.equal((await loadClubRoster("bahia.json")).squad.length, renumbered.length);
});

test("clube esvaziado sobe jovens da base e segue com 11 e goleiro", async () => {
  const { coach } = await career();
  const base = file("bahia.json");
  const leaving = [...base.filter((p) => p.aptitude[0] === "GOL"), ...base.filter((p) => p.aptitude[0] !== "GOL").slice(0, base.length - 9)];
  for (const p of leaving) movePlayer(coach, { player: p, from: { file: "bahia.json" } });
  await Storage.saveCoachInfo(coach);
  const opp = await loadOpponentData("bahia.json");
  assert.equal(opp.fullSquad.length, 16);
  assert.equal(opp.squad.length, 11);
  assert.equal(opp.squad.filter((p) => p.aptitude[0] === "GOL").length, 1);
  assert.ok(opp.fullSquad.every((p) => p.isYouth || p.id < 700000));
});

test("a força na liga acompanha a troca, uma vez só, e revenda muda de clube", async () => {
  const { coach, squad } = await career();
  await Storage.saveLeagueData({ divisions: [{ table: teams.filter((t) => t.league === "Brasileirão Série A").map((t) => ({ id: t.file, ovr: t.ovr })) }] });
  // Fora da janela: só as suas negociações mudam os elencos.
  coach.currentDate = "2026-04-10";
  await Storage.saveCoachInfo(coach);
  await syncClubRosters();
  assert.equal((await Storage.getLeagueData()).rosterShift, undefined, "sem negociação, a liga não é tocada");
  coach.currentDate = "2026-07-02";
  await Storage.saveWorldMoves({ ...(await Storage.getWorldMoves()), week: 999999 });
  const star = Object.assign(squad.find((p) => p.aptitude[0] === "CA"), { ovr: 95, baseOvr: 95 });
  sell(coach, squad, star, "Flamengo");
  const target = best(file("bahia.json"));
  buy(coach, squad, target, "bahia.json", "Bahia");
  await Storage.saveCoachInfo(coach);
  await syncClubRosters();
  const { byClub } = (await Storage.getLeagueData()).rosterShift;
  assert.ok(byClub["flamengo.json"] > 0.5, JSON.stringify(byClub));
  assert.ok(byClub["bahia.json"] < 0, JSON.stringify(byClub));
  await syncClubRosters();
  assert.deepEqual((await Storage.getLeagueData()).rosterShift.byClub, byClub);

  coach.clubMoves.in[0].resale = 1e6;
  coach.clubMoves.rev++;
  await Storage.saveCoachInfo(coach);
  await syncClubRosters();
  const saved = await Storage.getCoachInfo();
  assert.notEqual(saved.clubMoves.in[0].file, "flamengo.json");
  assert.ok(names((await loadClubRoster(saved.clubMoves.in[0].file)).squad).includes(star.name));
});

test("venda direta: compra quem tem interesse, vaga e verba, sempre o mesmo", async () => {
  const { squad } = await career();
  const a = await pickBuyerClub(squad[0], 5_000_000, "1-2026-01-08");
  assert.deepEqual(a, await pickBuyerClub(squad[0], 5_000_000, "1-2026-01-08"));
  assert.equal(await pickBuyerClub({ ...squad[0], ovr: 45, baseOvr: 45, age: 38 }, 5_000_000, "x"), null, "ninguém quer");
  assert.equal(await pickBuyerClub(squad[0], 900_000_000, "x"), null, "ninguém pode pagar");
  assert.ok(!/fem/i.test(a.name) && a.file !== "vascodagama.json");
});

// ------------------------------------------------------------ Tela de Mercado

const inClub = async (f, name) => names((await loadClubRoster(f)).squad).includes(name);
async function market(form, option = 0) {
  const { coach, squad } = await career();
  appSquad.splice(0, appSquad.length, ...squad);
  ensureMarketState(coach);
  await Storage.saveCoachInfo(coach);
  const entry = (await loadMarketPlayers(coach)).find((p) => p.club === "bahia.json" && p.positions[0] === "MC");
  const talk = { key: entry.key, agreed: { form, value: 1e6, installments: 1 }, contract: { wage: 50000, months: 24, signing: 0 } };
  const res = await completeSigning(entry, talk, { endMonth: 2026 * 12 + 11, optionValue: option });
  assert.ok(res.ok, res.error);
  return { entry, coach: await Storage.getCoachInfo() };
}

test("Mercado: a lista mostra cada jogador uma vez, no clube em que ele está", async () => {
  const { coach, squad } = await career();
  const sold = squad[4], lent = squad[6];
  sell(coach, squad, sold, "Flamengo");
  sell(coach, squad, lent, "Palmeiras", "Empréstimo");
  const bought = file("bahia.json")[2];
  buy(coach, squad, bought, "bahia.json", "Bahia");
  await Storage.saveCoachInfo(coach);
  const list = await loadMarketPlayers(coach);
  assert.equal(new Set(list.map((p) => p.key)).size, list.length);
  const at = (name, club) => list.filter((p) => p.name === name && p.club === club).length;
  assert.equal(at(sold.name, "flamengo.json"), 1);
  assert.equal(at(lent.name, "palmeiras.json"), 0, "emprestado não está à venda");
  assert.equal(at(bought.name, "bahia.json"), 0);
  assert.ok(!list.some((p) => p.club === "vascodagama.json"));
  const full = await loadFullPlayer(list.find((p) => p.name === sold.name && p.club === "flamengo.json"));
  assert.ok(full.stats);
});

test("Mercado: empréstimo de chegada tira do clube e devolve no fim", async () => {
  const { entry, coach } = await market("loan");
  assert.equal(await inClub("bahia.json", entry.name), false);
  coach.currentDate = "2027-01-02";
  assert.ok(processMarketTick(coach, appSquad).some((n) => n.kind === "loanEnd"));
  await Storage.saveCoachInfo(coach);
  assert.equal(await inClub("bahia.json", entry.name), true);
  assert.equal(coach.clubMoves.out.length, 0);
});

test("Mercado: opção de compra exercida deixa o jogador com você", async () => {
  const { entry } = await market("loanOption", 2e6);
  assert.ok((await useBuyOption(appSquad.at(-1).id)).ok);
  const coach = await Storage.getCoachInfo();
  assert.equal(await inClub("bahia.json", entry.name), false);
  assert.equal(coach.clubMoves.out[0].borrowed, undefined);
  assert.equal(coach.clubMoves.fees.reduce((n, f) => n + f.amount, 0), 3e6);
});

test("Mercado: pré-contrato joga pelo clube antigo até chegar", async () => {
  const { entry, coach } = await market("pre");
  assert.equal(await inClub("bahia.json", entry.name), true);
  coach.currentDate = "2027-01-02";
  assert.ok(processMarketTick(coach, appSquad).some((n) => n.kind === "arrival"));
  await Storage.saveCoachInfo(coach);
  assert.equal(await inClub("bahia.json", entry.name), false);
});

test("Mercado: pegar emprestado quem você vendeu, e ele volta ao comprador", async () => {
  const { coach, squad } = await career();
  const p = squad[4];
  sell(coach, squad, p, "Flamengo");
  appSquad.splice(0, appSquad.length, ...squad);
  ensureMarketState(coach);
  await Storage.saveCoachInfo(coach);
  const entry = (await loadMarketPlayers(coach)).find((x) => x.name === p.name && x.club === "flamengo.json");
  const talk = { key: entry.key, agreed: { form: "loan", value: 1e6, installments: 1 }, contract: { wage: 1, months: 12, signing: 0 } };
  assert.ok((await completeSigning(entry, talk, {})).ok);
  assert.equal(await inClub("flamengo.json", p.name), false);
  const now = await Storage.getCoachInfo();
  now.currentDate = "2027-01-02";
  processMarketTick(now, appSquad);
  await Storage.saveCoachInfo(now);
  assert.equal(await inClub("flamengo.json", p.name), true);
});

test("Mercado: proposta de empréstimo aceita, e a volta, valem no outro clube", async () => {
  const { coach, squad } = await career();
  appSquad.splice(0, appSquad.length, ...squad);
  const p = appSquad.find((x) => x.aptitude[0] !== "GOL");
  coach.proposals = [{ id: 5, playerId: p.id, playerName: p.name, from: "Flamengo", fromFile: "flamengo.json", value: 1e6, type: "Empréstimo", date: coach.currentDate }];
  await Storage.saveCoachInfo(coach);
  assert.ok((await acceptProposal(5)).ok);
  assert.equal(await inClub("flamengo.json", p.name), true);
  const now = await Storage.getCoachInfo();
  now.currentDate = "2027-01-02";
  processMarketTick(now, appSquad);
  await Storage.saveCoachInfo(now);
  assert.equal(await inClub("flamengo.json", p.name), false);
});

test("Mercado: Movimentações mostra os negócios reais, e observado que sai avisa", async () => {
  const { coach, squad } = await career();
  appSquad.splice(0, appSquad.length, ...squad);
  ensureMarketState(coach);
  coach.currentDate = "2026-01-28";
  await Storage.saveCoachInfo(coach);
  const before = await loadMarketPlayers(coach);
  await syncClubRosters();
  const deals = await loadWorldTransfers(coach);
  assert.ok(deals.length > 20);
  const after = await loadMarketPlayers(coach);
  for (const d of deals.slice(0, 20)) assert.ok(after.some((p) => p.name === d.name && p.club === d.toFile), d.name);
  const d = deals[0];
  const old = before.find((p) => p.name === d.name && p.clubName === d.from);
  await toggleWatch(old, { status: "sale", ask: 1 });
  const now = await Storage.getCoachInfo();
  const news = await runMarketTick(now);
  assert.deepEqual(news.filter((n) => n.kind === "watchSold").map((n) => [n.name, n.club]), [[d.name, d.to]]);
  assert.equal(now.market.watch.length, 0);
  now.currentDate = "2026-04-10";
  assert.deepEqual(await loadWorldTransfers(now), []);
});
