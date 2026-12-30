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
  while (!sim.getSnapshot().isMatchEnded && guard++ < 120) await sim.stepMinute();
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

test("Temas das competições: todas têm tema e imagem local, texto com 4,5:1 sob o véu", async () => {
  const fs = await import("node:fs");
  const { COMPETITION_THEME_BY_NAME } = await import("../script/ui/competitionThemeMap.js");
  const { getCompetitionTheme } = await import("../script/ui/competitionTheme.js");
  const { LEAGUE_CATALOG } = await import("../script/core/leagueCatalog.js");
  const css = fs.readFileSync("css/competitionThemes.css", "utf8");
  const core = fs.readFileSync("script/league/leagueCore.js", "utf8");
  // Todas as competições do jogo: catálogo (nome cru e exibido), copas nacionais e reservas.
  const cups = [...core.slice(core.indexOf("const CUP_NAMES_BY_COUNTRY")).split("};")[0].matchAll(/: "([^"]+)"/g)].map((m) => m[1]);
  const all = new Set([
    ...Object.keys(LEAGUE_CATALOG), ...Object.values(LEAGUE_CATALOG).map((l) => l.displayName),
    ...cups, "Copa Nacional", "Campeonato Nacional", "Torneio Continental", "Champions League", "Copa Libertadores",
  ]);
  for (const name of all) assert.ok(COMPETITION_THEME_BY_NAME[name], `sem tema: ${name}`);
  assert.notEqual(getCompetitionTheme("DFB-Pokal"), getCompetitionTheme("Bundesliga (Alemanha)"));
  assert.notEqual(getCompetitionTheme("Champions League"), getCompetitionTheme("Premier League (Inglaterra)"));
  assert.equal(getCompetitionTheme("Copa do Brasil"), "copabr");

  // Véu de components.css: mistura sRGB de 40% de --comp-1 com preto, a 72% sobre a imagem.
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const lum = (c) => {
    const v = c.map((x) => x / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
  };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const over = (veil, px) => veil.map((v, i) => v * 0.72 + px[i] * 0.28);
  for (const id of new Set(Object.values(COMPETITION_THEME_BY_NAME))) {
    const m = css.match(new RegExp(`\\[data-comp-theme="${id}"\\] \\{ --comp-1: (#[0-9a-f]{6}); --comp-2: (#[0-9a-f]{6}); --comp-img: url\\("\\.\\./(assets/competitions/${id}\\.webp)"\\)`, "i"));
    assert.ok(m, `CSS do tema ${id}`);
    const veil = hex(m[1]).map((v) => v * 0.4);
    const text = hex(m[2]);
    const worst = Math.min(ratio(text, over(veil, [255, 255, 255])), ratio(text, over(veil, [0, 0, 0])));
    assert.ok(worst >= 4.5, `${id}: contraste ${worst.toFixed(2)} no pior pixel`);
    const buf = fs.readFileSync(m[3]);
    assert.ok(buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP", `${id}: WebP`);
    assert.ok(buf.length <= 60 * 1024, `${id}: ${buf.length} bytes`);
  }
});

test("Pré-jogo: agregado da volta na ordem do jogo de volta", async () => {
  const { aggregateOf } = await import("../script/match/preMatch.js");
  const ida = [{ home: "a", away: "b", homeScore: 2, awayScore: 1 }, { home: "c", away: "d", homeScore: 0, awayScore: 0 }];
  assert.equal(aggregateOf(ida, { home: "b", away: "a" }), "1x2");
  assert.equal(aggregateOf(ida, { home: "a", away: "b" }), "2x1");
  assert.equal(aggregateOf([{ home: "a", away: "b" }], { home: "b", away: "a" }), null, "ida sem placar");
  assert.equal(aggregateOf(undefined, { home: "b", away: "a" }), null);
});

test("Pré-jogo: últimos 5 batem com os jogos guardados, do mais recente ao mais antigo", async () => {
  const { lastResults } = await import("../script/match/preMatch.js");
  const t = (id, name, extra = {}) => ({ id, name, ...extra });
  const m = (home, away, hs, as) => ({ home, away, homeScore: hs, awayScore: as, played: hs != null });
  const leagueData = {
    startMonth: 0, baseYear: 2026, currentRound: 8,
    divisions: [
      {
        name: "Brasileirão Série A",
        table: [t("vasco", "Vasco da Gama", { isUser: true }), t("fla", "Flamengo"), t("bot", "Botafogo"), t("pal", "Palmeiras")],
        rounds: [
          [m("vasco", "fla", 1, 0)], [m("bot", "vasco", 2, 2)], [m("vasco", "pal", 0, 3)], [m("fla", "vasco", 1, 4)],
          [m("vasco", "bot", 1, 1)], [m("pal", "vasco", 0, 1)], [m("vasco", "fla", 2, 0)], [m("bot", "vasco", null, null)],
        ],
      },
      { name: "Brasileirão Série B", table: [t("spt", "Sport"), t("cea", "Ceará")], rounds: [[m("spt", "cea", 3, 1)], [m("cea", "spt", 0, 0)]] },
    ],
  };
  const vasco = lastResults(leagueData, "vasco");
  assert.deepEqual(vasco.map((r) => `${r.result} ${r.score} ${r.opp}`), [
    "V 2x0 FLA", "V 1x0 PAL", "E 1x1 BOT", "V 4x1 FLA", "D 0x3 PAL",
  ]);
  assert.ok(vasco.every((r) => r.type === "league"));
  // Adversário de outra divisão (jogo de copa): agenda da divisão dele.
  assert.deepEqual(lastResults(leagueData, "spt").map((r) => `${r.result} ${r.score} ${r.opp}`), ["E 0x0 CEA", "V 3x1 CEA"]);
  assert.deepEqual(lastResults(leagueData, "ninguem"), []);
});

test("Pré-jogo: favoritismo pela força e mando, sem sorteio", async () => {
  const { favoritism } = await import("../script/match/preMatch.js");
  assert.deepEqual(favoritism(80, 80), [57, 43], "mando pesa a favor do mandante");
  assert.deepEqual(favoritism(78, 80), [50, 50], "+2 de mando empata 2 de OVR");
  assert.deepEqual(favoritism(77, 86), [27, 73], "elenco bem mais forte é favorito fora");
  const [h, a] = favoritism(70, 90);
  assert.equal(h + a, 100);
});

test("Pré-jogo: último confronto vem do histórico real; sem jogo, null", async () => {
  const { lastMeeting } = await import("../script/match/preMatch.js");
  const hist = [
    { home: "Vasco da Gama", away: "Botafogo", oppTeam: "Botafogo", isHome: true, userScore: 2, oppScore: 1, date: "10/02/2026", timestamp: 1 },
    { home: "Santos", away: "Vasco da Gama", oppTeam: "Santos", isHome: false, userScore: 0, oppScore: 3, date: "15/03/2026", timestamp: 2 },
    { home: "Botafogo", away: "Vasco da Gama", oppTeam: "Botafogo", isHome: false, userScore: 1, oppScore: 1, date: "20/07/2026", timestamp: 3 },
  ];
  assert.deepEqual(lastMeeting(hist, "Botafogo"), { home: "Botafogo", away: "Vasco da Gama", homeScore: 1, awayScore: 1, when: "jul. 2026" });
  assert.deepEqual(lastMeeting(hist, "Santos"), { home: "Santos", away: "Vasco da Gama", homeScore: 3, awayScore: 0, when: "mar. 2026" });
  assert.equal(lastMeeting(hist, "Flamengo"), null);
  assert.equal(lastMeeting(null, "Flamengo"), null);
});

test("Pré-jogo: posição na tabela só depois de jogo disputado", async () => {
  const { teamPosition } = await import("../script/match/preMatch.js");
  const row = (id, pts, p = 1, gd = 0) => ({ id, pts, p, w: 0, gd, gf: 0 });
  const league = { divisions: [{ table: [row("a", 3), row("b", 6), row("c", 3, 1, 2)] }] };
  assert.equal(teamPosition(league, "b"), 1);
  assert.equal(teamPosition(league, "c"), 2, "desempate pelo saldo");
  assert.equal(teamPosition(league, "a"), 3);
  assert.equal(teamPosition({ divisions: [{ table: [row("a", 0, 0), row("b", 0, 0)] }] }, "a"), null, "1ª rodada: sem posição");
  assert.equal(teamPosition(league, "x"), null);
});

test("Adversário: OVR variado na API nativa, XI balanceado, técnico preenchido e inferFormation sem improvisar à toa", async () => {
  const { estimateApiNativePlayerOvr, finalizeSquadOrdering } = await import("../script/core/squadSync.js");
  const { resolveClubCoach } = await import("../script/match/matchEngine.js");
  // Se a API mandar OVR (ex.: 78) em `rating`, não pode saturar todo o time em 84.
  const apiOvrs = [
    { name: "Jogador A", rating: 78, appearances: 22, subIns: 1, goals: 8, assists: 4, age: 25, number: 9 },
    { name: "Jogador B", rating: 76, appearances: 10, subIns: 4, goals: 1, assists: 1, age: 20, number: 18 },
    { name: "Jogador C", rating: null, appearances: 0, subIns: 0, goals: 0, assists: 0, age: 19, number: 30 },
    { name: "Jogador D", rating: null, appearances: 25, subIns: 0, goals: 15, assists: 6, age: 27, number: 10 },
  ].map((p) => estimateApiNativePlayerOvr(p, 79));
  assert.ok(new Set(apiOvrs).size >= 3, `OVRs devem variar, obtido: ${apiOvrs}`);
  assert.ok(!apiOvrs.every((o) => o === 84), `OVRs não podem ficar todos em 84: ${apiOvrs}`);

  // finalizeSquadOrdering deve escolher 1 GOL e cobrir defesa, meio e ataque em vez de só topo de OVR.
  const raw = [
    { id: 1, name: "GK 1", ovr: 72, aptitude: ["GOL"] },
    { id: 2, name: "GK 2", ovr: 80, aptitude: ["GOL"] },
    { id: 3, name: "MEI 1", ovr: 82, aptitude: ["MEI"] },
    { id: 4, name: "MEI 2", ovr: 81, aptitude: ["MEI"] },
    { id: 5, name: "MEI 3", ovr: 80, aptitude: ["MEI"] },
    { id: 6, name: "MEI 4", ovr: 79, aptitude: ["MEI"] },
    { id: 7, name: "MEI 5", ovr: 78, aptitude: ["MEI"] },
    { id: 8, name: "LE 1", ovr: 70, aptitude: ["LE"] },
    { id: 9, name: "LD 1", ovr: 70, aptitude: ["LD"] },
    { id: 10, name: "ZE 1", ovr: 71, aptitude: ["ZE"] },
    { id: 11, name: "ZD 1", ovr: 71, aptitude: ["ZD"] },
    { id: 12, name: "VOL 1", ovr: 72, aptitude: ["VOL"] },
    { id: 13, name: "MC 1", ovr: 72, aptitude: ["MC"] },
    { id: 14, name: "PE 1", ovr: 71, aptitude: ["PE"] },
    { id: 15, name: "PD 1", ovr: 71, aptitude: ["PD"] },
    { id: 16, name: "CA 1", ovr: 72, aptitude: ["CA"] },
  ];
  const ordered = finalizeSquadOrdering(raw);
  const tit = ordered.filter((p) => p.status === "titular");
  assert.equal(tit.length, 11);
  assert.equal(tit.filter((p) => p.aptitude[0] === "GOL").length, 1);
  assert.ok(tit.some((p) => p.aptitude[0] === "LE") && tit.some((p) => p.aptitude[0] === "LD"), "laterais titulares");
  assert.ok(tit.some((p) => p.aptitude[0] === "CA"), "centroavante titular");

  // Técnico do adversário nunca vazio.
  assert.equal(resolveClubCoach("Flamengo"), "Filipe Luís");
  assert.equal(resolveClubCoach("Clube Teste", { coach: "Técnico Próprio" }), "Técnico Próprio");
  const fallbackCoach = resolveClubCoach("Clube Desconhecido XYZ");
  assert.ok(fallbackCoach && fallbackCoach.length > 3);
  assert.equal(resolveClubCoach("Clube Desconhecido XYZ"), fallbackCoach, "determinístico");

  // inferFormation: contagem exata 5-3-2 mantém 5-3-2; contagem inexistente (2-5-3) escolhe melhor encaixe.
  const xi532 = [
    { aptitude: ["GOL"], ovr: 75 },
    { aptitude: ["ZE"], ovr: 75 }, { aptitude: ["ZE"], ovr: 75 }, { aptitude: ["ZD"], ovr: 75 },
    { aptitude: ["LE"], ovr: 75 }, { aptitude: ["LD"], ovr: 75 },
    { aptitude: ["MC"], ovr: 75 }, { aptitude: ["MC"], ovr: 75 }, { aptitude: ["MC"], ovr: 75 },
    { aptitude: ["CA"], ovr: 75 }, { aptitude: ["CA"], ovr: 75 },
  ];
  assert.equal(inferFormation(xi532), "5-3-2");
  const xi253 = [
    { aptitude: ["GOL"], ovr: 75 },
    { aptitude: ["ZE"], ovr: 75 }, { aptitude: ["ZD"], ovr: 75 },
    { aptitude: ["ME"], ovr: 75 }, { aptitude: ["MD"], ovr: 75 },
    { aptitude: ["MC"], ovr: 75 }, { aptitude: ["MC"], ovr: 75 }, { aptitude: ["MEI"], ovr: 75 },
    { aptitude: ["PE"], ovr: 75 }, { aptitude: ["PD"], ovr: 75 }, { aptitude: ["CA"], ovr: 75 },
  ];
  const inferred = inferFormation(xi253);
  assert.notEqual(inferred, "", "deve retornar formação válida");
  assert.equal(inferred, "3-4-3");
});

test("nome curto do clube: sem sigla solta e sem nome cortado no meio", async () => {
  const { shortClubName } = await import("../script/ui/painel.js");
  const cases = { "FC Bayern München": "Bayern München", "São Paulo": "São Paulo", "1. FC Köln": "Köln", "Vasco da Gama": "Vasco da Gama", "Borussia Dortmund": "Borussia Dortmund", "FC": "FC" };
  for (const [full, short] of Object.entries(cases)) assert.equal(shortClubName(full), short);
});

test("cabeçalho do time: selo de clube e de seleção sem código cru na tela", async () => {
  const { teamColHtml } = await import("../script/match/preMatch.js");
  const base = { name: "Brasil", role: "Mandante", side: "user", formation: "4-3-3", xi: [], results: [], out: [], alerts: [] };
  const nation = teamColHtml({ ...base, nation: { code: "BRA", name: "Brasil" } });
  assert.match(nation, />SUA SELEÇÃO</);
  const club = teamColHtml(base);
  assert.match(club, />SEU TIME</);
  for (const html of [nation, club]) assert.doesNotMatch(html, /\$\{/);
});
