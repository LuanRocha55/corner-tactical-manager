/**
 * Liga as regras do Mercado (transferEngine.js) aos dados do jogo: índice de
 * jogadores, save e Inbox. Sem tela.
 */
import { Storage } from "./appStorage.js";
import { landOnMatchDay } from "./dayClock.js";
import { squad, ensureCaptain, replaceUnavailableStarter } from "./appCore.js";
import { calculateMarketValue, escapeHtml, formatGameDateShort, formatMoney, isGoalkeeper, isTransferWindowOpen } from "./appUtils.js";
import { applyConfidenceChange } from "./careerEvents.js";
import { isFemaleLeague } from "./leagueCatalog.js";
import {
  buildListing,
  ensureMarketState,
  processMarketTick,
  rollProposals,
  windowKey,
  worldTransfers,
} from "./transferEngine.js";

let _index = null;

async function loadIndex() {
  if (_index) return _index;
  const res = await fetch("data/marketIndex.json");
  if (!res.ok) throw new Error("marketIndex.json não carregou");
  const raw = await res.json();
  _index = {
    clubs: raw.clubs.map(([file, name, league, ovr]) => ({ file, name, league, ovr })),
    players: raw.players,
  };
  return _index;
}

const SOUTH_AMERICA = /^(Brasileirão|LPF$|Liga (Peru|Colombia|Ecuador|Bolivia|Uruguay|Venezuela|Paraguay|Chile)$)/;

/** Clubes que jogam no mesmo gênero do clube do treinador. */
export async function loadMarketClubs(coach) {
  const { clubs } = await loadIndex();
  const mine = clubs.find((c) => c.file === coach?.teamFile) || clubs.find((c) => c.name === coach?.teamName);
  const female = mine ? isFemaleLeague(mine.league) : false;
  return clubs.filter((c) => isFemaleLeague(c.league) === female);
}

/** Todos os jogadores de outros clubes, com os elencos editados ou sincronizados do save por cima. */
export async function loadMarketPlayers(coach) {
  const { clubs, players } = await loadIndex();
  const custom = (await Storage.getCustomSquads()) || {};
  const allowed = new Set(await loadMarketClubs(coach));
  const myFile = (await Storage.getCurrentTeamFile()) || coach?.teamFile;
  const base = clubs.map((c) => ({
    club: c.file,
    clubName: c.name,
    league: c.league,
    clubOvr: c.ovr,
    southAmerican: SOUTH_AMERICA.test(c.league),
  }));
  const customList = (file) => {
    const e = custom[file];
    const list = Array.isArray(e) ? e : e?.squad;
    return Array.isArray(list) && list.length ? list : null;
  };
  const skip = clubs.map((c) => !allowed.has(c) || c.file === myFile || Boolean(customList(c.file)));
  const out = [];
  const add = (club, id, name, age, ovr, positions, value) =>
    out.push({ ...club, key: `${club.club}#${id}`, id, name, age, ovr, positions, value });
  for (const [ci, id, name, age, ovr, pos, value] of players) {
    if (!skip[ci]) add(base[ci], id, name, age, ovr, pos.split(","), value);
  }
  clubs.forEach((c, i) => {
    const list = customList(c.file);
    if (!list || !allowed.has(c) || c.file === myFile) return;
    for (const p of list.filter(Boolean)) {
      const ovr = Math.round(Number(p.ovr ?? p.rating) || 70);
      const age = Number(p.age) || 25;
      add(base[i], p.id, p.name, age, ovr, p.aptitude?.length ? p.aptitude : ["MC"], Number(p.marketValue) || calculateMarketValue(ovr, age));
    }
  });
  return out;
}

/** Ficha completa (atributos, notas) de um jogador do mercado. */
export async function loadFullPlayer(entry) {
  const custom = await Storage.getCustomClubSquad(entry.club);
  let list = custom?.squad;
  if (!list) {
    const res = await fetch(`data/teams/${encodeURIComponent(entry.club)}`, { cache: "no-store" });
    if (!res.ok) throw new Error("Falha ao carregar o clube");
    const data = await res.json();
    list = data.fullSquad || data.squad || [];
  }
  const p = list.find((x) => x && x.id === entry.id);
  if (!p) throw new Error("Jogador não encontrado no clube");
  return { ...p, ovr: p.ovr ?? p.rating ?? entry.ovr, marketValue: entry.value, clubName: entry.clubName };
}

export async function loadWorldTransfers(coach, players = null) {
  const list = players || (await loadMarketPlayers(coach));
  const skipKeys = new Set([...(coach.signedPlayers || []), ...(coach.market?.preContracts || []).map((c) => c.key)]);
  return worldTransfers(list, await loadMarketClubs(coach), coach.currentDate, coach.calendarType || "eu", {
    skipClub: coach.teamFile,
    skipKeys,
  });
}

/** O elenco aguenta perder este jogador? Devolve o motivo ou null. */
export function squadLimitReason(player) {
  const valid = squad.filter(Boolean);
  if (valid.length <= 11) return "Você precisa manter pelo menos 11 jogadores no elenco.";
  if (isGoalkeeper(player) && valid.filter((p) => isGoalkeeper(p)).length <= 1) {
    return "Você precisa manter pelo menos 1 goleiro no elenco.";
  }
  return null;
}

/**
 * Passagem do tempo no Mercado. Altera coach e squad; quem chama grava os dois
 * e depois publica os avisos com postMarketNews.
 */
export async function runMarketTick(coach, { days = 1 } = {}) {
  const news = processMarketTick(coach, squad, {
    dateLabel: formatGameDateShort(coach.currentDate),
    canLeave: (p) => !squadLimitReason(p),
    beforeLeave: (p) => replaceUnavailableStarter(p),
  });
  if (news.some((n) => n.kind === "loanEnd")) ensureCaptain();
  if (squad.some((p) => p?.transferStatus && p.transferStatus !== "none")) {
    try {
      const clubs = (await loadMarketClubs(coach)).filter((c) => c.file !== coach.teamFile && c.name !== coach.teamName);
      for (const p of rollProposals(coach, squad, clubs, days)) news.push({ kind: "proposal", prop: p });
    } catch (e) {
      console.error("[mercado] propostas:", e?.message);
    }
  }
  news.push(...(await checkWatchList(coach)));
  // Caixa no vermelho: a diretoria cobra uma vez por mês.
  const month = String(coach.currentDate).slice(0, 7);
  if (coach.budget < 0 && coach.market.redMonth !== month) {
    coach.market.redMonth = month;
    applyConfidenceChange(coach, { source: "Caixa no vermelho", delta: -4, target: "board" });
    news.push({ kind: "red", amount: -coach.budget });
  }
  return news;
}

/** Observados: avisa quando muda o preço ou a situação (de uma janela para outra). */
async function checkWatchList(coach) {
  const m = coach.market;
  const wk = windowKey(coach.currentDate);
  const open = isTransferWindowOpen(coach.currentDate, coach.calendarType || "eu");
  if (!m.watch.length || (!open && m.watch.every((w) => w.wk === wk))) return [];
  try {
    const byKey = new Map((await loadMarketPlayers(coach)).map((p) => [p.key, p]));
    const sold = new Map((await loadWorldTransfers(coach)).map((t) => [t.key, t]));
    const news = m.watch.filter((w) => sold.has(w.key)).map((w) => ({ kind: "watchSold", name: sold.get(w.key).name, club: sold.get(w.key).to }));
    m.watch = m.watch.filter((w) => !sold.has(w.key));
    for (const w of m.watch) {
      const p = byKey.get(w.key);
      if (!p || w.wk === wk) continue;
      const l = buildListing(p, coach.currentDate);
      if (l.status !== w.status || l.ask !== w.ask) news.push({ kind: "watch", name: p.name, club: p.clubName, listing: l, was: w.status });
      Object.assign(w, { wk, status: l.status, ask: l.ask });
    }
    return news;
  } catch (e) {
    console.error("[mercado] observados:", e?.message);
    return [];
  }
}

const STATUS_TEXT = { sale: "à venda", loan: "disponível para empréstimo", pre: "livre para pré-contrato", none: "fora da lista de vendas" };

function describe(n) {
  const name = escapeHtml(n.name || "");
  const club = escapeHtml(n.club || "");
  switch (n.kind) {
    case "payable":
      return { icon: "banknote", title: `2ª parcela paga: ${name}`, desc: `${formatMoney(n.amount)} saíram do caixa.` };
    case "loanBack":
      return { icon: "undo-2", title: `${name} voltou de empréstimo`, desc: `Fim do período no ${club}. O atleta já está no elenco.`, view: "table" };
    case "optionUsed":
      return { icon: "banknote", title: `${name} vendido em definitivo`, desc: `O ${club} exerceu a opção de compra por ${formatMoney(n.amount)}.` };
    case "loanEnd":
      return { icon: "user-minus", title: `${name} voltou ao ${club}`, desc: "O empréstimo terminou e o atleta deixou o elenco.", view: "table" };
    case "loanExtended":
      return { icon: "file-clock", title: `Empréstimo de ${name} prorrogado`, desc: "O elenco está no mínimo. Ele fica mais 30 dias até haver reposição." };
    case "arrival":
      return { icon: "user-plus", title: `${name} chegou ao clube`, desc: `Pré-contrato cumprido: veio do ${club} sem custo de transferência.`, view: "table" };
    case "watch":
      return {
        icon: "star",
        title: `Observado: ${name}`,
        desc: `Agora está ${STATUS_TEXT[n.listing.status]}${n.listing.status === "pre" ? "" : `, por ${formatMoney(n.listing.status === "loan" ? n.listing.loanFee : n.listing.ask)}`} (${club}).`,
      };
    case "watchSold":
      return { icon: "star", title: `Observado: ${name}`, desc: `Fechou com o ${club} e saiu do mercado.` };
    case "red":
      return { icon: "alert-triangle", color: "var(--danger)", title: "Caixa no vermelho", desc: `O clube deve ${formatMoney(n.amount)}. A diretoria perdeu confiança (-4).`, view: "finance" };
    default:
      return null;
  }
}

/** Publica os avisos na Inbox. Propostas já têm item próprio lá. */
export async function postMarketNews(news, coach) {
  const savedDate = formatGameDateShort(coach.currentDate);
  for (const n of news) {
    const d = describe(n);
    if (!d) continue;
    await Storage.appendInboxMessage({
      id: `market-${n.kind}-${n.name || ""}-${coach.currentDate}`,
      type: "transfer",
      category: "market",
      icon: d.icon,
      color: d.color || "var(--accent)",
      title: d.title,
      desc: d.desc,
      longDesc: d.desc,
      actionLabel: d.view === "finance" ? "VER FINANÇAS" : d.view === "table" ? "VER ELENCO" : "VER MERCADO",
      actionView: d.view || "transfer",
      savedDate,
    });
  }
}

/**
 * Para mudanças de data fora do pós-jogo (Data FIFA, virada de temporada).
 * Esses pulos caem direto no dia do próximo compromisso (hoje = matchDate), e
 * o dia de chegada conta como processado (dayClock.js).
 */
export async function advanceMarketAndSave(coach, saveSquad) {
  // O pulo cobre vários dias: as propostas somam a chance desses dias.
  const from = coach.lastProcessedDate || coach.currentDate;
  const days = Math.max(1, Math.round((Date.parse(`${coach.currentDate}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400000));
  landOnMatchDay(coach);
  ensureMarketState(coach);
  const news = await runMarketTick(coach, { days });
  await saveSquad();
  await Storage.saveCoachInfo(coach);
  await postMarketNews(news, coach);
}
