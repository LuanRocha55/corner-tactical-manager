// Tela de Mercado (maquete de 17/12): orçamento, filtros, quatro abas, ficha do
// jogador e negociação. As regras ficam em core/transferEngine.js e o que mexe no
// save em core/transferMarket.js; aqui só se desenha e se leem os campos.
import { squad } from "../core/appCore.js";
import { escapeHtml, getPlayerMarketValue, isTransferWindowOpen, normalizeStr, parseGameDate } from "../core/appUtils.js";
import { BUY_FORMS, formOf } from "../core/dealDesk.js";
import { getPlayerMonthlyWage } from "../core/financeEngine.js";
import { getLeagueDisplayName } from "../core/leagueCatalog.js";
import { loadFullPlayer, loadMarketPlayers, loadWorldTransfers, squadLimitReason } from "../core/marketData.js";
import { rostersKey } from "../core/clubRosters.js";
import { primaryPosition } from "../core/squadGroups.js";
import {
  INTEREST_LABELS,
  POSITION_GROUPS,
  POSITION_GROUP_LABELS,
  TALK_FORMS,
  TALK_ROUNDS,
  arrivalDate,
  askPriceOf,
  buildListing,
  canLoan,
  daysBetween,
  dealCost,
  legacyTalk,
  marketBudget,
  offerToClub,
  offerToPlayer,
  playerDemand,
  positionGroup,
  saleInterest,
  starterLevels,
  talkBlockedUntil,
  weakestPositions,
  windowCloseDate,
} from "../core/transferEngine.js";
import {
  completeSigning,
  getMarketCoach,
  recallLoan,
  saveTalk,
  setListing,
  toggleWatch,
  useBuyOption,
} from "../core/transferMarket.js";
import { loadBadgesLazy } from "./teams.js";
import { showCustomModal } from "./uiModal.js";
import { getMatchNoteColor, getOvrBand, getTeamLogoHTML } from "./uiGraphics.js";

const PAGE = 60;
const TALK_LOCK = "Você já respondeu a uma proposta por este jogador. Termine a negociação antes.";
const MO = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const STATUS = {
  sale: ["sv", "À venda"],
  loan: ["se", "Empréstimo"],
  pre: ["sf", "Pré-contrato"],
  none: ["sn", "Não listado"],
  free: ["sf", "Sem clube"],
};
const SIGNAL = { aceito: ["ql", "aceito"], perto: ["pt", "perto"], longe: ["lg", "longe"], ofensa: ["lg", "muito longe"], nao: ["lg", "recusado"] };
const esc = escapeHtml;

/* ---------- textos ---------- */
const eu = (v) => {
  const n = Math.round(Number(v) || 0);
  const a = Math.abs(n);
  const s = n < 0 ? "−" : "";
  if (a >= 999_500) return `${s}€ ${(a / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: a < 1e8 ? 1 : 0, maximumFractionDigits: a < 1e7 ? 2 : 1 })} mi`;
  if (a >= 1000) return `${s}€ ${Math.round(a / 1000)} mil`;
  return `${s}€ ${a}`;
};
const day = (iso) => {
  const d = parseGameDate(iso);
  return `${d.getDate()} ${MO[d.getMonth()]}`;
};
const monYear = (idx) => `${MO[idx % 12]}/${String(Math.floor(idx / 12)).slice(2)}`;
const plural = (n, one, many) => `${n.toLocaleString("pt-BR")} ${n === 1 ? one : many}`;
/** "22,5" ou "22,5 mi" vira 22.500.000; "900 mil" vira 900.000. unit: 1e6 ou 1e3 para número sem unidade. */
export function parseMoney(text, unit = 1e6) {
  const t = String(text || "").toLowerCase().replace(/€|\s/g, "");
  if (!t) return 0;
  const n = parseFloat(t.replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", "."));
  if (!Number.isFinite(n)) return 0;
  if (/mil$/.test(t)) return Math.round(n * 1e3);
  if (/mi|m$/.test(t)) return Math.round(n * 1e6);
  return Math.round(n >= 10_000 ? n : n * unit);
}

/* ---------- peças ---------- */
const crest = (name, league, size = 26) => `<span class="mk-cr" title="${esc(name || "")}">${getTeamLogoHTML(name, league, size)}</span>`;
const pos = (p) => `<span class="mk-pos">${esc(p)}</span>`;
const ovrTag = (v) => `<span class="mk-ovr ${getOvrBand(v)}">${v}</span>`;
const bars = (n, cls = "") => `<span class="mk-int ${cls}" aria-hidden="true">${[1, 2, 3].map((k) => `<i class="${k <= n ? "on" : ""}"></i>`).join("")}</span>`;
const kv = (label, value, cls = "") => `<div><span>${label}</span><b class="${cls}">${value}</b></div>`;
const empty = (title, hint) => `<div class="mk-empty" role="status"><b>${title}</b><span>${hint}</span></div>`;
const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.2 1.2-6.5L2.5 9.5l6.6-.9z" fill="currentColor"/></svg>';
const btn = (label, attrs, cls = "") => `<button type="button" class="mk-bt ${cls}" ${attrs}>${label}</button>`;

/* ---------- estado da tela ---------- */
const freshFilters = () => ({
  pos: new Set(),
  name: "",
  league: "",
  club: "",
  ageMin: 16,
  ageMax: 45,
  minOvr: 0,
  maxPrice: 0,
  status: new Set(["sale", "loan", "pre"]),
});
const ui = {
  coach: null,
  tab: "buy",
  filters: null,
  sort: { key: "ovr", dir: -1 },
  shown: PAGE,
  rows: [],
  rowsKey: "",
  levels: {},
  weak: [],
  budget: null,
  worldLeague: false,
  world: null,
  dialog: null,
};
const $ = (sel) => document.querySelector(`#transferView ${sel}`);

/** Volta ao começo quando se troca de carreira. */
export function resetMarketView() {
  Object.assign(ui, { coach: null, tab: "buy", filters: null, rows: [], rowsKey: "", world: null, dialog: null });
}

/** Recarrega save, orçamento e (quando a janela ou o elenco mudam) a lista de jogadores. */
async function refresh() {
  const coach = await getMarketCoach();
  ui.coach = coach;
  ui.budget = marketBudget(coach, squad);
  ui.levels = starterLevels(squad);
  ui.weak = weakestPositions(ui.levels);
  if (!ui.filters) {
    ui.filters = freshFilters();
    ui.filters.pos = new Set(ui.weak.map((w) => w.group));
    ui.filters.maxPrice = Math.max(1e6, Math.ceil((ui.budget.transfer + ui.budget.credit) / 1e6) * 1e6);
  }
  const key = `${await rostersKey()}|${coach.careerSeed}|${coach.teamFile}|${coach.currentDate}|${(coach.signedPlayers || []).length}|${coach.market.preContracts.length}|${(coach.freeAgents || []).length}`;
  if (key === ui.rowsKey) return;
  const gone = new Set([...(coach.signedPlayers || []), ...coach.market.preContracts.map((c) => c.key)]);
  const players = await loadMarketPlayers(coach);
  ui.world = await loadWorldTransfers(coach);
  const rows = [];
  for (const p of players) {
    if (gone.has(p.key)) continue;
    const l = buildListing(p, coach.currentDate);
    rows.push({ p, l, group: positionGroup(p.positions[0]), search: normalizeStr(p.name), price: l.status === "loan" ? l.loanFee : l.status === "pre" ? 0 : l.ask });
  }
  for (const f of coach.freeAgents || []) {
    const s = f.player;
    const ovr = Math.round(Number(s.baseOvr ?? s.ovr ?? s.rating) || 70);
    rows.push({
      free: f.faId,
      p: { key: f.faId, name: s.name, age: Number(s.age) || 25, ovr, positions: [primaryPosition(s)], club: "", clubName: "", league: "", clubOvr: 0, full: s },
      l: { status: "free", value: getPlayerMarketValue(s), ask: 0, loanFee: 0, wage: getPlayerMonthlyWage(s), endMonth: 0, monthsLeft: 0 },
      group: positionGroup(primaryPosition(s)),
      search: normalizeStr(s.name),
      price: 0,
    });
  }
  ui.rows = rows;
  ui.rowsKey = key;
}

const windowOpen = () => isTransferWindowOpen(ui.coach.currentDate, ui.coach.calendarType || "eu");
const gainOf = (r) => (ui.levels[r.group] == null ? r.p.ovr : r.p.ovr - ui.levels[r.group]);

/** Filtra e ordena a lista inteira. Pura em relação ao DOM, para poder medir e testar. */
export function filterRows(rows, f, sort, gain) {
  const term = normalizeStr(f.name);
  // Quem procura por nome ou clube quer achar o jogador mesmo fora da lista de vendas.
  const direct = term.length >= 2 || Boolean(f.club);
  const out = rows.filter(
    (r) =>
      (f.pos.size === 0 || f.pos.has(r.group)) &&
      (f.status.has(r.l.status) || (direct && r.l.status === "none")) &&
      r.p.ovr >= f.minOvr &&
      r.p.age >= f.ageMin &&
      r.p.age <= f.ageMax &&
      (!f.maxPrice || r.price <= f.maxPrice || direct) &&
      (!f.league || r.p.league === f.league) &&
      (!f.club || r.p.club === f.club) &&
      (term.length < 2 || r.search.includes(term)),
  );
  const val = {
    name: (r) => r.search,
    age: (r) => r.p.age,
    ovr: (r) => r.p.ovr,
    gain,
    club: (r) => r.p.clubName,
    end: (r) => r.l.endMonth,
    price: (r) => r.price,
    wage: (r) => r.l.wage,
  }[sort.key];
  return out
    .map((r) => [val(r), r])
    .sort((a, b) => (a[0] < b[0] ? -sort.dir : a[0] > b[0] ? sort.dir : b[1].p.ovr - a[1].p.ovr || (a[1].p.key < b[1].p.key ? -1 : 1)))
    .map((x) => x[1]);
}

/* ---------- topo e filtros ---------- */
function windowNotice() {
  const { coach } = ui;
  const cal = coach.calendarType || "eu";
  const close = windowCloseDate(coach.currentDate, cal);
  if (close) {
    const n = daysBetween(coach.currentDate, close);
    const d = parseGameDate(close);
    return `<div class="wn"><i></i>Janela aberta · fecha em ${d.getDate()} de ${MONTHS[d.getMonth()]}, ${n === 0 ? "hoje" : n === 1 ? "amanhã" : `daqui a ${n} dias`}</div>`;
  }
  const d = parseGameDate(coach.currentDate);
  let when = "";
  for (let i = 1; i < 13; i++) {
    const m = new Date(d.getFullYear(), d.getMonth() + i, 1, 12);
    if (isTransferWindowOpen(`${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, "0")}-01`, cal)) {
      when = ` · abre em 1º de ${MONTHS[m.getMonth()]}`;
      break;
    }
  }
  return `<div class="wn off"><i></i>Janela fechada${when}. Só pré-contrato e jogador sem clube.</div>`;
}

function drawBudget() {
  const b = ui.budget;
  $(".mk-bud").innerHTML =
    kv("Verba para transferências", eu(b.transfer), b.transfer <= 0 ? "over" : "") +
    kv("Espaço na folha", `${eu(b.payrollRoom)}<small>por mês</small>`, b.payrollRoom < 0 ? "over" : "") +
    kv("Vagas no elenco", `${b.slots}<small>de ${b.slotsMax} · depois, time B</small>`) +
    kv("Crédito disponível", `${eu(b.credit)}<small>caixa no vermelho</small>`) +
    windowNotice();
}

function drawFilters() {
  const f = ui.filters;
  const leagues = [...new Set(ui.rows.map((r) => r.p.league).filter(Boolean))]
    .map((l) => [l, getLeagueDisplayName(l)])
    .sort((a, b) => a[1].localeCompare(b[1], "pt-BR"));
  const clubs = f.league
    ? [...new Map(ui.rows.filter((r) => r.p.league === f.league).map((r) => [r.p.club, r.p.clubName]))].sort((a, b) => a[1].localeCompare(b[1], "pt-BR"))
    : [];
  const opt = (v, t, cur) => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(t)}</option>`;
  const chip = (attr, on, label, cls = "") => `<button type="button" class="mk-chip ${cls} ${on ? "on" : ""}" aria-pressed="${on}" ${attr}>${label}</button>`;
  $(".mk-fil").innerHTML = `<h3>FILTROS<button type="button" data-act="clear">Limpar</button></h3>
   <div class="f"><label>Posição</label><div class="chips">${chip('data-pos=""', f.pos.size === 0, "Todas")}${Object.keys(POSITION_GROUPS)
     .map((g) => chip(`data-pos="${g}"`, f.pos.has(g), g))
     .join("")}</div></div>
   <div class="f"><label for="mkName">Nome</label><input id="mkName" type="search" autocomplete="off" placeholder="Buscar jogador…" value="${esc(f.name)}"></div>
   <div class="two">
    <div class="f"><label for="mkLeague">Liga</label><select id="mkLeague">${opt("", "Todas", f.league)}${leagues.map(([v, t]) => opt(v, t, f.league)).join("")}</select></div>
    <div class="f"><label for="mkClub">Clube</label><select id="mkClub" ${f.league ? "" : 'disabled title="Escolha a liga primeiro"'}>${opt("", "Todos", f.club)}${clubs.map(([v, t]) => opt(v, t, f.club)).join("")}</select></div>
   </div>
   <div class="f"><label>Idade</label><div class="mk-rng"><u></u><input id="mkAgeMin" type="range" min="16" max="45" value="${f.ageMin}" aria-label="Idade mínima"><input id="mkAgeMax" type="range" min="16" max="45" value="${f.ageMax}" aria-label="Idade máxima"></div><div class="rv"><span id="mkAgeA"></span><span id="mkAgeB"></span></div></div>
   <div class="two">
    <div class="f"><label for="mkOvr">OVR mínimo</label><input id="mkOvr" type="number" min="0" max="99" placeholder="Qualquer" value="${f.minOvr || ""}"></div>
    <div class="f"><label for="mkMax">Preço máximo</label><input id="mkMax" inputmode="decimal" placeholder="Sem limite" value="${f.maxPrice ? eu(f.maxPrice) : ""}"></div>
   </div>
   <div class="f"><label>Situação</label><div class="chips">${["sale", "loan", "pre", "free", "none"].map((s) => chip(`data-st="${s}"`, f.status.has(s), STATUS[s][1], "st")).join("")}</div></div>`;
  paintAge();
}

function paintAge() {
  const f = ui.filters;
  $("#mkAgeA").textContent = f.ageMin;
  $("#mkAgeB").textContent = f.ageMax === 45 ? "45+" : f.ageMax;
  const u = $(".mk-rng u");
  u.style.left = `${((f.ageMin - 16) / 29) * 100}%`;
  u.style.right = `${((45 - f.ageMax) / 29) * 100}%`;
}

/* ---------- abas ---------- */
const TABS = [["buy", "Comprar"], ["sell", "Minhas vendas"], ["obs", "Observados"], ["mov", "Movimentações"]];

function drawTabs(note = "") {
  const count = { sell: ui.coach.proposals.length, obs: ui.coach.market.watch.length };
  $(".mk-rt").innerHTML =
    TABS.map(
      ([k, n]) =>
        `<button type="button" role="tab" aria-selected="${k === ui.tab}" class="${k === ui.tab ? "on" : ""}" data-tab="${k}">${n}${count[k] ? `<b class="${k === "sell" ? "y" : ""}">${count[k]}</b>` : ""}</button>`,
    ).join("") + `<em>${note}</em>`;
}

function priceCell(r) {
  const { l } = r;
  if (l.status === "free") return `<b>Só luvas</b>`;
  if (l.status === "pre") return `<b>Grátis</b> <span class="mu sm">em ${MO[(l.endMonth + 1) % 12]}</span>`;
  const over = r.price > ui.budget.transfer;
  const b = `<b class="${over ? "over" : ""}" ${over ? 'title="Acima da verba: o caixa pode ficar no vermelho"' : ""}>${eu(r.price)}</b>`;
  if (l.status === "loan") return `${b}<span class="mu sm"> taxa</span>`;
  const d = Math.round((l.ask / l.value - 1) * 100);
  return `${b}<span class="pv ${d > 0 ? "up" : "dn"}" title="Valor de mercado ${eu(l.value)}">${d > 0 ? "+" : ""}${d}%</span>`;
}

function rowHtml(r) {
  const { p, l } = r;
  const g = gainOf(r);
  const watched = ui.coach.market.watch.some((w) => w.key === p.key);
  const club = r.free ? '<span class="mu">Sem clube</span>' : `<span class="cl2">${crest(p.clubName, p.league)}<span>${esc(p.clubName)}</span></span>`;
  return `<tr class="cl" tabindex="0" data-key="${esc(p.key)}"><td><div class="pn">${pos(p.positions[0])}<b>${esc(p.name)}</b></div></td><td class="c mu">${p.age}</td><td class="c">${ovrTag(p.ovr)}</td><td class="c"><span class="gn ${g > 0 ? "" : g < 0 ? "n" : "z"}" title="Sobre o seu titular da posição (${ui.levels[r.group] ?? "nenhum"})">${g > 0 ? `+${g}` : g === 0 ? "=" : g}</span></td><td>${club}</td><td class="mu">${r.free ? "" : monYear(l.endMonth)}</td><td class="r">${priceCell(r)}</td><td class="r mu">${eu(l.wage)}</td><td><span class="tg ${STATUS[l.status][0]}">${STATUS[l.status][1]}</span></td><td class="c">${r.free ? "" : `<button type="button" class="star ${watched ? "on" : ""}" data-star aria-pressed="${watched}" aria-label="Observar ${esc(p.name)}">${STAR}</button>`}</td></tr>`;
}

const HEAD = [["name", "Jogador", ""], ["age", "Idade", "c"], ["ovr", "OVR", "c"], ["gain", "vs titular", "c"], ["club", "Clube", ""], ["end", "Contrato", ""], ["price", "Preço · vs valor", "r"], ["wage", "Salário/mês", "r"]];
const headHtml = () =>
  `<thead><tr>${HEAD.map(([k, t, c]) => `<th class="${c} ${ui.sort.key === k ? `s ${ui.sort.dir > 0 ? "up" : ""}` : ""}" aria-sort="${ui.sort.key === k ? (ui.sort.dir > 0 ? "ascending" : "descending") : "none"}"><button type="button" data-sort="${k}">${t}</button></th>`).join("")}<th>Situação</th><th></th></tr></thead>`;

function tableHtml(rows) {
  const more = rows.length - ui.shown;
  return `<div class="mk-scroll"><table>${headHtml()}<tbody>${rows.slice(0, ui.shown).map(rowHtml).join("")}</tbody></table>${more > 0 ? btn(`Mostrar mais ${Math.min(PAGE, more)} de ${more.toLocaleString("pt-BR")}`, 'data-act="more"', "q wide") : ""}</div>`;
}

let currentRows = [];
function drawBuy() {
  currentRows = filterRows(ui.rows, ui.filters, ui.sort, gainOf);
  drawTabs(plural(currentRows.length, "jogador", "jogadores"));
  const w = ui.weak.map((x) => `<b>${POSITION_GROUP_LABELS[x.group]}</b> (${x.ovr ? `titular com ${x.ovr}` : "ninguém no elenco"})`).join(" e ");
  $(".mk-body").innerHTML = `<div class="hint">Posições mais fracas do seu elenco: ${w}. Preço em laranja passa da verba: dá para comprar, mas o caixa pode ficar no vermelho.</div>${
    currentRows.length ? tableHtml(currentRows) : empty("Nenhum jogador com esses filtros.", "Aumente o preço máximo, diminua o OVR mínimo ou marque outra situação.")
  }`;
}

function drawWatch() {
  const keys = new Set(ui.coach.market.watch.map((w) => w.key));
  currentRows = filterRows(ui.rows.filter((r) => keys.has(r.p.key)), { ...freshFilters(), status: new Set(Object.keys(STATUS)) }, ui.sort, gainOf);
  drawTabs(plural(currentRows.length, "observado", "observados"));
  $(".mk-body").innerHTML = currentRows.length
    ? `<div class="hint">Jogadores que você marcou com a estrela. Um aviso chega na Inbox quando o preço ou a situação mudar.</div>${tableHtml(currentRows)}`
    : empty("Você ainda não observa ninguém.", "Marque a estrela de um jogador na aba Comprar para acompanhar o preço dele.");
}

function drawSell() {
  drawTabs();
  const { coach } = ui;
  const offers = coach.proposals;
  const listed = squad.filter((p) => p && !p.loan && p.transferStatus && p.transferStatus !== "none");
  // As saídas novas ficam na mesa; as de saves anteriores, em coach.market.
  const away = [...coach.market.loansOut, ...(coach.dealDesk?.loans || []).map((l) => ({ ...l, desk: true, games: 0 }))];
  const here = squad.filter((p) => p?.loan);
  const coming = coach.market.preContracts;
  const who = (p) => `<td><div class="pn">${pos(primaryPosition(p))}<b>${esc(p.name)}</b></div></td>`;
  const ovr = (p) => `<td class="c">${ovrTag(Math.round(Number(p.baseOvr ?? p.ovr ?? p.rating) || 70))}</td>`;
  const sec = (title, n, head, rows, extra = "", none = "") =>
    `<div class="sec">${title} <b>${n}</b>${extra}</div>${rows.length ? `<table><thead><tr>${head}</tr></thead><tbody>${rows.join("")}</tbody></table>` : `<div class="hint">${none}</div>`}`;
  const byId = (id) => squad.find((p) => p && p.id === id);
  $(".mk-body").innerHTML = `<div class="mk-scroll">${sec(
    "PROPOSTAS RECEBIDAS",
    offers.length,
    '<th>Jogador</th><th class="c">OVR</th><th>Clube interessado</th><th class="r">Valor</th><th>Forma</th><th>Responder até</th><th></th>',
    offers.map((o) => {
      const p = byId(o.playerId);
      return `<tr>${p ? who(p) + ovr(p) : `<td><b>${esc(o.playerName)}</b></td><td></td>`}<td><span class="cl2">${crest(o.from)}<span>${esc(o.from)}</span></span></td><td class="r"><b>${eu(o.value)}</b></td><td class="mu">${esc(o.type)}</td><td class="dl">${day(o.deadline)}</td><td class="r">${btn("Negociar", `data-prop="${o.id}"`)}</td></tr>`;
    }),
    "",
    windowOpen() ? "Nenhuma proposta agora. Elas chegam depois dos jogos, para quem está na lista." : "As propostas voltam quando a janela abrir.",
  )}${sec(
    "NA LISTA DE VENDAS",
    listed.length,
    '<th>Jogador</th><th class="c">OVR</th><th class="r">Preço pedido</th><th>Forma</th><th>Interesse</th><th class="c">Dias na lista</th><th></th>',
    listed.map((p) => {
      const n = saleInterest(p);
      const loan = p.transferStatus === "loan";
      return `<tr>${who(p)}${ovr(p)}<td class="r"><b>${loan ? "Taxa a combinar" : eu(askPriceOf(p))}</b></td><td class="mu">${loan ? "Empréstimo" : "Venda"}</td><td>${bars(n)} <span class="mu sm">${INTEREST_LABELS[n]}</span></td><td class="c mu">${p.listedAt ? daysBetween(p.listedAt, coach.currentDate) : "–"}</td><td class="r">${btn("Mudar", `data-list="${p.id}"`, "q")} ${btn("Retirar", `data-unlist="${p.id}"`, "q")}</td></tr>`;
    }),
    btn("+ Pôr jogador à venda", 'data-act="list"', "end"),
    "Ninguém na lista. Ponha um jogador à venda para receber propostas.",
  )}${sec(
    "EMPRESTADOS A OUTROS CLUBES",
    away.length,
    '<th>Jogador</th><th class="c">OVR</th><th>Clube</th><th>Até</th><th class="c">Jogos</th><th class="c">Nota média</th><th></th>',
    away.map((l) => {
      const avg = l.games ? l.noteSum / l.games : 0;
      return `<tr>${who(l.player)}${ovr(l.player)}<td><span class="cl2">${crest(l.club)}<span>${esc(l.club)}</span></span></td><td class="mu">${day(l.until)}</td><td class="c mu">${l.games}</td><td class="c">${avg ? `<span class="mk-ovr" style="background:${getMatchNoteColor(avg)};color:#05211a">${avg.toFixed(1).replace(".", ",")}</span>` : "–"}</td><td class="r">${l.desk ? "" : btn("Chamar de volta", `data-recall="${l.player.id}"`, "q")}</td></tr>`;
    }),
    "",
    "Nenhum jogador seu está emprestado.",
  )}${
    here.length
      ? sec(
          "EMPRESTADOS AO SEU CLUBE",
          here.length,
          '<th>Jogador</th><th class="c">OVR</th><th>Clube de origem</th><th>Até</th><th class="r">Opção de compra</th><th></th>',
          here.map(
            (p) =>
              `<tr>${who(p)}${ovr(p)}<td><span class="cl2">${crest(p.loan.from)}<span>${esc(p.loan.from)}</span></span></td><td class="mu">${day(p.loan.until)}</td><td class="r"><b>${p.loan.option ? eu(p.loan.option) : "Sem opção"}</b></td><td class="r">${p.loan.option ? btn("Comprar", `data-option="${p.id}"`) : ""}</td></tr>`,
          ),
        )
      : ""
  }${
    coming.length
      ? sec(
          "PRÉ-CONTRATOS ASSINADOS",
          coming.length,
          '<th>Jogador</th><th class="c">OVR</th><th>Vem do</th><th>Chega em</th><th></th>',
          coming.map((c) => `<tr>${who(c.player)}${ovr(c.player)}<td><span class="cl2">${crest(c.from)}<span>${esc(c.from)}</span></span></td><td class="mu">${day(c.arrives)}</td><td></td></tr>`),
        )
      : ""
  }</div>`;
}

async function drawWorld() {
  drawTabs();
  const { coach } = ui;
  if (!windowOpen()) {
    $(".mk-body").innerHTML = empty("A janela está fechada.", "As negociações dos outros clubes aparecem aqui quando ela abrir.");
    return;
  }
  const mine = coach.market.history
    .filter((h) => daysBetween(h.date, coach.currentDate) <= 62)
    .map((h) => ({ ...h, mine: true }));
  const all = [...mine, ...ui.world].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const league = ui.rows.length ? await myLeague() : "";
  if (ui.tab !== "mov") return;
  const list = ui.worldLeague ? all.filter((t) => t.mine || t.fromLeague === league || t.toLeague === league) : all;
  const val = (t) => (t.value ? eu(t.value) : "Sem custo");
  const route = (t) => `<span class="ar">${crest(t.from, t.fromLeague, 24)}${esc(t.from)} → ${crest(t.to, t.toLeague, 24)}${esc(t.to)}</span>`;
  const top = [...list].sort((a, b) => b.value - a.value).slice(0, 10);
  $(".mk-body").innerHTML = `<div class="hint">Negócios dos outros clubes nesta janela. Quem trocou de time já joga pelo clube novo.</div><div class="mv mk-scroll"><div class="fd"><h4>Últimas da janela<button type="button" class="mk-chip st ${ui.worldLeague ? "on" : ""}" aria-pressed="${ui.worldLeague}" data-act="myleague">Só a minha liga</button></h4>${
    list
      .slice(0, 40)
      .map((t) => `<div class="fi"><b>${esc(t.name)}</b><span class="vv">${val(t)}</span>${route(t)}<span class="ty">${day(t.date)} · ${esc(t.type)}</span></div>`)
      .join("") || '<div class="hint">Nada na sua liga ainda.</div>'
  }</div><div class="fd"><h4>Mais caras da janela</h4>${top.map((t, i) => `<div class="rk"><span class="n">${i + 1}</span><b>${esc(t.name)}</b><span class="vv">${val(t)}</span>${route(t)}</div>`).join("")}</div></div>`;
}

async function myLeague() {
  const { loadMarketClubs } = await import("../core/marketData.js");
  return (await loadMarketClubs(ui.coach)).find((c) => c.file === ui.coach.teamFile)?.league || "";
}

async function drawTab() {
  $(".mk-fil").parentElement.classList.toggle("nofil", ui.tab !== "buy");
  if (ui.tab === "buy") drawBuy();
  else if (ui.tab === "sell") drawSell();
  else if (ui.tab === "obs") drawWatch();
  else await drawWorld();
  loadBadgesLazy();
}

async function redraw() {
  await refresh();
  drawBudget();
  await drawTab();
}

/* ---------- janela por cima ---------- */
let lastFocus = null;
function openDialog(html, cls = "", label = "Negociação") {
  const ov = $(".mk-ov");
  if (!ov.classList.contains("on")) lastFocus = document.activeElement?.dataset?.key || null;
  ov.innerHTML = `<div class="ng ${cls}" role="dialog" aria-modal="true" aria-label="${esc(label)}" tabindex="-1">${html}</div>`;
  ov.classList.add("on");
  ov.firstElementChild.focus({ preventScroll: true });
  loadBadgesLazy();
}
function closeDialog() {
  ui.dialog = null;
  $(".mk-ov").classList.remove("on");
  $(".mk-ov").innerHTML = "";
  if (lastFocus) [...document.querySelectorAll("#transferView tr[data-key]")].find((x) => x.dataset.key === lastFocus)?.focus({ preventScroll: true });
}
const closeX = '<button type="button" class="x" data-act="close" aria-label="Fechar">×</button>';
const dialogHead = (icon, title, sub, right = "") => `<div class="hd">${icon}<div><h2>${title}</h2><small>${sub}</small></div>${right}${closeX}</div>`;

/* ---------- ficha com hexágono ---------- */
/** Seis eixos da maquete a partir dos atributos do jogo. */
export function hexAxes(stats = {}, isGK = false) {
  const v = (k) => Math.round(Number(stats[k]) || 50);
  return isGK
    ? [["ALC", v("alc")], ["SEG", v("seg")], ["ESP", v("esp")], ["REF", v("ref")], ["VEL", v("vel")], ["POS", v("pos")]]
    : [["RIT", v("vel")], ["FIN", v("fin")], ["PAS", v("pas")], ["DRI", v("dri")], ["DEF", v("def")], ["FÍS", v("fis")]];
}
function hexSvg(axes) {
  const pt = (j, f) => {
    const an = (Math.PI / 180) * (-90 + 60 * j);
    return [(90 + Math.cos(an) * 58 * f).toFixed(1), (90 + Math.sin(an) * 58 * f).toFixed(1)];
  };
  const ring = (f) => `<polygon points="${axes.map((_, j) => pt(j, f).join(",")).join(" ")}" fill="none" stroke="#1d2c48"/>`;
  return `<svg viewBox="0 0 180 180" role="img" aria-label="${axes.map(([k, v]) => `${k} ${v}`).join(", ")}">${ring(1)}${ring(0.66)}${ring(0.33)}<polygon points="${axes.map(([, v], j) => pt(j, v / 100).join(",")).join(" ")}" fill="#2ee59d33" stroke="#2ee59d" stroke-width="1.5"/>${axes
    .map(([k, v], j) => {
      const [x, y] = pt(j, 1.25);
      return `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="middle" font-size="10" fill="#8b9ab3" font-weight="700">${k} <tspan fill="#e8eef8">${v}</tspan></text>`;
    })
    .join("")}</svg>`;
}

/** Compra, empréstimo e pré-contrato vão para a mesa de negociação (dealDesk.js). */
function dealActions({ p, l }, canTalk, blocked) {
  const onDesk = (ui.coach.dealDesk?.deals || []).find((d) => d.kind === "buy" && d.key === p.key);
  // Uma conversa por jogador: a que já está na mesa continua, seja qual for a forma.
  if (onDesk) return btn("Continuar negociação", 'data-act="purchase"', "y");
  const talking = legacyTalk(ui.coach.market, p.key) && !blocked;
  const talk = (label, cls) => btn(talking ? "Continuar negociação" : label, `data-act="talk" ${blocked || !canTalk ? "disabled" : ""}`, cls);
  // Conversa de save antigo (inclusive compra já com o jogador) termina na janela antiga.
  if (talking) return talk("", "y");
  if (l.status === "pre") return talk("Propor pré-contrato", "y");
  const buy = (cls) => btn("Fazer proposta", `data-act="purchase" ${canTalk ? "" : "disabled"}`, cls);
  if (!canLoan(l, p)) return buy("y");
  return l.status === "loan" ? buy("q") + talk("Pedir empréstimo", "y") : talk("Pedir empréstimo", "q") + buy("y");
}

async function openCard(row) {
  const { p, l } = row;
  ui.dialog = { kind: "card", row };
  const st = l.status;
  const lv = ui.levels[row.group];
  const g = gainOf(row);
  const over = row.price > ui.budget.transfer;
  const watched = ui.coach.market.watch.some((w) => w.key === p.key);
  const blocked = talkBlockedUntil(ui.coach.market.talks[p.key]);
  const canTalk = windowOpen() || st === "free";
  const price = st === "free" ? "Só luvas" : st === "pre" ? `Grátis em ${MO[(l.endMonth + 1) % 12]}` : st === "loan" ? `${eu(l.loanFee)} de taxa` : eu(l.ask);
  const onDesk = (ui.coach.dealDesk?.deals || []).find((d) => d.kind === "buy" && d.key === p.key);
  const notes = [
    lv == null ? "Você não tem ninguém nessa posição." : `Sobre o seu titular da posição (${lv}): <b>${g > 0 ? `+${g}` : g === 0 ? "igual" : g}</b>.`,
    over ? "Custa mais que a verba: a compra pode deixar o caixa no vermelho." : "",
    st === "pre" ? `O contrato acaba em ${monYear(l.endMonth)}: dá para assinar agora e ele chega sem custo de transferência.` : "",
    st === "none" ? "O clube não pôs o jogador à venda, então pede mais caro." : "",
    onDesk ? `Já há uma negociação de ${BUY_FORMS[formOf(onDesk)].toLowerCase()} na mesa: ela continua nessa forma.` : "",
    blocked ? `A conversa foi encerrada. O clube volta a ouvir em ${day(blocked)}.` : "",
    !canTalk ? `A janela está fechada${st === "pre" ? ": o pré-contrato espera a próxima janela" : ""}. Fora dela, só jogador sem clube.` : "",
  ].filter(Boolean);
  const action = row.free
    ? btn("Contratar sem taxa", `data-free="${esc(row.free)}"`, "y")
    : dealActions(row, canTalk, blocked);
  const html = (body) =>
    `${dialogHead(row.free ? "" : crest(p.clubName, p.league, 44), `${esc(p.name)} · ${esc(p.positions.join("/"))}`, `${p.age} anos · ${row.free ? "Sem clube" : `${esc(p.clubName)} · ${esc(getLeagueDisplayName(p.league))}`} · ${STATUS[st][1]}`, `<span class="mk-ovr big ${getOvrBand(p.ovr)}">${p.ovr}</span>`)}
 <div class="bd"><div class="hex">${body.hex}</div><div class="col"><div class="kv">${row.free ? kv("Contrato", "Livre") : kv("Contrato até", monYear(l.endMonth))}${kv("Valor de mercado", eu(l.value))}${kv("Preço pedido", price, over && st !== "pre" ? "over" : "")}${kv("Salário por mês", eu(l.wage))}</div>
 <div class="aft ${over && st !== "pre" ? "neg" : ""}">${notes.join(" ")}</div>${body.form}</div></div>
 <div class="ac"><span class="nt"></span>${btn("Ver ficha completa", 'data-act="full"', "q")}${row.free ? "" : btn(watched ? "Observando" : "Observar", 'data-act="watch"', "q")}${action}</div>`;
  openDialog(html({ hex: '<span class="mu">Carregando atributos…</span>', form: "" }), "pc", `Ficha de ${p.name}`);
  try {
    row.full ||= row.free ? p.full : await loadFullPlayer(p);
    if (ui.dialog?.row !== row || ui.dialog.kind !== "card") return;
    const f = row.full;
    const notesList = (f.ratingHistory || []).slice(-5).map((r) => (r > 10 ? r / 10 : r));
    const form = notesList.length
      ? `<div class="f"><label>Forma · últimos ${notesList.length} jogos</label><div class="fm">${notesList.map((n) => `<i style="background:${getMatchNoteColor(n)}">${n.toFixed(1).replace(".", ",")}</i>`).join("")}</div></div>`
      : "";
    openDialog(html({ hex: hexSvg(hexAxes(f.stats, row.group === "GOL")), form }), "pc", `Ficha de ${p.name}`);
  } catch (e) {
    console.error("[mercado] ficha:", e?.message);
    const box = $(".mk-ov .hex");
    if (box) box.innerHTML = '<span class="mu">Não foi possível carregar os atributos.</span>';
  }
}

/** Ficha completa (playerSheet.js), com os dados do Mercado na coluna da direita. */
async function openFullSheet(row) {
  const { p, l } = row;
  row.full ||= row.free ? p.full : await loadFullPlayer(p);
  const { openExternalSheet } = await import("./playerSheet.js");
  const back = () => window.switchMainView("transfer", { card: row });
  const onDesk = (ui.coach.dealDesk?.deals || []).some((d) => d.kind === "buy" && d.key === p.key);
  const direct = !row.free && l.status !== "pre" && l.status !== "loan" && windowOpen() && !talkBlockedUntil(ui.coach.market.talks[p.key]) && !legacyTalk(ui.coach.market, p.key);
  const free = row.free;
  await openExternalSheet({
    player: { ...row.full, aptitude: p.positions, age: p.age },
    club: free ? "Sem clube" : `${p.clubName} · ${getLeagueDisplayName(p.league)}`,
    title: free ? "Sem clube" : p.clubName,
    backText: "Voltar ao Mercado",
    back,
    compare: true,
    boxes: [
      { title: free ? "Sem clube" : `No ${p.clubName}`, rows: [
        ["Valor de mercado", eu(l.value), "big"],
        ["Preço pedido", l.status === "free" ? "Só luvas" : l.status === "pre" ? "Sem taxa" : l.status === "loan" ? `${eu(l.loanFee)} de taxa` : eu(l.ask)],
        ["Salário", `${eu(l.wage)}<em>/mês</em>`],
        ["Contrato até", free ? "Livre" : monYear(l.endMonth)],
        ["Situação", STATUS[l.status][1]],
      ] },
      { title: "Sua mesa", rows: [["Verba para contratar", eu(ui.budget.transfer)], ["Folha livre", `${eu(Math.max(0, ui.budget.payrollRoom))}<em>/mês</em>`, ui.budget.payrollRoom < 0 ? "wa" : ""]],
        note: free ? "" : "Depois do acerto entre os clubes, vem o contrato com o jogador." },
    ],
    actions: [direct || onDesk
      ? { label: onDesk ? "Continuar negociação" : "Fazer proposta", primary: true, run: () => guarded(() => openPurchase(row)) }
      : { label: "Ver opções no Mercado", primary: true, run: back }],
  });
}

/* ---------- negociação ---------- */
const steps = (step, two) =>
  `<div class="stp"><span class="${step === 1 ? "on" : two ? "" : "off"}"><b>1</b>Entre clubes</span><span class="${step === 2 ? "on" : two ? "" : "off"}"><b>2</b>Com o jogador${two ? "" : " · só na compra"}</span></div>`;
const patience = (who, n, round) =>
  `<div class="pac">Paciência ${who} <span class="pb" role="img" aria-label="${n} de 3">${[1, 2, 3].map((k) => `<i class="${k <= n ? "on" : ""}"></i>`).join("")}</span><em>Rodada ${Math.min(round, TALK_ROUNDS)} de ${TALK_ROUNDS}</em></div>`;
const line = (me, who, text, signal) => {
  const s = SIGNAL[signal];
  return `<div class="hl ${me ? "me" : ""}"><span class="w">${who}</span><span>${text}${s ? `<span class="sig ${s[0]}">${s[1]}</span>` : ""}</span></div>`;
};
const optionsHtml = (list, cur) => list.map(([v, t]) => `<option value="${v}" ${String(v) === String(cur) ? "selected" : ""}>${t}</option>`).join("");

/**
 * Rodadas, prazo e contrato ficam na mesa de negociação (dealDesk.js), em qualquer forma:
 * "cash" (compra definitiva), "loan"/"loanOption" (empréstimo) ou "pre" (pré-contrato).
 */
async function openPurchase(row, form = "cash") {
  const { p, l } = row;
  const { openNegotiation } = await import("./negotiationView.js");
  try {
    row.full ||= await loadFullPlayer(p);
  } catch (e) {
    console.error("[mercado] negociação:", e?.message);
    const box = $(".mk-ov .aft");
    if (box) box.textContent = "Não foi possível carregar os dados do jogador. Tente de novo.";
    return;
  }
  const listing = { loanFee: l.loanFee, optionValue: l.optionValue, wage: l.wage, endMonth: l.endMonth, ovr: p.ovr, clubOvr: p.clubOvr, avgOvr: ui.myAvg() };
  await openNegotiation(null, null, true, { ...row.full, clubFile: p.club, marketAsk: l.ask, marketStatus: l.status }, { form, listing });
}
async function openDeal(propId) {
  const prop = ui.coach.proposals.find((x) => x.id === propId);
  const { openNegotiation } = await import("./negotiationView.js");
  if (prop) await openNegotiation(prop.playerId, prop.id);
}

/**
 * Empréstimo de chegada e pré-contrato abrem a mesa, como a compra. A janela pequena
 * só segue para a conversa que um save antigo deixou em andamento em market.talks.
 */
function openTalk(row) {
  const { p, l } = row;
  const saved = legacyTalk(ui.coach.market, p.key);
  if (!saved) return openPurchase(row, l.status === "pre" ? "pre" : "loan");
  ui.dialog = { kind: "talk", row, talk: structuredClone(saved) };
  drawTalk();
}

function drawTalk(message = "") {
  const { row, talk } = ui.dialog;
  const { p, l } = row;
  const avg = ui.myAvg();
  const demand = playerDemand(talk, l, p, { avgOvr: avg });
  const pre = talk.form === "pre";
  const loanTalk = talk.form === "loan" || talk.form === "loanOption";
  const log = talk.log
    .map((x) => {
      const me = x.who === "me";
      const who = me ? "Você" : x.who === "club" ? "Clube" : "Jogador";
      if (x.text) return line(me, who, esc(x.text));
      if (x.stage === "club") return line(me, who, `${me ? "oferece" : "pede"} <b>${eu(x.value)}</b> · ${TALK_FORMS[x.form].toLowerCase()}${x.installments === 2 ? ", 2 parcelas" : ""}`, x.signal);
      return line(me, who, `${me ? "oferece" : "pede"} <b>${eu(x.wage)}</b> por mês${loanTalk ? "" : ` · ${x.months} meses`}`, x.signal);
    })
    .join("");
  let form = "";
  let actions = "";
  if (talk.stage === "club") {
    const forms = [["loan", "Empréstimo"], ["loanOption", "Empréstimo com opção"]];
    const start = talk.counter?.value || Math.round(((talk.form === "buy" ? l.ask : l.loanFee) * 0.9) / 50000) * 50000;
    form = `<div class="of"><div class="f"><label for="mkVal">Sua proposta</label><input id="mkVal" inputmode="decimal" value="${eu(start)}"></div><div class="f"><label for="mkForm">Forma</label><select id="mkForm">${optionsHtml(forms, talk.form)}</select></div><div class="f"><label for="mkInst">Pagamento</label><select id="mkInst" ${talk.form === "buy" ? "" : "disabled"}>${optionsHtml([[1, "À vista"], [2, "2 parcelas (6 meses)"]], talk.installments || 1)}</select></div></div>`;
    actions = `${talk.counter ? btn(`Aceitar ${eu(talk.counter.value)}`, 'data-act="takeclub"') : ""}${btn("Desistir", 'data-act="drop"', "q")}${btn("Enviar proposta", 'data-act="sendclub"', "y")}`;
  } else if (talk.stage === "player") {
    form = `<div class="hint">Interesse em jogar no seu clube: ${bars(demand.interest)} <b>${INTEREST_LABELS[demand.interest]}</b>${talk.agreed.value ? `. Clubes acertados por <b>${eu(talk.agreed.value)}</b>.` : "."}${demand.signing ? ` Luvas na assinatura: <b>${eu(demand.signing)}</b>.` : ""}</div><div class="of"><div class="f"><label for="mkWage">Salário por mês</label><input id="mkWage" inputmode="decimal" value="${eu(talk.counter?.wage || l.wage)}"></div>${
      loanTalk ? "" : `<div class="f"><label for="mkMonths">Contrato</label><select id="mkMonths">${optionsHtml([[12, "1 ano"], [24, "2 anos"], [36, "3 anos"], [48, "4 anos"], [60, "5 anos"]], talk.counter?.months || 36)}</select></div>`
    }</div>`;
    actions = `${talk.counter ? btn(`Aceitar ${eu(talk.counter.wage)}`, 'data-act="takeplayer"') : ""}${btn("Desistir", 'data-act="drop"', "q")}${btn("Enviar proposta", 'data-act="sendplayer"', "y")}`;
  } else {
    actions = btn("Fechar", 'data-act="close"', "q");
  }
  const sub = pre
    ? `Pré-contrato · chega em ${day(arrivalDate(l.endMonth))}, sem custo de transferência`
    : `Proposta ao ${esc(p.clubName)} · pedem ${eu(l.loanFee)} pelo empréstimo`;
  const dead = talk.stage === "dead" ? `<div class="aft neg">A conversa acabou. Tente de novo a partir de ${day(talkBlockedUntil(talk))}.</div>` : "";
  openDialog(
    `${dialogHead(crest(p.clubName, p.league, 44), `${esc(p.name)} · ${esc(p.positions[0])}`, sub)}${steps(talk.stage === "club" ? 1 : 2, true)}${talk.stage === "dead" ? "" : patience(talk.stage === "club" ? "do outro clube" : "do jogador", talk.patience, talk.round)}<div class="hs">${log}</div>${dead}${form}<div class="aft" data-after hidden></div>${message ? `<div class="aft neg" role="alert">${message}</div>` : ""}<div class="ac"><span class="nt">${talk.stage === "dead" ? "" : "A resposta sai na hora"}</span>${actions}</div>`,
    "",
    `Negociação por ${p.name}`,
  );
  const list = $(".mk-ov .hs");
  if (list) list.scrollTop = list.scrollHeight;
  paintAfter();
}

/** Linha "se fechar assim": o que sobra de verba e de folha. */
function paintAfter() {
  const box = $("[data-after]");
  const d = ui.dialog;
  if (!box || !d) return;
  const b = ui.budget;
  let left;
  let room;
  let later = 0;
  if (d.kind === "talk") {
    const { talk, row } = d;
    if (talk.stage !== "club" && talk.stage !== "player") return;
    const agreed = talk.stage === "club" ? { value: parseMoney($("#mkVal").value), installments: $("#mkForm").value === "buy" ? Number($("#mkInst").value) : 1 } : talk.agreed;
    const signing = playerDemand(talk, row.l, row.p, { avgOvr: ui.myAvg() }).signing;
    const cost = dealCost(agreed, signing);
    later = cost.later;
    left = b.transfer - cost.now;
    room = b.payrollRoom - (talk.stage === "player" ? parseMoney($("#mkWage").value, 1e3) : row.l.wage);
    if (cost.now > b.spendable) {
      box.hidden = false;
      box.className = "aft neg";
      box.innerHTML = `O caixa e o crédito somam <b>${eu(b.spendable)}</b>: essa proposta não pode ser paga.`;
      return;
    }
    const red = b.cash - cost.now < 0;
    box.className = `aft ${left < 0 || room < 0 ? "neg" : ""}`;
    box.innerHTML = `Se fechar assim: ${left < 0 ? "passa" : "sobram"} <b>${eu(Math.abs(left))}</b> ${left < 0 ? "da verba" : "de verba"} e a folha fica com <b>${eu(room)}</b> por mês${later ? `. Mais <b>${eu(later)}</b> daqui a 6 meses` : ""}.${red ? " O caixa fica no vermelho e a diretoria perde confiança todo mês." : ""}`;
  }
  box.hidden = false;
}

async function sendClub(take) {
  const { row, talk } = ui.dialog;
  const form = take ? talk.counter.form : $("#mkForm").value;
  const value = take ? talk.counter.value : parseMoney($("#mkVal").value);
  const installments = take || form !== "buy" ? 1 : Number($("#mkInst").value);
  if (value <= 0) return drawTalk("Digite o valor da proposta.");
  if (dealCost({ value, installments }).now > ui.budget.spendable) return drawTalk(`O caixa e o crédito somam ${eu(ui.budget.spendable)}. Diminua o valor ou parcele.`);
  talk.installments = installments;
  offerToClub(talk, row.l, row.p, { form, value, installments }, ui.coach.currentDate);
  await saveTalk(talk);
  drawTalk();
}

async function sendPlayer(take) {
  const { row, talk } = ui.dialog;
  const wage = take ? talk.counter.wage : parseMoney($("#mkWage").value, 1e3);
  const months = take ? talk.counter.months : Number($("#mkMonths")?.value || 12);
  if (wage <= 0) return drawTalk("Digite o salário.");
  offerToPlayer(talk, row.l, row.p, { avgOvr: ui.myAvg() }, { wage, months }, ui.coach.currentDate);
  if (talk.stage === "done") {
    const res = await completeSigning(row.p, talk, row.l);
    if (!res.ok) {
      // O acordo não saiu: volta para a mesa do jogador sem gastar rodada.
      talk.stage = "player";
      talk.log.pop();
      return drawTalk(res.error);
    }
    closeDialog();
    await redraw();
    await syncApp();
    return showCustomModal(res.text, "alert", "btn-primary");
  }
  await saveTalk(talk);
  drawTalk();
}

/* ---------- pôr à venda ---------- */
function openListing(playerId = null, message = "") {
  const list = squad.filter((p) => p && !p.loan).sort((a, b) => (Number(a.baseOvr ?? a.ovr) || 0) - (Number(b.baseOvr ?? b.ovr) || 0));
  const p = list.find((x) => x.id === playerId) || list.find((x) => (x.transferStatus || "none") === "none") || list[0];
  if (!p) return;
  ui.dialog = { kind: "list", player: p };
  const loan = p.transferStatus === "loan";
  openDialog(
    `${dialogHead("", "Pôr jogador à venda", "Os clubes interessados mandam proposta depois dos jogos")}<div class="of"><div class="f"><label for="mkWho">Jogador</label><select id="mkWho">${optionsHtml(
      list.map((x) => [x.id, `${esc(x.name)} · ${primaryPosition(x)} · ${Math.round(Number(x.baseOvr ?? x.ovr ?? x.rating) || 70)}`]),
      p.id,
    )}</select></div><div class="f"><label for="mkKind">Forma</label><select id="mkKind">${optionsHtml([["transfer", "Venda"], ["loan", "Empréstimo"]], loan ? "loan" : "transfer")}</select></div><div class="f"><label for="mkAsk">Preço pedido</label><input id="mkAsk" inputmode="decimal" value="${eu(askPriceOf(p))}"></div></div><div class="aft" data-ask></div>${message ? `<div class="aft neg" role="alert">${message}</div>` : ""}<div class="ac"><span class="nt"></span>${btn("Cancelar", 'data-act="close"', "q")}${btn("Pôr na lista", 'data-act="savelist"', "y")}</div>`,
    "",
    "Pôr jogador à venda",
  );
  paintAsk();
}
function paintAsk() {
  const { player } = ui.dialog;
  const kind = $("#mkKind").value;
  $("#mkAsk").disabled = kind === "loan";
  const n = saleInterest({ ...player, transferStatus: kind, askPrice: parseMoney($("#mkAsk").value) });
  $("[data-ask]").innerHTML = `Valor de mercado: <b>${eu(getPlayerMarketValue(player))}</b>. Interesse esperado: ${bars(n)} <b>${INTEREST_LABELS[n]}</b>.${kind === "loan" ? " Ele volta no fim da temporada." : ""}`;
}

/* ---------- eventos ---------- */
/** Deixa Painel, Elenco e cabeçalho iguais ao save depois de um negócio. */
async function syncApp() {
  const [{ renderApp, updateDashboardCoach }, { Storage }] = await Promise.all([import("./render.js"), import("../core/appStorage.js")]);
  renderApp();
  updateDashboardCoach?.(await Storage.getCoachInfo());
}

ui.myAvg = () => {
  const top = squad.filter(Boolean).map((p) => Number(p.baseOvr ?? p.ovr ?? p.rating) || 70).sort((a, b) => b - a).slice(0, 11);
  return top.length ? top.reduce((s, x) => s + x, 0) / top.length : 70;
};

const rowByKey = (key) => ui.rows.find((r) => r.p.key === key);

const ACTIONS = {
  close: closeDialog,
  clear: () => {
    ui.filters = freshFilters();
    ui.shown = PAGE;
    drawFilters();
    return drawTab();
  },
  more: () => {
    const from = ui.shown;
    ui.shown += PAGE;
    // Acrescenta só as linhas novas: a rolagem e as já desenhadas ficam como estão.
    $(".mk-body tbody").insertAdjacentHTML("beforeend", currentRows.slice(from, ui.shown).map(rowHtml).join(""));
    const left = currentRows.length - ui.shown;
    const b = $('[data-act="more"]');
    if (left > 0) b.textContent = `Mostrar mais ${Math.min(PAGE, left)} de ${left.toLocaleString("pt-BR")}`;
    else b.remove();
    loadBadgesLazy();
  },
  myleague: () => {
    ui.worldLeague = !ui.worldLeague;
    return drawTab();
  },
  list: () => openListing(),
  full: () => openFullSheet(ui.dialog.row),
  watch: async () => {
    const { row } = ui.dialog;
    await toggleWatch(row.p, row.l);
    await redraw();
    return openCard(row);
  },
  talk: () => openTalk(ui.dialog.row),
  purchase: () => openPurchase(ui.dialog.row),
  drop: closeDialog,
  sendclub: () => sendClub(false),
  takeclub: () => sendClub(true),
  sendplayer: () => sendPlayer(false),
  takeplayer: () => sendPlayer(true),
  savelist: async () => {
    const id = Number($("#mkWho").value);
    const player = squad.find((p) => p && p.id === id);
    const kind = $("#mkKind").value;
    const ask = parseMoney($("#mkAsk").value);
    const limit = squadLimitReason(player);
    if (limit) return openListing(id, limit);
    if (kind === "transfer" && ask <= 0) return openListing(id, "Digite o preço pedido.");
    if (!(await setListing(id, kind, ask))) return openListing(id, TALK_LOCK);
    closeDialog();
    return redraw();
  },
};

let busy = false;
/** Um clique por vez: evita fechar o mesmo negócio duas vezes. */
async function guarded(fn) {
  if (busy) return;
  busy = true;
  try {
    await fn();
  } catch (e) {
    console.error("[mercado]", e);
    showCustomModal("Algo deu errado no Mercado. Nada foi cobrado: tente de novo.", "alert", "btn-warning");
  } finally {
    busy = false;
  }
}

/** Filtro, ordem e aba sempre redesenham, mesmo com outra ação em andamento. */
async function repaint() {
  try {
    await drawTab();
  } catch (e) {
    console.error("[mercado]", e);
  }
}

function onClick(e) {
  const t = e.target.closest("button, tr[data-key]");
  if (!t) {
    if (e.target.classList.contains("mk-ov")) closeDialog();
    return;
  }
  const d = t.dataset;
  if (d.star !== undefined) {
    e.stopPropagation();
    const row = rowByKey(t.closest("tr").dataset.key);
    guarded(async () => {
      const on = await toggleWatch(row.p, row.l);
      ui.coach = await getMarketCoach();
      if (ui.tab === "obs") return drawTab();
      t.classList.toggle("on", on);
      t.setAttribute("aria-pressed", on);
      drawTabs($(".mk-rt em").textContent);
    });
  } else if (d.act) guarded(() => ACTIONS[d.act]());
  else if (d.tab) {
    ui.tab = d.tab;
    ui.shown = PAGE;
    repaint();
  } else if (d.sort) {
    ui.sort = { key: d.sort, dir: ui.sort.key === d.sort ? -ui.sort.dir : ["name", "club", "price", "age"].includes(d.sort) ? 1 : -1 };
    ui.shown = PAGE;
    repaint();
  } else if (d.pos !== undefined || d.st) {
    const set = d.st ? ui.filters.status : ui.filters.pos;
    const v = d.st || d.pos;
    if (!v) set.clear();
    else if (!set.delete(v)) set.add(v);
    ui.shown = PAGE;
    drawFilters();
    repaint();
  } else if (d.key) guarded(() => openCard(rowByKey(d.key)));
  else if (d.prop) guarded(() => openDeal(Number(d.prop)));
  else if (d.list) guarded(async () => openListing(Number(d.list)));
  else if (d.unlist)
    guarded(async () => {
      if (!(await setListing(Number(d.unlist), "none"))) return showCustomModal(TALK_LOCK, "alert", "btn-warning");
      await redraw();
    });
  else if (d.recall)
    guarded(async () => {
      const name = ui.coach.market.loansOut.find((l) => l.player.id === Number(d.recall))?.player.name;
      if (!(await showCustomModal(`Chamar <strong>${esc(name)}</strong> de volta agora? A taxa do empréstimo já recebida fica com o clube.`, "confirm", "btn-primary"))) return;
      await recallLoan(Number(d.recall));
      await redraw();
      await syncApp();
    });
  else if (d.option)
    guarded(async () => {
      const p = squad.find((x) => x && x.id === Number(d.option));
      if (!(await showCustomModal(`Comprar <strong>${esc(p.name)}</strong> em definitivo por <strong>${eu(p.loan.option)}</strong>?`, "confirm", "btn-primary"))) return;
      const res = await useBuyOption(p.id);
      await redraw();
      await syncApp();
      showCustomModal(res.ok ? res.text : res.error, "alert", res.ok ? "btn-primary" : "btn-warning");
    });
  else if (d.free)
    guarded(async () => {
      const { signFreeAgent } = await import("../player/playerEditor.js");
      if (await signFreeAgent(d.free)) closeDialog();
      await redraw();
    });
}

let typing = null;
function onInput(e) {
  const { id, value } = e.target;
  const f = ui.filters;
  if (id === "mkVal" || id === "mkWage" || id === "mkInst") return paintAfter();
  if (id === "mkAsk") return paintAsk();
  if (id === "mkName") f.name = value;
  else if (id === "mkOvr") f.minOvr = Number(value) || 0;
  else if (id === "mkMax") f.maxPrice = parseMoney(value);
  else if (id === "mkAgeMin" || id === "mkAgeMax") {
    const min = id === "mkAgeMin";
    if (min) f.ageMin = Math.min(Number(value), f.ageMax);
    else f.ageMax = Math.max(Number(value), f.ageMin);
    e.target.value = min ? f.ageMin : f.ageMax;
    paintAge();
  } else return;
  ui.shown = PAGE;
  clearTimeout(typing);
  typing = setTimeout(() => repaint(), 120);
}

function onChange(e) {
  const { id, value } = e.target;
  if (id === "mkLeague" || id === "mkClub") {
    if (id === "mkLeague") Object.assign(ui.filters, { league: value, club: "" });
    else ui.filters.club = value;
    ui.shown = PAGE;
    drawFilters();
    repaint();
  } else if (id === "mkForm") {
    const { row, talk } = ui.dialog;
    if (talk.form !== value) {
      talk.form = value;
      if (talk.counter?.form !== value) talk.counter = null;
      const base = value === "buy" ? row.l.ask : row.l.loanFee;
      drawTalk();
      $("#mkVal").value = eu(Math.round((base * 0.9) / 50000) * 50000);
      paintAfter();
    }
  } else if (id === "mkWho") openListing(Number(value));
  else if (id === "mkKind") paintAsk();
  else if (id === "mkInst") paintAfter();
  else if (["mkVal", "mkAsk", "mkMax"].includes(id) && value) e.target.value = eu(parseMoney(value));
  else if (id === "mkWage" && value) e.target.value = eu(parseMoney(value, 1e3));
}

function onKey(e) {
  const dlg = $(".mk-ov.on .ng");
  if (e.key === "Escape" && dlg) {
    e.stopPropagation();
    closeDialog();
  } else if (e.key === "Tab" && dlg) {
    const items = [...dlg.querySelectorAll("button:not(:disabled), input:not(:disabled), select:not(:disabled)")];
    const edge = e.shiftKey ? items[0] : items.at(-1);
    if (document.activeElement === edge || document.activeElement === dlg) {
      e.preventDefault();
      (e.shiftKey ? items.at(-1) : items[0])?.focus();
    }
  } else if (e.key === "Enter" && e.target.matches?.("tr[data-key]")) guarded(() => openCard(rowByKey(e.target.dataset.key)));
}

let wired = false;
/** Abre a tela. options: { tab } para chegar direto numa aba; { card } reabre a janela de um jogador. */
export async function openMarket(options = {}) {
  const root = document.getElementById("transferView");
  if (!root?.querySelector(".mk-body")) return;
  if (!wired) {
    wired = true;
    root.addEventListener("click", onClick);
    root.addEventListener("input", onInput);
    root.addEventListener("change", onChange);
    root.addEventListener("keydown", onKey);
  }
  if (options.tab) ui.tab = options.tab;
  try {
    // A mesa primeiro: é ela que dá o prazo das propostas mostradas em Minhas vendas.
    await (await import("./negotiationView.js")).syncDesk();
    await refresh();
  } catch (e) {
    console.error("[mercado]", e);
    $(".mk-body").innerHTML = empty("Não foi possível carregar os jogadores.", "Volte ao Painel e abra o Mercado de novo.");
    return;
  }
  closeDialog();
  drawBudget();
  drawFilters();
  await drawTab();
  // De volta da ficha completa: a janela do jogador reabre.
  if (options.card) await openCard(options.card);
}

