// Escudos: cobertura, fonte e nitidez (sem rede).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { TEAM_CRESTS } from "../script/core/teamCrestData.js";
import { getInstantTeamBadgeUrl, getTeamBadgeFallbackUrls } from "../script/core/teamBadgeMap.js";

const teams = JSON.parse(fs.readFileSync("data/teamsList.json", "utf8"));
// Sem fonte nítida conferida em 27/12/2026: seguem a busca em badgeService.js.
const SEM_FONTE = 23;

test("escudos: cada entrada é de um clube existente e aponta para fonte nítida", () => {
  const names = new Set(teams.map((t) => t.name));
  for (const [name, ref] of Object.entries(TEAM_CRESTS)) {
    assert.ok(names.has(name), `${name} não está em teamsList.json`);
    assert.match(String(ref), /^(d?\d+|https:\/\/r2\.thesportsdb\.com\/.+\.png)$/, name);
    assert.doesNotMatch(getInstantTeamBadgeUrl(name), /api-sports/, name);
  }
});

test("escudos: no máximo 23 clubes sem fonte conferida", () => {
  const missing = teams.filter((t) => TEAM_CRESTS[t.name] === undefined).map((t) => t.name);
  assert.ok(missing.length <= SEM_FONTE, `sem escudo conferido: ${missing.join(", ")}`);
});

test("escudos: clubes de nome parecido não trocam de escudo", () => {
  const url = getInstantTeamBadgeUrl;
  assert.notEqual(url("Athletic Club"), url("Athletic"), "Bilbao usava o escudo do Athletic-MG");
  assert.notEqual(url("FC Zürich"), url("GC Zürich"));
  assert.equal(url("Athletic Club"), url("Athletic Club (Fem)"));
});

test("escudos: escuro usa a variante clara e cai na padrão se ela falhar", () => {
  const urls = getTeamBadgeFallbackUrls("Juventus");
  assert.match(urls[0], /500-dark\/111\.png$/);
  assert.match(urls[1], /500\/111\.png$/);
});

test("escudos: sem redução serrilhada no CSS e sem a chave desativada do TheSportsDB", () => {
  for (const f of fs.readdirSync("css")) {
    assert.doesNotMatch(fs.readFileSync(`css/${f}`, "utf8"), /optimize-contrast|crisp-edges|pixelated/, f);
  }
  assert.doesNotMatch(fs.readFileSync("script/core/badgeService.js", "utf8"), /json\/3\//);
});
