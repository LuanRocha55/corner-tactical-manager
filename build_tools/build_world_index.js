// Resumo de todos os elencos num arquivo só, para o mercado entre clubes
// (script/core/worldMarket.js) não ler mais de 700 arquivos a cada semana de janela.
// Uso: npm run build:world-index  (roda sozinho no fim de build_tools/update_all.js).
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");

function buildWorldIndex({ listPath = path.join(ROOT, "data/teamsList.json"), teamsDir = path.join(ROOT, "data/teams") } = {}) {
  const index = {};
  for (const { file } of JSON.parse(fs.readFileSync(listPath, "utf8"))) {
    const full = path.join(teamsDir, file);
    if (!fs.existsSync(full)) continue;
    const data = JSON.parse(fs.readFileSync(full, "utf8"));
    // Campos na ordem lida por expandIndexRow.
    index[file] = (data.fullSquad || data.squad || []).filter(Boolean).map((p) => [
      p.id, p.name, p.ovr ?? p.rating, p.age || 25, Math.round((p.marketValue || 0) / 1000), (p.aptitude || []).join(","), p.status === "titular" ? 1 : 0,
    ]);
  }
  return index;
}

/**
 * Nomes para os jovens dos outros clubes (script/core/clubAging.js), tirados dos próprios
 * jogadores: os mais comuns de cada nacionalidade, e a nacionalidade que domina cada liga.
 */
function buildYouthNames({ listPath = path.join(ROOT, "data/teamsList.json"), teamsDir = path.join(ROOT, "data/teams") } = {}) {
  const counts = { male: {}, female: {} }, leagues = {};
  const add = (map, key) => { map[key] = (map[key] || 0) + 1; };
  for (const { file, name, league } of JSON.parse(fs.readFileSync(listPath, "utf8"))) {
    const full = path.join(teamsDir, file);
    if (!fs.existsSync(full)) continue;
    const side = counts[/\(fem\)/i.test(name) ? "female" : "male"];
    const data = JSON.parse(fs.readFileSync(full, "utf8"));
    for (const p of (data.fullSquad || data.squad || []).filter(Boolean)) {
      if (!p.nationality) continue;
      add((leagues[league] ??= {}), p.nationality);
      const words = String(p.name).trim().split(/\s+/).filter((w) => w.length > 2 && !/[.\d]|^j[uú]nior$|^j[rn]$/i.test(w));
      if (words.length < 2) continue;
      const nation = (side[p.nationality] ??= { first: {}, last: {} });
      add(nation.first, words[0]);
      add(nation.last, words[words.length - 1]);
    }
  }
  const top = (map, size) => Object.entries(map).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, size).map(([w]) => w);
  const main = Object.fromEntries(Object.entries(leagues).map(([league, map]) => [league, top(map, 1)[0]]));
  const used = new Set(Object.values(main));
  const names = {};
  for (const side of ["male", "female"]) {
    names[side] = {};
    for (const nation of [...used].sort()) {
      const c = counts[side][nation];
      if (c && Object.keys(c.first).length >= 5) names[side][nation] = { first: top(c.first, 30), last: top(c.last, 50) };
    }
  }
  return { leagues: main, ...names };
}

function writeWorldIndex(options = {}) {
  const outPath = options.outPath || path.join(ROOT, "data/worldIndex.json");
  const index = buildWorldIndex(options);
  const lines = Object.entries(index).map(([file, rows]) => `${JSON.stringify(file)}:${JSON.stringify(rows)}`);
  fs.writeFileSync(outPath, `{\n${lines.join(",\n")}\n}\n`);
  const namesPath = path.join(path.dirname(outPath), "youthNames.json");
  fs.writeFileSync(namesPath, `${JSON.stringify(buildYouthNames(options))}\n`);
  return { outPath, clubs: lines.length };
}

if (require.main === module) {
  const { outPath, clubs } = writeWorldIndex();
  console.log(`${path.relative(ROOT, outPath)}: ${clubs} clubes.`);
}

module.exports = { buildWorldIndex, buildYouthNames, writeWorldIndex };
