// Inbox por assunto: junta as mensagens salvas em conversas, só na exibição.
// O save continua guardando mensagens soltas; aqui não há DOM nem gravação.
import { formatInboxGameDate } from "../core/appStorage.js";
import { normalizeStr } from "../core/appUtils.js";
import { describeInjury } from "../core/injuries.js";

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

const TEAM_STAFF = { area: "staff", sender: "Comissão técnica", tint: "var(--text-muted)" };
const MEDICAL = { key: "medico", area: "medical", sender: "Departamento médico", role: "Médico do clube", style: "clinical", icon: "cross" };
const FINANCE = { key: "financeiro", area: "finance", sender: "Financeiro", role: "Diretor financeiro", style: "sheet", icon: "circle-dollar-sign" };
const BOARD = { area: "board", sender: "Presidência", role: "Presidente do clube", style: "memo", icon: "shield" };

// Assunto pelo prefixo do id, que é estável nos saves existentes.
const SUBJECTS = [
  [/^prop-/, (m) => ({ key: m.id, area: "clubs", sender: "Diretoria executiva", role: "Diretor de futebol", style: "dossier", icon: "arrow-left-right", tint: "var(--action)" })],
  [/^evento-mes-/, (m) => ({ ...BOARD, key: String(m.id).replace(/-auto$/, "") })],
  [/^eventos-agenda-(\d+)/, (m, x) => ({ ...BOARD, key: `temporada-${x[1]}` })],
  [/^objetivo-fim-.*-(\d+)$/, (m, x) => ({ ...BOARD, key: `temporada-${x[1]}` })],
  [/^(?:dm-|fitness-alert-|fifa-return-)/, () => MEDICAL],
  [/^(?:postmatch|match)-/, (m) => ({ ...TEAM_STAFF, key: m.id, role: "Auxiliar técnico", style: "report" })],
  [/^next-(?:match|cup|cont)-/, (m) => ({ ...TEAM_STAFF, key: `jogo:${m.id}:${m.title}`, role: "Analista de desempenho", style: "board", once: true, icon: "bar-chart-3" })],
  [/^fifa-match-alert-/, (m) => ({ key: `fifa:${m.title}`, area: "federation", sender: "Calendário internacional", role: "Data de seleções", style: "letter", once: true, icon: "flag" })],
  [/^fan-letter-/, (m) => ({ key: "torcida", area: "fans", sender: m.fans?.name || "Torcida", role: "Torcida organizada", style: "fans", icon: "pen-line" })],
  [/^(?:performance-top$|star-)/, () => ({ ...TEAM_STAFF, key: "destaque", role: "Destaque do elenco", style: "note", icon: "star" })],
  [/^market-window-/, () => ({ key: "janela", area: "market", sender: "Departamento de mercado", role: "Janela de transferências", style: "flap", icon: "lock" })],
  [/^transfer-/, () => ({ key: "negocios", area: "market", sender: "Departamento de mercado", role: "Negócios do clube", style: "flap", icon: "arrow-left-right" })],
  [/^deal-/, (m) => ({ key: `negociacao:${m.dealId ?? m.id}`, area: "market", sender: "Departamento de mercado", role: "Negociação", style: "note", icon: "handshake" })],
  [/^finance-/, () => FINANCE],
  [/^papel-(\d+)-/, (m, x) => ({ ...TEAM_STAFF, key: `papel-${x[1]}`, role: "Papel no elenco", style: "note", icon: "user-x" })],
  [/^contrato-mangas-/, () => ({ ...BOARD, key: "mangas", role: "Patrocínio das mangas", icon: "handshake" })],
  [/^contrato-dispensa-/, (m) => ({ key: m.id, area: "board", sender: "Diretoria executiva", role: "Contratos do elenco", style: "note", icon: "user-minus" })],
  [/^federacao-(d\d+)-/, (m, x) => ({ key: `federacao-${x[1]}`, area: "federation", sender: "Federação", role: "Câmara de disputas", style: "letter", icon: "flag" })],
  [/^contracts-/, () => ({ key: "contratos", area: "board", sender: "Diretoria executiva", role: "Contratos do elenco", style: "note", icon: "file-text" })],
  [/^nat-(?:accept|resign|offer|list)-([^-]+)-/, (m, x) => ({ key: `selecao:${x[1]}`, area: "federation", sender: "Federação", role: "Seleções", style: "letter", nation: x[1], icon: "flag" })],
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

export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export const MONTH_NAMES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

/** Mês fechado ("AAAA-MM") por um fechamento feito na data. */
export function closedMonth(iso) {
  const total = Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 2;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
}

/** Ofertas do clube já recusadas, da mais nova para a mais velha; vazio em save sem mesa de negociação. */
export function refusedOffers(coach, club) {
  const same = normalizeStr(club);
  return (coach?.dealDesk?.refused || []).filter((r) => normalizeStr(r.club) === same).reverse();
}

/** Lesionados do boletim: do dado novo ou, em save antigo, do texto. */
export function injuredOf(msg) {
  if (Array.isArray(msg.injured)) return msg.injured;
  return [...plainText(msg.desc).matchAll(/(?:^|, )([^,(]+) \((\d+) jogo/g)].map((m) => ({ name: m[1], games: Number(m[2]) }));
}

// Assunto que já conta a notícia, no lugar do título genérico gravado.
const HEADLINES = [
  [/^dm-injury-/, (msg) => {
    const [first, ...rest] = injuredOf(msg);
    if (!first) return null;
    const title = rest.length ? `${first.name} e mais ${rest.length} machucados` : `${first.name} fora por ${plural(first.games, "jogo", "jogos")}`;
    const injury = describeInjury(first)?.text;
    return { title, preview: injury ? injury[0].toUpperCase() + injury.slice(1) : "Desfalque depois da última partida" };
  }],
  [/^fitness-alert-/, (msg) => ({ title: plainText(msg.desc).replace(/\.$/, "") || plainText(msg.title), preview: "Rodízio ou carga menor nos treinos" })],
  [/^postmatch-/, (msg) => {
    const title = plainText(msg.title).replace(/ x /g, " × ");
    if (!msg.match) return { title, preview: plainText(msg.desc).replace("•", "·").replace(/MVP: (.+) \((.+)\)/, "MVP $1 $2") };
    const { competition, phase, mvp } = msg.match;
    return { title, preview: `${[competition, phase].filter(Boolean).join(", ")} · MVP ${mvp.name} ${(mvp.rating / 10).toFixed(1).replace(".", ",")}` };
  }],
  [/^finance-monthly-/, (msg, date) => {
    const value = plainText(msg.title).split(": ")[1];
    return date && value ? { title: `${MONTH_NAMES[Number(closedMonth(date).slice(5)) - 1]} fechou em ${value.replace("-", "−")}` } : null;
  }],
  [/^finance-lowcash-/, () => ({ title: "Caixa em nível crítico" })],
  [/^contracts-/, (msg) => {
    const n = Number(plainText(msg.title).match(/\((\d+)\)$/)?.[1]);
    const kind = String(msg.id).split("-")[1];
    const tail = { alert: ["contrato perto do fim", "contratos perto do fim"], expired: ["contrato encerrado", "contratos encerrados"], rollover: ["contrato prorrogado por 1 mês", "contratos prorrogados por 1 mês"] }[kind];
    return n && tail ? { title: plural(n, ...tail) } : null;
  }],
];

/** Título e linha de resumo de uma mensagem. */
export function headline(msg, date = "") {
  const saved = { title: plainText(msg.title), preview: plainText(msg.desc) };
  const found = HEADLINES.find(([re]) => re.test(String(msg.id)));
  return { ...saved, ...found?.[1](msg, date) };
}

/**
 * Fechamento do mês pelas transações salvas: patrocínio e folha lançados no dia
 * do fechamento, bilheteria e o resto lançados durante o mês. null se o dia não
 * tem fechamento; `previous` é null quando não há mês anterior guardado.
 */
export function closingSheet(transactions, iso) {
  const list = (transactions || []).map((t) => ({ ...t, iso: messageDate({ savedDate: t.date }), value: (t.type === "revenue" ? 1 : -1) * (Number(t.amount) || 0) }));
  const closings = [...new Set(list.filter((t) => t.category === "sponsor").map((t) => t.iso))].filter((d) => d && d <= iso).sort();
  if (!iso || closings.at(-1) !== iso) return null;
  const isClosing = (t) => (t.category === "sponsor" || t.category === "wages") && closings.includes(t.iso);
  const column = (day) => {
    const month = closedMonth(day);
    const sum = (test) => list.filter(test).reduce((total, t) => total + t.value, 0);
    const during = (t) => t.iso.slice(0, 7) === month && !isClosing(t);
    const col = {
      month,
      sponsor: sum((t) => t.iso === day && t.category === "sponsor"),
      gate: sum((t) => during(t) && t.category === "matchday"),
      wages: sum((t) => t.iso === day && t.category === "wages"),
      other: sum((t) => during(t) && t.category !== "matchday"),
    };
    return { ...col, result: col.sponsor + col.gate + col.wages + col.other };
  };
  return { current: column(iso), previous: closings.length > 1 ? column(closings.at(-2)) : null };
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
        ...headline(msg, date),
        icon: conv.icon || msg.icon || "mail",
        archived: archivedIds.has(msg.id),
        unread: conv.updates.some((u) => !u.msg.read) && ids.some((id) => !readIds.has(id) && !archivedIds.has(id)),
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date) || b.time - a.time);
}

export const countUnread = (conversations) => conversations.filter((c) => c.unread && !c.archived).length;
