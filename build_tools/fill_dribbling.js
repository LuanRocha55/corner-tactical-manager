// Preenche detailedStats.dribbling nos elencos de data/teams a partir do all_players.csv.
// Uso: node build_tools/fill_dribbling.js [--check]. Só acrescenta o campo que falta; rodar de novo não muda nada.
const fs = require("fs");
const path = require("path");
const { parseCSVLine } = require("./gerador.js");

const ROOT = path.join(__dirname, "..");
// Colunas que juntas identificam a linha do atleta: há homônimos no CSV.
const PROOF = {
  acceleration: "Acceleration", finishing: "Finishing", shotPower: "Shot Power", vision: "Vision",
  crossing: "Crossing", agility: "Agility", ballControl: "Ball Control", standingTackle: "Standing Tackle",
  strength: "Strength", jumping: "Jumping", reactions: "Reactions",
};
// Mesmos limites dos geradores (10 a 99).
const clamp = (v) => Math.max(10, Math.min(99, Math.round(Number(v))));

function readRows(csv) {
  const [head, ...lines] = csv.split(/\r?\n/).filter(Boolean);
  const headers = parseCSVLine(head);
  const at = (name) => headers.indexOf(name);
  const byName = new Map();
  for (const line of lines) {
    const raw = parseCSVLine(line);
    const row = { dribbling: raw[at("Dribbling")] };
    for (const [key, col] of Object.entries(PROOF)) row[key] = raw[at(col)];
    const name = raw[at("Name")];
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(row);
  }
  return byName;
}

/** Drible da linha do CSV que bate com o atleta; null se nenhuma ou se houver dúvida. */
function findDribbling(player, byName) {
  const same = (byName.get(player.name) || []).filter((row) =>
    row.dribbling && Object.keys(PROOF).every((key) => clamp(row[key]) === player.detailedStats[key]));
  const values = new Set(same.map((row) => clamp(row.dribbling)));
  return values.size === 1 ? [...values][0] : null;
}

/** Põe dribbling logo depois de curve, a mesma ordem dos geradores. */
function withDribbling(stats, dribbling) {
  const out = {};
  for (const [key, value] of Object.entries(stats)) {
    out[key] = value;
    if (key === "curve") out.dribbling = dribbling;
  }
  out.dribbling ??= dribbling;
  return out;
}

function run({ write = true } = {}) {
  const byName = readRows(fs.readFileSync(path.join(ROOT, "all_players.csv"), "utf8"));
  const dir = path.join(ROOT, "data", "teams");
  const report = { players: 0, already: 0, fromCsv: 0, fromCard: [] };
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    const full = path.join(dir, file);
    const team = JSON.parse(fs.readFileSync(full, "utf8"));
    let changed = false;
    for (const player of team.squad || []) {
      if (!player?.detailedStats) continue;
      report.players++;
      if (Number.isFinite(player.detailedStats.dribbling)) { report.already++; continue; }
      let value = findDribbling(player, byName);
      if (value === null) {
        // Sem linha segura no CSV: o mesmo valor que a Ficha já mostrava no lugar do campo ausente.
        value = clamp(player.stats?.dri ?? player.ovr ?? 70);
        report.fromCard.push(`${file}: ${player.name}`);
      } else report.fromCsv++;
      player.detailedStats = withDribbling(player.detailedStats, value);
      changed = true;
    }
    if (changed && write) fs.writeFileSync(full, JSON.stringify(team, null, 2));
  }
  return report;
}

if (require.main === module) {
  const report = run({ write: !process.argv.includes("--check") });
  console.log({ ...report, fromCard: report.fromCard.length });
  report.fromCard.slice(0, 20).forEach((line) => console.log("  sem linha no CSV:", line));
}

module.exports = { run, findDribbling, withDribbling };
