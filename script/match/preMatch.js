// Pré-jogo (rodada 2, A5): abre ao clicar em JOGAR, antes de a partida existir.
// Não sorteia nada: o adversário vem de loadOpponentData (determinístico) e o
// mesmo objeto é entregue à partida em "Começar partida".
import { squad, formations, matchInfo } from "../core/appCore.js";
import { Storage } from "../core/appStorage.js";
import { getNextUserFixture, getNationalCupName, buildUserSeasonSchedule } from "../league/leagueMain.js";
import { getLeagueDisplayName } from "../core/leagueCatalog.js";
import { loadOpponentData } from "./matchEngine.js";
import { getTacticalPositions, startingElevenFor, smartAssignToSlots, inferFormation, rivalPlan, PLAYSTYLE_LABELS } from "../simulation/simTactics.js";
export { inferFormation };
import { fifaEventOf } from "../international/fifaWindow.js";
import { matchDayOf } from "../core/dayClock.js";
import { getNationByCode } from "../international/nationsData.js";
import { getNationCrestHTML, getTeamLogoHTML } from "../ui/uiGraphics.js";
import { renderOvrBadge } from "../ui/cardComponents.js";
import { escapeHtml, formatGameDate, formatPitchShortName, normalizeStr } from "../core/appUtils.js";
import { switchMainView } from "../ui/uiMain.js";
import { getCompetitionTheme } from "../ui/competitionTheme.js";

/**
 * Jogo da vez pela fonte única do calendário, no formato que o pré-jogo mostra.
 * null quando não há jogo oficial ativo (amistoso segue direto para a partida).
 */
export function describeFixture(leagueData, myTeamId, coachInfo) {
  if (!leagueData) return null;
  const next = getNextUserFixture(leagueData, myTeamId, coachInfo);
  if (!next || !next.isCurrentActive || next.match?.played) return null;
  const { type, match } = next;
  const isUserHome = match.home === myTeamId;
  const userDiv = leagueData.divisions?.find((d) => d.table?.some((t) => t.isUser)) || leagueData;
  let competition;
  let phase;
  let aggregate = null;
  if (type === "league") {
    competition = userDiv?.name ? getLeagueDisplayName(userDiv.name) : "Campeonato Nacional";
    const total = userDiv?.rounds?.length || 0;
    phase = total ? `Rodada ${leagueData.currentRound} de ${total}` : `Rodada ${leagueData.currentRound}`;
  } else if (type === "cup") {
    const cup = leagueData.cup;
    competition = cup?.name || (userDiv?.name ? getNationalCupName(userDiv.name) : "") || "Copa Nacional";
    phase = phaseLabel(cup?.phaseNames?.[cup.currentPhaseIndex]);
    // Volta: mesma regra do motor (fase ímpar que não é a final).
    const idx = cup?.currentPhaseIndex ?? 0;
    const isFinal = idx === (cup?.phaseNames?.length || 9) - 1;
    if (!isFinal && idx % 2 === 1) aggregate = aggregateOf(cup.phases?.[idx - 1], match);
  } else {
    const cont = leagueData.continentalCup;
    competition = cont?.name || "Torneio Continental";
    phase = phaseLabel(cont?.phaseNames?.[cont.currentPhaseIndex]);
    const idx = cont?.currentPhaseIndex ?? 0;
    const isFinal = idx === (cont?.phaseNames?.length || 10) - 1;
    if (idx >= 3 && !isFinal && (idx - 3) % 2 === 1) aggregate = aggregateOf(cont.phases?.[idx - 4], match);
  }
  return {
    type,
    match,
    isUserHome,
    opponentId: isUserHome ? match.away : match.home,
    competition,
    phase,
    aggregate,
  };
}

// Placar da ida na ordem do jogo de volta (mandante da volta primeiro).
export function aggregateOf(idaPhase, match) {
  const ida = (idaPhase || []).find(
    (m) => (m.home === match.home && m.away === match.away) || (m.home === match.away && m.away === match.home),
  );
  if (!ida || !Number.isFinite(ida.homeScore) || !Number.isFinite(ida.awayScore)) return null;
  return ida.home === match.home ? `${ida.homeScore}x${ida.awayScore}` : `${ida.awayScore}x${ida.homeScore}`;
}

// "Oitavas (Ida)" vira "Oitavas, ida", como na barra da Liga.
function phaseLabel(name) {
  const m = String(name || "").match(/^(.*?)\s*\((Ida|Volta)\)$/i);
  return m ? `${m[1]}, ${m[2].toLowerCase()}` : String(name || "");
}

/**
 * Onde cada nó fica no campo horizontal (em %): mandante na metade esquerda
 * atacando para a direita, visitante espelhado. slot.x = profundidade, slot.y = largura.
 */
export function nodeSpot(slot, isLeftSide) {
  const depth = Math.max(18, Math.min(92, Number(slot?.x) || 50));
  const width = Math.max(10, Math.min(90, Number(slot?.y) || 50));
  // Goleiro junto do gol; linha de 18 a 92 de profundidade ocupa o resto da metade.
  const isGk = slot?.pos === "GOL" || slot?.pos === "GL";
  const left = isGk ? 6 : 13 + ((depth - 18) / 74) * 33;
  const top = 9 + ((width - 10) / 80) * 82;
  return isLeftSide ? { left, top } : { left: 100 - left, top: 100 - top };
}

// Mesmo campo que a partida lê: rating no seu time, ovr no adversário.
export const ovrOf = (p, side) => Number(side === "user" ? p?.rating ?? p?.ovr : p?.ovr ?? p?.rating) || 0;
const energyColor = (e) => (e >= 70 ? "var(--mx-g)" : e >= 55 ? "var(--mx-y)" : "#e07b22");

function nodesHtml(players, slots, side, isLeftSide) {
  return players
    .map((p, i) => {
      if (!p) return "";
      const slot = slots[i] || { x: 50, y: 50, pos: p.aptitude?.[0] || "MC" };
      const { left, top } = nodeSpot(slot, isLeftSide);
      const ovr = ovrOf(p, side);
      const fit = Math.max(0, Math.min(100, Math.round(Number(p.fitness ?? 100))));
      const energy = side === "user" ? `<div class="mx-en" title="Energia ${fit}%"><i style="width:${fit}%;background:${energyColor(fit)}"></i></div>` : "";
      return `<div class="mx-pl${side === "user" ? "" : " aw"}" style="left:${left.toFixed(1)}%;top:${top.toFixed(1)}%" title="${escapeHtml(`${p.name} · ${slot.pos} · OVR ${ovr}`)}"><div class="mx-dot">${escapeHtml(slot.pos)}</div><div class="mx-tag"><span>${escapeHtml(formatPitchShortName(p.name))}</span>${renderOvrBadge(ovr, 0, "mx-ovr")}</div>${energy}</div>`;
    })
    .join("");
}

function teamNameById(leagueData, id) {
  const pools = [
    ...(leagueData?.divisions || [leagueData]).map((d) => d?.table || []),
    leagueData?.cup?.teams || [],
    leagueData?.continentalCup?.teams || [],
  ];
  for (const pool of pools) {
    const t = pool.find((x) => x.id === id);
    if (t?.name) return t.name;
  }
  return String(id || "").replace(/\.json$/, "");
}

const abbr = (name) => normalizeStr(name).replace(/[^a-z]/g, "").slice(0, 3).toUpperCase();

/**
 * Últimos jogos já disputados do time (A6), do mais recente ao mais antigo, pela
 * agenda de fonte única. Adversário de outra divisão: a agenda dele usa a divisão dele.
 */
export function lastResults(leagueData, teamId, n = 5) {
  if (!leagueData || !teamId) return [];
  const div = leagueData.divisions?.find((d) => d.table?.some((t) => t.id === teamId));
  const data = div ? { ...leagueData, divisions: [div] } : leagueData;
  return buildUserSeasonSchedule(data, teamId)
    .filter((it) => it.match?.played && Number.isFinite(it.match.homeScore) && Number.isFinite(it.match.awayScore))
    .sort((a, b) => b.dateNum - a.dateNum)
    .slice(0, n)
    .map(({ match: m, type }) => {
      const isHome = m.home === teamId;
      const gf = isHome ? m.homeScore : m.awayScore;
      const ga = isHome ? m.awayScore : m.homeScore;
      const oppName = teamNameById(leagueData, isHome ? m.away : m.home);
      return { result: gf > ga ? "V" : gf < ga ? "D" : "E", score: `${gf}x${ga}`, opp: abbr(oppName), oppName, type };
    });
}

/**
 * Favoritismo pela força dos onze (OVR médio) e o mando, sem sorteio: logística de
 * escala 7 com +2 de OVR para o mandante. Devolve [mandante, visitante] em %, somando 100.
 */
export const HOME_EDGE_OVR = 2;
export function favoritism(homeAvg, awayAvg, neutral = false) {
  const diff = (Number(homeAvg) || 0) + (neutral ? 0 : HOME_EDGE_OVR) - (Number(awayAvg) || 0);
  const home = Math.round(100 / (1 + Math.exp(-diff / 7)));
  return [home, 100 - home];
}

/** Posição do time na tabela da divisão dele; null sem tabela ou sem jogo disputado. */
export function teamPosition(leagueData, teamId) {
  const div = leagueData?.divisions?.find((d) => d.table?.some((t) => t.id === teamId));
  const table = div?.table || [];
  if (!table.length || !table.some((t) => (t.p || 0) > 0)) return null;
  const sorted = [...table].sort((a, b) => (b.pts || 0) - (a.pts || 0) || (b.w || 0) - (a.w || 0) || (b.gd || 0) - (a.gd || 0) || (b.gf || 0) - (a.gf || 0));
  const idx = sorted.findIndex((t) => t.id === teamId);
  return idx >= 0 ? idx + 1 : null;
}

const MONTHS = ["jan.", "fev.", "mar.", "abr.", "mai.", "jun.", "jul.", "ago.", "set.", "out.", "nov.", "dez."];
/** Último jogo do histórico real contra o adversário (mais recente), ou null. */
export function lastMeeting(history, oppName) {
  const games = (history || []).filter((h) => h && h.oppTeam === oppName && Number.isFinite(h.userScore) && Number.isFinite(h.oppScore));
  if (!games.length) return null;
  const g = games.reduce((a, b) => ((b.timestamp || 0) >= (a.timestamp || 0) ? b : a));
  // Jogos de seleção de saves antigos não têm isHome: vale o nome do mandante.
  const [hs, as] = g.isHome ?? g.home !== oppName ? [g.userScore, g.oppScore] : [g.oppScore, g.userScore];
  const m = String(g.date || "").match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return { home: g.home, away: g.away, homeScore: hs, awayScore: as, when: m ? `${MONTHS[Number(m[2]) - 1]} ${m[3]}` : String(g.date || "") };
}

const COMP_LABEL = { league: "Liga", cup: "Copa", continental: "Continental", fifa: "Seleções" };

const INJ_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 2.5h6v6.5h6.5v6H15v6.5H9V15H2.5V9H9z" fill="#e5484d"/></svg>`;

function formHtml(results) {
  if (!results.length) return `<div><h4 class="mx-h4">Últimos 5</h4><div class="mx-empty">Sem jogos na temporada</div></div>`;
  return `<div><h4 class="mx-h4">Últimos ${results.length}</h4><div class="mx-form">${results
    .map((r) => {
      const [a, b] = r.score.split("x");
      return `<div class="mx-fr" title="${escapeHtml(`${COMP_LABEL[r.type] || ""} · ${a} × ${b} contra ${r.oppName}`)}"><span class="mx-rs ${r.result}">${r.result}</span><span>${escapeHtml(r.oppName)}</span><span class="a">${a}</span><span class="x">×</span><span class="b">${b}</span></div>`;
    })
    .join("")}</div></div>`;
}

function outsHtml(squadList) {
  const outs = (squadList || []).filter((p) => p && (p.matchStatus === "injury" || p.matchStatus === "red"));
  if (!outs.length) return `<div><h4 class="mx-h4">Desfalques</h4><div class="mx-empty">Nenhum desfalque</div></div>`;
  return `<div><h4 class="mx-h4">Desfalques</h4><div class="mx-out">${outs
    .map((p) => {
      const injured = p.matchStatus === "injury";
      const games = Number(injured ? p.injuryGames : p.suspensionGames) || 0;
      const why = injured ? `lesão${games ? ` · ${games} ${games === 1 ? "jogo" : "jogos"}` : ""}` : "suspenso";
      return `<div>${injured ? `<span class="mx-ic">${INJ_SVG}</span>` : `<span class="mx-ycd red"></span>`}<span>${escapeHtml(p.name)}</span><em>${why}</em></div>`;
    })
    .join("")}</div></div>`;
}

export function teamColHtml(t) {
  const best = t.xi.reduce((a, p) => (ovrOf(p, t.side) > ovrOf(a, t.side) ? p : a), t.xi[0]);
  const avg = t.xi.length ? Math.round(t.xi.reduce((s, p) => s + ovrOf(p, t.side), 0) / t.xi.length) : 0;
  const alerts = t.alerts?.length ? `<div><h4 class="mx-h4">Antes de começar</h4><div class="mx-alr">${t.alerts.map((a) => `<div><i></i>${escapeHtml(a)}</div>`).join("")}</div></div>` : "";
  return `<div class="mx-id"><span class="mx-crest">${t.nation ? getNationCrestHTML(t.nation, 56) : getTeamLogoHTML(t.name, "", 56)}</span><div><h2 title="${escapeHtml(t.name)}">${escapeHtml(t.name)}</h2><small>${[t.role, PLAYSTYLE_LABELS[t.style] || (t.nation && t.style === "balanced" && "Equilibrado")].filter(Boolean).join(" · ")}</small>${t.side === "user" ? `<span class="mx-mine">${t.nation ? "SUA SELEÇÃO" : "SEU TIME"}</span>` : ""}</div><span class="mx-fm">${escapeHtml(t.formation)}</span></div>
<div class="mx-kvs"><div class="mx-kv"><span>OVR médio</span><b>${avg}</b></div><div class="mx-kv"><span>Destaque</span><b class="sm">${best ? `${escapeHtml(formatPitchShortName(best.name))} · ${ovrOf(best, t.side)}` : "—"}</b></div><div class="mx-kv"><span>Técnico</span><b class="sm${t.coach ? "" : " na"}">${escapeHtml(t.coach || "—")}</b></div><div class="mx-kv"><span>${t.nation ? "Ranking FIFA" : `Posição${t.pos ? "" : "<small>sem jogos na temporada</small>"}`}</span><b${t.pos ? "" : ' class="na"'}>${t.pos ? `${t.pos}º` : "—"}</b></div></div>
${alerts}${formHtml(t.results)}${outsHtml(t.squad)}`;
}

const AREAS_H = `<div class="mx-area l"></div><div class="mx-area r"></div>`;

let _opening = false;

export async function openPreMatch() {
  if (_opening) return;
  _opening = true;
  try {
    const startMatch = (opts) => import("../simulation/simMain.js").then((m) => m.openMatchSimulation(opts));
    const coachInfo = await Storage.getCoachInfo();
    const titulares = squad.filter((p) => p && p.status === "titular" && p.group !== "B").slice(0, 11);
    // Data FIFA, escalação incompleta e amistoso seguem o caminho de antes.
    if (fifaEventOf(coachInfo, coachInfo?.calendarType || "europe") || titulares.length < 11) {
      return startMatch();
    }
    const leagueData = await Storage.getLeagueData();
    const myTeamId = (await Storage.getCurrentTeamFile()) || "meu_time";
    const fixture = describeFixture(leagueData, myTeamId, coachInfo);
    if (!fixture) return startMatch();

    const opponent = await loadOpponentData(fixture.opponentId, leagueData);
    const formation = (await Storage.getCurrentFormation()) || coachInfo?.specialty || "4-3-3";
    await showPreMatch({
      coachInfo,
      fixture,
      opponent,
      formation,
      userName: matchInfo.home || coachInfo?.teamName || "Seu Time",
      homeXI: startingElevenFor(titulares, formation, formations),
      squadList: squad,
      user: { pos: teamPosition(leagueData, myTeamId), results: lastResults(leagueData, myTeamId) },
      opp: { pos: teamPosition(leagueData, fixture.opponentId), results: lastResults(leagueData, fixture.opponentId) },
      onAdjust: () => switchMainView("pitch"),
      onStart: () => startMatch({ opponent, opponentId: fixture.opponentId }),
    });
  } finally {
    _opening = false;
  }
}

/**
 * Pré-jogo da seleção do usuário (Data FIFA): a mesma tela do clube. ctx vem de
 * nationalMatch.js; onStart abre a partida.
 */
export async function openNationalPreMatch(ctx, coachInfo, onStart) {
  await showPreMatch({
    coachInfo,
    fixture: { competition: ctx.competition, phase: ctx.phase, aggregate: null, isUserHome: ctx.isUserHome },
    opponent: ctx.opponent,
    formation: ctx.formation,
    userName: ctx.userName,
    homeXI: ctx.squad.filter((p) => p.status === "titular"),
    style: ctx.style,
    neutral: ctx.neutral,
    meetings: ctx.meetings,
    board: ctx.formations,
    squadList: ctx.squad,
    user: { pos: ctx.rank?.pos ?? null, results: ctx.results, nation: getNationByCode(ctx.code) },
    opp: { pos: ctx.oppRank?.pos ?? null, results: ctx.oppResults, nation: getNationByCode(ctx.oppCode) },
    onAdjust: () => switchMainView("international", { tab: "team" }),
    onStart,
  });
}

async function showPreMatch({ coachInfo, fixture, opponent, formation, userName, homeXI, board = formations, squadList, user, opp, onAdjust, onStart, style = coachInfo?.playstyle || "possession", neutral = false, meetings = null }) {
  const national = Boolean(user.nation);
  const homeSlots = getTacticalPositions(formation, board);
  const left = fixture.isUserHome;
  // O mesmo plano que a partida usa para o rival: formação, vagas e estilo.
  const rival = rivalPlan((opponent.squad || []).slice(0, 11), homeXI, { rivalAtHome: !left, neutral, formation: opponent.formation });
  const oppFormation = rival.formation;
  const oppXI = opponent.formation ? opponent.squad : smartAssignToSlots(opponent.squad || [], oppFormation);
  const oppSlots = getTacticalPositions(oppFormation);

  const [homeName, awayName] = left ? [userName, opponent.name] : [opponent.name, userName];
  const band = document.getElementById("preMatchBand");
  if (band) {
    // Árbitro só no jogo e no banco: o pré-jogo não mostra.
    const parts = [
      fixture.phase,
      fixture.aggregate && `Agregado ${fixture.aggregate}`,
      formatGameDate(matchDayOf(coachInfo)),
      neutral && "Campo neutro",
      !national && `Estádio do ${homeName}`,
    ].filter(Boolean);
    band.classList.add("comp-themed");
    band.dataset.compTheme = getCompetitionTheme(fixture.competition);
    band.innerHTML = `<b>${escapeHtml(fixture.competition)}</b>${parts.map((t) => `<i>·</i><span>${escapeHtml(t)}</span>`).join("")}`;
  }

  const userXI = homeXI.filter(Boolean);
  const lowEnergy = userXI.filter((p) => Number(p.fitness ?? 100) < 70).length;
  const alerts = [
    lowEnergy && `${lowEnergy} ${lowEnergy === 1 ? "titular abaixo" : "titulares abaixo"} de 70% de energia`,
    ...userXI.filter((p) => Number(p.yellowCards) === 2).map((p) => `${formatPitchShortName(p.name)} pendurado com 2 amarelos`),
  ].filter(Boolean);
  const userTeam = {
    side: "user", name: userName, role: neutral ? "Campo neutro" : left ? "Mandante" : "Visitante", formation, style, xi: userXI,
    coach: coachInfo?.name || "", alerts, squad: squadList, ...user,
  };
  const oppTeam = {
    side: "opp", name: opponent.name, role: neutral ? "Campo neutro" : left ? "Visitante" : "Mandante", formation: oppFormation, style: rival.style, xi: oppXI.filter(Boolean),
    coach: opponent.coach || "", alerts: [], squad: opponent.squad, ...opp,
  };
  const homeCol = document.getElementById("preMatchHomeCol");
  const awayCol = document.getElementById("preMatchAwayCol");
  if (homeCol) homeCol.innerHTML = teamColHtml(left ? userTeam : oppTeam);
  if (awayCol) awayCol.innerHTML = teamColHtml(left ? oppTeam : userTeam);

  const avgOf = (t) => (t.xi.length ? t.xi.reduce((sum, p) => sum + ovrOf(p, t.side), 0) / t.xi.length : 0);
  const [homeT, awayT] = left ? [userTeam, oppTeam] : [oppTeam, userTeam];
  const [pHome, pAway] = favoritism(avgOf(homeT), avgOf(awayT), neutral);
  const fav = document.getElementById("preMatchFav");
  if (fav) {
    fav.innerHTML = `<span class="fl">Favoritismo <em>· pela força do elenco${neutral ? "" : " e o mando de campo"}</em></span><span title="${escapeHtml(homeName)}">${escapeHtml(homeName)} <small>${pHome}%</small></span><div class="tr" role="img" aria-label="${escapeHtml(`${homeName} ${pHome}%, ${awayName} ${pAway}%`)}"><i style="width:${pHome}%"></i><u style="width:${pAway}%"></u></div><span title="${escapeHtml(awayName)}"><small>${pAway}%</small> ${escapeHtml(awayName)}</span>`;
  }
  const h2hEl = document.getElementById("preMatchH2H");
  if (h2hEl) {
    // Seleção tem histórico próprio; jogos dela em saves antigos ainda estão no do clube.
    const club = (await Storage.getMatchHistory()) || [];
    const meet = lastMeeting(national ? [...club.filter((h) => h?.compType === "fifa").map((h) => ({ ...h, timestamp: 0 })), ...(meetings || [])] : club.filter((h) => h?.compType !== "fifa"), opponent.name);
    h2hEl.innerHTML = meet
      ? `Último confronto · ${escapeHtml(meet.when)} · <b>${escapeHtml(meet.home)} ${meet.homeScore} × ${meet.awayScore} ${escapeHtml(meet.away)}</b>`
      : `Sem confronto anterior entre ${escapeHtml(homeName)} e ${escapeHtml(awayName)}`;
  }
  const pitch = document.getElementById("preMatchPitch");
  if (pitch) {
    pitch.innerHTML =
      AREAS_H +
      nodesHtml(homeXI, homeSlots, "user", left) +
      nodesHtml(oppXI, oppSlots, "opp", !left);
  }
  const adjustBtn = document.getElementById("preMatchAdjustBtn");
  if (adjustBtn) adjustBtn.onclick = onAdjust;

  const startBtn = document.getElementById("preMatchStartBtn");
  const backBtn = document.getElementById("preMatchBackBtn");
  if (startBtn) {
    startBtn.disabled = false;
    startBtn.onclick = () => {
      startBtn.disabled = true;
      // Se a partida não abrir (erro ou abertura em curso), o botão volta a valer.
      Promise.resolve(onStart())
        .catch((err) => console.error("[PréJogo] Falha ao abrir a partida:", err))
        .finally(() => { startBtn.disabled = false; });
    };
  }
  if (backBtn) backBtn.onclick = () => switchMainView("dashboard");
  switchMainView("prematch");
  import("../ui/teams.js").then((m) => m.loadBadgesLazy?.()).catch(() => {});
}
