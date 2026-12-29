// Camada de armazenamento multi-backend com auto-reparo e backup portátil
import { removeFromVault, syncVault, touchVault, vaultActive } from "./saveVaultClient.js";

const MIRROR_PREFIX = "ctm_bk_";
const LAST_BACKUP_KEY = "ctm_last_backup_at";
const MAX_MIRROR_CHARS = 1_500_000;
const MAX_POST_MATCH_REPORTS = 40;

const CRITICAL_MIRROR_SUFFIXES = [
  "activeSaveSlot",
  "saveSlotsList",
  "coachInfo",
  "squad_data",
  "futTactics",
  "matchHistory",
  "currentTeamFile",
  "currentFormation",
  "leagueData",
  "seasonHistory",
  "inboxMessages",
  "internationalData",
];

export const SLOT_DATA_KEYS = [
  "squad_data",
  "futTactics",
  "matchHistory",
  "currentTeamFile",
  "currentFormation",
  "leagueData",
  "seasonHistory",
  "coachInfo",
  "inboxMessages",
  "internationalData",
  "customSquads",
  "postMatchReports",
  "worldMoves",
];

const _memoryStore = new Map();
let _idbHealthy = true;
let _activeSlot = null;
let _teamsListCache = null;
let _badgeWriteQueue = Promise.resolve();
/**
 * Normaliza a data de uma mensagem da inbox para "DD/MM/AAAA" a partir da
 * data interna do jogo ("AAAA-MM-DD"). Datas já formatadas passam direto.
 */
export function formatInboxGameDate(value) {
  if (!value) return "";
  const str = String(value);
  const iso = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
  return str;
}

let _inboxWriteQueue = Promise.resolve();

function readSquadState(saved) {
  return {
    squad: Array.isArray(saved) ? saved : saved?.squad ?? null,
    seasonRollover: saved?.seasonRollover ?? null,
  };
}

function getIdb() {
  if (typeof window !== "undefined" && window.idbKeyval) {
    return window.idbKeyval;
  }
  if (typeof globalThis !== "undefined" && globalThis.idbKeyval) {
    return globalThis.idbKeyval;
  }
  return null;
}

function getLocalStorageSafe() {
  try {
    if (typeof localStorage !== "undefined") return localStorage;
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function isMirrorEligible(key) {
  if (!key || key === "fut_badge_cache" || key.endsWith("_customSquads") || key === "customSquads") {
    return false;
  }
  return CRITICAL_MIRROR_SUFFIXES.some(
    (suffix) => key === suffix || key.endsWith(`_${suffix}`),
  );
}

function readMirror(key) {
  if (!isMirrorEligible(key)) return { found: false, value: null };
  const ls = getLocalStorageSafe();
  if (!ls) return { found: false, value: null };
  const mirrorKey = `${MIRROR_PREFIX}${key}`;
  try {
    const raw = ls.getItem(mirrorKey);
    if (raw === null || raw === undefined) return { found: false, value: null };
    const parsed = JSON.parse(raw);
    return { found: true, value: parsed };
  } catch (err) {
    console.warn(`[Storage] Espelho corrompido removido para ${key}:`, err?.message);
    try {
      ls.removeItem(mirrorKey);
    } catch {}
    return { found: false, value: null };
  }
}

function writeMirror(key, value) {
  if (!isMirrorEligible(key)) return;
  const ls = getLocalStorageSafe();
  if (!ls) return;
  const mirrorKey = `${MIRROR_PREFIX}${key}`;
  try {
    if (value === undefined || value === null) {
      ls.removeItem(mirrorKey);
      return;
    }
    const serialized = JSON.stringify(value);
    if (serialized.length > MAX_MIRROR_CHARS) {
      return;
    }
    ls.setItem(mirrorKey, serialized);
  } catch (err) {
    console.warn(`[Storage] Falha ao espelhar ${key} no localStorage:`, err?.message);
  }
}

function removeMirror(key) {
  const ls = getLocalStorageSafe();
  if (!ls) return;
  try {
    ls.removeItem(`${MIRROR_PREFIX}${key}`);
  } catch {}
}

function clearAllMirrors() {
  const ls = getLocalStorageSafe();
  if (!ls) return;
  try {
    const toRemove = [];
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i);
      if (k && k.startsWith(MIRROR_PREFIX)) {
        toRemove.push(k);
      }
    }
    toRemove.forEach((k) => ls.removeItem(k));
  } catch {}
}

function generateSlotId() {
  return `save_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

function slotKey(slotId, key) {
  return !slotId || slotId === "default" ? key : `${slotId}_${key}`;
}

// Carreira dona de uma chave: "save_123_ab_coachInfo" → "save_123_ab".
function slotOfKey(key) {
  const suffix = SLOT_DATA_KEYS.find((k) => key === k || key.endsWith(`_${k}`));
  if (!suffix) return null;
  return key === suffix ? "default" : key.slice(0, -suffix.length - 1);
}

const get = async (key) => {
  const idb = getIdb();
  if (idb && typeof idb.get === "function") {
    try {
      const val = await idb.get(key);
      _idbHealthy = true;
      if (val !== undefined && val !== null) {
        _memoryStore.set(key, val);
        return val;
      }
    } catch (err) {
      _idbHealthy = false;
      console.warn(`[Storage] IDB get falhou para ${key}:`, err?.message);
    }
  } else {
    _idbHealthy = false;
  }

  const mirrored = readMirror(key);
  if (mirrored.found && mirrored.value !== undefined && mirrored.value !== null) {
    _memoryStore.set(key, mirrored.value);
    if (idb && typeof idb.set === "function") {
      try {
        await idb.set(key, mirrored.value);
        _idbHealthy = true;
      } catch {
        _idbHealthy = false;
      }
    }
    return mirrored.value;
  }

  if (_memoryStore.has(key)) {
    return _memoryStore.get(key);
  }
  return null;
};

// Grava sem avisar o cofre em arquivo. Falso quando o IndexedDB recusou a gravação.
const put = async (key, value) => {
  let ok = true;
  _memoryStore.set(key, value);

  const idb = getIdb();
  if (idb && typeof idb.set === "function") {
    try {
      await idb.set(key, value);
      _idbHealthy = true;
    } catch (err) {
      _idbHealthy = false;
      ok = false;
      console.warn(`[Storage] IDB set falhou para ${key}:`, err?.message);
    }
  } else {
    _idbHealthy = false;
  }

  writeMirror(key, value);
  return ok;
};

const set = async (key, value) => {
  await put(key, value);
  const owner = slotOfKey(key);
  if (owner) touchVault(owner);
};

const del = async (key) => {
  _memoryStore.delete(key);
  removeMirror(key);

  const idb = getIdb();
  if (idb && typeof idb.del === "function") {
    try {
      await idb.del(key);
      _idbHealthy = true;
    } catch (err) {
      _idbHealthy = false;
      console.warn(`[Storage] IDB del falhou para ${key}:`, err?.message);
    }
  }
};

const clear = async () => {
  _memoryStore.clear();
  clearAllMirrors();

  const idb = getIdb();
  if (idb && typeof idb.clear === "function") {
    try {
      await idb.clear();
      _idbHealthy = true;
    } catch (err) {
      _idbHealthy = false;
      console.warn("[Storage] IDB clear falhou:", err?.message);
    }
  }
};

export const Storage = {
  async getTeamsList() {
    if (_teamsListCache) return [..._teamsListCache];
    try {
      const res = await fetch("data/teamsList.json", { cache: "no-store" });
      if (res.ok) {
        _teamsListCache = await res.json();
        return [..._teamsListCache];
      }
    } catch (e) {
      console.error("Falha ao carregar lista de times:", e);
    }
    return [];
  },

  invalidateTeamsListCache() {
    _teamsListCache = null;
  },

  /** Junta as carreiras deste navegador com o cofre em arquivo. Falso quando não há cofre. */
  async syncSaves() {
    const readAll = async (id) => {
      const data = {};
      for (const key of SLOT_DATA_KEYS) {
        const val = await get(slotKey(id, key));
        if (val !== undefined && val !== null) data[key] = val;
      }
      return data;
    };
    const writeAll = async (id, data) => {
      for (const key of SLOT_DATA_KEYS) {
        if (data[key] === undefined || data[key] === null) await del(slotKey(id, key));
        else if (!(await put(slotKey(id, key), data[key]))) throw new Error("o navegador recusou a gravação");
      }
    };
    return syncVault({
      slots: () => this.getSlots(),
      read: async (id) => {
        const meta = (await this.getSlots()).find((s) => s.id === id);
        return meta ? { meta, data: await readAll(id) } : null;
      },
      write: async ({ meta, data }) => {
        await writeAll(meta.id, data);
        const slots = await this.getSlots();
        await this.saveSlotsList([...slots.filter((s) => s.id !== meta.id), meta]);
      },
      forget: (id) => this._dropSlot(id),
      // Quem está jogando continua na própria versão, agora com id novo.
      fork: async (id) => {
        const copy = generateSlotId();
        await writeAll(copy, await readAll(id));
        const slots = await this.getSlots();
        const meta = slots.find((s) => s.id === id);
        await this.saveSlotsList([...slots, { ...meta, id: copy, name: `${meta.name} (outra cópia)` }]);
        if ((await this.getActiveSlot()) === id) await this.setActiveSlot(copy);
        return copy;
      },
      adoptDefault: async () => {
        const slots = await this.getSlots();
        const old = slots.find((s) => s.id === "default");
        if (!old) return null;
        const id = generateSlotId();
        await writeAll(id, await readAll("default"));
        await this.saveSlotsList(slots.map((s) => (s === old ? { ...s, id } : s)));
        if ((await this.getActiveSlot()) === "default") await this.setActiveSlot(id);
        return {
          id,
          dropOldKeys: async () => {
            for (const key of SLOT_DATA_KEYS) await del(key);
          },
        };
      },
    });
  },

  async clearAll() {
    for (const slot of await this.getSlots()) await removeFromVault(slot.id);
    await clear();
    _activeSlot = "default";
    _teamsListCache = null;
  },

  async getActiveSlot() {
    if (_activeSlot) return _activeSlot;
    _activeSlot = (await get("activeSaveSlot")) || "default";
    return _activeSlot;
  },

  async setActiveSlot(id) {
    _activeSlot = id || "default";
    await set("activeSaveSlot", _activeSlot);
  },

  async getSlots() {
    const slots = await get("saveSlotsList");
    return Array.isArray(slots) ? slots : [];
  },

  async saveSlotsList(list) {
    await set("saveSlotsList", Array.isArray(list) ? list : []);
  },

  async createSlot(name, teamFile, teamName, extra = {}) {
    const slots = await this.getSlots();
    let id = generateSlotId();
    while (slots.some((s) => s.id === id)) {
      id = generateSlotId();
    }
    const newSlot = {
      id,
      name: name || "Nova Carreira",
      teamFile: teamFile || "desconhecido",
      teamName: teamName || "Sem Time",
      date: extra.date || new Date().toLocaleDateString("pt-BR"),
      lastPlayed: extra.lastPlayed || Date.now(),
    };
    slots.push(newSlot);
    await this.saveSlotsList(slots);
    await this.setActiveSlot(id);
    return id;
  },

  async deleteSlot(id) {
    await this._dropSlot(id);
    await removeFromVault(id);
  },

  async _dropSlot(id) {
    const slots = await this.getSlots();
    const filtered = slots.filter((s) => s.id !== id);
    await this.saveSlotsList(filtered);

    for (const key of SLOT_DATA_KEYS) {
      await del(slotKey(id, key));
    }

    const active = await this.getActiveSlot();
    if (active === id) {
      const nextActive = filtered.length > 0 ? filtered[0].id : "default";
      await this.setActiveSlot(nextActive);
    }
  },

  // Helper para prefixar chaves
  async k(key) {
    const slot = await this.getActiveSlot();
    return slotKey(slot, key);
  },

  async getSquadState() {
    return readSquadState(await get(await this.k("squad_data")));
  },
  async getSquad() {
    return (await this.getSquadState()).squad;
  },
  async saveSquad(squad, seasonRollover = null) {
    await set(await this.k("squad_data"), seasonRollover ? { squad, seasonRollover } : squad);
  },
  async removeSquad() {
    await del(await this.k("squad_data"));
  },

  async getTactics() {
    return (await get(await this.k("futTactics"))) || null;
  },
  async saveTactics(tactics) {
    await set(await this.k("futTactics"), tactics);
  },
  async removeTactics() {
    await del(await this.k("futTactics"));
  },

  async getMatchHistory() {
    return (await get(await this.k("matchHistory"))) || null;
  },
  async saveMatchHistory(history) {
    await set(await this.k("matchHistory"), history);
  },

  async getCurrentTeamFile() {
    return (await get(await this.k("currentTeamFile"))) || null;
  },
  async setCurrentTeamFile(file) {
    await set(await this.k("currentTeamFile"), file);
  },
  async removeCurrentTeamFile() {
    await del(await this.k("currentTeamFile"));
  },

  async getCurrentFormation() {
    return (await get(await this.k("currentFormation"))) || null;
  },
  async setCurrentFormation(formation) {
    await set(await this.k("currentFormation"), formation);
  },

  async getLeagueData() {
    return (await get(await this.k("leagueData"))) || null;
  },
  async saveLeagueData(data) {
    await set(await this.k("leagueData"), data);
  },
  async getInternationalData() {
    return (await get(await this.k("internationalData"))) || null;
  },
  async saveInternationalData(data) {
    await set(await this.k("internationalData"), data);
  },
  async getCustomSquads() {
    return (await get(await this.k("customSquads"))) || {};
  },
  async saveCustomSquads(map) {
    await set(await this.k("customSquads"), map || {});
  },
  async getCustomClubSquad(teamFile) {
    if (!teamFile) return null;
    const all = await this.getCustomSquads();
    const entry = all?.[teamFile];
    if (!entry) return null;
    if (Array.isArray(entry)) {
      return entry.length > 0 ? { squad: entry, ovr: null } : null;
    }
    if (Array.isArray(entry.squad) && entry.squad.length > 0) return entry;
    return null;
  },
  async setCustomClubSquad(teamFile, squadList, meta = {}) {
    if (!teamFile || !Array.isArray(squadList) || squadList.length === 0) return;
    const all = await this.getCustomSquads();
    all[teamFile] = {
      squad: squadList,
      ovr: meta.ovr || null,
      name: meta.name || null,
      source: meta.source || "sync",
    };
    await this.saveCustomSquads(all);
  },
  // Transferências entre os outros clubes (script/core/worldMarket.js).
  async getWorldMoves() {
    return (await get(await this.k("worldMoves"))) || null;
  },
  async saveWorldMoves(world) {
    await set(await this.k("worldMoves"), world);
  },
  async removeLeagueData() {
    await del(await this.k("leagueData"));
  },

  async getSeasonHistory() {
    return (await get(await this.k("seasonHistory"))) || null;
  },
  async saveSeasonHistory(history) {
    await set(await this.k("seasonHistory"), history);
  },

  async getCoachInfo() {
    return (await get(await this.k("coachInfo"))) || null;
  },
  async saveCoachInfo(info) {
    if (info === null) {
      await del(await this.k("coachInfo"));
    } else {
      await set(await this.k("coachInfo"), info);
    }
  },
  async removeCoachInfo() {
    await del(await this.k("coachInfo"));
  },

  async getInbox() {
    return (await get(await this.k("inboxMessages"))) || [];
  },
  async saveInbox(messages) {
    await set(await this.k("inboxMessages"), messages);
  },
  async appendInboxMessage(msg) {
    const run = async () => {
      const inbox = await this.getInbox();
      // Data INTERNA da carreira (nunca o relógio do sistema operacional):
      // antes, mensagens sem data saíam com a data real do computador.
      let dateKey = msg.savedDate || msg.gameDate || "";
      if (!dateKey) {
        const coach = await this.getCoachInfo().catch(() => null);
        dateKey = formatInboxGameDate(coach?.currentDate);
      } else {
        dateKey = formatInboxGameDate(dateKey);
      }
      const alreadyExists = inbox.some(
        (m) => m.id === msg.id && m.savedDate === dateKey,
      );
      if (alreadyExists) return;
      inbox.push({
        ...msg,
        savedDate: dateKey,
        timestamp: msg.timestamp || Date.now(),
        archived: Boolean(msg.archived),
        read: Boolean(msg.read),
      });
      if (inbox.length > 120) inbox.splice(0, inbox.length - 120);
      await this.saveInbox(inbox);
    };
    _inboxWriteQueue = _inboxWriteQueue.then(run, run);
    return _inboxWriteQueue;
  },

  // --- PÓS-JOGO PARA REVER PELO INBOX (só os últimos, para não pesar no save) ---
  async getPostMatchReport(messageId) {
    const reports = (await get(await this.k("postMatchReports"))) || [];
    return reports.find((r) => r.id === messageId)?.report || null;
  },
  async getPostMatchReportIds() {
    return ((await get(await this.k("postMatchReports"))) || []).map((r) => r.id);
  },
  async savePostMatchReport(messageId, report) {
    const reports = (await get(await this.k("postMatchReports"))) || [];
    await set(await this.k("postMatchReports"), [...reports, { id: messageId, report }].slice(-MAX_POST_MATCH_REPORTS));
  },

  // --- CACHE DE ESCUDOS (BADGES) ---
  async getBadgeFromCache(name) {
    const cache = (await get("fut_badge_cache")) || {};
    return cache[name] || null;
  },

  async saveBadgeToCache(name, url) {
    const run = async () => {
      const cache = (await get("fut_badge_cache")) || {};
      cache[name] = url;

      // Limpeza básica se o cache ficar muito grande (>1000 itens)
      const keys = Object.keys(cache);
      if (keys.length > 1000) {
        delete cache[keys[0]];
      }

      await set("fut_badge_cache", cache);
    };
    _badgeWriteQueue = _badgeWriteQueue.then(run, run);
    return _badgeWriteQueue;
  },

  // --- PERSISTÊNCIA AVANÇADA & BACKUP PORTÁTIL ---
  async requestPersistence() {
    try {
      const storageApi = typeof navigator !== "undefined" ? navigator.storage : null;
      if (!storageApi || typeof storageApi.persist !== "function") {
        return { supported: false, persisted: false };
      }
      const already =
        typeof storageApi.persisted === "function"
          ? await storageApi.persisted()
          : false;
      if (already) return { supported: true, persisted: true };
      const granted = await storageApi.persist();
      return { supported: true, persisted: Boolean(granted) };
    } catch {
      return { supported: false, persisted: false };
    }
  },

  markBackupTimestamp() {
    const ls = getLocalStorageSafe();
    if (!ls) return null;
    const nowIso = new Date().toISOString();
    try {
      ls.setItem(LAST_BACKUP_KEY, nowIso);
    } catch {}
    return nowIso;
  },

  async getPersistenceStatus() {
    let persisted = false;
    let usageBytes = null;
    let quotaBytes = null;

    try {
      const storageApi = typeof navigator !== "undefined" ? navigator.storage : null;
      if (storageApi) {
        if (typeof storageApi.persisted === "function") {
          persisted = Boolean(await storageApi.persisted());
        }
        if (typeof storageApi.estimate === "function") {
          const est = await storageApi.estimate();
          usageBytes = Number.isFinite(est?.usage) ? est.usage : null;
          quotaBytes = Number.isFinite(est?.quota) ? est.quota : null;
        }
      }
    } catch {}

    const ls = getLocalStorageSafe();
    let mirrorAvailable = false;
    let lastBackupAt = null;
    if (ls) {
      try {
        lastBackupAt = ls.getItem(LAST_BACKUP_KEY) || null;
        const probeKey = "__ctm_probe__";
        ls.setItem(probeKey, "1");
        ls.removeItem(probeKey);
        mirrorAvailable = true;
      } catch {
        mirrorAvailable = false;
      }
    }

    const slots = await this.getSlots();
    return {
      persisted,
      usageBytes,
      quotaBytes,
      idbHealthy: _idbHealthy,
      mirrorAvailable,
      slotCount: slots.length,
      vault: vaultActive(),
      lastBackupAt,
    };
  },

  async exportSlot(slotId = null, overrides = {}) {
    const targetSlot = slotId || (await this.getActiveSlot());
    const slots = await this.getSlots();
    const slotMeta = slots.find((s) => s.id === targetSlot) || null;

    const raw = {};
    for (const key of SLOT_DATA_KEYS) {
      raw[key] = await get(slotKey(targetSlot, key));
    }
    const { squad, seasonRollover } = readSquadState(raw.squad_data);

    return {
      format: "ctm-career-save",
      schemaVersion: 2,
      app: "corner-tactical-manager",
      exportedAt: new Date().toISOString(),
      slotMeta,
      squad: overrides.squad !== undefined ? overrides.squad : squad,
      ...(seasonRollover ? { seasonRollover } : {}),
      formations:
        overrides.formations !== undefined ? overrides.formations : raw.futTactics,
      matchHistory:
        overrides.matchHistory !== undefined
          ? overrides.matchHistory
          : raw.matchHistory,
      coach: raw.coachInfo,
      league: raw.leagueData,
      seasonHistory: raw.seasonHistory,
      currentTeamFile: raw.currentTeamFile,
      currentFormation: raw.currentFormation,
      inboxMessages: raw.inboxMessages || [],
      internationalData: raw.internationalData,
      customSquads: raw.customSquads || {},
      postMatchReports: raw.postMatchReports || [],
      worldMoves: raw.worldMoves || null,
    };
  },

  async exportFullBackup() {
    const existingSlots = await this.getSlots();
    const activeSlot = await this.getActiveSlot();
    const slots = [...existingSlots];

    if (slots.length === 0) {
      const defCoach = await get("coachInfo");
      const defSquad = await get("squad_data");
      if (defCoach || defSquad) {
        slots.push({
          id: "default",
          name: defCoach?.name ? `Carreira: ${defCoach.name}` : "Carreira Principal",
          teamFile: defCoach?.teamFile || (await get("currentTeamFile")) || "desconhecido",
          teamName: defCoach?.teamName || "Sem Time",
          date: defCoach?.startDate || new Date().toLocaleDateString("pt-BR"),
          lastPlayed: Date.now(),
        });
      }
    }

    const slotData = {};
    for (const slot of slots) {
      const bucket = {};
      for (const key of SLOT_DATA_KEYS) {
        const val = await get(slotKey(slot.id, key));
        if (val !== undefined && val !== null) {
          bucket[key] = val;
        }
      }
      slotData[slot.id] = bucket;
    }

    return {
      format: "ctm-full-backup",
      schemaVersion: 2,
      app: "corner-tactical-manager",
      exportedAt: new Date().toISOString(),
      activeSlot,
      slots,
      slotData,
    };
  },

  async importSaveBundle(rawPayload) {
    let payload = rawPayload;
    if (typeof rawPayload === "string") {
      try {
        payload = JSON.parse(rawPayload);
      } catch {
        throw new Error("Arquivo JSON inválido ou corrompido.");
      }
    }

    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new Error("Formato de backup não reconhecido.");
    }

    const prevSlots = await this.getSlots();
    const prevActive = prevSlots.length > 0 ? await this.getActiveSlot() : null;

    if (
      payload.format === "ctm-full-backup" &&
      Array.isArray(payload.slots) &&
      payload.slotData &&
      typeof payload.slotData === "object"
    ) {
      const importedSlots = [];
      let matchedActiveId = null;

      for (const srcSlot of payload.slots) {
        if (!srcSlot || typeof srcSlot !== "object") continue;
        const oldId = srcSlot.id || "default";
        const newId = await this.createSlot(
          srcSlot.name || "Backup Restaurado",
          srcSlot.teamFile || "desconhecido",
          srcSlot.teamName || "Clube Restaurado",
          {
            date: srcSlot.date,
            lastPlayed: srcSlot.lastPlayed,
          },
        );
        const bucket = payload.slotData[oldId] || {};
        for (const key of SLOT_DATA_KEYS) {
          if (bucket[key] !== undefined && bucket[key] !== null) {
            await set(slotKey(newId, key), bucket[key]);
          }
        }
        const currentList = await this.getSlots();
        const createdMeta = currentList.find((s) => s.id === newId) || { id: newId };
        importedSlots.push(createdMeta);
        if (payload.activeSlot && oldId === payload.activeSlot) {
          matchedActiveId = newId;
        }
      }

      if (importedSlots.length === 0) {
        throw new Error("Nenhuma carreira válida encontrada no backup completo.");
      }

      if (prevActive) {
        await this.setActiveSlot(prevActive);
      } else {
        await this.setActiveSlot(
          matchedActiveId || importedSlots[importedSlots.length - 1].id,
        );
      }

      return {
        type: "full",
        importedSlots,
        count: importedSlots.length,
      };
    }

    const saved = readSquadState(payload.squad);
    const seasonRollover = payload.seasonRollover ?? saved.seasonRollover;
    const hasSquad = Array.isArray(saved.squad) && saved.squad.length > 0;
    const hasCoach =
      payload.coach && typeof payload.coach === "object" && !Array.isArray(payload.coach);

    if (!hasSquad && !hasCoach) {
      throw new Error(
        "Arquivo não contém um elenco ou perfil de treinador válido de Corner Tactical.",
      );
    }

    const coach = hasCoach ? payload.coach : {};
    const teamName =
      coach.teamName || payload.slotMeta?.teamName || "Clube Importado";
    const teamFile =
      payload.currentTeamFile || coach.teamFile || payload.slotMeta?.teamFile || "desconhecido";
    const slotName =
      payload.slotMeta?.name ||
      (coach.name ? `Carreira: ${coach.name} (Backup)` : "Backup Importado");

    const newSlotId = await this.createSlot(slotName, teamFile, teamName, {
      date: payload.slotMeta?.date || coach.startDate,
    });

    const singleMap = {
      squad_data: seasonRollover ? { squad: saved.squad, seasonRollover } : saved.squad,
      futTactics: payload.formations,
      matchHistory: payload.matchHistory,
      coachInfo: hasCoach ? coach : null,
      leagueData: payload.league,
      seasonHistory: payload.seasonHistory,
      currentTeamFile: teamFile !== "desconhecido" ? teamFile : null,
      currentFormation: payload.currentFormation,
      inboxMessages: payload.inboxMessages,
      internationalData: payload.internationalData,
      customSquads: payload.customSquads,
      postMatchReports: payload.postMatchReports,
      worldMoves: payload.worldMoves,
    };

    for (const [key, val] of Object.entries(singleMap)) {
      if (val !== undefined && val !== null) {
        await set(slotKey(newSlotId, key), val);
      }
    }

    const updatedSlots = await this.getSlots();
    const createdSlot = updatedSlots.find((s) => s.id === newSlotId) || {
      id: newSlotId,
      name: slotName,
      teamName,
      teamFile,
    };

    return {
      type: "single",
      importedSlots: [createdSlot],
      count: 1,
      playerCount: hasSquad ? saved.squad.length : 0,
    };
  },
};
