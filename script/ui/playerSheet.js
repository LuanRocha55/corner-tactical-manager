// Ficha do jogador (maquete de 29/12). A coluna da direita muda conforme a origem: jogador do
// seu elenco, do Mercado ou de uma negociação (nos dois últimos, quem abre manda as caixas).
import { squad, saveToLocal, formatAcademyPotential } from "../core/appCore.js";
import { Storage } from "../core/appStorage.js";
import { openSaleTalk } from "../core/dealDesk.js";
import { primaryPosition } from "../core/squadGroups.js";
import {
  formatMoney, formatGameDateShort, getPlayerMarketValue, escapeHtml, isGoalkeeper, getEffectiveOvr, getFormOvrDelta,
} from "../core/appUtils.js";
import { formatNationalityPt, formatPlayerPlaystylesPt } from "../core/i18nPtBr.js";
import { canRenewContract, getContractRenewalCost, getPlayerMonthlyWage } from "../core/financeEngine.js";
import { SPECIFIC_SKILL_META, formatOvr, getPlayerArchetype, resolvePlayerDetailedSkills } from "./cardComponents.js";
import { getFlag, getFormHTML, getMatchNoteColor, getNoteBand, getRatingColor, uiIcon } from "./uiGraphics.js";
import { backButtonHtml } from "./backNav.js";
import { getBackTarget, getCurrentView, goBackView } from "./views.js";
import { visiblePlayers } from "./uiTableView.js";
import { appearances, cleanSheets, energyOf, monthAfter, monthsLeft, recentNotes, renewalText } from "./squadColumns.js";

const esc = escapeHtml;
const nf = (x) => Number(x).toFixed(1).replace(".", ",");
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const kv = (label, value, cls = "") => `<div class="fj-kv"><span>${label}</span><b class="${cls}">${value}</b></div>`;
const LOCK = '<svg class="sq-lock" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/></svg>';
const chevron = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;

/** Cor da barra: a da nota de desempenho (atributo ÷ 10); azul a partir de 90. */
export const attrColor = (value) => (value >= 90 ? "var(--perf-blue)" : `var(--perf-${getNoteBand(value / 10)})`);

export const GROUPS = [
  ["vel", "VEL", "Velocidade", ["acceleration", "sprintSpeed"]],
  ["fin", "FIN", "Finalização", ["positioning", "finishing", "shotPower", "longShots", "volleys", "penalties"]],
  ["pas", "PAS", "Passe", ["vision", "crossing", "freeKickAccuracy", "shortPassing", "longPassing", "curve"]],
  ["dri", "DRI", "Drible", ["agility", "balance", "reactions", "ballControl", "dribbling", "composure"]],
  ["def", "DEF", "Defesa", ["interceptions", "headingAccuracy", "defAwareness", "standingTackle", "slidingTackle"]],
  ["fis", "FÍS", "Físico", ["jumping", "stamina", "strength", "aggression"]],
];
const GK = [["alc", "Alcance"], ["seg", "Segurança"], ["esp", "Espalmada"], ["ref", "Reflexos"], ["pos", "Posicionamento"], ["vel", "Velocidade"], ["sta", "Fôlego"]];
const EXTRA_LABEL = { volleys: "Voleio", balance: "Equilíbrio", reactions: "Reação" };
const stat = (p, key) => Math.round(Number(p.stats?.[key]) || 50);
const topTwo = (list) => new Set([...list].sort((a, b) => b.value - a.value).slice(0, 2).map((x) => x.key));

/** Os 6 atributos com as habilidades específicas de cada um; `top` marca os dois mais altos. */
export function attributeGroups(p) {
  const { skills } = resolvePlayerDetailedSkills(p);
  const groups = GROUPS.map(([key, short, label, keys]) => ({
    key, short, label, value: stat(p, key),
    skills: keys
      .map((k) => ({ key: k, label: SPECIFIC_SKILL_META[k]?.label || EXTRA_LABEL[k], value: Math.round(Number(skills[k] ?? p.detailedStats?.[k])) }))
      .filter((s) => Number.isFinite(s.value)),
  }));
  const top = topTwo(groups);
  const topSkills = topTwo(groups.flatMap((g) => g.skills));
  groups.forEach((g) => {
    g.top = top.has(g.key);
    g.skills.forEach((s) => { s.top = topSkills.has(s.key); });
  });
  return groups;
}

let sheet = null; // { id } do elenco, ou { player, title, boxes, actions, back, ... } de fora
let menuOpen = false;
let token = 0;

const ownPlayer = () => squad.find((p) => p && p.id === sheet?.id);
const root = () => document.getElementById("playerDetailView");
/** As setas seguem a lista do Elenco, com o filtro e a ordem de agora. */
const browseList = () => (sheet?.id !== undefined && getBackTarget() === "table" ? visiblePlayers() : []);

/** Jogador do seu elenco. */
export async function renderOwnSheet(id) {
  if (sheet?.id !== id) menuOpen = false;
  sheet = { id };
  await draw();
}

/**
 * Jogador de fora do elenco, ou visto pela mesa de negociação.
 * external: { player, club, crest, title, backText, back(), compare, energy, boxes: [{ title, rows, html, note }], actions: [{ label, primary, disabled, run }] }
 */
export async function openExternalSheet(external) {
  sheet = external;
  menuOpen = false;
  window.switchMainView("playerDetail");
  await draw();
}

async function draw() {
  const box = root();
  if (!box || !sheet) return;
  const mine = ++token;
  const coach = sheet.id === undefined ? null : await Storage.getCoachInfo();
  if (mine !== token) return;
  const p = sheet.player || ownPlayer();
  if (!p) return;
  box.innerHTML = `<div class="fj">
    <div class="fj-trail">${trail(p)}</div>
    <div class="fj-main">
      <div class="fj-col">${identity(p)}${condition(p)}</div>
      <div class="fj-col">${attributes(p)}${sheet.compare ? comparison(p) : season(p)}</div>
      <div class="fj-col">${sheet.player ? externalBoxes() : ownBoxes(p, coach)}</div>
    </div>
  </div>`;
  box.onclick = onClick;
  bindOnce();
  window.lucide?.createIcons?.();
}

// ---------------------------------------------------------------- Topo e esquerda

function trail(p) {
  const back = sheet.back
    ? `<button type="button" id="playerDetailBackBtn" class="fj-back btn-back" data-back><i data-lucide="arrow-left" class="btn-back-icon" aria-hidden="true"></i><span class="btn-back-label">${esc(sheet.backText)}</span></button>`
    : backButtonHtml(getBackTarget("dashboard"), { id: "playerDetailBackBtn", className: "fj-back", onclick: "window.goBackView('dashboard')" });
  const list = browseList();
  const at = list.findIndex((x) => x.id === p.id);
  const near = (step) => list[(at + step + list.length) % list.length];
  const nav = at >= 0 && list.length > 1
    ? `<div class="fj-nav"><button type="button" data-nav="${near(-1).id}" aria-label="Jogador anterior: ${esc(near(-1).name)}">${chevron("M15 6l-6 6 6 6")}${esc(near(-1).name)}</button><button type="button" data-nav="${near(1).id}" aria-label="Próximo jogador: ${esc(near(1).name)}">${esc(near(1).name)}${chevron("M9 6l6 6-6 6")}</button></div>`
    : "";
  return `${back}<i class="fj-sep">/</i><h1>${esc(p.name)}<small>${esc(sheet.title || (p.number ? `camisa ${p.number}` : ""))}</small></h1>${nav}`;
}

// Campinho com o ataque para a direita.
const SPOTS = { GOL: [16, 66], ZE: [52, 48], ZD: [52, 84], LE: [66, 18], LD: [66, 114], VOL: [94, 66], MC: [124, 66], ME: [138, 24], MD: [138, 108], MEI: [160, 66], PE: [204, 26], PD: [204, 106], SA: [200, 66], CA: [236, 66] };
function pitch(natural, others) {
  const spots = Object.entries(SPOTS).map(([pos, [x, y]]) => {
    const kind = pos === natural ? "nat" : others.includes(pos) ? "alt" : "";
    return kind
      ? `<circle class="${kind}" cx="${x}" cy="${y}" r="13.5"/><text class="${kind}" x="${x}" y="${y + 3.8}">${pos}</text>`
      : `<circle class="off" cx="${x}" cy="${y}" r="3"/>`;
  }).join("");
  return `<svg class="fj-pitch" viewBox="0 0 264 132" role="img" aria-label="Posição natural ${natural}${others.length ? `; também ${others.join(", ")}` : ""}"><rect class="ln" x="1" y="1" width="262" height="130" rx="8"/><path class="ln" d="M132 1v130M1 34h30v64H1M263 34h-30v64h30"/><circle class="ln" cx="132" cy="66" r="18"/>${spots}</svg>`;
}

const stars = (n) => `<span class="fj-stars" aria-label="${n} de 5">${Array.from({ length: 5 }, (_, i) => uiIcon(i < n ? "star" : "star-outline", 12)).join("")}</span>`;

function identity(p) {
  const ovr = getEffectiveOvr(p);
  const natural = esc(primaryPosition(p));
  const others = (p.aptitude || []).slice(1).map(esc);
  const delta = getFormOvrDelta(Number(p.form) || 0);
  const form = delta
    ? `<span class="fj-form ${delta > 0 ? "up" : "dn"}">${getFormHTML(p.form)}Base ${Math.round(p.baseOvr ?? ovr)} (${delta > 0 ? "+" : "−"}${nf(Math.abs(delta))} pela forma)</span>`
    : "";
  const info = resolvePlayerDetailedSkills(p);
  const style = formatPlayerPlaystylesPt(p, "");
  return `<section class="fj-box grow" id="detailIdentity">
    <div class="fj-id"><span class="fj-ovr" style="background:${getRatingColor(ovr)}">${formatOvr(ovr)}</span>
      <div><b>${esc(p.name)}</b><small>${natural} · ${Number(p.age) || 25} anos · ${getFlag(p.nationality || "Brasil")}${esc(formatNationalityPt(p.nationality || "Brasil"))}</small>
      ${sheet.club ? `<small class="fj-club">${sheet.crest || ""}${esc(sheet.club)}</small>` : ""}${form}</div></div>
    ${pitch(natural, others)}
    <div class="fj-leg"><span><i class="nat"></i>Natural <b>${natural}</b></span><span>${others.length ? `<i class="alt"></i>Também <b>${others.join(", ")}</b>` : "Sem posição secundária"}</span></div>
    <div class="fj-kvs">${kv("Pé", esc(p.foot || "—"))}${kv("Perfil", esc(getPlayerArchetype(p)))}${style ? kv("Estilo", esc(style)) : ""}${
    info.isGK ? "" : kv("Perna ruim", stars(info.weakFoot)) + kv("Fintas", stars(info.skillMoves))}</div>
  </section>`;
}

function condition(p) {
  if (sheet.player && !sheet.energy) {
    return '<section class="fj-box" id="detailCondition"><h3>Condição</h3><p class="fj-hint">Energia e cartões aparecem quando ele estiver no seu elenco.</p></section>';
  }
  const energy = energyOf(p);
  const yellows = Number(p.yellowCards) || 0;
  const situation = p.matchStatus === "injury"
    ? `<span class="dn">Lesionado · ${plural(Number(p.injuryGames) || 1, "jogo", "jogos")}</span>`
    : p.matchStatus === "red"
      ? `<span class="dn">Suspenso · ${plural(Number(p.suspensionGames) || 1, "jogo", "jogos")}</span>`
      : `<span class="up">${p.group === "B" ? "Time B" : p.status === "titular" ? "Titular" : "Reserva"} · disponível</span>`;
  return `<section class="fj-box" id="detailCondition"><h3>Condição</h3>
    <div class="fj-energy ${energy >= 85 ? "ok" : energy >= 70 ? "mid" : "low"}"><div><span>Energia</span><b>${energy}%</b></div><span><i style="width:${energy}%"></i></span></div>
    <div class="fj-kvs">${kv("Situação", situation)}${kv("Amarelos", `${yellows} de 3${yellows === 2 ? " · pendurado" : ""}`, yellows === 2 ? "wa" : "")}</div></section>`;
}

// ---------------------------------------------------------------- Centro

const bar = (value) => `<span class="fj-bar"><i style="width:${value}%;background:${attrColor(value)}"></i></span>`;
const skillRow = (s) => `<div class="fj-sk${s.top ? " hi" : ""}"><span title="${esc(s.label)}">${esc(s.label)}</span>${bar(s.value)}<b>${s.value}</b></div>`;

function attributes(p) {
  if (isGoalkeeper(p)) {
    const list = GK.map(([key, label]) => ({ key, label, value: stat(p, key) }));
    const top = topTwo(list);
    return `<section class="fj-box" id="detailAttributes"><h3>Atributos<em>em verde, os 2 mais altos</em></h3><div class="fj-gk">${list.map((a) => skillRow({ ...a, top: top.has(a.key) })).join("")}</div></section>`;
  }
  return `<section class="fj-box" id="detailAttributes"><h3>Atributos e habilidades específicas<em>em verde, os 2 mais altos de cada</em></h3><div class="fj-attrs">${attributeGroups(p).map((g) =>
    `<div class="fj-gr"><div class="fj-gh${g.top ? " hi" : ""}"><span>${g.short}<small>${g.label}</small></span>${bar(g.value)}<b>${g.value}</b></div>${g.skills.map(skillRow).join("")}</div>`).join("")}</div></section>`;
}

const COMPS = { league: "Liga", cup: "Copa", continental: "Continental", friendly: "Amistosos" };
function season(p) {
  const games = appearances(p);
  const note = (value) => (value ? `<b style="color:${getMatchNoteColor(value)}">${nf(value)}</b>` : "<b>—</b>");
  const tile = (label, value, small = "") => `<div class="fj-tile"><span>${label}</span>${value}${small ? `<small>${small}</small>` : ""}</div>`;
  const split = games ? `${games.starts} titular · ${games.bench} reserva` : "";
  const tiles = [
    tile("Jogos", `<b>${Math.max(Number(p.matchesPlayed) || 0, games ? games.starts + games.bench : 0)}</b>`, split),
    ...(isGoalkeeper(p)
      ? [tile("Sem sofrer gol", `<b>${cleanSheets(p)}</b>`)]
      : [tile("Gols", `<b>${p.goals || 0}</b>`), tile("Assistências", `<b>${p.assists || 0}</b>`), tile("Desarmes", `<b>${p.tackles || 0}</b>`)]),
    tile("Nota média", note(p.avgRating)),
  ];
  const notes = recentNotes(p);
  const comps = Object.entries(p.compStats || {}).filter(([, c]) => Number(c?.matches) || Number(c?.starts));
  const row = ([key, c]) => {
    const [starts, bench] = [Number(c.starts) || 0, Number(c.benchGames) || 0];
    const known = (Number(c.matches) || 0) <= starts + bench;
    return `<tr><td>${esc(COMPS[key] || key)}</td><td>${known ? starts : "—"}</td><td>${known ? bench : "—"}</td><td>${c.goals || 0}</td><td>${c.assists || 0}</td><td>${note(c.matches ? c.sumRatings / c.matches : 0)}</td><td>${c.yellowCards || 0}</td><td>${c.redCards || 0}</td></tr>`;
  };
  return `<section class="fj-box grow" id="detailSeasonStats"><h3>Temporada</h3>
    <div class="fj-tiles">${tiles.join("")}</div>
    <div class="fj-notes" id="detailRecentForm"><span>Últimos 5 jogos</span>${notes.length ? `${notes.map((n) => `<i style="background:${getMatchNoteColor(n)}">${nf(n)}</i>`).join("")}<em>o último à direita</em>` : "<em>Sem jogos nesta temporada</em>"}</div>
    ${comps.length ? `<table id="detailCompStats"><thead><tr><th>Competição</th><th>Titular</th><th>Reserva</th><th>G</th><th>A</th><th>Nota</th><th>CA</th><th>CV</th></tr></thead><tbody>${comps.map(row).join("")}</tbody></table>` : ""}
  </section>`;
}

function comparison(p) {
  const pos = esc(primaryPosition(p));
  const rival = squad.filter((x) => x && x !== p && x.status === "titular" && primaryPosition(x) === primaryPosition(p))
    .sort((a, b) => getEffectiveOvr(b) - getEffectiveOvr(a))[0];
  if (!rival) return `<section class="fj-box grow"><h3>Contra o seu titular</h3><p class="fj-hint">Você não tem um titular com posição natural ${pos}.</p></section>`;
  const keys = isGoalkeeper(p) ? GK.slice(0, 6).map(([key, label]) => [key, label]) : GROUPS.map(([key, short]) => [key, short]);
  const signed = (d) => (d > 0 ? `+${d}` : d < 0 ? `−${-d}` : "=");
  const tone = (d) => (d > 0 ? "up" : d < 0 ? "dn" : "");
  const gap = Math.round(getEffectiveOvr(p)) - Math.round(getEffectiveOvr(rival));
  return `<section class="fj-box grow" id="detailComparison"><h3>Contra o seu ${pos} titular<em>${esc(rival.name)} · ${formatOvr(getEffectiveOvr(rival))}</em></h3>
    <div class="fj-leg"><span><i class="me"></i>${esc(p.name)}</span><span><i class="you"></i>${esc(rival.name)}</span></div>
    <div class="fj-cmp">${keys.map(([key, label]) => {
    const [a, b] = [stat(p, key), stat(rival, key)];
    return `<div><span>${label}</span><span class="fj-bar"><i style="width:${a}%;background:${attrColor(a)}"></i><u style="left:${b}%"></u></span><b>${a}</b><em>${b}</em><b class="${tone(a - b)}">${signed(a - b)}</b></div>`;
  }).join("")}</div>
    <div class="fj-sum"><span>No geral</span><b class="${tone(gap)}">${gap ? `${signed(gap)} de OVR` : "mesmo OVR"}</b></div></section>`;
}

// ---------------------------------------------------------------- Direita

const MARKET = {
  none: ["Intocável", "Não recebe propostas."],
  transfer: ["À venda", "Com a janela aberta, recebe propostas de compra."],
  loan: ["Empréstimo", "Com a janela aberta, recebe propostas de empréstimo."],
};

function ownBoxes(p, coach) {
  const date = String(coach?.currentDate || "");
  const talk = openSaleTalk(coach, p.id);
  const locked = Boolean(talk?.answered);
  const market = MARKET[p.transferStatus] ? p.transferStatus : "none";
  const potential = formatAcademyPotential(p);
  const why = locked ? `<div class="sq-why">${LOCK}<span>Listar, vender rápido e rescindir voltam quando a negociação com o ${esc(talk.club)} terminar.</span></div>` : "";
  const contract = p.loan
    ? kv("Emprestado até", formatGameDateShort(p.loan.until))
    : kv("Contrato até", `${date ? monthAfter(date, monthsLeft(p)) : "—"}<em>· ${plural(monthsLeft(p), "mês", "meses")}</em>`, monthsLeft(p) <= 6 ? "wa" : "")
      + kv("Renovação", canRenewContract(p) ? "aberta" : renewalText(p, date), canRenewContract(p) ? "up" : "mu");
  const captain = squad.find((x) => x?.captain);
  const cap = p.captain
    ? `<b>${esc(p.name)}</b> é o capitão do time`
    : `Hoje: <b>${captain ? esc(captain.name) : "ninguém"}</b>`;
  return `<section class="fj-box" id="detailContract"><h3>Contrato</h3>
      <div class="fj-kvs">${kv("Valor de mercado", formatMoney(getPlayerMarketValue(p)), "big")}${kv("Salário", `${formatMoney(getPlayerMonthlyWage(p))}<em>/mês</em>`)}${contract}${
    potential ? kv("Potencial estimado (base)", potential) : ""}${p.retiresAfterSeason ? kv("Aposentadoria", "fim da temporada", "wa") : ""}</div>
      ${!p.loan && canRenewContract(p) ? `<button type="button" id="detailRenewBtn" class="fj-btn out" data-act="renew">Propor renovação · luvas ${formatMoney(getContractRenewalCost(p))}</button>` : ""}</section>
    <section class="fj-box" id="detailMarket"><h3>No mercado</h3>${
    p.loan ? `<p class="fj-hint">Emprestado pelo ${esc(p.loan.from)}: não pode ser negociado.</p>` : `
      <div class="sq-seg" role="group" aria-label="No mercado">${Object.entries(MARKET).map(([key, [label]]) =>
      `<button type="button" data-market="${key}" class="${key === market ? "on" : ""}" aria-pressed="${key === market}"${locked ? " disabled" : ""}>${label}</button>`).join("")}</div>
      ${why || `<p class="fj-hint">${MARKET[market][1]}</p>`}`}</section>
    <section class="fj-box grow" id="detailManage"><h3>Capitão</h3>
      <div class="fj-cap"><span class="pc-captain" aria-hidden="true">C</span><span>${cap}</span>${
    p.captain ? "" : `<button type="button" id="detailSetCaptainBtn" class="fj-btn out" data-act="captain"${p.status === "titular" ? "" : ' disabled title="Escale como titular para ser capitão"'}>Tornar capitão</button>`}</div>
      ${p.loan ? "" : `<div class="fj-act"><p class="fj-hint">Venda rápida e rescisão ficam no menu.</p><button type="button" class="fj-more${menuOpen ? " on" : ""}" data-act="more" aria-label="Mais ações" aria-haspopup="true" aria-expanded="${menuOpen}">⋯</button>
        <div class="fj-menu"${menuOpen ? "" : " hidden"}>
          <button type="button" id="detailSellBtn" data-act="sell"${locked ? " disabled" : ""}><b>Venda rápida</b><small>Recebe ${formatMoney(Math.round(getPlayerMarketValue(p) * 0.8))} agora (80% do valor)</small></button>
          <button type="button" id="detailReleaseBtn" class="rd" data-act="release"${locked ? " disabled" : ""}><b>Rescindir contrato</b><small>Mostra as saídas e o custo de cada uma</small></button>
          ${why}</div></div>`}</section>`;
}

function externalBoxes() {
  const boxes = sheet.boxes || [];
  return boxes.map((b, i) => `<section class="fj-box${i === boxes.length - 1 ? " grow" : ""}"><h3>${esc(b.title)}</h3>
    <div class="fj-kvs">${b.rows.map(([label, value, cls]) => kv(esc(label), value, cls)).join("")}</div>${b.html ? `<div class="fj-text">${b.html}</div>` : ""}${b.note ? `<p class="fj-hint">${b.note}</p>` : ""}${
    i === boxes.length - 1 ? `<div class="fj-act">${(sheet.actions || []).map((a, k) => `<button type="button" class="fj-btn ${a.primary ? "pri" : "out"}" data-run="${k}"${a.disabled ? " disabled" : ""}>${esc(a.label)}</button>`).join("")}</div>` : ""}</section>`).join("");
}

// ---------------------------------------------------------------- Eventos

const focus = (selector) => root()?.querySelector?.(selector)?.focus({ preventScroll: true });

async function onClick(e) {
  const button = e.target.closest("button");
  if (!button || button.disabled) return;
  const { nav, market, act, run } = button.dataset;
  if ("back" in button.dataset) return sheet.back();
  if (run !== undefined) return sheet.actions[Number(run)].run();
  if (nav !== undefined) return browse(nav, button.nextElementSibling ? "first" : "last");
  const p = ownPlayer();
  if (!p) return;
  if (market) {
    // Repetir a escolha atual não pode trocar o preço pedido no Mercado.
    if (market === (p.transferStatus || "none")) return;
    const { setListing } = await import("../core/transferMarket.js");
    await setListing(p.id, market, getPlayerMarketValue(p));
    await draw();
    return focus(`[data-market="${market}"]`);
  }
  if (act === "more") {
    menuOpen = !menuOpen;
    await draw();
    return focus(menuOpen ? ".fj-menu button:not(:disabled)" : ".fj-more");
  }
  if (act === "captain") {
    squad.forEach((x) => { if (x) x.captain = x.id === p.id; });
    saveToLocal();
    return draw();
  }
  if (!act) return;
  menuOpen = false;
  const editor = await import("../player/playerEditor.js");
  if (act === "renew") return editor.renewPlayerContract(p.id);
  await draw();
  return act === "sell" ? editor.sellPlayer(p.id) : editor.releasePlayer(p.id);
}

async function browse(id, side) {
  const next = squad.find((p) => p && String(p.id) === String(id));
  if (!next) return;
  await renderOwnSheet(next.id);
  focus(side === "first" ? "[data-nav]" : "[data-nav]:last-child");
}

let bound = false;
function bindOnce() {
  if (bound || !document.addEventListener) return;
  bound = true;
  document.addEventListener("click", (e) => {
    if (!menuOpen || e.target.closest?.(".fj-act")) return;
    menuOpen = false;
    root()?.querySelector(".fj-menu")?.setAttribute("hidden", "");
    root()?.querySelector(".fj-more")?.classList.remove("on");
    root()?.querySelector(".fj-more")?.setAttribute("aria-expanded", "false");
  });
  document.addEventListener("keydown", (e) => {
    if (getCurrentView() !== "playerDetail" || document.querySelector("#customModal.show, dialog[open]") || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "Escape") {
      e.preventDefault();
      if (menuOpen) {
        menuOpen = false;
        draw().then(() => focus(".fj-more"));
      } else if (sheet?.back) sheet.back();
      else goBackView("dashboard");
      return;
    }
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step || e.target.closest?.("input, select, textarea, .fj-menu, .sq-seg")) return;
    const list = browseList();
    const at = list.findIndex((p) => p.id === sheet?.id);
    if (at < 0 || list.length < 2) return;
    e.preventDefault();
    renderOwnSheet(list[(at + step + list.length) % list.length].id);
  });
}
