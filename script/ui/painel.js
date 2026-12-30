// Painel (referência de 16/12): próximo jogo, antes e depois da partida, confiança,
// finanças e calendário do mês. Só lê o save: nada aqui sorteia nem grava.
import { squad, formations } from "../core/appCore.js";
import { Storage } from "../core/appStorage.js";
import { buildUserSeasonSchedule, getNextUserFixture } from "../league/leagueMain.js";
import { getLeagueDisplayName } from "../core/leagueCatalog.js";
import { describeFixture, lastResults, favoritism, teamPosition, ovrOf, inferFormation } from "../match/preMatch.js";
import { loadOpponentData } from "../match/matchEngine.js";
import { rostersKey } from "../core/clubRosters.js";
import { startingElevenFor, smartAssignToSlots } from "../simulation/simTactics.js";
import { getFIFAEvent } from "../core/fifaCalendar.js";
import { fifaEventOf, fifaPlayLabel } from "../international/fifaWindow.js";
import { matchDayOf, isMatchDay } from "../core/dayClock.js";
import { matchDayEnergy } from "../core/energy.js";
import { daysUntilMatch, daysLeftText } from "./dayControls.js";
import { getConfidence, isUltimatoActive } from "../core/careerEvents.js";
import { MOOD_GROUPS, getClubMood } from "../core/clubMood.js";
import { calculateMonthlyPayroll } from "../core/financeEngine.js";
import { resolveNation } from "../international/nationsData.js";
import { getTeamLogoHTML, normalizeTeamName } from "./uiGraphics.js";
import { getCompetitionTheme } from "./competitionTheme.js";
import { escapeHtml, formatMoney, parseGameDate, toGameDateStr, isTransferWindowOpen } from "../core/appUtils.js";

// "FC Bayern München" vira "Bayern München", nunca "FC"; "São Paulo" fica inteiro.
const CLUB_TOKENS = /^(?:\d+\.|a?fc|cf|ac|as|sc|sv|ss|ssc|us|ud|cd|ca|cr|ec|se|rc|rcd|tsg|tsv|vfb|vfl|bsc|bk|if|fk|nk|sk|kv|krc|club|clube)$/i;
export function shortClubName(name) {
  const all = String(name || "").trim().split(/\s+/);
  const words = [...all];
  while (words.length > 1 && CLUB_TOKENS.test(words[0])) words.shift();
  while (words.length > 1 && CLUB_TOKENS.test(words.at(-1))) words.pop();
  while (words.length > 1 && (words.join(" ").length > 18 || /^(?:da|de|do|dos|das|di|&|e)$/i.test(words.at(-1)))) words.pop();
  return words.join(" ");
}

const WD = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const MO = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const MONTHS = ["JANEIRO", "FEVEREIRO", "MARÇO", "ABRIL", "MAIO", "JUNHO", "JULHO", "AGOSTO", "SETEMBRO", "OUTUBRO", "NOVEMBRO", "DEZEMBRO"];
const COMP_COLOR = { league: "#1f8a4c", cup: "#e07b22", continental: "#2f6fd6", fifa: "#bc002d" };
const INJ_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 2.5h6v6.5h6.5v6H15v6.5H9V15H2.5V9H9z" fill="#e5484d"/></svg>`;

const esc = escapeHtml;
const dayLabel = (iso) => {
  const d = parseGameDate(iso);
  return `${WD[d.getDay()]}, ${d.getDate()} ${MO[d.getMonth()]}`;
};
const addDays = (iso, n) => {
  const d = parseGameDate(iso);
  d.setDate(d.getDate() + n);
  return toGameDateStr(d);
};
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const shortEvent = (name) => String(name || "Data FIFA").replace(/\s*\(Data FIFA\)/, "").replace(" por Confederação", "");

/** Quando a janela de transferências fecha (aberta) ou abre (fechada): os meses de janela são inteiros. */
export function windowStatus(currentDate, calendarType = "eu") {
  const open = isTransferWindowOpen(currentDate, calendarType);
  const d = parseGameDate(currentDate);
  let y = d.getFullYear();
  let m = d.getMonth();
  for (let i = 0; i < 13; i++) {
    const next = new Date(y, m + 1, 1, 12);
    if (isTransferWindowOpen(toGameDateStr(next), calendarType) !== open) {
      return open
        ? { open, label: `fecha em ${new Date(y, m + 1, 0).getDate()} ${MO[m]}` }
        : { open, label: `abre em 1 ${MO[next.getMonth()]}` };
    }
    y = next.getFullYear();
    m = next.getMonth();
  }
  return { open, label: open ? "aberta" : "fechada" };
}

/** Primeiro dia da próxima Data FIFA depois de `fromDate` (até 200 dias), ou null. */
export function nextFifaStart(fromDate, calendarType = "europe") {
  for (let i = 1; i <= 200; i++) {
    const iso = addDays(fromDate, i);
    const ev = getFIFAEvent(iso, calendarType);
    if (ev && !getFIFAEvent(addDays(iso, -1), calendarType)) return { iso, ev };
  }
  return null;
}

const zoneColor = (v) => (v >= 60 ? "var(--mx-g)" : v >= 35 ? "var(--mx-y)" : "#e5484d");
export const zoneLabel = (v) => (v >= 60 ? "Confiante" : v >= 35 ? "Neutra" : "Sob pressão");

/** Meio círculo da maquete: valor, variação desde o último jogo (null = sem registro) e o estado. */
export function gaugeHtml(label, value, delta) {
  const ticks = [35, 60]
    .map((t) => {
      const a = Math.PI * (1 - t / 100);
      const p = (r) => `${(60 + r * Math.cos(a)).toFixed(1)}`;
      const q = (r) => `${(62 - r * Math.sin(a)).toFixed(1)}`;
      return `<line x1="${p(40)}" y1="${q(40)}" x2="${p(56)}" y2="${q(56)}" stroke="#0e1729" stroke-width="2"/>`;
    })
    .join("");
  const dl = delta == null ? "" : `<em class="${delta > 0 ? "up" : delta < 0 ? "dn" : "eq"}">${delta > 0 ? `▲ ${delta}` : delta < 0 ? `▼ ${-delta}` : "= 0"}</em>`;
  return `<div class="pn-gau" role="img" aria-label="${esc(`${label}: ${value}, ${zoneLabel(value)}`)}"><svg viewBox="0 0 120 70" aria-hidden="true"><path d="M12 62 A48 48 0 0 1 108 62" fill="none" stroke="#ffffff14" stroke-width="9" stroke-linecap="round"/><path d="M12 62 A48 48 0 0 1 108 62" fill="none" stroke="${zoneColor(value)}" stroke-width="9" stroke-linecap="round" pathLength="100" stroke-dasharray="${value} 100"/>${ticks}</svg><div class="v">${value}${dl}</div><div class="lb">${esc(label.toUpperCase())}</div><div class="st" style="color:${zoneColor(value)}">${zoneLabel(value)}</div></div>`;
}

/**
 * Células do mês: jogos da agenda única (passados com placar), o começo de cada Data
 * FIFA, hoje e a janela. Devolve { html, rows, used } para a grade e a legenda.
 */
export function calendarHtml({ currentDate, calendarType, schedule, nextKey, matchDate }) {
  const date = parseGameDate(currentDate);
  const year = date.getFullYear();
  const month = date.getMonth();
  const today = date.getDate();
  const firstDay = new Date(year, month, 1).getDay();
  const days = new Date(year, month + 1, 0).getDate();
  const games = {};
  (schedule || [])
    .filter((it) => it.year === year && it.month === month)
    .forEach((it) => {
      if (!games[it.day]) games[it.day] = it;
    });
  const used = new Set();
  let html = ["D", "S", "T", "Q", "Q", "S", "S"].map((d) => `<div class="h">${d}</div>`).join("");
  html += '<div class="pn-cd e"></div>'.repeat(firstDay);
  for (let d = 1; d <= days; d++) {
    const iso = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const it = games[d];
    const fifa = !it && getFIFAEvent(iso, calendarType) && !getFIFAEvent(addDays(iso, -1), calendarType) ? getFIFAEvent(iso, calendarType) : null;
    const isToday = d === today;
    // Dia do próximo compromisso (jogo ou Data FIFA) quando não é hoje.
    const isMatch = !isToday && Boolean(matchDate) && iso === matchDate;
    const win = isTransferWindowOpen(iso, calendarType);
    let tip = "";
    let inner = "";
    let comp = "";
    if (it) {
      comp = it.type;
      const compName = it.type === "league" ? getLeagueDisplayName(it.compName) : it.compName;
      const played = it.played && Number.isFinite(it.match?.homeScore) && Number.isFinite(it.match?.awayScore);
      const score = played ? `${it.match.homeScore}×${it.match.awayScore}` : "";
      const hn = normalizeTeamName(it.homeName);
      const an = normalizeTeamName(it.awayName);
      tip = `${played ? `${hn} ${it.match.homeScore} × ${it.match.awayScore} ${an}` : `${hn} × ${an}`} · ${compName}, ${it.title} · ${it.isHome ? "casa" : "fora"}${isToday ? " · hoje" : it.key === nextKey ? " · próximo jogo" : ""}`;
      const venueBadge = `<span class="vn ${it.isHome ? "hm" : "aw"}" aria-label="${it.isHome ? "Em casa" : "Fora de casa"}">${it.isHome ? "C" : "F"}</span>`;
      inner = `<span class="cr">${getTeamLogoHTML(it.opponentName, "", 28)}</span>${score ? `<span class="sc">${score}</span>` : ""}${venueBadge}`;
    } else if (fifa) {
      comp = "fifa";
      tip = `${shortEvent(fifa.name)} · seleções`;
    }
    if (comp) used.add(comp);
    const bg = comp ? `<span class="bg" style="--c:${COMP_COLOR[comp]}"></span>` : isToday ? '<span class="bg nb"></span>' : "";
    if (isMatch && tip && !tip.includes("próximo jogo")) tip += " · próximo jogo";
    const cls = ["pn-cd", win && "w", comp && "g", d < today && "ps", isToday && "hj", isMatch && "nx"].filter(Boolean).join(" ");
    html += `<div class="${cls}"${tip ? ` data-t="${esc(tip)}"` : ""}>${bg}<span class="dd">${d}</span>${inner}</div>`;
  }
  return { html, rows: Math.ceil((firstDay + days) / 7), used: [...used], title: `${MONTHS[month]} ${year}` };
}

function legendHtml(used, schedule, anyWindow) {
  const names = {
    league: getLeagueDisplayName((schedule || []).find((it) => it.type === "league")?.compName || "") || "Liga",
    cup: (schedule || []).find((it) => it.type === "cup")?.compName || "Copa",
    continental: (schedule || []).find((it) => it.type === "continental")?.compName || "Continental",
    fifa: "Data FIFA",
  };
  const hasClubGames = used.some((k) => k !== "fifa");
  const venueLeg = hasClubGames
    ? '<span><i class="vn-leg hm">C</i>Casa</span><span><i class="vn-leg aw">F</i>Fora</span>'
    : "";
  return `<span><i class="hj"></i>Hoje</span>${anyWindow ? '<span><i class="wl"></i>Janela aberta</span>' : ""}${venueLeg}${["league", "cup", "continental", "fifa"]
    .filter((k) => used.includes(k))
    .map((k) => `<span><i style="background:${COMP_COLOR[k]}"></i>${esc(names[k])}</span>`)
    .join("")}`;
}

const formHtml = (results) =>
  `<div class="pn-frm">${[0, 1, 2, 3, 4]
    .map((i) => {
      const r = results[i];
      return r ? `<span class="mx-rs ${r.result}" title="${esc(`${r.score.replace("x", " × ")} contra ${r.oppName}`)}">${r.result}</span>` : '<span class="mx-rs N">–</span>';
    })
    .join("")}</div>`;

const teamHtml = (t, right) =>
  `<div class="pn-tm${right ? " r" : ""}"><span class="mx-crest">${getTeamLogoHTML(t.name, "", 60)}</span><div><h2 title="${esc(t.name)}">${esc(t.name)}</h2><small>${t.pos ? `${t.pos}º · ` : ""}OVR médio ${Math.round(t.avg)}</small>${formHtml(t.results)}</div></div>`;

const item = (lead, text, note) => `<div class="pn-it">${lead}<span>${text}</span>${note ? `<em>${note}</em>` : ""}</div>`;

/** Avisos de antes da partida: lesões, suspensões, pendurados e energia dos titulares. */
export function beforeItems(squadList, xi) {
  const main = (squadList || []).filter((p) => p && p.group !== "B");
  const rows = [];
  main.filter((p) => p.matchStatus === "injury").forEach((p) => {
    const g = Number(p.injuryGames) || 0;
    rows.push(item(`<span class="mx-ic">${INJ_SVG}</span>`, `${esc(p.name)}, lesão`, g ? `volta em ${plural(g, "jogo", "jogos")}` : "lesionado"));
  });
  main.filter((p) => p.matchStatus === "red").forEach((p) => {
    const g = Number(p.suspensionGames) || 0;
    rows.push(item('<span class="mx-ycd red"></span>', `${esc(p.name)} suspenso`, g ? plural(g, "jogo", "jogos") : ""));
  });
  main.filter((p) => Number(p.yellowCards) === 2 && p.matchStatus !== "red").forEach((p) => {
    rows.push(item('<span class="mx-ycd"></span>', `${esc(p.name)} pendurado`, "2 amarelos"));
  });
  const low = (xi || []).filter((p) => p && matchDayEnergy(p) < 70).length;
  if (low) rows.push(item('<span class="pn-dt"></span>', `${plural(low, "titular abaixo", "titulares abaixo")} de 70%`, "energia"));
  if (rows.length > 3) return [...rows.slice(0, 2), item('<span class="pn-dt m"></span>', `mais ${rows.length - 2} avisos no elenco`, "")];
  return rows.length ? rows : [item('<span class="pn-dt g"></span>', "Elenco sem desfalques nem pendurados", "")];
}

let _oppCache = { key: "", data: null };
async function opponentOf(id, leagueData) {
  // O elenco do adversário muda com as transferências.
  const key = `${id}/${await rostersKey()}`;
  if (_oppCache.key === key && _oppCache.data) return _oppCache.data;
  const data = await loadOpponentData(id, leagueData);
  _oppCache = { key, data };
  return data;
}

function nextMatchHtml({ fixture, next, info, userT, oppT, fifaToday, myTeam }) {
  const band = document.getElementById("dashNextBand");
  const home = document.getElementById("dashNextHome");
  const away = document.getElementById("dashNextAway");
  const venue = document.getElementById("dashNextVenue");
  const fav = document.getElementById("dashNextFav");
  // Hoje e o dia do jogo são dias diferentes até o dia do jogo chegar.
  const isToday = isMatchDay(info);
  const days = daysUntilMatch(info);
  if (band) {
    let comp;
    let parts;
    if (fifaToday) {
      comp = shortEvent(fifaToday.name);
      parts = ["Data FIFA", "clubes parados"];
    } else if (fixture) {
      comp = fixture.competition;
      parts = [fixture.phase, fixture.aggregate && `Agregado ${fixture.aggregate}`, `Estádio do ${fixture.isUserHome ? userT.name : oppT.name}`];
    } else {
      comp = "Sem jogo marcado";
      parts = [next ? "" : "Temporada sem partidas pela frente"];
    }
    band.classList.add("comp-themed");
    band.dataset.compTheme = getCompetitionTheme(comp);
    const when = fifaToday ? matchDayOf(info) : next?.dateISO;
    const tag = isToday && (fifaToday || next) ? "HOJE" : when ? `${dayLabel(when)} · ${days === 1 ? "amanhã" : `em ${days} dias`}`.toUpperCase() : "";
    band.innerHTML = `<b>${esc(comp)}</b>${parts.filter(Boolean).map((t) => `<i>·</i><span>${esc(t)}</span>`).join("")}${tag ? `<span class="hj${isToday ? "" : " fut"}">${esc(tag)}</span>` : ""}`;
  }
  if (!fixture || fifaToday) {
    if (home) home.innerHTML = `<div class="pn-tm"><span class="mx-crest">${getTeamLogoHTML(myTeam, "", 60)}</span><div><h2>${esc(myTeam)}</h2><small>${fifaToday ? "Elenco liberado para as seleções" : "Aguardando a próxima partida"}</small></div></div>`;
    if (away) away.innerHTML = "";
    if (venue) venue.innerHTML = fifaToday ? "×<small>Data FIFA</small>" : "";
    if (fav) fav.innerHTML = "";
    return;
  }
  const left = fixture.isUserHome;
  const [h, a] = left ? [userT, oppT] : [oppT, userT];
  if (home) home.innerHTML = teamHtml(h, false);
  if (away) away.innerHTML = teamHtml(a, true);
  if (venue) venue.innerHTML = `×<small>${left ? "em casa" : "fora de casa"}</small>`;
  if (fav) {
    const [ph, pa] = favoritism(h.avg, a.avg);
    const seg = (t, p) => `<${t.side === "user" ? "u" : "i"} style="width:${p}%"></${t.side === "user" ? "u" : "i"}>`;
    const short = (t) => esc(shortClubName(t.name));
    fav.innerHTML = `<span class="fl">Favoritismo <em>· pela força do elenco e o mando de campo</em></span><span title="${esc(h.name)}">${short(h)} <small>${ph}%</small></span><div class="tr" role="img" aria-label="${esc(`${h.name} ${ph}%, ${a.name} ${pa}%`)}">${seg(h, ph)}${seg(a, pa)}</div><span title="${esc(a.name)}"><small>${pa}%</small> ${short(a)}</span>`;
  }
}

/** Preenche o Painel inteiro com os dados do save. */
export async function renderPainel(info) {
  if (typeof document === "undefined" || !info?.currentDate) return;
  const cal = info.calendarType || "eu";
  const fifaCal = info.calendarType || "europe";
  const myTeam = normalizeTeamName(info.teamName) || "Seu Time";
  const leagueData = await Storage.getLeagueData();
  const teamFile = info.teamFile;
  const active = leagueData && !leagueData.finished && teamFile;
  const schedule = active ? buildUserSeasonSchedule(leagueData, teamFile, info) : [];
  const next = active ? getNextUserFixture(leagueData, teamFile, info) : null;
  // Próximo compromisso: Data FIFA (a janela aberta ou a do calendário) ou jogo.
  const fifaToday = fifaEventOf(info, fifaCal);
  const fifaLabel = fifaToday ? fifaPlayLabel(info, fifaToday) : null;
  const fixture = active && !fifaToday ? describeFixture(leagueData, teamFile, info) : null;

  // Times do próximo jogo: os mesmos onze e a mesma conta de favoritismo do pré-jogo.
  const titulares = squad.filter((p) => p && p.status === "titular" && p.group !== "B").slice(0, 11);
  const formation = (await Storage.getCurrentFormation()) || info.specialty || "4-3-3";
  const userXI = startingElevenFor(titulares, formation, formations).filter(Boolean);
  const avg = (xi, side) => (xi.length ? xi.reduce((s, p) => s + ovrOf(p, side), 0) / xi.length : 0);
  let userT = null;
  let oppT = null;
  if (fixture) {
    const opponent = await opponentOf(fixture.opponentId, leagueData);
    const oppXI = smartAssignToSlots(opponent.squad || [], inferFormation(opponent.squad)).filter(Boolean);
    userT = { side: "user", name: myTeam, avg: avg(userXI, "user"), pos: teamPosition(leagueData, teamFile), results: lastResults(leagueData, teamFile) };
    oppT = { side: "opp", name: normalizeTeamName(opponent.name), avg: avg(oppXI, "opp"), pos: teamPosition(leagueData, fixture.opponentId), results: lastResults(leagueData, fixture.opponentId) };
  }
  nextMatchHtml({ fixture, next, info, userT, oppT, fifaToday, myTeam });

  // Botão amarelo do cabeçalho. Dia do jogo: "Jogar · Vitória × Vasco · fora",
  // como na maquete. Antes dele: "Continuar · faltam 3 dias · Vitória × Vasco"
  // (passa um dia) e, ao lado, o "Ir até o jogo".
  const playDay = isMatchDay(info);
  const daysLeft = daysUntilMatch(info);
  const playLabel = document.getElementById("headerPlayLabel");
  // Data FIFA: "Simular · evento · etapa" ("Jogar" se a sua seleção joga a etapa).
  if (playLabel) playLabel.textContent = playDay ? (fifaLabel ? fifaLabel.verb : "Jogar") : "Continuar";
  const playMatch = document.getElementById("headerPlayMatch");
  if (playMatch) {
    const short = (n) => esc(shortClubName(n));
    const what = fifaToday
      ? `${esc(shortEvent(fifaToday.name))}${fifaLabel?.step ? ` · ${esc(fifaLabel.step)}` : ""}`
      : fixture
        ? `${short(fixture.isUserHome ? userT.name : oppT.name)} × ${short(fixture.isUserHome ? oppT.name : userT.name)}`
        : "";
    playMatch.innerHTML = playDay
      ? fifaToday
        ? ` · ${what}`
        : fixture
          ? ` · ${what} <em>· ${fixture.isUserHome ? "casa" : "fora"}</em>`
          : ""
      : ` · ${daysLeftText(daysLeft)}${what ? ` · ${what}` : ""}`;
  }
  const playBtn = document.getElementById("simulateMatchBtn");
  if (playBtn) {
    const target = fifaToday ? fifaToday.name : fixture ? `o jogo contra ${oppT.name}` : "o próximo jogo";
    const spoken = !playDay
      ? `Continuar: avançar um dia. ${daysLeftText(daysLeft).replace(/^f/, "F")} para ${target}`
      : fifaToday
        ? `${fifaLabel?.verb || "Jogar"}: ${fifaToday.name}${fifaLabel?.step ? `, ${fifaLabel.step}` : ""}`
        : fixture
          ? `Jogar contra ${oppT.name}, ${fixture.isUserHome ? "em casa" : "fora de casa"}`
          : "Jogar a próxima partida";
    playBtn.setAttribute("aria-label", spoken);
    playBtn.title = spoken;
  }
  const skipBtn = document.getElementById("headerSkipToMatchBtn");
  if (skipBtn) {
    skipBtn.hidden = playDay;
    const spoken = `Ir até o jogo (${dayLabel(matchDayOf(info))}); para antes se algo pedir a sua decisão`;
    skipBtn.setAttribute("aria-label", spoken);
    skipBtn.title = spoken;
  }

  // Antes da partida
  const before = document.getElementById("dashBefore");
  if (before) {
    const history = (await Storage.getMatchHistory()) || [];
    const last = history.filter((h) => h && Number.isFinite(Number(h.userScore))).slice(-1)[0];
    const lastTxt = last
      ? `Último jogo: ${esc(normalizeTeamName(last.home))} ${last.isHome ? last.userScore : last.oppScore} × ${last.isHome ? last.oppScore : last.userScore} ${esc(normalizeTeamName(last.away))}`
      : "Primeiro jogo da carreira";
    before.innerHTML = `<h4>Antes da partida <em>${lastTxt}</em></h4>${beforeItems(squad, userXI).join("")}`;
  }

  // Depois da partida
  const after = document.getElementById("dashAfter");
  if (after) {
    const rows = [];
    // Na Data FIFA a "partida" é a etapa: depois dela vem o próximo jogo do clube.
    const following = fifaToday ? next : schedule.find((it) => !it.played && next && it.key !== next.key && it.dateNum > next.dateNum);
    rows.push(
      following
        ? item("", `Próximo: <b>${esc(normalizeTeamName(following.homeName))} × ${esc(normalizeTeamName(following.awayName))}</b>`, `${dayLabel(following.dateISO)} · ${following.isHome ? "casa" : "fora"}`)
        : item("", "Próximo: <b>sem jogo marcado</b>", ""),
    );
    const fifa = nextFifaStart(info.currentDate, fifaCal);
    const nation = resolveNation(info.nationalTeam);
    if (fifa) {
      rows.push(
        nation
          ? item("", `Seleção: <b>${esc(nation.name)}</b> · ${esc(shortEvent(fifa.ev.name))}`, dayLabel(fifa.iso))
          : item("", `Data FIFA: <b>${esc(shortEvent(fifa.ev.name))}</b>`, dayLabel(fifa.iso)),
      );
    }
    const win = windowStatus(info.currentDate, cal);
    rows.push(item("", `Janela de transferências${win.open ? "" : " fechada"}`, win.label));
    after.innerHTML = `<h4>Depois da partida</h4>${rows.join("")}`;
  }

  // Confiança: variação desde o último jogo pelo retrato salvo antes do resultado.
  const confidence = getConfidence(info);
  const gauges = document.getElementById("dashConfidenceGauges");
  if (confidence && gauges) {
    const snap = info.confidenceBeforeLastMatch;
    const d = (now, was) => (Number.isFinite(Number(was)) ? now - Number(was) : null);
    const mood = getClubMood(info);
    gauges.innerHTML = MOOD_GROUPS.map(({ key, label }) => gaugeHtml(label, mood[key], snap ? d(mood[key], snap[key]) : null)).join("");
    gauges.title = confidence.last?.message || "";
    const ult = document.getElementById("dashConfidenceUltimato");
    if (ult) ult.hidden = !isUltimatoActive(info);
  }

  // Finanças
  const fin = document.getElementById("dashFinance");
  if (fin) {
    const lastHome = (info.transactions || []).filter((t) => t && t.category === "matchday" && t.type === "revenue").slice(-1)[0];
    fin.innerHTML = `<div class="pn-kv"><span>Renda do último jogo em casa</span><b class="${lastHome ? "up" : "na"}">${lastHome ? formatMoney(lastHome.amount) : "—"}</b></div><div class="pn-kv"><span>Saldo em caixa</span><b>${formatMoney(info.budget || 0)}</b></div><div class="pn-kv"><span>Folha salarial</span><b>${formatMoney(calculateMonthlyPayroll(squad))}<small>/mês</small></b></div>`;
  }

  // Calendário do mês pela agenda única da liga
  const grid = document.getElementById("calendarGrid");
  const title = document.getElementById("calendarMonthTitle");
  if (grid) {
    const c = calendarHtml({ currentDate: info.currentDate, calendarType: cal, schedule, nextKey: next?.key, matchDate: matchDayOf(info) });
    grid.innerHTML = c.html;
    grid.style.setProperty?.("--rows", String(c.rows));
    if (title) title.innerText = c.title;
    const leg = document.getElementById("calendarLegend");
    const d0 = parseGameDate(info.currentDate);
    const anyWindow = isTransferWindowOpen(toGameDateStr(new Date(d0.getFullYear(), d0.getMonth(), 1, 12)), cal);
    if (leg) leg.innerHTML = legendHtml(c.used, schedule, anyWindow);
  }
  import("./teams.js").then((m) => m.loadBadgesLazy?.()).catch(() => {});
}
