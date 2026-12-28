// Espelha as carreiras do navegador no cofre em arquivo (desktop/saveVault.js).
// Sem o cofre (GitHub Pages, Live Server), tudo segue só no navegador, como antes.
//
// Para cada carreira o navegador lembra a versão do arquivo que viu por último (base) e
// se gravou algo depois dela (dirty). Se o arquivo mudou por outro lado enquanto isso,
// nenhuma das duas versões é descartada: a daqui vira uma segunda carreira na lista.
const URL_BASE = "/__saves";
const BASE = "ctm_base_";
const DIRTY = "ctm_dirty_";
const DELETED = "ctm_vault_deleted";
const PUSH_DELAY_MS = 800;

let _on = false;
let _io = null;
let _seq = 0;
let _syncing = null;
const _timers = new Map();
let _queue = Promise.resolve();

const local = () => {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
};
const read = (key) => local()?.getItem?.(key) || null;
const drop = (key) => local()?.removeItem?.(key);
const write = (key, value) => {
  try {
    local()?.setItem?.(key, String(value));
    return true;
  } catch {
    return false;
  }
};
const baseOf = (id) => Number(read(BASE + id)) || 0;
const settle = (id, savedAt) => {
  if (!write(BASE + id, savedAt)) drop(BASE + id);
};

async function call(path = "", method = "GET", body) {
  const res = await fetch(URL_BASE + path, { method, body, cache: "no-store", headers: { "x-corner": "1" } });
  const out = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(`cofre respondeu ${res.status}`), { status: res.status, savedAt: out?.savedAt });
  return out;
}

function canHaveVault() {
  if (typeof location === "undefined" || typeof fetch !== "function") return false;
  return location.protocol === "app:" || /^(localhost|127\.0\.0\.1)$/.test(location.hostname || "");
}

async function send(id, retry = true) {
  const mark = read(DIRTY + id);
  const base = baseOf(id);
  const rec = await _io.read(id);
  if (!rec) return;
  const savedAt = Math.max(Date.now(), base + 1);
  try {
    await call(`/${id}`, "PUT", JSON.stringify({ meta: rec.meta, savedAt, data: rec.data, base }));
  } catch (err) {
    if (err.status !== 409) throw err;
    // Outra aba deste mesmo endereço acabou de gravar: a base já é a nova.
    if (retry && baseOf(id) === err.savedAt) return send(id, false);
    return split(id);
  }
  settle(id, savedAt);
  if (read(DIRTY + id) === mark) drop(DIRTY + id);
}

/** As duas versões andaram: a daqui ganha id próprio e a do arquivo volta para o id original. */
async function split(id) {
  const copy = await _io.fork(id);
  await send(copy);
  await receive(id);
}

async function receive(id) {
  const rec = await call(`/${id}`);
  await _io.write(rec);
  drop(DIRTY + id);
  settle(id, rec.savedAt);
}

const enqueue = (job, what) => {
  _queue = _queue.then(job).catch((err) => console.warn(`[Cofre] ${what}:`, err?.message));
  return _queue;
};

/** Chamado a cada gravação da carreira: marca como alterada e agenda a cópia em arquivo. */
export function touchVault(id) {
  if (!id || !canHaveVault()) return;
  // Sem espaço para a marca, esquecer a base faz a sincronização comparar o conteúdo.
  if (!write(DIRTY + id, `${Date.now()}.${++_seq}`)) drop(BASE + id);
  if (!_on || _timers.has(id)) return;
  _timers.set(id, setTimeout(() => {
    _timers.delete(id);
    enqueue(() => send(id), "Carreira não gravada em arquivo, tenta de novo no próximo save");
  }, PUSH_DELAY_MS));
}

const pendingDeletes = () => (read(DELETED) || "").split(",").filter(Boolean);
async function deleteNow(id) {
  await call(`/${id}`, "DELETE");
  write(DELETED, pendingDeletes().filter((x) => x !== id).join(","));
}

export async function removeFromVault(id) {
  clearTimeout(_timers.get(id));
  _timers.delete(id);
  drop(BASE + id);
  drop(DIRTY + id);
  if (!canHaveVault()) return;
  write(DELETED, [...new Set([...pendingDeletes(), id])].join(","));
  if (_on) await enqueue(() => deleteNow(id), "Exclusão fica para a próxima abertura");
}

async function reconcile(id, disk, deleted) {
  const base = baseOf(id);
  const dirty = Boolean(read(DIRTY + id));
  if (disk === undefined) {
    if (deleted && base && !dirty) {
      await _io.forget(id);
      drop(BASE + id);
    } else await send(id);
  } else if (base === disk) {
    if (dirty) await send(id);
  } else if (base && !dirty) await receive(id);
  else {
    const [mine, theirs] = [await _io.read(id), await call(`/${id}`)];
    if (JSON.stringify(mine?.data) === JSON.stringify(theirs.data)) {
      drop(DIRTY + id);
      settle(id, theirs.savedAt);
    } else await split(id);
  }
}

/**
 * Junta navegador e cofre.
 * io = { slots(), read(id), write(rec), forget(id), fork(id), adoptDefault() }
 */
export function syncVault(io) {
  if (!canHaveVault()) return Promise.resolve(false);
  _io = io;
  _syncing ??= run().finally(() => {
    _syncing = null;
  });
  return _syncing;
}

async function run() {
  try {
    if (!Array.isArray((await call())?.slots)) return (_on = false);
  } catch {
    return (_on = false);
  }
  _on = true;
  await enqueue(async () => {
    const each = async (id, job) => {
      try {
        await job();
      } catch (err) {
        console.warn(`[Cofre] Carreira ${id} não sincronizada:`, err?.message);
      }
    };
    for (const id of pendingDeletes()) await each(id, () => deleteNow(id));
    // "default" é o save antigo sem id: cada endereço tem o seu, então ganha id próprio.
    const adopted = await _io.adoptDefault();
    const remote = await call();
    const disk = new Map(remote.slots.map((s) => [s.meta.id, s.savedAt]));
    for (const { id } of await _io.slots()) {
      await each(id, () => reconcile(id, disk.get(id), remote.deleted?.[id]));
      disk.delete(id);
    }
    for (const id of disk.keys()) await each(id, () => receive(id));
    // As chaves antigas só saem depois que o arquivo confirma a cópia.
    if (adopted && (await call(`/${adopted.id}`))?.data) await adopted.dropOldKeys();
  }, "Sincronização incompleta");
  return true;
}

export const vaultActive = () => _on;
