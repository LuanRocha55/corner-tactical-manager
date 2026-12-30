// Titulares e duplas (partnerships.js): só registro, sem efeito na partida.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
// Mesmo ambiente da impressão digital: DOM falso, Storage em memória e fetch de data/.
import "./fingerprint_424242.mjs";

const appCore = await import("../script/core/appCore.js");
const { Storage } = await import("../script/core/appStorage.js");
const { asClubPlayer } = await import("../script/core/clubMoves.js");
const P = await import("../script/core/partnerships.js");

const squadOf = (n) => Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `Atleta ${i + 1}`, compStats: { league: { matches: 1 } } }));
const ids = (list) => list.map((p) => p.id);

test("cada jogo conta uma vez para os 11 e para as 55 duplas", () => {
  const squad = squadOf(14);
  P.recordStarters(squad, ids(squad.slice(0, 11)), "league");
  P.recordStarters(squad, ids(squad.slice(3, 14)), "cup");
  assert.deepEqual(squad.map((p) => p.starts || 0), [1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1]);
  assert.equal(squad[0].compStats.league.starts, 1);
  assert.equal(P.getPairGames(squad[3], squad[10]), 2);
  assert.equal(P.getPairGames(squad[0], squad[3]), 1);
  assert.equal(P.getPairGames(squad[0], squad[13]), 0, "nunca começaram juntos");
  assert.equal(Object.keys(squad[0].pairGames).length, 10);
});

test("id reaproveitado não herda os jogos de quem saiu", () => {
  const squad = squadOf(3);
  for (let i = 0; i < 5; i++) P.recordStarters(squad, [1, 2, 3], "league");
  squad[2] = { id: 3, name: "Reforço" };
  assert.equal(P.getPairGames(squad[0], squad[2]), 0);
  P.recordStarters(squad, [1, 2, 3], "league");
  assert.equal(P.getPairGames(squad[0], squad[2]), 1);
  assert.equal(P.getPairGames(squad[0], squad[1]), 6);
});

test("elenco de partida é marcado uma vez; reforço fica sem a marca e transferido perde o registro", () => {
  const squad = squadOf(3);
  assert.equal(P.markFoundingSquad(squad), true);
  squad.push({ id: 4, name: "Reforço" });
  assert.equal(P.markFoundingSquad(squad), false);
  assert.deepEqual(squad.map((p) => Boolean(p.foundingSquad)), [true, true, true, false]);
  P.recordStarters(squad, [1, 2, 4], "league");
  const sold = asClubPlayer(squad[0], 700001);
  assert.deepEqual([sold.starts, sold.pairGames, sold.foundingSquad], [undefined, undefined, undefined]);
  assert.equal(squad[0].starts, 1, "a cópia não altera o original");
});

test("save: titular e duplas gravados no jogo; reserva que entrou não conta como titular", async () => {
  await Storage.clearAll();
  await Storage.createSlot("Duplas", "vascodagama.json", "Vasco da Gama");
  const vasco = JSON.parse(fs.readFileSync(path.join(process.cwd(), "data/teams/vascodagama.json"), "utf8"));
  await Storage.saveSquad(structuredClone(vasco.squad));
  await Storage.saveCoachInfo({ careerSeed: 7, currentDate: "2026-03-01", matchDate: "2026-03-01", calendarType: "br", teamFile: "vascodagama.json", teamName: "Vasco da Gama" });
  assert.equal(await appCore.initSystem(), true);
  assert.ok((await Storage.getSquad()).every((p) => p.foundingSquad), "marca gravada ao abrir a carreira");

  const eleven = ids(appCore.squad.slice(0, 11));
  const sub = appCore.squad[11].id;
  const ratings = Object.fromEntries([...eleven, sub].map((id) => [id, 7]));
  await appCore.applyMatchResults(ratings, [], [], [], [], [], {}, "league", 0, { starterIds: eleven });
  const saved = await Storage.getSquad();
  const find = (id) => saved.find((p) => p.id === id);
  assert.deepEqual([find(sub).matchesPlayed, find(sub).starts || 0], [1, 0]);
  assert.ok(eleven.every((id) => find(id).starts === 1 && find(id).compStats.league.starts === 1));
  assert.equal(P.getPairGames(find(eleven[0]), find(eleven[10])), 1);
});

test("partida ao vivo entrega os 11 do apito, não quem terminou em campo", () => {
  const sim = fs.readFileSync(path.join(process.cwd(), "script/simulation/simCore.js"), "utf8");
  assert.match(sim, /kickedOff = true;\s*homeStarterIds \|\|= homeActivePlayers/);
  const post = fs.readFileSync(path.join(process.cwd(), "script/match/matchPostGame.js"), "utf8");
  assert.match(post, /\{ starterIds: homeStarterIds \}/);
});

test("empréstimo: na volta com id novo as duplas continuam, e quem usa o id antigo não herda", async () => {
  const { sendOnLoan, returnFromLoan } = await import("../script/core/transferEngine.js");
  const squad = squadOf(14).map((p) => ({ ...p, ovr: 70, age: 25, aptitude: ["MC"], number: p.id }));
  for (let i = 0; i < 4; i++) P.recordStarters(squad, [1, 2, 14], "league");
  const coach = { currentDate: "2026-07-05", calendarType: "br", teamName: "Clube", careerSeed: 1 };
  const entry = sendOnLoan(coach, squad, { playerId: 14, from: "Outro", fromFile: "outro.json", value: 0 });
  const youth = { id: 14, name: "Jovem", ovr: 60, aptitude: ["MC"], number: 40 };
  squad.push(youth);
  const back = returnFromLoan(coach, squad, entry);
  assert.notEqual(back.id, 14);
  assert.equal(P.getPairGames(squad[0], back), 4);
  assert.equal(P.getPairGames(squad[2], back), 0);
  assert.equal(P.getPairGames(squad[0], youth), 0);
});

test("elenco de partida inclui quem estava emprestado, e elenco trocado recomeça o registro", () => {
  const away = { id: 9, name: "Emprestado" };
  const squad = squadOf(2);
  P.markFoundingSquad(squad, { market: { loansOut: [{ player: away }] }, dealDesk: { loans: [] } });
  assert.equal(away.foundingSquad, true);
  const fresh = squadOf(3);
  fresh[0].pairGames = { 2: 8 };
  P.restartFoundingSquad(fresh);
  assert.ok(fresh.every((p) => p.foundingSquad));
  assert.equal(P.getPairGames(fresh[0], fresh[1]), 0);
  fresh.push({ id: 4, name: "Reforço" });
  P.recordStarters(fresh, [1, 4], "league");
  assert.equal(fresh[3].foundingSquad, undefined, "reforço antes do primeiro jogo não vira elenco de partida");
});
