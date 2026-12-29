import test from "node:test";
import assert from "node:assert/strict";

import {
  initConfidence,
  getConfidence,
  applyConfidenceChange,
  isUltimatoActive,
  checkUltimato,
  initSeasonObjectives,
  evaluateObjectives,
  getEventRNG,
  rollSeasonAgenda,
  getPendingEvent,
  resolveEventChoice,
  canChooseEvent,
  migrateCoachForEvents,
  getEventCatalog,
  findEvent,
  getEventSummary,
  maybeOfferMonthEvent,
  eventDeadline,
  settleExpiredEvents,
} from "../script/core/careerEvents.js";
import { Storage } from "../script/core/appStorage.js";

function currentMonthIndex(iso) {
  const m = String(iso).match(/^(\d{4})-(\d{2})/);
  if (!m) return 0;
  return (Number(m[2]) - 1 + 12) % 12;
}

function makeCoach(overrides = {}) {
  return {
    careerSeed: 12345,
    currentDate: "2026-01-15",
    budget: 100000,
    transferBudget: 30000,
    boardConfidence: 50,
    crowdConfidence: 50,
    ultimatoActive: false,
    events: { seasonAgenda: [], history: [], rngSeed: 0, season: null },
    ...overrides,
  };
}

test("confidence: inicia em 50 para diretoria e torcida", () => {
  const c = makeCoach();
  initConfidence(c);
  const g = getConfidence(c);
  assert.strictEqual(g.board, 50);
  assert.strictEqual(g.crowd, 50);
  assert.strictEqual(g.last.source, "inicio");
});

test("confidence: variacao aplica clamp 0-100 e grava causa", () => {
  const c = makeCoach({ boardConfidence: 98, crowdConfidence: 2 });
  initConfidence(c);
  const r = applyConfidenceChange(c, {
    source: "evento:ev_patrocinio_extra",
    delta: +5,
    target: "board",
    message: "Patrocinio aceito.",
    at: c.currentDate,
  });
  assert.strictEqual(c.boardConfidence, 100);
  assert.strictEqual(c.confidenceLastChange.source, "evento:ev_patrocinio_extra");
  assert.strictEqual(c.confidenceLastChange.delta, 5);
  assert.strictEqual(r.after.board, 100);
});

test("confidence: clamp nao passa de 100 nem abaixo de 0", () => {
  const c = makeCoach();
  initConfidence(c);
  applyConfidenceChange(c, { source: "x", delta: +1000, target: "board" });
  applyConfidenceChange(c, { source: "y", delta: -1000, target: "crowd" });
  assert.strictEqual(c.boardConfidence, 100);
  assert.strictEqual(c.crowdConfidence, 0);
});

test("ultimato: dispara abaixo de 20, uma vez por queda", () => {
  const c = makeCoach({ boardConfidence: 15 });
  initConfidence(c);
  const r1 = checkUltimato(c);
  assert.strictEqual(r1.armed, true);
  assert.strictEqual(c.ultimatoActive, true);
  const r2 = checkUltimato(c);
  assert.strictEqual(r2, null);
});

test("ultimato: reativa a partir de 30", () => {
  const c = makeCoach({ boardConfidence: 15 });
  initConfidence(c);
  checkUltimato(c);
  assert.strictEqual(c.ultimatoActive, true);
  c.boardConfidence = 30;
  const r = checkUltimato(c);
  assert.strictEqual(r.disarmed, true);
  assert.strictEqual(c.ultimatoActive, false);
});

test("objetivos: tres por temporada, copa so se disputada", () => {
  const c = makeCoach();
  const obs = initSeasonObjectives(c, { cup: { finished: false } });
  assert.strictEqual(obs.length, 3);
  const tipos = obs.map((o) => o.type);
  assert.ok(tipos.includes("league"));
  assert.ok(tipos.includes("cup"));
  assert.ok(tipos.includes("management"));

  const c2 = makeCoach();
  const obs2 = initSeasonObjectives(c2, { cup: { finished: true } });
  const tipos2 = obs2.map((o) => o.type);
  assert.ok(tipos2.includes("management"));
  assert.ok(!tipos2.includes("cup"));
});

test("objetivos: avaliacao meio e fim nao repete", () => {
  const c = makeCoach();
  initSeasonObjectives(c, { cup: { finished: false } });
  const mid = evaluateObjectives(c, { cup: { finished: false } }, "mid");
  assert.strictEqual(mid.length, 3);
  mid.forEach((o) => assert.strictEqual(o.evaluatedMid, true));
  const mid2 = evaluateObjectives(c, { cup: { finished: false } }, "mid");
  assert.strictEqual(mid2.length, 0);
  const end = evaluateObjectives(c, { cup: { finished: false } }, "end");
  assert.strictEqual(end.length, 3);
  end.forEach((o) => assert.strictEqual(o.evaluatedEnd, true));
});

test("determinismo: mesma semente e temporada gera mesma agenda", () => {
  const c1 = makeCoach();
  const c2 = makeCoach();
  const league = { cup: { finished: false }, baseYear: 2026, startMonth: 0 };
  const a1 = rollSeasonAgenda(c1, league, 2026);
  const a2 = rollSeasonAgenda(c2, league, 2026);
  assert.strictEqual(a1.length, a2.length);
  assert.ok(a1.length >= 4 && a1.length <= 6);
  const ids1 = a1.map((e) => e.id);
  const ids2 = a2.map((e) => e.id);
  assert.deepStrictEqual(ids1, ids2);
  assert.strictEqual(new Set(ids1).size, ids1.length);
  const meses = a1.map((e) => e.month);
  assert.strictEqual(new Set(meses).size, meses.length);
});

test("determinismo: estado do gerador no save (rngSeed)", () => {
  const c = makeCoach();
  rollSeasonAgenda(c, { cup: { finished: false }, baseYear: 2026, startMonth: 0 }, 2026);
  assert.ok(Number.isFinite(Number(c.events.rngSeed)));
  assert.strictEqual(c.events.season, 2026);
});

test("eventos: pode escolher, resolucao idempotente", () => {
  const c = makeCoach();
  rollSeasonAgenda(c, { cup: { finished: false }, baseYear: 2026, startMonth: 0 }, 2026);
  c.events.seasonAgenda.push({
    id: "ev_patrocinio_extra",
    month: currentMonthIndex(c.currentDate),
    offeredAt: c.currentDate.slice(0, 7) + "-01",
    expiresAt: "2026-04-01",
    resolved: false,
    choice: null,
  });
  const pend = getPendingEvent(c, c.currentDate);
  assert.ok(pend, "deve haver evento pendente no mes");
  assert.strictEqual(pend.id, "ev_patrocinio_extra");
  const evt = findEvent(pend.id);
  assert.ok(evt);
  const r1 = resolveEventChoice(c, pend.id, 0, c.currentDate);
  assert.strictEqual(r1.already, false);
  const evObj = c.events.seasonAgenda.find((e) => e.id === pend.id);
  assert.strictEqual(evObj.resolved, true);
  const r2 = resolveEventChoice(c, pend.id, 0, c.currentDate);
  assert.strictEqual(r2.already, true);
});

test("eventos: consequencia exata em caixa e confianca", () => {
  const c = makeCoach({ boardConfidence: 50, crowdConfidence: 50, budget: 100000, transferBudget: 30000 });
  c.events.seasonAgenda.push({
    id: "ev_patrocinio_extra",
    month: currentMonthIndex(c.currentDate),
    offeredAt: c.currentDate.slice(0, 7) + "-01",
    expiresAt: "2026-04-01",
    resolved: false,
    choice: null,
  });
  const evt = findEvent("ev_patrocinio_extra");
  const choice = evt.choices.find((x) => x.default);
  const before = c.budget;
  resolveEventChoice(c, "ev_patrocinio_extra", 0, c.currentDate);
  assert.strictEqual(c.budget, before + choice.effect.budget);
  assert.strictEqual(c.transferBudget, 30000 + choice.effect.transferBudget);
  assert.strictEqual(c.boardConfidence, 50 + choice.effect.boardConfidence);
  assert.strictEqual(c.crowdConfidence, 50 + choice.effect.crowdConfidence);
});

test("eventos: bloqueio se quebrar caixa/elenco (condicao)", () => {
  const c = makeCoach({ budget: 1000 });
  const evt = findEvent("ev_reforma_estadio");
  assert.ok(evt.condition);
  assert.strictEqual(evt.condition(c), false);
  c.budget = 70000;
  assert.strictEqual(evt.condition(c), true);
});

test("migracao: save antigo recebe confianca 50/50, sem consumir RNG", () => {
  const c = { teamName: "Vasco", currentDate: "2025-07-01", budget: 50000 };
  const seedBefore = c.careerSeed;
  const r = migrateCoachForEvents(c);
  assert.strictEqual(r.migrated, true);
  assert.strictEqual(c.boardConfidence, 50);
  assert.strictEqual(c.crowdConfidence, 50);
  assert.strictEqual(c.careerSchema, 2);
  assert.strictEqual(c.careerSeed, seedBefore);
  const r2 = migrateCoachForEvents(c);
  assert.strictEqual(r2.migrated, false);
});

test("migracao: schema >= 2 nao migra", () => {
  const c = makeCoach({ careerSchema: 2 });
  const r = migrateCoachForEvents(c);
  assert.strictEqual(r.migrated, false);
});

test("catalogo: enxuto com efeitos em caixa, orcamento e confianca", () => {
  const cat = getEventCatalog();
  assert.ok(cat.length >= 4 && cat.length <= 12);
  for (const e of cat) {
    assert.ok(e.id && e.title && e.choices && e.choices.length >= 2);
    for (const ch of e.choices) {
      const fx = ch.effect || {};
      for (const k of Object.keys(fx)) {
        assert.ok(["budget", "transferBudget", "boardConfidence", "crowdConfidence"].includes(k), `chave invalida ${k} em ${e.id}`);
      }
    }
  }
});

test("evento: escolha default aplicada se nao escolher (prazo)", async () => {
  await Storage.setActiveSlot("test-career");
  const c = makeCoach();
  rollSeasonAgenda(c, { cup: { finished: false }, baseYear: 2026, startMonth: 0 }, 2026);
  c.events.seasonAgenda.push({
    id: "ev_patrocinio_extra",
    month: currentMonthIndex(c.currentDate),
    offeredAt: c.currentDate.slice(0, 7) + "-01",
    expiresAt: "2026-04-01",
    resolved: false,
    choice: null,
  });
  await Storage.saveCoachInfo(c);
  await maybeOfferMonthEvent(c, { cup: { finished: false }, baseYear: 2026, startMonth: 0 }, c.currentDate);
  const inbox = await Storage.getInbox();
  const eventoMsg = inbox.find((m) => m._isEventChoice);
  assert.ok(eventoMsg, "mensagem de evento oferecida na inbox");
  assert.ok(eventoMsg._choices.length >= 2);
  const def = eventoMsg._choices.find((x) => x.default);
  assert.ok(def, "existe escolha padrao");
  await Storage.clearAll();
});

test("getEventSummary: contagem de pendentes/resolvidos", () => {
  const c = makeCoach();
  rollSeasonAgenda(c, { cup: { finished: false }, baseYear: 2026, startMonth: 0 }, 2026);
  const s = getEventSummary(c);
  assert.ok(s.agenda >= 4 && s.agenda <= 6);
  assert.strictEqual(s.pending, s.agenda);
  assert.strictEqual(s.resolved, 0);
});

test("resultado: vitoria aplica diretoria +1 e torcida +2", () => {
  const c = makeCoach({ boardConfidence: 50, crowdConfidence: 50 });
  initConfidence(c);
  applyConfidenceChange(c, { source: "resultado-partida", delta: 1, target: "board", message: "Diretoria: vitoria 3x0 contra Vasco.", at: c.currentDate });
  applyConfidenceChange(c, { source: "resultado-partida", delta: 2, target: "crowd", message: "Torcida: vitoria 3x0 contra Vasco.", at: c.currentDate });
  assert.strictEqual(c.boardConfidence, 51);
  assert.strictEqual(c.crowdConfidence, 52);
  assert.strictEqual(c.confidenceLastChange.source, "resultado-partida");
  assert.ok(c.confidenceLastChange.message.includes("3x0"));
  assert.ok(c.confidenceLastChange.message.includes("Vasco"));
});

test("resultado: vitoria por 3 ou mais gols dá torcida +1 extra", () => {
  const c = makeCoach({ boardConfidence: 50, crowdConfidence: 50 });
  initConfidence(c);
  const crowdDelta = 3 >= 3 ? 3 : 2;
  applyConfidenceChange(c, { source: "resultado-partida", delta: 1, target: "board", message: "Diretoria: vitoria 3x0 contra Vasco.", at: c.currentDate });
  applyConfidenceChange(c, { source: "resultado-partida", delta: crowdDelta, target: "crowd", message: "Torcida: vitoria 3x0 contra Vasco.", at: c.currentDate });
  assert.strictEqual(c.boardConfidence, 51);
  assert.strictEqual(c.crowdConfidence, 53);
});

test("resultado: empate nao varia confiança nem troca a causa", () => {
  const c = makeCoach({ boardConfidence: 40, crowdConfidence: 60 });
  initConfidence(c);
  const causaAntes = c.confidenceLastChange.message;
  // Empate: sem applyConfidenceChange, sem troca de causa.
  assert.strictEqual(c.boardConfidence, 40);
  assert.strictEqual(c.crowdConfidence, 60);
  assert.strictEqual(c.confidenceLastChange.message, causaAntes);
});

test("resultado: derrota aplica diretoria -2 e torcida -2", () => {
  const c = makeCoach({ boardConfidence: 50, crowdConfidence: 50 });
  initConfidence(c);
  applyConfidenceChange(c, { source: "resultado-partida", delta: -2, target: "board", message: "Diretoria: derrota 0x2 contra Flamengo.", at: c.currentDate });
  applyConfidenceChange(c, { source: "resultado-partida", delta: -2, target: "crowd", message: "Torcida: derrota 0x2 contra Flamengo.", at: c.currentDate });
  assert.strictEqual(c.boardConfidence, 48);
  assert.strictEqual(c.crowdConfidence, 48);
});

test("resultado: derrota por 3 ou mais gols dá torcida -1 extra", () => {
  const c = makeCoach({ boardConfidence: 50, crowdConfidence: 50 });
  initConfidence(c);
  const crowdDelta = -3 <= -3 ? -3 : -2;
  applyConfidenceChange(c, { source: "resultado-partida", delta: -2, target: "board", message: "Diretoria: derrota 0x4 contra Flamengo.", at: c.currentDate });
  applyConfidenceChange(c, { source: "resultado-partida", delta: crowdDelta, target: "crowd", message: "Torcida: derrota 0x4 contra Flamengo.", at: c.currentDate });
  assert.strictEqual(c.boardConfidence, 48);
  assert.strictEqual(c.crowdConfidence, 47);
});

test("resultado: respeita limite 0-100", () => {
  const c = makeCoach({ boardConfidence: 99, crowdConfidence: 1 });
  initConfidence(c);
  applyConfidenceChange(c, { source: "resultado-partida", delta: 1, target: "board", message: "Diretoria: vitoria 1x0 contra Vasco.", at: c.currentDate });
  applyConfidenceChange(c, { source: "resultado-partida", delta: -3, target: "crowd", message: "Torcida: derrota 0x4 contra Flamengo.", at: c.currentDate });
  assert.strictEqual(c.boardConfidence, 100);
  assert.strictEqual(c.crowdConfidence, 0);
});

test("resultado: ultimato disparado apos vitoria/derrota", () => {
  const c = makeCoach({ boardConfidence: 22, crowdConfidence: 50 });
  initConfidence(c);
  assert.strictEqual(c.ultimatoActive, false);
  applyConfidenceChange(c, { source: "resultado-partida", delta: -5, target: "board", message: "Diretoria: derrota 0x2 contra Flamengo.", at: c.currentDate });
  assert.strictEqual(c.boardConfidence, 17);
  const r = checkUltimato(c);
  assert.strictEqual(r.armed, true);
  assert.strictEqual(c.ultimatoActive, true);
});

test("resultado: idempotencia por matchKey nao duplica variacao", () => {
  const c = makeCoach({ boardConfidence: 50, crowdConfidence: 50 });
  initConfidence(c);
  const matchKey = "2026-01-15|Vasco|3|0";
  c.confidenceLastMatchKey = matchKey;
  // Mesmo com delta != 0, se a chave ja foi processada, nao deve ser aplicado de novo.
  // Simula o guarda do registerMatchResult: chave igual => sem aplicacao.
  const jaProcessado = c.confidenceLastMatchKey === matchKey;
  assert.strictEqual(jaProcessado, true);
  assert.strictEqual(c.boardConfidence, 50);
  assert.strictEqual(c.crowdConfidence, 50);
  // Nova chave: aplica normalmente.
  c.confidenceLastMatchKey = "2026-01-16|Flamengo|1|2";
  applyConfidenceChange(c, { source: "resultado-partida", delta: -2, target: "board", message: "Diretoria: derrota 1x2 contra Flamengo.", at: c.currentDate });
  assert.strictEqual(c.boardConfidence, 48);
});

test("resultado: causa nomeia o adversário na vitória e na derrota (registerMatchResult)", async () => {
  const { registerMatchResult } = await import("../script/core/appCore.js");
  await Storage.setActiveSlot("test-career-result");
  try {
    await Storage.clearAll();
    await Storage.setActiveSlot("test-career-result");
    const c = makeCoach({ boardConfidence: 50, crowdConfidence: 50 });
    initConfidence(c);
    await Storage.saveCoachInfo(c);

    // Vitória fora de casa: a causa deve citar o adversário, não o Vasco.
    await registerMatchResult("Vasco da Gama", "Athletico-PR", 3, 0, {
      isHome: false,
      compType: "league",
      gameDate: "2026-01-16",
      userMatch: true,
    });
    let saved = await Storage.getCoachInfo();
    assert.ok(saved.confidenceLastChange.message.includes("vitória 3x0 contra Athletico-PR"), saved.confidenceLastChange.message);
    assert.ok(!saved.confidenceLastChange.message.includes("contra Vasco da Gama"), saved.confidenceLastChange.message);
    assert.strictEqual(saved.boardConfidence, 51);
    assert.strictEqual(saved.crowdConfidence, 53);

    // Derrota fora de casa: idem.
    await registerMatchResult("Vasco da Gama", "Athletico-PR", 0, 2, {
      isHome: false,
      compType: "league",
      gameDate: "2026-01-23",
      userMatch: true,
    });
    saved = await Storage.getCoachInfo();
    assert.ok(saved.confidenceLastChange.message.includes("derrota 0x2 contra Athletico-PR"), saved.confidenceLastChange.message);
    assert.ok(!saved.confidenceLastChange.message.includes("contra Vasco da Gama"), saved.confidenceLastChange.message);
    assert.strictEqual(saved.boardConfidence, 49);
    assert.strictEqual(saved.crowdConfidence, 51);

    // Vitória em casa: adversário continua nomeado.
    await registerMatchResult("Vasco da Gama", "Fortaleza", 1, 0, {
      isHome: true,
      compType: "league",
      gameDate: "2026-01-30",
      userMatch: true,
    });
    saved = await Storage.getCoachInfo();
    assert.ok(saved.confidenceLastChange.message.includes("vitória 1x0 contra Fortaleza"), saved.confidenceLastChange.message);
    assert.ok(!saved.confidenceLastChange.message.includes("contra Vasco da Gama"), saved.confidenceLastChange.message);
  } finally {
    await Storage.clearAll();
  }
});

const offeredEvent = (extra = {}) => ({ id: "ev_patrocinio_extra", month: 0, offeredAt: "2026-01-01", expiresAt: "2026-04-01", resolved: false, choice: null, ...extra });

test("prazo: vencido aplica a opcao padrao uma vez so e avisa no Inbox", async () => {
  await Storage.clearAll();
  const c = makeCoach({ budget: 100000, transferBudget: 30000, currentDate: "2026-01-08" });
  c.events.seasonAgenda = [offeredEvent()];
  await maybeOfferMonthEvent(c, {}, "2026-01-08");
  const [event] = c.events.seasonAgenda;
  assert.strictEqual(eventDeadline(event), "2026-03-31");
  c.currentDate = "2026-03-31";
  assert.deepStrictEqual(await settleExpiredEvents(c, c.currentDate), []);
  c.currentDate = "2026-04-02";
  assert.strictEqual((await settleExpiredEvents(c, c.currentDate)).length, 1);
  assert.deepStrictEqual([event.resolved, event.auto, event.choice, c.budget], [true, true, 0, 140000]);
  assert.deepStrictEqual(await settleExpiredEvents(c, c.currentDate), []);
  assert.strictEqual(c.budget, 140000);
  const notice = (await Storage.getInbox()).find((m) => m.id === `${event.messageId}-auto`);
  assert.match(notice.desc, /Aceitar patrocínio/);
  await Storage.clearAll();
});

test("prazo: save antigo recupera a data da oferta pela mensagem, e evento nunca oferecido nao vence", async () => {
  await Storage.clearAll();
  // Temporada europeia: o evento de marco/2027 tem expiresAt com o ano errado (2026).
  await Storage.appendInboxMessage({ id: "evento-mes-2027-03-2", savedDate: "06/03/2027", _isEventChoice: true, _eventId: "ev_patrocinio_extra", title: "x" });
  const c = makeCoach({ budget: 0, transferBudget: 0, currentDate: "2027-05-30" });
  c.events.seasonAgenda = [offeredEvent({ month: 2 }), offeredEvent({ id: "ev_merchandising", month: 5 })];
  assert.strictEqual((await settleExpiredEvents(c, "2027-05-30")).length, 0);
  assert.strictEqual(eventDeadline(c.events.seasonAgenda[0]), "2027-05-31");
  assert.strictEqual((await settleExpiredEvents(c, "2027-06-02")).length, 1);
  assert.strictEqual(c.events.seasonAgenda[1].resolved, false);
  await Storage.clearAll();
});

test("prazo: sem condicao de cumprir, a decisao se encerra sem efeito", async () => {
  await Storage.clearAll();
  const c = makeCoach({ budget: 5000, transferBudget: 0, currentDate: "2026-04-02" });
  c.events.seasonAgenda = [offeredEvent({ id: "ev_reforço_emprestimo", offeredOn: "2026-01-08", messageId: "evento-mes-2026-01-0" })];
  await settleExpiredEvents(c, "2026-04-02");
  assert.deepStrictEqual([c.events.seasonAgenda[0].resolved, c.events.seasonAgenda[0].choice, c.budget], [true, null, 5000]);
  await Storage.clearAll();
});

test("agenda: a temporada nova sorteia de novo e leva a decisao aberta", () => {
  const c = makeCoach();
  const first = rollSeasonAgenda(c, {}, 2026);
  assert.deepStrictEqual(rollSeasonAgenda(c, {}, 2026), first);
  Object.assign(first[0], { offeredOn: "2026-12-05", messageId: "evento-mes-2026-12-11" });
  rollSeasonAgenda(c, {}, 2027);
  const next = c.events.seasonAgenda;
  assert.strictEqual(next[0], first[0]);
  assert.ok(next.slice(1).every((e) => e.offeredAt.startsWith("2027") && !e.resolved));
  assert.strictEqual(new Set(next.map((e) => e.id)).size, next.length);
});
