// Inbox por assunto: junta as mensagens salvas em conversas, só na exibição.
// O save continua guardando mensagens soltas; aqui não há DOM nem gravação.
import { formatInboxGameDate } from "../core/appStorage.js";

export const INBOX_AREAS = {
  board: { label: "Diretoria e presidência", color: "var(--action)" },
  fans: { label: "Torcida", color: "var(--text)" },
  clubs: { label: "Outros clubes", color: "var(--accent-strong)" },
  staff: { label: "Comissão técnica", color: "var(--accent)" },
  medical: { label: "Departamento médico", color: "var(--danger)" },
  market: { label: "Mercado", color: "var(--accent)" },
  finance: { label: "Financeiro", color: "var(--accent)" },
  federation: { label: "Federações", color: "var(--perf-blue)" },
};

// Sem repetição por este tempo, o mesmo aviso vira uma atualização nova (ex.: a janela seguinte).
const REPEAT_GAP_DAYS = 45;

const ENTITIES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&#039;": "'", "&nbsp;": " " };

/** HTML da mensagem em texto puro. */
export function plainText(html) {
  return String(html ?? "")
    .replace(/<[^>]*>/g, "")
    .replace(/&(?:amp|lt|gt|quot|#0?39|nbsp);/g, (e) => ENTITIES[e])
    .replace(/\s+/g, " ")
    .trim();
}

/** Corpo da mensagem em linhas; "Rótulo: valor" em negrito vira par, para tabela. */
export function parseBody(html) {
  return String(html ?? "")
    .replace(/<li[^>]*>/gi, "<br>• ")
    .replace(/<\/(?:li|ul|p|div)>/gi, "<br>")
    .split(/<br\s*\/?>/i)
    .map((raw) => {
      const fact = raw.match(/^\s*<strong>([^<]+?):<\/strong>\s*(.+)$/i);
      if (fact) return { label: plainText(fact[1]), text: plainText(fact[2]) };
      const text = plainText(raw);
      return text.startsWith("•") ? { item: true, text: text.slice(1).trim() } : { text };
    })
    .filter((line) => line.text);
}

/** Data da mensagem em "AAAA-MM-DD" (data da carreira), ou "" se não houver. */
export function messageDate(msg) {
  const m = formatInboxGameDate(msg?.savedDate || msg?.gameDate).match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : "";
}

const dayNumber = (iso) => (iso ? Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000 : 0);

const TEAM_STAFF = { area: "staff", sender: "Comissão técnica" };
const MEDICAL = { key: "medico", area: "medical", sender: "Departamento médico", role: "Boletim do elenco", style: "clinical" };
const FINANCE = { key: "financeiro", area: "finance", sender: "Financeiro", role: "Fechamento e caixa", style: "sheet" };
const BOARD = { area: "board", sender: "Presidência", role: "Gabinete da presidência", style: "memo" };

// Assunto pelo prefixo do id, que é estável nos saves existentes.
const SUBJECTS = [
  [/^prop-/, (m) => ({ key: m.id, area: "clubs", sender: "Diretoria executiva", role: "Proposta de outro clube", style: "dossier" })],
  [/^evento-mes-/, (m) => ({ ...BOARD, key: m.id })],
  [/^eventos-agenda-(\d+)/, (m, x) => ({ ...BOARD, key: `temporada-${x[1]}` })],
  [/^objetivo-fim-.*-(\d+)$/, (m, x) => ({ ...BOARD, key: `temporada-${x[1]}` })],
  [/^(?:dm-|fitness-alert-|fifa-return-)/, () => MEDICAL],
  [/^(?:postmatch|match)-/, (m) => ({ ...TEAM_STAFF, key: m.id, role: "Auxiliar técnico", style: "report" })],
  [/^next-(?:match|cup|cont)-/, (m) => ({ ...TEAM_STAFF, key: `jogo:${m.id}:${m.title}`, role: "Analista de desempenho", style: "board", once: true })],
  [/^fifa-match-alert-/, (m) => ({ key: `fifa:${m.title}`, area: "federation", sender: "Calendário internacional", role: "Data de seleções", style: "letter", once: true })],
  [/^(?:performance-top$|star-)/, () => ({ ...TEAM_STAFF, key: "destaque", role: "Destaque do elenco", style: "note" })],
  [/^market-window-open$/, () => ({ key: "janela", area: "market", sender: "Departamento de mercado", role: "Janela de transferências", style: "flap" })],
  [/^transfer-/, () => ({ key: "negocios", area: "market", sender: "Departamento de mercado", role: "Negócios do clube", style: "flap" })],
  [/^finance-/, () => FINANCE],
  [/^contracts-/, () => ({ key: "contratos", area: "board", sender: "Diretoria executiva", role: "Contratos do elenco", style: "note" })],
  [/^nat-(?:accept|resign|offer)-([^-]+)-/, (m, x) => ({ key: `selecao:${x[1]}`, area: "federation", sender: "Federação", role: "Seleções", style: "letter", nation: x[1] })],
  [/^retirement-(\d+)-/, (m, x) => ({ ...TEAM_STAFF, key: `aposentadorias-${x[1]}`, role: "Aposentadorias", style: "note" })],
  [/^(?:academy-intake|emergency-signings)-/, (m) => ({ ...TEAM_STAFF, key: m.id, role: "Elenco", style: "note" })],
];

// Mensagem de id desconhecido: não agrupa, e a área sai da categoria antiga.
const BY_CATEGORY = {
  match: TEAM_STAFF,
  squad: TEAM_STAFF,
  finance: { area: "finance", sender: "Financeiro" },
  market: { area: "market", sender: "Departamento de mercado" },
};

export function describeMessage(msg) {
  const id = String(msg?.id ?? "");
  for (const [re, describe] of SUBJECTS) {
    const x = id.match(re);
    if (x) return describe(msg, x);
  }
  const base = BY_CATEGORY[msg?.category] || { area: "board", sender: "Diretoria executiva" };
  return { ...base, key: id, role: "Comunicado do clube", style: "note" };
}

/**
 * Conversas da mais recente para a mais antiga. Cada uma traz `updates` da mais
 * nova para a mais velha, sem os avisos iguais regravados a cada dia.
 */
export function buildConversations(messages, { readIds = new Set(), archivedIds = new Set() } = {}) {
  const ordered = (messages || [])
    .filter((m) => m && m.id !== undefined)
    .map((msg) => ({ msg, date: messageDate(msg), time: Number(msg.timestamp) || 0 }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.time - b.time);

  const open = new Map();
  const all = [];
  for (const { msg, date, time } of ordered) {
    const info = describeMessage(msg);
    let conv = open.get(info.key);
    const last = conv?.updates[0];
    const near = last && dayNumber(date) - dayNumber(last.lastDate) <= REPEAT_GAP_DAYS;
    // Aviso de um jogo só: a mesma rodada na temporada seguinte é outra conversa.
    if (conv && info.once && !near) conv = null;
    if (!conv) {
      conv = { ...info, updates: [], ids: new Set() };
      open.set(info.key, conv);
      all.push(conv);
    }
    conv.ids.add(msg.id);
    const current = conv.updates[0];
    const repeated = current && near && (info.once || (current.msg.title === msg.title && current.msg.desc === msg.desc));
    if (repeated) {
      current.msg = msg;
      current.lastDate = date;
    } else {
      conv.updates.unshift({ msg, date, time, lastDate: date });
    }
  }

  return all
    .map((conv) => {
      const { msg, date, time } = conv.updates[0];
      const ids = [...conv.ids];
      return {
        ...conv,
        ids,
        // Chave única mesmo quando o assunto se repete em outra temporada.
        key: conv.once ? `${conv.key}:${date}` : conv.key,
        date,
        time,
        title: plainText(msg.title),
        preview: plainText(msg.desc),
        icon: msg.icon || "mail",
        archived: archivedIds.has(msg.id),
        unread: conv.updates.some((u) => !u.msg.read) && ids.some((id) => !readIds.has(id) && !archivedIds.has(id)),
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date) || b.time - a.time);
}

export const countUnread = (conversations) => conversations.filter((c) => c.unread && !c.archived).length;
