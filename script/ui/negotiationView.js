// Tela de Negociação (maquete de 28/12) e a faixa "Em negociação" do Mercado.
// As regras ficam em core/dealDesk.js; aqui só desenho, cliques e gravação.
import { squad, ensureCaptain, saveToLocal } from "../core/appCore.js";
import { Storage } from "../core/appStorage.js";
import { escapeHtml as esc, getEffectiveOvr, getPlayerMarketValue, isGoalkeeper, parseGameDate } from "../core/appUtils.js";
import { calculateMonthlyPayroll, getPlayerMonthlyWage } from "../core/financeEngine.js";
import { formatNationalityPt } from "../core/i18nPtBr.js";
import { TRANSFER_BAN_TEXT, isTransferBanned } from "../core/federation.js";
import { describeRolePromise } from "../core/rolePromises.js";
import { countPrincipal, PRINCIPAL_MAX, primaryPosition } from "../core/squadGroups.js";
import {
  ROUNDS, ROLES, FORMS, BUY_FORMS, GOAL_MATCHES, LOAN_FEE,
  addDays, advanceDeals, clubAsk, daysBetween, dealCash, draftPurchase, extraOptions, findDeal, formOf, freePayroll, openSaleTalk,
  isLoanForm, moneyText as money, niceStep, owedShare, pendingDeals, projectBudget, respond, roundTo, saleRestriction,
  seasonEnd, upfront, windowEnd,
} from "../core/dealDesk.js";
import { loadClubRoster, syncClubRosters } from "../core/clubRosters.js";
import { marketBudget } from "../core/transferEngine.js";
import { advanceOneDay, isMatchDay } from "../core/dayClock.js";
import { SPECIFIC_SKILL_META, resolvePlayerDetailedSkills } from "./cardComponents.js";
import { getMatchNoteColor, getRatingColor, getTeamKitColors, getTeamLogoHTML, normalizeTeamName } from "./uiGraphics.js";
import { showToast } from "./uiUtils.js";

const WD = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const MO = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const ROLE_TEXT = { titular: "Titular", rotacao: "Rotação", reserva: "Reserva" };
const SIG = { lg: "longe", pt: "perto", ql: "quase lá" };
const PATH = {
  back: '<path d="M15 6l-6 6 6 6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
};
const svgIcon = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" aria-hidden="true">${PATH[k]}</svg>`;
const short = (iso) => { const d = parseGameDate(iso); return `${d.getDate()} ${MO[d.getMonth()]}`; };
const weekday = (iso) => `${WD[parseGameDate(iso).getDay()]}, ${short(iso)}`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const team = (name) => normalizeTeamName(name) || name;
const crest = (name) => `<span class="ngx-crest">${getTeamLogoHTML(name, "", 34)}</span>`;
const posOf = (p) => primaryPosition(p);
const ovr = (p) => Math.round(getEffectiveOvr(p));
const pctDiff = (v, ref) => Math.round((v / Math.max(1, ref) - 1) * 100);
const relative = (v, ref) => { const d = pctDiff(v, ref); return d === 0 ? "igual ao mercado" : `${Math.abs(d)}% ${d > 0 ? "acima" : "abaixo"}`; };

// ------------------------------------------------------------ Estado e gravação

let ui = null; // { deal, coach, op, terms, confirm, done }
let opening = 0;
let queue = Promise.resolve();
/** Uma leitura-mudança-gravação por vez: duplo clique não responde duas vezes. */
const exclusive = (fn) => (queue = queue.then(fn, fn));

async function persist(coach, out) {
  if (out.squadChanged) ensureCaptain();
  // Elenco antes do coach, como no resto do jogo.
  if (out.squadChanged) await saveToLocal();
  await Storage.saveCoachInfo(coach);
  for (const m of out.messages) await Storage.appendInboxMessage(m);
  await refreshRosters();
}
/** A força dos outros clubes na liga acompanha o negócio; uma falha aqui não o desfaz. */
const refreshRosters = () => syncClubRosters().catch((e) => console.error("[clubRosters]", e?.message));
async function refreshHeader(coach) {
  const { updateDashboardCoach } = await import("./render.js");
  await updateDashboardCoach(coach);
}

/** Leva a mesa até a data do jogo. Sem novidade, não grava nada. */
export function syncDesk() {
  return exclusive(async () => {
    const coach = await Storage.getCoachInfo();
    if (!coach?.currentDate) return null;
    const out = advanceDeals(coach, squad);
    if (out.changed) await persist(coach, out);
    else await refreshRosters();
    updateBadge(coach);
    return { coach, out };
  });
}
/** Badge do Mercado com as negociações que esperam resposta (também usado pelo cabeçalho). */
export function updateDeskBadge(coach) {
  updateBadge(coach);
}
function updateBadge(coach) {
  const tab = document.querySelector('#globalNavBar .global-nav-btn[data-nav="transfer"]');
  if (!tab) return;
  const n = pendingDeals(coach).length;
  let badge = tab.querySelector(".ngx-badge");
  if (!n) return badge?.remove();
  if (!badge) {
    badge = document.createElement("span");
    badge.className = "nav-unread-badge ngx-badge";
    tab.appendChild(badge);
  }
  badge.textContent = n;
  badge.title = `${plural(n, "negociação espera", "negociações esperam")} a sua resposta`;
}

/** Ponto único de ligação: views.js chama a cada troca de tela. */
export async function onViewChange(view, options = {}) {
  if (["simulation", "prematch", "postmatch"].includes(view)) return;
  // A negociação faz parte do Mercado: a aba dele continua acesa.
  if (view === "negotiation") {
    const tab = document.querySelector('#globalNavBar [data-nav="transfer"]');
    tab?.classList.add("active");
    tab?.setAttribute("aria-current", "page");
  }
  const token = opening;
  const res = await syncDesk();
  if (!res) return;
  if (view === "transfer") renderStrip(res.coach);
  // Aberta por uma mensagem do Inbox, sem dizer qual negociação.
  if (view === "negotiation" && !options.fromDesk && token === opening) await openDealById(options.dealId);
  if (view === "dashboard" && res.out.changed) (await import("./render.js")).renderApp();
}

// ------------------------------------------------------------ Abrir

const goMarket = (sell) => {
  window.switchMainView("transfer", sell ? { tab: "sell" } : {});
};
function show(coach, deal) {
  opening++;
  ui = { coach, deal, confirm: false, done: deal.state === "waiting" ? "counter" : null };
  ui.op = "counter";
  ui.terms = defaultTerms(coach, deal);
  window.switchMainView("negotiation", { fromDesk: true });
  render();
}
export async function openDealById(id) {
  const { coach } = (await syncDesk()) || {};
  if (!coach) return;
  const deals = coach.dealDesk?.deals || [];
  const deal = id ? findDeal(coach, id) : [...pendingDeals(coach)].sort((a, b) => (a.deadline < b.deadline ? -1 : 1))[0] || deals[0];
  if (deal) return show(coach, deal);
  showToast("Esta negociação já terminou.", "info");
  goMarket(false);
}
/**
 * Mesma assinatura da antiga renderNegotiation, que repassa para cá.
 * buy: { form, listing } para empréstimo e pré-contrato vindos do Mercado.
 */
export async function openNegotiation(playerId, propId = null, isBuying = false, externalPlayer = null, buy = {}) {
  const { coach } = (await syncDesk()) || {};
  if (!coach) return;
  if (isBuying) {
    // A lista do Mercado pode ser de antes: o jogador pode já ter ido para outro clube.
    const roster = externalPlayer.clubFile ? await loadClubRoster(externalPlayer.clubFile).catch(() => null) : null;
    const current = roster?.squad.find((p) => p.id === externalPlayer.id && p.name === externalPlayer.name);
    if (roster && !current) {
      showToast(`${externalPlayer.name} não está mais no ${externalPlayer.clubName || "clube"}. Refaça a busca.`, "error", 4500);
      return;
    }
    // Idade e força de hoje, não as da lista.
    const { deal, error } = draftPurchase(coach, { ...externalPlayer, ...current }, { ...buy, squad });
    // Uma conversa por jogador: a que já está na mesa segue na forma dela.
    if (deal && deal.state !== "draft" && buy.form && formOf(deal) !== buy.form && !(isLoanForm(buy.form) && isLoanForm(formOf(deal)))) {
      showToast(`A negociação em andamento continua como ${BUY_FORMS[formOf(deal)].toLowerCase()}.`, "info", 4500);
    }
    if (deal) return show(coach, deal);
    showToast(error, "error", 4500);
    return;
  }
  const deal = coach.dealDesk.deals.find((d) => d.kind === "sell" && (propId ? d.proposalId === propId : d.playerId === playerId));
  if (deal) return show(coach, deal);
  showToast("Esta proposta não está mais na mesa.", "info");
  goMarket(true);
}

// ------------------------------------------------------------ Modelo da tela

const playerOf = (deal) => (deal.kind === "sell" ? squad.find((p) => p && p.id === deal.playerId) : deal.player);
const isContract = (deal) => deal.stage === "player";
// Formas de chegada pela mesa (dealDesk.formOf): compra, empréstimo e pré-contrato.
const loanBuy = (deal) => deal.kind === "buy" && isLoanForm(formOf(deal));
const preBuy = (deal) => deal.kind === "buy" && formOf(deal) === "pre";
const loanUntil = (deal) => seasonEnd(ui.coach.currentDate, ui.coach.calendarType || "eu");
const fullDate = (iso) => `${short(iso)} ${parseGameDate(iso).getFullYear()}`;
/** Taxa entre clubes mais as luvas do pré-contrato: o que sai do caixa ao assinar. */
const signingCost = (deal) => dealCash(deal, deal.fee) + (deal.signing || 0);

function defaultTerms(coach, deal) {
  if (isContract(deal)) {
    const { wage, years, role } = deal.demand;
    return { wage: roundTo(wage * 0.9, niceStep(wage)), years, role };
  }
  const player = playerOf(deal);
  if (loanBuy(deal)) {
    const ask = clubAsk(deal);
    const last = [...deal.steps].reverse().find((s) => s.who === "you" && s.act === "offer");
    const base = deal.offer && last ? (deal.offer.value + last.value) / 2 : ask * 0.9;
    return { value: roundTo(base, niceStep(ask)), form: formOf(deal), payment: "one", extra: { id: "none" } };
  }
  if (deal.kind === "sell") {
    const s = niceStep(deal.offer.value);
    return { value: roundTo(deal.offer.value * 1.12, s), form: deal.offer.form, extra: { id: "none" } };
  }
  const mv = getPlayerMarketValue(player);
  const last = [...deal.steps].reverse().find((s) => s.who === "you" && s.act === "offer");
  const base = deal.offer && last ? (deal.offer.value + last.value) / 2 : player.marketAsk ? player.marketAsk * 0.9 : mv * 0.95;
  return { value: roundTo(base, niceStep(mv)), payment: "one", extra: { id: "none" } };
}

/** Faixa do controle, marcas e atalhos de cada tipo de proposta. */
function control(deal) {
  if (isContract(deal)) {
    const { wage } = deal.demand;
    const s = niceStep(wage);
    return {
      label: "Salário por mês", key: "wage", step: s,
      min: roundTo(Math.min(deal.wageNow, wage) * 0.85, s), max: roundTo(wage * 1.3, s),
      marks: [[deal.wageNow, "hoje", ""], [wage, "pedido", "y"]],
      quick: [0.8, 0.88, 0.95].map((k) => { const v = roundTo(wage * k, s); return [money(v), v]; }),
      note: (v) => `${pctDiff(v, wage) > 0 ? "+" : ""}${pctDiff(v, wage)}% vs pedido`,
    };
  }
  const mv = getPlayerMarketValue(playerOf(deal));
  if (deal.kind === "sell") {
    const offer = deal.offer.value;
    const s = niceStep(offer);
    return {
      label: deal.offer.form === "loan" ? "Taxa que você pede" : deal.offer.form === "loanOption" ? "Preço da opção de compra" : "Quanto você pede", key: "value", step: s,
      min: roundTo(offer * 0.75, s), max: roundTo(offer * 1.5, s),
      marks: deal.offer.form === "loan" ? [[offer, "oferta", "y"]] : [[mv, "mercado", ""], [offer, "oferta", "y"]],
      quick: [10, 15, 20].map((p) => [`+${p}%`, roundTo(offer * (1 + p / 100), s)]),
      note: (v) => { const d = pctDiff(v, offer); return d === 0 ? "igual à oferta" : `${Math.abs(d)}% ${d > 0 ? "acima" : "abaixo"} da oferta`; },
    };
  }
  if (loanBuy(deal)) {
    const ask = deal.offer?.value ?? clubAsk(deal);
    const s = niceStep(clubAsk(deal));
    return {
      label: "Taxa do empréstimo", key: "value", step: s,
      min: roundTo(ask * 0.5, s), max: roundTo(ask * 1.5, s),
      marks: [[ask, "pedido", "y"]],
      quick: [-20, -10, 0].map((p) => [p ? `−${Math.abs(p)}%` : "Pedido", roundTo(ask * (1 + p / 100), s)]),
      note: (v) => { const d = pctDiff(v, ask); return d === 0 ? "igual ao pedido" : `${Math.abs(d)}% ${d > 0 ? "acima" : "abaixo"} do pedido`; },
    };
  }
  const s = niceStep(mv);
  const ask = deal.offer?.value ?? deal.player.marketAsk;
  return {
    label: "Quanto você oferece", key: "value", step: s,
    min: roundTo(mv * 0.5, s), max: roundTo(Math.max(mv * 1.5, (ask || 0) * 1.1), s),
    marks: ask ? [[mv, "mercado", ""], [ask, "pedido", "y"]] : [[mv, "mercado", ""]],
    quick: [-10, 0, 10].map((p) => [p ? `${p > 0 ? "+" : "−"}${Math.abs(p)}%` : "Mercado", roundTo(mv * (1 + p / 100), s)]),
    note: (v) => { const d = pctDiff(v, mv); return d === 0 ? "igual ao mercado" : `${Math.abs(d)}% ${d > 0 ? "acima" : "abaixo"} do mercado`; },
  };
}
const extraText = (x) => (x?.id === "sellOn" ? `${x.pct}% de uma venda futura` : x?.id === "bonus" ? `Bônus de ${money(x.amount)} por metas` : "Nenhum");
const yearsText = (n) => plural(n, "ano", "anos");
function selects(deal) {
  if (isContract(deal)) {
    const role = ["Papel no elenco", "role", [...ROLES].reverse().map((r) => [r, ROLE_TEXT[r]])];
    // Empréstimo vai até o fim da temporada: não tem anos para escolher.
    return loanBuy(deal) ? [role] : [["Anos de contrato", "years", [2, 3, 4, 5].map((n) => [n, yearsText(n)])], role];
  }
  if (deal.kind === "sell" && deal.offer.form === "loan") return [];
  if (loanBuy(deal)) {
    // Com ou sem opção se escolhe antes da primeira oferta; o preço da opção é fixo.
    const list = deal.state === "draft" ? ["loan", "loanOption"] : [formOf(deal)];
    return [["Forma", "form", list.map((k) => [k, k === "loanOption" && deal.option ? `${BUY_FORMS[k]} (${money(deal.option)})` : BUY_FORMS[k]])]];
  }
  const base = deal.kind === "sell" ? deal.steps[0].value : getPlayerMarketValue(deal.player);
  const extras = extraOptions(base).map((x) => [JSON.stringify(x), extraText(x)]);
  return deal.kind === "sell"
    ? [["Forma", "form", (deal.steps[0].form === "loanOption" ? ["loanOption"] : ["cash", "loanOption"]).map((k) => [k, FORMS[k]])], ["Extras", "extra", extras]]
    : [["Pagamento", "payment", [["one", "À vista"], ["two", "2 parcelas, a 2ª em 6 meses"]]], ["Extras para o clube", "extra", extras]];
}
const formText = (t) => (t.form === "loan" ? "empréstimo" : t.form === "loanOption" ? "empréstimo com opção" : t.payment === "two" ? "2 parcelas" : "à vista");

/** Quem entra no lugar do jogador vendido, na mesma posição. */
function replacement(player) {
  const others = squad.filter((p) => p && p.id !== player.id);
  const pos = posOf(player);
  const free = others.filter((p) => p.status !== "titular");
  const best = (list) => [...list].sort((a, b) => ovr(b) - ovr(a))[0];
  return best(free.filter((p) => posOf(p) === pos)) || best(free.filter((p) => p.aptitude?.includes(pos)));
}
function squadBox(deal, player) {
  const pos = posOf(player);
  if (deal.kind === "sell") {
    const starter = player.status === "titular";
    const rep = starter ? replacement(player) : null;
    const diff = rep ? ovr(rep) - ovr(player) : 0;
    const line = `${starter ? "Titular" : "Reserva"} na ${pos} · <b>${plural(Number(player.matchesPlayed) || 0, "jogo", "jogos")}, ${plural(Number(player.goals) || 0, "gol", "gols")}, ${plural(Number(player.assists) || 0, "assistência", "assistências")}</b>`;
    const after = !starter ? "Vender não muda os titulares."
      : rep ? `Sem ele, ${esc(rep.name)} (${ovr(rep)}) vira o ${pos} titular: <b class="${diff < 0 ? "dn" : "up"}">${diff > 0 ? "+" : diff < 0 ? "−" : ""}${Math.abs(diff)}</b>`
        : `<span class="dn">Sem ele, falta um reserva para a ${pos}.</span>`;
    return `<div>${line}</div><div>${after}</div>`;
  }
  const rival = squad.filter((p) => p && p.status === "titular" && posOf(p) === pos).sort((a, b) => ovr(b) - ovr(a))[0];
  const diff = rival ? ovr(player) - ovr(rival) : 0;
  const free = PRINCIPAL_MAX - countPrincipal(squad);
  const first = rival
    ? `Seu ${pos} titular é ${esc(rival.name)} (${ovr(rival)}). ${esc(player.name)} ${diff > 0 ? `entra com <b class="up">+${diff}</b>` : diff < 0 ? `fica <b class="dn">${Math.abs(diff)} abaixo</b>` : "tem o mesmo OVR"}.`
    : `Você não tem um ${pos} titular.`;
  return `<div>${first}</div><div>Vagas no elenco: <b>${Math.max(0, free)} de ${PRINCIPAL_MAX}</b>${free <= 0 ? " · ele entra no Time B" : ""}</div>`;
}

const ATTR_OF = {
  VEL: ["acceleration", "sprintSpeed"],
  FIN: ["finishing", "positioning", "longShots", "shotPower", "penalties"],
  PAS: ["vision", "crossing", "shortPassing", "longPassing", "freeKickAccuracy", "curve"],
  DRI: ["dribbling", "ballControl", "agility", "composure"],
  DEF: ["interceptions", "headingAccuracy", "defAwareness", "standingTackle", "slidingTackle"],
  "FÍS": ["strength", "jumping", "stamina", "aggression"],
};
const GK_ATTR = { gkReflexes: "REF", gkDiving: "ALC", gkPositioning: "POS", gkHandling: "SEG", gkKicking: "REP", gkReactions: "REF", jumping: "ALC" };
/** As duas habilidades específicas mais altas, com o atributo de onde vêm. */
export function strongest(player) {
  const { isGK, skills } = resolvePlayerDetailedSkills(player);
  const from = isGK ? GK_ATTR : Object.fromEntries(Object.entries(ATTR_OF).flatMap(([a, keys]) => keys.map((k) => [k, a])));
  return Object.keys(from)
    .filter((k) => Number.isFinite(skills[k]))
    .sort((a, b) => skills[b] - skills[a])
    .slice(0, 2)
    .map((k) => ({ label: SPECIFIC_SKILL_META[k]?.label || k, value: skills[k], from: from[k] }));
}
function attributes(p) {
  const s = p.stats || {};
  const list = isGoalkeeper(p)
    ? [["REF", s.ref], ["ALC", s.alc ?? s.div], ["SEG", s.seg ?? s.han], ["REP", s.esp ?? s.rep], ["POS", s.pos], ["VEL", s.vel]]
    : [["VEL", s.vel], ["FIN", s.fin], ["PAS", s.pas], ["DRI", s.dri], ["DEF", s.def], ["FÍS", s.fis]];
  return list.map(([k, v]) => [k, Math.round(Number(v) || 0)]);
}
function contractText(p, coach) {
  const m = Number(p.contractMonths);
  if (!Number.isFinite(m)) return "em vigor";
  const d = parseGameDate(coach.currentDate);
  const end = new Date(d.getFullYear(), d.getMonth() + m, 1, 12);
  return `até ${MO[end.getMonth()]} ${end.getFullYear()}`;
}

// ------------------------------------------------------------ Efeitos de cada resposta

const tile = (label, value, note, cls = "") => `<div class="${cls}"><span>${label}</span><b>${value}</b><em>${note}</em></div>`;
const cashOf = (deal, terms) => {
  const gross = upfront(terms);
  // Parte do clube antigo sai da venda definitiva.
  return terms.form === "cash" ? gross - Math.round((gross * owedShare(ui.coach, playerOf(deal))) / 100) : gross;
};
function budgetTile(label, delta) {
  const now = projectBudget(ui.coach, 0).verba;
  const after = projectBudget(ui.coach, delta).verba;
  const over = delta < 0 && -delta > now;
  return tile(label, over ? `−${money(-delta - now)}` : money(after), over ? "acima da verba" : `hoje ${money(now)}`, delta > 0 ? "up" : over ? "wa" : "");
}
function refusalTile(deal, cost = 1) {
  const left = deal.patience - cost;
  return left > 0
    ? tile("SE RECUSAREM", `Paciência ${left}`, `de ${ROUNDS}`, "wa")
    : tile("SE RECUSAREM", "Fim da conversa", "é a última rodada", "wa");
}
function tiles() {
  const { deal, op, terms, coach } = ui;
  const player = playerOf(deal);
  const verba = projectBudget(coach, 0).verba;
  if (isContract(deal)) {
    const free = freePayroll(squad);
    const upNow = signingCost(deal);
    const verbaTile = () => {
      const over = upNow > verba;
      return tile("VERBA", over ? `−${money(upNow - verba)}` : money(projectBudget(coach, -upNow).verba), over ? "acima da verba" : preBuy(deal) ? "após pagar as luvas" : deal.fee.payment === "two" ? "após 1ª parcela" : "após pagar o clube", over ? "wa" : "");
    };
    const wageTile = (w) => tile("FOLHA LIVRE DEPOIS", money(free - w), `de ${money(free)}`, free - w < 0 ? "dn" : "up");
    const contractTile = loanBuy(deal)
      ? tile("EMPRÉSTIMO", `Até ${short(loanUntil(deal))}`, `como ${ROLE_TEXT[deal.demand.role].toLowerCase()}`)
      : tile("CONTRATO", yearsText(deal.demand.years), preBuy(deal) ? `chega em ${short(deal.arrives)}` : `como ${ROLE_TEXT[deal.demand.role].toLowerCase()}`);
    if (op === "accept") return [wageTile(deal.demand.wage), verbaTile(), contractTile];
    if (op === "reject") return [tile("VERBA", money(verba), "nada é pago"), preBuy(deal) ? tile(esc(deal.name.toUpperCase()), deal.state === "draft" ? "Não fica sabendo" : "Sai da mesa", deal.state === "draft" ? "pode tentar depois" : "não volta a conversar", deal.state === "draft" ? "" : "wa") : tile(esc(deal.club.toUpperCase()), "Sai da mesa", "volta na próxima janela", "wa"), tile("VAGAS", `${Math.max(0, PRINCIPAL_MAX - countPrincipal(squad))} de ${PRINCIPAL_MAX}`, "sem mudança")];
    const lower = ROLES.indexOf(terms.role) < ROLES.indexOf(deal.demand.role);
    return [wageTile(terms.wage), verbaTile(), lower ? tile("PAPEL", `Pediu ${ROLE_TEXT[deal.demand.role].toLowerCase()}`, "paciência cai mais", "wa") : refusalTile(deal)];
  }
  if (deal.kind === "buy") {
    if (op === "reject") return [tile("VERBA", money(verba), "nada é pago"), tile(esc(deal.club.toUpperCase()), deal.state === "draft" ? "Não fica sabendo" : "Sai da mesa", deal.state === "draft" ? "pode tentar depois" : "volta na próxima janela", deal.state === "draft" ? "" : "wa"), tile("FOLHA", money(calculateMonthlyPayroll(squad)), "sem mudança")];
    const t = op === "accept" ? deal.offer : terms;
    return [budgetTile("VERBA SE FECHAR", -dealCash(deal, t)), tile("SALÁRIO HOJE", money(getPlayerMonthlyWage(player)), "o jogador negocia depois"), op === "accept" ? tile("PRÓXIMA ETAPA", "Jogador", loanBuy(deal) ? "salário e papel" : "salário, anos e papel") : refusalTile(deal)];
  }
  if (op === "reject") return [tile(esc(deal.name.toUpperCase()), "Fica", `contrato ${contractText(player, coach)}`), tile(esc(deal.club.toUpperCase()), "Sai da mesa", "volta na próxima janela", "wa"), tile("VERBA", money(verba), "sem mudança")];
  const wage = getPlayerMonthlyWage(player);
  const t = op === "accept" ? deal.offer : terms;
  const payroll = tile("FOLHA", `−${money(wage)}`, "por mês", "up");
  if (op === "counter") return [budgetTile("VERBA SE ACEITAREM", cashOf(deal, t)), payroll, refusalTile(deal)];
  const rep = player.status === "titular" ? replacement(player) : null;
  const diff = rep ? ovr(rep) - ovr(player) : 0;
  return [budgetTile("VERBA", cashOf(deal, t)), payroll, player.status !== "titular" ? tile("TITULARES", "Sem mudança", "ele é reserva") : rep ? tile(`NOVO ${posOf(player)} TITULAR`, `${esc(rep.name)} ${ovr(rep)}`, `${diff < 0 ? "−" : "+"}${Math.abs(diff)} na posição`, diff < 0 ? "dn" : "up") : tile(`${posOf(player)} TITULAR`, "Sem reserva", "falta reposição", "dn")];
}
/** Motivo que impede enviar (block) ou só um aviso (warn). */
function caution() {
  const { deal, op, terms, coach } = ui;
  if (op === "reject") return {};
  const end = windowEnd(coach.currentDate, coach.calendarType || "eu");
  if (!end) return { block: "A janela de transferências está fechada." };
  if (deal.kind === "sell") {
    const block = saleRestriction(squad, playerOf(deal));
    if (block) return { block };
    const t = op === "accept" ? deal.offer : terms;
    const pct = t.form === "cash" ? owedShare(coach, playerOf(deal)) : 0;
    if (t.form === "loanOption") return { warn: `Entra agora a taxa de ${money(upfront(t))}${t.fee == null ? ` (${LOAN_FEE * 100}%)` : ""}. ${money(t.value)} é o preço da opção no fim da temporada.` };
    if (pct) return { warn: `${pct}% da venda vão para o clube de onde ele veio, como combinado na compra.` };
    if (t.extra?.id === "bonus") return { warn: `O bônus entra se ele fizer ${GOAL_MATCHES} jogos até o fim da temporada.` };
    return {};
  }
  if (isTransferBanned(coach)) return { block: TRANSFER_BAN_TEXT };
  const t = isContract(deal) ? deal.fee : op === "accept" ? deal.offer : terms;
  const cost = isContract(deal) ? signingCost(deal) : dealCash(deal, t);
  const { cash, spendable } = marketBudget(coach, squad);
  if (cost > spendable) return { block: `O caixa e o crédito somam ${money(spendable)} e não cobrem ${money(cost)}.` };
  if (cost > cash) return { warn: `O caixa fica em ${money(cash - cost)}. Enquanto estiver no vermelho, a diretoria perde confiança todo mês.` };
  const verba = projectBudget(coach, 0).verba;
  if (cost > verba) return { warn: `Passa ${money(cost - verba)} da verba. A diretoria avisa, mas não impede.` };
  if (!isContract(deal) && t.extra?.id === "bonus") return { warn: `Você paga o bônus quando ele fizer ${GOAL_MATCHES} jogos pelo clube nesta temporada.` };
  const promise = isContract(deal) && describeRolePromise(op === "accept" ? deal.demand.role : terms.role);
  if (promise) return { warn: promise };
  if (isContract(deal) && preBuy(deal)) return { warn: `Sem taxa entre clubes: as luvas de ${money(deal.signing || 0)} saem na assinatura, e ele chega em ${fullDate(deal.arrives)}.` };
  if (loanBuy(deal) && formOf(deal) === "loanOption" && deal.option) return { warn: `A opção de compra é de ${money(deal.option)}, fixa: você decide se usa até o fim do empréstimo.` };
  return {};
}

// ------------------------------------------------------------ Desenho

function trail() {
  const { deal, coach } = ui;
  const now = coach.currentDate;
  const end = windowEnd(now, coach.calendarType || "eu");
  const limit = deal.deadline && end && end < deal.deadline ? end : deal.deadline;
  const left = limit ? daysBetween(now, limit) : 0;
  const due = ui.done || deal.state !== "yours" ? "" : `<span class="ngx-due">${svgIcon("clock")}<b>${isContract(deal) ? "Acertar com o jogador" : "Responder"} até ${weekday(limit)} <span>· ${left === 0 ? "é hoje" : left === 1 ? "falta 1 dia" : `faltam ${left} dias`}</span></b></span>`;
  return `<button type="button" class="ngx-back" data-go="market">${svgIcon("back")}Mercado · ${deal.kind === "sell" ? "Minhas vendas" : "Comprar"}</button><i>/</i>
    <h1>${crest(deal.club)}<span>Negociação · ${esc(deal.name)}</span> <small>com o ${esc(team(deal.club))}</small></h1>
    ${due || '<span class="ngx-due"></span>'}${end ? `<span class="ngx-window"><i></i>Janela até ${short(end)}</span>` : ""}
    <button type="button" class="ngx-x" data-go="market" aria-label="Sair da negociação">${svgIcon("close")}</button>`;
}
function playerBox() {
  const { deal, coach } = ui;
  const p = ui.player;
  const at = attributes(p);
  const top = [...at].sort((a, b) => b[1] - a[1]).slice(0, 2).map((a) => a[0]);
  const kv = (k, v) => `<div class="ngx-kv"><span>${k}</span><b>${v}</b></div>`;
  const notes = (p.ratingHistory || []).slice(-5).map((r) => (r > 10 ? r / 10 : r));
  const value = ovr(p);
  return `<h3>JOGADOR</h3>
    <div class="ngx-player"><span class="ngx-ovr" style="background:${getRatingColor(value)}">${value}</span><div><b>${esc(p.name)}</b><small>${posOf(p)} · ${Number(p.age) || 25} anos · ${esc(formatNationalityPt(p.nationality || "Brasil"))}</small></div></div>
    <div class="ngx-attrs">${at.map(([k, v]) => `<div class="${top.includes(k) ? "hi" : ""}">${k}<b>${v}</b></div>`).join("")}</div>
    <div>${deal.kind === "sell" ? kv("Contrato", contractText(p, coach)) : kv("Clube", esc(team(deal.club)))}${kv(deal.kind === "sell" ? "Salário" : "Salário hoje", `${money(getPlayerMonthlyWage(p))}/mês`)}${kv("Valor de mercado", money(getPlayerMarketValue(p)))}
    <div class="ngx-kv"><span>Últimos 5</span><span class="ngx-notes">${notes.length ? notes.map((n) => `<i style="background:${getMatchNoteColor(n)}">${n.toFixed(1).replace(".", ",")}</i>`).join("") : "<b>Sem jogos</b>"}</span></div></div>
    <div><div class="ngx-sub">PONTOS FORTES</div><div class="ngx-strong">${strongest(p).map((s) => `<div><b>${s.value}</b><span>${esc(s.label)}</span><em>dentro de ${s.from}</em></div>`).join("")}</div></div>
    <div class="ngx-squad"><h4>NO SEU ELENCO</h4>${ui.squadHtml}</div>
    <button type="button" class="ngx-btn" data-sheet>Ver ficha completa</button>`;
}
/** Ficha completa (playerSheet.js), com o negócio e os efeitos dele na coluna da direita. */
async function openSheet() {
  const { deal, coach } = ui;
  const p = ui.player;
  const sell = deal.kind === "sell";
  // Volta à mesma tela, com o que já estava preenchido ou com o resultado do negócio.
  const screen = ui;
  const back = () => {
    opening++;
    ui = screen;
    window.switchMainView("negotiation", { fromDesk: true });
    render();
  };
  const { openExternalSheet } = await import("./playerSheet.js");
  const yours = deal.state === "yours";
  const value = preBuy(deal) ? 0 : deal.offer?.value ?? clubAsk(deal);
  const over = ui.done && deal.state !== "waiting";
  const draft = deal.state === "draft";
  const talk = [
    [sell ? "Proposta" : "Pedido do clube", value > 0 ? money(value) : "Sem taxa", "big"],
    ["Clube", esc(team(deal.club))],
    ["Conversa", isContract(deal) ? "com o jogador" : `rodada ${Math.min(ROUNDS, ROUNDS - deal.patience + 1)} de ${ROUNDS}`],
    ["Prazo", over ? "encerrada" : draft ? "ainda não enviada" : !yours ? "esperando resposta" : deal.deadline ? `até ${short(deal.deadline)}` : "sem prazo", yours && !over ? "wa" : ""],
  ];
  const answered = sell && openSaleTalk(coach, p.id)?.answered;
  await openExternalSheet({
    player: p,
    energy: sell,
    compare: !sell,
    club: sell ? "" : team(deal.club),
    title: `Negociação com o ${team(deal.club)}`,
    backText: "Voltar à negociação",
    back,
    boxes: [
      { title: over ? "Negociação encerrada" : draft ? "Proposta em preparo" : "Negociação aberta", rows: talk, note: answered ? "Listar, vender rápido e rescindir voltam quando a negociação terminar." : "" },
      { title: sell ? "Se ele sair" : "Se ele chegar", rows: [
        ["Valor de mercado", money(getPlayerMarketValue(p))],
        [sell ? "Alívio na folha" : "Salário hoje", `${money(getPlayerMonthlyWage(p))}<em>/mês</em>`, sell ? "up" : ""],
        ...(sell ? [["Contrato", contractText(p, coach)]] : []),
      ], html: ui.squadHtml },
    ],
    actions: [{ label: "Voltar à negociação", primary: true, run: back }],
  });
}
function dossier() {
  const { deal, coach } = ui;
  const club = esc(team(deal.club));
  const p = ui.player;
  const mv = getPlayerMarketValue(p);
  const row = (k, v, cls = "") => `<span>${k}</span><b class="${cls}">${v}</b>`;
  let tab = "DOSSIÊ", kind, rows, stamp, foot;
  if (deal.kind === "sell") {
    const loan = deal.offer.form !== "cash";
    const prev = deal.steps.filter((s) => s.who === "club").slice(-2, -1)[0];
    kind = `Proposta oficial de ${loan ? "empréstimo" : "transferência"} · rodada ${ROUNDS - deal.patience + 1}`;
    rows = row("Atleta", `${esc(deal.name)} · ${posOf(p)} · ${esc(team(coach.teamName))}`) + row(loan ? "Taxa" : "Valor", money(deal.offer.value), "big") + row("Modalidade", loan ? FORMS.loan : "Compra definitiva, à vista") + row("Validade", deal.state === "yours" ? `até ${short(deal.deadline)} ${parseGameDate(deal.deadline).getFullYear()}` : "em resposta");
    stamp = '<span class="ngx-stamp">OFICIAL</span>';
    foot = `<span>Valor de mercado ${money(mv)}${loan ? "" : ` · <b>${relative(deal.offer.value, mv)}</b>`}</span><span>${prev && prev !== deal.steps[deal.steps.length - 1] ? `Antes: ${money(prev.value)}` : "Primeira proposta"}</span>`;
  } else if (isContract(deal) && preBuy(deal)) {
    tab = "PRÉ-CONTRATO";
    kind = "Contrato acaba: acerto direto com o atleta";
    rows = row("Atleta", `${esc(deal.name)} · ${posOf(p)}`) + row("Taxa", "sem taxa", "big") + row("Chegada", fullDate(deal.arrives)) + row("Luvas", money(deal.signing || 0));
    stamp = '<span class="ngx-stamp draft">LIVRE</span>';
    foot = `<span>Valor de mercado ${money(mv)}</span><span>Sai na assinatura: <b>${money(deal.signing || 0)}</b> de luvas</span>`;
  } else if (isContract(deal) && loanBuy(deal)) {
    tab = "RESPOSTA";
    const f = deal.fee;
    kind = "Aceite de empréstimo entre clubes";
    rows = row("Atleta", `${esc(deal.name)} · ${posOf(p)}`) + row("Taxa", money(f.value), "big") + row("Até", fullDate(loanUntil(deal))) + row("Opção de compra", formOf(deal) === "loanOption" && deal.option ? money(deal.option) : "sem opção");
    stamp = '<span class="ngx-stamp ok">ACEITO</span>';
    foot = `<span>Valor de mercado ${money(mv)}</span><span>Sai no acerto: <b>${money(f.value)}</b></span>`;
  } else if (isContract(deal)) {
    tab = "RESPOSTA";
    const f = deal.fee;
    kind = "Aceite de proposta entre clubes";
    rows = row("Atleta", `${esc(deal.name)} · ${posOf(p)}`) + row("Valor", money(f.value), "big") + row("Pagamento", f.payment === "two" ? "2 parcelas, a 2ª em 6 meses" : "à vista") + row(f.extra?.id && f.extra.id !== "none" ? "Extra" : "Condição", f.extra?.id && f.extra.id !== "none" ? extraText(f.extra) : "acerto com o atleta");
    stamp = '<span class="ngx-stamp ok">ACEITO</span>';
    foot = `<span>Valor de mercado ${money(mv)} · <b>${relative(f.value, mv)}</b></span><span>${f.payment === "two" ? "1ª parcela" : "Sai"} no acerto: <b>${money(upfront(f))}</b></span>`;
  } else if (loanBuy(deal)) {
    const asked = Boolean(deal.offer);
    const form = formOf(deal);
    tab = asked ? "RESPOSTA" : "SONDAGEM";
    kind = asked ? `Resposta ao pedido de empréstimo · rodada ${ROUNDS - deal.patience + 1}` : "Consulta de empréstimo";
    rows = row("Atleta", `${esc(deal.name)} · ${posOf(p)}`) + row(asked ? "Taxa pedida" : "Taxa", money(asked ? deal.offer.value : clubAsk(deal)), "big") + row("Modalidade", BUY_FORMS[form]) + row("Opção de compra", form === "loanOption" && deal.option ? `${money(deal.option)}, fixa` : "sem opção");
    stamp = asked ? '<span class="ngx-stamp">PEDIDO</span>' : '<span class="ngx-stamp draft">CONSULTA</span>';
    foot = `<span>Valor de mercado ${money(mv)}</span><span>${asked ? "Clube dono do jogador" : `Taxa na lista do Mercado · até ${short(loanUntil(deal))}`}</span>`;
  } else {
    const asked = Boolean(deal.offer);
    tab = asked ? "RESPOSTA" : "SONDAGEM";
    kind = asked ? `Resposta à sua proposta · rodada ${ROUNDS - deal.patience + 1}` : "Consulta de transferência";
    rows = row("Atleta", `${esc(deal.name)} · ${posOf(p)}`) + row(asked ? "Pedido" : "Valor", asked ? money(deal.offer.value) : "a combinar", "big") + row("Pagamento", asked ? "à vista" : "a combinar") + row("Condição", "acerto com o atleta");
    stamp = asked ? '<span class="ngx-stamp">PEDIDO</span>' : '<span class="ngx-stamp draft">CONSULTA</span>';
    foot = `<span>Valor de mercado ${money(mv)}${asked ? ` · <b>${relative(deal.offer.value, mv)}</b>` : ""}</span><span>${asked ? "Clube vendedor" : "O clube ainda não disse quanto quer"}</span>`;
  }
  return `<div class="ngx-fold" data-tab="${tab} · ${club.toUpperCase()}" style="--fc:color-mix(in srgb, ${getTeamKitColors(deal.club).primary} 82%, #000)"><div class="ngx-paper"><div class="ngx-letter">${crest(deal.club)}<div><b>${club}</b><small>${kind}</small></div></div><div class="ngx-fields">${rows}</div>${stamp}</div><div class="ngx-foot">${foot}</div></div>`;
}
function stepRow(s, deal, last) {
  const club = esc(team(deal.club));
  const contract = s.years ? ` · ${yearsText(s.years)} · ${ROLE_TEXT[s.role].toLowerCase()}` : "";
  const who = s.who === "you"
    ? s.act === "reject" ? (deal.kind === "sell" ? "Você recusa" : "Você desiste") : s.act === "accept" ? "Você aceita" : deal.kind === "sell" ? "Você pede" : "Você oferece"
    : s.who === "agent" ? (s.act === "accept" ? "Jogador aceita" : "Empresário pede") : s.act === "accept" ? `${club} aceita` : `${club} ${deal.kind === "sell" ? "oferece" : "pede"}`;
  const isWage = s.who === "agent" || s.wage;
  const extra = s.extra && s.extra.id !== "none" ? ` · ${extraText(s.extra).toLowerCase()}` : "";
  const value = s.act === "reject" ? (deal.kind === "sell" ? `${club} sai da mesa` : "") : `${money(s.value)}${isWage ? `/mês${contract}` : s.act === "accept" ? "" : ` · ${formText(s)}${extra}`}`;
  return `<div class="ngx-step ${s.who === "you" ? "me" : ""} ${last ? "now" : ""}"><time>${short(s.date)}</time><span>${who} <b>${value}</b></span>${s.signal ? `<span class="ngx-sig ${s.signal}">${SIG[s.signal]}</span>` : "<span></span>"}</div>`;
}
function middleBox() {
  const { deal } = ui;
  const contract = isContract(deal);
  const waiting = deal.state === "waiting";
  const stages = deal.kind === "sell"
    ? [["on", "Entre clubes"], ["off", "Com o jogador · só na compra"]]
    : preBuy(deal) ? [["off", "Entre clubes · sem taxa"], ["on", "Com o jogador"]]
      : contract ? [["ok", "Entre clubes · fechado"], ["on", "Com o jogador"]] : [["on", "Entre clubes"], ["off", "Com o jogador"]];
  const steps = deal.steps.map((s, i) => stepRow(s, deal, i === deal.steps.length - 1 && !waiting && !ui.done)).join("");
  const wait = waiting ? `<div class="ngx-step wait"><time>${short(deal.replyDue)}</time><span>${contract ? "Empresário" : esc(team(deal.club))} responde <b>amanhã</b></span><span></span></div>` : "";
  return `<div class="ngx-stages">${stages.map(([c, t], i) => `<span class="${c}"><b>${c === "ok" ? "✓" : i + 1}</b>${t}</span>`).join("")}</div>
    ${dossier()}
    <div class="ngx-patience">Paciência do ${contract ? "jogador" : esc(team(deal.club))} <span role="img" aria-label="${deal.patience} de ${ROUNDS}">${[1, 2, 3].map((k) => `<i class="${k <= deal.patience ? "on" : ""}"></i>`).join("")}</span><em>Rodada ${ROUNDS - deal.patience + 1} de ${ROUNDS} · cada resposta leva um dia</em></div>
    <h3>NESTA NEGOCIAÇÃO<em>${plural(deal.steps.length, "passo", "passos")}</em></h3>
    <div class="ngx-steps">${steps}${wait}${steps || wait ? "" : '<div class="ngx-legend">A conversa começa com a sua oferta.</div>'}</div>
    <div class="ngx-legend">O outro lado nunca mostra o valor exato: responde com <span class="ngx-sig lg">longe</span> <span class="ngx-sig pt">perto</span> ou <span class="ngx-sig ql">quase lá</span>.</div>`;
}
function options() {
  const { deal } = ui;
  const club = esc(team(deal.club));
  if (isContract(deal) && preBuy(deal)) return { accept: ["Aceitar pedido", money(deal.demand.wage), "assina hoje"], counter: ["Oferecer", "Contrato", "resposta amanhã"], reject: ["Desistir", "Nada é pago", deal.state === "draft" ? "sem compromisso" : "o jogador sai da mesa"] };
  if (isContract(deal)) return { accept: ["Aceitar pedido", money(deal.demand.wage), "fecha hoje"], counter: ["Oferecer", loanBuy(deal) ? "Salário" : "Contrato", "resposta amanhã"], reject: ["Desistir", "Nada é pago", `acerto com o ${club} cai`] };
  if (deal.kind === "sell") return { accept: ["Aceitar", money(deal.offer.value), deal.offer.form === "loanOption" ? `opção; taxa de ${money(upfront(deal.offer))} hoje` : "fecha hoje"], counter: ["Pedir mais", "Novo valor", "resposta amanhã"], reject: ["Recusar", `${esc(deal.name)} fica`, `${club} sai da mesa`] };
  return { ...(deal.offer ? { accept: ["Aceitar pedido", money(deal.offer.value), "vai ao jogador hoje"] } : {}), counter: ["Oferecer", deal.offer ? "Novo valor" : "Sua proposta", "resposta amanhã"], reject: ["Desistir", "Nada é pago", deal.state === "draft" ? "sem compromisso" : `${club} sai da mesa`] };
}
function confirmText() {
  const { deal, op, terms } = ui;
  const n = esc(deal.name), c = esc(team(deal.club));
  if (isContract(deal)) {
    const t = op === "accept" ? deal.demand : terms;
    const body = `${money(t.wage)}/mês, ${loanBuy(deal) ? `até ${short(loanUntil(deal))}` : yearsText(t.years)}, como ${ROLE_TEXT[t.role].toLowerCase()}`;
    if (op === "reject") return `Desistir de ${n}?`;
    if (op === "accept") return preBuy(deal) ? `Assinar pré-contrato com ${n} por ${body}, com ${money(deal.signing || 0)} de luvas?` : loanBuy(deal) ? `Trazer ${n} emprestado por ${body}?` : `Contratar ${n} por ${body}?`;
    return `Oferecer ${body}, a ${n}?`;
  }
  const extra = (t) => (t.extra?.id && t.extra.id !== "none" ? ` com ${extraText(t.extra).toLowerCase()}` : "");
  if (deal.kind === "sell") {
    const loan = deal.offer.form === "loan";
    if (op === "accept" && deal.offer.form === "loanOption") return `Emprestar ${n} ao ${c} por ${money(upfront(deal.offer))} de taxa, com opção de compra de ${money(deal.offer.value)}?`;
    if (op === "accept") return `${loan ? "Emprestar" : "Vender"} ${n} ao ${c} por ${money(deal.offer.value)}, à vista?`;
    if (op === "reject") return `Recusar ${money(deal.offer.value)} e encerrar com o ${c}?`;
    return `Pedir ${money(terms.value)}${terms.form === "loanOption" ? " na opção de compra" : ""}${extra(terms)} ao ${c} por ${n}?`;
  }
  if (op === "accept") return `Aceitar ${money(deal.offer.value)} ${loanBuy(deal) ? "de taxa pedidos" : "pedidos"} pelo ${c} e ir ao acerto com ${n}?`;
  if (op === "reject") return `Desistir de ${n}?`;
  if (loanBuy(deal)) return `Oferecer ${money(terms.value)} de taxa, ${formText(terms)}, ao ${c} por ${n}?`;
  return `Oferecer ${money(terms.value)}, ${formText(terms)}${extra(terms)}, ao ${c} por ${n}?`;
}
const buttonText = () => {
  const { deal, op } = ui;
  if (op === "reject") return deal.kind === "sell" ? "Recusar proposta" : "Desistir";
  if (isContract(deal)) return op === "accept" ? (preBuy(deal) ? "Aceitar e assinar" : "Aceitar e contratar") : "Enviar ao jogador";
  if (op === "accept") return `Aceitar ${money(deal.offer.value)}`;
  return deal.kind === "sell" ? "Enviar contraproposta" : "Enviar proposta";
};
function doneBox() {
  const { deal, coach, done } = ui;
  const n = esc(deal.name), c = esc(team(deal.club));
  const verba = money(projectBudget(coach, 0).verba);
  let title, text;
  if (done === "counter") {
    title = isContract(deal) ? "Proposta enviada ao jogador" : deal.kind === "sell" ? "Contraproposta enviada" : "Proposta enviada";
    text = `${isContract(deal) ? "O empresário" : `O ${c}`} responde ${daysBetween(coach.currentDate, deal.replyDue) === 1 ? "amanhã, " : "em "}${short(deal.replyDue)}. A resposta chega no Inbox e aqui.`;
  } else if (done === "reject") {
    title = deal.kind === "sell" ? "Proposta recusada" : "Negociação encerrada";
    text = deal.kind === "sell" ? `${n} continua no ${esc(team(coach.teamName))}. O ${c} encerrou a conversa nesta janela.` : `Nada foi pago. ${n} continua no ${c}.`;
  } else if (deal.kind === "sell") {
    title = deal.offer.form === "cash" ? "Venda fechada" : "Empréstimo fechado";
    text = `${n} ${deal.offer.form === "cash" ? "é do" : "foi emprestado ao"} ${c}. A verba agora é ${verba}.`;
  } else if (preBuy(deal)) {
    title = "Pré-contrato assinado";
    text = `${n} chega em ${fullDate(deal.arrives)}, sem taxa. As luvas já saíram do caixa; a verba agora é ${verba}.`;
  } else if (loanBuy(deal)) {
    title = "Empréstimo fechado";
    text = `${n} chegou emprestado até ${fullDate(loanUntil(deal))} e já aparece no Elenco. A verba agora é ${verba}.`;
  } else {
    title = "Reforço contratado";
    text = `${n} assinou e já aparece no Elenco. A verba agora é ${verba}.`;
  }
  let wait = "", waitNote = "";
  if (done === "counter") {
    // Tempo dia a dia: avançar um dia só passa o dia (o jogo fica na data
    // dele). No dia do jogo não se avança: a resposta vem depois da partida.
    if (!isMatchDay(coach)) {
      wait = '<button type="button" class="ngx-btn pri" data-wait>Avançar um dia</button>';
    } else waitNote = "<p>Hoje é dia de jogo: a resposta chega no dia seguinte à partida.</p>";
  }
  return `<div class="ngx-done" role="status"><b>${title}</b><p>${text}</p>${waitNote}<div class="ngx-actions">${wait}<button type="button" class="ngx-btn" data-go="market">Voltar ao Mercado</button>${done === "accept" && deal.kind === "buy" && !preBuy(deal) ? '<button type="button" class="ngx-btn out" data-go="table">Ver no Elenco</button>' : ""}</div></div>`;
}
const cautionHtml = (c) => (c.block || c.warn ? `<div class="ngx-warn">${c.block || c.warn}</div>` : "");
function answerBox() {
  const { deal, op, terms, coach } = ui;
  const head = `<h3>SUA RESPOSTA<em>Verba hoje: ${money(projectBudget(coach, 0).verba)}</em></h3>`;
  const ops = Object.entries(ui.options).map(([k, [t, big, sub]]) => `<button type="button" class="ngx-op" data-op="${k}" aria-pressed="${op === k}" ${ui.done ? "disabled" : ""}><b>${t}</b><strong>${big}</strong><span>${sub}</span></button>`).join("");
  if (ui.done) return `${head}<div class="ngx-ops">${ops}</div>${doneBox()}`;
  const c = caution();
  let detail;
  if (op === "counter") {
    const k = control(deal);
    const pos = (v) => (Math.max(0, Math.min(1, (v - k.min) / (k.max - k.min))) * 100).toFixed(1);
    // Marcas muito próximas abrem uma para cada lado, para os nomes não se cobrirem.
    const side = (v, i) => {
      const near = k.marks.find(([o], j) => j !== i && Math.abs(pos(o) - pos(v)) < 16);
      return !near ? "" : v < near[0] || (v === near[0] && i === 0) ? "l" : "r";
    };
    const sel = selects(deal);
    detail = `<div><label class="ngx-label" for="ngxRange">${k.label}</label><div class="ngx-number"><button type="button" data-step="-1" aria-label="Diminuir">−</button><output id="ngxValue"></output><button type="button" data-step="1" aria-label="Aumentar">+</button></div></div>
      <div class="ngx-slider"><input type="range" id="ngxRange" min="${k.min}" max="${k.max}" step="${k.step}" value="${terms[k.key]}">${k.marks.map(([v, t, cls], i) => `<span class="${cls} ${side(v, i)}" style="left:${pos(v)}%">${t}</span>`).join("")}</div>
      <div class="ngx-quick">${k.quick.map(([t, v]) => `<button type="button" data-quick="${v}">${t}</button>`).join("")}</div>
      ${sel.length ? `<div class="ngx-two">${sel.map(([label, key, list]) => `<div><label class="ngx-label" for="ngx-${key}">${label}</label><select id="ngx-${key}" data-sel="${key}">${list.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === (key === "extra" ? JSON.stringify(terms.extra) : String(terms[key])) ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></div>`).join("")}</div>` : ""}
      <div class="ngx-tiles" id="ngxTiles"></div><div id="ngxCaution"></div>`;
  } else detail = `<div class="ngx-sub">${op === "accept" ? "SE ACEITAR" : deal.kind === "sell" ? "SE RECUSAR" : "SE DESISTIR"}</div><div class="ngx-tiles">${tiles().join("")}</div>${cautionHtml(c)}`;
  const note = op === "counter" ? "Não dá para desfazer depois de enviar." : op === "accept" && deal.kind === "buy" && !isContract(deal) ? "O próximo passo é o acerto com o jogador." : "Essa decisão encerra a negociação.";
  const act = ui.confirm
    ? `<div class="ngx-confirm"><p>${confirmText()}</p><div class="ngx-actions"><span>${note}</span><button type="button" class="ngx-btn" data-cancel>Voltar</button><button type="button" class="ngx-btn pri" data-confirm>Confirmar</button></div></div>`
    : `<div class="ngx-actions"><button type="button" class="ngx-btn ${op === "reject" ? "" : "pri"}" data-send ${c.block ? "disabled" : ""}>${buttonText()}</button></div>`;
  return `${head}<div class="ngx-ops">${ops}</div><div class="ngx-detail">${detail}</div>${act}`;
}

/** Valor, atalhos e efeitos: muda sem redesenhar o controle que está sendo arrastado. */
function paintValue(root) {
  if (ui.op !== "counter" || ui.done) return;
  const k = control(ui.deal);
  const v = ui.terms[k.key];
  root.querySelector("#ngxValue").innerHTML = `${money(v)}<small>${k.note(v)}</small>`;
  root.querySelector("#ngxRange").setAttribute("aria-valuetext", money(v));
  root.querySelectorAll("[data-quick]").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.quick) === v)));
  root.querySelector("#ngxTiles").innerHTML = tiles().join("");
  const c = caution();
  root.querySelector("#ngxCaution").innerHTML = cautionHtml(c);
  const send = root.querySelector("[data-send]");
  if (send) send.disabled = Boolean(c.block);
}
function renderAnswer(focus) {
  const root = document.querySelector("#negotiationView .ngx");
  if (!root) return;
  root.querySelector("#ngxAnswer").innerHTML = answerBox();
  paintValue(root);
  if (focus) root.querySelector(focus)?.focus();
}
function render() {
  const host = document.getElementById("negotiationView");
  if (!host || !ui) return;
  // Depois de vender, o jogador sai do elenco: a tela segue com o último retrato.
  const live = playerOf(ui.deal);
  if (live) {
    ui.player = live;
    ui.squadHtml = squadBox(ui.deal, live);
    if (!ui.done || !ui.options) ui.options = options();
  }
  host.style.background = "var(--bg)";
  host.innerHTML = `<div class="ngx"><div class="ngx-trail">${trail()}</div><div class="ngx-main"><section class="ngx-box" id="ngxPlayer" aria-label="Jogador">${playerBox()}</section><section class="ngx-box" id="ngxDeal" aria-label="Proposta e histórico">${middleBox()}</section><section class="ngx-box" id="ngxAnswer" aria-label="Sua resposta">${answerBox()}</section></div></div>`;
  const root = host.firstElementChild;
  paintValue(root);
  const steps = root.querySelector(".ngx-steps");
  steps.scrollTop = steps.scrollHeight;
  root.addEventListener("click", onClick);
  root.addEventListener("input", (e) => {
    if (e.target.id !== "ngxRange") return;
    setValue(Number(e.target.value), root);
  });
  root.addEventListener("change", (e) => {
    const key = e.target.dataset?.sel;
    if (!key) return;
    ui.terms[key] = key === "extra" ? JSON.parse(e.target.value) : key === "years" ? Number(e.target.value) : e.target.value;
    ui.confirm = false;
    // Empréstimo ainda em rascunho: trocar a forma muda o pedido do clube e o dossiê.
    if (key === "form" && loanBuy(ui.deal) && ui.deal.state === "draft" && isLoanForm(e.target.value)) {
      ui.deal.form = e.target.value;
      ui.terms = defaultTerms(ui.coach, ui.deal);
      ui.options = options();
      render();
      return document.querySelector("#negotiationView #ngx-form")?.focus();
    }
    renderAnswer(`#ngx-${key}`);
  });
  import("./teams.js").then((m) => m.loadBadgesLazy?.()).catch(() => {});
}
function setValue(v, root) {
  const k = control(ui.deal);
  ui.terms[k.key] = Math.max(k.min, Math.min(k.max, roundTo(v, k.step)));
  if (ui.confirm) {
    ui.confirm = false;
    renderAnswer("#ngxRange");
  }
  const range = root.querySelector("#ngxRange");
  if (Number(range.value) !== ui.terms[k.key]) range.value = ui.terms[k.key];
  paintValue(root);
}

async function onClick(e) {
  const b = e.target.closest("button");
  if (!b || !ui) return;
  const root = e.currentTarget;
  const d = b.dataset;
  if (d.go) return d.go === "market" ? goMarket(ui.deal.kind === "sell") : window.switchMainView(d.go);
  if ("sheet" in d) return openSheet();
  if (d.op && !ui.done) { ui.op = d.op; ui.confirm = false; return renderAnswer(`[data-op="${d.op}"]`); }
  if (d.step) { const k = control(ui.deal); return setValue(ui.terms[k.key] + Number(d.step) * k.step, root); }
  if (d.quick) return setValue(Number(d.quick), root);
  if ("send" in d) { ui.confirm = true; return renderAnswer("[data-confirm]"); }
  if ("cancel" in d) { ui.confirm = false; return renderAnswer("[data-send]"); }
  if ("confirm" in d) { b.disabled = true; return submit(); }
  if ("wait" in d) { b.disabled = true; return waitDay(); }
}

async function loadNext(coach) {
  const { getNextUserFixture } = await import("../league/leagueMain.js");
  const league = await Storage.getLeagueData();
  return league && !league.finished && coach.teamFile ? getNextUserFixture(league, coach.teamFile, coach) : null;
}

function submit() {
  return exclusive(async () => {
    const coach = await Storage.getCoachInfo();
    const wasDraft = ui.deal.state === "draft";
    const deal = wasDraft ? ui.deal : findDeal(coach, ui.deal.id);
    if (!deal) {
      showToast("Esta negociação já terminou.", "info");
      return goMarket(ui.deal.kind === "sell");
    }
    const wasContract = isContract(deal);
    const res = respond(coach, squad, deal, ui.op, { ...ui.terms });
    ui.confirm = false;
    if (!res.ok && res.ended) {
      // O jogador recusou e a conversa acabou: grava o fim e volta ao Mercado.
      await persist(coach, res);
      updateBadge(coach);
      showToast(res.reason, "info", 6000);
      return goMarket(false);
    }
    if (!res.ok) {
      showToast(res.reason, "error", 4500);
      return renderAnswer();
    }
    if (!(wasDraft && ui.op === "reject")) await persist(coach, res);
    ui.coach = coach;
    ui.deal = deal;
    // Aceitar o pedido do clube abre a etapa do jogador, na mesma tela.
    if (deal.kind === "buy" && ui.op === "accept" && !wasContract) return show(coach, deal);
    ui.done = ui.op;
    if (ui.done === "counter") ui.next = await loadNext(coach);
    updateBadge(coach);
    await refreshHeader(coach);
    render();
    document.querySelector("#negotiationView .ngx-done button")?.focus();
  });
}
function waitDay() {
  return exclusive(async () => {
    const id = ui.deal.id;
    const kind = ui.deal.kind;
    // A função diária (dayClock.js) já roda a mesa, grava e manda as mensagens.
    const step = await advanceOneDay();
    if (!step.advanced) {
      showToast("Hoje é dia de jogo: a resposta chega no dia seguinte à partida.", "info");
      return render();
    }
    const coach = await Storage.getCoachInfo();
    updateBadge(coach);
    await refreshHeader(coach);
    const deal = findDeal(coach, id);
    if (deal) return show(coach, deal);
    const last = (await Storage.getInbox()).findLast((m) => m.dealId === id);
    if (last) showToast(`${last.title}. ${last.desc}`, "info", 6000);
    goMarket(kind === "sell");
  });
}

// ------------------------------------------------------------ Faixa no Mercado

function renderStrip(coach) {
  const host = document.getElementById("transferView");
  if (!host) return;
  host.querySelector(".ngx-strip")?.remove();
  // Emprestados ficam na aba Minhas vendas.
  const { deals = [] } = coach.dealDesk || {};
  if (!deals.length) return;
  const el = document.createElement("section");
  el.className = "ngx-strip";
  el.setAttribute("aria-label", "Em negociação");
  const rows = [...deals].sort((a, b) => (a.state === "yours" ? 0 : 1) - (b.state === "yours" ? 0 : 1) || ((a.deadline || a.replyDue) < (b.deadline || b.replyDue) ? -1 : 1));
  el.innerHTML = `<h3>EM NEGOCIAÇÃO</h3>${rows.map((d) => `<button type="button" data-deal="${esc(d.id)}"><span class="ngx-crest">${getTeamLogoHTML(d.club, "", 26)}</span>${esc(d.name)} <span>${d.kind === "sell" ? "venda ao" : formOf(d) === "pre" ? "pré-contrato, vindo do" : isLoanForm(formOf(d)) ? (d.stage === "player" ? "empréstimo acertado com o" : "empréstimo do") : d.stage === "player" ? "contrato, vindo do" : "compra do"} ${esc(team(d.club))}</span><em class="${d.state === "yours" ? "wa" : ""}">${d.state === "yours" ? `Responder até ${short(d.deadline)}` : `Resposta em ${short(d.replyDue)}`}</em></button>`).join("")}`;
  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-deal]");
    if (b) openDealById(b.dataset.deal);
  });
  host.prepend(el);
  import("./teams.js").then((m) => m.loadBadgesLazy?.()).catch(() => {});
}
