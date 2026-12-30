// Papel de cada remetente do Inbox (dossiê, ficha clínica, súmula, planilha...)
// e a coluna ao lado dele. Só apresentação: lê a carreira pelo `ctx` e não grava.
import { squad } from "../core/appCore.js";
import { escapeHtml, formatMoney, getPlayerMarketValue, parseGameDate } from "../core/appUtils.js";
import { matchDayEnergy } from "../core/energy.js";
import { defaultChoiceIndex, getConfidence } from "../core/careerEvents.js";
import { MOOD_GROUPS, getClubMood, getTransferAllowance } from "../core/clubMood.js";
import { getPlayerMonthlyWage } from "../core/financeEngine.js";
import { describeInjury } from "../core/injuries.js";
import { PRINCIPAL_MAX, countPrincipal } from "../core/squadGroups.js";
import { getNationByCode, nationFlagUrl, nationWithPreposition, resolveNation } from "../international/nationsData.js";
import { renderMatchNoteBadge, renderOvrBadge, renderPosPill } from "./cardComponents.js";
import { MONTH_NAMES, closingSheet, headline, injuredOf, plainText, plural } from "./inboxThreads.js";
import { debtStatus } from "./contractsView.js";
import { zoneLabel } from "./painel.js";
import { getTeamKitColors, getTeamLogoHTML } from "./uiGraphics.js";

/** Situação da lista de convocados: enviada, fechada ou o prazo. */
function nationalListText(coach) {
  const l = coach.nationalList;
  if (!l) return "23 convocados";
  return l.sent ? "Enviada" : l.locked ? "Fechada" : `Enviar até ${shortDate(l.deadline)}`;
}

const WEEKDAYS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const LOW_ENERGY = 70;
const EVENT_ACTIONS_BLOCKED = {
  "bloqueado-elenco-caixa": "O clube não tem elenco ou caixa para esta decisão agora.",
};

export const lucideIcon = (name) => `<i data-lucide="${escapeHtml(name)}" aria-hidden="true"></i>`;
const kv = (label, value) => `<div class="ibx-kv"><span>${escapeHtml(label)}</span><b>${value}</b></div>`;
const hint = (text) => `<p class="ibx-hint">${escapeHtml(text)}</p>`;
const signed = (n) => `${n > 0 ? "+" : "−"}${Math.abs(n)}`;
const signedMoney = (v) => `${v < 0 ? "−" : "+"}${formatMoney(Math.abs(v))}`;
const noteOf = (rating) => (rating > 10 ? rating / 10 : rating);
const monthShort = (index) => MONTH_NAMES[index].slice(0, 3).toLowerCase();

export function shortDate(iso) {
  return iso ? `${Number(iso.slice(8, 10))} ${monthShort(Number(iso.slice(5, 7)) - 1)}` : "";
}

const weekday = (iso) => WEEKDAYS[parseGameDate(iso).getDay()];
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const dayLabel = (iso) => `${capital(weekday(iso).slice(0, 3))}, ${shortDate(iso)}`;

export function longDate(iso) {
  return iso ? `${dayLabel(iso)} ${iso.slice(0, 4)}` : "";
}

const linesHtml = (lines) =>
  lines
    .map((l) => (l.label ? `<p>${escapeHtml(l.label)}: <b>${escapeHtml(l.text)}</b></p>` : `<p${l.item ? ' class="item"' : ""}>${escapeHtml(l.text)}</p>`))
    .join("");

// --- Radiografia -------------------------------------------------------------

const LEG = `<path d="M24 6 C44 1 64 3 74 9 L71 58 C69 78 66 90 63 99 C68 114 68 132 61 152 L57 176 C60 184 72 188 78 196 C79 201 75 204 70 204 L36 204 C33 196 37 186 39 178 L37 152 C30 131 30 113 36 99 C30 86 24 58 24 6 Z" fill="#9fb3c91f" stroke="#c6d4e4" stroke-width="1.6"/>
  <path d="M49 99 c4 3 9 3 13 0" fill="none" stroke="#c6d4e488" stroke-width="1.3"/><ellipse cx="50" cy="104" rx="7" ry="4" fill="none" stroke="#c6d4e466" stroke-width="1.2"/>
  <path d="M40 30 C44 55 46 75 47 92 M62 24 C60 50 58 72 57 92 M46 112 C45 135 46 155 47 176 M54 112 C54 135 53 155 52 176" fill="none" stroke="#c6d4e433" stroke-width="1.2"/>`;
const SHOULDER = `<path d="M8 60 C20 50 34 46 40 34 L40 14 M92 14 L92 204 M40 34 C30 50 14 52 9 70 C5 90 8 130 6 164 C6 176 20 178 22 166 L30 104 L34 204" fill="#9fb3c91f" stroke="#c6d4e4" stroke-width="1.6"/>
  <path d="M42 50 C58 56 74 56 92 52 M40 74 C56 84 74 84 92 78 M38 98 C56 108 74 108 92 102 M18 76 L15 160" fill="none" stroke="#c6d4e444" stroke-width="1.4"/>`;
// Centro e raios da marca vermelha em cada parte, no desenho de 100 x 210.
const MARKS = {
  coxa: [51, 50, 10, 20, 27],
  joelho: [50, 100, 10, 9, 18],
  panturrilha: [49, 132, 8, 15, 21],
  tornozelo: [48, 178, 8, 7, 15],
  pe: [60, 196, 12, 5, 16],
  ombro: [20, 64, 9, 9, 18],
};

/** Só a parte machucada, como radiografia; o lado esquerdo é o desenho espelhado. */
function xrayHtml(injury) {
  const info = describeInjury(injury);
  if (!info) return "";
  const [x, y, rx, ry, ring] = MARKS[injury.part];
  return `<figure class="ibx-xray"><svg viewBox="0 0 100 210" role="img" aria-label="${escapeHtml(`Radiografia: ${info.place}`)}"${injury.side === "e" ? ' class="left"' : ""}>
    <defs><radialGradient id="ibxHurt"><stop offset="0" stop-color="#ff5a5f" stop-opacity=".95"/><stop offset="1" stop-color="#e5484d" stop-opacity="0"/></radialGradient></defs>
    ${injury.part === "ombro" ? SHOULDER : LEG}
    <ellipse cx="${x}" cy="${y}" rx="${rx * 2.1}" ry="${ry * 1.7}" fill="url(#ibxHurt)"/><ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="#e5484d" opacity=".9"/>
    <circle cx="${x}" cy="${y}" r="${ring}" fill="none" stroke="#e5484d" stroke-width="1.4" stroke-dasharray="3 3"/></svg><figcaption>${escapeHtml(capital(info.place))}</figcaption></figure>`;
}

// Bloco de contrato (contractsView.js), que inboxView.js monta dentro do papel.
const CONTRACT_HOST = '<div id="inboxContract"></div>';
export const contractOpen = (conv, ctx) => ctx.update === 0 && Boolean(conv.contract?.pending || (conv.contract?.debt && conv.contract.debt.stage !== "settled"));

// --- Papéis -------------------------------------------------------------------

/** Quem o departamento médico acompanha hoje, do mais grave ao menos. */
export function clinicRows(ctx) {
  const upcoming = ctx.schedule.filter((f) => !f.played);
  const rows = [];
  for (const p of squad.filter(Boolean)) {
    const games = Number(p.matchStatus === "injury" ? p.injuryGames : p.suspensionGames) || 1;
    // Fora dos próximos `games` jogos: volta no seguinte, se ele já tem data.
    const back = upcoming[games] ? `volta em ${shortDate(upcoming[games].dateISO)}` : `${plural(games, "jogo", "jogos")} fora`;
    const starter = p.status === "titular" && p.group !== "B";
    const energy = matchDayEnergy(p);
    const tired = starter && energy < LOW_ENERGY;
    const row = { player: p, energy, info: "" };
    if (p.matchStatus === "injury") rows.push({ ...row, kind: "injury", why: describeInjury(p.injury)?.text || "lesão", info: back });
    else if (p.matchStatus === "red") rows.push({ ...row, kind: "suspended", why: "suspenso", info: back });
    else if (Number(p.yellowCards) === 2) rows.push({ ...row, kind: "booked", why: "pendurado, 2 amarelos", tired });
    else if (tired) rows.push({ ...row, kind: "tired", why: "cansaço", tired });
  }
  const order = ["injury", "suspended", "booked", "tired"];
  return rows.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.energy - b.energy);
}

const PAPERS = {
  dossier(conv, msg, lines, ctx) {
    const p = conv.proposal;
    if (!p) return PAPERS.note(conv, msg, lines, ctx);
    const player = squad.find((x) => x?.id === p.playerId);
    const market = player ? getPlayerMarketValue(player) : 0;
    const diff = market ? Math.round((p.value / market - 1) * 100) : 0;
    const versus = !diff ? "igual ao valor" : `${Math.abs(diff)}% ${diff > 0 ? "acima" : "abaixo"}`;
    const pos = player?.aptitude?.[0];
    const copy = conv.refused.filter((r) => r.playerId === p.playerId).length + 1;
    // Mesma conta de recordFinanceTransaction para venda: verba limitada ao caixa.
    const budget = Math.max(0, ctx.coach.budget || 0);
    const funds = getTransferAllowance(ctx.coach);
    const raw = Math.min(budget + p.value, (ctx.coach.transferBudget || 0) + p.value);
    const after = getTransferAllowance({ ...ctx.coach, budget: budget + p.value, transferBudget: raw });
    return `<div class="ibx-folder" style="--club:${getTeamKitColors(p.from).primary}" data-tab="DOSSIÊ · ${escapeHtml(p.from.toUpperCase())}">
      <div class="ibx-paper">
        <div class="ibx-letterhead">${getTeamLogoHTML(p.from, "", 34)}<div><b>${escapeHtml(p.from)}</b><small>Proposta oficial de transferência${copy > 1 ? ` · ${copy}ª via` : ""}</small></div></div>
        <div class="ibx-fields"><span>Atleta</span><b>${escapeHtml([p.playerName, pos, ctx.coach.teamName].filter(Boolean).join(" · "))}</b><span>Valor</span><b class="value">${formatMoney(p.value)}</b><span>Modalidade</span><b>${p.type === "Compra" ? "Compra definitiva, à vista" : "Empréstimo"}</b><span>${conv.deadline ? "Validade" : "Recebida"}</span><b>${conv.deadline ? "até " : ""}${longDate(conv.deadline || conv.date).replace(/^\S+ /, "")}</b></div>
        <span class="ibx-stamp">OFICIAL</span>
      </div>
      <div class="ibx-folder-foot">${market ? `<span>Valor de mercado ${formatMoney(market)} · <b>${versus}</b></span>` : ""}<span>Se aceitar: verba <b>${formatMoney(funds)} → ${formatMoney(after)}</b></span></div>
    </div>`;
  },

  clinical(conv, msg, lines, ctx) {
    const { date } = conv.updates[ctx.update];
    const head = `<div class="ibx-paper-head"><i class="ibx-cross"></i>FICHA CLÍNICA · BOLETIM DE ${shortDate(date).toUpperCase()}<span>DM-${date.slice(5, 7)}${date.slice(8, 10)}</span></div>`;
    if (ctx.update > 0) {
      const xray = xrayHtml(injuredOf(msg)[0]);
      return `<div class="ibx-paper ibx-clinic${xray ? " xray" : ""}">${xray}<div class="ibx-clinic-sheet">${head}${linesHtml(lines)}</div></div>`;
    }
    const rows = clinicRows(ctx);
    const xray = xrayHtml(rows.find((r) => r.kind === "injury" && describeInjury(r.player.injury))?.player.injury);
    const energyBar = (r) => `<em class="ibx-energy"><span class="ibx-meter"><i style="width:${r.energy}%"></i></span>${r.energy}%</em>`;
    const list = rows
      .slice(0, 7)
      .map((r) => `<div class="ibx-clinic-row"><span class="${r.kind === "booked" ? "ibx-yellow" : r.kind === "suspended" ? "ibx-yellow red" : ""}"></span><span><b>${escapeHtml(r.player.name)}</b> · ${escapeHtml(r.why)}</span>${r.tired ? energyBar(r) : `<em>${r.info}</em>`}</div>`)
      .join("");
    return `<div class="ibx-paper ibx-clinic${xray ? " xray" : ""}">${xray}<div class="ibx-clinic-sheet">${head}${list || "<p>Elenco completo: ninguém lesionado, suspenso, pendurado ou cansado.</p>"}${rows.length > 7 ? `<p>E mais ${rows.length - 7} no Elenco.</p>` : ""}</div></div>`;
  },

  report(conv, msg, lines) {
    const facts = new Map(lines.filter((l) => l.label).map((l) => [l.label, l.text]));
    const score = headline(msg).title.replace(/^[^:]+: /, "");
    const m = msg.match;
    const stats = facts.get("Estatísticas")?.match(/Posse (\S+) x (\S+).*?Chutes (\S+) x (\S+)/);
    const rows = [
      ["Partida", `<span class="score">${escapeHtml(score)}</span>`],
      ["Competição", escapeHtml(m ? [m.competition, m.phase].filter(Boolean).join(" · ") : plainText(msg.desc).split(" • ")[0])],
      ["Local", m && escapeHtml(`Estádio do ${m.home} · ${longDate(conv.date).replace(/^\S+ /, "")}`)],
      ["Gols", m ? escapeHtml(m.goals.map((g) => `${g.name} ${g.label}`).join(" · ") || "Nenhum") : null],
      ["Nossos gols", !m && facts.has("Nossos gols") && escapeHtml(facts.get("Nossos gols"))],
      ["Destaque", facts.has("MVP") && escapeHtml(facts.get("MVP").replace(/ \((.+)\)$/, " · nota $1"))],
      ["Posse / chutes", stats && `${escapeHtml(stats[1])} × ${escapeHtml(stats[2])} · ${escapeHtml(stats[3])} × ${escapeHtml(stats[4])}`],
    ].filter(([, value]) => value);
    return `<div class="ibx-paper ibx-report"><div class="ibx-report-head"><span>SÚMULA DA PARTIDA</span><span>${shortDate(conv.date).toUpperCase()}</span></div>
      ${facts.size ? `<table>${rows.map(([label, value]) => `<tr><th scope="row">${label}</th><td>${value}</td></tr>`).join("")}</table>` : linesHtml(lines)}</div>`;
  },

  board(conv, msg, lines, ctx) {
    if (!conv.run || conv.boardFailed) return PAPERS.note(conv, msg, lines, ctx);
    return `<div class="ibx-board" id="inboxBoard">${conv.board ? boardHtml(conv.board) : '<div class="ibx-board-wait">Montando o relatório do adversário...</div>'}</div>`;
  },

  letter(conv, msg, lines, ctx) {
    const { date } = conv.updates[ctx.update];
    const nation = conv.nation ? getNationByCode(conv.nation) : null;
    const flag = nation?.iso ? `<img src="${nationFlagUrl(nation)}" alt="">` : "";
    const number = conv.updates.length - ctx.update;
    const text = nation && /^nat-accept-/.test(msg.id)
      ? `<p>Comunicamos a sua contratação como técnico da seleção ${escapeHtml(nationWithPreposition(nation.name))}. O cargo vale junto com o do <b>${escapeHtml(ctx.coach.teamName || "clube")}</b>.</p><p>O próximo passo é definir os 23 convocados e o time titular e enviar a lista à federação dentro do prazo, em Seleções.</p>`
      : linesHtml(lines);
    const block = contractOpen(conv, ctx) ? CONTRACT_HOST : "";
    return `<div class="ibx-paper ibx-letter"><div class="ibx-letterhead"><span class="ibx-seal">${lucideIcon("flag")}${flag}</span><div><b>${escapeHtml(conv.sender)}</b><small>Ofício nº ${number}/${date.slice(0, 4)} · ${Number(date.slice(8, 10))} de ${MONTH_NAMES[Number(date.slice(5, 7)) - 1].toLowerCase()}</small></div></div>
      ${text}<div class="ibx-sign"><i>Secretaria-geral</i>${escapeHtml(conv.sender)}</div></div>${block}`;
  },

  sheet(conv, msg, lines, ctx) {
    const { date } = conv.updates[ctx.update];
    const balance = (m) => m && plainText(m.longDesc).match(/Saldo em Caixa Atual: (\S+(?: (?:mi|mil|bi|M|K|B)\b)?)/)?.[1];
    const bar = (name) => `<div class="ibx-sheet-bar">${name} <span>· Departamento financeiro</span></div>`;
    const data = /^finance-monthly-/.test(msg.id) ? closingSheet(ctx.coach.transactions, date) : null;
    if (!data) {
      const facts = lines.filter((l) => l.label);
      const cell = (text) => `<td class="${/^\+/.test(text) ? "up" : /^[-−]/.test(text) ? "down" : ""}">${escapeHtml(text)}</td>`;
      return `<div class="ibx-sheet">${bar(facts.length ? "fechamento.xlsx" : "alerta_caixa.xlsx")}${
        facts.length
          ? `<table><tr><th></th><th>A</th><th>B</th></tr>${facts.map((f, i) => `<tr><th>${i + 1}</th><td>${escapeHtml(f.label)}</td>${cell(f.text)}</tr>`).join("")}</table>`
          : `<div class="ibx-sheet-note">${linesHtml(lines)}</div>`
      }</div>`;
    }
    const { current, previous } = data;
    const before = conv.updates.slice(ctx.update + 1).find((u) => /^finance-monthly-/.test(u.msg.id))?.msg;
    const month = (col) => monthShort(Number(col.month.slice(5)) - 1);
    const cell = (v) => `<td class="${v > 0 ? "up" : v < 0 ? "down" : ""}">${v ? signedMoney(v) : formatMoney(0)}</td>`;
    const row = (label, pick) => [label, previous ? cell(pick(previous)) : "", cell(pick(current))];
    const rows = [
      row("Patrocínio e TV", (c) => c.sponsor),
      row("Bilheteria", (c) => c.gate),
      row("Folha salarial", (c) => c.wages),
      ...(current.other || previous?.other ? [row("Transferências e outros", (c) => c.other)] : []),
      row("Resultado do mês", (c) => c.result),
    ];
    const total = rows.length;
    const saldo = balance(msg);
    if (saldo) rows.push(["Saldo em caixa", previous ? `<td>${escapeHtml(balance(before) || "")}</td>` : "", `<td>${escapeHtml(saldo)}</td>`]);
    const column = previous ? "C" : "B";
    const why = current.result >= 0
      ? current.sponsor + current.wages >= 0 ? "O mês terminou positivo porque a receita de patrocínio e TV passou a folha salarial." : "O mês terminou positivo, mas a folha salarial passou a receita de patrocínio e TV."
      : current.sponsor + current.wages >= 0 ? "O mês terminou negativo por gastos fora da folha salarial." : "O mês terminou negativo porque a folha salarial passou a receita de patrocínio e TV.";
    return `<p class="ibx-lead">${why}</p><div class="ibx-sheet">${bar(`fechamento_${month(current)}.xlsx`)}<div class="ibx-fx"><b>fx</b>=SOMA(${column}1:${column}${total - 1})</div>
      <table><tr><th></th><th class="a">A</th>${previous ? `<th>B · ${month(previous)}</th>` : ""}<th>${column} · ${month(current)}</th></tr>
      ${rows.map(([label, ...cells], i) => `<tr${i === total - 1 ? ' class="total"' : ""}><th>${i + 1}</th><td>${label}</td>${cells.join("")}</tr>`).join("")}</table></div>`;
  },

  flap(conv, msg, lines, ctx) {
    const flaps = (text) =>
      `<div class="ibx-flaps" aria-label="${escapeHtml(text)}">${[...text.toUpperCase().slice(0, 22)].map((ch) => (ch === " " ? '<i class="gap"></i>' : `<i>${escapeHtml(ch)}</i>`)).join("")}</div>`;
    const { coach } = ctx;
    const row = (label, value) => `<span>${escapeHtml(label)}</span><em>${escapeHtml(value)}</em>`;
    const club = [row("Verba disponível", formatMoney(getTransferAllowance(coach))), row("Vagas no elenco principal", `${Math.max(0, PRINCIPAL_MAX - countPrincipal(squad))} de ${PRINCIPAL_MAX}`)];
    if (conv.key === "janela") {
      const offers = coach.proposals || [];
      const board = conv.closes ? flaps("Janela aberta") + flaps(`Fecha ${shortDate(conv.closes).padStart(6)}`) : flaps("Janela fechada");
      const info = [
        row("Propostas na mesa", String(offers.length)),
        ...offers.slice(0, 3).map((p) => row(`${p.playerName} · ${coach.teamName || "Clube"} → ${p.from}`, formatMoney(p.value))),
        ...club,
      ];
      return `<div class="ibx-flap">${board}<div class="ibx-flap-info">${info.join("")}</div></div>`;
    }
    const [head, ...tail] = plainText(msg.title).split(": ");
    return `<div class="ibx-flap">${flaps(head)}${tail.length ? flaps(tail.join(": ")) : ""}<div class="ibx-flap-info">${lines.map((l) => `<span class="wide">${escapeHtml(l.text)}</span>`).join("")}${club.join("")}</div></div>`;
  },

  memo(conv, msg, lines, ctx) {
    const { date } = conv.updates[ctx.update];
    const initials = String(ctx.coach.teamName || "Clube").split(/\s+/).map((w) => w[0]).join("").slice(0, 3).toUpperCase();
    const auto = /-auto$/.test(msg.id) ? linesHtml(lines) : "";
    const text = conv.event ? `<p>${escapeHtml(conv.event.catalog.longDesc)}</p>${auto}${choicesHtml(conv, ctx)}` : contractOpen(conv, ctx)
        ? `<p>Três marcas querem as mangas da camisa. O contrato paga por mês e vai até o fim da temporada.</p>${CONTRACT_HOST}`
        : linesHtml(lines);
    return `<div class="ibx-memo"><div class="ibx-memo-head"><b>${escapeHtml(initials)}</b>GABINETE DA PRESIDÊNCIA<span>Memorando ${date.slice(5, 7)}/${date.slice(0, 4)}</span></div>${text}</div>`;
  },

  fans(conv, msg, lines) {
    return `<div class="ibx-paper ibx-fans">${linesHtml(lines)}<p class="sign">${escapeHtml(conv.sender)}</p></div>`;
  },

  note(conv, msg, lines, ctx) {
    return `<div class="ibx-paper ibx-note"><div class="ibx-paper-head">${escapeHtml(conv.role.toUpperCase())}<span>${shortDate(conv.updates[ctx.update].date)}</span></div>${linesHtml(lines)}</div>`;
  },
};

export const paperHtml = (conv, msg, lines, ctx) => PAPERS[conv.style](conv, msg, lines, ctx);

// --- Prancheta do analista -----------------------------------------------------

const SECTORS = { DEF: "Defesa", MEI: "Meio", ATA: "Ataque" };

export function boardHtml(b) {
  const stripes = [0, 1, 2, 3, 4, 5].map((i) => `<rect x="${i * 50}" width="25" height="190" fill="#23743f"/>`).join("");
  const dots = b.dots
    .map((d) => `<g><title>${escapeHtml(`${d.name} · ${d.pos} · OVR ${d.ovr}`)}</title><circle cx="${d.x}" cy="${d.y}" r="9.5" fill="${escapeHtml(b.color)}" stroke="#fff" stroke-width="1.5"/><text x="${d.x}" y="${d.y + 3.3}" font-size="9.5" font-weight="800" fill="#fff" stroke="#000" stroke-opacity=".45" stroke-width="2" paint-order="stroke" text-anchor="middle">${escapeHtml(d.number)}</text></g>`)
    .join("");
  const averages = b.sectors.map((s) => `<text x="${s.x}" y="181" text-anchor="middle">${s.key} ${s.ovr}</text>`).join("");
  const from = Math.max(...b.dots.map((d) => d.x)) + 14;
  const top = b.sectors.reduce((a, s) => (s.ovr > a.ovr ? s : a), b.sectors[0]);
  return `<svg viewBox="0 0 300 190" role="img" aria-label="${escapeHtml(`Escalação provável: ${b.name}, ${b.shape}`)}"><rect width="300" height="190" fill="#1f6b3c"/>${stripes}
      <g fill="none" stroke="#ffffffaa" stroke-width="1.5"><rect x="6" y="6" width="288" height="178"/><line x1="150" y1="6" x2="150" y2="184"/><circle cx="150" cy="95" r="24"/><rect x="6" y="52" width="40" height="86"/><rect x="254" y="52" width="40" height="86"/></g>
      ${dots}<g font-size="10" font-weight="700" fill="#fff" stroke="#1f6b3c" stroke-width="3" paint-order="stroke">${averages}</g>
      <path d="M${from} 95 q${(262 - from) / 2} -30 ${262 - from} -6" fill="none" stroke="#f5c518" stroke-width="2.5" stroke-dasharray="5 4"/><path d="M254 82 l8 7 -10 4" fill="none" stroke="#f5c518" stroke-width="2.5"/></svg>
    <div class="ibx-handnote"><b>${escapeHtml(b.name)}${b.shape ? ` · ${escapeHtml(b.shape)}` : ""}</b>
      ${b.position ? `<span>${b.position}º, ${plural(b.points, "pt", "pts")}</span>` : ""}
      <span>${SECTORS[top.key]} é o setor mais forte (${top.ovr})</span>
      <span>OVR médio ${b.ovr} × nosso ${b.myOvr}</span>
      ${b.best ? `<span>Cuidado com ${escapeHtml(b.best)}</span>` : ""}
      ${(b.news || []).map((n) => `<span>${escapeHtml(n)}</span>`).join("\n      ")}
      <span>Favoritismo: nós ${b.chance}%</span></div>`;
}

// --- Decisão --------------------------------------------------------------------

const EFFECTS = [
  ["budget", (v) => `${signedMoney(v)} no caixa`],
  ["transferBudget", (v) => `${signedMoney(v)} na verba`],
  ["boardConfidence", (v) => `Diretoria ${signed(v)}`],
  ["crowdConfidence", (v) => `Torcida ${signed(v)}`],
];

function effectChips(effect = {}, skip = "") {
  return EFFECTS.filter(([key]) => effect?.[key] && key !== skip)
    .map(([key, label]) => `<span class="${effect[key] > 0 ? "up" : "down"}">${label(effect[key])}</span>`)
    .join("");
}

function choiceEffectHtml(choice) {
  if (choice.chance === undefined) {
    const cash = choice.effect?.budget || 0;
    const pay = cash ? `${signedMoney(cash)} no caixa` : "Sem dinheiro";
    return `<div class="ibx-pay ${cash > 0 ? "up" : cash < 0 ? "down" : ""}">${pay}</div><div class="ibx-effects">${effectChips(choice.effect, "budget")}</div>`;
  }
  // Mesma ordem do motor: sem "success" vale o efeito direto; sem "failure", Diretoria −1.
  const odds = Math.round(choice.chance * 100);
  return `<div class="ibx-effects"><small>${odds}% de chance</small>${effectChips(choice.success || choice.effect)}</div>
    <div class="ibx-effects"><small>${100 - odds}% de chance</small>${effectChips(choice.failure || { boardConfidence: -1 })}</div>`;
}

function choicesHtml(conv, ctx) {
  const { catalog, entry, open, reason } = conv.event;
  if (entry?.resolved) {
    const chosen = catalog.choices[entry.choice];
    if (!chosen) return `<div class="ibx-chosen">${kv("Resultado", "Encerrada sem efeito")}</div>`;
    return `<div class="ibx-chosen">${kv(entry.auto ? "Valeu a opção padrão" : "Sua escolha", escapeHtml(chosen.label))}<div class="ibx-effects">${effectChips(entry.applied) || "<span>Sem efeito</span>"}</div></div>`;
  }
  const options = catalog.choices
    .map(
      (c, i) => `<button type="button" class="ibx-option${c.default ? " default" : ""}" data-choice="${i}" aria-pressed="${ctx.choice === i}"${open ? "" : " disabled"}>
        <span class="ibx-option-head"><b>${escapeHtml(c.label)}</b>${c.default ? "<em>PADRÃO</em>" : ""}</span>${choiceEffectHtml(c)}</button>`,
    )
    .join("");
  const picked = catalog.choices[ctx.choice];
  const confirm = open && picked
    ? `<div class="ibx-confirm"><div><b>${escapeHtml(picked.label)}?</b>A decisão não pode ser desfeita.</div><button type="button" class="ibx-btn ghost" id="inboxChoiceBack">Voltar</button><button type="button" class="ibx-btn primary" id="inboxChoiceConfirm">Confirmar</button></div>`
    : "";
  const blocked = open ? "" : `<p>${EVENT_ACTIONS_BLOCKED[reason] || "Esta decisão não está mais disponível."}</p>`;
  return `<div class="ibx-options">${options}</div>${confirm}${blocked}`;
}

export function dueHtml(conv, ctx) {
  if (conv.pending && conv.deadline) {
    const left = Math.round((parseGameDate(conv.deadline) - parseGameDate(ctx.coach.currentDate)) / 86400000);
    const tail = left > 0 ? `falta${left > 1 ? "m" : ""} ${plural(left, "dia", "dias")}` : "último dia";
    return `<div class="ibx-deadline">${lucideIcon("clock")}<span>Responder até ${weekday(conv.deadline)}, ${shortDate(conv.deadline)} <small>· ${tail}</small></span></div>`;
  }
  const deadline = conv.pending && (conv.event || conv.contract)?.deadline;
  if (!deadline) return "";
  const after = conv.contract?.late || `sem escolha, vale ${conv.event.catalog.choices[defaultChoiceIndex(conv.event.catalog)].label}`;
  const verb = conv.contract?.debt ? "Pagar" : "Escolher";
  const late = deadline < String(ctx.coach.currentDate || "");
  const when = late ? "Prazo encerrado, última chance até o próximo jogo" : `${verb} até ${weekday(deadline)}, ${shortDate(deadline)}`;
  return `<div class="ibx-deadline">${lucideIcon("clock")}<span>${when} <small>· ${escapeHtml(after)}</small></span></div>`;
}

// --- Coluna lateral ----------------------------------------------------------------

function timelineHtml(conv, ctx) {
  return `<h4>NESTA CONVERSA</h4><div class="ibx-timeline">${conv.updates
    .map((u, i) => `<button type="button" data-update="${i}" aria-pressed="${i === ctx.update}"><em>${shortDate(u.date)}</em>${escapeHtml(i || conv.style === "clinical" ? headline(u.msg, u.date).title : conv.title)}</button>`)
    .join("")}</div>`;
}

/** Ofertas anteriores do mesmo clube, abaixo da atual. */
function offersHtml({ proposal, refused, date }) {
  if (!refused.length) return "";
  const row = (day, text, now) => `<div class="row"${now ? ' aria-current="true"' : ""}><em>${shortDate(day)}</em>${escapeHtml(text)}</div>`;
  const past = refused.slice(0, 4).map((r) => row(r.date, `${r.club} ofereceu ${formatMoney(r.value)}${r.playerId === proposal.playerId ? "" : ` por ${r.name}`}. Você recusou.`));
  return `<h4>NESTA CONVERSA</h4><div class="ibx-timeline">${row(date, `Nova proposta: ${formatMoney(proposal.value)}`, true)}${past.join("")}</div>`;
}

const cashHtml = ({ coach }) => `<h4>CAIXA</h4>${kv("Saldo", formatMoney(coach.budget || 0))}${kv("Verba", formatMoney(getTransferAllowance(coach)))}`;

/** Mês e ano em que acaba um contrato de `months` meses. */
function contractEnd(today, months) {
  const total = Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7)) - 1 + months;
  return `até ${monthShort(total % 12)} ${Math.floor(total / 12)}`;
}

const SIDES = {
  dossier(conv, ctx) {
    const p = squad.find((x) => x?.id === conv.proposal?.playerId);
    if (!p) return cashHtml(ctx);
    const notes = (p.ratingHistory || []).slice(-5).map((r) => renderMatchNoteBadge(noteOf(r))).join("");
    const nation = p.nationality ? resolveNation(p.nationality)?.name || p.nationality : "";
    return `<h4>JOGADOR</h4><div class="ibx-player">${renderOvrBadge(p.ovr ?? p.rating)}<div><b>${escapeHtml(p.name)}</b><small>${renderPosPill(p.aptitude?.[0] || "")} ${escapeHtml([p.age && `${p.age} anos`, nation].filter(Boolean).join(" · "))}</small></div></div>
      ${kv("Contrato", contractEnd(String(ctx.coach.currentDate), p.contractMonths ?? 24))}${kv("Salário", `${formatMoney(getPlayerMonthlyWage(p))}/mês`)}${notes ? `<div class="ibx-kv"><span>Últimos ${Math.min(5, p.ratingHistory.length)}</span><span class="ibx-notes">${notes}</span></div>` : ""}${offersHtml(conv)}${cashHtml(ctx)}`;
  },
  memo(conv, ctx) {
    const mood = getClubMood(ctx.coach);
    return `<h4>CONFIANÇA HOJE</h4>${MOOD_GROUPS.map(({ key, label }) => kv(label, `${mood[key]} · ${zoneLabel(mood[key])}`)).join("")}${cashHtml(ctx)}`;
  },
  clinical(conv, ctx) {
    const next = ctx.schedule.filter((f) => !f.played).slice(0, 2);
    if (!next.length) return "";
    const today = ctx.coach.currentDate;
    return `<h4>PRÓXIMOS JOGOS</h4>${next.map((f) => kv(f.dateISO === today ? "Hoje" : dayLabel(f.dateISO), escapeHtml(`${f.homeName} × ${f.awayName}`))).join("")}`;
  },
  board(conv, ctx) {
    const next = conv.run && ctx.schedule.find((f) => !f.played && f.isCurrentActive);
    if (!next) return "";
    return `<h4>JOGO</h4>${kv("Competição", escapeHtml(next.type === "league" ? `${next.compName}, ${next.title.toLowerCase()}` : next.title))}${kv("Local", escapeHtml(next.isHome ? "Em casa" : `Estádio do ${next.homeName}, fora`))}<h4>RELATÓRIO</h4>${hint("Um por jogo, enviado antes da partida.")}`;
  },
  report(conv) {
    const { match, longDesc } = conv.updates[0].msg;
    const gate = plainText(longDesc).match(/Bilheteria \(Mandante\): (\+.+)$/)?.[1];
    const mvp = match ? { name: match.mvp.name, note: match.mvp.rating / 10 } : null;
    return `${mvp ? `<h4>DESTAQUE</h4><div class="ibx-player">${renderMatchNoteBadge(mvp.note)}<div><b>${escapeHtml(mvp.name)}</b><small>MVP da partida</small></div></div>` : ""}${gate ? `<h4>EM CASA</h4>${kv("Bilheteria", escapeHtml(gate))}` : ""}`;
  },
  letter(conv, ctx) {
    const debt = conv.contract?.debt;
    if (debt) return `<h4>PROCESSO</h4>${kv("Credor", escapeHtml(debt.creditor))}${kv("A pagar", formatMoney(debt.due))}${hint(debtStatus(debt))}${cashHtml(ctx)}`;
    if (!conv.nation || ctx.coach.nationalTeam !== conv.nation) return "";
    const since = conv.updates.find((u) => /^nat-accept-/.test(u.msg.id))?.date;
    return `<h4>SELEÇÃO</h4>${kv("Cargo", since ? `Técnico desde ${shortDate(since)}` : "Técnico")}${kv("Lista", nationalListText(ctx.coach))}`;
  },
  fans(conv, ctx) {
    const { fans } = conv.updates[ctx.update].msg;
    const now = getConfidence(ctx.coach).crowd;
    const arrow = fans && `<em class="${fans.change > 0 ? "up" : "down"}">${fans.change > 0 ? "▲" : "▼"} ${Math.abs(fans.change)}</em>`;
    return `<h4>TORCIDA</h4>${fans ? kv("Depois do jogo", `${fans.crowd} · ${arrow}`) : ""}${kv("Confiança hoje", `${now} · ${zoneLabel(now)}`)}${hint("Escreve depois de uma goleada, a favor ou contra, no máximo uma vez por semana.")}`;
  },
  sheet: (conv, ctx) => cashHtml(ctx),
  flap: (conv, ctx) => (conv.key === "janela" ? "" : cashHtml(ctx)),
  note(conv) {
    if (conv.key !== "contratos") return "";
    const ending = squad.filter((p) => p && (p.contractMonths ?? 24) <= 6).sort((a, b) => (a.contractMonths ?? 24) - (b.contractMonths ?? 24));
    return ending.length ? `<h4>ATÉ 6 MESES DE CONTRATO</h4>${ending.slice(0, 6).map((p) => kv(p.name, plural(p.contractMonths ?? 24, "mês", "meses"))).join("")}` : "";
  },
};

export function sideHtml(conv, ctx) {
  const always = conv.style === "clinical" || conv.style === "sheet" || conv.key === "janela";
  const parts = [SIDES[conv.style](conv, ctx)];
  if (always || conv.updates.length > 1) parts.push(timelineHtml(conv, ctx));
  if (conv.key === "janela" && conv.closes) parts.push(hint("Ganha uma atualização quando faltar 1 semana."));
  return parts.join("");
}
