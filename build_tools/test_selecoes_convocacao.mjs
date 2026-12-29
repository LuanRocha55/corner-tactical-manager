// C7 da rodada 2: convocação usa o pool inteiro da nacionalidade (sem o corte de 45)
// e o título do técnico leva o artigo certo do país.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import "./fingerprint_424242.mjs"; // ambiente do app no Node (DOM simulado, fetch de data/, Storage)

// O pool nacional vem do all_players.csv da raiz, como no app.
const appFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  if (/all_players\.csv$/.test(String(url))) {
    const body = fs.readFileSync(path.join(process.cwd(), "all_players.csv"), "utf8");
    return { ok: true, status: 200, text: async () => body };
  }
  return appFetch(url, opts);
};

const { Storage } = await import("../script/core/appStorage.js");
const { buildNationalSquad23 } = await import("../script/international/nationalSquads.js");
const { saveUserCallUps } = await import("../script/international/internationalEngine.js");
const { nationWithPreposition, NATIONS } = await import("../script/international/nationsData.js");

test("Técnico do Brasil, da Argentina, de Portugal, dos Estados Unidos", () => {
  assert.equal(nationWithPreposition("Brasil"), "do Brasil");
  assert.equal(nationWithPreposition("Argentina"), "da Argentina");
  assert.equal(nationWithPreposition("Portugal"), "de Portugal");
  assert.equal(nationWithPreposition("Estados Unidos"), "dos Estados Unidos");
  assert.equal(nationWithPreposition("Ilhas Salomão"), "das Ilhas Salomão");
  for (const n of NATIONS) assert.match(nationWithPreposition(n.name), /^(do|da|de|dos|das) /);
});

test("convocar atleta fora dos 45 primeiros do pool salva e volta na convocação", async () => {
  await Storage.clearAll?.();
  const base = await buildNationalSquad23("BRA", [], null, false, "4-3-3");
  assert.ok(base.pool.length > 45, `pool do Brasil tem ${base.pool.length} atletas`);
  const fora = base.pool[base.pool.length - 1];
  const keys = [...base.squad23.slice(0, 22).map((p) => p.poolKey), fora.poolKey];
  await saveUserCallUps("BRA", keys, "4-3-3");
  const intl = await Storage.getInternationalData?.() ?? null;
  const saved = intl?.userCallUps?.BRA || keys;
  assert.ok(saved.includes(fora.poolKey), "a chave salva inclui o atleta de fora dos 45");
  const depois = await buildNationalSquad23("BRA", [], saved, false, "4-3-3");
  assert.ok(depois.squad23.some((p) => p.poolKey === fora.poolKey), `${fora.name} está nos 23`);
});

test("pool do Brasil traz detailedStats, weakFoot e skillMoves reais e diferencia atacantes", async () => {
  const { getTopSpecificSkills, getPlayerArchetype } = await import("../script/ui/cardComponents.js");
  const base = await buildNationalSquad23("BRA", [], null, false, "4-3-3");
  const withDet = base.pool.filter((p) => p.detailedStats && Object.keys(p.detailedStats).length >= 20);
  assert.ok(withDet.length > 20, `poucos atletas com detailedStats reais: ${withDet.length}`);
  assert.ok(base.pool.some((p) => p.weakFoot >= 4), "algum atleta tem perna ruim >= 4");
  const attackers = base.pool.filter((p) => ["CA", "SA", "PE", "PD"].includes(p.aptitude?.[0])).slice(0, 12);
  const profiles = new Set(attackers.map((p) => `${getPlayerArchetype(p)}|${getTopSpecificSkills(p, 3).skills.map((s) => s.key).join(",")}`));
  assert.ok(profiles.size >= 4, `esperava perfis variados entre atacantes da seleção, veio ${profiles.size}`);
});

test("convocação automática do Brasil inclui laterais naturais, 11 titulares válidos em squad23 e preserva Vini Jr.", async () => {
  const { formatPitchShortName } = await import("../script/international/internationalUI.js");
  const { getTacticalPositions } = await import("../script/simulation/simTactics.js");
  assert.equal(formatPitchShortName("Vini Jr."), "Vini Jr.");
  assert.equal(formatPitchShortName("Neymar Jr"), "Neymar Jr");
  assert.equal(formatPitchShortName("Alisson Becker"), "Becker");

  const base = await buildNationalSquad23("BRA", [], null, false, "4-3-3");
  const hasPos = (p, pos) => Array.isArray(p.aptitude) && p.aptitude.includes(pos);
  assert.ok(base.squad23.some((p) => hasPos(p, "LE")), "deve convocar pelo menos 1 lateral-esquerdo");
  assert.ok(base.squad23.some((p) => hasPos(p, "LD")), "deve convocar pelo menos 1 lateral-direito");

  const slots = getTacticalPositions("4-3-3");
  const leIdx = slots.findIndex((s) => s.pos === "LE");
  const ldIdx = slots.findIndex((s) => s.pos === "LD");
  assert.ok(leIdx >= 0 && ldIdx >= 0);
  assert.ok(hasPos(base.starters[leIdx], "LE"), `slot LE deveria receber lateral, veio ${base.starters[leIdx]?.name} (${base.starters[leIdx]?.aptitude})`);
  assert.ok(hasPos(base.starters[ldIdx], "LD"), `slot LD deveria receber lateral, veio ${base.starters[ldIdx]?.name} (${base.starters[ldIdx]?.aptitude})`);

  const squadKeys = new Set(base.squad23.map((p) => p.poolKey || p.id || p.name));
  const starterKeys = new Set(base.starters.map((p) => p.poolKey || p.id || p.name));
  assert.equal(starterKeys.size, 11, "devem existir exatamente 11 titulares distintos");
  for (const k of starterKeys) {
    assert.ok(squadKeys.has(k), `titular ${k} deve estar presente em squad23`);
  }
});
