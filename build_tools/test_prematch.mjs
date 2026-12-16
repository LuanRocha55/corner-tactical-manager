// Pré-jogo (rodada 2, A5): mesmo adversário entregue à partida, sem sorteio a mais,
// e os 22 nós do campo sem sobreposição.
import test from "node:test";
import assert from "node:assert/strict";
import { openVasco, coreOf, countingRng } from "./playtest_partida.mjs";

const { loadOpponentData } = await import("../script/match/matchEngine.js");
const { inferFormation, nodeSpot } = await import("../script/match/preMatch.js");
const { getTacticalPositions, smartAssignToSlots } = await import("../script/simulation/simTactics.js");

async function run(seed, opts = {}) {
  const c = countingRng(seed);
  const sim = await openVasco(seed, { rng: c.rng, ...opts });
  let guard = 0;
  while (sim.getSnapshot().minute < 90 && guard++ < 80) await sim.stepMinute();
  const snap = sim.getSnapshot();
  sim.stop();
  return coreOf(snap, c.counter.draws);
}

test("Pré-jogo: a partida usa o mesmo adversário e o sorteio não muda", async () => {
  const base = await run(424242);
  const opponent = await loadOpponentData("botafogo.json");
  const squad = opponent.squad;
  let reads = 0;
  Object.defineProperty(opponent, "squad", { get: () => { reads++; return squad; } });
  const withPre = await run(424242, { opponent, opponentId: "botafogo.json" });
  assert.ok(reads > 0, "a partida leu o elenco do objeto entregue pelo pré-jogo");
  assert.deepEqual(withPre, base);
});

test("Pré-jogo: os 11 do adversário no campo são os 11 que entram na partida", async () => {
  const opponent = await loadOpponentData("botafogo.json");
  const xi = smartAssignToSlots(opponent.squad, inferFormation(opponent.squad));
  assert.deepEqual(xi.map((p) => p.id).sort(), opponent.squad.map((p) => p.id).sort());
});

test("Pré-jogo: 22 nós sem sobreposição em 1366 e 1920, mandante à esquerda", () => {
  // Campo de 884x572 (1366) e 1240x803 (1920); caixa do nó: círculo+nome+selo.
  const sizes = [{ w: 884, h: 572, nodeW: 66, nodeH: 50 }, { w: 1240, h: 803, nodeW: 80, nodeH: 60 }];
  const formations = ["4-3-3", "4-4-2", "4-2-3-1", "3-5-2", "5-3-2", "4-1-4-1", "3-4-3", "4-5-1", "5-4-1", "4-2-4"];
  for (const { w, h, nodeW, nodeH } of sizes) {
    for (const home of formations) {
      for (const away of formations) {
        const spots = [
          ...getTacticalPositions(home).map((s) => nodeSpot(s, true)),
          ...getTacticalPositions(away).map((s) => nodeSpot(s, false)),
        ];
        assert.ok(spots.slice(0, 11).every((s) => s.left < 50) && spots.slice(11).every((s) => s.left > 50));
        for (let i = 0; i < spots.length; i++) {
          for (let j = i + 1; j < spots.length; j++) {
            const dx = Math.abs(spots[i].left - spots[j].left) * w / 100;
            const dy = Math.abs(spots[i].top - spots[j].top) * h / 100;
            assert.ok(dx >= nodeW || dy >= nodeH, `${home} x ${away} em ${w}: nós ${i} e ${j} se sobrepõem`);
          }
        }
      }
    }
  }
});
