// Tela Prancheta (maquete v2 de 29/12): Time à esquerda, campo e reservas no meio, Jogador
// ou comparação à direita. As contas ficam em tactics/boardModel.js.
import {
  squad,
  formations,
  defaultFormations,
  performSwap,
  setPlayerSquadGroup,
  ensureCaptain,
  resetFormationAlignment,
  saveToLocal,
  saveTacticsToLocal,
} from "../core/appCore.js";
import { Storage } from "../core/appStorage.js";
import { eligibleStarters, countPrincipal, PRINCIPAL_MAX } from "../core/squadGroups.js";
import { escapeHtml } from "../core/appUtils.js";
import { formatNationalityPt } from "../core/i18nPtBr.js";
import { PLAYSTYLE_LABELS } from "../simulation/simTactics.js";
import { autoFillTeam, swapTitulares, toVisualPitchCoords, fromVisualPitchCoords } from "../tactics/pitchTactics.js";
import {
  mainPos, zoneOf, roleOf, fitAt, isOut, energyOf, ovrOf, ovrAt, physicalFactor, formFactor, footFits,
  boardPowers, bestForSlot, bestSlotsFor, risersFor, boardAlerts, boardModifiers,
  boardTempo, leagueStars, teamAttributes,
  isAltered, baseSlots, moveSlot, nextTacticName, shortNames,
} from "../tactics/boardModel.js";
import { cardAttributes, displayPositionIndex } from "./cardComponents.js";
import { getFlag, getOvrBand, starRow } from "./uiGraphics.js";
import { leagueRivalsOvr } from "../league/leagueCore.js";
import { MATCH_TACTIC_DEFAULTS, normalizeMatchTactics, tacticsConflicts } from "../match/matchTactics.js";
import { addTacticOption } from "./tacticOptions.js";

const $ = (id) => document.getElementById(id);
const DELTA_MS = 3500;

// Estado só da tela: nada disto vai para o save.
let selectedId = null;
let compare = null; // { slot, rid }
let style = "possession";
let tactics = { ...MATCH_TACTIC_DEFAULTS };
let leagueOvr = null; // força média dos outros clubes da liga
let previous = null; // força antes da última mudança, para mostrar a diferença
let deltaUntil = 0;
let deltaTimer = null;
let drag = null;
let bound = false;
let names = new Map();
let previousFormation = null; // a da última vez que a tela foi desenhada

// ---------------------------------------------------------------- Formato
const nf = (x, d = 1) => (Math.round(x * 10 ** d) / 10 ** d).toFixed(d).replace(".", ",").replace("-", "−");
const signed = (x) => `${x >= 0.05 ? "+" : ""}${nf(x)}`;
const pct = (x) => `${Math.round(x * 100)}%`;
const band = (v) => `bd-o-${getOvrBand(v)}`;
const energyColor = (e) => (e >= 85 ? "#10e58c" : e >= 70 ? "#fbbf24" : "#ffb23e");
const short = (p) => names.get(p?.id) || p?.name || "";
const listName = (p) => (String(p.name).length <= 11 ? p.name : short(p));
const games = (n) => `${n} ${n === 1 ? "jogo" : "jogos"}`;
const suspended = (p) => p.matchStatus === "red";
const outGames = (p) => Number(suspended(p) ? p.suspensionGames : p.injuryGames) || 1;
const outText = (p) => `${suspended(p) ? "está suspenso" : "está lesionado"} (${games(outGames(p))})`;
const formOf = (p) => Math.max(-2, Math.min(2, Math.round(Number(p?.form) || 0)));
const footText = (p) => (p.foot ? String(p.foot).toLowerCase() : "");

const FORM_TEXT = { 2: "excelente", 1: "boa", 0: "normal", "-1": "ruim", "-2": "péssima" };
const FORM_ROT = { 2: -90, 1: -45, 0: 0, "-1": 45, "-2": 90 };
const formArrow = (f) =>
  `<svg class="bd-fa" viewBox="0 0 16 16" role="img" aria-label="Forma ${FORM_TEXT[f]}"><g transform="rotate(${FORM_ROT[f]} 8 8)"><path d="M3 8h9M9 4.5L12.5 8 9 11.5" fill="none" stroke="${f > 0 ? "#10e58c" : f < 0 ? "#ffb23e" : "#64748b"}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></g></svg>`;
const CHEVRON = `<svg class="bd-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const CHECK = `<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 6.5l2.5 2.5L10 3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const BATTERY = `<svg viewBox="0 0 10 10" aria-hidden="true"><rect x="1" y="3" width="7" height="4" rx="1" fill="none" stroke="currentColor" stroke-width="1.3"/><rect x="2" y="4" width="2" height="2" fill="currentColor"/></svg>`;
const CROSS = `<svg class="bd-cross" viewBox="0 0 12 12" aria-hidden="true"><path d="M4.5 1h3v3.5H11v3H7.5V11h-3V7.5H1v-3h3.5z" fill="currentColor"/></svg>`;
const RED_CARD = `<i class="bd-redcard" aria-hidden="true"></i>`;

// ---------------------------------------------------------------- Leitura do elenco
const formationName = () => $("formationSelect")?.value || "4-3-3";
const slotsNow = () => formations[formationName()] || formations["4-3-3"] || Object.values(formations)[0] || [];
const lineup = () => {
  const xi = eligibleStarters(squad);
  return slotsNow().map((_, i) => xi[i] || null);
};
const byId = (id) => squad.find((p) => p && p.id === id) || null;
const slotOf = (id) => lineup().findIndex((p) => p?.id === id);
const teamB = () => squad.filter((p) => p && p.group === "B");
const reserves = () => {
  const on = new Set(lineup().filter(Boolean).map((p) => p.id));
  return squad
    .filter((p) => p && p.group !== "B" && !on.has(p.id))
    .sort((a, b) => displayPositionIndex(mainPos(a)) - displayPositionIndex(mainPos(b)) || ovrOf(b) - ovrOf(a));
};

// ---------------------------------------------------------------- Campo
const ZONES = [
  ["GOL", 1, 1, 4, 1], ["LE", 1, 2, 1, 2], ["ME", 1, 4, 1, 2], ["PE", 1, 6, 1, 2], ["ZE", 2, 2, 1, 1],
  ["ZD", 3, 2, 1, 1], ["VOL", 2, 3, 2, 1], ["MC", 2, 4, 2, 1], ["MEI", 2, 5, 2, 1], ["SA", 2, 6, 2, 1],
  ["CA", 2, 7, 2, 1], ["LD", 4, 2, 1, 2], ["MD", 4, 4, 1, 2], ["PD", 4, 6, 1, 2],
];
const STRIPES = Array.from({ length: 12 }, (_, i) =>
  i % 2 ? `<rect x="${i * 8.75}" y="0" width="8.75" height="68" fill="#0f4330"/>` : "").join("");
const FIELD = `<svg class="bd-lines" viewBox="0 0 105 68" preserveAspectRatio="none" aria-hidden="true">${STRIPES}<g fill="none" stroke="#ffffff" stroke-opacity=".22" stroke-width=".35"><rect x="2" y="2" width="101" height="64"/><line x1="52.5" y1="2" x2="52.5" y2="66"/><ellipse cx="52.5" cy="34" rx="9.15" ry="9.15"/><rect x="2" y="13.85" width="16.5" height="40.3"/><rect x="86.5" y="13.85" width="16.5" height="40.3"/><rect x="2" y="24.85" width="5.5" height="18.3"/><rect x="97.5" y="24.85" width="5.5" height="18.3"/><path d="M18.5 26.7a9.15 9.15 0 0 1 0 14.6M86.5 26.7a9.15 9.15 0 0 0 0 14.6"/><rect x=".6" y="30.3" width="1.4" height="7.4"/><rect x="103" y="30.3" width="1.4" height="7.4"/></g><g fill="#ffffff" fill-opacity=".33"><circle cx="52.5" cy="34" r=".5"/><circle cx="13" cy="34" r=".4"/><circle cx="92" cy="34" r=".4"/></g></svg>`;
const ZONE_GRID = `<div class="bd-zones" aria-hidden="true">${ZONES.map(([z, r, c, h, w]) =>
  `<div class="bd-zone" data-z="${z}" style="grid-row:${r}/span ${h};grid-column:${c}/span ${w}">${z}</div>`).join("")}</div>`;
const LEGEND = `<div class="bd-legend" aria-hidden="true"><span><i class="ok"></i>posição dele · 100%</span><span><i class="mid"></i>mesma linha · 85%</span><span><i class="far"></i>outra linha · 65%</span></div>`;
const ATTACK = `<div class="bd-atk">ATAQUE<svg viewBox="0 0 16 10" aria-hidden="true"><path d="M1 5h13M10 1l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></div>`;
const RING = 2 * Math.PI * 20.5;
const energyRing = (e) =>
  `<svg viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="20.5" fill="none" stroke="#ffffff" stroke-opacity=".1" stroke-width="3"/><circle cx="22" cy="22" r="20.5" fill="none" stroke="${energyColor(e)}" stroke-width="3" stroke-linecap="round" stroke-dasharray="${((RING * e) / 100).toFixed(2)} ${RING.toFixed(2)}" transform="rotate(-90 22 22)"/></svg>`;

/** Nome em cima do círculo quando o vizinho da frente está na mesma altura e cobriria o nome. */
function labelAbove(i, slots) {
  const a = toVisualPitchCoords(slots[i].t, slots[i].l);
  return slots.some((s, j) => {
    if (j === i) return false;
    const b = toVisualPitchCoords(s.t, s.l);
    const dx = b.l - a.l;
    return Math.abs(b.t - a.t) < 6 && dx < 13 && (dx > 0 || (dx === 0 && j > i));
  });
}

function nodeHtml(p, i, slot, slots) {
  const zone = zoneOf(slot);
  const up = labelAbove(i, slots) ? " lbu" : "";
  const at = toVisualPitchCoords(slot.t, slot.l);
  const pos = `style="left:${at.l}%;top:${at.t}%"`;
  if (!p) {
    return `<div class="bd-nd empty${up}" data-slot="${i}" tabindex="0" role="button" aria-label="Vaga vazia na ${zone}" ${pos}><div class="bx"><div class="rg"><span class="ov">?</span></div><div class="lb"><i class="zp">${zone}</i><span>Vaga vazia</span></div></div></div>`;
  }
  const fit = fitAt(p, zone);
  const v = ovrAt(p, zone);
  const energy = energyOf(p);
  const form = formOf(p);
  const on = selectedId === p.id || compare?.slot === i;
  const out = isOut(p) ? `, ${outText(p)}` : "";
  return `<div class="bd-nd${up}${fit < 1 ? " bad" : ""}${on ? " sel" : ""}${out ? " out" : ""}" data-slot="${i}" tabindex="0" role="button" aria-pressed="${on}" aria-label="${escapeHtml(p.name)}, ${zone}, OVR ${v} na vaga, rende ${pct(fit)}, energia ${energy}%${out}" ${pos}><div class="bx"><div class="rg">${energyRing(energy)}<span class="ov ${band(v)}">${v}</span>${p.captain ? '<span class="cpt" title="Capitão">C</span>' : ""}${form ? `<span class="fm">${formArrow(form)}</span>` : ""}${fit < 1 ? `<span class="pc" title="Rendimento na posição">${pct(fit)}</span>` : ""}</div><div class="lb"><i class="zp">${zone}</i><span>${escapeHtml(short(p))}</span></div></div></div>`;
}

function drawPitch(xi, slots) {
  const pitch = $("pitch");
  if (pitch) pitch.innerHTML = FIELD + ZONE_GRID + LEGEND + ATTACK + xi.map((p, i) => nodeHtml(p, i, slots[i], slots)).join("");
}

// ---------------------------------------------------------------- Reservas
const strongest = (p) => cardAttributes(p).slice().sort((a, b) => b.val - a.val).slice(0, 2);

function reserveHtml(p) {
  const energy = energyOf(p);
  const on = selectedId === p.id || compare?.rid === p.id;
  const line = isOut(p)
    ? `<span class="l2${suspended(p) ? "" : " dn"}">${suspended(p) ? RED_CARD : CROSS}${suspended(p) ? "Suspenso" : "Lesionado"} · ${games(outGames(p))}</span>`
    : `<span class="l2"><span style="color:${energyColor(energy)}" title="Energia">${energy}%</span>${formArrow(formOf(p))}<span class="fo">${strongest(p).map((a) => `<span>${escapeHtml(a.label)}<b>${a.val}</b></span>`).join("")}</span></span>`;
  return `<div class="bd-rs${isOut(p) ? " off" : ""}${on ? " sel" : ""}" data-rid="${p.id}" tabindex="0" role="button" aria-pressed="${on}" aria-label="${escapeHtml(p.name)}, ${mainPos(p)}, OVR ${ovrOf(p)}${isOut(p) ? `, ${outText(p)}` : ""}" title="${escapeHtml(p.name)}"><span class="l1"><span class="bd-ps">${mainPos(p)}</span><span class="nm">${escapeHtml(listName(p))}</span><span class="bd-ob ${band(ovrOf(p))}">${ovrOf(p)}</span></span>${line}</div>`;
}

function drawReserves(list) {
  const el = $("boardReserves");
  if (!el) return;
  const out = list.filter(isOut);
  el.innerHTML = `<div class="bd-rh">RESERVAS <b>${list.length}</b>${out.length ? `<button type="button" class="bd-lk wa" data-sel="${out[0].id}" title="Ver quem do Time B pode subir no lugar">· ${out.length} fora do próximo jogo</button>` : ""}<span class="k">Solte um reserva sobre um titular para trocar</span></div><div class="bd-rgrid">${list.length ? list.map(reserveHtml).join("") : '<div class="bd-ok">Nenhum reserva no Principal. Suba alguém do Time B no Elenco.</div>'}</div>`;
}

// ---------------------------------------------------------------- Coluna Time
function powerRow(key, label, w) {
  const v = w[key];
  const b = w.base?.[key] ?? v;
  const lo = Math.min(100, v, b);
  const hi = Math.min(100, Math.max(v, b));
  const d = previous && Date.now() < deltaUntil ? v - previous[key] : 0;
  return `<div class="bd-pw"><span class="k">${label}</span><span class="bar"><i style="width:${lo}%"></i>${hi - lo > 0.05 ? `<u class="${v < b ? "less" : ""}" style="left:${lo}%;width:${hi - lo}%"></u>` : ""}</span><span class="v">${nf(v)}</span><span class="dl ${d > 0 ? "up" : "dn"}">${Math.abs(d) >= 0.05 ? signed(d) : ""}</span></div>`;
}

const ALERTS = {
  out: (a) => ["w", "!", `${outText(a.player)}`, "Não pode jogar: toque para trocar"],
  position: (a) => ["w", "!", `na ${a.zone} rende ${pct(a.fit)}`, `É ${mainPos(a.player)}`],
  energy: (a) => ["o", BATTERY, `com ${a.energy}% de energia`, `Físico ${pct(physicalFactor(a.player))}`],
  foot: (a) => ["i", "i", `é ${footText(a.player)} na ${a.zone}`, "Sem o bônus de pé"],
};

const POWER_KEYS = [["Gol", "gk"], ["Defesa", "def"], ["Meio", "control"], ["Ataque", "atk"]];
const TACTICS = [
  ["posture", "Postura", [["defensive", "Defensiva"], ["balanced", "Equilibrada"], ["offensive", "Ofensiva"]]],
  ["pressure", "Pressão", [["low", "Baixa"], ["medium", "Média"], ["high", "Alta"]]],
  ["rhythm", "Ritmo", [["low", "Baixo"], ["normal", "Normal"], ["high", "Alto"]]],
];
const averageOvr = (xi) => {
  const on = xi.filter(Boolean);
  return on.length ? on.reduce((sum, p) => sum + ovrOf(p), 0) / on.length : 0;
};

function drawTeam(xi, slots) {
  const w = boardPowers(xi, slots, style);
  const name = formationName();
  const altered = isAltered(slots, defaultFormations[name]);
  const arrange = $("arrangeBtn");
  if (arrange) arrange.disabled = !altered;
  const drawing = $("boardDrawing");
  if (drawing) {
    drawing.innerHTML = altered ? '<span class="wa">desenho alterado</span>' : "arraste para mudar vagas";
  }
  const styleEl = $("boardStyle");
  if (styleEl) {
    styleEl.innerHTML = Object.entries(PLAYSTYLE_LABELS)
      .map(([k, label]) => `<button type="button" data-style="${k}" aria-pressed="${style === k}" class="${style === k ? "on" : ""}">${label}</button>`)
      .join("");
  }
  const tacticsEl = $("boardTactics");
  if (tacticsEl) {
    tacticsEl.innerHTML = TACTICS.map(([key, label, options]) =>
      `<div class="bd-tc" role="group" aria-label="${label}"><span>${label}</span><div class="bd-seg s3">${options.map(([value, text]) =>
        `<button type="button" data-tactic="${key}:${value}" aria-pressed="${tactics[key] === value}" class="${tactics[key] === value ? "on" : ""}">${text}</button>`).join("")}</div></div>`).join("");
  }
  const power = $("boardPower");
  if (power) {
    const avg = averageOvr(xi);
    const stars = leagueStars(avg, leagueOvr);
    const tempo = boardTempo(w, style, tactics);
    power.innerHTML = `<div class="bd-h" title="Média dos titulares, com a forma de hoje">OVR MÉDIO <b class="bd-avg">${nf(avg)}</b>${
      stars ? `<span class="x bd-st" title="3 estrelas é a média dos outros clubes da liga (${nf(leagueOvr)}). Cada meia estrela vale 1,5 de OVR.">${starRow(stars, 16)}na liga</span>` : ""}</div>${
      POWER_KEYS.map(([label, key]) => powerRow(key, label, w)).join("")}<div class="bd-chn" title="A mesma conta do jogo. Formação, estilo, postura, pressão e ritmo juntos. ×1,00 é o normal."><span>Você cria <b>×${nf(tempo.own, 2)}</b></span><span>Rival <b>×${nf(tempo.rival, 2)}</b></span><span>Cansaço <b>×${nf(tempo.drain, 2)}</b></span></div>`;
  }
  const alertsEl = $("boardAlerts");
  if (alertsEl) {
    const list = boardAlerts(xi, slots);
    const empty = xi.filter((p) => !p).length;
    const rows = list.slice(0, 2).map((a) => {
      const [tone, icon, text, tip] = ALERTS[a.kind](a);
      return `<button type="button" class="bd-ai" data-sel="${a.player.id}" title="${escapeHtml(tip)}"><span class="ic ${tone}">${icon}</span><span><b>${escapeHtml(short(a.player))}</b> ${escapeHtml(text)}</span></button>`;
    });
    // Quem não pode jogar vem primeiro e nunca sai para dar lugar à contradição de tática.
    const out = Math.min(2, list.filter((a) => a.kind === "out").length);
    const conflicts = tacticsConflicts(style, tactics);
    if (conflicts.length) {
      rows.splice(out, 0, `<button type="button" class="bd-ai" data-act="conflict" title="${escapeHtml(conflicts.join(" "))}"><span class="ic w">!</span><span>Contradição: <b>${escapeHtml(conflicts[0].split(":")[0].split(" com ")[1])}</b></span></button>`);
    }
    const total = list.length + (conflicts.length ? 1 : 0);
    rows.length = Math.min(rows.length, Math.max(out, empty ? 1 : 2));
    const hidden = total - rows.length;
    if (empty) rows.unshift(`<div class="bd-ok wa">${empty} ${empty === 1 ? "vaga vazia" : "vagas vazias"}: solte um reserva nela ou use Auto-escalar.</div>`);
    alertsEl.innerHTML = `<div class="bd-h">AVISOS<span class="x">${hidden > 0 ? `mais ${hidden}` : ""}</span></div><div class="bd-al">${rows.join("") || '<div class="bd-ok">Todos na posição, com o pé certo e energia boa.</div>'}</div>`;
  }
}

// ---------------------------------------------------------------- Coluna Jogador

function deltaText(before, after) {
  const rows = POWER_KEYS.map(([label, k]) => [label, after[k] - before[k]])
    .filter(([, d]) => Math.abs(d) >= 0.05)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .slice(0, 2);
  return rows.length
    ? rows.map(([label, d]) => `<span>${label}<i class="${d > 0 ? "up" : "dn"}">${signed(d)}</i></span>`).join("")
    : "<span>sem mudança</span>";
}

const suggestion = (attrs, aria, pos, title, v, detail) =>
  `<button type="button" class="bd-si" ${attrs} aria-label="${escapeHtml(aria)}"><span class="bd-ps">${pos}</span><b>${escapeHtml(title)}</b><span class="bd-ob ${band(v)}">${v}</span>${CHEVRON}<span class="dd">${detail}</span></button>`;

function suggestionsHtml(p, slot, zone, xi, slots) {
  if (isOut(p)) {
    const pos = mainPos(p);
    const why = suspended(p) ? `Cumpre ${games(outGames(p))} de suspensão.` : `Lesionado por ${games(outGames(p))}.`;
    const rows = risersFor(p, teamB()).map((b) =>
      suggestion(`data-up="${b.id}" data-down="${p.id}"`, `Subir ${b.name} no lugar de ${p.name}`, mainPos(b), b.name, ovrAt(b, pos),
        `<span>Sobe do Time B · na ${pos} rende ${pct(fitAt(b, pos))}</span>`));
    return `<div><div class="bd-h">FORA DO PRÓXIMO JOGO</div><div class="bd-ok">${why} ${rows.length ? `Você pode descer ${escapeHtml(short(p))} para o Time B e subir alguém no lugar dele.` : "Ninguém do Time B está disponível para subir."}</div><div class="bd-sw">${rows.join("")}</div><button type="button" class="bd-b" data-act="demote" data-down="${p.id}">Só descer para o Time B</button></div>`;
  }
  const now = boardPowers(xi, slots, style);
  if (slot >= 0) {
    const rows = bestForSlot(xi, slots, style, slot, reserves()).map(({ player: r, powers }) =>
      suggestion(`data-cmp="${r.id}" data-at="${slot}"`, `Comparar ${r.name} com ${p.name}`, mainPos(r), r.name, ovrAt(r, zone), deltaText(now, powers)));
    return `<div><div class="bd-h">QUEM COBRE MELHOR A VAGA</div><div class="bd-sw">${rows.join("") || '<div class="bd-ok">Nenhum reserva disponível.</div>'}</div></div>`;
  }
  const rows = bestSlotsFor(xi, slots, style, p).map(({ slot: j, powers }) => {
    const z = zoneOf(slots[j]);
    const who = xi[j];
    return suggestion(`data-cmp="${p.id}" data-at="${j}"`, who ? `Comparar com ${who.name}` : `Ocupar a vaga vazia na ${z}`, z, who ? `no lugar de ${short(who)}` : "vaga vazia", ovrAt(p, z), deltaText(now, powers));
  });
  return `<div><div class="bd-h">ONDE ELE ENTRA MELHOR</div><div class="bd-sw">${rows.join("")}</div></div>`;
}

function playerHtml(p, xi, slots) {
  const slot = xi.findIndex((x) => x?.id === p.id);
  const starter = slot >= 0;
  const zone = starter ? zoneOf(slots[slot]) : mainPos(p);
  const fit = fitAt(p, zone);
  const foot = footFits(p, zone);
  const form = formOf(p);
  const energy = energyOf(p);
  const apt = (p.aptitude || []).map((x) => (x === "GL" ? "GOL" : x));
  const natural = apt[0] === zone;
  const sameLine = roleOf(zone) === roleOf(mainPos(p));
  const status = isOut(p)
    ? suspended(p) ? `<span>${RED_CARD} Suspenso · ${games(outGames(p))}</span>` : `<span class="dn">Lesionado · ${games(outGames(p))}</span>`
    : starter ? `<span class="up">Titular na ${zone}</span>` : "<span>Reserva</span>";
  const chips = apt.map((x, i) => `<i class="${starter && x === zone ? "here" : i === 0 ? "n" : ""}">${x}${i === 0 ? " · natural" : ""}</i>`).join("")
    + (starter && !apt.includes(zone) ? `<i class="away">na ${zone}</i>` : "");
  const nation = p.nationality ? formatNationalityPt(p.nationality) : "";
  const performance = isOut(p) ? "" : `<div><div class="bd-h">COMO RENDE ${starter ? "NESTA VAGA" : "NA POSIÇÃO NATURAL"}</div><div class="bd-rd">
    <div title="${fit < 1 ? `${mainPos(p)} na ${zone}, ${sameLine ? "mesma linha" : "outra linha"}` : `${zone} ${natural ? "natural" : "secundária"}`}"><small>Posição</small><b class="${fit < 1 ? "wa" : ""}">${pct(fit)}</b><em>${fit < 1 ? (sameLine ? "mesma linha" : "outra linha") : natural ? "natural" : "secundária"}</em></div>
    <div><small>Físico</small><b style="color:${energyColor(energy)}">${pct(physicalFactor(p))}</b><em title="Prevista para o dia do jogo">energia ${energy}%</em></div>
    <div><small>Forma</small><b class="${form > 0 ? "up" : form < 0 ? "dn" : ""}">${pct(formFactor(p))}</b><em>${FORM_TEXT[form]}</em></div>
    <div title="${foot === null ? "O pé só conta em zaga e lateral" : foot ? "Pé certo na defesa: +1,5% de defesa e +2% de meio" : `${p.foot} na ${zone}: sem o bônus`}"><small>Pé</small><b class="${foot === false ? "wa" : ""}">${foot === null ? "—" : foot ? "+1,5%" : "0%"}</b><em>${foot === null ? "não conta" : foot ? "pé certo" : "pé trocado"}</em></div></div>
    <div class="bd-tot" title="Posição × físico × forma">Entra com <b>${pct(fit * physicalFactor(p) * formFactor(p))}</b> do que pode render.</div></div>`;
  return `<div><div class="bd-pcard"><div class="bd-big ${band(ovrOf(p))}">${ovrOf(p)}<small>OVR</small></div><div><div class="bd-pn"><span title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</span>${p.captain ? '<span class="cp" title="Capitão">C</span>' : ""}</div><div class="bd-pm"><span class="bd-flag" title="${escapeHtml(nation)}">${getFlag(p.nationality)}</span>${p.age ? `${p.age} anos` : ""}${p.foot ? ` · ${escapeHtml(p.foot)}` : ""}</div><div class="bd-pm">${status}</div></div></div><div class="bd-apt">${chips}</div></div>
  <div class="bd-at">${cardAttributes(p).map((a) => `<div class="${a.strong ? "best" : ""}"><small>${escapeHtml(a.label)}</small><b>${a.val}</b></div>`).join("")}</div>
  ${performance}${suggestionsHtml(p, slot, zone, xi, slots)}
  <div class="bd-foot"><button type="button" class="bd-b" data-act="sheet">Abrir ficha</button>${starter && !p.captain ? '<button type="button" class="bd-b" data-act="captain">Dar a braçadeira</button>' : ""}</div>`;
}

function compareHtml(a, b, slot, xi, slots) {
  const zone = zoneOf(slots[slot]);
  const now = boardPowers(xi, slots, style);
  const after = boardPowers(xi.map((p, i) => (i === slot ? b : p)), slots, style);
  const share = (v) => Math.max(0, Math.min(1, (v - 40) / 60)) * 100;
  const row = (label, x, y, show = (v) => v, title = "") =>
    `<div class="bd-cr"${title ? ` title="${title}"` : ""}><b class="${x > y ? "w" : ""}">${show(x)}</b><span class="cb l"><i style="width:${share(x)}%" class="${x > y ? "w" : ""}"></i></span><small>${escapeHtml(label)}</small><span class="cb"><i style="width:${share(y)}%" class="${y > x ? "w" : ""}"></i></span><b class="${y > x ? "w" : ""}">${show(y)}</b></div>`;
  const percent = (v) => `${Math.round(v)}%`;
  const card = (p, tag) => {
    const fit = fitAt(p, zone);
    const v = ovrAt(p, zone);
    return `<div class="bd-cc"><span class="ob3 ${band(v)}">${v}</span><b title="${escapeHtml(p.name)}">${escapeHtml(short(p))}</b><small>${tag}</small><span class="mu">${fit < 1 ? `${mainPos(p)} na ${zone} · ${pct(fit)}` : `${zone} ${mainPos(p) === zone ? "natural" : "secundária"}`}</span></div>`;
  };
  // Um goleiro na comparação: os dois lados mostram os mesmos atributos do jogador de cada um.
  const [attrsA, attrsB] = [cardAttributes(a), cardAttributes(b)];
  const labels = attrsA.map((x) => x.label).concat(attrsB.map((x) => x.label).filter((l) => !attrsA.some((x) => x.label === l))).slice(0, 6);
  const valueOf = (list, label) => list.find((x) => x.label === label)?.val ?? 0;
  const ok = !isOut(b);
  return `<div><div class="bd-h">COMPARAR NA VAGA DE ${zone}<button type="button" class="bd-lk back" data-act="back">Voltar</button></div><div class="bd-c2">${card(a, "em campo")}<span class="vs">×</span>${card(b, ok ? "entra" : suspended(b) ? "suspenso" : "lesionado")}</div></div>
  <div class="bd-cl">${row("na vaga", ovrAt(a, zone), ovrAt(b, zone), (v) => v, "OVR × rendimento da posição")}${row("físico", physicalFactor(a) * 100, physicalFactor(b) * 100, percent, "Vem da energia de hoje")}${row("forma", formFactor(a) * 100, formFactor(b) * 100, percent)}<div class="sep"></div>${labels.map((l) => row(l, valueOf(attrsA, l), valueOf(attrsB, l), (v) => v || "—")).join("")}</div>
  <div><div class="bd-h">SE TROCAR</div><div class="bd-d3">${POWER_KEYS.map(([label, k]) => {
    const d = after[k] - now[k];
    return `<div><small>${label}</small><b class="${d >= 0.05 ? "up" : d <= -0.05 ? "dn" : ""}">${Math.abs(d) < 0.05 ? "0,0" : signed(d)}</b></div>`;
  }).join("")}</div></div>
  <div class="bd-foot"><button type="button" class="bd-go" data-act="swap"${ok ? "" : " disabled"}>${ok ? `Trocar: entra ${escapeHtml(short(b))}` : `${escapeHtml(short(b))} ${suspended(b) ? "está suspenso" : "está lesionado"}`}</button></div>`;
}

// Radar dos seis atributos: o centro vale 40, para a diferença entre eles aparecer.
function radarHtml(attrs) {
  const point = (i, share) => {
    const angle = (Math.PI * 2 * i) / attrs.length - Math.PI / 2;
    return [Math.cos(angle) * share, Math.sin(angle) * share];
  };
  const shape = (share) => attrs.map((a, i) => point(i, share(a)).map((v) => v.toFixed(1)).join(",")).join(" ");
  const reach = (a) => Math.max(0.04, Math.min(1, (a.val - 40) / 55)) * 70;
  return `<svg class="bd-radar" viewBox="-112 -98 224 196" role="img" aria-label="${attrs.map((a) => `${a.label} ${a.val}`).join(", ")}">${
    [14, 28, 42, 56, 70].map((r) => `<polygon class="g" points="${shape(() => r)}"/>`).join("")}${
    attrs.map((_, i) => { const [x, y] = point(i, 70); return `<line class="g" x1="0" y1="0" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"/>`; }).join("")}<polygon class="v" points="${shape(reach)}"/>${
    attrs.map((a, i) => { const [x, y] = point(i, 88); return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}"><tspan>${a.label}</tspan><tspan class="n" dx="4">${a.val}</tspan></text>`; }).join("")}</svg>`;
}

/** Sem jogador escolhido: o retrato do time em campo. */
function profileHtml(xi, slots) {
  const attrs = teamAttributes(xi, slots);
  const w = boardPowers(xi, slots, style);
  const bonus = w.counts ? boardModifiers(w, style).map((m) =>
    `<div class="${m.on ? "on" : ""}"${m.why ? ` title="${m.why}"` : ""}>${m.on ? CHECK : "<i></i>"}${m.text}</div>`).join("") : "";
  return `${attrs.length ? `<div><div class="bd-h" title="Média dos titulares de linha">PERFIL DO TIME<span class="x">média dos titulares</span></div>${radarHtml(attrs)}</div>` : ""}${
    bonus ? `<div><div class="bd-h">BÔNUS DE ESTILO E FORMAÇÃO</div><div class="bd-md">${bonus}</div></div>` : ""}
  <div class="bd-emp"><b>Toque num titular</b> para ver como ele rende na vaga. Depois, <b>toque num reserva</b> para comparar os dois antes de trocar.</div>`;
}

function drawPlayer(xi, slots) {
  const el = $("boardPlayer");
  if (!el) return;
  const rival = compare && byId(compare.rid);
  const current = compare && xi[compare.slot];
  const p = selectedId === null ? null : byId(selectedId);
  if (rival && current) el.innerHTML = compareHtml(current, rival, compare.slot, xi, slots);
  else if (p) el.innerHTML = playerHtml(p, xi, slots);
  else el.innerHTML = profileHtml(xi, slots);
}

// ---------------------------------------------------------------- Desenho da tela
const FOCUS_KEYS = ["data-slot", "data-rid", "data-style", "data-tactic", "data-act", "data-cmp", "data-up", "data-sel"];
function focusSelector() {
  const el = document.activeElement;
  if (!el?.closest?.("#boardView")) return null;
  const key = FOCUS_KEYS.find((k) => el.hasAttribute(k));
  return key ? `#boardView [${key}="${el.getAttribute(key)}"]` : null;
}

function draw() {
  // Um desenho no meio do arrasto trocaria o nó debaixo do ponteiro.
  if (drag?.moved) return;
  const slots = slotsNow();
  if (!slots.length) return;
  const xi = lineup();
  names = shortNames(squad);
  previousFormation = formationName();
  // Quem saiu do elenco ou desceu para o Time B deixa de estar escolhido.
  if (selectedId !== null && (!byId(selectedId) || byId(selectedId).group === "B")) selectedId = null;
  if (compare && (!byId(compare.rid) || !xi[compare.slot] || slotOf(compare.rid) >= 0)) compare = null;
  const focus = focusSelector();
  drawPitch(xi, slots);
  drawReserves(reserves());
  drawTeam(xi, slots);
  drawPlayer(xi, slots);
  if (focus) document.querySelector(focus)?.focus({ preventScroll: true });
}

/** Redesenha a Prancheta com o elenco, a formação e o estilo atuais. */
export async function renderBoard() {
  if (!$("boardView")) return;
  bindBoard();
  await saving.catch(() => {});
  const [coach, league] = await Promise.all([Storage.getCoachInfo(), Storage.getLeagueData()]);
  style = coach?.playstyle || "possession";
  tactics = normalizeMatchTactics(coach?.matchTactics);
  leagueOvr = leagueRivalsOvr(league);
  draw();
}

/** Outra carreira: nada da anterior fica escolhido. */
export function resetBoard() {
  selectedId = null;
  compare = null;
  previous = null;
  deltaUntil = 0;
  setMenu(false);
}

// ---------------------------------------------------------------- Mudanças
/** Aviso curto no pé da tela, um por vez: os avisos do canto cobririam Trocar e Abrir ficha. */
let toastTimer = null;
function notify(message) {
  const el = $("boardToast");
  if (!el) return;
  el.textContent = message;
  el.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("on"), 2800);
}

const captainId = () => squad.find((p) => p?.captain)?.id ?? null;

/** Faz a mudança, avisa e mostra por alguns segundos quanto a força mexeu. */
async function change(action, before = null) {
  previous = before || boardPowers(lineup(), slotsNow(), style);
  const cap = captainId();
  let message = await action();
  const newCap = captainId();
  if (cap !== null && newCap !== null && newCap !== cap) message = `${message || ""} A braçadeira passou para ${short(byId(newCap))}.`.trim();
  deltaUntil = Date.now() + DELTA_MS;
  clearTimeout(deltaTimer);
  deltaTimer = setTimeout(() => {
    const slots = slotsNow();
    if (!drag?.moved && slots.length) drawTeam(lineup(), slots);
  }, DELTA_MS + 100);
  draw();
  if (message) notify(message);
}

const refuse = (p) => notify(`${p.name} ${outText(p)} e não pode ser escalado.`);

function bringIn(rid, slot) {
  const r = byId(rid);
  const xi = lineup();
  const out = xi[slot];
  if (!r) return;
  if (isOut(r)) {
    refuse(r);
    return;
  }
  const zone = zoneOf(slotsNow()[slot]);
  change(() => {
    compare = null;
    if (out) {
      if (selectedId === out.id) selectedId = rid;
      performSwap(out.id, rid);
      return `Entra ${short(r)} na ${zone}, sai ${short(out)}.`;
    }
    // Vaga vazia: as vagas vazias são sempre as últimas, então ele entra depois dos titulares.
    const starters = xi.filter(Boolean).length;
    squad.splice(squad.indexOf(r), 1);
    squad.splice(starters, 0, r);
    r.status = "titular";
    ensureCaptain();
    saveToLocal();
    selectedId = rid;
    return `${short(r)} entra no time.`;
  });
}

function switchSlots(a, b) {
  const xi = lineup();
  if (!xi[a] || !xi[b]) return;
  change(() => {
    swapTitulares(xi[a].id, xi[b].id);
    return `${short(xi[a])} e ${short(xi[b])} trocaram de vaga.`;
  });
}

function movePlayerTo(index, spot) {
  const p = lineup()[index];
  const slots = slotsNow();
  const before = zoneOf(slots[index]);
  change(async () => {
    moveSlot(slots, index, spot);
    await saveTacticsToLocal();
    const zone = zoneOf(slots[index]);
    return zone === before ? `${short(p)} mudou de lugar, ainda na ${zone}.` : `${short(p)} agora na ${zone}: rende ${pct(fitAt(p, zone))}.`;
  });
}

async function arrange() {
  const name = formationName();
  await change(async () => {
    if (defaultFormations[name]) resetFormationAlignment(name);
    else {
      formations[name] = baseSlots(slotsNow(), null);
      await saveTacticsToLocal();
    }
    return "Desenho de volta ao padrão.";
  });
}

async function changeFormation() {
  const name = formationName();
  compare = null;
  // A força "antes" é a da formação anterior: o seletor já mudou quando o evento chega.
  const before = previousFormation && formations[previousFormation] ? boardPowers(lineup(), formations[previousFormation], style) : null;
  await change(async () => {
    await Storage.setCurrentFormation(name);
    const slots = slotsNow();
    const off = lineup().filter((p, i) => p && fitAt(p, zoneOf(slots[i])) < 1).length;
    return `Formação ${name}. ${off ? `${off} fora de posição: Auto-escalar arruma.` : "Todos seguem na posição."}`;
  }, before);
}

async function autoFill() {
  const before = lineup().map((p) => p?.id);
  await change(() => {
    compare = null;
    autoFillTeam();
    const moved = lineup().filter((p, i) => p?.id !== before[i]).length;
    return moved ? `Auto-escalar mudou ${moved} ${moved === 1 ? "vaga" : "vagas"}.` : "Auto-escalar: o time já era o melhor para este desenho.";
  });
}

/** Guarda uma cópia do desenho com nome próprio; a formação de origem volta ao padrão. */
async function saveAsTactic() {
  const select = $("formationSelect");
  if (!select) return;
  const source = formationName();
  const name = nextTacticName(source, formations);
  formations[name] = slotsNow().map(({ t, l }) => ({ t, l }));
  formations[source] = baseSlots(formations[source] || slotsNow(), defaultFormations[source]);
  await saveTacticsToLocal();
  addTacticOption(select, name);
  select.value = name;
  await Storage.setCurrentFormation(name);
  draw();
  notify(`Salva como “${name}”: aparece no seletor da Prancheta e do Banco.`);
}

/** Uma gravação por vez: dois cliques seguidos não podem desfazer um ao outro. */
let saving = Promise.resolve();
function saveCoach(fields) {
  saving = saving.catch(() => {}).then(async () => {
    const coach = await Storage.getCoachInfo();
    if (coach) await Storage.saveCoachInfo({ ...coach, ...fields });
  });
  return saving;
}

async function pickStyle(next) {
  if (next === style || !PLAYSTYLE_LABELS[next]) return;
  await change(async () => {
    style = next;
    await saveCoach({ playstyle: next });
    return `Estilo de jogo: ${PLAYSTYLE_LABELS[next]}.`;
  });
}

/** Postura, pressão e ritmo do apito inicial; no Banco a troca vale só naquele jogo. */
async function pickTactic(choice) {
  const [key, value] = choice.split(":");
  if (tactics[key] === value) return;
  await change(async () => {
    const chosen = normalizeMatchTactics({ ...tactics, [key]: value });
    tactics = chosen;
    await saveCoach({ matchTactics: chosen });
    const [, label, options] = TACTICS.find(([k]) => k === key);
    return `${label}: ${options.find(([v]) => v === value)[1].toLowerCase()}.`;
  });
}

async function replaceUnavailable(downId, upId = null) {
  const down = byId(downId);
  const up = upId === null ? null : byId(upId);
  if (!down) return;
  await change(() => {
    const demoted = setPlayerSquadGroup(downId, "B");
    if (!demoted.ok) return `Não deu para descer ${short(down)} para o Time B.`;
    if (!up) {
      selectedId = null;
      return `${short(down)} desce para o Time B. O Principal fica com ${countPrincipal(squad)} de ${PRINCIPAL_MAX}.`;
    }
    const promoted = setPlayerSquadGroup(upId, "principal");
    selectedId = promoted.ok ? upId : null;
    return promoted.ok ? `${short(down)} desce para o Time B e ${short(up)} sobe para os relacionados.` : `${short(down)} desceu, mas ${short(up)} não pôde subir.`;
  });
}

function giveArmband(id) {
  const p = byId(id);
  if (!p) return;
  squad.forEach((x) => {
    if (x) x.captain = x.id === id;
  });
  saveToLocal();
  draw();
  notify(`Braçadeira com ${short(p)}.`);
}

// ---------------------------------------------------------------- Escolha
function select(id) {
  selectedId = id;
  compare = null;
  draw();
}

/** Com um titular escolhido, tocar num reserva abre a comparação. */
function pickReserve(id) {
  const p = byId(id);
  const slot = compare ? compare.slot : selectedId === null ? -1 : slotOf(selectedId);
  if (slot >= 0 && !isOut(p)) {
    compare = { slot, rid: id };
    draw();
  } else select(id);
}

function pickSlot(i) {
  const p = lineup()[i];
  if (p) select(p.id);
  else if (selectedId !== null && slotOf(selectedId) < 0) bringIn(selectedId, i);
}

function clearChoice() {
  if (compare) compare = null;
  else selectedId = null;
  draw();
}

function setMenu(open) {
  const menu = $("boardMenu");
  if (!menu) return;
  menu.hidden = !open;
  $("boardMoreBtn")?.setAttribute("aria-expanded", String(open));
}

// ---------------------------------------------------------------- Eventos
const ACTIONS = {
  conflict: () => notify(tacticsConflicts(style, tactics).join(" ")),
  back: () => clearChoice(),
  swap: () => compare && bringIn(compare.rid, compare.slot),
  captain: () => giveArmband(selectedId),
  sheet: async () => (await import("../player/playerEditor.js")).openMenu(selectedId),
  demote: (el) => replaceUnavailable(Number(el.dataset.down)),
};

function onClick(e) {
  const at = (sel) => e.target.closest(sel);
  if (at("#boardMoreBtn")) return setMenu($("boardMenu")?.hidden !== false);
  if (!$("boardMenu")?.hidden) setMenu(false);
  const el = at("[data-style], [data-tactic], [data-sel], [data-cmp], [data-up], [data-act]");
  if (!el) return undefined;
  if (el.dataset.style) return pickStyle(el.dataset.style);
  if (el.dataset.tactic) return pickTactic(el.dataset.tactic);
  if (el.dataset.sel) return select(Number(el.dataset.sel));
  if (el.dataset.up) return replaceUnavailable(Number(el.dataset.down), Number(el.dataset.up));
  if (el.dataset.act) return ACTIONS[el.dataset.act]?.(el);
  const slot = Number(el.dataset.at);
  if (!lineup()[slot]) return bringIn(Number(el.dataset.cmp), slot);
  compare = { slot, rid: Number(el.dataset.cmp) };
  return draw();
}

function onKey(e) {
  if (e.key !== "Enter" && e.key !== " ") return;
  const el = e.target.closest(".bd-nd, .bd-rs");
  if (!el) return;
  e.preventDefault();
  if (el.dataset.slot !== undefined) pickSlot(Number(el.dataset.slot));
  else pickReserve(Number(el.dataset.rid));
}

function onEscape(e) {
  if (e.key !== "Escape" || $("boardView")?.style.display === "none" || document.querySelector("#customModal.show")) return;
  if (drag) {
    cancelDrag();
    return;
  }
  if ($("boardMenu") && !$("boardMenu").hidden) setMenu(false);
  else if (selectedId !== null || compare) clearChoice();
}

// Arrastar: titular muda de vaga ou troca com outro; reserva entra no lugar do titular.
const nodes = () => [...document.querySelectorAll("#pitch .bd-nd")];

function nodeUnder(x, y, skip) {
  const reach = (nodes()[0]?.querySelector(".rg")?.getBoundingClientRect().width || 44) * 0.68;
  let best = null;
  let distance = reach;
  nodes().forEach((n) => {
    const i = Number(n.dataset.slot);
    if (i === skip) return;
    const r = n.getBoundingClientRect();
    const d = Math.hypot(r.left - x, r.top - y);
    if (d < distance) {
      distance = d;
      best = i;
    }
  });
  return best;
}

function paintZones(p, hover) {
  document.querySelectorAll("#pitch .bd-zone").forEach((c) => {
    const fit = fitAt(p, c.dataset.z);
    c.className = `bd-zone${fit === 1 ? " z-ok" : fit >= 0.85 ? " z-mid" : ""}${c.dataset.z === hover ? " z-hov" : ""}`;
  });
}

const markHit = (hit) => nodes().forEach((n) => n.classList.toggle("hit", Number(n.dataset.slot) === hit));

function markReserve(id) {
  document.querySelectorAll("#boardReserves .bd-rs").forEach((r) => r.classList.toggle("hit", Number(r.dataset.rid) === id));
}

function onPointerDown(e) {
  if (e.button !== 0 || drag) return;
  const node = e.target.closest(".bd-nd");
  const res = e.target.closest(".bd-rs");
  const base = { x: e.clientX, y: e.clientY, pointer: e.pointerId, moved: false };
  if (node) drag = { ...base, kind: "xi", slot: Number(node.dataset.slot), el: node };
  else if (res) drag = { ...base, kind: "reserve", id: Number(res.dataset.rid) };
  else if (e.target.closest("#pitch") && (selectedId !== null || compare)) {
    selectedId = null;
    compare = null;
    draw();
  }
}

function startDrag() {
  const p = drag.kind === "xi" ? lineup()[drag.slot] : byId(drag.id);
  if (!p) {
    drag = null;
    return false;
  }
  if (drag.kind === "reserve" && isOut(p)) {
    refuse(p);
    drag = null;
    return false;
  }
  drag.moved = true;
  drag.player = p;
  $("pitch")?.classList.add("drag");
  if (drag.kind === "xi") drag.el.classList.add("dg");
  else {
    drag.ghost = document.createElement("div");
    drag.ghost.className = "bd-ghost";
    drag.ghost.innerHTML = `<span class="bd-ps">${mainPos(p)}</span>${escapeHtml(short(p))}<span class="bd-ob ${band(ovrOf(p))}">${ovrOf(p)}</span>`;
    document.body.appendChild(drag.ghost);
  }
  return true;
}

function onPointerMove(e) {
  if (!drag || e.pointerId !== drag.pointer) return;
  if (!drag.moved && (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6 || !startDrag())) return;
  const p = drag.player;
  drag.hit = nodeUnder(e.clientX, e.clientY, drag.kind === "xi" ? drag.slot : -1);
  markHit(drag.hit);
  if (drag.kind === "reserve") {
    drag.ghost.style.left = `${e.clientX}px`;
    drag.ghost.style.top = `${e.clientY}px`;
    paintZones(p, drag.hit === null ? null : zoneOf(slotsNow()[drag.hit]));
    return;
  }
  const rect = $("pitch").getBoundingClientRect();
  const left = Math.max(8, Math.min(92, ((e.clientX - rect.left) / rect.width) * 100));
  const top = Math.max(11, Math.min(89, ((e.clientY - rect.top) / rect.height) * 100));
  drag.el.style.left = `${left}%`;
  drag.el.style.top = `${top}%`;
  drag.spot = fromVisualPitchCoords(top, left);
  const over = document.elementFromPoint(e.clientX, e.clientY)?.closest?.(".bd-rs");
  drag.reserve = over ? Number(over.dataset.rid) : null;
  markReserve(drag.reserve);
  const swapping = drag.hit !== null || drag.reserve !== null;
  const zone = zoneOf(drag.spot);
  const fit = fitAt(p, zone);
  paintZones(p, swapping ? null : zone);
  drag.el.querySelector(".zp").textContent = swapping ? "troca" : fit < 1 ? `${zone} ${pct(fit)}` : zone;
  drag.el.classList.toggle("bad", !swapping && fit < 1);
}

function endDrag() {
  const d = drag;
  drag = null;
  $("pitch")?.classList.remove("drag");
  d?.ghost?.remove();
  return d;
}

function cancelDrag() {
  if (endDrag()?.moved) draw();
}

function onPointerUp(e) {
  if (!drag || e.pointerId !== drag.pointer) return;
  const d = endDrag();
  if (!d.moved) {
    if (d.kind === "xi") pickSlot(d.slot);
    else pickReserve(d.id);
  } else if (d.kind === "reserve") {
    if (d.hit !== null) bringIn(d.id, d.hit);
    else draw();
  } else if (d.reserve !== null) {
    draw();
    bringIn(d.reserve, d.slot);
  } else if (d.hit !== null) {
    if (lineup()[d.hit]) switchSlots(d.slot, d.hit);
    else draw();
  } else movePlayerTo(d.slot, d.spot);
}

function bindBoard() {
  if (bound) return;
  bound = true;
  const root = $("boardView");
  root.addEventListener("click", onClick);
  root.addEventListener("keydown", onKey);
  root.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
  window.addEventListener("pointercancel", cancelDrag);
  document.addEventListener("keydown", onEscape);
  document.addEventListener("click", (e) => {
    if (!e.target.closest?.("#boardView")) setMenu(false);
  });
  $("formationSelect")?.addEventListener("change", changeFormation);
  $("arrangeBtn")?.addEventListener("click", arrange);
  $("autoFillBtn")?.addEventListener("click", autoFill);
  $("saveTacticBtn")?.addEventListener("click", saveAsTactic);
}
