import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  fnv1a32,
  mulberry32,
  deriveVisualSeed,
  createVisualRandom,
} from "../script/match/visual/visualSeed.js";
import {
  EVENT_KINDS,
  LEVEL_SPECIAL,
  ENABLED_SPECIAL_KINDS,
  DISABLED_SPECIAL_KINDS,
  isEnabledSpecialKind,
  isHighlightKind,
  specialDurationMs,
} from "../script/match/visual/matchEventKinds.js";
import {
  createStagePresenter,
  holdCapMs,
  HOLD_BUDGET_MS,
} from "../script/match/visual/presenter.js";
import {
  parseColorToRgb,
  colorDistance,
  resolveKitColors,
  resolveDisplayColors,
  contrastRatio,
  ensureContrastOnGrass,
  GRASS_COLOR,
  FALLBACK_KIT_COLOR,
} from "../script/match/visual/teamColors.js";
import { getTeamKitColors } from "../script/ui/uiGraphics.js";
import {
  blockHintsFromTactics,
  applyBlockToSlots,
  specialActorPoint,
  separatePoints,
  MIN_POINT_SEPARATION_PX,
  mountMatchStage,
  territoryShadowFor,
  territoryPresenceBoost,
  buildTerritoryByMinute,
  TERRITORY_OPACITIES,
  TERRITORY_ZONE_FRONT,
} from "../script/match/visual/stageRenderer.js";
import { getTacticalPositions } from "../script/simulation/simTactics.js";
import { territoryForRegister } from "../script/match/visual/territory.js";
import { flowForRegisters } from "../script/match/visual/flow.js";

function makeFakeScheduler() {
  let now = 0;
  let seq = 0;
  const timers = new Map();
  return {
    now: () => now,
    setTimeout(fn, ms) {
      const id = ++seq;
      timers.set(id, { fn, at: now + ms });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    advance(ms) {
      const end = now + ms;
      for (;;) {
        let bestId = null;
        let bestAt = Infinity;
        for (const [id, t] of timers) {
          if (t.at <= end && t.at < bestAt) {
            bestAt = t.at;
            bestId = id;
          }
        }
        if (bestId === null) break;
        const t = timers.get(bestId);
        timers.delete(bestId);
        now = t.at;
        t.fn();
      }
      now = end;
    },
    pending: () => timers.size,
  };
}

test("visualSeed: deterministico e sensivel a minuto/kind", () => {
  assert.equal(deriveVisualSeed(424242, 10, "gol"), deriveVisualSeed(424242, 10, "gol"));
  assert.notEqual(deriveVisualSeed(424242, 10, "gol"), deriveVisualSeed(424242, 11, "gol"));
  assert.notEqual(deriveVisualSeed(424242, 10, "gol"), deriveVisualSeed(424242, 10, "expulso"));
  assert.notEqual(deriveVisualSeed(424242, 10, "gol"), deriveVisualSeed(1, 10, "gol"));
  const a = createVisualRandom(424242, 10, "gol");
  const b = createVisualRandom(424242, 10, "gol");
  for (let i = 0; i < 5; i++) assert.equal(a.next(), b.next());
  assert.equal(fnv1a32("x"), fnv1a32("x"));
  assert.ok(mulberry32(1)() >= 0 && mulberry32(1)() < 1);
});

test("kinds: contrato inclui futuros desligados e MVP so gol/expulso", () => {
  for (const k of ["penalti", "falta-perigosa", "briga", "drible", "grande-defesa", "escanteio", "lesao", "var"]) {
    assert.ok(Object.values(EVENT_KINDS).includes(k), k);
    assert.ok(DISABLED_SPECIAL_KINDS.includes(k), k);
    assert.equal(isEnabledSpecialKind(k), false, k);
  }
  assert.deepEqual([...ENABLED_SPECIAL_KINDS].sort(), ["expulso", "gol"]);
  assert.equal(isHighlightKind("amarelo"), true);
  assert.equal(isHighlightKind("trave"), true);
  assert.equal(specialDurationMs("gol", false), 3400);
  assert.equal(specialDurationMs("gol", true), 2000);
  assert.equal(specialDurationMs("expulso", false), 2600);
  assert.equal(specialDurationMs("expulso", true), 1500);
});

test("presenter: impacto antes do fim, hold contado, skip resolve aplicando", async () => {
  const sched = makeFakeScheduler();
  const pres = createStagePresenter({ scheduler: sched, getSpeed: () => 1 });
  let applied = 0;
  const p = pres.present({ kind: "gol", level: LEVEL_SPECIAL, minute: 10 }, () => applied++);
  assert.equal(pres.isHolding(), true);
  sched.advance(2379);
  assert.equal(applied, 0);
  sched.advance(1);
  assert.equal(applied, 1);
  sched.advance(1020);
  const res = await p;
  assert.equal(res.held, true);
  assert.equal(Math.round(res.durationMs), 3400);
  assert.equal(pres.getStats().heldMs, 3400);
  assert.equal(pres.isHolding(), false);

  let applied2 = 0;
  const p2 = pres.present({ kind: "expulso", level: LEVEL_SPECIAL, minute: 20 }, () => applied2++);
  assert.equal(pres.skipCurrent(), true);
  assert.equal(applied2, 1);
  const res2 = await p2;
  assert.equal(res2.skipped, true);
  assert.equal(pres.getStats().skipped, 1);
});

test("presenter: orcamento 25s respeitado com versao curta e downgrade", async () => {
  const sched = makeFakeScheduler();
  const pres = createStagePresenter({ scheduler: sched, getSpeed: () => 1 });
  let applied = 0;
  const apply = () => applied++;
  for (let i = 0; i < 6; i++) {
    const p = pres.present({ kind: "gol", level: LEVEL_SPECIAL, minute: i + 1 }, apply);
    sched.advance(5000);
    const r = await p;
    assert.equal(r.held, true, `gol ${i}`);
  }
  const pExp = pres.present({ kind: "expulso", level: LEVEL_SPECIAL, minute: 8 }, apply);
  sched.advance(5000);
  const rExp = await pExp;
  assert.equal(rExp.held, true);
  assert.equal(pres.getStats().heldMs, 6 * 3400 + 2600);
  const pShort = pres.present({ kind: "gol", level: LEVEL_SPECIAL, minute: 9 }, apply);
  sched.advance(5000);
  const rShort = await pShort;
  assert.equal(rShort.held, true);
  assert.equal(rShort.downgraded, true);
  assert.equal(Math.round(rShort.durationMs), 2000);
  assert.equal(pres.getStats().heldMs, HOLD_BUDGET_MS);
  const before = applied;
  const rDown = await pres.present({ kind: "gol", level: LEVEL_SPECIAL, minute: 10 }, apply);
  assert.equal(rDown.held, false);
  assert.equal(applied, before + 1);
});

test("presenter: teto escala com velocidade e kind desligado nao segura", async () => {
  assert.equal(holdCapMs(1), 25000);
  assert.equal(holdCapMs(2), 15000);
  assert.equal(holdCapMs(4), 8750);
  const sched = makeFakeScheduler();
  let speed = 4;
  const pres = createStagePresenter({ scheduler: sched, getSpeed: () => speed });
  let applied = 0;
  const r = await pres.present({ kind: "penalti", level: LEVEL_SPECIAL, minute: 5 }, () => applied++);
  assert.equal(r.held, false);
  assert.equal(applied, 1);
  assert.equal(sched.pending(), 0);
  const p = pres.present({ kind: "gol", level: LEVEL_SPECIAL, minute: 6 }, () => applied++);
  sched.advance(2000);
  const r2 = await p;
  assert.equal(r2.held, true);
  assert.ok(Math.abs(r2.durationMs - 850) < 0.001);
});

test("presenter: fastDelays aplica na hora sem segurar", async () => {
  const pres = createStagePresenter({ fastDelays: true });
  let applied = 0;
  const r = await pres.present({ kind: "gol", level: LEVEL_SPECIAL, minute: 3 }, () => applied++);
  assert.equal(r.held, false);
  assert.equal(applied, 1);
  assert.equal(pres.getStats().heldMs, 0);
});

test("bloco por postura: Ofensiva avança sobre Defensiva por margem mínima de 20 unidades", () => {
  const slots = getTacticalPositions("4-3-3");
  const base = { pressure: "medium", rhythm: "normal", marking: "zona" };
  const offBlock = blockHintsFromTactics({ ...base, posture: "offensive" });
  const defBlock = blockHintsFromTactics({ ...base, posture: "defensive" });
  const off = applyBlockToSlots(slots, offBlock);
  const def = applyBlockToSlots(slots, defBlock);
  const meanX = (arr) => arr.reduce((s, p) => s + p.x, 0) / arr.length;
  const spreadY = (arr) => arr.reduce((s, p) => s + Math.abs(p.y - 50), 0) / arr.length;
  const diff = meanX(off) - meanX(def);
  assert.ok(diff >= 20, `média x ofensiva-defensiva=${diff.toFixed(1)} (< 20)`);
  assert.ok(spreadY(off) > spreadY(def), "ofensiva abre mais a largura que a defensiva");
  const compactSpan = (arr) => {
    const xs = arr.map((p) => p.x);
    return Math.max(...xs) - Math.min(...xs);
  };
  assert.ok(compactSpan(def) < compactSpan(off), "defensiva compacta mais em x");
  const pressHigh = blockHintsFromTactics({ ...base, posture: "balanced", pressure: "high" });
  const pressLow = blockHintsFromTactics({ ...base, posture: "balanced", pressure: "low" });
  assert.ok(
    meanX(applyBlockToSlots(slots, pressHigh)) > meanX(applyBlockToSlots(slots, pressLow)) + 8,
    "pressão alta adianta o bloco vs baixa",
  );
});

test("ator do especial: gol termina na área de ataque de quem marcou; expulsão fora da própria defesa", () => {
  assert.ok(specialActorPoint(0.15, 0.5, "user", "gol").x >= 0.8);
  assert.ok(specialActorPoint(0.85, 0.5, "opp", "gol").x <= 0.2);
  const golUser = specialActorPoint(0.2, 0.05, "user", "gol");
  assert.ok(golUser.y >= 0.32 && golUser.y <= 0.68);
  assert.ok(specialActorPoint(0.9, 0.4, "user", "gol").x >= 0.8);
  assert.ok(specialActorPoint(0.1, 0.5, "user", "expulso").x >= 0.34);
  assert.ok(specialActorPoint(0.9, 0.5, "opp", "expulso").x <= 0.66);
  assert.deepEqual(specialActorPoint(0.5, 0.5, "user", "gol"), { x: 0.8, y: 0.5 });
});

test("layout da partida: sem campo de território, transmissão com mínimo de ~6 linhas e Banco em tela própria", async () => {
  const { readFileSync } = await import("node:fs");
  const css = readFileSync(new URL("../css/simulation.css", import.meta.url), "utf8");
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.doesNotMatch(html, /simStageCanvas|simStageTerritoryLabel|sim-stage-wrap/, "campo de território/momento fora da tela");
  assert.doesNotMatch(css, /\.sim-stage-/, "sem CSS do palco removido");
  const gameView = html.slice(html.indexOf('id="simGameView"'), html.indexOf('id="simBenchView"'));
  const benchView = html.slice(html.indexOf('id="simBenchView"'), html.indexOf("Modo Liga"));
  assert.match(gameView, /id="simLog"/);
  assert.match(gameView, /class="mx-main3">[\s\S]*id="simTimeline"[\s\S]*id="simLog"[\s\S]*id="simMatchStats"/, "linha do tempo, narração e estatísticas lado a lado, sem aba");
  assert.doesNotMatch(gameView, /simTabStatsBtn/, "sem aba que esconde a narração");
  assert.match(gameView, /data-filter="key">Lances chave/, "Lances chave segue acessível");
  assert.match(html, /class="mx-score-mid">\s*<span id="simScore"[^>]*>[^<]*<\/span>\s*<span id="simTime"/, "relógio junto do placar");
  for (const id of ["subOutList", "subInList", "simFormationSelect", "confirmSubBtn", "simMiniPitch", "simSwapOut", "simSwapIn"]) {
    assert.match(benchView, new RegExp(`id="${id}"`), `${id} no Banco`);
    assert.doesNotMatch(gameView, new RegExp(`id="${id}"`), `${id} fora da tela do jogo`);
  }
  const mx = readFileSync(new URL("../css/matchScreens.css", import.meta.url), "utf8");
  assert.match(mx, /\.mx-log\s*\{[^}]*overflow-y:\s*auto/, "narração com rolagem interna");
  assert.match(mx, /\.mx-game\s*\{[^}]*grid-template-rows:\s*minmax\(0, 1fr\)/, "narração ocupa a altura que sobra, sem rolar a página");
  assert.match(mx, /\.mx-tac\s*\{[^}]*overflow-y:\s*auto/, "tática com rolagem interna");
  assert.doesNotMatch(html, /simLiveScore/, "sem faixa ao vivo: o cabeçalho comum já mostra placar e relógio");
  assert.match(mx, /\.mx-log \.log-text\s*\{[^}]*overflow-wrap:\s*anywhere/, "linhas longas quebram sem truncar");
});

test("separação mínima: pontos coincidentes se afastam de forma determinística", () => {
  const pts = [
    { x: 500, y: 340, name: "a" },
    { x: 500, y: 340, name: "b" },
    { x: 510, y: 345, name: "c" },
    { x: 505, y: 338, name: "d" },
  ];
  const once = separatePoints(pts);
  const twice = separatePoints(pts);
  assert.deepEqual(once, twice);
  assert.deepEqual(once.map((p) => p.name), ["a", "b", "c", "d"]);
  for (let i = 0; i < once.length; i++) {
    for (let j = i + 1; j < once.length; j++) {
      const d = Math.hypot(once[j].x - once[i].x, once[j].y - once[i].y);
      assert.ok(d >= MIN_POINT_SEPARATION_PX * 0.8, `par ${i}-${j} dist=${d.toFixed(1)}`);
    }
  }
  const far = separatePoints([{ x: 100, y: 100 }, { x: 900, y: 600 }]);
  assert.deepEqual(far, [{ x: 100, y: 100 }, { x: 900, y: 600 }]);
});

test("destaque erro-forçado emitido no site existente do log de pressão alta", () => {
  const src = fs.readFileSync(new URL("../script/simulation/simCore.js", import.meta.url), "utf8");
  const idx = src.indexOf("ERRO FORÇADO! A pressão alta");
  assert.ok(idx >= 0, "site do erro forçado existe");
  const window = src.slice(idx, idx + 320);
  assert.match(window, /flashStageHighlight\("erro-forcado",\s*presser\.name\)/);
});

test("posições RENDERIZADAS: bloco médio em x anda com a postura (Canvas px)", (t) => {
  const arcs = [];
  let tx = 0;
  let ty = 0;
  const stack = [];
  const grad = { addColorStop() {} };
  const ctxStub = {
    save() { stack.push([tx, ty]); },
    restore() { const s = stack.pop(); if (s) [tx, ty] = s; },
    translate(x, y) { tx += x; ty += y; },
    arc(x, y, r) { arcs.push({ x: tx + x, y: ty + y, r }); },
    beginPath() {}, moveTo() {}, lineTo() {}, closePath() {},
    fill() {}, stroke() {}, fillRect() {}, strokeRect() {}, fillText() {},
    measureText: () => ({ width: 10 }),
    createLinearGradient: () => grad,
  };
  let rafCb = null;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancel = globalThis.cancelAnimationFrame;
  const prevDoc = globalThis.document;
  globalThis.requestAnimationFrame = (cb) => { rafCb = cb; return 1; };
  globalThis.cancelAnimationFrame = () => {};
  globalThis.document = { addEventListener() {}, removeEventListener() {} };

  const slots = getTacticalPositions("4-3-3");
  const state = {
    minute: 47,
    seed: 424242,
    userName: "Vasco da Gama",
    oppName: "Coritiba",
    userColor: "#111111",
    oppColor: "#005f31",
    userSlots: slots,
    oppSlots: getTacticalPositions("4-4-2"),
    userNames: slots.map((_, i) => `U${i}`),
    oppNames: slots.map((_, i) => `O${i}`),
    possession: 50,
    scoreDiff: 0,
    block: blockHintsFromTactics({ posture: "defensive", pressure: "medium", rhythm: "normal", marking: "zona" }),
  };
  const canvas = { width: 1050, height: 680, getContext: () => ctxStub };
  const handle = mountMatchStage({
    canvas,
    legendEl: null, sealEl: null, skipBtn: null, captionEl: null,
    tacticsTabBtn: null, tacticsPanelEl: null,
    presenter: { isHolding: () => false, skipCurrent() {} },
    getState: () => state,
    reducedMotion: false,
  });
  // F4: pontos só no especial — o bloco é provado durante uma expulsão.
  const expEvt = { kind: "expulso", side: "user", player: "U9", minute: state.minute };
  handle.onStart(expEvt, { evt: expEvt, startedAt: 0, durationMs: 2600 });

  function runFrames(n, t0) {
    let lastMean = null;
    for (let f = 0; f < n; f++) {
      arcs.length = 0;
      const cb = rafCb;
      rafCb = null;
      cb(t0 + f * 16);
      const circles = arcs.filter((a) => a.r === 15);
      assert.equal(circles.length, 11, `frame ${f}: esperados 11 círculos do usuário, obtidos ${circles.length}`);
      lastMean = circles.reduce((s, c) => s + c.x, 0) / circles.length;
    }
    return lastMean;
  }

  const meanDefensive = runFrames(90, 0);
  state.block = blockHintsFromTactics({ posture: "offensive", pressure: "medium", rhythm: "normal", marking: "zona" });
  const meanOffensive = runFrames(90, 2000);
  handle.destroy();
  globalThis.requestAnimationFrame = prevRaf;
  globalThis.cancelAnimationFrame = prevCancel;
  if (prevDoc === undefined) delete globalThis.document;
  else globalThis.document = prevDoc;

  const marginPx = meanOffensive - meanDefensive;
  t.diagnostic(`bloco renderizado: defensiva=${meanDefensive.toFixed(1)}px ofensiva=${meanOffensive.toFixed(1)}px margem=${marginPx.toFixed(1)}px`);
  assert.ok(
    marginPx >= 80,
    `bloco renderizado: ofensiva-defensiva=${marginPx.toFixed(1)}px (< 80px)`,
  );
});

const lanceReg = (from, to, extra = {}) => ({
  from,
  to,
  possession: 50,
  chance: { user: 0, opp: 0 },
  tactics: { style: "possession", posture: "balanced", pressure: "medium", rhythm: "normal", marking: "zona" },
  score: { user: 0, opp: 0 },
  reds: { user: 0, opp: 0 },
  events: [],
  ...extra,
});

test("F2 território: posse 62 em 4min dá 2min ao Vasco, último na área e anterior em Ataque perigoso", () => {
  const out = territoryForRegister(
    lanceReg(10, 14, {
      possession: 62,
      chance: { user: 30, opp: 12 },
      events: [
        { type: "chance", side: "user", player: "CA Titular" },
        { type: "chute-para-fora", side: "user", player: "CA Titular" },
      ],
    }),
  );
  assert.deepEqual(out.map((m) => m.minute), [11, 12, 13, 14]);
  assert.equal(out.filter((m) => m.side === "user").length, 2);
  const last = out.at(-1);
  assert.equal(last.side, "user");
  assert.equal(last.zone, "area");
  assert.equal(last.label, "Chute para fora");
  const prep = out.at(-2);
  assert.equal(prep.label, "Ataque perigoso");
  assert.equal(prep.zone, "area");
});

test("F2 território: lance sem evento com posse 50 não tem Ataque perigoso", () => {
  const out = territoryForRegister(lanceReg(0, 4, { possession: 50 }));
  assert.ok(out.every((m) => m.label !== "Ataque perigoso"));
  assert.equal(out[0].label, "Saída de bola");
  assert.equal(out[2].label, "Saída de bola");
});

test("F2 território: postura ofensiva/defensiva sobem/descem uma faixa só para o usuário", () => {
  const mk = (posture) =>
    territoryForRegister(
      lanceReg(0, 6, {
        chance: { user: 20, opp: 20 },
        tactics: { style: "possession", posture, pressure: "medium", rhythm: "normal", marking: "zona" },
        events: [{ type: "chance", side: "user", player: "CA" }],
      }),
    );
  const off = mk("offensive");
  const def = mk("defensive");
  const zoneIdx = (z) => ["defesa", "meio", "ataque", "area"].indexOf(z);
  const offUserShot = off.find((m) => m.minute === 5);
  const defUserShot = def.find((m) => m.minute === 5);
  assert.equal(zoneIdx(offUserShot.zone) - zoneIdx(defUserShot.zone), 2);
  const offOpp = off.find((m) => m.minute === 2);
  const defOpp = def.find((m) => m.minute === 2);
  assert.equal(offOpp.zone, defOpp.zone);
});

test("F2 território: cortes no 45 e no 90 viram Intervalo e Fim de jogo, sem sombra", () => {
  const ht = territoryForRegister(lanceReg(43, 45));
  assert.equal(ht.at(-1).label, "Intervalo");
  const ft = territoryForRegister(lanceReg(88, 90));
  assert.equal(ft.at(-1).label, "Fim de jogo");
  assert.ok([...ht, ...ft].every((m) => m.label !== "Ataque perigoso"));
});

test("F2 território: pura — mesma entrada, mesma saída, entrada intacta", () => {
  const input = lanceReg(10, 14, {
    possession: 62,
    chance: { user: 30, opp: 12 },
    events: [{ type: "defesa", side: "opp", player: "GK" }],
  });
  const snapshot = structuredClone(input);
  const a = territoryForRegister(input);
  const b = territoryForRegister(input);
  assert.deepEqual(a, b);
  assert.deepEqual(input, snapshot);
  assert.equal(a.at(-1).label, "Defesa do goleiro");
});

test("F2 fluxo: impulsos no minuto certo, construção no anterior e decaimento 0,55", () => {
  const flow = flowForRegisters([
    lanceReg(7, 10, { events: [{ type: "gol", side: "user", player: "CA" }] }),
    lanceReg(10, 13),
  ]);
  const at = (m) => flow.minutes.find((e) => e.minute === m)?.value;
  assert.ok(Math.abs(at(10) - 2.5) < 1e-9, `min10=${at(10)}`);
  assert.ok(Math.abs(at(9) - 1.0) < 1e-9, `min9=${at(9)}`);
  assert.ok(Math.abs(at(11) - 2.5 * 0.55) < 1e-9, `min11=${at(11)}`);
  assert.ok(Math.abs(at(12) - 2.5 * 0.55 ** 2) < 1e-9, `min12=${at(12)}`);
});

test("F2 fluxo: limite de ±4 e escanteio somando ao evento que gerou", () => {
  const flow = flowForRegisters([
    lanceReg(0, 3, {
      events: [
        { type: "gol", side: "user", player: "CA" },
        { type: "defesa", side: "user", player: "CA" },
        { type: "trave", side: "user", player: "CA" },
      ],
    }),
  ]);
  assert.equal(flow.minutes.find((e) => e.minute === 3).value, 4);
  const corner = flowForRegisters([
    lanceReg(0, 3, {
      events: [
        { type: "defesa", side: "opp", player: "PE" },
        { type: "escanteio", side: "opp", player: null },
      ],
    }),
  ]);
  assert.ok(Math.abs(corner.minutes.find((e) => e.minute === 3).value - -2.0) < 1e-9);
});

test("F2 fluxo: gol anulado com ícone e impulso 1,5; cartão com impulso 0 e ícone", () => {
  const anulado = flowForRegisters([
    lanceReg(0, 3, {
      events: [
        { type: "gol", side: "user", player: "CA" },
        { type: "var", side: "user", player: "CA" },
      ],
    }),
  ]);
  assert.ok(Math.abs(anulado.minutes.find((e) => e.minute === 3).value - 1.5) < 1e-9);
  assert.ok(anulado.icons.some((i) => i.type === "gol-anulado" && i.side === "user" && i.minute === 3));
  assert.ok(!anulado.icons.some((i) => i.type === "gol"));
  const terr = territoryForRegister(
    lanceReg(0, 3, {
      events: [
        { type: "gol", side: "user", player: "CA" },
        { type: "var", side: "user", player: "CA" },
      ],
    }),
  );
  assert.equal(terr.at(-1).label, "Revisão do VAR");

  const card = flowForRegisters([
    lanceReg(0, 3, { events: [{ type: "amarelo", side: "opp", player: "ZE" }] }),
  ]);
  assert.equal(card.minutes.find((e) => e.minute === 3).value, 0);
  assert.ok(card.icons.some((i) => i.type === "amarelo" && i.side === "opp"));
});

test("F2 fluxo: blocos de 15 nos limites +2 e -2", () => {
  const block = (diff) =>
    flowForRegisters([lanceReg(0, 15, { chance: { user: diff > 0 ? diff : 0, opp: diff < 0 ? -diff : 0 } })])
      .blocks15[0];
  const mkDiff = (sum) => (sum * 44) / 15;
  assert.equal(block(mkDiff(1.99)).label, "Equilibrado");
  assert.equal(block(mkDiff(2.01)).label, "usuario melhor");
  assert.equal(block(mkDiff(-1.99)).label, "Equilibrado");
  assert.equal(block(mkDiff(-2.01)).label, "adversario melhor");
});

test("F2 fluxo: prefixo da metade igual ao começo do cálculo completo; picos por tempo", () => {
  const regs = [];
  for (let i = 0; i < 30; i++) {
    regs.push(
      lanceReg(i * 3, i * 3 + 3, {
        events: i === 15 ? [{ type: "gol", side: "user", player: "CA" }] : [],
      }),
    );
  }
  const full = flowForRegisters(regs);
  const half = flowForRegisters(regs.filter((r) => r.to <= 45));
  const halfMinutes = half.minutes.filter((e) => e.minute <= 45);
  assert.deepEqual(full.minutes.filter((e) => e.minute <= 45), halfMinutes);
  assert.ok(full.peaks.secondHalf.user >= 2.5, `pico 2o tempo=${full.peaks.secondHalf.user}`);
  assert.equal(full.blocks15.length, 6);
});

test("F2 defesa: goleiro do usuário salva → impulso negativo e minuto da defesa é do adversário", () => {
  const ev = [{ type: "defesa", side: "opp", player: "GK Titular" }];
  const flow = flowForRegisters([lanceReg(0, 3, { events: ev })]);
  assert.ok(
    Math.abs(flow.minutes.find((e) => e.minute === 3).value - -1.5) < 1e-9,
    "defesa do goleiro do usuário gera impulso negativo (lado do chute)",
  );
  const terr = territoryForRegister(lanceReg(0, 4, { events: ev }));
  const last = terr.at(-1);
  assert.equal(last.side, "opp");
  assert.equal(last.label, "Defesa do goleiro");
});

test("F2: territory.js e flow.js não importam nada que sorteie", () => {
  for (const rel of ["territory", "flow"]) {
    const src = fs.readFileSync(new URL(`../script/match/visual/${rel}.js`, import.meta.url), "utf8");
    assert.equal(/^\s*import\s/m.test(src), false, `${rel}.js não deve ter imports`);
    assert.equal(/Math\.random|createRNG|matchRng|simCore/.test(src), false, rel);
  }
});

test("teamColors: parse, distancia e reserva do adversario", () => {
  assert.deepEqual(parseColorToRgb("#ff0000"), { r: 255, g: 0, b: 0 });
  assert.ok(parseColorToRgb("hsl(0, 100%, 50%)"));
  assert.equal(colorDistance("#111111", "#111111"), 0);
  assert.ok(colorDistance("#111111", "#444444") < 90);
  const vasco = getTeamKitColors("Vasco da Gama");
  assert.equal(vasco.primary, "#111111");
  assert.equal(vasco.reserve, "#444444");
  const fixed = resolveKitColors(vasco, getTeamKitColors("Botafogo"));
  assert.equal(fixed.userColor, "#111111");
  assert.equal(fixed.oppColor, FALLBACK_KIT_COLOR);
  const distinct = resolveKitColors(vasco, getTeamKitColors("Palmeiras"));
  assert.equal(distinct.oppColor, "#006437");
  const hslKit = resolveKitColors({ primary: "#ff0000" }, { primary: "hsl(120, 60%, 40%)", reserve: "#00ff00" });
  assert.equal(hslKit.oppColor, "hsl(120, 60%, 40%)");
});

test("F4 contraste: Vasco >= 3:1 no gramado e Vasco x Botafogo distintas por 90+", () => {
  assert.ok(contrastRatio(ensureContrastOnGrass("#111111"), GRASS_COLOR) >= 3);
  const disp = resolveDisplayColors(getTeamKitColors("Vasco da Gama"), getTeamKitColors("Botafogo"));
  assert.ok(contrastRatio(disp.userColor, GRASS_COLOR) >= 3, `Vasco ${disp.userColor} x gramado`);
  assert.ok(contrastRatio(disp.oppColor, GRASS_COLOR) >= 3, `Botafogo ${disp.oppColor} x gramado`);
  assert.ok(colorDistance(disp.userColor, disp.oppColor) >= 90, `distância=${colorDistance(disp.userColor, disp.oppColor).toFixed(1)}`);
  assert.notEqual(disp.userColor, disp.oppColor);
  const pal = resolveDisplayColors(getTeamKitColors("Vasco da Gama"), getTeamKitColors("Palmeiras"));
  assert.ok(contrastRatio(pal.oppColor, GRASS_COLOR) >= 3);
  assert.ok(colorDistance(pal.userColor, pal.oppColor) >= 90);
});

function makeRecordingCtx() {
  const calls = { arcs: [], texts: [], rects: [], gradients: [], lines: 0 };
  let tx = 0;
  let ty = 0;
  const stack = [];
  const ctx = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "",
    textBaseline: "",
    save() { stack.push([tx, ty]); },
    restore() { const s = stack.pop(); if (s) [tx, ty] = s; },
    translate(x, y) { tx += x; ty += y; },
    arc(x, y, r) { calls.arcs.push({ x: tx + x, y: ty + y, r }); },
    beginPath() {},
    moveTo() { calls.lines++; },
    lineTo() { calls.lines++; },
    quadraticCurveTo() { calls.lines++; },
    closePath() {},
    rect(x, y, w, h) { calls.rects.push({ x, y, w, h, clip: true }); },
    clip() {},
    fill() {},
    stroke() {},
    fillRect(x, y, w, h) { calls.rects.push({ x, y, w, h, fillRect: true, style: ctx.fillStyle }); },
    strokeRect(x, y, w, h) { calls.rects.push({ x, y, w, h, strokeRect: true }); },
    fillText(t, x, y) { calls.texts.push({ t, x, y }); },
    measureText: (t) => ({ width: String(t).length * 10 }),
    createLinearGradient(x0, y0, x1, y1) {
      const g = { x0, y0, x1, y1, stops: [], addColorStop(o, c) { this.stops.push([o, c]); } };
      calls.gradients.push(g);
      return g;
    },
  };
  const reset = () => {
    calls.arcs.length = 0;
    calls.texts.length = 0;
    calls.rects.length = 0;
    calls.gradients.length = 0;
    calls.lines = 0;
  };
  return { ctx, calls, reset };
}

function mountTerritoryStage(state, reducedMotion) {
  const rec = makeRecordingCtx();
  const labelEl = { textContent: "", style: {} };
  let rafCb = null;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancel = globalThis.cancelAnimationFrame;
  const prevDoc = globalThis.document;
  globalThis.requestAnimationFrame = (cb) => { rafCb = cb; return 1; };
  globalThis.cancelAnimationFrame = () => {};
  globalThis.document = { addEventListener() {}, removeEventListener() {} };
  const handle = mountMatchStage({
    canvas: { width: 1050, height: 680, getContext: () => rec.ctx },
    legendEl: null, sealEl: null, skipBtn: null, captionEl: null, labelEl,
    tacticsTabBtn: null, tacticsPanelEl: null,
    presenter: { isHolding: () => false, skipCurrent() {} },
    getState: () => state,
    reducedMotion,
  });
  const frame = (t) => {
    rec.reset();
    const cb = rafCb;
    rafCb = null;
    cb(t);
  };
  const destroy = () => {
    handle.destroy();
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancel;
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  };
  return { handle, rec, frame, destroy, labelEl };
}

function f4State(entry, over = {}) {
  const userSlots = getTacticalPositions("4-3-3");
  const oppSlots = getTacticalPositions("4-4-2");
  return {
    minute: entry?.minute || 0,
    clockMinute: entry?.minute || 0,
    territoryEntry: entry || null,
    seed: 424242,
    userName: "Vasco da Gama",
    oppName: "Botafogo",
    userColor: "#c8ccd2",
    oppColor: "#f1f5f9",
    userSlots,
    oppSlots,
    userNames: userSlots.map((_, i) => `U${i}`),
    oppNames: oppSlots.map((_, i) => `O${i}`),
    possession: 50,
    scoreDiff: 0,
    block: blockHintsFromTactics({ posture: "balanced", pressure: "medium", rhythm: "normal", marking: "zona" }),
    ...over,
  };
}

test("F4 sombra: faixa, perigo, rótulo e opacidade batem com territoryForRegister minuto a minuto", () => {
  const registers = [
    lanceReg(10, 14, {
      possession: 62,
      chance: { user: 30, opp: 12 },
      events: [
        { type: "chance", side: "user", player: "CA" },
        { type: "chute-para-fora", side: "user", player: "CA" },
      ],
    }),
    lanceReg(14, 17, { events: [{ type: "defesa", side: "opp", player: "GK Titular" }] }),
    lanceReg(17, 20, { events: [{ type: "gol", side: "user", player: "CA" }] }),
    lanceReg(43, 45),
  ];
  const byMinute = buildTerritoryByMinute(registers);
  const expected = registers.flatMap((r) => territoryForRegister(r));
  assert.equal(Object.keys(byMinute).length, expected.length);
  for (const entry of expected) {
    assert.deepEqual(byMinute[entry.minute], entry);
    const shadow = territoryShadowFor(entry);
    assert.equal(shadow.opacity, TERRITORY_OPACITIES[entry.danger], `min ${entry.minute}`);
    assert.equal(shadow.arrows, Math.min(3, entry.danger), `min ${entry.minute}`);
    assert.equal(shadow.label, entry.label);
    assert.equal(shadow.zone, entry.zone);
    assert.equal(shadow.areaOutline, entry.danger >= 3 && shadow.cut === false, `min ${entry.minute}`);
    const fromOwnGoal = TERRITORY_ZONE_FRONT[entry.zone];
    assert.ok(Math.abs(shadow.front - (entry.side === "opp" ? 1 - fromOwnGoal : fromOwnGoal)) < 1e-9);
  }
  const noEvent = territoryForRegister(lanceReg(0, 4, { possession: 50 }));
  assert.ok(noEvent.every((m) => m.label !== "Ataque perigoso"), "Ataque perigoso só com finalização");
  const prep = expected.find((m) => m.minute === 13);
  assert.equal(prep.label, "Ataque perigoso");
  const defesa = expected.find((m) => m.minute === 17);
  assert.equal(defesa.side, "opp", "defesa conta como pressão de quem chutou (adversário)");
  assert.equal(defesa.label, "Defesa do goleiro");
  assert.equal(defesa.zone, "area");
  const cut = byMinute[45];
  assert.equal(cut.label, "Intervalo");
  assert.equal(territoryShadowFor(cut).cut, true);
  assert.equal(territoryShadowFor(byMinute[20]).danger, 4, "gol perigo 4");
  assert.equal(territoryShadowFor(byMinute[20]).arrows, 3, "setas até três");
});

test("F4 desenho: gol desenha sombra em degrade, rótulo do time e contorno da área; corte só rótulo", () => {
  const golEntry = { minute: 20, side: "user", zone: "area", danger: 4, label: "Gol!" };
  const state = f4State(golEntry);
  const { rec, frame, destroy, labelEl } = mountTerritoryStage(state, true);
  try {
    frame(1000);
    assert.equal(rec.calls.gradients.length, 1);
    const alpha = Number(rec.calls.gradients[0].stops[0][1].match(/,([\d.]+)\)$/)?.[1]);
    assert.ok(alpha > 0.6, `presença reforçada da cor escura: alfa=${alpha} (puro seria 0.55)`);
    assert.ok(alpha <= 0.8);
    assert.equal(territoryPresenceBoost("#c8ccd2", "#f1f5f9") > 1, true);
    assert.equal(territoryPresenceBoost("#f1f5f9", "#c8ccd2"), 1);
    assert.equal(labelEl.textContent, "● Vasco da Gama - Gol!");
    const gradEnd = rec.calls.gradients[0].stops[1][1];
    assert.ok(Number(gradEnd.match(/,([\d.]+)\)$/)?.[1]) > 0.2, "degrade perceptível até a frente");
    assert.ok(rec.calls.rects.some((r) => r.strokeRect && r.w === 130), "contorno da grande área");

    state.territoryEntry = { minute: 45, side: "user", zone: "meio", danger: 0, label: "Intervalo" };
    state.clockMinute = 45;
    state.minute = 45;
    frame(1016);
    assert.equal(rec.calls.gradients.length, 0, "intervalo sem sombra");
    assert.equal(labelEl.textContent, "Intervalo");
  } finally {
    destroy();
  }
});

test("F4 renderizador: bola segue a faixa do minuto", () => {
  const stageSrc = fs.readFileSync(new URL("../script/match/visual/stageRenderer.js", import.meta.url), "utf8");
  const terrSrc = stageSrc.slice(stageSrc.indexOf("function drawTerritory"), stageSrc.indexOf("function drawPlayerShape"));
  assert.match(terrSrc, /ctx\.lineWidth = 18/, "bandas largas, não risquinhos");
  assert.match(terrSrc, /d \+= 64/, "bandas espaçadas");

  const ballXFor = (entry) => {
    const st = f4State(entry);
    const m = mountTerritoryStage(st, true);
    try {
      m.frame(3000);
      const ball = m.rec.calls.arcs.find((a) => a.r === 8);
      assert.ok(ball, "bola desenhada");
      return ball.x;
    } finally {
      m.destroy();
    }
  };
  const userDanger = { minute: 13, side: "user", zone: "area", danger: 3, label: "Ataque perigoso" };
  const oppDanger = { minute: 13, side: "opp", zone: "area", danger: 3, label: "Ataque perigoso" };
  assert.ok(ballXFor(userDanger) > 55 + 940 * 0.6, "Ataque perigoso do usuário: bola no terço de ataque");
  assert.ok(ballXFor(oppDanger) < 55 + 940 * 0.4, "Ataque perigoso do adversário: bola no terço dele");
});

test("F4 pontos: nenhum no modo normal; presentes no especial e ausentes depois", () => {
  const entry = { minute: 12, side: "user", zone: "meio", danger: 1, label: "Bola segura" };
  const state = f4State(entry);
  const { handle, rec, frame, destroy } = mountTerritoryStage(state, false);
  try {
    frame(1000);
    assert.equal(rec.calls.arcs.filter((a) => a.r === 15).length, 0, "modo normal sem pontos");
    const golEvt = { kind: "gol", side: "user", scorer: state.userNames[10], minute: 12 };
    handle.onStart(golEvt, { evt: golEvt, startedAt: 1000, durationMs: 3400 });
    frame(1016);
    assert.ok(rec.calls.arcs.filter((a) => a.r === 15).length >= 11, "pontos durante o especial");
    handle.onEnd();
    frame(1032);
    assert.equal(rec.calls.arcs.filter((a) => a.r === 15).length, 0, "pontos somem com o especial");
  } finally {
    destroy();
  }
});

test("F4 movimento: sem reduzido a frente desliza em 400ms; reduzido troca direto", () => {
  const meio = { minute: 10, side: "user", zone: "meio", danger: 1, label: "Bola segura" };
  const area = { minute: 11, side: "user", zone: "area", danger: 4, label: "Gol!" };
  const shadowWidth = (rec) => {
    const g = rec.calls.gradients[0];
    const rect = rec.calls.rects.find((r) => r.fillRect && r.style === g);
    return rect ? rect.w : null;
  };

  const stateA = f4State(meio);
  const a = mountTerritoryStage(stateA, false);
  try {
    a.frame(1000);
    assert.ok(Math.abs(shadowWidth(a.rec) - 940 * 0.52) < 2);
    stateA.territoryEntry = area;
    stateA.clockMinute = 11;
    stateA.minute = 11;
    a.frame(1016);
    assert.ok(shadowWidth(a.rec) < 940 * 0.75, `deslizando: ${shadowWidth(a.rec)}`);
    a.frame(1416);
    assert.ok(Math.abs(shadowWidth(a.rec) - 940 * 0.95) < 2, `chegou ao alvo: ${shadowWidth(a.rec)}`);
  } finally {
    a.destroy();
  }

  const stateB = f4State(meio);
  const b = mountTerritoryStage(stateB, true);
  try {
    b.frame(2000);
    stateB.territoryEntry = area;
    stateB.clockMinute = 11;
    stateB.minute = 11;
    b.frame(2016);
    assert.ok(Math.abs(shadowWidth(b.rec) - 940 * 0.95) < 2, `reduzido troca direto: ${shadowWidth(b.rec)}`);
  } finally {
    b.destroy();
  }
});

test("F4: sombra não usa visualSeed, Math.random nem matchRng", () => {
  const src = fs.readFileSync(new URL("../script/match/visual/stageRenderer.js", import.meta.url), "utf8");
  const start = src.indexOf("export function territoryShadowFor");
  const end = src.indexOf("export function mountMatchStage");
  assert.ok(start >= 0 && end > start);
  const segment = src.slice(start, end);
  assert.equal(/createVisualRandom|visualSeed|Math\.random|matchRng/.test(segment), false);
  const drawStart = src.indexOf("function drawTerritory");
  const drawEnd = src.indexOf("function drawPlayerShape");
  assert.equal(/createVisualRandom|Math\.random|matchRng/.test(src.slice(drawStart, drawEnd)), false);
});

test("bestSpecificSkills: sempre as 2 maiores notas da ficha, e são as que as cartas mostram", async () => {
  const { bestSpecificSkills, renderTopSkills, renderDetailedSkillsGrid } = await import("../script/ui/cardComponents.js");
  for (const club of ["vascodagama", "arsenal"]) {
    const { squad } = JSON.parse(fs.readFileSync(new URL(`../data/teams/${club}.json`, import.meta.url), "utf8"));
    for (const p of squad) {
      const top = bestSpecificSkills(p);
      const all = [...renderDetailedSkillsGrid(p, { showMetaBar: false }).matchAll(/<b>(\d+)<\/b>/g)].map((m) => Number(m[1])).sort((a, b) => b - a);
      assert.deepEqual(top.map((s) => s.val), all.slice(0, 2), p.name);
      top.forEach((s) => assert.ok(renderTopSkills(p).includes(`<span>${s.label}</span><b>${s.val}</b>`), p.name));
    }
  }
  assert.equal(bestSpecificSkills({}).length, 2, "ficha vazia ainda mostra duas");
});

test("Card padrão: titular só com o básico, reserva com as duas habilidades", async () => {
  const { renderLineupCard } = await import("../script/ui/cardComponents.js");
  const p = { name: "Fulano <b>", age: 20, fitness: 90, aptitude: ["ZD"], stats: { def: 80 } };
  const starter = renderLineupCard(p, { pos: "ZD", rating: 80 });
  const bench = renderLineupCard(p, { pos: "ZD", rating: 80, bench: true, meta: "Nº 3" });
  assert.doesNotMatch(starter, /top-skills|player-card-meta|<b>"/);
  assert.equal(bench.match(/<div class="top-skills">.*<\/div>/s)[0].match(/<b>\d+<\/b>/g).length, 2);
  assert.match(bench, /player-card-meta">Nº 3/);
  const render = fs.readFileSync(new URL("../script/ui/render.js", import.meta.url), "utf8");
  assert.equal(render.match(/innerHTML = renderLineupCard\(/g).length, 2, "Prancheta e banco usam o mesmo card");
});

test("Escala única: acompanha a janela pela menor proporção, sem degrau e sem encolher o notebook", async () => {
  const { uiScale } = await import("../script/ui/uiScale.js");
  assert.equal(uiScale(1366, 768), 1);
  assert.equal(uiScale(1100, 700), 1);
  assert.ok(uiScale(1920, 911) < uiScale(1920, 945) && uiScale(1920, 945) < uiScale(1920, 1080));
  assert.ok(uiScale(1920, 945) - uiScale(1920, 911) < 0.05, "barra de favoritos não muda o tamanho das telas");
  assert.equal(uiScale(9000, 9000), 2);
});

test("topAttributes: 2 maiores com rótulo curto, desempate pela ordem da ficha, goleiro e ficha vazia", async () => {
  const { topAttributes } = await import("../script/ui/cardComponents.js");
  const fmt = (p) => topAttributes(p).map((a) => `${a.label} ${a.val}`).join(", ");
  assert.equal(fmt({ stats: { vel: 80, fin: 85, pas: 70, dri: 85, def: 40, fis: 60, sta: 77 } }), "Fin 85, Dri 85");
  assert.equal(fmt({ stats: { alc: 82, seg: 80, esp: 79, ref: 84, pos: 81, vel: 50, sta: 70 } }), "Ref 84, Alc 82");
  assert.equal(fmt({ stats: { sta: 90, fis: 88 } }), "Fôl 90, Fís 88");
  assert.equal(fmt({}), "");
});
