// Tela do Inbox: lista de conversas à esquerda, leitura à direita. O papel de
// cada remetente (dossiê, ficha, súmula...) é só apresentação da mensagem salva.
import { squad, formations } from "../core/appCore.js";
import { Storage } from "../core/appStorage.js";
import {
  escapeHtml,
  formatMoney,
  getPlayerMarketValue,
  isTransferWindowOpen,
  normalizeStr,
  parseGameDate,
  toGameDateStr,
} from "../core/appUtils.js";
import { canChooseEvent, findEvent, getConfidence, resolveEventChoice } from "../core/careerEvents.js";
import { ensureFinanceFields } from "../core/financeEngine.js";
import { getNationByCode, nationWithPreposition } from "../international/nationsData.js";
import { renderMatchNoteBadge, renderOvrBadge, renderPosPill } from "./cardComponents.js";
import { INBOX_AREAS, buildConversations, countUnread, parseBody, plainText } from "./inboxThreads.js";
import { getTeamKitColors, getTeamLogoHTML } from "./uiGraphics.js";
import { showToast } from "./uiUtils.js";

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const TIRED_BELOW = 60; // mesmo corte do aviso de desgaste
const EVENT_ACTIONS_BLOCKED = {
  "bloqueado-elenco-caixa": "O clube não tem elenco ou caixa para esta decisão agora.",
};

const state = { view: "inbox", area: "all", query: "", key: null, update: 0, choice: null };
let _token = 0;
let _deps = null;
let _conversations = [];
let _coach = {};
let _menusBound = false;

const $ = (id) => document.getElementById(id);
const lucideIcon = (name) => `<i data-lucide="${escapeHtml(name)}" aria-hidden="true"></i>`;
const kv = (label, value) => `<div class="ibx-kv"><span>${escapeHtml(label)}</span><b>${value}</b></div>`;
const signed = (n) => `${n > 0 ? "+" : "−"}${Math.abs(n)}`;

function shortDate(iso) {
  return iso ? `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}` : "";
}

function longDate(iso) {
  return iso ? `${WEEKDAYS[parseGameDate(iso).getDay()]}, ${shortDate(iso)} ${iso.slice(0, 4)}` : "";
}

/** Último dia da janela de transferências aberta na data da carreira. */
function windowCloseDate() {
  const type = _coach.calendarType || "eu";
  if (!isTransferWindowOpen(_coach.currentDate, type)) return null;
  const day = parseGameDate(_coach.currentDate);
  let last = toGameDateStr(day);
  for (let i = 0; i < 92; i++) {
    day.setDate(day.getDate() + 1);
    const iso = toGameDateStr(day);
    if (!isTransferWindowOpen(iso, type)) break;
    last = iso;
  }
  return last;
}

/** Decisão ligada à mensagem, com o prazo da agenda contado do mês da oferta. */
function eventOf(msg, date) {
  const catalog = msg._isEventChoice ? findEvent(msg._eventId) : null;
  if (!catalog) return null;
  const month = Number(date.slice(5, 7)) - 1;
  const entry = (_coach.events?.seasonAgenda || []).find((e) => e.id === msg._eventId && e.month === month);
  const check = entry ? canChooseEvent(_coach, msg._eventId) : { ok: false, reason: "nao-encontrado" };
  let deadline = null;
  if (entry?.offeredAt && entry?.expiresAt) {
    const span = (iso) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7));
    const end = new Date(Number(date.slice(0, 4)), month + span(entry.expiresAt) - span(entry.offeredAt), 0);
    deadline = toGameDateStr(end);
  }
  return { catalog, entry, open: check.ok, reason: check.reason, deadline };
}

/** Completa a conversa com o que só o estado atual da carreira sabe. */
function enrich(conv) {
  const { msg } = conv.updates[0];
  if (conv.style === "dossier") {
    conv.proposal = (_coach.proposals || []).find((p) => `prop-${p.id}` === msg.id) || null;
    if (conv.proposal) {
      const p = conv.proposal;
      conv.title = `${p.from} oferece ${formatMoney(p.value)} por ${p.playerName}`;
      conv.preview = p.type === "Compra" ? "Transferência definitiva" : "Empréstimo";
      conv.pending = true;
    }
  } else if (msg._isEventChoice) {
    conv.event = eventOf(msg, conv.date);
    if (conv.event) {
      conv.title = conv.event.catalog.title;
      conv.pending = conv.event.open;
      if (conv.pending && conv.event.deadline) conv.due = `até ${shortDate(conv.event.deadline)}`;
    }
  } else if (conv.key === "janela") {
    const close = windowCloseDate();
    conv.closes = close;
    conv.title = close ? `Janela aberta até ${shortDate(close)}` : "Janela de transferências fechada";
    conv.preview = close ? "Hora de reforçar o elenco ou vender" : "O mercado reabre na próxima janela";
  } else if (conv.nation) {
    const nation = getNationByCode(conv.nation);
    if (nation) {
      conv.sender = `Federação ${nationWithPreposition(nation.name)}`;
      conv.role = `Seleção ${nationWithPreposition(nation.name)}`;
    }
  }
  return conv;
}

async function loadConversations() {
  // Save sem verba gravada usa a mesma conta da tela de Finanças.
  _coach = ensureFinanceFields(await Storage.getCoachInfo()) || {};
  // A ordem importa: getNewsList grava os avisos do dia antes de a caixa ser lida.
  const dynamic = await _deps.getNewsList(_coach, true);
  const saved = await Storage.getInbox();
  const live = new Map(dynamic.filter((n) => typeof n.secondaryAction === "function").map((n) => [n.id, n.secondaryAction]));
  const savedIds = new Set(saved.map((m) => m.id));
  const proposalDate = new Map((_coach.proposals || []).map((p) => [`prop-${p.id}`, p.date]));
  const messages = [
    ...saved,
    ...dynamic
      .filter((n) => n.type === "proposal" && !savedIds.has(n.id))
      .map((n) => ({ ...n, gameDate: proposalDate.get(n.id) || _coach.currentDate })),
  ].map((m) => ({ ...m, title: _deps.fixEncoding(m.title), desc: _deps.fixEncoding(m.desc) }));
  const conversations = buildConversations(messages, {
    readIds: new Set(_coach.readNews || []),
    archivedIds: new Set(_coach.archivedNews || []),
  }).map(enrich);
  for (const conv of conversations) conv.run = live.get(conv.updates[0].msg.id) || null;
  return conversations;
}

function visibleConversations() {
  const query = normalizeStr(state.query.trim());
  return _conversations.filter((c) => {
    if (state.view === "archive" ? !c.archived : c.archived) return false;
    if (state.view === "unread" && !c.unread && c.key !== state.key) return false;
    if (state.area !== "all" && c.area !== state.area) return false;
    if (!query) return true;
    const text = [c.title, c.preview, c.sender, ...c.updates.flatMap(({ msg }) => [msg.title, msg.desc, msg.longDesc])];
    return normalizeStr(text.map(plainText).join(" ")).includes(query);
  });
}

// --- Lista -----------------------------------------------------------------

function rowHtml(c) {
  const count = c.updates.length > 1 ? `<span class="ibx-count" title="Atualizações nesta conversa">${c.updates.length}</span>` : "";
  return `<div class="ibx-row${c.unread ? "" : " read"}${c.key === state.key ? " selected" : ""}" data-key="${escapeHtml(c.key)}" role="button" tabindex="0"${c.key === state.key ? ' aria-current="true"' : ""}>
    <span class="ibx-row-icon" style="color:${INBOX_AREAS[c.area].color}">${lucideIcon(c.icon)}</span>
    <div><span class="ibx-from">${escapeHtml(c.sender)}${count}</span><b>${escapeHtml(c.title)}</b><span class="ibx-preview">${escapeHtml(c.preview)}</span></div>
    <div class="ibx-row-end">${c.pending && c.due ? `<span class="ibx-due">${escapeHtml(c.due)}</span>` : ""}${c.unread ? '<i class="ibx-dot" title="Não lida"></i>' : ""}</div>
  </div>`;
}

function renderList() {
  const list = $("inboxSidebarList");
  const scroll = list.scrollTop;
  const items = visibleConversations();
  const pending = state.view === "archive" ? [] : items.filter((c) => c.pending);
  let html = pending.length
    ? `<div class="ibx-section pending">${lucideIcon("clock")}ESPERANDO SUA RESPOSTA</div><div class="ibx-pending">${pending.map(rowHtml).join("")}</div>`
    : "";
  let day = null;
  for (const c of items) {
    if (pending.includes(c)) continue;
    if (c.date !== day) {
      day = c.date;
      const year = day.slice(0, 4) === String(_coach.currentDate || "").slice(0, 4) ? "" : ` ${day.slice(0, 4)}`;
      const label = `${shortDate(day)}${year}`.toUpperCase() || "SEM DATA";
      html += `<div class="ibx-section">${day && day === _coach.currentDate ? `HOJE · ${label}` : label}</div>`;
    }
    html += rowHtml(c);
  }
  const empty = { archive: "Nada arquivado.", unread: "Nenhuma mensagem não lida." };
  const filtered = state.query.trim() || state.area !== "all";
  list.innerHTML = html || `<div class="ibx-empty">${(!filtered && empty[state.view]) || "Nenhuma mensagem com esse filtro."}</div>`;
  list.scrollTop = scroll;
  _deps.updateBadge(countUnread(_conversations));
}

// --- Papel de cada remetente -------------------------------------------------

const linesHtml = (lines) =>
  lines
    .map((l) => (l.label ? `<p>${escapeHtml(l.label)}: <b>${escapeHtml(l.text)}</b></p>` : `<p${l.item ? ' class="item"' : ""}>${escapeHtml(l.text)}</p>`))
    .join("");

const PAPERS = {
  dossier(conv, msg, lines) {
    const p = conv.proposal;
    if (!p) return PAPERS.note(conv, msg, lines);
    const player = squad.find((x) => x?.id === p.playerId);
    const market = player ? getPlayerMarketValue(player) : 0;
    const diff = market ? Math.round((p.value / market - 1) * 100) : 0;
    const versus = !diff ? "igual ao valor" : `${Math.abs(diff)}% ${diff > 0 ? "acima" : "abaixo"}`;
    const pos = player?.aptitude?.[0];
    return `<div class="ibx-folder" style="--club:${getTeamKitColors(p.from).primary}" data-tab="DOSSIÊ · ${escapeHtml(p.from.toUpperCase())}">
      <div class="ibx-paper">
        <div class="ibx-letterhead">${getTeamLogoHTML(p.from, "", 34)}<div><b>${escapeHtml(p.from)}</b><small>Proposta oficial de transferência</small></div></div>
        <div class="ibx-fields"><span>Atleta</span><b>${escapeHtml(p.playerName)}${pos ? ` · ${escapeHtml(pos)}` : ""}</b><span>Valor</span><b class="value">${formatMoney(p.value)}</b><span>Modalidade</span><b>${p.type === "Compra" ? "Transferência definitiva" : "Empréstimo"}</b></div>
        <span class="ibx-stamp">OFICIAL</span>
      </div>
      ${market ? `<div class="ibx-folder-foot">Valor de mercado ${formatMoney(market)} · <b>${versus}</b></div>` : ""}
    </div>`;
  },

  clinical(conv, msg, lines) {
    const rows = [];
    if (state.update === 0) {
      for (const p of squad.filter(Boolean)) {
        const games = Number(p.matchStatus === "injury" ? p.injuryGames : p.suspensionGames) || 0;
        const out = games ? `${games} ${games === 1 ? "jogo" : "jogos"} fora` : "fora";
        if (p.matchStatus === "injury") rows.push([0, p, "lesão", out]);
        else if (p.matchStatus === "red") rows.push([1, p, "suspensão", out]);
        else if (p.fitness < TIRED_BELOW) {
          const energy = Math.max(0, Math.floor(p.fitness));
          rows.push([2, p, "cansaço", `<span class="ibx-meter"><i style="width:${energy}%"></i></span>${energy}%`]);
        }
      }
      rows.sort((a, b) => a[0] - b[0] || (a[1].fitness || 0) - (b[1].fitness || 0));
    }
    const today = state.update
      ? ""
      : `<h5>SITUAÇÃO HOJE</h5>${
          rows
            .slice(0, 6)
            .map(([, p, why, info]) => `<div class="ibx-clinic-row"><span><b>${escapeHtml(p.name)}</b> · ${why}</span><em>${info}</em></div>`)
            .join("") || "<p>Ninguém lesionado, suspenso ou com energia crítica.</p>"
        }${rows.length > 6 ? `<p>E mais ${rows.length - 6} no Elenco.</p>` : ""}`;
    return `<div class="ibx-paper ibx-clinic"><div class="ibx-paper-head"><i class="ibx-cross"></i>FICHA CLÍNICA<span>${shortDate(conv.updates[state.update].date)}</span></div>${linesHtml(lines)}${today}</div>`;
  },

  report(conv, msg, lines) {
    const facts = lines.filter((l) => l.label);
    const rest = lines.filter((l) => !l.label && facts.length === 0);
    return `<div class="ibx-paper ibx-report"><div class="ibx-report-head"><span>SÚMULA DA PARTIDA</span><span>${shortDate(conv.date)}</span></div>
      ${facts.length ? `<table>${facts.map((f, i) => `<tr><th scope="row">${escapeHtml(f.label)}</th><td${i === 0 ? ' class="score"' : ""}>${escapeHtml(f.text)}</td></tr>`).join("")}</table>` : linesHtml(rest)}</div>`;
  },

  board(conv, msg, lines) {
    return conv.run
      ? `<div class="ibx-board" id="inboxBoard"><div class="ibx-board-wait">Montando o relatório do adversário...</div></div>`
      : PAPERS.note(conv, msg, lines);
  },

  letter(conv, msg, lines) {
    return `<div class="ibx-paper ibx-letter"><div class="ibx-letterhead"><span class="ibx-seal">${lucideIcon("flag")}</span><div><b>${escapeHtml(conv.sender)}</b><small>Ofício · ${longDate(conv.updates[state.update].date)}</small></div></div>
      ${linesHtml(lines)}<div class="ibx-sign"><i>Secretaria-geral</i>${escapeHtml(conv.sender)}</div></div>`;
  },

  sheet(conv, msg, lines) {
    const facts = lines.filter((l) => l.label);
    const month = conv.updates[state.update].date.slice(0, 7);
    const file = facts.length ? `fechamento_${month}.xlsx` : `alerta_caixa_${month}.xlsx`;
    const cell = (text) => `<td class="${/^\+/.test(text) ? "up" : /^[-−]/.test(text) ? "down" : ""}">${escapeHtml(text)}</td>`;
    const body = facts.length
      ? `<table><tr><th></th><th>A</th><th>B</th></tr>${facts
          .map((f, i) => `<tr${/saldo/i.test(f.label) ? ' class="total"' : ""}><th>${i + 1}</th><td>${escapeHtml(f.label)}</td>${cell(f.text)}</tr>`)
          .join("")}</table>`
      : `<div class="ibx-sheet-note">${linesHtml(lines)}</div>`;
    return `<div class="ibx-sheet"><div class="ibx-sheet-bar">${file}</div>${body}</div>`;
  },

  flap(conv, msg, lines) {
    const flaps = (text) =>
      `<div class="ibx-flaps" aria-label="${escapeHtml(text)}">${[...text.toUpperCase().slice(0, 20)].map((ch) => (ch === " " ? '<i class="gap"></i>' : `<i>${escapeHtml(ch)}</i>`)).join("")}</div>`;
    const isWindow = conv.key === "janela";
    const [head, ...tail] = plainText(msg.title).split(": ");
    const board = isWindow
      ? conv.closes
        ? flaps("Janela aberta") + flaps(`Fecha ${shortDate(conv.closes)}`)
        : flaps("Janela fechada")
      : flaps(head) + (tail.length ? flaps(tail.join(": ")) : "");
    const info = isWindow
      ? `<span>Verba disponível</span><em>${formatMoney(_coach.transferBudget || 0)}</em><span>Propostas na mesa</span><em>${(_coach.proposals || []).length}</em>`
      : lines.map((l) => `<span class="wide">${escapeHtml(l.text)}</span>`).join("");
    return `<div class="ibx-flap">${board}<div class="ibx-flap-info">${info}</div></div>`;
  },

  memo(conv, msg, lines) {
    const initials = String(_coach.teamName || "Clube").split(/\s+/).map((w) => w[0]).join("").slice(0, 3).toUpperCase();
    const text = conv.event ? `<p>${escapeHtml(conv.event.catalog.longDesc)}</p>${choicesHtml(conv)}` : linesHtml(lines);
    return `<div class="ibx-memo"><div class="ibx-memo-head"><span>${escapeHtml(initials)}</span>GABINETE DA PRESIDÊNCIA</div>${text}</div>`;
  },

  note(conv, msg, lines) {
    return `<div class="ibx-paper ibx-note"><div class="ibx-paper-head">${escapeHtml(conv.role.toUpperCase())}<span>${shortDate(conv.updates[state.update].date)}</span></div>${linesHtml(lines)}</div>`;
  },
};

// --- Decisão ------------------------------------------------------------------

function effectChips(effect = {}) {
  const parts = [
    [effect.budget, (v) => `${v > 0 ? "+" : "−"}${formatMoney(Math.abs(v))} no caixa`],
    [effect.transferBudget, (v) => `${v > 0 ? "+" : "−"}${formatMoney(Math.abs(v))} na verba`],
    [effect.boardConfidence, (v) => `Diretoria ${signed(v)}`],
    [effect.crowdConfidence, (v) => `Torcida ${signed(v)}`],
  ].filter(([v]) => v);
  return parts.map(([v, label]) => `<span class="${v > 0 ? "up" : "down"}">${label(v)}</span>`).join("") || "<span>Sem efeito</span>";
}

function choiceEffectHtml(choice) {
  if (choice.chance === undefined) return `<div class="ibx-effects">${effectChips(choice.effect)}</div>`;
  // Mesma ordem do motor: sem "success" vale o efeito direto; sem "failure", Diretoria −1.
  const odds = Math.round(choice.chance * 100);
  return `<div class="ibx-effects"><small>${odds}% de chance</small>${effectChips(choice.success || choice.effect)}</div>
    <div class="ibx-effects"><small>${100 - odds}% de chance</small>${effectChips(choice.failure || { boardConfidence: -1 })}</div>`;
}

function choicesHtml(conv) {
  const { catalog, entry, open, reason } = conv.event;
  if (entry?.resolved) {
    const chosen = catalog.choices[entry.choice];
    return `<div class="ibx-chosen">${kv("Sua escolha", escapeHtml(chosen?.label || "Registrada"))}<div class="ibx-effects">${effectChips(entry.applied)}</div></div>`;
  }
  const options = catalog.choices
    .map(
      (c, i) => `<button type="button" class="ibx-option" data-choice="${i}" aria-pressed="${state.choice === i}"${open ? "" : " disabled"}>
        <span class="ibx-option-head"><b>${escapeHtml(c.label)}</b>${c.default ? "<em>PADRÃO</em>" : ""}</span>${choiceEffectHtml(c)}</button>`,
    )
    .join("");
  const picked = catalog.choices[state.choice];
  const confirm = open && picked
    ? `<div class="ibx-confirm"><div><b>${escapeHtml(picked.label)}?</b>A decisão não pode ser desfeita.</div><button type="button" class="ibx-btn ghost" id="inboxChoiceBack">Voltar</button><button type="button" class="ibx-btn primary" id="inboxChoiceConfirm">Confirmar</button></div>`
    : "";
  const blocked = open ? "" : `<p>${EVENT_ACTIONS_BLOCKED[reason] || "Esta decisão não está mais disponível."}</p>`;
  return `<div class="ibx-options">${options}</div>${confirm}${blocked}`;
}

async function confirmChoice(conv) {
  const index = state.choice;
  const coach = ensureFinanceFields(await Storage.getCoachInfo()) || {};
  const eventId = conv.updates[0].msg._eventId;
  if (index === null || !canChooseEvent(coach, eventId).ok) {
    showToast("Este evento não pode mais ser escolhido.", "warning");
    return refresh();
  }
  const result = resolveEventChoice(coach, eventId, index, coach.currentDate);
  if (result && !result.already) {
    await Storage.saveCoachInfo(coach);
    await Storage.saveSquad(squad);
    showToast(`Decisão aplicada: ${result.choice.label}`, "success");
  }
  state.choice = null;
  return refresh();
}

// --- Coluna lateral -------------------------------------------------------------

function sideHtml(conv) {
  const parts = [];
  if (conv.proposal) {
    const p = squad.find((x) => x?.id === conv.proposal.playerId);
    if (p) {
      const months = p.contractMonths ?? 24;
      const notes = (p.ratingHistory || []).slice(-5).map((r) => renderMatchNoteBadge(r > 10 ? r / 10 : r)).join("");
      parts.push(`<h4>JOGADOR</h4><div class="ibx-player">${renderOvrBadge(p.ovr ?? p.rating)}<div><b>${escapeHtml(p.name)}</b><small>${renderPosPill(p.aptitude?.[0] || "")} ${p.age ? `${p.age} anos` : ""}</small></div></div>
        ${kv("Contrato", `${months} ${months === 1 ? "mês" : "meses"}`)}${notes ? `<div class="ibx-kv"><span>Últimas notas</span><span class="ibx-notes">${notes}</span></div>` : ""}`);
    }
    parts.push(`<h4>CAIXA</h4>${kv("Saldo", formatMoney(_coach.budget || 0))}${kv("Verba", formatMoney(_coach.transferBudget || 0))}`);
  } else if (conv.style === "memo") {
    const c = getConfidence(_coach);
    parts.push(`<h4>CONFIANÇA HOJE</h4>${kv("Diretoria", c.board)}${kv("Torcida", c.crowd)}`);
    if (conv.event) parts.push(`<h4>CAIXA</h4>${kv("Saldo", formatMoney(_coach.budget || 0))}${kv("Verba", formatMoney(_coach.transferBudget || 0))}`);
  }
  if (conv.updates.length > 1) {
    parts.push(`<h4>NESTA CONVERSA</h4><div class="ibx-timeline">${conv.updates
      .map((u, i) => `<button type="button" data-update="${i}" aria-pressed="${i === state.update}"><em>${shortDate(u.date)}</em>${escapeHtml(plainText(u.msg.title))}</button>`)
      .join("")}</div>`);
  }
  return parts.join("");
}

// --- Leitura ----------------------------------------------------------------------

function actionsHtml(conv, msg) {
  if (conv.proposal) {
    return `<button type="button" class="ibx-btn primary" id="inboxActionBtn">Negociar</button><button type="button" class="ibx-btn ghost" id="inboxRejectBtn">Recusar</button>`;
  }
  // Jogo já disputado não tem ação; decisão usa o bloco de escolha.
  const needsRun = msg.actionView === "simulation";
  if (!msg.actionLabel || !msg.actionView || msg.actionView === "inbox" || (needsRun && !conv.run)) return "";
  const label = msg.actionLabel.charAt(0) + msg.actionLabel.slice(1).toLowerCase().replace("data fifa", "Data FIFA");
  return `<button type="button" class="ibx-btn primary" id="inboxActionBtn">${conv.style === "board" ? "Abrir pré-jogo" : escapeHtml(label)}</button>`;
}

function dueHtml(conv) {
  const deadline = conv.pending && conv.event?.deadline;
  if (!deadline) return "";
  const late = deadline < String(_coach.currentDate || "");
  return `<div class="ibx-deadline">${lucideIcon("clock")}${late ? `O prazo era ${shortDate(deadline)}, mas ainda dá para escolher` : `Escolher até ${longDate(deadline)}`}</div>`;
}

function renderReader() {
  const reader = $("inboxEmailContent");
  const conv = _conversations.find((c) => c.key === state.key);
  if (!conv) {
    reader.innerHTML = `<div class="ibx-empty">Selecione uma mensagem para ler.</div>`;
    return;
  }
  const { msg, date } = conv.updates[state.update] || conv.updates[0];
  const title = state.update ? plainText(msg.title) : conv.title;
  const side = sideHtml(conv);
  reader.innerHTML = `
    <div class="ibx-head">
      <span class="ibx-avatar" style="color:${INBOX_AREAS[conv.area].color}">${lucideIcon(conv.icon)}</span>
      <div class="ibx-who"><b>${escapeHtml(conv.sender)}</b><span>${escapeHtml(conv.role)} · ${longDate(date)}</span></div>
      <div class="ibx-tools">
        <button type="button" id="inboxArchiveBtn">${lucideIcon(conv.archived ? "archive-restore" : "archive")}${conv.archived ? "Restaurar" : "Arquivar"}</button>
        <div class="ibx-menu-wrap"><button type="button" id="inboxMoreBtn" aria-label="Mais opções" aria-haspopup="true" aria-expanded="false">${lucideIcon("more-horizontal")}</button>
        <div class="ibx-menu" id="inboxMoreMenu"><button type="button" id="inboxDownloadBtn">Salvar como .txt</button></div></div>
      </div>
    </div>
    <h2>${escapeHtml(title)}</h2>
    ${dueHtml(conv)}
    <div class="ibx-content${side ? "" : " single"}">
      <div class="ibx-body">${PAPERS[conv.style](conv, msg, parseBody(msg.longDesc || msg.desc))}<div class="ibx-actions">${actionsHtml(conv, msg)}</div></div>
      ${side ? `<aside class="ibx-side">${side}</aside>` : ""}
    </div>`;
  bindReader(conv, msg, date, title);
  if (conv.style === "board" && conv.run) renderOpponentBoard(conv);
}

function bindReader(conv, msg, date, title) {
  const reader = $("inboxEmailContent");
  const on = (id, handler) => {
    const el = $(id);
    if (el) el.onclick = handler;
  };
  on("inboxArchiveBtn", () => toggleArchive(conv));
  on("inboxMoreBtn", (e) => toggleMenu(e, "inboxMoreMenu"));
  on("inboxDownloadBtn", () => downloadText(conv, msg, date, title));
  on("inboxActionBtn", () => {
    if (conv.run) conv.run();
    else window.switchMainView(msg.actionView);
  });
  on("inboxRejectBtn", async () => {
    const coach = (await Storage.getCoachInfo()) || {};
    coach.proposals = (coach.proposals || []).filter((p) => p.id !== conv.proposal.id);
    await Storage.saveCoachInfo(coach);
    showToast(`Proposta de ${conv.proposal.from} recusada`);
    state.key = null;
    await refresh();
  });
  on("inboxChoiceBack", () => pickChoice(null));
  on("inboxChoiceConfirm", (e) => {
    e.currentTarget.disabled = true;
    confirmChoice(conv);
  });
  reader.querySelectorAll("[data-choice]").forEach((b) => (b.onclick = () => pickChoice(Number(b.dataset.choice))));
  reader.querySelectorAll("[data-update]").forEach(
    (b) =>
      (b.onclick = () => {
        state.update = Number(b.dataset.update);
        renderReader();
        drawIcons();
        $("inboxEmailContent").querySelector(`[data-update="${state.update}"]`)?.focus();
      }),
  );
}

function pickChoice(index) {
  const previous = state.choice;
  state.choice = index;
  renderReader();
  drawIcons();
  $("inboxEmailContent").querySelector(index === null ? `[data-choice="${previous}"]` : "#inboxChoiceConfirm")?.focus();
}

async function toggleArchive(conv) {
  const coach = (await Storage.getCoachInfo()) || {};
  const ids = new Set(conv.ids);
  const others = (coach.archivedNews || []).filter((id) => !ids.has(id));
  coach.archivedNews = conv.archived ? others : [...others, ...conv.ids];
  await Storage.saveCoachInfo(coach);
  showToast(conv.archived ? "Mensagem restaurada" : "Mensagem arquivada");
  state.key = null;
  await refresh();
}

function downloadText(conv, msg, date, title) {
  const body = conv.event && !state.update ? conv.event.catalog.longDesc : parseBody(msg.longDesc || msg.desc).map((l) => (l.label ? `${l.label}: ${l.text}` : `${l.item ? "- " : ""}${l.text}`)).join("\n");
  const content = `DE: ${conv.sender}\nDATA: ${longDate(date)}\nASSUNTO: ${title}\n\n${body}\n`;
  const url = URL.createObjectURL(new Blob([content], { type: "text/plain;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `inbox_${normalizeStr(title).replace(/[^a-z0-9]+/g, "_").slice(0, 60)}.txt`;
  a.click();
  URL.revokeObjectURL(url);
}

// --- Prancheta do analista ------------------------------------------------------------

async function renderOpponentBoard(conv) {
  const token = _token;
  const board = $("inboxBoard");
  try {
    const [pre, engine, tactics, leagueData, teamFile, formation] = await Promise.all([
      import("../match/preMatch.js"),
      import("../match/matchEngine.js"),
      import("../simulation/simTactics.js"),
      Storage.getLeagueData(),
      Storage.getCurrentTeamFile(),
      Storage.getCurrentFormation(),
    ]);
    const fixture = pre.describeFixture(leagueData, teamFile || "meu_time", _coach);
    if (!fixture) throw new Error("sem jogo ativo");
    const opp = await engine.loadOpponentData(fixture.opponentId, leagueData);
    if (token !== _token || !board.isConnected) return;

    const shape = pre.inferFormation(opp.squad);
    const slots = tactics.getTacticalPositions(shape) || [];
    const xi = tactics.smartAssignToSlots(opp.squad || [], shape);
    const starters = squad.filter((p) => p && p.status === "titular" && p.group !== "B").slice(0, 11);
    const mine = tactics.startingElevenFor(starters, formation || "4-3-3", formations).filter(Boolean);
    const avg = (list, side) => (list.length ? list.reduce((s, p) => s + pre.ovrOf(p, side), 0) / list.length : 0);
    const theirs = xi.filter(Boolean);
    const oppAvg = avg(theirs, "opp");
    const myAvg = avg(mine, "user");
    const odds = pre.favoritism(...(fixture.isUserHome ? [myAvg, oppAvg] : [oppAvg, myAvg]));
    const chance = fixture.isUserHome ? odds[0] : odds[1];
    const best = theirs.reduce((a, p) => (!a || pre.ovrOf(p, "opp") > pre.ovrOf(a, "opp") ? p : a), null);
    const position = pre.teamPosition(leagueData, fixture.opponentId);
    const dots = xi
      .map((p, i) => {
        if (!p || !slots[i]) return "";
        // nodeSpot usa meia quadra; aqui o adversário ocupa o campo inteiro.
        const { left, top } = pre.nodeSpot(slots[i], true);
        return `<span style="left:${(left * 1.9).toFixed(1)}%;top:${top.toFixed(1)}%" title="${escapeHtml(`${p.name} · OVR ${pre.ovrOf(p, "opp")}`)}">${escapeHtml(slots[i].pos)}</span>`;
      })
      .join("");
    board.innerHTML = `<div class="ibx-pitch" style="--club:${getTeamKitColors(opp.name).primary}">${dots}</div>
      <div class="ibx-handnote"><b>${escapeHtml(opp.name)}${shape ? ` · ${escapeHtml(shape)}` : ""}</b>
      <span>${fixture.isUserHome ? "Em casa" : "Fora de casa"}${position ? `, eles em ${position}º` : ""}</span>
      <span>OVR médio ${Math.round(oppAvg)} × nosso ${Math.round(myAvg)}</span>
      ${best ? `<span>Cuidado com ${escapeHtml(best.name)} (${pre.ovrOf(best, "opp")})</span>` : ""}
      <span>Nosso favoritismo: ${chance}%</span></div>`;
  } catch (err) {
    console.warn("Inbox: relatório do adversário indisponível", err);
    if (token !== _token || !board?.isConnected) return;
    const { msg } = conv.updates[0];
    board.outerHTML = PAPERS.note(conv, msg, parseBody(msg.longDesc || msg.desc));
  }
}

// --- Barra e menus ---------------------------------------------------------------------

function closeMenus() {
  document.querySelectorAll("#inboxView .ibx-menu.open").forEach((m) => {
    m.classList.remove("open");
    m.previousElementSibling?.setAttribute("aria-expanded", "false");
  });
}

function toggleMenu(e, id) {
  e.stopPropagation();
  const menu = $(id);
  const opening = !menu.classList.contains("open");
  closeMenus();
  menu.classList.toggle("open", opening);
  e.currentTarget.setAttribute("aria-expanded", String(opening));
}

function renderToolbar() {
  $("inboxAreaLabel").textContent = INBOX_AREAS[state.area]?.label || "Todas as áreas";
  const options = [["all", { label: "Todas as áreas", color: "var(--text-dim)" }], ...Object.entries(INBOX_AREAS)];
  const menu = $("inboxAreaMenu");
  menu.innerHTML = options
    .map(([key, a]) => `<button type="button" data-area="${key}" aria-pressed="${key === state.area}"><i style="background:${a.color}"></i>${a.label}</button>`)
    .join("");
  menu.querySelectorAll("button").forEach((b) => (b.onclick = () => applyFilter({ area: b.dataset.area })));
  $("inboxAreaBtn").onclick = (e) => toggleMenu(e, "inboxAreaMenu");
  document.querySelectorAll("#inboxView [data-inbox-view]").forEach((b) => {
    b.setAttribute("aria-pressed", String(b.dataset.inboxView === state.view));
    b.onclick = () => applyFilter({ view: b.dataset.inboxView });
  });
  const search = $("inboxSearchInput");
  if (search.value !== state.query) search.value = state.query;
  search.oninput = () => {
    state.query = search.value;
    renderList();
    drawIcons();
  };
  $("inboxMarkAll").onclick = async () => {
    await markRead(_conversations.filter((c) => !c.archived));
    renderList();
    drawIcons();
  };
  const list = $("inboxSidebarList");
  const openRow = (target) => {
    const row = target.closest?.(".ibx-row");
    if (row) select(row.dataset.key);
  };
  list.onclick = (e) => openRow(e.target);
  list.onkeydown = (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    openRow(e.target);
  };
  if (!_menusBound) {
    _menusBound = true;
    document.addEventListener("click", closeMenus);
    document.addEventListener("keydown", (e) => e.key === "Escape" && closeMenus());
  }
}

async function applyFilter(change) {
  Object.assign(state, change);
  const items = visibleConversations();
  if (!items.some((c) => c.key === state.key)) state.key = null;
  await show();
}

/** Marca como lidas as mensagens das conversas, no mesmo campo do save de sempre. */
async function markRead(conversations) {
  const unread = conversations.filter((c) => c.unread);
  if (!unread.length) return;
  const coach = (await Storage.getCoachInfo()) || {};
  const ids = new Set(coach.readNews || []);
  unread.forEach((c) => {
    c.ids.forEach((id) => ids.add(id));
    c.unread = false;
  });
  coach.readNews = [...ids].slice(-200);
  await Storage.saveCoachInfo(coach);
}

const drawIcons = () => window.lucide?.createIcons();

async function select(key) {
  Object.assign(state, { key, update: 0, choice: null });
  await show();
  [...document.querySelectorAll("#inboxSidebarList .ibx-row")].find((r) => r.dataset.key === key)?.focus({ preventScroll: true });
}

async function show() {
  const token = ++_token;
  const items = visibleConversations();
  if (!items.some((c) => c.key === state.key)) {
    const first = (state.view !== "archive" && items.find((c) => c.pending)) || items[0];
    Object.assign(state, { key: first?.key ?? null, update: 0, choice: null });
  }
  await markRead(items.filter((c) => c.key === state.key));
  if (token !== _token) return;
  renderToolbar();
  renderList();
  renderReader();
  drawIcons();
}

async function refresh() {
  const token = ++_token;
  const conversations = await loadConversations();
  if (token !== _token) return;
  _conversations = conversations;
  await show();
}

/** Abre a tela; `selectedId` é o id de uma mensagem (o Painel manda o da notícia). */
export async function openInbox(selectedId, showArchived, deps) {
  if (!$("inboxSidebarList") || !$("inboxEmailContent")) return;
  _deps = deps;
  Object.assign(state, { view: showArchived ? "archive" : "inbox", area: "all", query: "", key: null, update: 0, choice: null });
  const token = ++_token;
  const conversations = await loadConversations();
  if (token !== _token) return;
  _conversations = conversations;
  const target = selectedId && conversations.find((c) => c.ids.includes(selectedId));
  if (target) {
    state.key = target.key;
    if (target.archived) state.view = "archive";
    state.update = Math.max(0, target.updates.findIndex((u) => u.msg.id === selectedId));
  }
  await show();
}
