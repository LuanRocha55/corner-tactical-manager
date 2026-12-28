import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { applyMoves, findByIdentity, movePlayer, resetMoves } from "../script/core/clubMoves.js";
import { ageSquad } from "../script/core/clubAging.js";
import { expandIndexRow, findBidders, loadClubRoster, resetWorld, syncClubRosters } from "../script/core/clubRosters.js";
import { dueWeeks, strengthOf, weekOf, windowStart } from "../script/core/worldMarket.js";
import { Storage } from "../script/core/appStorage.js";
import { setCareerSeed } from "../script/core/rng.js";

const { buildWorldIndex, buildYouthNames } = createRequire(import.meta.url)("./build_world_index.js");
const read = (p) => JSON.parse(fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8"));
const teams = read("data/teamsList.json");
const index = read("data/worldIndex.json");
globalThis.fetch = async (url) => {
  const path = String(url).split("?")[0];
  return fs.existsSync(new URL(`../${path}`, import.meta.url)) ? { ok: true, json: async () => read(path) } : { ok: false };
};
const LEAGUE = teams.filter((t) => t.league === "Brasileirão Série A");
async function career(date = "2026-01-02", extra = {}) {
  await Storage.clearAll();
  setCareerSeed(1234);
  const coach = { currentDate: date, calendarType: "br", teamName: "Vasco da Gama", teamFile: "vascodagama.json", budget: 5e7, transactions: [], ...extra };
  await Storage.setCurrentTeamFile("vascodagama.json");
  await Storage.saveCoachInfo(coach);
  await Storage.saveLeagueData({ divisions: [{ table: LEAGUE.map((t) => ({ id: t.file, ovr: t.ovr, isUser: t.file === "vascodagama.json" })) }] });
  return coach;
}
async function until(coach, dates) {
  for (const d of dates) {
    coach.currentDate = d;
    await Storage.saveCoachInfo({ ...(await Storage.getCoachInfo()), currentDate: d });
    await syncClubRosters();
  }
  return Storage.getWorldMoves();
}
const WEEKS = ["2026-01-02", "2026-01-09", "2026-01-16", "2026-01-23", "2026-01-30", "2026-02-06", "2026-02-13", "2026-02-20", "2026-02-27"];

test("o resumo dos elencos está em dia com data/teams", () => {
  assert.deepEqual(index, JSON.parse(JSON.stringify(buildWorldIndex())), "rode npm run build:world-index");
  assert.deepEqual(read("data/youthNames.json"), JSON.parse(JSON.stringify(buildYouthNames())), "rode npm run build:world-index");
});

test("semanas: uma por vez, só com a janela aberta, sem repetir", () => {
  assert.equal(windowStart("2026-02-10", "br"), "2026-01-01");
  assert.equal(dueWeeks(null, "2026-01-02", "br").length, 1);
  assert.equal(dueWeeks(weekOf("2026-01-02"), "2026-01-02", "br").length, 0);
  assert.equal(dueWeeks(weekOf("2026-01-02"), "2026-01-30", "br").length, 4);
  assert.equal(dueWeeks(null, "2026-01-30", "br").length, 5, "save sem estado parte da abertura da janela");
  assert.equal(dueWeeks(weekOf("2026-04-02"), "2026-05-20", "br").length, 0);
});

test("uma janela: há negócios, ninguém some nem se repete, e a força fica perto da original", async () => {
  const coach = await career();
  const state = await until(coach, WEEKS);
  const count = Object.keys(state.moves).length;
  assert.ok(count > 200 && count < 1500, `${count} negócios`);
  assert.ok(!state.log.some((d) => d.from === "vascodagama.json" || d.to === "vascodagama.json"), "o seu clube não entra");
  assert.ok(!state.log.some((d) => /fem\.json/.test(d.from + d.to)), "outra modalidade não entra");
  const { byClub } = (await Storage.getLeagueData()).rosterShift;
  assert.ok(Object.keys(byClub).length > 5);
  for (const [file, shift] of Object.entries(byClub)) assert.ok(Math.abs(shift) < 3, `${file} ${shift}`);

  for (const d of state.log.slice(-15)) {
    const [to, name, id] = Object.values(state.moves).find((m) => m[1] === d.name && m[0] === d.to);
    const there = (await loadClubRoster(to)).squad.filter((p) => p.id === id);
    assert.equal(there.length, 1, name);
    assert.ok(there[0].stats, "chega com o elenco completo, não com o resumo");
    const origin = (await loadClubRoster(d.from)).squad;
    assert.ok(!origin.some((p) => p.id === id), `${name} saiu do ${d.from}`);
  }
  for (const t of LEAGUE.filter((x) => x.file !== "vascodagama.json")) {
    const { squad } = await loadClubRoster(t.file);
    assert.ok(squad.length >= 16 && squad.some((p) => p.status === "titular" && p.aptitude[0] === "GOL"), t.name);
    assert.equal(new Set(squad.map((p) => p.id)).size, squad.length);
    assert.ok(Math.abs(strengthOf(squad) - strengthOf(index[t.file].map(expandIndexRow))) < 1.7, t.name);
  }
});

test("mesma semente, mesmo mundo; e abrir várias telas no mesmo dia não repete a semana", async () => {
  const a = await until(await career(), WEEKS.slice(0, 4));
  const b = await until(await career(), [WEEKS[0], WEEKS[0], WEEKS[1], WEEKS[1], WEEKS[2], WEEKS[3], WEEKS[3]]);
  assert.deepEqual(a.moves, b.moves);
  assert.equal(a.rev, b.rev);
  const late = await until(await career(), [WEEKS[3]]);
  const who = (s) => Object.entries(s.moves).map(([k, m]) => `${k}>${m[0]}`).sort();
  assert.deepEqual(who(late), who(a), "abrir a primeira tela mais tarde dá o mesmo mundo");
});

test("janela fechada: nada se mexe", async () => {
  const state = await until(await career("2026-04-02"), ["2026-04-02", "2026-05-10", "2026-06-20"]);
  assert.equal(Object.keys(state?.moves || {}).length, 0);
});

test("o Inbox só recebe o que mexe com você, e o log guarda o resto para o Mercado", async () => {
  await until(await career(), [...WEEKS, "2026-03-05", "2026-03-12"]);
  const news = (await Storage.getInbox()).filter((m) => m.id.startsWith("mundo-"));
  assert.ok(news.every((m) => /^mundo-(ex|rival)-/.test(m.id)));
  assert.ok(news.filter((m) => m.id.startsWith("mundo-rival-")).length <= 2, "no máximo um por mês");
  const { log } = await Storage.getWorldMoves();
  assert.ok(log.length >= 60 && log.every((d) => d.date && d.from && d.to && d.name));
});

test("ex-jogador seu que troca de clube vira notícia", async () => {
  const coach = await career();
  const star = movePlayer(coach, { player: { id: 3, name: "Fulano <b>", ovr: 76, age: 24, aptitude: ["CA"], marketValue: 1e5 }, to: { file: "santos.json", name: "Santos" }, date: "2024-01-01" });
  star.player.status = "reserva";
  await Storage.saveCoachInfo(coach);
  const state = await until(coach, WEEKS);
  const moved = state.moves[`@${star.player.id}`];
  assert.ok(moved, "barato e bom, alguém leva");
  const msg = (await Storage.getInbox()).find((m) => m.id.startsWith("mundo-ex-"));
  assert.match(msg.title, /^Fulano &lt;b&gt; agora joga no /);
});

test("envelhecer: mesma semente, mesmo elenco; quem para dá lugar a um jovem da casa", () => {
  setCareerSeed(1234);
  const squad = read("data/teams/bahia.json").squad;
  assert.equal(ageSquad("bahia.json", squad, 0), squad);
  const one = ageSquad("bahia.json", squad, 1), ten = ageSquad("bahia.json", squad, 10), eleven = ageSquad("bahia.json", squad, 11);
  assert.deepEqual(ten, ageSquad("bahia.json", squad, 10));
  one.forEach((p, i) => { assert.equal(p.age, squad[i].age + 1); assert.equal(p.name, squad[i].name); });
  const young = ten.filter((p, i) => p.id !== squad[i].id);
  assert.ok(young.length > 5);
  assert.equal(new Set(ten.map((p) => p.id)).size, squad.length);
  for (const p of young) assert.ok(p.age <= 30 && p.stats && p.academyPotential && !squad.some((x) => x.name === p.name), p.name);
  eleven.forEach((p, i) => { if (p.id === ten[i].id) { assert.equal(p.name, ten[i].name); assert.equal(p.age, ten[i].age + 1); } });
  assert.ok(ten.every((p) => p.age < 46 && p.ovr >= 40 && p.ovr <= 99));
});

test("a virada da liga envelhece todos, e o resumo bate com o elenco completo", async () => {
  await until(await career(), WEEKS);
  const before = (await loadClubRoster("palmeiras.json")).squad;
  const league = await Storage.getLeagueData();
  await Storage.saveLeagueData({ ...league, baseYear: 2026 });
  await syncClubRosters();
  assert.equal((await Storage.getWorldMoves()).year, 2026);
  await Storage.saveLeagueData({ ...(await Storage.getLeagueData()), baseYear: 2028 });
  await syncClubRosters();
  const state = await Storage.getWorldMoves();
  assert.equal(state.seasons, 2);
  const now = (await loadClubRoster("palmeiras.json")).squad;
  for (const p of now) {
    const old = before.find((x) => x.id === p.id);
    if (old) assert.equal(p.age, old.age + 2, p.name);
  }
  assert.equal(now.filter((p) => p.status === "titular").length, 11);
  assert.ok((await Storage.getLeagueData()).rosterShift.key.endsWith(`/${state.rev}`));
  await syncClubRosters();
  assert.equal((await Storage.getWorldMoves()).seasons, 2, "a mesma virada não conta duas vezes");
});

test("quem você vendeu também envelhece e um dia para", async () => {
  const coach = await career("2026-04-10");
  movePlayer(coach, { player: { id: 3, name: "Veterano", ovr: 74, age: 39, aptitude: ["CA"] }, to: { file: "santos.json" } });
  movePlayer(coach, { player: { id: 4, name: "Novato", ovr: 64, age: 18, aptitude: ["MC"] }, to: { file: "santos.json" } });
  await Storage.saveCoachInfo(coach);
  await Storage.saveLeagueData({ ...(await Storage.getLeagueData()), baseYear: 2026 });
  await syncClubRosters();
  for (const baseYear of [2027, 2028, 2029]) {
    await Storage.saveLeagueData({ ...(await Storage.getLeagueData()), baseYear });
    await syncClubRosters();
  }
  const left = (await Storage.getCoachInfo()).clubMoves.in.map((e) => e.player);
  assert.deepEqual(left.map((p) => p.name), ["Novato"]);
  assert.equal(left[0].age, 21);
  assert.ok(left[0].ovr > 64);
});

test("jovens com o mesmo nome não se confundem, e recomprado não carrega a aposentadoria marcada", () => {
  const twin = { id: 1e8 + 10, name: "Leo Silva", ovr: 60 };
  assert.equal(findByIdentity([twin], 1e8 + 14, "Leo Silva"), null);
  assert.equal(findByIdentity([twin], 14, "Leo Silva"), null);
  assert.equal(findByIdentity([twin], twin.id, "Leo Silva"), twin);
  assert.equal(findByIdentity([{ id: 9, name: "Leo Silva" }], 14, "Leo Silva").id, 9, "base renumerada ainda vale pelo nome");
  const coach = { currentDate: "2026-01-02" };
  assert.equal(movePlayer(coach, { player: { id: 1, name: "X", ovr: 70, leaving: true }, to: { file: "a.json" } }).player.leaving, undefined);
});

test("propostas vêm de clubes do nível do jogador, ou do nível que um jovem deve alcançar", async () => {
  const coach = await career();
  const ovrOf = new Map(teams.map((t) => [t.name, strengthOf((index[t.file] || []).map(expandIndexRow))]));
  const ask = async (player, value) => {
    const names = [];
    for (let i = 0; i < 12; i++) {
      const [club] = await findBidders({ ...coach, currentDate: `2026-01-${String(i + 5).padStart(2, "0")}` }, [{ player: { id: 50, aptitude: ["MC"], ...player }, value }]);
      if (club) names.push(club);
    }
    return names;
  };
  const mean = (clubs) => clubs.reduce((a, c) => a + ovrOf.get(c.name), 0) / clubs.length;
  const modest = await ask({ name: "A", ovr: 66, age: 28 }, 1e6);
  const star = await ask({ name: "B", ovr: 84, age: 28 }, 1e7);
  const promise = await ask({ name: "C", ovr: 66, age: 18 }, 1e6);
  assert.ok(new Set(modest.map((c) => c.name)).size > 3, "não são sempre os mesmos");
  assert.ok(Math.abs(mean(modest) - 66) < 4, `modesto ${mean(modest)}`);
  assert.ok(mean(star) > 79, `craque ${mean(star)}`);
  assert.ok(mean(promise) > mean(modest) + 3, `promessa ${mean(promise)}`);
  assert.ok(promise.some((c) => c.premium > 1) && modest.every((c) => c.premium === 1));
});

test("quem você está negociando espera por você", async () => {
  // Um jogador que o mundo levaria nesta semana.
  const free = await until(await career(), WEEKS.slice(0, 1));
  const [taken] = Object.keys(free.moves);
  const [file, id] = taken.split("#");
  const state = await until(await career("2026-01-02", { dealDesk: { deals: [{ kind: "buy", key: `${file}#${id}` }] } }), WEEKS);
  assert.equal(state.moves[taken], undefined);
});

test("clube esvaziado contrata antes de recorrer à base; fora da janela, só os sem clube", async () => {
  const squad = read("data/teams/bahia.json").squad;
  const strip = (coach) => squad.slice(0, squad.length - 13).forEach((p) => movePlayer(coach, { player: p, from: { file: "bahia.json" } }));
  const count = async () => (await loadClubRoster("bahia.json")).squad.filter((p) => !p.isYouth).length;

  let coach = await career();
  strip(coach);
  await Storage.saveCoachInfo(coach);
  await syncClubRosters();
  assert.ok((await count()) >= 16);

  coach = await career("2026-04-10", { freeAgents: [{ faId: "fa-1", since: "2026-04", fromClub: "Vasco", player: { id: 9, name: "Livre", ovr: 74, baseOvr: 74, age: 27, aptitude: ["ZE"], stats: {} } }] });
  strip(coach);
  await Storage.saveCoachInfo(coach);
  await syncClubRosters();
  assert.equal(await count(), 14);
  const after = await Storage.getCoachInfo();
  assert.equal(after.freeAgents.length, 0);
  const now = (await loadClubRoster("bahia.json")).squad;
  assert.equal(now.filter((p) => p.name === "Livre").length, 1);
  assert.equal(now.length, 16, "a base completa o resto");
});

test("quem você vende e o mundo revende depois aparece só no clube novo", async () => {
  const coach = await career();
  const entry = movePlayer(coach, { player: { id: 3, name: "Fulano", ovr: 80, age: 25, aptitude: ["CA"] }, to: { name: "Flamengo" } });
  await Storage.saveCoachInfo(coach);
  await Storage.saveWorldMoves({ moves: { [`@${entry.player.id}`]: ["santos.json", "Fulano", entry.player.id, "2027-01-05"] }, rev: 1 });
  const has = async (f) => (await loadClubRoster(f)).squad.filter((p) => p.name === "Fulano").length;
  assert.equal(await has("flamengo.json"), 0);
  assert.equal(await has("santos.json"), 1);
  movePlayer(coach, { player: entry.player, from: { file: "santos.json" } });
  await Storage.saveCoachInfo(coach);
  assert.equal(await has("santos.json"), 0, "recomprado");
});

test("comprar quem já tinha mudado de clube não deixa cópia, e o save exporta o mundo", async () => {
  const coach = await career();
  const state = await until(coach, WEEKS.slice(0, 2));
  const [to, name, id] = Object.values(state.moves)[0];
  const now = await Storage.getCoachInfo();
  movePlayer(now, { player: (await loadClubRoster(to)).squad.find((p) => p.id === id), from: { file: to } });
  await Storage.saveCoachInfo(now);
  assert.ok(!(await loadClubRoster(to)).squad.some((p) => p.id === id), name);
  const bundle = await Storage.exportSlot();
  assert.deepEqual(bundle.worldMoves.moves, state.moves);
  bundle.squad = [{ id: 1, name: "A" }];
  await Storage.importSaveBundle(bundle);
  const slots = await Storage.getSlots();
  await Storage.setActiveSlot(slots.at(-1).id);
  assert.deepEqual((await Storage.getWorldMoves()).moves, state.moves);
});

test("sem o estado do mundo, quem você comprou não volta ao clube de origem", async () => {
  const state = await until(await career(), WEEKS.slice(0, 2));
  const [key, [to, name, id]] = Object.entries(state.moves)[0];
  const coach = await Storage.getCoachInfo();
  movePlayer(coach, { player: (await loadClubRoster(to)).squad.find((p) => p.id === id), from: { file: to } });
  await Storage.saveCoachInfo(coach);
  await Storage.saveWorldMoves(null);
  assert.ok(!(await loadClubRoster(key.split("#")[0])).squad.some((p) => p.name === name));
  await syncClubRosters();
  const ids = Object.values((await Storage.getWorldMoves()).moves).map((m) => m[2]);
  assert.ok(ids.length && !ids.includes(id), "id de quem você comprou não é reusado");
});

test("elencos atualizados: o mundo recomeça sem refazer a janela, e a compra aberta cai", async () => {
  await until(await career(), WEEKS.slice(0, 3));
  const coach = await Storage.getCoachInfo();
  coach.dealDesk = { deals: [{ kind: "buy", key: "x#1" }, { kind: "sell", key: "y" }] };
  resetMoves(coach);
  assert.deepEqual(coach.dealDesk.deals.map((d) => d.kind), ["sell"]);
  await Storage.saveCoachInfo(coach);
  await resetWorld(coach);
  await syncClubRosters();
  assert.deepEqual((await Storage.getWorldMoves()).moves, {});
});

test("carregar outro save no meio do processamento não mistura as carreiras", async () => {
  await career();
  const read = Storage.getCustomSquads;
  Storage.getCustomSquads = async function () { await Storage.setActiveSlot("outro"); return read.call(this); };
  try { await syncClubRosters(); } finally { Storage.getCustomSquads = read; }
  assert.equal(await Storage.getWorldMoves(), null);
  assert.equal(await Storage.getCoachInfo(), null);
  await Storage.setActiveSlot("default");
  assert.equal(await Storage.getWorldMoves(), null);
  await syncClubRosters();
  assert.ok(Object.keys((await Storage.getWorldMoves()).moves).length > 0, "ao voltar, a semana é processada");
});

test("rodada gravada durante o processamento não se perde", async () => {
  await career();
  const save = Storage.saveWorldMoves;
  Storage.saveWorldMoves = async function (w) {
    await save.call(this, w);
    await Storage.saveLeagueData({ ...(await Storage.getLeagueData()), currentRound: 7 });
  };
  try { await syncClubRosters(); } finally { Storage.saveWorldMoves = save; }
  const league = await Storage.getLeagueData();
  assert.equal(league.currentRound, 7);
  assert.ok(league.rosterShift);
});

test("base importada com ids altos não duplica quem sai", () => {
  const base = Array.from({ length: 20 }, (_, i) => ({ id: 34000000 + i, name: `J${i}`, ovr: 70, aptitude: [i ? "MC" : "GOL"], status: i < 11 ? "titular" : "reserva" }));
  const coach = { currentDate: "2026-01-02" };
  movePlayer(coach, { player: base[5], from: { file: "a.json" } });
  assert.ok(!applyMoves(coach, "a.json", base).some((p) => p.name === "J5"));
});
