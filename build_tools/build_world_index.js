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

function writeWorldIndex(options = {}) {
  const outPath = options.outPath || path.join(ROOT, "data/worldIndex.json");
  const index = buildWorldIndex(options);
  const lines = Object.entries(index).map(([file, rows]) => `${JSON.stringify(file)}:${JSON.stringify(rows)}`);
  fs.writeFileSync(outPath, `{\n${lines.join(",\n")}\n}\n`);
  return { outPath, clubs: lines.length };
}

if (require.main === module) {
  const { outPath, clubs } = writeWorldIndex();
  console.log(`${path.relative(ROOT, outPath)}: ${clubs} clubes.`);
}

module.exports = { buildWorldIndex, writeWorldIndex };
