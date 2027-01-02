import { squad, setPlayerSquadGroup, saveToLocal } from "../core/appCore.js";
import { Storage } from "../core/appStorage.js";
import { countPrincipal, suggestSwapOut, organizeSquadGroups, PRINCIPAL_MAX } from "../core/squadGroups.js";
import { openSaleTalk } from "../core/dealDesk.js";
import { getPlayerMonthlyWage, canRenewContract } from "../core/financeEngine.js";
import { autoFillTeam } from "../tactics/pitchTactics.js";
import { showCustomModal } from "./uiModal.js";
import { showToast } from "./uiUtils.js";
import { getMatchNoteColor, getFlag, getFormHTML } from "./uiGraphics.js";
import { renderPosPill, renderOvrBadge, formatOvr } from "./cardComponents.js";
import {
  VIEWS, LINES, lineOf, columnsOf, columnOf, sortPlayers, strongest, energyOf, monthsLeft, monthAfter,
  renewalText, recentNotes, cleanSheets, seasonYellows, appearances,
} from "./squadColumns.js";
import { openMenu } from "../player/playerEditor.js";
import { normalizeStr, formatMoney, getPlayerMarketValue, escapeHtml, getEffectiveOvr } from "../core/appUtils.js";
import { formatNationalityPt } from "../core/i18nPtBr.js";

export let isTableView = false;
// Padrão (rodada 2, C4): por posição, GOL primeiro e CA por último, e depois OVR.
let sort = { key: "pos", desc: false };
let view = "geral";
let line = ""; // filtro GOL/DEF/MEI/ATA; vazio mostra todos
let tableGroupTab = "principal";
let menuId = null;
// O que a tela precisa da carreira; chega logo depois do primeiro desenho.
let career = { date: "", talks: [] };

const $ = (id) => document.getElementById(id);
const nf = (x) => x.toFixed(1).replace(".", ",");
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const inTab = () => squad.filter((p) => p && (tableGroupTab === "B" ? p.group === "B" : p.group !== "B"));
const talkOf = (p) => career.talks.find((t) => t.playerId === p.id);

export function setTableGroupTab(val) {
  tableGroupTab = val === "B" ? "B" : "principal";
  line = "";
  menuId = null;
}

/** Outra carreira: filtro, visão e ordem voltam ao padrão. */
export function resetSquadTable() {
  setTableGroupTab("principal");
  view = "geral";
  sort = { key: "pos", desc: false };
  career = { date: "", talks: [] };
}

async function loadCareer() {
  const coach = await Storage.getCoachInfo();
  const talks = squad.filter(Boolean).map((p) => openSaleTalk(coach, p.id)).filter(Boolean);
  const next = { date: String(coach?.currentDate || ""), talks };
  if (JSON.stringify(next) === JSON.stringify(career)) return;
  career = next;
  if (isTableView) renderTable();
}

async function handleGroupToggle(p) {
  menuId = null;
  const row = document.querySelector(`#rosterTableBody tr[data-id="${p.id}"]`);
  const neighbor = (row?.nextElementSibling || row?.previousElementSibling)?.dataset.id;
  let result;
  if (p.group === "B") {
    if (countPrincipal(squad) >= PRINCIPAL_MAX) {
      const suggested = suggestSwapOut(squad, p);
      if (!suggested) {
        showCustomModal(
          "Principal cheio e nenhuma troca disponível no momento.",
          "alert",
          "btn-warning",
        );
        return;
      }
      const proceed = await showCustomModal(
        `O Principal está cheio (${PRINCIPAL_MAX}). Subir <strong>${escapeHtml(p.name)}</strong> significa descer <strong>${escapeHtml(suggested.name)}</strong> (${escapeHtml(suggested.aptitude?.[0] || "")}, OVR ${formatOvr(getEffectiveOvr(suggested))}) para o Time B. Confirmar?`,
        "confirm",
        "btn-warning",
      );
      if (!proceed) return;
      setPlayerSquadGroup(p.id, "principal", suggested.id);
    } else {
      setPlayerSquadGroup(p.id, "principal");
    }
  } else {
    result = setPlayerSquadGroup(p.id, "B");
  }
  renderTable();
  // Quem mudou de grupo saiu da lista: o foco segue na linha vizinha.
  if (neighbor) document.querySelector(`#rosterTableBody tr[data-id="${neighbor}"]`)?.focus({ preventScroll: true });
  if (result?.replacement) showToast(`${escapeHtml(result.replacement.name)} entra nos titulares no lugar de ${escapeHtml(p.name)}.`, "info");
}

export function setTableView(val) {
  isTableView = val;
}

export function renderHighlights() {
  const container = document.getElementById("squadHighlights");
  if (!container) return;
  container.innerHTML = "";

  const statsConfig = [
    { key: "vel", fallback: "pac", label: "Mais Rápido (VEL)" },
    { goals: true, label: "Artilheiro (GOLS)" },
    { key: "pas", fallback: "pas", label: "Garçom (PAS)" },
    { key: "dri", fallback: "dri", label: "Liso (DRI)" },
    { key: "def", fallback: "def", label: "Xerife (DEF)" },
    { key: "fis", fallback: "phy", label: "Trator (FÍS)" },
    { key: "sta", fallback: "stm", label: "Motor (FÔL)" },
  ];

  const validSquad = squad.filter(Boolean);
  statsConfig.forEach((stat) => {
    if (stat.goals) {
      container.appendChild(topScorerCard(stat.label, validSquad));
      return;
    }
    let topPlayer = null;
    let maxVal = -1;

    validSquad.forEach((p) => {
      const val = p.stats
        ? (p.stats[stat.key] ?? p.stats[stat.fallback] ?? 50)
        : 50;
      if (val > maxVal) {
        maxVal = val;
        topPlayer = p;
      }
    });

    if (topPlayer) container.appendChild(highlightCard(stat.label, topPlayer, maxVal));
  });
}

/** Card de destaque; sem jogador, mostra "—" e não abre nada. */
function highlightCard(label, player, value) {
  const card = document.createElement("div");
  card.className = "highlight-card";
  card.innerHTML = `
        <span class="highlight-card-title">${label}</span>
        <strong class="highlight-card-name">${player ? escapeHtml(player.name) : "—"}</strong>
        <span class="highlight-card-val">${player ? value : "—"}</span>
      `;
  if (!player) {
    card.style.cursor = "default";
    return card;
  }
  card.setAttribute("tabindex", "0");
  card.setAttribute("role", "button");
  card.setAttribute("aria-label", `${label}: ${player.name} (${value})`);
  card.onclick = () => openMenu(player.id);
  card.onkeydown = (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openMenu(player.id);
    }
  };
  return card;
}

/** Artilheiro da temporada no elenco principal; empate fica com quem jogou menos. */
function topScorerCard(label, players) {
  const goals = (p) => Number(p.goals) || 0;
  const [top] = players
    .filter((p) => p.group !== "B" && goals(p) > 0)
    .sort((a, b) => goals(b) - goals(a) || (a.matchesPlayed || 0) - (b.matchesPlayed || 0));
  return highlightCard(label, top || null, top ? goals(top) : null);
}

// ---------------------------------------------------------------- Células
const count = (n) => `<span class="${n ? "" : "sq-0"}">${n}</span>`;
const CROSS = '<svg class="sq-cross" viewBox="0 0 12 12" aria-hidden="true"><path d="M4.5 1h3v3.5H11v3H7.5V11h-3V7.5H1v-3h3.5z" fill="currentColor"/></svg>';
const LOCK = '<svg class="sq-lock" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/></svg>';
const MARKET = { none: "Intocável", transfer: "À venda", loan: "Empréstimo" };
const marketOf = (p) => (MARKET[p.transferStatus] ? p.transferStatus : "none");
const isBooked = (p) => Number(p.yellowCards) === 2;

function situation(p) {
  if (p.matchStatus === "red") return `<i class="sq-card red"></i>Suspenso · ${plural(Number(p.suspensionGames) || 1, "jogo", "jogos")}`;
  if (p.matchStatus === "injury") return `<span class="sq-or">${CROSS}Lesionado · ${plural(Number(p.injuryGames) || 1, "jogo", "jogos")}</span>`;
  if (p.group === "B") return '<span class="sq-mu">Disponível</span>';
  return `${p.status === "titular" ? '<span class="sq-gr">Titular</span>' : '<span class="sq-mu">Reserva</span>'}${isBooked(p) ? '<span class="sq-ye"><i class="sq-card"></i>pendurado</span>' : ""}`;
}

function nameCell(p) {
  const nation = formatNationalityPt(p.nationality || "");
  const talk = talkOf(p);
  return `<div class="sq-nm"><span class="sq-flag" title="${escapeHtml(nation)}">${getFlag(p.nationality)}</span><strong title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</strong>${
    p.captain ? '<span class="pc-captain" title="Capitão">C</span>' : ""}${
    talk ? `<span class="sq-talk" title="Negociação aberta com o ${escapeHtml(talk.club)}">Negociação</span>` : ""}</div>`;
}

const CELLS = {
  pos: (p) => renderPosPill(p.aptitude?.[0] || "--"),
  name: nameCell,
  age: (p) => p.age || "—",
  rating: (p) => renderOvrBadge(getEffectiveOvr(p), 1),
  fitness: (p) => {
    const energy = energyOf(p);
    return `<div class="sq-en ${energy >= 85 ? "ok" : energy >= 70 ? "mid" : "low"}"><span><i style="width:${energy}%"></i></span><b>${energy}%</b>${getFormHTML(p.form)}</div>`;
  },
  strong: (p) => `<div class="sq-st">${strongest(p).map((a) => `<span>${escapeHtml(a.label)} <b>${a.val}</b></span>`).join("")}</div>`,
  situation: (p) => `<div class="sq-si">${situation(p)}</div>`,
  marketValue: (p) => `<b>${formatMoney(getPlayerMarketValue(p))}</b>`,
  wage: (p) => `<b>${formatMoney(getPlayerMonthlyWage(p))}</b> <small>/mês</small>`,
  until: (p) => (!career.date ? "—" : p.loan?.until ? monthAfter(String(p.loan.until), 0) : monthAfter(career.date, monthsLeft(p))),
  left: (p) => (p.loan ? "—" : `<b class="${monthsLeft(p) <= 6 ? "sq-ye" : ""}">${plural(monthsLeft(p), "mês", "meses")}</b>`),
  renewal: (p) => (p.loan ? "—" : `<span class="${canRenewContract(p) ? "sq-gr" : "sq-mu"}">${renewalText(p, career.date)}</span>`),
  market: (p) => (p.loan ? '<span class="sq-mu">Emprestado a você</span>' : `<span class="sq-mk ${marketOf(p)}">${MARKET[marketOf(p)]}${talkOf(p)?.answered ? LOCK : ""}</span>`),
  starts: (p) => appearanceCell(p, "starts"),
  bench: (p) => appearanceCell(p, "bench"),
  goals: (p) => count(p.goals || 0),
  assists: (p) => count(p.assists || 0),
  cleanSheets: (p) => cleanSheets(p) ?? "",
  avgRating: (p) => (p.avgRating ? `<b style="color:${getMatchNoteColor(p.avgRating)}">${nf(p.avgRating)}</b>` : "—"),
  recent: (p) => {
    const notes = recentNotes(p);
    return `<div class="sq-nt">${Array.from({ length: 5 }, (_, i) => notes[i - 5 + notes.length]).map((n) =>
      (n === undefined ? "<i>–</i>" : `<i class="on" style="background:${getMatchNoteColor(n)}">${nf(n)}</i>`)).join("")}</div>`;
  },
  yellows: (p) => `<span class="${isBooked(p) ? "sq-ye" : ""}"${isBooked(p) ? ' title="Pendurado"' : ""}>${count(seasonYellows(p))}</span>`,
  group: (p) => {
    const up = p.group === "B";
    return `<button type="button" class="group-toggle-btn btn-secondary" data-group="${p.id}" title="${up ? "Subir para o Principal" : "Descer para o Time B"}"><span aria-hidden="true">${up ? "▲" : "▼"}</span> ${up ? "Subir" : "Descer"}</button>`;
  },
  menu: (p) => `<button type="button" class="sq-dot${menuId === p.id ? " on" : ""}" data-menu="${p.id}" aria-label="Ações de ${escapeHtml(p.name)}" aria-haspopup="true" aria-expanded="${menuId === p.id}">⋯</button>`,
};

function appearanceCell(p, key) {
  const games = appearances(p);
  if (games) return count(games[key]);
  return `<span class="sq-0" title="${plural(p.matchesPlayed, "jogo", "jogos")} na temporada, parte antes de o jogo separar titular e reserva">—</span>`;
}

// ---------------------------------------------------------------- Desenho
function drawBar(tab) {
  const principalTab = $("squadGroupPrincipalTab");
  if (principalTab) {
    principalTab.innerHTML = `Principal <b>${countPrincipal(squad)}/${PRINCIPAL_MAX}</b>`;
    principalTab.className = tableGroupTab === "principal" ? "on" : "";
    principalTab.setAttribute?.("aria-pressed", String(tableGroupTab === "principal"));
  }
  const bTab = $("squadGroupBTab");
  if (bTab) {
    bTab.innerHTML = `Time B <b>${squad.filter((p) => p && p.group === "B").length}</b>`;
    bTab.className = tableGroupTab === "B" ? "on" : "";
    bTab.setAttribute?.("aria-pressed", String(tableGroupTab === "B"));
  }
  const lines = $("squadLines");
  if (lines) {
    lines.innerHTML = [["", "Todos"], ...LINES].map(([key, label]) =>
      `<button type="button" data-line="${key}" class="${line === key ? "on" : ""}" aria-pressed="${line === key}">${label} <b>${key ? tab.filter((p) => lineOf(p) === key).length : tab.length}</b></button>`).join("");
  }
  const views = $("squadViews");
  if (views) {
    views.innerHTML = Object.entries(VIEWS).map(([key, [label]]) =>
      `<button type="button" data-view="${key}" class="${view === key ? "on" : ""}" aria-pressed="${view === key}">${label}</button>`).join("");
  }
}

function drawHead() {
  const head = $("rosterTableHead");
  if (!head) return;
  head.innerHTML = `<tr>${columnsOf(view).map(([key, label, width, align, value]) => {
    const size = width ? ` style="width:${width}px"` : "";
    if (!value) return `<th${size} class="${align}"><span class="sq-hide">${key === "menu" ? "Ações" : "Grupo"}</span></th>`;
    const on = sort.key === key;
    return `<th${size} class="sortable ${align}${on ? (sort.desc ? " desc" : " asc") : ""}" data-sort="${key}" tabindex="0" aria-sort="${on ? (sort.desc ? "descending" : "ascending") : "none"}">${label}<span class="sort-icon"></span></th>`;
  }).join("")}</tr>`;
}

function drawFoot(players, total) {
  const foot = $("squadFoot");
  if (!foot) return;
  const sum = (read) => players.reduce((s, p) => s + read(p), 0);
  const item = (label, value) => `<span>${label} <b>${value}</b></span>`;
  const items = [`<span><b>${players.length}</b> ${players.length === total ? "" : `de ${total} `}${total === 1 ? "jogador" : "jogadores"}</span>`];
  if (players.length && view === "geral") {
    items.push(
      item("OVR médio", nf(sum(getEffectiveOvr) / players.length)),
      item("Idade média", nf(sum((p) => p.age || 0) / players.length)),
      item("Valor somado", formatMoney(sum(getPlayerMarketValue))),
    );
  } else if (players.length && view === "contrato") {
    const year = career.date.slice(0, 4);
    const own = players.filter((p) => !p.loan);
    items.push(item("Folha", `${formatMoney(sum(getPlayerMonthlyWage))} /mês`));
    if (year) items.push(item(`Terminam em ${year}`, own.filter((p) => monthAfter(career.date, monthsLeft(p)).endsWith(year)).length));
    items.push(item("Renovação aberta", own.filter(canRenewContract).length));
  } else if (players.length) {
    const rated = players.filter((p) => p.avgRating);
    items.push(item("Gols", sum((p) => p.goals || 0)), item("Assistências", sum((p) => p.assists || 0)));
    if (rated.length) items.push(item("Nota média", nf(rated.reduce((s, p) => s + p.avgRating, 0) / rated.length)));
  }
  foot.innerHTML = `${items.join("")}<span class="k"><kbd>↑</kbd> <kbd>↓</kbd> escolhe · <kbd>Enter</kbd> abre a ficha</span>`;
}

function menuHtml(p) {
  const up = p.group === "B";
  const swap = up && countPrincipal(squad) >= PRINCIPAL_MAX ? suggestSwapOut(squad, p) : null;
  const detail = up
    ? swap ? `Principal cheio: ${escapeHtml(swap.name)} desce` : "Entra nos relacionados"
    : p.status === "titular" ? "Sai dos titulares; entra um reserva" : "Deixa de ser relacionado";
  const talk = talkOf(p);
  const locked = Boolean(p.loan || talk?.answered);
  const why = p.loan ? "Emprestado a você: não pode ser negociado." : `Volta quando a negociação com o ${escapeHtml(talk?.club)} terminar.`;
  return `<div class="mh">${escapeHtml(p.name)}</div>
    <button type="button" data-act="sheet"><b>Abrir ficha</b><small>Atributos, temporada e contrato</small></button>
    <button type="button" data-act="group"><b>${up ? "Subir para o Principal" : "Descer para o Time B"}</b><small>${detail}</small></button>
    <div class="mh">No mercado</div>
    <div class="sq-seg" role="group" aria-label="No mercado">${Object.entries(MARKET).map(([key, label]) =>
      `<button type="button" data-market="${key}" class="${marketOf(p) === key ? "on" : ""}" aria-pressed="${marketOf(p) === key}"${locked ? " disabled" : ""}>${label}</button>`).join("")}</div>${
    locked ? `<div class="sq-why">${LOCK}<span>${why}</span></div>` : ""}`;
}

function drawMenu() {
  const menu = $("squadMenu");
  if (!menu) return;
  const p = menuId === null ? null : squad.find((x) => x?.id === menuId);
  const row = p && document.querySelector(`#rosterTableBody tr[data-id="${p.id}"]`);
  menu.hidden = !row;
  if (!row) {
    menuId = null;
    return;
  }
  menu.innerHTML = menuHtml(p);
  // Abre embaixo da linha; sem espaço, em cima.
  const body = $("squadBody");
  const top = body.offsetTop + row.offsetTop - body.scrollTop;
  const below = top + row.offsetHeight;
  const fits = below + menu.offsetHeight <= body.offsetTop + body.offsetHeight;
  menu.style.top = `${fits ? below : Math.max(4, top - menu.offsetHeight)}px`;
}

/** A lista de agora, com aba, busca, filtro e ordem: as setas da Ficha seguem ela. */
export function visiblePlayers() {
  const term = normalizeStr($("tableSearchInput")?.value);
  const found = inTab().filter((p) => normalizeStr(p.name).includes(term) && (!line || lineOf(p) === line));
  return sortPlayers(found, view, sort.key, sort.desc);
}

export function renderTable() {
  const tbody = $("rosterTableBody");
  if (!tbody) return;
  loadCareer().catch(() => {});
  const active = document.activeElement?.closest?.("#rosterTableBody tr");
  const kind = active && ["group", "menu"].find((k) => document.activeElement.dataset?.[k]);
  const tab = inTab();
  renderHighlights();
  drawBar(tab);
  drawHead();

  const players = visiblePlayers();
  const columns = columnsOf(view);
  tbody.innerHTML = "";
  drawFoot(players, tab.length);
  if (!players.length) {
    tbody.innerHTML = `<tr><td colspan="${columns.length}" class="sq-empty">Nenhum jogador encontrado com esses filtros.</td></tr>`;
  }
  players.forEach((p) => {
    const tr = document.createElement("tr");
    tr.className = "is-clickable";
    tr.dataset.id = p.id;
    tr.setAttribute("tabindex", "0");
    tr.setAttribute("aria-label", `${p.name}, ${p.aptitude?.[0] || "--"}, OVR ${formatOvr(getEffectiveOvr(p))}`);
    tr.innerHTML = columns.map(([key, , , align]) => `<td class="${align} sq-c-${key}">${CELLS[key](p)}</td>`).join("");
    tbody.appendChild(tr);
  });
  if (active) {
    const row = document.querySelector(`#rosterTableBody tr[data-id="${active.dataset.id}"]`);
    (kind ? row?.querySelector(`[data-${kind}]`) : row)?.focus({ preventScroll: true });
  }
  drawMenu();
}

// ---------------------------------------------------------------- Eventos
function closeMenu(refocus = false) {
  if (menuId === null) return;
  const id = menuId;
  menuId = null;
  drawMenu();
  const dot = document.querySelector(`#rosterTableBody [data-menu="${id}"]`);
  dot?.classList.remove("on");
  dot?.setAttribute("aria-expanded", "false");
  if (refocus) dot?.focus({ preventScroll: true });
}

async function onMenuClick(e) {
  const button = e.target.closest("button");
  const p = squad.find((x) => x?.id === menuId);
  if (!button || !p) return;
  if (button.dataset.market) {
    // Repetir a escolha atual não pode trocar o preço pedido no Mercado.
    if (button.dataset.market === marketOf(p)) return;
    const { setListing } = await import("../core/transferMarket.js");
    await setListing(p.id, button.dataset.market, getPlayerMarketValue(p));
    renderTable();
    document.querySelector(`#squadMenu [data-market="${button.dataset.market}"]`)?.focus();
    return;
  }
  closeMenu(true);
  if (button.dataset.act === "sheet") openMenu(p.id);
  else handleGroupToggle(p);
}

function sortBy(key) {
  sort = { key, desc: sort.key === key ? !sort.desc : Boolean(columnOf(view, key)[5]) };
  renderTable();
  document.querySelector(`#rosterTableHead [data-sort="${key}"]`)?.focus({ preventScroll: true });
}

function onTableClick(e) {
  const at = (sel) => e.target.closest(sel);
  const head = at("[data-sort]");
  if (head) return sortBy(head.dataset.sort);
  const row = at("tr[data-id]");
  const p = row && squad.find((x) => String(x?.id) === row.dataset.id);
  if (!p) return undefined;
  // A célula inteira vale como botão: errar o alvo não abre a ficha.
  if (at(".sq-c-group")) return handleGroupToggle(p);
  if (at(".sq-c-menu")) {
    if (menuId === p.id) return closeMenu(true);
    menuId = p.id;
    renderTable();
    return document.querySelector("#squadMenu button")?.focus({ preventScroll: true });
  }
  return openMenu(p.id);
}

function onTableKey(e) {
  if (e.target.closest("button")) return;
  const enter = e.key === "Enter" || e.key === " ";
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (enter && e.target.closest("[data-sort], tr[data-id]")) {
    e.preventDefault();
    onTableClick(e);
  } else if (step) {
    const rows = [...document.querySelectorAll("#rosterTableBody tr[data-id]")];
    if (!rows.length) return;
    e.preventDefault();
    const at = rows.indexOf(e.target.closest("tr[data-id]"));
    const next = rows[at < 0 ? (step > 0 ? 0 : rows.length - 1) : (at + step + rows.length) % rows.length];
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: "nearest" });
  }
}

let _tableEventsInitialized = false;
export function initTableEvents() {
  if (_tableEventsInitialized) return;
  _tableEventsInitialized = true;
  $("tableSearchInput")?.addEventListener("input", () => {
    menuId = null;
    renderTable();
  });
  const choose = (id, key, apply) => $(id)?.addEventListener("click", (e) => {
    const button = e.target.closest(`[data-${key}]`);
    if (!button) return;
    menuId = null;
    apply(button.dataset[key]);
    renderTable();
    document.querySelector(`#${id} [data-${key}="${button.dataset[key]}"]`)?.focus();
  });
  choose("squadLines", "line", (key) => { line = key; });
  choose("squadViews", "view", (key) => {
    view = key;
    if (!columnOf(view, sort.key)) sort = { key: "pos", desc: false };
  });
  $("squadGroupPrincipalTab")?.addEventListener("click", () => {
    setTableGroupTab("principal");
    renderTable();
  });
  $("squadGroupBTab")?.addEventListener("click", () => {
    setTableGroupTab("B");
    renderTable();
  });
  $("organizeSquadBtn")?.addEventListener("click", () => {
    menuId = null;
    organizeSquadGroups(squad);
    autoFillTeam();
    saveToLocal();
    renderTable();
  });
  $("squadMenu")?.addEventListener("click", onMenuClick);
  $("squadBody")?.addEventListener("click", onTableClick);
  $("squadBody")?.addEventListener("keydown", onTableKey);
  $("squadBody")?.addEventListener("scroll", () => closeMenu());
  document.addEventListener?.("click", (e) => {
    if (!e.target.closest?.("#squadMenu, .sq-c-menu, #customModal")) closeMenu();
  });
  document.addEventListener?.("keydown", (e) => {
    if (e.key === "Escape") closeMenu(true);
  });
}
