// Gera data/marketIndex.json: índice compacto de todos os jogadores de data/teams
// para a tela de Mercado filtrar sem baixar os arquivos dos clubes um a um.
// Uso: node build_tools/build_market_index.js [--check]
// Rode depois de qualquer mudança em data/teams (o update_all.js já chama).
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "data", "marketIndex.json");

function buildMarketIndex(root = ROOT) {
  const teams = JSON.parse(fs.readFileSync(path.join(root, "data", "teamsList.json"), "utf8"));
  const clubs = [];
  const players = [];
  for (const t of teams) {
    const file = path.join(root, "data", "teams", t.file);
    if (!fs.existsSync(file)) continue;
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    const list = (data.fullSquad || data.squad || []).filter(Boolean);
    const ci = clubs.length;
    clubs.push([t.file, t.name, t.league || "Outros", t.ovr || 75]);
    for (const p of list) {
      if (p.id === undefined || !p.name) continue;
      const apt = (Array.isArray(p.aptitude) && p.aptitude.length ? p.aptitude : ["MC"]).map((x) =>
        x === "GL" ? "GOL" : x,
      );
      players.push([
        ci,
        p.id,
        p.name,
        parseInt(p.age, 10) || 25,
        Math.round(Number(p.baseOvr ?? p.ovr ?? p.rating) || 60),
        apt.join(","),
        Number(p.marketValue) > 0 ? Math.round(p.marketValue) : 0,
      ]);
    }
  }
  return { v: 1, clubs, players };
}

// Uma linha por registro: o arquivo fica compacto e o diff continua legível.
const serialize = (ix) =>
  `{"v":${ix.v},"clubs":[\n${ix.clubs.map((c) => JSON.stringify(c)).join(",\n")}\n],"players":[\n${ix.players
    .map((p) => JSON.stringify(p))
    .join(",\n")}\n]}\n`;

if (require.main === module) {
  const text = serialize(buildMarketIndex());
  if (process.argv.includes("--check")) {
    const cur = fs.existsSync(OUT) ? fs.readFileSync(OUT, "utf8").replace(/\r\n/g, "\n") : "";
    if (cur !== text) {
      console.error("data/marketIndex.json está desatualizado. Rode: node build_tools/build_market_index.js");
      process.exit(1);
    }
    console.log("marketIndex.json em dia.");
  } else {
    writeMarketIndex();
    console.log(`marketIndex.json: ${text.length} bytes`);
  }
}

function writeMarketIndex() {
  fs.writeFileSync(OUT, serialize(buildMarketIndex()));
}

module.exports = { buildMarketIndex, serialize, writeMarketIndex };
