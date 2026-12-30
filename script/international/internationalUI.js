// Tela Seleções (maquete de 29/12): a sua seleção (11, plano e próximo jogo), a
// convocação dos 23, o mundo (ranking e calendário) e, sem cargo, as propostas.
// As contas ficam em nationalBoard.js e o prazo da lista em nationalList.js.
import { Storage } from "../core/appStorage.js";
import { squad } from "../core/appCore.js";
import { getFIFAEvent, getMajorTournamentForYear } from "../core/fifaCalendar.js";
import { escapeHtml, formatPitchShortName, isGoalkeeper, parseGameDate, toGameDateStr } from "../core/appUtils.js";
import { getTacticalPositions } from "../simulation/simTactics.js";
import { toVisualPitchCoords } from "../tactics/pitchTactics.js";
import { getOvrBand } from "../ui/uiGraphics.js";
import { showCustomModal } from "../ui/uiModal.js";
import {
  CONFEDERATIONS,
  WORLD_CUP_QUOTAS,
  getNationByCode,
  nationFlagUrl,
  nationWithPreposition,
  resolveNation,
} from "./nationsData.js";
import { buildNationalSquad23, detectClubCallUps, nationalPool } from "./nationalSquads.js";
import {
  acceptNationalTeamJob,
  getOrInitInternationalData,
  getSortedCodesForConfed,
  resignNationalTeamJob,
  seedInitialOffers,
} from "./internationalEngine.js";
import { draftKeys, listStatus, nextBlock, sendNationalList, syncListMarker } from "./nationalList.js";
import {
  LIST_SIZE,
  NATIONAL_STYLES,
  averageOvr,
  bestXI,
  canSendList,
  captainKey,
  compareTeams,
  coverFor,
  fitAt,
  isInjured,
  keyOf,
  lineOf,
  listWarnings,
  mainPos,
  nationalLineup,
  ovrAt,
  ovrOf,
  putInSlot,
  styleLabel,
  suggestList,
} from "./nationalBoard.js";

export { formatPitchShortName };

const FORMATIONS = [
  "4-3-3", "4-2-3-1", "4-4-2", "4-2-4", "4-2-2-2", "4-1-4-1", "4-1-2-1-2", "4-3-1-2", "4-3-2-1", "4-4-1-1",
  "4-5-1", "3-4-3", "3-4-2-1", "3-5-2", "3-1-4-2", "3-4-1-2", "5-2-1-2", "5-3-2", "5-4-1",
];
const ORDER = ["GOL", "LD", "ZD", "ZE", "LE", "VOL", "MC", "MD", "ME", "MEI", "PD", "PE", "SA", "CA"];
const MO = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const WD = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const TAB = {
  team: "team", career: "team", squads: "team", list: "list", offers: "offers",
  world: "world", overview: "world", tournaments: "world",
};

const esc = escapeHtml;
const nf = (v) => Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const pct = (e) => `${Math.round(e * 100)}%`;
const short = (p) => formatPitchShortName(p.name);
const byPos = (a, b) => ORDER.indexOf(mainPos(a)) - ORDER.indexOf(mainPos(b)) || ovrOf(b) - ovrOf(a);
const norm = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const day = (iso) => `${parseGameDate(iso).getDate()} ${MO[parseGameDate(iso).getMonth()]}`;
const longDay = (iso) => `${WD[parseGameDate(iso).getDay()]}, ${day(iso)}`;
const addDays = (iso, n) => {
  const d = parseGameDate(iso);
  d.setDate(d.getDate() + n);
  return toGameDateStr(d);
};
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const eventName = (ev) => String(ev?.name || "Data FIFA").replace(/\s*\(Data FIFA\)/, "").replace(" por Confederação", "");
const flag = (n, big = false) => (n?.iso ? `<img class="nt-fl${big ? " big" : ""}" src="${nationFlagUrl(n)}" alt="">` : "");
const badge = (v, sm = false) => `<span class="nt-ob${sm ? " sm" : ""} nt-o-${getOvrBand(v)}">${v}</span>`;
// "Clube" é o que o arquivo de atletas traz quando não sabe o time.
const clubOf = (p) => (p.clubName !== "Clube" && p.clubName) || (p.synthetic ? "criado pelo jogo" : "sem clube no arquivo");

// ---------------------------------------------------------------- Estado

const S = {
  view: null, coach: {}, intl: {}, nation: null, pool: [], byKey: new Map(), list: [], xi: [], formation: "4-3-3",
  positions: {}, status: null, rival: null, next: null, world: null,
  selSlot: null, selRes: null,
  line: "", q: "", sort: { k: "o", desc: true }, onlyOut: false, confed: "ALL", worldNation: null,
};
let rootEl = null;
let runId = 0;
let toastTimer = null;

const at = (key) => S.byKey.get(key) || null;
const listPlayers = () => S.list.map(at).filter(Boolean);
const xiPlayers = () => S.xi.map(at);
const slots = () => getTacticalPositions(S.formation, S.positions);
const style = () => S.intl.userStyle?.[S.nation.code] || "balanced";
const captain = () => captainKey(xiPlayers(), S.intl.userCaptain?.[S.nation.code]);
const hurtInDuty = (p) => {
  const w = S.intl.fifaWindow;
  const d = w && !w.closed && w.duty?.code === S.nation.code ? w.duty.players : null;
  return Boolean(d?.[p.isClubPlayer ? p.id : p.poolKey]?.injuredOn);
};
const isOut = (p) => isInjured(p) || hurtInDuty(p);
const sameList = (a, b) => a.length === b.length && a.every((k) => b.includes(k));
const isSent = () => S.status?.sent && sameList(S.list, S.intl.userCallUps?.[S.nation.code] || []);

/** Muda intlData lendo o save de novo: uma etapa da Data FIFA pode ter gravado no meio. */
let saving = Promise.resolve();
function patchIntl(change) {
  change(S.intl);
  saving = saving
    .then(async () => {
      const fresh = await getOrInitInternationalData();
      if (fresh !== S.intl) change(fresh);
      await Storage.saveInternationalData(fresh);
    })
    .catch((err) => {
      console.error("[Seleções] gravação:", err);
      toast("Não foi possível gravar. Tente de novo.");
    });
  return saving;
}

/** Os 11 e o plano valem na hora: não há botão de salvar. */
function savePlan() {
  const code = S.nation.code;
  const keys = [...S.xi];
  const pos = slots().map((s, i) => at(keys[i])?.aptitude?.[0] || s.pos);
  const { formation } = S;
  const keep = Boolean(S.positions[formation]);
  return patchIntl((intl) => {
    intl.userFormation = formation;
    intl.userLineups = { ...(intl.userLineups || {}), [code]: keys };
    intl.userLineupPos = { ...(intl.userLineupPos || {}), [code]: pos };
    intl.userLineupForm = { ...(intl.userLineupForm || {}), [code]: formation };
    if (!keep) intl.userSlots = { ...(intl.userSlots || {}), [code]: null };
  });
}

// ---------------------------------------------------------------- Carga

async function load(tab) {
  S.coach = (await Storage.getCoachInfo()) || {};
  S.intl = await getOrInitInternationalData();
  if (S.coach.currentDate && seedInitialOffers(S.coach, squad, S.intl)) await Storage.saveInternationalData(S.intl);
  const nation = resolveNation(S.coach.nationalTeam);
  const changed = nation?.code !== S.nation?.code;
  S.nation = nation;
  S.selSlot = S.selRes = null;
  const wanted = TAB[tab] || (changed ? null : S.view);
  const allowed = nation ? ["team", "list", "world"] : ["offers", "world"];
  S.view = allowed.includes(wanted) ? wanted : allowed[0];
  if (changed) S.worldNation = nation?.code || null;
  if (nation) {
    await syncMarker(nation.code);
    await loadTeam();
  }
}

/** Prazo da lista no coach (Painel e "Ir até o jogo"), também para o cargo de saves antigos. */
async function syncMarker(code) {
  if (!S.coach.currentDate) return;
  const was = JSON.stringify([S.coach.nationalSince, S.coach.nationalList]);
  S.coach.nationalSince ||= S.coach.currentDate;
  syncListMarker(S.coach, S.intl, code);
  if (JSON.stringify([S.coach.nationalSince, S.coach.nationalList]) !== was) await Storage.saveCoachInfo(S.coach);
}

async function loadTeam() {
  const { code } = S.nation;
  const isFemale = S.coach.gender === "female";
  S.pool = await nationalPool(code, squad, isFemale);
  S.byKey = new Map(S.pool.map((p) => [keyOf(p), p]));
  S.status = listStatus(S.coach, S.intl, code);
  // Lista fechada: vale a oficial. Antes do prazo, o rascunho.
  const official = S.intl.userCallUps?.[code];
  S.list = S.status.locked
    ? (official?.length ? official.filter((k) => S.byKey.has(k)) : suggestList(S.pool).map(keyOf))
    : draftKeys(S.intl, code, S.pool);
  S.formation = FORMATIONS.includes(S.intl.userFormation) ? S.intl.userFormation : "4-3-3";
  const lineup = nationalLineup({ pool: S.pool, squad23: listPlayers().filter((p) => !isInjured(p)) }, S.intl, code, S.formation);
  S.positions = lineup.formations;
  const xi = lineup.starters.length === 11 ? lineup.starters : bestXI(lineup.slots, lineup.squad23);
  S.xi = xi.map((p) => (p ? keyOf(p) : null));
  S.next = nextGame(code, S.status.block);
  S.rival = S.next ? await buildNationalSquad23(S.next.opp.code, squad, null, isFemale) : null;
}

/** Próximo jogo da seleção no bloco: { opp, isHome, neutral, date, phase, second }, ou null. */
function nextGame(code, block) {
  if (!block?.plan) return null;
  const { plan } = block;
  const win = S.status?.playing && code === S.nation?.code ? S.intl.fifaWindow : null;
  const steps = plan.rounds || plan.phases || Object.values(plan.confedTournaments || {}).find((t) => t.phases.some((f) => f.matches.some((m) => m.homeCode === code || m.awayCode === code)))?.phases || [];
  const games = steps
    .map((r, i) => ({ r, i, m: r.matches.find((m) => m.homeCode === code || m.awayCode === code) }))
    .filter(({ m, i }) => m && (!win || i >= win.step));
  if (!games.length) return null;
  const view = ({ r, i, m }) => {
    const isHome = m.homeCode === code;
    return {
      opp: getNationByCode(isHome ? m.awayCode : m.homeCode),
      isHome,
      neutral: plan.mode !== "short",
      phase: String(r.name).split(" — ")[0],
      date: win ? win.stepDates[i] : i === 0 ? block.start : null,
    };
  };
  return { ...view(games[0]), event: block.ev, second: games[1] ? view(games[1]) : null };
}

/** Datas FIFA do ano: [{ start, end, ev }]. */
function yearBlocks(year, cal) {
  const out = [];
  let open = null;
  for (let iso = `${year}-01-01`; iso.startsWith(String(year)); iso = addDays(iso, 1)) {
    const ev = getFIFAEvent(iso, cal);
    if (ev && open && open.ev.name === ev.name) open.end = iso;
    else if (ev) out.push((open = { start: iso, end: iso, ev }));
    else open = null;
  }
  return out;
}

async function loadWorld() {
  const cal = S.coach.calendarType || "europe";
  const year = S.coach.currentDate ? parseGameDate(S.coach.currentDate).getFullYear() : 2026;
  const isFemale = S.coach.gender === "female";
  const wc = new Set(Object.entries(WORLD_CUP_QUOTAS).flatMap(([c, n]) => getSortedCodesForConfed(c, S.intl).slice(0, n)));
  const packs = {};
  await Promise.all(S.intl.rankings.map(async (r) => {
    packs[r.code] = await buildNationalSquad23(r.code, squad, null, isFemale);
  }));
  const calls = await detectClubCallUps(squad, S.intl, isFemale, S.nation?.code || null);
  let cupYear = year;
  while (getMajorTournamentForYear(cupYear).tournamentKind !== "world_cup") cupYear++;
  S.world = { packs, wc, year, cupYear, blocks: yearBlocks(year, cal), calls };
}

/** Os 11 de uma seleção no Mundo: os seus, se for a sua. */
function worldTeam(code) {
  if (code === S.nation?.code) {
    const s = slots();
    return { formation: S.formation, rows: xiPlayers().map((p, i) => ({ p, pos: s[i].pos })).filter((r) => r.p), avg: averageOvr(xiPlayers()), synth: listPlayers().filter((p) => p.synthetic).length };
  }
  const pack = S.world.packs[code];
  const s = getTacticalPositions(pack.formation);
  return { formation: pack.formation, rows: pack.starters.map((p, i) => ({ p, pos: s[i].pos })), avg: pack.avgOvr, synth: pack.squad23.filter((p) => p.synthetic).length };
}

// ---------------------------------------------------------------- Barra

function barHtml() {
  const offers = S.intl.jobOffers?.length || 0;
  const tabs = S.nation
    ? [["team", `${flag(S.nation)}${esc(S.nation.name)}`], ["list", `Convocação <b>${S.list.length}/${LIST_SIZE}</b>`], ["world", "Mundo"]]
    : [["offers", `Propostas <b>${offers}</b>`], ["world", "Mundo"]];
  const seg = `<div class="nt-seg" role="tablist" aria-label="Seleções">${tabs.map(([k, l]) => `<button type="button" role="tab" data-view="${k}" class="${S.view === k ? "on" : ""}" aria-selected="${S.view === k}">${l}</button>`).join("")}</div>`;
  if (!S.nation) return `${seg}<span class="nt-bi first">Você ainda não tem cargo em seleção. Novas propostas chegam depois de cada Data FIFA.</span>`;
  const n = S.next;
  const game = n
    ? `<span class="nt-bi first">${esc(eventName(n.event))} · <b>${esc(n.isHome ? S.nation.name : n.opp.name)} × ${esc(n.isHome ? n.opp.name : S.nation.name)}</b>${n.date ? ` · ${longDay(n.date)}` : ""}</span>`
    : `<span class="nt-bi first">${S.status.playing ? "Sem mais jogos nesta Data FIFA" : "Sem jogo marcado"}</span>`;
  return `${seg}${game}${listPill()}`;
}

function listPill() {
  const { status } = S;
  if (!status.block) return "";
  if (status.locked) return `<span class="nt-pill">${status.playing ? "Data FIFA em andamento" : "Lista fechada"}</span>`;
  const sent = isSent();
  const left = status.daysLeft === 0 ? "termina hoje" : status.daysLeft === 1 ? "falta 1 dia" : `faltam ${status.daysLeft} dias`;
  const ok = canSendList(listPlayers());
  const why = sent ? "" : ok ? "" : ' title="A lista precisa de 23 nomes e pelo menos 2 goleiros"';
  return `<span class="nt-pill ${sent ? "ok" : "dr"}">${sent ? `Lista enviada · muda até ${day(status.deadline)}` : `Lista até ${longDay(status.deadline)} · ${left}`}</span><button type="button" class="nt-btn send" data-act="send"${ok && !sent ? "" : " disabled"}${why}>${sent ? "Enviada" : "Enviar lista"}</button>`;
}

// ---------------------------------------------------------------- A sua seleção

const STRIPES = Array.from({ length: 6 }, (_, i) => `<rect x="${(i * 2 + 1) * 8.75}" y="0" width="8.75" height="68" fill="#0f4330"/>`).join("");
const FIELD = `<svg class="nt-lines" viewBox="0 0 105 68" preserveAspectRatio="none" aria-hidden="true">${STRIPES}<g fill="none" stroke="#ffffff" stroke-opacity=".22" stroke-width=".35"><rect x="2" y="2" width="101" height="64"/><line x1="52.5" y1="2" x2="52.5" y2="66"/><ellipse cx="52.5" cy="34" rx="9.15" ry="9.15"/><rect x="2" y="13.85" width="16.5" height="40.3"/><rect x="86.5" y="13.85" width="16.5" height="40.3"/><rect x="2" y="24.85" width="5.5" height="18.3"/><rect x="97.5" y="24.85" width="5.5" height="18.3"/><path d="M18.5 26.7a9.15 9.15 0 0 1 0 14.6M86.5 26.7a9.15 9.15 0 0 0 0 14.6"/></g><g fill="#ffffff" fill-opacity=".33"><circle cx="52.5" cy="34" r=".5"/><circle cx="13" cy="34" r=".4"/><circle cx="92" cy="34" r=".4"/></g></svg>`;

function nodeHtml(slot, i, cap) {
  const p = at(S.xi[i]);
  const v = toVisualPitchCoords(slot.y, slot.x);
  const sel = S.selSlot === i;
  const target = S.selRes !== null || (S.selSlot !== null && !sel);
  const cls = `nt-nd${sel ? " sel" : ""}${target ? " tg" : ""}`;
  const pos = `style="left:${v.l}%;top:${v.t}%"`;
  if (!p) return `<button type="button" class="${cls} empty" data-slot="${i}" aria-label="Vaga vazia na ${slot.pos}" ${pos}><span class="rg"><span class="ov">?</span></span><span class="lb"><i class="zp">${slot.pos}</i><span>Vaga vazia</span></span></button>`;
  const e = fitAt(p, slot.pos);
  const val = ovrAt(p, slot.pos);
  return `<button type="button" class="${cls}${e < 1 ? " bad" : ""}" data-slot="${i}" aria-pressed="${sel}" aria-label="${esc(p.name)}, ${slot.pos}, OVR ${val}${e < 1 ? `, rende ${pct(e)}` : ""}" title="${esc(p.name)}" ${pos}><span class="rg"><span class="ov nt-o-${getOvrBand(val)}">${val}</span>${keyOf(p) === cap ? '<span class="cpt" title="Capitão">C</span>' : ""}${e < 1 ? `<span class="pc" title="Rendimento na vaga">${pct(e)}</span>` : ""}</span><span class="lb"><i class="zp">${slot.pos}</i><span>${esc(short(p))}</span></span></button>`;
}

function reserveHtml(p, all) {
  const k = keyOf(p);
  const slot = S.selSlot !== null ? all[S.selSlot] : null;
  let line = esc(clubOf(p));
  if (isOut(p)) line = `<b class="dn">Lesionado</b>${p.injuryGames ? ` · ${plural(p.injuryGames, "jogo", "jogos")} fora` : ""}`;
  else if (slot) {
    const e = fitAt(p, slot.pos);
    line = `Na ${slot.pos}: <b class="${e < 1 ? "wa" : "up"}">${ovrAt(p, slot.pos)}</b> · rende ${pct(e)}`;
  }
  return `<button type="button" class="nt-rs${S.selRes === k ? " sel" : ""}${isOut(p) ? " off" : ""}" data-res="${esc(k)}" aria-pressed="${S.selRes === k}"${isOut(p) ? ' aria-disabled="true"' : ""} title="${esc(p.name)}"><span class="l1"><span class="nt-ps">${mainPos(p)}</span><span>${esc(short(p))}</span>${badge(ovrOf(p), true)}</span><span class="l2">${line}</span></button>`;
}

function powerRow(label, mine, theirs, note = "") {
  const w = (x) => Math.max(4, Math.min(100, ((x - 40) / 55) * 100)).toFixed(0);
  return `<span class="k">${label}</span><div class="bars"><i class="me" style="width:${w(mine)}%"></i>${theirs == null ? "" : `<i style="width:${w(theirs)}%"></i>`}</div><span class="v">${nf(mine)}${theirs == null ? "" : `<small>${nf(theirs)}</small>`}</span>${note ? `<span class="nt-nt">${note}</span>` : ""}`;
}

function nextGameHtml() {
  const n = S.next;
  if (!n) return `<h3>PRÓXIMO JOGO</h3><div class="nt-note">${S.status.playing ? "A seleção não joga mais nesta Data FIFA." : "Não há jogo marcado no calendário."}</div>`;
  const team = (x) => `<div class="tm">${flag(x, true)}<span>${esc(x.name)}</span></div>`;
  const cmp = compareTeams({
    xi: xiPlayers(), formation: S.formation, formations: S.positions, style: style(), rivalXI: S.rival.starters,
    venue: n.neutral ? 1 : n.isHome ? 1.08 : 0.92, rivalAtHome: !n.isHome, neutral: n.neutral, rivalFormation: S.rival.formation,
  });
  const ps = getTacticalPositions(cmp.plan.formation);
  const top = cmp.plan.order.map((idx, i) => ({ p: S.rival.starters[idx], pos: ps[i].pos })).filter((r) => r.p).sort((a, b) => ovrOf(b.p) - ovrOf(a.p)).slice(0, 3);
  const second = n.second ? `<div class="nt-kv"><span>Depois</span><b>${esc(n.second.opp.name)}, ${n.second.isHome ? "em casa" : "fora"}</b></div>` : "";
  return `<h3>PRÓXIMO JOGO<em>${esc(n.phase)}</em></h3>
  <div class="nt-nx"><div class="vs">${team(n.isHome ? S.nation : n.opp)}<span class="x">×</span>${team(n.isHome ? n.opp : S.nation)}</div>
   <div class="nt-kv"><span>Quando</span><b>${n.date ? longDay(n.date) : "a definir"}</b></div>
   <div class="nt-kv"><span>Local</span><b>${n.neutral ? "campo neutro" : n.isHome ? "em casa" : "fora de casa"}</b></div>${second}
  </div>
  <div class="nt-sub"><h3>FORÇA PELO MOTOR<em class="nt-lg"><span><i class="me"></i>Você</span><span><i></i>Rival</span></em></h3>
   <div class="nt-fz">${powerRow("Ataque", cmp.mine.atk, cmp.theirs.atk)}${powerRow("Defesa", cmp.mine.def, cmp.theirs.def)}${powerRow("Controle", cmp.mine.control, cmp.theirs.control, "Vale na partida jogada, não na simulada")}</div>
   <div class="nt-xg"><span>Gols esperados</span><span><b>${nf(cmp.goals.mine)}</b> × <b>${nf(cmp.goals.theirs)}</b></span></div></div>
  <div class="nt-sub"><h3><span class="cut">${esc(n.opp.name.toUpperCase())}</span><em>${cmp.plan.formation} · OVR ${S.rival.avgOvr}</em></h3>${top.map(({ p, pos }) => `<div class="nt-st"><span class="nt-ps">${pos}</span><b>${esc(p.name)}</b><small>${esc(clubOf(p))}</small>${badge(ovrOf(p), true)}</div>`).join("")}</div>`;
}

function teamHtml() {
  const all = slots();
  const xi = xiPlayers();
  const cap = captain();
  const inXI = new Set(S.xi);
  const rs = listPlayers().filter((p) => !inXI.has(keyOf(p))).sort(byPos);
  const hurt = rs.filter(isOut).length;
  const tip = S.selSlot !== null
    ? `Escolha quem entra na ${all[S.selSlot].pos}: um reserva ou outro titular`
    : S.selRes !== null ? `Escolha a vaga de ${esc(short(at(S.selRes)))} no campo` : "Toque num titular e depois em quem entra";
  return `<div class="nt-main team">
  <div class="nt-col">${nextGameHtml()}</div>
  <div class="nt-mid">
   <div class="nt-pitch">${FIELD}<span class="nt-tip">${tip}</span>${all.map((s, i) => nodeHtml(s, i, cap)).join("")}</div>
   <div class="nt-res"><div class="rh">RESERVAS <b>${rs.length}</b><span>${hurt ? plural(hurt, "lesionado", "lesionados") : "Toque para trocar"}</span></div><div class="rgd" data-scroll="res">${rs.map((p) => reserveHtml(p, all)).join("")}</div></div>
  </div>
  <div class="nt-col"><h3>PLANO DE JOGO<em>OVR titular ${averageOvr(xi)}</em></h3>
   <div class="nt-fg" role="group" aria-label="Formação">${FORMATIONS.map((f) => `<button type="button" data-form="${f}" class="${f === S.formation ? "on" : ""}" aria-pressed="${f === S.formation}">${f}</button>`).join("")}</div>
   <div class="nt-sty" role="group" aria-label="Estilo de jogo">${NATIONAL_STYLES.map(([k, l, d]) => `<button type="button" data-sty="${k}" class="${style() === k ? "on" : ""}" aria-pressed="${style() === k}"><b>${l}</b><small>${d}</small></button>`).join("")}</div>
   <label class="nt-cap"><span>Capitão</span><select data-key="cap">${xi.filter(Boolean).map((p) => `<option value="${esc(keyOf(p))}"${keyOf(p) === cap ? " selected" : ""}>${esc(p.name)}</option>`).join("")}</select></label>
   <button type="button" class="nt-btn ghost" data-act="auto">Arrumar pelo melhor</button>
   <div class="nt-note">Põe em cada vaga quem rende mais, pelo OVR vezes o rendimento na posição.</div></div>
 </div>`;
}

// ---------------------------------------------------------------- Convocação

const COLS = [
  ["pos", "POS", "start"], ["n", "JOGADOR", "start"], ["c", "CLUBE", "start"], ["a", "IDADE", "cen"], ["o", "OVR", "cen"],
  ["", "TAMBÉM JOGA", "start"], ["", "NA LISTA", "end"],
];
const SORT = {
  pos: (a, b) => ORDER.indexOf(mainPos(a)) - ORDER.indexOf(mainPos(b)),
  n: (a, b) => a.name.localeCompare(b.name),
  c: (a, b) => clubOf(a).localeCompare(clubOf(b)),
  a: (a, b) => (a.age || 0) - (b.age || 0),
  o: (a, b) => ovrOf(a) - ovrOf(b),
};
const MAX_ROWS = 300;
const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>';

function listRows() {
  const have = new Set(S.list);
  const q = norm(S.q);
  const d = S.sort.desc ? -1 : 1;
  return S.pool
    .filter((p) => (!S.line || lineOf(mainPos(p)) === S.line) && (!q || norm(p.name).includes(q)) && (!S.onlyOut || !have.has(keyOf(p))))
    .sort((a, b) => SORT[S.sort.k](a, b) * d || ovrOf(b) - ovrOf(a));
}

function poolRow(p, have, inXI, locked) {
  const k = keyOf(p);
  const inn = have.has(k);
  return `<div class="nt-row pl${inn ? " in" : ""}" data-pid="${esc(k)}"><span class="nt-ps">${mainPos(p)}</span><span class="nm"><b title="${esc(p.name)}">${esc(p.name)}</b>${isOut(p) ? '<span class="nt-tag inj">Lesionado</span>' : ""}${inXI.has(k) ? '<span class="nt-tag tit">Titular</span>' : ""}</span><span class="cut mu">${esc(clubOf(p))}</span><span class="cen">${p.age || ""}</span><span class="cen">${badge(ovrOf(p))}</span><span class="also">${(p.aptitude || []).slice(1, 4).map((z) => `<i>${z}</i>`).join("")}</span><button type="button" class="nt-ck${inn ? " on" : ""}" data-tog="${esc(k)}" aria-pressed="${inn}" aria-label="${inn ? "Tirar" : "Pôr"} ${esc(p.name)} ${inn ? "da" : "na"} lista"${locked ? " disabled" : ""}>${inn ? CHECK : ""}</button></div>`;
}

function warningHtml(w) {
  const name = (p) => `<b>${esc(short(p))}</b>`;
  if (w.kind === "missing") return `${w.count === 1 ? "Falta" : "Faltam"} <b>${w.count}</b> para fechar a lista. O jogo não completa sozinho.`;
  if (w.kind === "keepers") return "Precisa de pelo menos <b>2 goleiros</b> para enviar.";
  if (w.kind === "injury") return `${name(w.player)} está lesionado${w.player.injuryGames ? ` por ${plural(w.player.injuryGames, "jogo", "jogos")}` : ""}. Pode ficar na lista, mas só joga se voltar a tempo.`;
  if (w.kind === "side") {
    const side = w.zone === "LE" ? "lateral esquerdo" : "lateral direito";
    return w.cover ? `Nenhum ${side} de origem. ${name(w.cover)} (${w.cover.aptitude.slice(0, 3).join(", ")}) cobre a vaga.` : `Ninguém da lista joga de ${side}.`;
  }
  return `Melhores fora da lista: ${w.out.map((p) => `${name(p)} ${ovrOf(p)}`).join(", ")}.`;
}

function listHtml() {
  const locked = S.status.locked;
  const have = new Set(S.list);
  const inXI = new Set(S.xi);
  const rows = listRows();
  const count = (k) => S.pool.filter((p) => !k || lineOf(mainPos(p)) === k).length;
  const mine = listPlayers().sort(byPos);
  const sent = isSent();
  const group = ([k, l]) => {
    const g = mine.filter((p) => lineOf(mainPos(p)) === k);
    return `<div class="grp"><div class="gt">${l}<em>${g.length}</em></div><div class="gg">${g.map((p) => `<div class="it" title="${esc(p.name)} · ${(p.aptitude || []).join(", ")}"><span class="nt-ps">${mainPos(p)}</span>${inXI.has(keyOf(p)) ? '<i class="t" title="Titular"></i>' : ""}${isOut(p) ? '<i class="inj" title="Lesionado"></i>' : ""}<span class="cut">${esc(short(p))}</span>${badge(ovrOf(p), true)}${locked ? "" : `<button type="button" class="x" data-rm="${esc(keyOf(p))}" aria-label="Tirar ${esc(p.name)} da lista">×</button>`}</div>`).join("") || '<span class="mu">ninguém</span>'}</div></div>`;
  };
  const state = locked ? ["", "Fechada"] : sent ? ["ok", "Enviada"] : ["dr", "Rascunho"];
  const of = esc(nationWithPreposition(S.nation.name));
  const warns = locked
    ? `<div><i class="muted"></i><span>${S.status.playing ? "A Data FIFA começou" : "O prazo da federação passou"}: a lista não muda mais. Os 11, o capitão e o estilo ainda podem mudar.</span></div>`
    : (S.status.sent && !sent ? '<div><i class="action"></i><span>Mudou depois do envio: se não enviar de novo, vale a última lista enviada.</span></div>' : "") +
      listWarnings(mine, S.pool).slice(0, S.status.sent && !sent ? 2 : 3).map((w) => `<div><i class="${w.tone}"></i><span>${warningHtml(w)}</span></div>`).join("");
  return `<div class="nt-main list">
  <div class="nt-box">
   <div class="tb">${[["", "Todos"], ["GOL", "GOL"], ["DEF", "DEF"], ["MEI", "MEI"], ["ATA", "ATA"]].map(([k, l]) => `<button type="button" class="nt-chip${S.line === k ? " on" : ""}" data-line="${k}" aria-pressed="${S.line === k}">${l}<i>${count(k)}</i></button>`).join("")}
    <label class="srch"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input data-key="q" type="text" placeholder="Buscar pelo nome" aria-label="Buscar pelo nome" value="${esc(S.q)}" autocomplete="off"></label>
    <label class="tg2"><input type="checkbox" data-key="onlyOut"${S.onlyOut ? " checked" : ""}>Só quem está fora</label></div>
   <div class="nt-row hd">${COLS.map(([k, l, c]) => (k ? `<button type="button" class="${c}${S.sort.k === k ? " on" : ""}" data-sort="${k}">${l}${S.sort.k === k ? (S.sort.desc ? " ↓" : " ↑") : ""}</button>` : `<span class="${c}">${l}</span>`)).join("")}</div>
   <div class="body" data-scroll="pool">${rows.length ? rows.slice(0, MAX_ROWS).map((p) => poolRow(p, have, inXI, locked)).join("") : '<div class="empty">Nenhum atleta com esse filtro.</div>'}</div>
   <div class="ft"><span><b>${rows.length}</b> de ${S.pool.length} atletas ${of}</span><span><b>${S.list.length}</b> na lista</span><span class="k">${rows.length > MAX_ROWS ? `Mostrando os ${MAX_ROWS} primeiros; use a busca` : `Ordenado por ${S.sort.k === "o" ? "OVR" : COLS.find((c) => c[0] === S.sort.k)[1].toLowerCase()}`}</span></div>
  </div>
  <div class="nt-col">
   <div class="lh"><h3 title="Lista ${of}"><span class="cut">LISTA ${of.toUpperCase()}</span></h3><span class="nt-pill ${state[0]}">${state[1]}</span><span class="cnt ${S.list.length === LIST_SIZE ? "up" : "wa"}">${S.list.length}/${LIST_SIZE}</span>${locked ? "" : '<button type="button" class="nt-btn ghost sm" data-act="suggest">Sugestão do auxiliar</button>'}</div>
   <div class="lst" data-scroll="lst">${[["GOL", "GOLEIROS"], ["DEF", "DEFESA"], ["MEI", "MEIO"], ["ATA", "ATAQUE"]].map(group).join("")}</div>
   <div class="wn">${warns}</div>
  </div>
 </div>`;
}

// ---------------------------------------------------------------- Mundo

const range = (b) => {
  const [a, z] = [parseGameDate(b.start), parseGameDate(b.end)];
  if (b.start === b.end) return day(b.start);
  return a.getMonth() === z.getMonth() ? `${a.getDate()} a ${z.getDate()} ${MO[z.getMonth()]}` : `${day(b.start)} a ${day(b.end)}`;
};

function calendarHtml() {
  const n = S.next;
  return S.world.blocks
    .map((b) => {
      const mine = n && S.status.block && b.start <= S.status.block.key && S.status.block.key <= b.end;
      const champ = b.ev.type === "tournament" && (S.intl.history || []).find((h) => h.year === S.world.year && (h.confed === "WORLD" || h.confed === (S.nation?.confed || "CONMEBOL")));
      const extra = mine ? `: ${esc(n.isHome ? S.nation.name : n.opp.name)} × ${esc(n.isHome ? n.opp.name : S.nation.name)}` : champ ? ` · campeão: ${esc(champ.championName)}` : "";
      return `<span>${range(b)}</span><b${mine ? ' class="me"' : ""}>${esc(eventName(b.ev))}${extra}</b>`;
    })
    .join("");
}

function resultsHtml(code) {
  const w = S.intl.fifaWindow;
  const games = [...(S.intl.recentResults || []), ...(w && !w.closed ? w.history || [] : [])].filter((m) => m.homeCode === code || m.awayCode === code).slice(-3).reverse();
  if (!games.length) return "";
  const name = (c) => esc(getNationByCode(c)?.name || c);
  return `<div class="nt-sub"><h3>ÚLTIMOS JOGOS</h3><div class="nt-cal">${games.map((m) => `<span>${day(m.date)}</span><b>${name(m.homeCode)} ${m.homeScore} × ${m.awayScore} ${name(m.awayCode)}</b>`).join("")}</div></div>`;
}

function worldHtml() {
  if (!S.world) return '<div class="nt-main"><div class="nt-load">Montando as 60 seleções…</div></div>';
  const { wc, cupYear, year, calls } = S.world;
  const all = S.intl.rankings.map((r, i) => ({ ...r, pos: i + 1 }));
  const rows = all.filter((r) => S.confed === "ALL" || r.confed === S.confed);
  const sel = all.find((r) => r.code === S.worldNation) || all[0];
  const team = worldTeam(sel.code);
  const own = sel.code === S.nation?.code;
  const confedName = (c) => CONFEDERATIONS[c]?.shortName || c;
  const chips = [["ALL", "Mundo"], ...Object.keys(CONFEDERATIONS).map((k) => [k, k])];
  const club = esc((S.coach.teamName || "clube").toUpperCase());
  const next = S.world.blocks.find((b) => b.end >= (S.coach.currentDate || ""));
  return `<div class="nt-main world">
  <div class="nt-box">
   <div class="tb">${chips.map(([k, l]) => `<button type="button" class="nt-chip${S.confed === k ? " on" : ""}" data-cf="${k}" aria-pressed="${S.confed === k}">${k === "ALL" ? "" : `<u style="background:${CONFEDERATIONS[k].color}"></u>`}${l}<i>${k === "ALL" ? all.length : all.filter((r) => r.confed === k).length}</i></button>`).join("")}</div>
   <div class="nt-row hd"><span class="cen">#</span><span>SELEÇÃO</span><span>CONFEDERAÇÃO</span><span class="cen">OVR</span><span class="end">PONTOS</span><span class="cen">COPA ${String(cupYear).slice(2)}</span></div>
   <div class="body" data-scroll="rank">${rows.map((r) => `<div class="nt-row rk${r.code === S.nation?.code ? " me" : ""}${r.code === sel.code ? " sel" : ""}" data-nat="${r.code}" data-key="nat-${r.code}" tabindex="0" role="button" aria-pressed="${r.code === sel.code}"><span class="cen pos${r.pos <= 3 ? " wa" : ""}">${r.pos}</span><span class="nm">${flag(r)}<b>${esc(r.name)}</b>${r.code === S.nation?.code ? '<span class="nt-tag tit">Sua seleção</span>' : ""}</span><span class="cf"><u style="background:${CONFEDERATIONS[r.confed]?.color}"></u>${r.confed} · ${confedName(r.confed)}</span><span class="cen">${badge(worldTeam(r.code).avg, true)}</span><span class="end num">${r.points.toLocaleString("pt-BR")}</span><span class="cen wc ${wc.has(r.code) ? "up" : "mu"}">${wc.has(r.code) ? "dentro" : "—"}</span></div>`).join("")}</div>
   <div class="ft"><span>OVR = média dos 11 titulares</span><span class="k">Vagas na Copa pelo ranking: ${Object.entries(WORLD_CUP_QUOTAS).map(([c, n]) => `${confedName(c)} ${n}`).join(", ")}</span></div>
  </div>
  <div class="nt-col" data-scroll="det">
   <div class="nt-hd2">${flag(sel, true)}<div><b>${esc(sel.name)}</b><span>${sel.pos}º no ranking · ${sel.points.toLocaleString("pt-BR")} pts · ${confedName(sel.confed)} · ${team.formation}</span></div>${badge(team.avg)}</div>
   <div class="nt-xi">${team.rows.map(({ p, pos }) => `<div><span class="nt-ps">${pos}</span><b>${esc(p.name)}</b><small>${esc(clubOf(p))}</small>${badge(ovrOf(p), true)}</div>`).join("")}</div>
   ${team.synth ? `<div class="nt-note">${team.synth} dos 23 são atletas criados pelo jogo, porque o arquivo tem poucos jogadores dessa seleção.</div>` : ""}
   ${resultsHtml(sel.code)}
   <div class="nt-sub"><h3>CALENDÁRIO DE SELEÇÕES ${year}</h3><div class="nt-cal">${calendarHtml()}</div></div>
   <div class="nt-sub"><h3><span class="cut">DO ${club} NAS SELEÇÕES</span><em>${next ? `próxima Data FIFA, ${day(next.start)}` : ""}</em></h3>${calls.length ? calls.map((c) => `<div class="nt-cu">${flag(c.nation)}<b>${esc(c.player.name)}</b><small>${esc(c.nation.name)} · ${c.isStarter ? "titular" : "reserva"}</small></div>`).join("") : '<div class="nt-note">Ninguém do elenco seria chamado hoje.</div>'}</div>
   ${own ? '<div class="nt-sub"><button type="button" class="nt-lnk" data-act="resign">Deixar o cargo</button></div>' : ""}
  </div>
 </div>`;
}

// ---------------------------------------------------------------- Propostas

function offersHtml() {
  if (!S.world) return '<div class="nt-main"><div class="nt-load">Buscando as propostas…</div></div>';
  const offers = S.intl.jobOffers || [];
  const { wc, cupYear } = S.world;
  const card = (o) => {
    const n = getNationByCode(o.code);
    const pack = S.world.packs[o.code];
    const pos = S.intl.rankings.findIndex((r) => r.code === o.code) + 1;
    const block = nextBlock(S.coach, S.intl, o.code);
    const star = [...pack.starters].sort((a, b) => ovrOf(b) - ovrOf(a))[0];
    return `<div class="nt-of"><div class="nt-hd2">${flag(n, true)}<div><b>${esc(n.name)}</b><span>${CONFEDERATIONS[n.confed]?.shortName} · ${pos}º no ranking</span></div>${badge(pack.avgOvr)}</div>
    <div class="nt-kv"><span>OVR dos titulares</span><b>${pack.avgOvr}</b></div>
    <div class="nt-kv"><span>Copa do Mundo ${cupYear}</span><b class="${wc.has(o.code) ? "up" : "mu"}">${wc.has(o.code) ? "dentro pelo ranking" : "fora pelo ranking"}</b></div>
    <div class="nt-kv"><span>Próximo compromisso</span><b>${block ? `${esc(eventName(block.ev))}, ${day(block.start)}` : "sem data"}</b></div>
    <div class="nt-kv"><span>Destaque</span><b>${star ? esc(star.name) : ""}</b></div>
    <button type="button" class="nt-btn take" data-take="${o.code}">Assumir a seleção</button></div>`;
  };
  return `<div class="nt-main offers">${offers.length ? `<div class="nt-ofs">${offers.map(card).join("")}</div>` : ""}
  <div class="nt-info"><span>${offers.length ? `O cargo vale junto com o do ${esc(S.coach.teamName || "clube")}. ` : "Nenhuma federação procura técnico agora. "}As federações olham o seu trabalho no clube, e <b>novas propostas chegam depois de cada Data FIFA</b>.</span></div></div>`;
}

// ---------------------------------------------------------------- Desenho

const VIEWS = { team: teamHtml, list: listHtml, world: worldHtml, offers: offersHtml };

function draw() {
  if (!rootEl) return;
  const scroll = {};
  rootEl.querySelectorAll("[data-scroll]").forEach((el) => (scroll[el.dataset.scroll] = el.scrollTop));
  const active = rootEl.contains?.(document.activeElement) ? document.activeElement : null;
  const focus = active && focusSelector(active);
  const caret = active?.dataset?.key === "q" ? active.selectionStart : null;
  const keep = rootEl.querySelector(".nt-toast");
  const toastOn = keep?.classList.contains("on") ? keep.innerHTML : "";
  rootEl.innerHTML = `<div class="nt"><div class="nt-bar">${barHtml()}</div>${VIEWS[S.view]()}<div class="nt-toast${toastOn ? " on" : ""}" role="status" aria-live="polite">${toastOn}</div></div>`;
  rootEl.querySelectorAll("[data-scroll]").forEach((el) => (el.scrollTop = scroll[el.dataset.scroll] || 0));
  const back = focus && rootEl.querySelector(focus);
  if (back) {
    back.focus({ preventScroll: true });
    if (caret !== null) back.setSelectionRange(caret, caret);
  }
}

/** Seletor do elemento em foco, para devolver o foco depois do desenho. */
function focusSelector(el) {
  for (const k of ["key", "view", "slot", "res", "form", "sty", "act", "line", "sort", "tog", "rm", "cf", "take"]) {
    if (el.dataset?.[k] !== undefined) return `[data-${k}="${CSS.escape(el.dataset[k])}"]`;
  }
  return null;
}

function toast(html) {
  const el = rootEl?.querySelector(".nt-toast");
  if (!el) return;
  el.innerHTML = html;
  el.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => rootEl?.querySelector(".nt-toast")?.classList.remove("on"), 3200);
}

// ---------------------------------------------------------------- Ações

const bold = (p) => `<b>${esc(short(p))}</b>`;

/** Muda os 11 e diz se a braçadeira passou para outro. */
function changeXI(next) {
  const before = captain();
  S.xi = next;
  S.selSlot = S.selRes = null;
  const now = captain();
  return before && now && now !== before ? ` A braçadeira passou para ${bold(at(now))}.` : "";
}

function putReserve(slot, key) {
  const p = at(key);
  if (isOut(p)) return toast(`${bold(p)} está lesionado e não joga.`);
  const zone = slots()[slot].pos;
  const e = fitAt(p, zone);
  const out = at(S.xi[slot]);
  const cap = changeXI(putInSlot(S.xi, slot, key));
  savePlan();
  draw();
  toast(`${bold(p)} entra na ${zone}${out ? ` no lugar de ${bold(out)}` : ""}${e < 1 ? ` · rende ${pct(e)}` : ""}.${cap}`);
}

function onSlot(i) {
  if (S.selRes !== null) return putReserve(i, S.selRes);
  if (S.selSlot === null || S.selSlot === i) {
    S.selSlot = S.selSlot === i ? null : i;
    return draw();
  }
  const [a, b] = [at(S.xi[S.selSlot]), at(S.xi[i])];
  const next = [...S.xi];
  [next[S.selSlot], next[i]] = [next[i], next[S.selSlot]];
  changeXI(next);
  savePlan();
  draw();
  if (a && b) toast(`${bold(a)} e ${bold(b)} trocaram de vaga.`);
}

function onReserve(key) {
  if (S.selSlot !== null) return putReserve(S.selSlot, key);
  if (isOut(at(key))) return toast(`${bold(at(key))} está lesionado e não joga.`);
  S.selRes = S.selRes === key ? null : key;
  draw();
}

/** Os 11 pelo melhor na formação atual. */
function arrange(message) {
  const cap = changeXI(bestXI(slots(), listPlayers().filter((p) => !isOut(p))).map((p) => (p ? keyOf(p) : null)));
  savePlan();
  draw();
  toast(message + cap);
}

function onFormation(f) {
  if (f === S.formation) return;
  S.formation = f;
  S.positions = {};
  arrange(`Formação ${f}: os 11 foram arrumados pelo melhor.`);
}

function saveDraft() {
  const code = S.nation.code;
  const keys = [...S.list];
  patchIntl((intl) => {
    intl.userDraft = { ...(intl.userDraft || {}), [code]: keys };
  });
}

function toggle(key) {
  if (S.status.locked) return toast("A lista está fechada.");
  const p = at(key);
  const wasSent = isSent();
  let msg;
  if (S.list.includes(key)) {
    S.list = S.list.filter((k) => k !== key);
    msg = `${bold(p)} saiu da lista.`;
    const s = S.xi.indexOf(key);
    if (s >= 0) {
      const zone = slots()[s].pos;
      const sub = coverFor(zone, listPlayers().filter((x) => !isOut(x) && !S.xi.includes(keyOf(x))));
      const next = [...S.xi];
      next[s] = sub ? keyOf(sub) : null;
      const cap = changeXI(next);
      msg += sub ? ` ${bold(sub)} entra nos titulares na ${zone}.` : ` A vaga ${zone} ficou sem ninguém.`;
      msg += cap;
      savePlan();
    }
  } else {
    if (S.list.length >= LIST_SIZE) return toast("A lista já tem 23. Tire alguém antes.");
    S.list = [...S.list, key];
    msg = `${bold(p)} entrou na lista.`;
    const s = isOut(p) ? -1 : S.xi.findIndex((k, i) => !k && (slots()[i].pos === "GOL") === isGoalkeeper(p));
    if (s >= 0) {
      const next = [...S.xi];
      next[s] = key;
      changeXI(next);
      msg += ` Ele entra na vaga ${slots()[s].pos}, que estava vazia.`;
      savePlan();
    }
  }
  if (wasSent) msg += " A lista volta a ser rascunho.";
  saveDraft();
  draw();
  toast(msg);
}

async function send() {
  const code = S.nation.code;
  await saving;
  // Relê o save: o dia pode ter passado com a tela aberta.
  const coach = (await Storage.getCoachInfo()) || {};
  const intl = await getOrInitInternationalData();
  const res = await sendNationalList(coach, intl, code, listPlayers());
  if (!res.ok) return toast(esc(res.reason));
  S.coach = coach;
  S.intl = intl;
  S.status = listStatus(coach, intl, code);
  draw();
  toast(`Lista ${esc(nationWithPreposition(S.nation.name))} enviada. Dá para mudar até ${day(S.status.deadline)}.`);
}

async function take(code) {
  const nation = await acceptNationalTeamJob(code, squad);
  if (!nation) return;
  await renderInternationalHub("team");
  toast(`Você é o novo técnico <b>${esc(nationWithPreposition(nation.name))}</b>. Monte a lista e envie até ${S.status.deadline ? day(S.status.deadline) : "o prazo"}.`);
}

async function resign() {
  const of = esc(nationWithPreposition(S.nation.name));
  const ok = await showCustomModal(`<b>Deixar a seleção ${of}?</b><br>Você continua no clube. Novas propostas só chegam depois da próxima Data FIFA.`, "confirm", "btn-primary");
  if (!ok) return;
  await resignNationalTeamJob();
  await renderInternationalHub("offers");
}

const ACTIONS = {
  view: (v) => {
    S.view = v;
    S.selSlot = S.selRes = null;
    draw();
    if ((v === "world" || v === "offers") && !S.world) showWorld();
  },
  slot: (v) => onSlot(Number(v)),
  res: onReserve,
  form: onFormation,
  sty: (v) => {
    const code = S.nation.code;
    patchIntl((intl) => {
      intl.userStyle = { ...(intl.userStyle || {}), [code]: v };
    });
    draw();
    toast(`Estilo ${esc(styleLabel(v))} no jogo da seleção.`);
  },
  line: (v) => {
    S.line = v;
    draw();
  },
  sort: (k) => {
    S.sort = S.sort.k === k ? { k, desc: !S.sort.desc } : { k, desc: k === "o" };
    draw();
  },
  tog: toggle,
  rm: toggle,
  pid: toggle,
  cf: (v) => {
    S.confed = v;
    draw();
  },
  nat: (v) => {
    S.worldNation = v;
    draw();
  },
  take,
  act: (v) => ({
    send,
    resign,
    auto: () => arrange("Os 11 foram arrumados pelo melhor rendimento."),
    suggest: () => {
      S.list = suggestList(S.pool).map(keyOf);
      saveDraft();
      arrange("A lista voltou para a sugestão do auxiliar, por posição.");
    },
  })[v]?.(),
};

function bind(root) {
  root.onclick = (e) => {
    const el = e.target.closest?.("[data-view],[data-slot],[data-res],[data-form],[data-sty],[data-line],[data-sort],[data-tog],[data-rm],[data-pid],[data-cf],[data-nat],[data-take],[data-act]");
    if (el && root.contains(el)) {
      if (el.disabled) return;
      const key = Object.keys(ACTIONS).find((k) => el.dataset[k] !== undefined);
      Promise.resolve(ACTIONS[key](el.dataset[key])).catch((err) => {
        console.error("[Seleções]", err);
        toast("Não foi possível concluir. Tente de novo.");
      });
      return;
    }
    if ((S.selSlot !== null || S.selRes !== null) && !e.target.closest?.("select")) {
      S.selSlot = S.selRes = null;
      draw();
    }
  };
  root.onkeydown = (e) => {
    if (e.key === "Escape" && (S.selSlot !== null || S.selRes !== null)) {
      S.selSlot = S.selRes = null;
      draw();
    } else if ((e.key === "Enter" || e.key === " ") && e.target.dataset?.nat) {
      e.preventDefault();
      e.target.click();
    }
  };
  root.oninput = (e) => {
    if (e.target.dataset?.key !== "q") return;
    S.q = e.target.value;
    draw();
  };
  root.onchange = (e) => {
    const key = e.target.dataset?.key;
    if (key === "onlyOut") {
      S.onlyOut = e.target.checked;
      draw();
    } else if (key === "cap") {
      const v = e.target.value;
      const code = S.nation.code;
      patchIntl((intl) => {
        intl.userCaptain = { ...(intl.userCaptain || {}), [code]: v };
      });
      draw();
      toast(`${bold(at(v))} é o capitão.`);
    }
  };
}

async function showWorld() {
  const id = runId;
  await new Promise((r) => setTimeout(r, 0));
  await loadWorld();
  if (id === runId) draw();
}

/** Abre a tela. tab: team, list, world ou offers (os nomes antigos ainda valem). */
export async function renderInternationalHub(tab) {
  const root = document.getElementById("internationalView");
  if (!root) return;
  const id = ++runId;
  await saving;
  await load(tab);
  if (id !== runId) return;
  S.world = null;
  rootEl = root;
  bind(root);
  draw();
  if (S.view === "world" || S.view === "offers") await showWorld();
}
