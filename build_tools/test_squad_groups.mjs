import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import {
  PRINCIPAL_MAX,
  BENCH_MAX,
  organizeSquadGroups,
  migrateSquadGroups,
  promotePlayer,
  demotePlayer,
  suggestSwapOut,
  countPrincipal,
  groupForNewSigning,
  eligibleBench,
  eligibleStarters,
  pickPrincipal23,
} from "../script/core/squadGroups.js";
import { normalizePlayer } from "../script/core/appUtils.js";
import { Storage } from "../script/core/appStorage.js";
import { synthesizeOpponentSquad } from "../script/match/matchEngine.js";

function makeVasco() {
  const raw = JSON.parse(
    fs.readFileSync(new URL("../data/teams/vascodagama.json", import.meta.url), "utf8"),
  );
  return (raw.squad || []).filter(Boolean).map((p) => normalizePlayer({ ...p }));
}

function makePlayer(id, pos, ovr, age = 25, extra = {}) {
  return {
    id,
    name: `P${id}`,
    aptitude: [pos],
    ovr,
    rating: ovr,
    baseOvr: ovr,
    age,
    status: id <= 11 ? "titular" : "reserva",
    matchStatus: "normal",
    fitness: 100,
    ...extra,
  };
}

function makeSyntheticSquad() {
  const titularPos = ["GOL", "LD", "ZE", "ZD", "LE", "VOL", "MC", "MEI", "PE", "CA", "PD"];
  const reservePos = [
    "GOL", "LD", "ZE", "ZD", "LE", "VOL", "MC", "MEI", "ME", "MD",
    "PE", "PD", "SA", "CA", "MC", "ZE", "CA",
  ];
  const squad = [];
  titularPos.forEach((pos, i) => squad.push(makePlayer(i + 1, pos, 86 - i)));
  reservePos.forEach((pos, i) => squad.push(makePlayer(12 + i, pos, 80 - i)));
  return squad;
}

function principalIds(squad) {
  return squad
    .filter((p) => p.group === "principal")
    .map((p) => p.id)
    .sort((a, b) => a - b);
}

test("Vasco: organiza 23 com 2 goleiros e laterais no Principal", () => {
  const squad = makeVasco();
  assert.ok(squad.length > PRINCIPAL_MAX);
  const result = organizeSquadGroups(squad);
  assert.strictEqual(result.principalCount, PRINCIPAL_MAX);
  assert.strictEqual(countPrincipal(squad), PRINCIPAL_MAX);

  const principal = squad.filter((p) => p.group === "principal");
  const gks = principal.filter((p) => p.aptitude[0] === "GOL");
  assert.ok(gks.length >= 2, `goleiros no Principal: ${gks.map((p) => p.id)}`);
  assert.ok(principal.some((p) => p.aptitude[0] === "LE"), "LE no Principal");
  assert.ok(principal.some((p) => p.aptitude[0] === "LD"), "LD no Principal");

  const bTeam = squad.filter((p) => p.group === "B");
  assert.strictEqual(bTeam.length, squad.length - PRINCIPAL_MAX);
  for (const p of squad) {
    assert.ok(p.group === "principal" || p.group === "B");
    if (p.status === "titular") assert.strictEqual(p.group, "principal");
  }
});

test("determinismo: mesma entrada e ordem invertida geram o mesmo Principal", () => {
  const a = makeVasco();
  const b = makeVasco();
  organizeSquadGroups(a);
  organizeSquadGroups([...b].reverse());
  assert.deepStrictEqual(principalIds(a), principalIds(b));

  const again = makeVasco();
  organizeSquadGroups(again);
  assert.deepStrictEqual(principalIds(again), principalIds(a));
});

test("desempate: OVR, depois idade menor, depois id", () => {
  const players = [];
  for (let id = 1; id <= 24; id++) {
    players.push(makePlayer(id, "MC", 80, id === 23 ? 22 : id === 24 ? 21 : 30));
  }
  const picked = pickPrincipal23(players);
  const pickedIds = new Set(picked.map((p) => p.id));
  assert.strictEqual(picked.length, PRINCIPAL_MAX);
  assert.ok(pickedIds.has(24), "mais novo entra");
  assert.ok(pickedIds.has(23), "segundo mais novo entra");
  assert.ok(!pickedIds.has(22), "mesma idade/OVR: maior id fica fora");
});

test("cobertura: único lateral de cada lado entra mesmo com o pior OVR", () => {
  const squad = makeSyntheticSquad();
  const onlyLE = makePlayer(29, "LE", 55, 24, { status: "reserva" });
  const onlyLD = makePlayer(30, "LD", 54, 23, { status: "reserva" });
  const noLaterals = squad.filter(
    (p) => p.aptitude[0] !== "LE" && p.aptitude[0] !== "LD",
  );
  const withOnlyLaterals = [...noLaterals, onlyLE, onlyLD];
  organizeSquadGroups(withOnlyLaterals);
  assert.strictEqual(
    withOnlyLaterals.find((p) => p.id === 29).group,
    "principal",
  );
  assert.strictEqual(
    withOnlyLaterals.find((p) => p.id === 30).group,
    "principal",
  );
});

test("Time B fica fora do banco e dos titulares elegíveis", () => {
  const squad = makeVasco();
  organizeSquadGroups(squad);
  const starters = eligibleStarters(squad);
  assert.strictEqual(starters.length, 11);
  assert.ok(starters.every((p) => p.group === "principal"));

  const bench = eligibleBench(squad);
  assert.ok(bench.length <= BENCH_MAX);
  assert.ok(bench.every((p) => p.group === "principal" && p.status === "reserva"));
  const benchIds = new Set(bench.map((p) => p.id));
  for (const p of squad.filter((x) => x.group === "B")) {
    assert.ok(!benchIds.has(p.id), `B ${p.id} fora do banco`);
  }
});

test("promover/descer: troca com Principal cheio e descida de titular", () => {
  const squad = makeSyntheticSquad();
  organizeSquadGroups(squad);
  assert.strictEqual(countPrincipal(squad), PRINCIPAL_MAX);

  const titularLE = squad.find((p) => p.id === 5);
  assert.strictEqual(titularLE.status, "titular");
  const demoteResult = demotePlayer(squad, titularLE);
  assert.strictEqual(demoteResult.ok, true);
  assert.strictEqual(titularLE.group, "B");
  assert.ok(titularLE.status === "reserva" && squad.indexOf(titularLE) >= 11);
  assert.ok(demoteResult.replacement);
  assert.strictEqual(demoteResult.replacement.group, "principal");
  assert.strictEqual(
    squad.filter((p) => p.status === "titular").length,
    11,
    "escalação mantém 11 titulares",
  );
  assert.ok(
    squad
      .filter((p) => p.status === "titular")
      .every((p) => p.group === "principal"),
  );
  assert.strictEqual(countPrincipal(squad), PRINCIPAL_MAX - 1);

  const promoteBack = promotePlayer(squad, titularLE);
  assert.strictEqual(promoteBack.ok, true);
  assert.strictEqual(titularLE.group, "principal");
  assert.strictEqual(countPrincipal(squad), PRINCIPAL_MAX);

  const bReserva = squad.find(
    (p) => p.group === "B" && p.status === "reserva",
  );
  assert.ok(bReserva);
  const blocked = promotePlayer(squad, bReserva);
  assert.deepStrictEqual(blocked, { ok: false, reason: "principal-full" });

  const suggested = suggestSwapOut(squad, bReserva);
  assert.ok(suggested);
  assert.notStrictEqual(suggested.status, "titular");
  const swapped = promotePlayer(squad, bReserva, suggested);
  assert.strictEqual(swapped.ok, true);
  assert.strictEqual(swapped.swappedOut, suggested);
  assert.strictEqual(bReserva.group, "principal");
  assert.strictEqual(suggested.group, "B");
  assert.strictEqual(countPrincipal(squad), PRINCIPAL_MAX);
  assert.ok(!eligibleBench(squad).some((p) => p.id === suggested.id));
});

test("migração: save antigo organiza uma vez, é idempotente e preserva escolhas manuais", () => {
  const squad = makeVasco();
  for (const p of squad) delete p.group;
  const coach = { careerSeed: 12345 };

  const first = migrateSquadGroups(squad, coach);
  assert.strictEqual(first.migrated, true);
  assert.strictEqual(first.changed, true);
  assert.strictEqual(coach.squadGroupsSchema, 1);
  assert.strictEqual(coach.careerSeed, 12345);
  assert.strictEqual(countPrincipal(squad), PRINCIPAL_MAX);
  const principal = squad.filter((p) => p.group === "principal");
  assert.ok(principal.filter((p) => p.aptitude[0] === "GOL").length >= 2);
  assert.ok(principal.some((p) => p.aptitude[0] === "LE"));
  assert.ok(principal.some((p) => p.aptitude[0] === "LD"));

  const reservaPrincipal = squad.find(
    (p) => p.group === "principal" && p.status === "reserva",
  );
  demotePlayer(squad, reservaPrincipal);
  const reservaB = squad.find((p) => p.group === "B" && p.status === "reserva");
  assert.strictEqual(promotePlayer(squad, reservaB).ok, true);
  const manualSnapshot = squad.map((p) => `${p.id}:${p.group}`);

  const second = migrateSquadGroups(squad, coach);
  assert.deepStrictEqual(second, { migrated: false, changed: false });
  assert.deepStrictEqual(
    squad.map((p) => `${p.id}:${p.group}`),
    manualSnapshot,
  );

  const third = migrateSquadGroups(squad, coach);
  assert.deepStrictEqual(third, { migrated: false, changed: false });
  assert.deepStrictEqual(
    squad.map((p) => `${p.id}:${p.group}`),
    manualSnapshot,
  );
});

test("migração: jogador novo sem grupo em save versionado entra no B sem reorganizar", () => {
  const squad = makeVasco();
  const coach = { careerSeed: 999 };
  migrateSquadGroups(squad, coach);
  const snapshot = squad.map((p) => `${p.id}:${p.group}`);

  const newcomer = makePlayer(99, "CA", 90, 20, { status: "reserva" });
  squad.push(newcomer);
  const result = migrateSquadGroups(squad, coach);
  assert.strictEqual(result.changed, true);
  assert.strictEqual(newcomer.group, "B");
  assert.deepStrictEqual(
    squad.slice(0, -1).map((p) => `${p.id}:${p.group}`),
    snapshot,
  );
});

test("grupoForNewSigning: Principal cheio manda para o B", () => {
  const squad = makeSyntheticSquad();
  organizeSquadGroups(squad);
  assert.strictEqual(groupForNewSigning(squad), "B");
  const reserva = squad.find(
    (p) => p.group === "principal" && p.status === "reserva",
  );
  demotePlayer(squad, reserva);
  assert.strictEqual(groupForNewSigning(squad), "principal");
});

test("IA: elenco sintetizado tem 23 do Principal, 11 titulares e banco de 12", () => {
  const full = synthesizeOpponentSquad("Vasco da Gama", 77);
  assert.strictEqual(full.length, 23);
  assert.ok(full.every((p) => p.group === "principal"));
  assert.strictEqual(full.filter((p) => p.status === "titular").length, 11);
  assert.ok(full.filter((p) => p.aptitude[0] === "GOL").length >= 2);
  const bench = eligibleBench(full);
  assert.strictEqual(bench.length, BENCH_MAX);
});

test("descer titular: reserva suspenso não herda a vaga; sem reserva, o rebaixado sai do XI", () => {
  const squad = makeSyntheticSquad();
  organizeSquadGroups(squad);
  const titular = squad.find((p) => p.id === 5);
  const samePosReservas = squad.filter(
    (p) =>
      p !== titular &&
      p.status === "reserva" &&
      p.group === "principal" &&
      p.aptitude[0] === titular.aptitude[0],
  );
  for (const r of samePosReservas) r.matchStatus = "red";
  const result = demotePlayer(squad, titular);
  assert.strictEqual(result.ok, true);
  assert.ok(result.replacement);
  assert.notStrictEqual(result.replacement.matchStatus, "red");
  assert.strictEqual(result.replacement.status, "titular");
  assert.strictEqual(titular.status, "reserva");

  const tiny = [];
  for (let id = 1; id <= 11; id++) {
    tiny.push(makePlayer(id, id === 1 ? "GOL" : "MC", 80, 25, { group: "principal" }));
  }
  tiny.push(makePlayer(12, "MC", 70, 25, { group: "B" }));
  const lone = tiny[0];
  const loneResult = demotePlayer(tiny, lone);
  assert.strictEqual(loneResult.ok, true);
  assert.strictEqual(loneResult.replacement, null);
  assert.strictEqual(lone.group, "B");
  assert.strictEqual(lone.status, "reserva");
  assert.ok(tiny.indexOf(lone) >= 11);
});

test("save/recarregar preserva grupos e escolhas manuais", async () => {
  const squad = makeVasco();
  organizeSquadGroups(squad);
  const reservaPrincipal = squad.find(
    (p) => p.group === "principal" && p.status === "reserva",
  );
  demotePlayer(squad, reservaPrincipal);
  const snapshot = squad.map((p) => `${p.id}:${p.group}:${p.status}`);

  await Storage.setActiveSlot("test-squad-groups");
  try {
    await Storage.clearAll();
    await Storage.setActiveSlot("test-squad-groups");
    await Storage.saveSquad(structuredClone(squad));
    const reloaded = await Storage.getSquad();
    assert.deepStrictEqual(
      reloaded.map((p) => `${p.id}:${p.group}:${p.status}`),
      snapshot,
    );
  } finally {
    await Storage.clearAll();
  }
});
