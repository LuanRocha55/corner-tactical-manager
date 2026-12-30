import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  fingerprint, worldFingerprint, rivalFingerprint,
  FINGERPRINT_FILE, WORLD_FINGERPRINT_FILE, RIVAL_FINGERPRINT_FILE,
} from "./fingerprint_424242.mjs";

// Referência gravada a partir de f079987 (rodada 2, fatia 0). Mudou o resultado de
// propósito? Só regra nova sob bandeira, com segunda impressão declarada no CHANGELOG.
test("impressão digital da semente 424242 igual à referência de f079987", async () => {
  const expected = JSON.parse(fs.readFileSync(FINGERPRINT_FILE, "utf8"));
  const actual = await fingerprint();
  assert.deepEqual(actual.match, expected.match, "Vasco x Botafogo mudou (placar, eventos ou sorteios)");
  assert.deepEqual(actual.career, expected.career, "10 rodadas de carreira mudaram");
});

// Com os clubes negociando entre si (coachInfo.worldMarket), a força dos rivais muda.
test("segunda impressão da semente 424242, com o mercado entre clubes", async () => {
  const expected = JSON.parse(fs.readFileSync(WORLD_FINGERPRINT_FILE, "utf8"));
  assert.deepEqual((await worldFingerprint()).career, expected.career);
});

// Regra nova: o rival joga na formação e no estilo dele. As duas acima seguem com ela desligada.
test("terceira impressão da semente 424242, com o rival na formação e no estilo dele", async () => {
  const expected = JSON.parse(fs.readFileSync(RIVAL_FINGERPRINT_FILE, "utf8"));
  const actual = await rivalFingerprint();
  assert.deepEqual(actual.match, expected.match);
  assert.deepEqual(actual.career, expected.career);
});
