// Cofre de saves em arquivo: a carreira sobrevive a troca de porta, navegador e app.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { createVault } = require("../desktop/saveVault.js");
const { createServer } = require("../desktop/serve.js");
const realFetch = globalThis.fetch;
let copies = 0;

async function start(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "corner-cofre-"));
  const vault = createVault(dir);
  const server = createServer(vault);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => {
    server.close();
    server.closeAllConnections();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { dir, vault, base: `http://127.0.0.1:${server.address().port}` };
}

// Um "navegador" novo: módulos, localStorage e IndexedDB próprios.
async function browser(base) {
  const data = new Map();
  const ls = {
    getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k),
    key: (i) => [...data.keys()][i], get length() { return data.size; },
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "corner-nav-"));
  for (const f of ["appStorage.js", "saveVaultClient.js"]) fs.copyFileSync(new URL(`../script/core/${f}`, import.meta.url), path.join(dir, f.replace(".js", ".mjs")));
  const main = path.join(dir, "appStorage.mjs");
  fs.writeFileSync(main, fs.readFileSync(main, "utf8").replace("./saveVaultClient.js", "./saveVaultClient.mjs"));
  const { Storage } = await import(`file://${main.replaceAll("\\", "/")}?n=${++copies}`);
  const db = new Map();
  const idb = {
    get: async (k) => structuredClone(db.get(k)), set: async (k, v) => void db.set(k, structuredClone(v)),
    del: async (k) => void db.delete(k), clear: async () => db.clear(),
  };
  const use = () => {
    globalThis.idbKeyval = idb;
    globalThis.localStorage = ls;
    globalThis.location = { protocol: "http:", hostname: "localhost" };
    globalThis.fetch = (u, o) => realFetch(u.startsWith("/") ? base + u : u, o);
  };
  use();
  return { Storage, use };
}
const settle = () => new Promise((r) => setTimeout(r, 1300));

test("carreira criada num navegador aparece em outro, e a cópia mais nova vale", async (t) => {
  const { base, dir } = await start(t);
  const a = await browser(base);
  assert.equal(await a.Storage.syncSaves(), true);
  const id = await a.Storage.createSlot("Carreira: Teste", "vasco.json", "Vasco");
  await a.Storage.saveCoachInfo({ name: "Teste", budget: 10 });
  await a.Storage.saveSquad([{ id: 1, name: "Um" }]);
  await settle();
  assert.ok(fs.existsSync(path.join(dir, `${id}.json`)));

  const b = await browser(base);
  await b.Storage.syncSaves();
  assert.deepEqual((await b.Storage.getSlots()).map((s) => s.name), ["Carreira: Teste"]);
  await b.Storage.setActiveSlot(id);
  assert.equal((await b.Storage.getSquad())[0].name, "Um");
  await b.Storage.saveCoachInfo({ name: "Teste", budget: 99 });
  await settle();

  a.use();
  await a.Storage.syncSaves();
  assert.equal((await a.Storage.getCoachInfo()).budget, 99);
});

test("gravação que não deu tempo de ir para o arquivo vai na próxima abertura", async (t) => {
  const { base, vault } = await start(t);
  const a = await browser("http://127.0.0.1:1");
  assert.equal(await a.Storage.syncSaves(), false, "sem servidor segue só no navegador");
  const id = await a.Storage.createSlot("Offline", "x.json", "X");
  await a.Storage.saveCoachInfo({ name: "Off" });
  globalThis.fetch = (u, o) => realFetch(base + u, o);
  await a.Storage.syncSaves();
  assert.equal(vault.read(id).data.coachInfo.name, "Off");
});

test("save antigo sem id: o de cada endereço ganha id próprio e nenhum cobre o outro", async (t) => {
  const { base, vault } = await start(t);
  for (const name of ["Ana", "Bia"]) {
    const nav = await browser(base);
    await nav.Storage.setActiveSlot("default");
    await nav.Storage.saveCoachInfo({ name });
    await nav.Storage.saveSlotsList([{ id: "default", name, teamName: "T", lastPlayed: 5 }]);
    await nav.Storage.syncSaves();
    assert.equal((await nav.Storage.getCoachInfo()).name, name, "a carreira ativa continua a mesma");
  }
  assert.deepEqual(vault.list().slots.map((s) => s.meta.name).sort(), ["Ana", "Bia"]);
});

test("excluir some de todos os navegadores, mas o arquivo fica em excluidos", async (t) => {
  const { base, dir, vault } = await start(t);
  const a = await browser(base);
  await a.Storage.syncSaves();
  const id = await a.Storage.createSlot("Vai sair", "x.json", "X");
  await a.Storage.saveCoachInfo({ name: "S" });
  await settle();
  const b = await browser(base);
  await b.Storage.syncSaves();
  await b.Storage.deleteSlot(id);
  assert.equal(vault.list().slots.length, 0);
  assert.equal(fs.readdirSync(path.join(dir, "excluidos")).length, 1);
  a.use();
  await a.Storage.syncSaves();
  assert.equal((await a.Storage.getSlots()).length, 0);
  assert.equal(vault.list().slots.length, 0, "não volta a partir da cópia antiga");
});

test("arquivo estragado cai para a cópia anterior", async (t) => {
  const { dir, vault } = await start(t);
  const rec = (n) => ({ meta: { id: "s1", name: "x" }, savedAt: n, data: { n } });
  vault.write("s1", rec(1));
  vault.write("s1", { ...rec(2), base: 1 });
  fs.writeFileSync(path.join(dir, "s1.json"), '{"meta":');
  assert.equal(vault.read("s1").savedAt, 1);
  vault.write("s1", { ...rec(3), base: 1 });
  assert.equal(vault.read("s1").savedAt, 3);
});

test("servidor recusa outro site, caminho fora da pasta e arquivo oculto", async (t) => {
  const { base } = await start(t);
  assert.equal((await realFetch(`${base}/__saves`)).status, 403, "sem o cabeçalho do jogo");
  assert.equal((await realFetch(`${base}/__saves/..%2Fx`, { headers: { "x-corner": "1" } })).status, 400);
  assert.equal((await realFetch(`${base}/.git/config`)).status, 403);
  assert.notEqual((await realFetch(`${base}/..%2f..%2fpackage.json`)).status, 200);
  assert.equal((await realFetch(`${base}/%00`)).status, 400);
  assert.equal((await realFetch(`${base}/index.html`)).status, 200);
  const http = await import("node:http");
  const status = await new Promise((r) => http.get(`${base}/`, { headers: { host: "mau.exemplo" } }, (res) => { res.resume(); r(res.statusCode); }));
  assert.equal(status, 403);
});

test("aba antiga não grava por cima: as duas versões ficam", async (t) => {
  const { base, vault } = await start(t);
  const a = await browser(base);
  await a.Storage.syncSaves();
  const id = await a.Storage.createSlot("Carreira", "x.json", "X");
  await a.Storage.saveCoachInfo({ week: 10 });
  await settle();
  const b = await browser(base);
  await b.Storage.syncSaves();
  await b.Storage.setActiveSlot(id);
  await b.Storage.saveCoachInfo({ week: 30 });
  await settle();

  a.use(); // a aba A segue aberta na semana 10 e grava duas vezes
  await a.Storage.saveInbox([{ id: 1 }]);
  await settle();
  await a.Storage.saveCoachInfo({ week: 11 });
  await settle();
  assert.equal(vault.read(id).data.coachInfo.week, 30, "o arquivo mais avançado fica intacto");
  const slots = vault.list().slots.map((s) => s.meta);
  assert.equal(slots.length, 2);
  const copy = slots.find((s) => s.id !== id);
  assert.match(copy.name, /outra cópia/);
  assert.equal(vault.read(copy.id).data.coachInfo.week, 11, "a aba A continua na versão dela");
  assert.equal((await a.Storage.getCoachInfo()).week, 11);
});

test("sem espaço para as marcas no navegador, o save novo não volta para o antigo", async (t) => {
  const { base, vault } = await start(t);
  const a = await browser(base);
  await a.Storage.syncSaves();
  const id = await a.Storage.createSlot("Cheio", "x.json", "X");
  await a.Storage.saveCoachInfo({ week: 1 });
  await settle();
  globalThis.localStorage.setItem = () => { throw new Error("QuotaExceededError"); };
  await a.Storage.saveCoachInfo({ week: 2 });
  await a.Storage.syncSaves();
  assert.equal((await a.Storage.getCoachInfo()).week, 2);
  assert.ok(vault.list().slots.some((s) => vault.read(s.meta.id).data.coachInfo.week === 2));
  assert.ok(vault.read(id));
});

test("excluir com o cofre fora do ar vale na próxima abertura; cópia renomeada não trava as outras", async (t) => {
  const { base, dir, vault } = await start(t);
  const a = await browser(base);
  await a.Storage.syncSaves();
  const id = await a.Storage.createSlot("Sai", "x.json", "X");
  await a.Storage.saveCoachInfo({ name: "S" });
  await settle();
  globalThis.fetch = async () => { throw new Error("fora do ar"); };
  await a.Storage.deleteSlot(id);
  a.use();
  fs.writeFileSync(path.join(dir, "a1.169.json"), "{}");
  fs.writeFileSync(path.join(dir, "a1.json"), JSON.stringify({ meta: { id: "outro", name: "n" }, savedAt: 1, data: {} }));
  vault.write("bom", { meta: { id: "bom", name: "Boa" }, savedAt: 5, data: { coachInfo: { name: "B" } } });
  await a.Storage.syncSaves();
  assert.deepEqual((await a.Storage.getSlots()).map((s) => s.id), ["bom"]);
  assert.deepEqual(vault.list().slots.map((s) => s.meta.id), ["bom"]);
});
