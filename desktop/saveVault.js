// Cofre de saves em arquivo. O navegador guarda os dados por endereço, então mudar de
// porta, de navegador ou passar para o Electron parecia apagar as carreiras. Aqui cada
// carreira é um JSON numa pasta do usuário, e qualquer endereço local lê o mesmo cofre.
//
// GET    /__saves        lista { slots: [{ meta, savedAt }], deleted: { id: quando } }
// GET    /__saves/<id>   carreira inteira
// PUT    /__saves/<id>   grava (a versão anterior fica em <id>.bak); 409 se o arquivo já
//                        não é a versão "base" que o navegador conhecia
// DELETE /__saves/<id>   move para a pasta "excluidos": nada é apagado de vez
const fs = require("fs");
const os = require("os");
const path = require("path");

const PREFIX = "/__saves";
const VALID_ID = /^[A-Za-z0-9_-]{1,80}$/;

const defaultDir = () =>
  process.env.CORNER_SAVES || path.join(os.homedir(), "Documents", "Corner Tactical Manager", "saves");

function createVault(dir = defaultDir()) {
  const trash = path.join(dir, "excluidos");
  const file = (id) => path.join(dir, `${id}.json`);
  // O nome do arquivo precisa ser o id: cópia renomeada à mão não vira carreira fantasma.
  const parse = (f, id) => {
    try {
      const rec = JSON.parse(fs.readFileSync(f, "utf8"));
      return rec?.meta?.id === id && rec.data ? rec : null;
    } catch {
      return null;
    }
  };
  // Arquivo estragado (queda de luz no meio da gravação) cai para a cópia anterior.
  const read = (id) => parse(file(id), id) || parse(`${file(id)}.bak`, id);
  const names = (d) => {
    try {
      return fs.readdirSync(d);
    } catch {
      return [];
    }
  };

  return {
    dir,
    list() {
      const ids = new Set(names(dir).map((n) => n.match(/^(.+)\.json(\.bak)?$/)?.[1]).filter(Boolean));
      const slots = [...ids].map(read).filter(Boolean).map(({ meta, savedAt }) => ({ meta, savedAt }));
      const deleted = {};
      for (const n of names(trash)) {
        const m = n.match(/^(.+)\.(\d+)\.json$/);
        if (m && !ids.has(m[1])) deleted[m[1]] = Math.max(deleted[m[1]] || 0, Number(m[2]));
      }
      return { slots, deleted };
    },
    read,
    /** Devolve null se gravou, ou o savedAt atual do arquivo quando ele não é a base. */
    write(id, { base = 0, ...rec }) {
      if (rec.meta?.id !== id || !rec.data || !Number.isFinite(rec.savedAt)) throw new Error("save inválido");
      const current = read(id);
      if (current && current.savedAt !== base) return current.savedAt;
      fs.mkdirSync(dir, { recursive: true });
      const tmp = `${file(id)}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(rec));
      if (parse(file(id), id)) fs.copyFileSync(file(id), `${file(id)}.bak`);
      fs.renameSync(tmp, file(id));
      return null;
    },
    remove(id) {
      const rec = read(id);
      if (!rec) return;
      fs.mkdirSync(trash, { recursive: true });
      fs.writeFileSync(path.join(trash, `${id}.${Date.now()}.json`), JSON.stringify(rec));
      for (const f of [file(id), `${file(id)}.bak`]) fs.rmSync(f, { force: true });
    },
  };
}

/** Responde /__saves; devolve null quando o caminho não é do cofre. */
function handleVault(vault, { method, pathname, header, body }) {
  if (pathname !== PREFIX && !pathname.startsWith(`${PREFIX}/`)) return null;
  const json = (status, value) => ({ status, body: JSON.stringify(value) });
  // Cabeçalho próprio: outra página aberta no navegador não consegue mandá-lo para cá.
  if (header !== "1") return json(403, { error: "proibido" });
  const id = pathname.slice(PREFIX.length + 1);
  try {
    if (!id) return method === "GET" ? json(200, vault.list()) : json(405, {});
    if (!VALID_ID.test(id)) return json(400, { error: "id inválido" });
    if (method === "GET") {
      const rec = vault.read(id);
      return rec ? json(200, rec) : json(404, {});
    }
    if (method === "PUT") {
      const newer = vault.write(id, JSON.parse(body));
      return newer === null ? json(200, {}) : json(409, { savedAt: newer });
    }
    if (method === "DELETE") {
      vault.remove(id);
      return json(200, {});
    }
    return json(405, {});
  } catch (err) {
    return json(err.code ? 500 : 400, { error: err.message });
  }
}

module.exports = { createVault, handleVault };
