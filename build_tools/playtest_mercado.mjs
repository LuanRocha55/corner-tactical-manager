// Playtest da tela de Mercado no Chrome de verdade, pelo protocolo de depuração
// (sem dependência nova). Cria uma carreira num perfil temporário, filtra, abre
// ficha, negocia, compra, empresta, põe à venda e vende, e mede a lista.
// Uso: node build_tools/playtest_mercado.mjs [pasta-das-imagens]   (CHROME=caminho, se preciso)
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = process.argv[2];
const CHROME = [
  process.env.CHROME,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].find((p) => p && fs.existsSync(p));
if (!CHROME) throw new Error("Chrome não encontrado: defina CHROME");

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp" };
const server = http.createServer((req, res) => {
  const file = path.join(root, decodeURIComponent(req.url.split("?")[0]));
  if (!file.startsWith(root) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "corner-mercado-"));
const chrome = spawn(CHROME, ["--headless=new", "--no-first-run", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const wsUrl = await new Promise((resolve, reject) => {
  let buf = "";
  chrome.stderr.on("data", (d) => {
    buf += d;
    const m = buf.match(/DevTools listening on (ws:\S+)/);
    if (m) resolve(m[1]);
  });
  setTimeout(() => reject(new Error("Chrome não respondeu")), 15000).unref();
});
const port = new URL(wsUrl).port;
const page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let seq = 0;
const waiting = new Map();
const errors = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id) waiting.get(m.id)?.(m);
  else if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  else if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push(m.params.args.map((a) => a.value || a.description).join(" "));
};
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const id = ++seq;
    waiting.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
const js = async (code) => {
  const r = await send("Runtime.evaluate", { expression: `(async()=>{${code}})()`, awaitPromise: true, returnByValue: true });
  if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description);
  return r.result.result.value;
};
const size = (w, h, s = 1) => send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: s, mobile: false });
const shot = async (name) => {
  if (!outDir) return;
  await js("await new Promise(r=>setTimeout(r,900))");
  const r = await send("Page.captureScreenshot", { format: "png" });
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, `${name}.png`), Buffer.from(r.result.data, "base64"));
};
const HELPERS = `
  window.q = (s) => document.querySelector("#transferView " + s);
  window.pause = (ms = 60) => new Promise((r) => setTimeout(r, ms));
  window.until = async (f, what) => { for (let i = 0; i < 500; i++) { const v = await f(); if (v) return v; await pause(40); } throw new Error("esperou demais: " + what); };
  window.hit = async (s) => { const el = await until(() => q(s), s); el.click(); await pause(); };
  window.put = async (s, v) => { const el = q(s); el.value = v; for (const t of ["input", "change"]) el.dispatchEvent(new Event(t, { bubbles: true })); await pause(180); };
  window.okModal = async () => { const b = await until(() => [...document.querySelectorAll("button")].find((x) => x.offsetParent && /^(OK|Confirmar|Entendi|Continuar)$/i.test(x.textContent.trim())), "modal"); await pause(150); b.click(); await pause(250); };
  const map = JSON.parse(document.querySelector('script[type="importmap"]').textContent).imports;
  window.mod = (p) => import(new URL(map["./script/" + p] || "./script/" + p, location.href).href);
  window.desk = (s) => document.querySelector("#negotiationView " + s);
  window.deskValue = async (v) => { const r = desk("#ngxRange"); r.value = Math.ceil(v / Number(r.step)) * Number(r.step); r.dispatchEvent(new Event("input", { bubbles: true })); await pause(); };
  window.deskSend = async () => { desk("[data-send]").click(); await pause(); desk("[data-confirm]").click(); await pause(200); };
  window.save = async () => (await mod("core/appStorage.js")).Storage;`;
const results = [];
const check = (name, ok, detail = "") => {
  results.push(ok);
  console.log(`${ok ? "ok   " : "FALHA"} ${name}${detail ? `: ${detail}` : ""}`);
};
const nextDay = () => js('const s = await save(), c = await s.getCoachInfo(), D = await mod("core/dealDesk.js"); c.currentDate = D.addDays(c.currentDate, 1); await s.saveCoachInfo(c); await (await mod("ui/negotiationView.js")).syncDesk();');
const load = async () => {
  await js('localStorage.setItem("fut_jump_to_dash","true"); setTimeout(()=>location.reload(),0)');
  await new Promise((r) => setTimeout(r, 1200));
  await js(HELPERS);
  await js('await until(() => document.getElementById("dashboardView")?.style.display === "grid", "Painel")');
};

try {
  await send("Runtime.enable");
  await send("Page.enable");
  await size(1366, 768);
  await send("Page.navigate", { url: `${base}/index.html` });
  await new Promise((r) => setTimeout(r, 1800));
  await js(HELPERS);
  await js(`
    const A = await mod("core/appCore.js"), S = await save(), F = await mod("core/financeEngine.js");
    (await mod("core/rng.js")).setCareerSeed(424242);
    const t = await (await fetch("data/teams/borussiadortmund.json")).json();
    A.squad.length = 0; A.squad.push(...structuredClone(t.squad)); F.assignInitialContracts(A.squad);
    await S.saveCoachInfo({ name: "Teste", teamFile: "borussiadortmund.json", teamName: "Borussia Dortmund", specialty: "4-3-3", playstyle: "possession", startDate: "1/1/2026", currentDate: "2026-01-12", budget: 50000000, calendarType: "eu", careerSeed: 424242, archivedNews: [], proposals: [], boardConfidence: 50, crowdConfidence: 50, seasonObjectives: [], events: { pending: null, history: [], seasonAgenda: [], rngSeed: 0, season: null }, careerSchema: 2 });
    await S.setCurrentTeamFile("borussiadortmund.json"); await S.setCurrentFormation("4-3-3"); await S.saveSquad(A.squad);
    await (await mod("league/leagueCore.js")).createNewLeague("eu");`);
  await load();

  // 1. Abrir e filtrar, com medida de tempo até o quadro ser pintado.
  const time = (code) => js(`const paint = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))); const t0 = performance.now(); ${code}; await paint(); return Math.round(performance.now() - t0);`);
  const open = await time('window.switchMainView("transfer"); await until(() => q("tr[data-key]"), "lista")');
  await js("await pause(400)");
  await shot("01-comprar-1366");
  const all = await time('q("[data-act=clear]").click(); q(\'[data-st="none"]\').click(); await until(() => /1[0-9]\\.\\d{3}/.test(q(".mk-rt em").textContent), "todos")');
  const total = await js('return q(".mk-rt em").textContent');
  const sort = await time('q("[data-sort=price]").click(); await until(() => q("th.s [data-sort=price]"), "ordem")');
  const more = await time('q("[data-act=more]").click(); await until(() => document.querySelectorAll("#transferView tr[data-key]").length === 120, "mais 60")');
  check("medidas da lista", open < 3000 && all < 500 && sort < 500 && more < 200, `abrir ${open} ms, ${total} sem filtro ${all} ms, reordenar ${sort} ms, mais 60 linhas ${more} ms`);

  await js('await hit("[data-act=clear]"); await hit(\'[data-pos="VOL"]\'); await put("#mkOvr", "78"); await put("#mkMax", "20"); await put("#mkAgeMax", "28");');
  const bad = await js('return [...document.querySelectorAll("#transferView tr[data-key]")].filter((r) => { const c = r.cells; return +c[1].textContent > 28 || +c[2].textContent < 78; }).length');
  const n = await js('return document.querySelectorAll("#transferView tr[data-key]").length');
  check("filtros de posição, OVR, preço e idade", n > 0 && bad === 0, `${n} linhas, ${bad} fora do filtro`);
  await js('await put("#mkName", "bellingham")');
  check("busca por nome acha quem não está à venda", await js('return /Bellingham/.test(q(".mk-body").innerText)') || (await js('await hit("[data-act=clear]"); await put("#mkName", "bellingham"); return /Bellingham/.test(q(".mk-body").innerText)')));

  // 2. Ficha com hexágono, observar e negociar até comprar.
  await js(`await hit("[data-act=clear]"); await hit('[data-st="loan"]'); await hit('[data-st="pre"]'); await put("#mkMax", "8"); await put("#mkOvr", "76"); await hit("tr[data-key]"); await until(() => q(".hex svg"), "hexágono");`);
  await shot("02-ficha");
  check("ficha com hexágono de 6 atributos", (await js('return document.querySelectorAll("#transferView .hex text").length')) === 6);
  await js('await hit("[data-act=watch]"); await until(() => /Observando/.test(q(".ng")?.innerText), "observando"); window.__ask = (await mod("ui/marketView.js")).parseMoney(q(".ng .kv").innerText.match(/Preço pedido\\s*(€[^\\n]*)/i)[1]); await hit("[data-act=purchase]"); await until(() => desk("[data-send]"), "mesa de negociação");');
  const before = await js('const s = await save(), c = await s.getCoachInfo(); return { budget: c.budget, n: (await s.getSquad()).length }');
  // Paga o preço pedido na lista: o clube responde no dia seguinte.
  await js('await deskValue(window.__ask); await deskSend(); await until(async () => (await (await save()).getCoachInfo()).dealDesk.deals[0]?.state === "waiting", "enviada");');
  await shot("03-negociar-clube");
  await nextDay();
  const st1 = await js('return (await (await save()).getCoachInfo()).dealDesk.deals[0]?.stage');
  check("pagar o preço pedido na lista fecha com o clube", st1 === "player", st1);
  await js('window.switchMainView("negotiation", { dealId: (await (await save()).getCoachInfo()).dealDesk.deals[0].id }); await until(() => desk("[data-op=accept]"), "etapa do jogador"); desk(\'[data-op="accept"]\').click(); await pause();');
  await shot("04-negociar-jogador");
  await js('await deskSend(); await until(async () => !(await (await save()).getCoachInfo()).dealDesk.deals.length, "contratado"); window.switchMainView("dashboard"); window.switchMainView("transfer"); await until(() => q("tr[data-key]"), "lista"); await pause(300);');
  const after = await js('const s = await save(), c = await s.getCoachInfo(); return { budget: c.budget, n: (await s.getSquad()).length, last: (await s.getSquad()).at(-1).name, watch: c.market.watch.length, hist: c.market.history[0], inbox: (await s.getInbox()).some((m) => /Reforço anunciado/.test(m.title)) }');
  check("compra: elenco, caixa, histórico e Inbox", after.n === before.n + 1 && after.budget === before.budget - after.hist.value && after.inbox, `${after.last}, caixa ${before.budget / 1e6} para ${after.budget / 1e6} mi`);

  // 3. Empréstimo de chegada.
  await js(`await hit("[data-act=clear]"); for (const s of ["sale", "pre"]) await hit('[data-st="' + s + '"]'); await put("#mkOvr", "74"); await hit("tr[data-key]"); await until(() => q(".hex svg"), "hex"); await hit("[data-act=talk]"); await put("#mkForm", "loanOption"); await put("#mkVal", "9 mi"); await hit("[data-act=sendclub]"); await until(() => q("#mkWage"), "jogador"); await put("#mkWage", "900"); await hit("[data-act=sendplayer]"); await okModal();`);
  const loan = await js("return (await (await save()).getSquad()).at(-1).loan");
  check("empréstimo com opção", loan?.until === "2026-06-30" && loan.option > 0, `até ${loan?.until}, opção ${loan?.option / 1e6} mi`);

  // 4. Pré-contrato.
  await js(`await hit("[data-act=clear]"); for (const s of ["sale", "loan"]) await hit('[data-st="' + s + '"]'); await put("#mkOvr", "74"); await hit("tr[data-key]"); await until(() => q(".hex svg"), "hex"); await hit("[data-act=talk]"); await put("#mkWage", "900"); await hit("[data-act=sendplayer]"); await okModal();`);
  check("pré-contrato fica para julho", (await js("return (await (await save()).getCoachInfo()).market.preContracts[0]?.arrives")) === "2026-07-01");

  // 5. Pôr à venda, receber proposta (passagem do tempo real do jogo), contrapropor e vender.
  await js('await hit("[data-tab=sell]"); await hit("[data-act=list]"); await put("#mkAsk", "1"); await hit("[data-act=savelist]"); await until(() => q("[data-unlist]"), "na lista");');
  await js(`const s = await save(), M = await mod("core/marketData.js"), A = await mod("core/appCore.js"); const c = await s.getCoachInfo();
    for (let d = 14; d < 31 && !c.proposals.length; d++) { c.currentDate = "2026-01-" + d; await M.advanceMarketAndSave(c, A.saveToLocal); }
    window.switchMainView("dashboard"); window.switchMainView("transfer"); await until(() => q("[data-prop]"), "proposta");`);
  await shot("05-minhas-vendas");
  const strip = await js('const b = await until(() => q(".ngx-strip"), "faixa") && q(".mk-bud"), m = q(".mk-main").getBoundingClientRect(), v = document.getElementById("transferView").getBoundingClientRect(); return b.scrollHeight <= b.clientHeight + 1 && b.getBoundingClientRect().bottom <= m.top && m.bottom <= v.bottom + 1 && m.height > 300');
  check("faixa Em negociação não esmaga o orçamento", strip);
  const b2 = await js('const s = await save(), c = await s.getCoachInfo(); return { budget: c.budget, n: (await s.getSquad()).length }');
  const due = await js('const c = await (await save()).getCoachInfo(); return [c.proposals[0].deadline, c.dealDesk.deals[0]?.deadline]');
  check("proposta tem um prazo só, o da mesa", due[0] === due[1], due.join(" e "));
  await js('await hit("[data-prop]"); await until(() => desk("[data-op=accept]"), "mesa"); desk("[data-op=accept]").click(); await pause();');
  await shot("06-proposta");
  await js('await deskSend(); await until(() => /Venda fechada/.test(desk(".ngx-done")?.innerText || ""), "venda fechada"); window.switchMainView("transfer"); await until(() => q("[data-tab=mov]"), "mercado"); await pause(300);');
  const alive = true;
  const a2 = await js('const s = await save(), c = await s.getCoachInfo(); return { budget: c.budget, n: (await s.getSquad()).length, h: c.market.history[0] }');
  check("venda: jogador sai e o dinheiro entra", alive && a2.n === b2.n - 1 && a2.budget === b2.budget + a2.h.value, `${a2.h.name} ao ${a2.h.to}, ${a2.h.value / 1e6} mi`);

  await js('await hit("[data-tab=mov]"); await until(() => q(".rk"), "movimentações");');
  await shot("07-movimentacoes");
  check("movimentações dos outros clubes", (await js('return document.querySelectorAll("#transferView .fi").length')) > 10);
  const twice = await js(`const M = await mod("core/marketData.js"), c = await (await save()).getCoachInfo(); const sold = (await M.loadWorldTransfers(c)).sort((a, b) => b.value - a.value)[0];
    await hit('[data-tab="buy"]'); await hit("[data-act=clear]"); await put("#mkName", sold.name); return [...document.querySelectorAll("#transferView tr[data-key]")].filter((r) => r.textContent.includes(sold.name)).map((r) => r.dataset.key.split("#")[0] === sold.toFile);`);
  check("quem já trocou de clube aparece só no novo", twice.length === 1 && twice[0], JSON.stringify(twice));

  // 6. Recarregar o app: tudo continua no save.
  await load();
  const kept = await js('const s = await save(), c = await s.getCoachInfo(); return { n: (await s.getSquad()).length, pre: c.market.preContracts.length, schema: c.market.schema }');
  check("depois de recarregar, o save está igual", kept.n === a2.n && kept.pre === 1 && kept.schema === 1);
  await size(1920, 1080);
  await js('window.switchMainView("transfer"); await until(() => q("tr[data-key]"), "lista"); await pause(600);');
  await shot("08-comprar-1920");
  const over = await js('const r = q(".mk-main").getBoundingClientRect(), v = document.getElementById("transferView").getBoundingClientRect(); return r.bottom <= v.bottom + 1 && document.documentElement.scrollWidth <= innerWidth');
  check("sem estouro de layout em 1920x1080", over);
  const own = errors.filter((e) => !/ERR_|Failed to load resource|badge/i.test(e));
  check("nenhum erro de script no console", own.length === 0, own.slice(0, 3).join(" | "));
} catch (e) {
  results.push(false);
  console.error("FALHA", e.message, errors.slice(0, 4).join(" | "));
  await shot("erro").catch(() => {});
} finally {
  ws.close();
  const gone = new Promise((r) => chrome.once("exit", r));
  chrome.kill();
  await gone;
  server.close();
  try {
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
  } catch {
    console.log(`perfil temporário ainda em uso, pode apagar depois: ${profile}`);
  }
  console.log(`${results.filter(Boolean).length}/${results.length} verificações passaram`);
  process.exitCode = results.every(Boolean) ? 0 : 1;
}
