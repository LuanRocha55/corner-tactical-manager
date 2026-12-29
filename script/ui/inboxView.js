// Tela do Inbox: lista de conversas à esquerda, leitura à direita. O papel de
// cada remetente (dossiê, ficha, súmula...) fica em inboxPapers.js.
import { squad, formations } from "../core/appCore.js";
import { Storage } from "../core/appStorage.js";
import { escapeHtml, formatMoney, normalizeStr, parseGameDate, transferWindowCloseDate } from "../core/appUtils.js";
import { canChooseEvent, eventDeadline, findEvent, recoverOfferDates, resolveEventChoice } from "../core/careerEvents.js";
import { ensureFinanceFields } from "../core/financeEngine.js";
import { positionLine } from "../core/squadGroups.js";
import { getNationByCode, nationWithPreposition } from "../international/nationsData.js";
import { buildUserSeasonSchedule } from "../league/leagueCore.js";
import { contractMessageState, mountContractMessage } from "./contractsView.js";
import { clinicRows, contractOpen, dueHtml, longDate, lucideIcon, paperHtml, shortDate, sideHtml } from "./inboxPapers.js";
import { INBOX_AREAS, buildConversations, closingSheet, countUnread, headline, parseBody, plainText, plural, refusedOffers } from "./inboxThreads.js";
import { getTeamKitColors } from "./uiGraphics.js";
import { showToast } from "./uiUtils.js";

const ACTION_LABELS = { league: "Ver tabela", teamStats: "Ver estatísticas", finance: "Ver Finanças", transfer: "Ir ao Mercado", international: "Ir para Seleções", table: "Ver elenco" };

const state = { view: "inbox", area: "all", query: "", key: null, update: 0, choice: null };
let _token = 0;
let _deps = null;
let _conversations = [];
let _coach = {};
let _ctx = {};
let _menusBound = false;

const $ = (id) => document.getElementById(id);
/** Decisão ligada à conversa: agenda atual ou, em temporada passada, o histórico. */
function eventOf(conv) {
  const origin = conv.updates.at(-1);
  const eventId = conv.updates[0].msg._eventId;
  const catalog = findEvent(eventId);
  if (!catalog) return null;
  const events = _coach.events || {};
  const offered = eventDeadline({ offeredOn: origin.date });
  const entry =
    (events.seasonAgenda || []).find((e) => e.id === eventId && e.messageId === conv.key) ||
    (events.history || []).filter((h) => h.id === eventId && h.at >= origin.date).map((h) => ({ ...h, resolved: true }))[0];
  const check = entry && !entry.resolved ? canChooseEvent(_coach, eventId) : { ok: false, reason: "nao-encontrado" };
  return { catalog, entry, open: check.ok, reason: check.reason, deadline: entry?.offeredOn ? eventDeadline(entry) : offered };
}

/** Completa a conversa com o que só o estado atual da carreira sabe. */
function enrich(conv) {
  const { msg, date } = conv.updates[0];
  if (conv.style === "dossier") {
    conv.proposal = (_coach.proposals || []).find((p) => `prop-${p.id}` === msg.id) || null;
    if (conv.proposal) {
      const p = conv.proposal;
      conv.title = `${p.from} oferece ${formatMoney(p.value)} por ${p.playerName}`;
      conv.preview = p.type === "Compra" ? "Compra definitiva, à vista" : "Empréstimo";
      conv.role = `Diretor de futebol · dossiê: ${p.from}`;
      conv.pending = true;
      conv.deadline = p.deadline;
      if (p.deadline) conv.due = `até ${shortDate(p.deadline)}`;
      conv.refused = refusedOffers(_coach, p.from);
    }
  } else if (msg._isEventChoice) {
    conv.event = eventOf(conv);
    if (conv.event) {
      conv.title = conv.event.catalog.title;
      conv.pending = conv.event.open;
      if (conv.pending) conv.due = `até ${shortDate(conv.event.deadline)}`;
    }
  } else if (msg._contract) {
    conv.contract = contractMessageState(_coach, msg);
    conv.pending = Boolean(conv.contract?.pending);
    if (conv.pending) conv.due = `até ${shortDate(conv.contract.deadline)}`;
  } else if (conv.key === "medico") {
    const count = (kind) => clinicRows(_ctx).filter((r) => r.kind === kind || (kind === "tired" && r.tired)).length;
    const tired = count("tired");
    // Lesão e cansaço no mesmo dia: a lesão é a notícia.
    const injury = conv.updates.find((u) => u.date === date && /^dm-injury-/.test(u.msg.id));
    if (injury) Object.assign(conv, headline(injury.msg, date));
    if (injury && tired) conv.preview = `E ${plural(tired, "titular", "titulares")} abaixo de 70% de energia`;
  } else if (conv.key === "financeiro" && /^finance-monthly-/.test(msg.id)) {
    const sheet = closingSheet(_coach.transactions, date)?.current;
    if (sheet) {
      conv.title = conv.title.replace(/ em .*/, ` em ${sheet.result < 0 ? "−" : "+"}${formatMoney(Math.abs(sheet.result))}`);
      conv.preview = sheet.sponsor + sheet.wages >= 0 ? "Patrocínio e TV pagaram a folha com sobra" : "A folha passou a receita de patrocínio e TV";
    }
  } else if (conv.key === "janela") {
    const close = transferWindowCloseDate(_coach.currentDate, _coach.calendarType || "eu");
    const days = close ? Math.round((parseGameDate(close) - parseGameDate(_coach.currentDate)) / 86400000) : 0;
    conv.closes = close;
    conv.title = close ? `Janela aberta até ${shortDate(close)}` : "Janela de transferências fechada";
    conv.preview = !close ? "O mercado reabre na próxima janela" : days > 7 ? "Este aviso se atualiza quando faltar 1 semana" : days ? `Falta${days > 1 ? "m" : ""} ${plural(days, "dia", "dias")} para fechar` : "Fecha hoje";
  } else if (conv.style === "board") {
    const opponent = conv.title.split(": ").slice(1).join(": ");
    if (opponent) {
      conv.title = conv.run ? `${opponent}: o que esperar ${date === _coach.currentDate ? "hoje" : "no jogo"}` : `${opponent}: relatório do jogo`;
    }
  } else if (conv.nation) {
    const nation = getNationByCode(conv.nation);
    if (nation) {
      const of = nationWithPreposition(nation.name);
      conv.sender = `Federação ${of}`;
      conv.role = `Seleção ${of}`;
      if (/^nat-accept-/.test(msg.id)) {
        conv.title = `Você é o novo técnico ${of}`;
        conv.preview = `O cargo vale junto com o do ${_coach.teamName || "clube"}`;
      } else if (/^nat-resign-/.test(msg.id)) conv.title = `Você deixou a seleção ${of}`;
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
  recoverOfferDates(_coach, saved);
  const [leagueData, teamFile, reportIds] = await Promise.all([Storage.getLeagueData(), Storage.getCurrentTeamFile(), Storage.getPostMatchReportIds()]);
  _ctx = {
    coach: _coach,
    schedule: leagueData ? buildUserSeasonSchedule(leagueData, teamFile || "meu_time", _coach) : [],
    reportIds: new Set(reportIds),
  };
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
  });
  for (const conv of conversations) {
    conv.run = live.get(conv.updates[0].msg.id) || null;
    enrich(conv);
  }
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
    <span class="ibx-row-icon" style="color:${c.tint || INBOX_AREAS[c.area].color}">${lucideIcon(c.icon)}</span>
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

// --- Leitura ----------------------------------------------------------------------

async function confirmChoice(conv) {
  const index = state.choice;
  const coach = ensureFinanceFields(await Storage.getCoachInfo()) || {};
  const eventId = conv.updates[0].msg._eventId;
  if (index === null || !canChooseEvent(coach, eventId).ok) {
    showToast("Este evento não pode mais ser escolhido.", "warning");
    return refresh();
  }
  recoverOfferDates(coach, await Storage.getInbox());
  const result = resolveEventChoice(coach, eventId, index, coach.currentDate);
  if (result && !result.already) {
    await Storage.saveCoachInfo(coach);
    await Storage.saveSquad(squad);
    showToast(`Decisão aplicada: ${result.choice.label}`, "success");
  }
  state.choice = null;
  return refresh();
}

const primary = (label, id = "inboxActionBtn") => `<button type="button" class="ibx-btn primary" id="${id}">${escapeHtml(label)}</button>`;
const ghost = (label, attrs) => `<button type="button" class="ibx-btn ghost" ${attrs}>${escapeHtml(label)}</button>`;

function actionsHtml(conv, msg) {
  if (contractOpen(conv, { update: state.update })) return "";
  if (conv.proposal) return primary("Negociar") + ghost("Recusar", 'id="inboxRejectBtn"');
  if (_ctx.reportIds.has(msg.id)) return primary("Ver pós-jogo", "inboxPostMatchBtn") + ghost(ACTION_LABELS[msg.actionView] || "Ver mais", 'id="inboxActionBtn"');
  // Jogo já disputado não tem ação; decisão usa o bloco de escolha.
  const needsRun = msg.actionView === "simulation";
  if (!msg.actionLabel || !msg.actionView || msg.actionView === "inbox" || (needsRun && !conv.run)) return "";
  if (conv.style === "clinical") return `<button type="button" class="ibx-btn primary" data-view="pitch">Ajustar Prancheta</button>${ghost("Ver elenco", 'data-view="table"')}`;
  const label = msg.actionLabel.charAt(0) + msg.actionLabel.slice(1).toLowerCase().replace("data fifa", "Data FIFA");
  return primary(conv.style === "board" ? "Abrir pré-jogo" : ACTION_LABELS[msg.actionView] || label);
}

function renderReader() {
  const reader = $("inboxEmailContent");
  const conv = _conversations.find((c) => c.key === state.key);
  if (!conv) {
    reader.innerHTML = `<div class="ibx-empty">Selecione uma mensagem para ler.</div>`;
    return;
  }
  const { msg, date } = conv.updates[state.update] || conv.updates[0];
  const title = state.update ? headline(msg, date).title : conv.title;
  const ctx = { ..._ctx, update: state.update, choice: state.choice };
  const side = sideHtml(conv, ctx);
  reader.innerHTML = `
    <div class="ibx-head">
      <span class="ibx-avatar" style="color:${conv.tint || INBOX_AREAS[conv.area].color}">${lucideIcon(conv.icon)}</span>
      <div class="ibx-who"><b>${escapeHtml(conv.sender)}</b><span>${escapeHtml(conv.role)} · ${longDate(date)}</span></div>
      <div class="ibx-tools">
        <button type="button" id="inboxArchiveBtn">${lucideIcon(conv.archived ? "archive-restore" : "archive")}${conv.archived ? "Restaurar" : "Arquivar"}</button>
        <div class="ibx-menu-wrap"><button type="button" id="inboxMoreBtn" aria-label="Mais opções" aria-haspopup="true" aria-expanded="false">${lucideIcon("more-horizontal")}</button>
        <div class="ibx-menu" id="inboxMoreMenu"><button type="button" id="inboxDownloadBtn">Salvar como .txt</button></div></div>
      </div>
    </div>
    <h2>${escapeHtml(title)}</h2>
    ${dueHtml(conv, ctx)}
    <div class="ibx-content${side ? "" : " single"}">
      <div class="ibx-body">${paperHtml(conv, msg, parseBody(msg.longDesc || msg.desc), ctx)}<div class="ibx-actions">${actionsHtml(conv, msg)}</div></div>
      ${side ? `<aside class="ibx-side">${side}</aside>` : ""}
    </div>`;
  bindReader(conv, msg, date, title);
}

function bindReader(conv, msg, date, title) {
  const reader = $("inboxEmailContent");
  const on = (id, handler) => {
    const el = $(id);
    if (el) el.onclick = handler;
  };
  const contract = $("inboxContract");
  if (contract) mountContractMessage(contract, _coach, msg, refresh);
  on("inboxArchiveBtn", () => toggleArchive(conv));
  on("inboxMoreBtn", (e) => toggleMenu(e, "inboxMoreMenu"));
  on("inboxDownloadBtn", () => downloadText(conv, msg, date, title));
  on("inboxActionBtn", () => {
    if (conv.run) conv.run();
    else window.switchMainView(msg.actionView, { dealId: msg.dealId });
  });
  reader.querySelectorAll("[data-view]").forEach((b) => (b.onclick = () => window.switchMainView(b.dataset.view)));
  on("inboxPostMatchBtn", async () => {
    const [report, { openSavedPostMatch }] = await Promise.all([Storage.getPostMatchReport(msg.id), import("../match/matchPostGame.js")]);
    if (report) openSavedPostMatch(report, () => window.switchMainView("inbox", { selectedId: msg.id }));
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

async function loadBoard(conv) {
  if (conv.boardLoading) return;
  conv.boardLoading = true;
  try {
    conv.board = await opponentReport();
    const { position, ovr } = conv.board;
    conv.preview = [position && `${position}º`, `OVR médio ${ovr}`].filter(Boolean).join(", ");
  } catch (err) {
    console.warn("Inbox: relatório do adversário indisponível", err);
    conv.boardFailed = true;
  }
  if (!_conversations.includes(conv) || !$("inboxSidebarList")?.isConnected) return;
  renderList();
  if (state.key === conv.key) renderReader();
  drawIcons();
}

/** Até duas novidades do adversário: ex-jogador seu, reforço que já é titular ou titular que saiu. */
function opponentNews(changes, dots, level) {
  if (!changes) return [];
  const plays = (name) => dots.find((d) => d.name === name);
  return [
    ...changes.formerlyYours.filter(plays).map((name) => `${name}, seu ex-jogador, é titular`),
    ...changes.arrived.filter((d) => plays(d.name) && !changes.formerlyYours.includes(d.name))
      .sort((a, b) => plays(b.name).ovr - plays(a.name).ovr)
      .map((d) => `Reforço: ${d.name} (${plays(d.name).pos}, ${plays(d.name).ovr}), ex-${d.from}`),
    ...changes.left.filter((d) => d.ovr >= level).map((d) => `Perdeu ${d.name} (${d.ovr}) para o ${d.to}`),
  ].slice(0, 2);
}

/** Escalação provável e força do adversário do jogo da vez. */
async function opponentReport() {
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
  const { recentChanges } = await import("../core/clubRosters.js");
  const news = await recentChanges(fixture.opponentId).catch(() => null);
  const shape = pre.inferFormation(opp.squad);
  const slots = tactics.getTacticalPositions(shape) || [];
  const xi = tactics.smartAssignToSlots(opp.squad || [], shape);
  const starters = squad.filter((p) => p && p.status === "titular" && p.group !== "B").slice(0, 11);
  const mine = tactics.startingElevenFor(starters, formation || "4-3-3", formations).filter(Boolean);
  const avg = (values) => (values.length ? values.reduce((s, v) => s + v, 0) / values.length : 0);
  const dots = xi.flatMap((p, i) => {
    if (!p || !slots[i]) return [];
    // nodeSpot usa meia quadra; aqui o adversário ocupa o campo quase inteiro.
    const { left, top } = pre.nodeSpot(slots[i], true);
    return [{ name: p.name, pos: slots[i].pos, number: String(p.number || i + 1), ovr: pre.ovrOf(p, "opp"), x: Math.round(left * 4.3), y: Math.round(12 + top * 1.52) }];
  });
  if (!dots.length) throw new Error("adversário sem escalação");
  const sectors = [["DEF", "DEF"], ["MEI", "MID"], ["ATA", "ATT"]].flatMap(([key, line]) => {
    const group = dots.filter((d) => positionLine(d.pos) === line);
    return group.length ? [{ key, ovr: Math.round(avg(group.map((d) => d.ovr))), x: Math.round(avg(group.map((d) => d.x))) }] : [];
  });
  const oppAvg = avg(dots.map((d) => d.ovr));
  const myAvg = avg(mine.map((p) => pre.ovrOf(p, "user")));
  const odds = pre.favoritism(...(fixture.isUserHome ? [myAvg, oppAvg] : [oppAvg, myAvg]));
  const rows = (leagueData.divisions || [leagueData]).flatMap((d) => d.table || []);
  return {
    name: opp.name,
    shape: shape || "",
    color: getTeamKitColors(opp.name).primary,
    dots,
    sectors,
    ovr: Math.round(oppAvg),
    myOvr: Math.round(myAvg),
    position: pre.teamPosition(leagueData, fixture.opponentId),
    points: Number(rows.find((t) => t.id === fixture.opponentId)?.pts) || 0,
    best: dots.reduce((a, d) => (d.ovr > a.ovr ? d : a)).name,
    chance: fixture.isUserHome ? odds[0] : odds[1],
    news: opponentNews(news, dots, Math.round(oppAvg)),
  };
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
  // O resumo do adversário na lista vem do mesmo relatório da prancheta.
  const nextMatch = _conversations.find((c) => c.style === "board" && c.run);
  if (nextMatch && !nextMatch.board && !nextMatch.boardFailed) loadBoard(nextMatch);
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
