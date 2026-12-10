// Repassa a versão de script/core/appVersion.js para o index.html:
//  - troca o ?v= dos CSS e scripts locais e o rótulo de versão do rodapé;
//  - regenera o import map, que faz cada módulo de script/ ser buscado como
//    "arquivo.js?v=<versão>" mesmo quando importado sem versão no código.
// Uso: npm run version:sync  (depois de mudar APP_VERSION).
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const MAP_START = "<!-- IMPORTMAP:INICIO (gerado por build_tools/sync_version.js; não edite à mão) -->";
const MAP_END = "<!-- IMPORTMAP:FIM -->";
// Fica fora do git, mas é importado dinamicamente quando existe: entra sempre no
// mapa para que o index.html gerado seja igual em qualquer máquina.
const OPTIONAL_MODULES = ["script/core/apiKeys.js"];

function readAppVersion(root = ROOT) {
  const src = fs.readFileSync(path.join(root, "script/core/appVersion.js"), "utf8");
  const m = src.match(/APP_VERSION\s*=\s*["'](\d+\.\d+\.\d+)["']/);
  if (!m) throw new Error("APP_VERSION não encontrada em script/core/appVersion.js");
  return m[1];
}

function listModules(root = ROOT) {
  const found = new Set(OPTIONAL_MODULES);
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(rel);
      else if (entry.name.endsWith(".js")) found.add(rel);
    }
  };
  walk("script");
  return [...found].sort();
}

function buildImportMap(version, modules) {
  const lines = modules.map((m, i) =>
    `            "./${m}": "./${m}?v=${version}"${i < modules.length - 1 ? "," : ""}`);
  return [
    `    ${MAP_START}`,
    `    <script type="importmap">`,
    `    {`,
    `        "imports": {`,
    ...lines,
    `        }`,
    `    }`,
    `    </script>`,
    `    ${MAP_END}`,
  ].join("\n");
}

function syncIndexHtml(html, version, modules) {
  let out = html.replace(/((?:css|script|assets\/vendor)\/[^"'?\s]+\.(?:css|js))\?v=[\w.-]+/g, `$1?v=${version}`);
  // Rótulo do rodapé mostra a mesma versão.
  out = out.replace(/(class="footer-version">[^<]*Versão )\d+\.\d+\.\d+/, `$1${version}`);
  const newline = html.includes("\r\n") ? "\r\n" : "\n";
  const block = buildImportMap(version, modules).replace(/\n/g, newline);
  const start = out.indexOf(`    ${MAP_START}`);
  const end = out.indexOf(MAP_END);
  if (start !== -1 && end !== -1) {
    out = out.slice(0, start) + block + out.slice(end + MAP_END.length);
  } else {
    // Primeira vez: o mapa precisa vir antes de qualquer <script type="module">.
    const anchor = out.indexOf("    <!-- SUPER ALARME ANTI-CRASH -->");
    if (anchor === -1) throw new Error("Ponto de inserção do import map não encontrado no index.html");
    out = out.slice(0, anchor) + block + newline + newline + out.slice(anchor);
  }
  return out;
}

if (require.main === module) {
  const version = readAppVersion();
  const file = path.join(ROOT, "index.html");
  const html = fs.readFileSync(file, "utf8");
  const next = syncIndexHtml(html, version, listModules());
  if (next !== html) fs.writeFileSync(file, next);
  console.log(`index.html ${next !== html ? "atualizado" : "já estava"} na versão ${version}.`);
}

module.exports = { readAppVersion, listModules, buildImportMap, syncIndexHtml, MAP_START, MAP_END };
