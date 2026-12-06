/**
 * appLogger.js
 * Logger de diagnóstico em memória + localStorage para capturar erros de runtime,
 * avisos de sincronização de elenco e eventos de partida/tática no cliente.
 */

const STORAGE_KEY = "FUT_APP_LOGS";
const MAX_ENTRIES = 300;
const MAX_JSON_CHARS = 100000;

let _buffer = null;
let _installed = false;

function serializeSafe(val) {
  if (val === undefined) return undefined;
  if (val === null || typeof val === "number" || typeof val === "boolean") return val;
  if (typeof val === "string") return val.length > 600 ? val.slice(0, 600) + "..." : val;
  if (val instanceof Error) {
    return { message: val.message, stack: val.stack ? val.stack.slice(0, 600) : "" };
  }
  try {
    const json = JSON.stringify(val);
    return json.length > 800 ? JSON.parse(JSON.stringify({ preview: json.slice(0, 800) + "..." })) : val;
  } catch {
    return String(val);
  }
}

function loadBuffer() {
  if (_buffer !== null) return _buffer;
  _buffer = [];
  try {
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          _buffer = parsed.slice(-MAX_ENTRIES);
        }
      }
    }
  } catch {
    _buffer = [];
  }
  return _buffer;
}

function saveBuffer() {
  const buf = loadBuffer();
  while (buf.length > MAX_ENTRIES) {
    buf.shift();
  }
  try {
    if (typeof localStorage === "undefined") return;
    let json = JSON.stringify(buf);
    while (json.length > MAX_JSON_CHARS && buf.length > 1) {
      buf.shift();
      json = JSON.stringify(buf);
    }
    localStorage.setItem(STORAGE_KEY, json);
  } catch {
    // ignore storage quota failures
  }
}

function appendEntry(level, tag, msg, meta) {
  const buf = loadBuffer();
  const entry = {
    ts: new Date().toISOString(),
    level,
    tag: String(tag || "APP"),
    msg: String(msg || ""),
  };
  const safeMeta = serializeSafe(meta);
  if (safeMeta !== undefined) entry.meta = safeMeta;
  buf.push(entry);
  saveBuffer();
  return entry;
}

export function logInfo(tag, msg, meta) {
  return appendEntry("INFO", tag, msg, meta);
}

export function logWarn(tag, msg, meta) {
  return appendEntry("WARN", tag, msg, meta);
}

export function logError(tag, msg, meta) {
  return appendEntry("ERROR", tag, msg, meta);
}

export function getLogs() {
  return [...loadBuffer()];
}

export function getErrorCount() {
  return loadBuffer().filter((e) => e.level === "ERROR").length;
}

export function clearLogs() {
  _buffer = [];
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

function argsToText(args) {
  return args
    .map((a) => {
      if (a instanceof Error) return `${a.message}${a.stack ? ` | ${a.stack.split("\n")[0]}` : ""}`;
      if (typeof a === "object" && a !== null) {
        try {
          return JSON.stringify(a);
        } catch {
          return String(a);
        }
      }
      return String(a);
    })
    .join(" ");
}

export function installLogger() {
  if (_installed) return AppLogger;
  _installed = true;

  loadBuffer();

  if (typeof console !== "undefined") {
    const origWarn = console.warn?.bind(console);
    const origError = console.error?.bind(console);

    console.warn = (...args) => {
      try {
        appendEntry("WARN", "CONSOLE", argsToText(args));
      } catch {
        // ignore
      }
      if (origWarn) origWarn(...args);
    };

    console.error = (...args) => {
      try {
        appendEntry("ERROR", "CONSOLE", argsToText(args));
      } catch {
        // ignore
      }
      if (origError) origError(...args);
    };
  }

  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("error", (ev) => {
      const msg = ev?.message || "Erro não tratado de script/recurso";
      appendEntry("ERROR", "RUNTIME", msg, {
        filename: ev?.filename || "",
        lineno: ev?.lineno || 0,
        colno: ev?.colno || 0,
      });
    });

    window.addEventListener("unhandledrejection", (ev) => {
      const reason = ev?.reason;
      const msg =
        reason instanceof Error
          ? reason.message
          : typeof reason === "string"
            ? reason
            : "Promise rejeitada sem tratamento";
      appendEntry("ERROR", "RUNTIME", msg, serializeSafe(reason));
    });

    window.AppLogger = AppLogger;
  }

  return AppLogger;
}

export function formatLogsText(context = {}) {
  const logs = loadBuffer();
  const errCount = logs.filter((e) => e.level === "ERROR").length;
  const warnCount = logs.filter((e) => e.level === "WARN").length;
  const url =
    typeof window !== "undefined" && window.location
      ? window.location.href
      : "node";

  const headerLines = [
    "=== Corner Tactical Manager — Logs de Diagnóstico ===",
    `Gerado em: ${new Date().toISOString()}`,
    `URL: ${url}`,
    `Entradas: ${logs.length} | Erros: ${errCount} | Avisos: ${warnCount}`,
  ];

  const ctxKeys = Object.entries(context || {}).filter(
    ([, v]) => v !== undefined && v !== null && v !== "",
  );
  if (ctxKeys.length > 0) {
    headerLines.push(
      "Contexto: " + ctxKeys.map(([k, v]) => `${k}=${v}`).join(" | "),
    );
  }
  headerLines.push("--------------------------------------------------------------------");

  const bodyLines = logs.map((e) => {
    const metaStr =
      e.meta !== undefined
        ? " " + (typeof e.meta === "string" ? e.meta : JSON.stringify(e.meta))
        : "";
    return `[${e.ts}] [${e.level}] [${e.tag}] ${e.msg}${metaStr}`;
  });

  return [...headerLines, ...bodyLines].join("\n");
}

export function downloadLogsFile(context = {}) {
  if (typeof document === "undefined" || typeof Blob === "undefined") return;
  const content = formatLogsText(context);
  const dateStr = new Date().toISOString().slice(0, 10);
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `corner_tactical_logs_${dateStr}.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const AppLogger = {
  installLogger,
  logInfo,
  logWarn,
  logError,
  getLogs,
  getErrorCount,
  clearLogs,
  formatLogsText,
  downloadLogsFile,
};
