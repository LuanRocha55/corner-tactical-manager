// Ficha do jogador: atributos, cores, travas e as três origens.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const views = {};
const box = { innerHTML: "", style: {}, querySelector: () => null, querySelectorAll: () => [] };
globalThis.window = { addEventListener() {}, switchMainView() {} };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.document = {
  getElementById: (id) => (id === "playerDetailView" ? box : views[id] || null),
  querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }),
  body: { classList: { add() {}, remove() {}, toggle() {} } }, documentElement: { style: {} },
};
const v = `?v=${(await import("../script/core/appVersion.js")).APP_VERSION}`;
const load = async (p) => import(p).catch(() => import(p + v));
const Sheet = await load("../script/ui/playerSheet.js");
const { squad } = await load("../script/core/appCore.js");
const { Storage } = await load("../script/core/appStorage.js");
const { talkRestriction } = await load("../script/player/playerEditor.js");

const data = JSON.parse(fs.readFileSync(new URL("../data/teams/vascodagama.json", import.meta.url), "utf8")).squad;
const field = structuredClone(data.find((p) => p.aptitude[0] === "ZD"));
const deal = (you) => ({ kind: "sell", playerId: 1, club: "Sporting", state: "yours", steps: [{ who: "club" }, ...(you ? [{ who: "you" }] : [])] });
const coach = (deals = []) => ({ currentDate: "2026-01-20", dealDesk: { deals } });

async function own(extra, deals) {
  squad.length = 0;
  squad.push({ ...structuredClone(field), id: 1, status: "titular", contractMonths: 23, ...extra });
  Storage.getCoachInfo = async () => coach(deals);
  await Sheet.renderOwnSheet(1);
  return { html: box.innerHTML, txt: box.innerHTML.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ") };
}

test("os 6 atributos abrem nas 29 habilidades específicas, cada uma em um só grupo", () => {
  const keys = Sheet.GROUPS.flatMap((g) => g[3]);
  assert.equal(new Set(keys).size, 29);
  assert.equal(keys.length, 29);
  const groups = Sheet.attributeGroups(field);
  assert.equal(groups.flatMap((g) => g.skills).length, 29, "dados reais têm as 29");
  assert.ok(groups.flatMap((g) => g.skills).every((s) => s.label), "todas têm nome");
  assert.equal(groups.filter((g) => g.top).length, 2);
});

test("barras usam as cores das notas de desempenho, com azul a partir de 90", () => {
  const color = (n) => Sheet.attrColor(n).match(/--perf-(\w+)/)[1];
  assert.deepEqual([90, 89, 70, 69, 65, 64, 60, 59].map(color), ["blue", "green", "green", "yellow", "yellow", "orange", "orange", "red"]);
});

test("contrato aparece como data, contada da data da carreira", async () => {
  const { txt } = await own();
  assert.match(txt, /Contrato até dez 2027 · 23 meses/);
});

test("Listar, Venda rápida e Rescindir só travam depois que você responde", async () => {
  const locked = (html) => (html.match(/<button[^>]*(data-market|data-act="sell"|data-act="release")[^>]* disabled/g) || []).length;
  assert.equal(locked((await own()).html), 0);
  assert.equal(locked((await own({}, [deal(false)])).html), 0, "proposta parada não trava");
  assert.equal(locked((await own({}, [deal(true)])).html), 5);
  assert.equal(talkRestriction(coach([deal(false)]), squad[0]), null);
  assert.match(talkRestriction(coach([deal(true)]), squad[0]), /Sporting/);
});

test("jogador emprestado ao clube não mostra venda nem rescisão", async () => {
  const { html, txt } = await own({ loan: { until: "2026-12-31", from: "Porto" } });
  assert.doesNotMatch(html, /data-act="(sell|release)"|data-market/);
  assert.match(txt, /Emprestado pelo Porto/);
});

test("jogador de outro clube abre com a comparação e sem ações de elenco", async () => {
  await own();
  const player = { ...structuredClone(field), id: 1, name: "Outro <b>", aptitude: ["ZD", "<img src=x>"], loan: undefined };
  await Sheet.openExternalSheet({
    player, club: "Porto", title: "Porto", backText: "Voltar ao Mercado", back() {}, compare: true,
    boxes: [{ title: "No Porto", rows: [["Salário", "€1"]] }], actions: [{ label: "Fazer proposta", primary: true, run() {} }],
  });
  const html = box.innerHTML;
  assert.match(html, /id="detailComparison"/);
  assert.match(html, /Fazer proposta/);
  assert.match(html, /Outro &lt;b&gt;/);
  assert.doesNotMatch(html, /<img src=x>/, "posição vinda do save também é escapada");
  assert.doesNotMatch(html, /data-act="|data-market|detailSeasonStats/);
});

test("a regra de escala única fecha a lista de telas e inclui a Ficha", () => {
  const css = fs.readFileSync(new URL("../css/views.css", import.meta.url), "utf8");
  const rule = css.match(/:is\(#leagueView,([^{]*)\{\s*zoom: var\(--ui, 1\);/)?.[1];
  assert.ok(rule?.trim().endsWith(")"), "sem o parêntese o navegador ignora a regra inteira");
  assert.match(rule, /#playerDetailView/);
});
