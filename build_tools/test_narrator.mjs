// Narração (script/match/narrator.js): variação sem mexer no resultado da partida.
import test from "node:test";
import assert from "node:assert/strict";

const N = await import("../script/match/narrator.js");
const { createRNG } = await import("../script/core/rng.js");

test("um sorteio da partida por frase, igual a sortear só o tipo", () => {
  const a = createRNG(99);
  const b = createRNG(99);
  for (let i = 0; i < 200; i++) {
    N.getHomeGoalPhrase("Fulano", 0, 0, a);
    N.say("foul", { player: "Beltrano" }, a);
    b.next();
  }
  assert.equal(a.next(), b.next());
});

test("mesma semente conta a mesma história e a frase só volta depois de usar todas", () => {
  const run = (seed) => {
    const rng = createRNG(seed);
    return Array.from({ length: 30 }, () => N.say("foul", { player: "X" }, rng));
  };
  assert.deepEqual(run(5), run(5));
  const lines = run(5);
  for (let i = 0; i < 30; i += 5) assert.equal(new Set(lines.slice(i, i + 5)).size, 5);
  for (let i = 1; i < 30; i++) assert.notEqual(lines[i], lines[i - 1]);
});

test("todas as frases de um tipo dizem a mesma coisa ao motor (assistência e escanteio)", () => {
  const noAssist = /cobrança de falta|rebote/i;
  for (const [name, list] of Object.entries(N)) {
    if (!Array.isArray(list)) continue;
    for (const kind of list) {
      for (const re of [noAssist, /no escanteio/i, /pra escanteio/i, /\btrave/i]) {
        if (re.source.includes("btrave") && !/CornerOutcomes/.test(name)) continue;
        assert.equal(new Set(kind.map((p) => re.test(p))).size, 1, `${name}: ${kind.join(" | ")}`);
      }
      if (/oal/.test(name)) for (const p of kind) assert.match(p, /gooo|marca um belo gol|bota pra dentro|tomamos gol/i);
    }
  }
  assert.deepEqual(N.goalPhrases.map((k) => noAssist.test(k[0])), [false, false, false, true, false, false, false, true]);
  assert.deepEqual(N.awayGoalPhrases.map((k) => /no escanteio/i.test(k[0])), [false, false, true, false, false]);
});

test("nenhuma variável fica sem preencher", () => {
  const rng = createRNG(3);
  const all = [];
  for (let i = 0; i < 300; i++) {
    all.push(N.getHomeGoalPhrase("A", i % 2, i % 3 ? 1 : 0, rng), N.getAwayGoalPhrase("T", "B", i % 2, i % 3 ? 1 : 0, rng), N.getOppSavePhrase("A", "G", rng), N.getMissPhrase("A", rng), N.getSavePhrase("G", "B", rng));
  }
  assert.ok(all.every((p) => !/[{}]|undefined/.test(p)));
  assert.ok(new Set(all).size > 60, `${new Set(all).size} frases diferentes`);
});

test("o gol diz o que mudou no placar", () => {
  const g = (o) => N.goalContext({ scorer: "Zé", board: "A 0 x 0 B", minute: 30, ...o });
  assert.match(g({ us: 1, them: 0 }), /Abre o placar/);
  assert.match(g({ us: 1, them: 1 }), /Tudo igual/);
  assert.match(g({ us: 2, them: 1, wasBehind: true }), /É a virada/);
  assert.match(g({ us: 2, them: 1 }), /De novo na frente/);
  assert.match(g({ us: 1, them: 3 }), /Desconta/);
  assert.match(g({ us: 3, them: 1 }), /Amplia/);
  assert.match(g({ us: 1, them: 1, minute: 90 }), /Tudo igual no fim do jogo/);
  assert.match(g({ us: 3, them: 0, scorerGoals: 3 }), /terceiro de Zé/);
});

test("defesa não é classificada como bola na trave", () => {
  for (const p of [...N.savePhrases, ...N.oppSavePhrases].flat()) {
    assert.doesNotMatch(p, /\btrave|traaaaave/i);
    assert.match(p, /espalm|milagre|gigante|defesaça|defendeu|grande defesa|bloqueou|defesa que vale|se estica/i);
  }
});
