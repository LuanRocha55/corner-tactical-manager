/**
 * Ações do Mercado que mexem no save: fechar compra, empréstimo, pré-contrato
 * e venda, pôr à venda, chamar de volta e observar. A tela fica em ui/marketView.js.
 */
import { squad, saveToLocal, ensureCaptain, removePlayer } from "./appCore.js";
import { Storage } from "./appStorage.js";
import { escapeHtml, formatGameDateShort, formatMoney, isTransferWindowOpen } from "./appUtils.js";
import { openSaleTalk } from "./dealDesk.js";
import { borrowPlayer, endBorrow, movePlayer } from "./clubMoves.js";
import { getTransferBanNotice } from "./federation.js";
import { recordFinanceTransaction } from "./financeEngine.js";
import { loadFullPlayer, squadLimitReason } from "./marketData.js";
import {
  INSTALLMENT_MONTHS,
  TALK_FORMS,
  addHistory,
  arrivalDate,
  buildSigning,
  dealCost,
  ensureMarketState,
  marketBudget,
  monthIndex,
  returnFromLoan,
  seasonEnd,
  sendOnLoan,
  windowKey,
} from "./transferEngine.js";

export async function getMarketCoach() {
  const coach = (await Storage.getCoachInfo()) || {};
  ensureMarketState(coach);
  return coach;
}

const inbox = (coach, id, icon, title, text, action) =>
  Storage.appendInboxMessage({
    id: `${id}-${coach.currentDate}`,
    type: "transfer",
    category: "market",
    icon,
    color: "var(--accent)",
    title,
    desc: text,
    longDesc: text,
    actionLabel: action === "table" ? "VER ELENCO" : "VER FINANÇAS",
    actionView: action,
    savedDate: formatGameDateShort(coach.currentDate),
  });

/** Fecha o que foi combinado numa negociação de compra. Devolve { ok, error, text }. */
export async function completeSigning(entry, talk, listing) {
  const coach = await getMarketCoach();
  const m = coach.market;
  const { form, value, installments } = talk.agreed;
  const contract = talk.contract;
  const name = escapeHtml(entry.name);
  const ban = getTransferBanNotice(coach);
  if (ban) return { ok: false, error: ban };
  if ((coach.signedPlayers || []).includes(entry.key) || m.preContracts.some((c) => c.key === entry.key)) {
    return { ok: false, error: "Este jogador já fechou com o seu clube." };
  }
  if (!isTransferWindowOpen(coach.currentDate, coach.calendarType || "eu")) {
    return { ok: false, error: "A janela de transferências está fechada." };
  }
  const cost = dealCost(talk.agreed, contract.signing);
  const budget = marketBudget(coach, squad);
  if (cost.now > budget.spendable) {
    return { ok: false, error: `O caixa e o crédito não cobrem ${formatMoney(cost.now)}.` };
  }
  let full;
  try {
    full = await loadFullPlayer(entry);
  } catch {
    return { ok: false, error: "Não foi possível carregar os dados do jogador. Tente de novo." };
  }
  const { clubName, ...signed } = full;
  const { movedFrom, leaving, ...source } = signed; // só interessam ao clube de origem
  const origin = { file: entry.club, name: clubName };
  const dateStr = formatGameDateShort(coach.currentDate);

  if (form === "pre") {
    const arrives = arrivalDate(listing.endMonth);
    m.preContracts.push({ key: entry.key, player: signed, from: clubName, arrives, contract });
    pay(coach, `Luvas do pré-contrato: ${entry.name}`, cost.now, dateStr);
    delete m.talks[entry.key];
    m.watch = m.watch.filter((w) => w.key !== entry.key);
    await Storage.saveCoachInfo(coach);
    const text = `<strong>${name}</strong> assinou pré-contrato e chega do ${escapeHtml(clubName)} em ${formatGameDateShort(arrives)}.`;
    await inbox(coach, `market-pre-${entry.key}`, "file-signature", `Pré-contrato: ${name}`, text, "finance");
    return { ok: true, text };
  }

  const loan =
    form === "buy"
      ? null
      : {
          key: entry.key,
          from: clubName,
          fromFile: entry.club,
          since: coach.currentDate,
          until: seasonEnd(coach.currentDate, coach.calendarType),
          option: form === "loanOption" ? listing.optionValue : 0,
        };
  const player = buildSigning(source, squad, coach, contract, loan);
  squad.push(player);
  // Elenco antes do caixa: se algo falhar no meio, o clube não paga sem receber.
  await saveToLocal();
  coach.signedPlayers = [...new Set([...(coach.signedPlayers || []), entry.key])];
  if (loan) borrowPlayer(coach, { key: entry.key, player: signed, from: origin, fee: cost.now });
  else movePlayer(coach, { player: signed, from: origin, fee: value });
  pay(coach, `${form === "buy" ? "Contratação" : "Empréstimo"} de ${entry.name} (${clubName})`, cost.now, dateStr);
  if (cost.later > 0) {
    m.payables.push({ name: entry.name, amount: cost.later, month: monthIndex(coach.currentDate) + INSTALLMENT_MONTHS });
  }
  delete m.talks[entry.key];
  m.watch = m.watch.filter((w) => w.key !== entry.key);
  addHistory(coach, { name: entry.name, from: clubName, to: coach.teamName, value, type: TALK_FORMS[form] });
  await Storage.saveCoachInfo(coach);
  const text =
    form === "buy"
      ? `<strong>${name}</strong> chegou do ${escapeHtml(clubName)} por ${formatMoney(value)}${installments === 2 ? ", em 2 parcelas" : ""}.`
      : `<strong>${name}</strong> chegou emprestado do ${escapeHtml(clubName)} até ${formatGameDateShort(loan.until)}${loan.option ? `, com opção de compra por ${formatMoney(loan.option)}` : ""}.`;
  await inbox(coach, `market-buy-${entry.key}`, "user-plus", `Reforço anunciado: ${name}`, text, "table");
  return { ok: true, text };
}

function pay(coach, desc, amount, dateStr) {
  if (amount > 0) recordFinanceTransaction(coach, { type: "expense", category: "transfers", desc, amount, dateStr });
}

/** Aceita uma proposta recebida: venda em definitivo ou saída por empréstimo. */
export async function acceptProposal(propId) {
  const coach = await getMarketCoach();
  const prop = coach.proposals.find((p) => p.id === propId);
  if (!prop) return { ok: false, error: "Esta proposta não está mais na mesa." };
  const player = squad.find((p) => p && p.id === prop.playerId);
  if (!player) {
    coach.proposals = coach.proposals.filter((p) => p.playerId !== prop.playerId);
    await Storage.saveCoachInfo(coach);
    return { ok: false, error: "Este jogador não está mais no elenco. A proposta foi descartada." };
  }
  const limit = squadLimitReason(player);
  if (limit) return { ok: false, error: limit };
  const loan = prop.type !== TALK_FORMS.buy;
  if (loan) sendOnLoan(coach, squad, prop);
  else {
    removePlayer(player.id);
    movePlayer(coach, { player, to: { file: prop.fromFile, name: prop.from }, fee: prop.value });
  }
  ensureCaptain();
  await saveToLocal();
  coach.proposals = coach.proposals.filter((p) => p.playerId !== player.id);
  recordFinanceTransaction(coach, {
    type: "revenue",
    category: "transfers",
    desc: `${loan ? "Empréstimo" : "Venda"} de ${player.name} para ${prop.from}`,
    amount: prop.value,
    dateStr: formatGameDateShort(coach.currentDate),
  });
  addHistory(coach, { name: player.name, from: coach.teamName, to: prop.from, value: prop.value, type: prop.type });
  await Storage.saveCoachInfo(coach);
  const name = escapeHtml(player.name);
  const text = loan
    ? `<strong>${name}</strong> vai para o ${escapeHtml(prop.from)} por ${formatMoney(prop.value)} e volta em ${formatGameDateShort(coach.market.loansOut.at(-1).until)}.`
    : `<strong>${name}</strong> foi vendido ao ${escapeHtml(prop.from)} por ${formatMoney(prop.value)}.`;
  await inbox(coach, `market-sale-${player.id}`, "banknote", `${loan ? "Empréstimo" : "Venda"}: ${name}`, text, "finance");
  return { ok: true, text };
}

export async function rejectProposal(propId) {
  const coach = await getMarketCoach();
  coach.proposals = coach.proposals.filter((p) => p.id !== propId);
  await Storage.saveCoachInfo(coach);
}

/** Muda a situação de um jogador seu no mercado. status: "none", "transfer" ou "loan". */
export async function setListing(playerId, status, askPrice = 0) {
  const p = squad.find((x) => x && x.id === playerId);
  if (!p || p.loan) return false;
  const coach = await getMarketCoach();
  // Conversa que você já respondeu: a situação só muda quando ela terminar.
  if (openSaleTalk(coach, p.id)?.answered) return false;
  if (status === "none") {
    delete p.askPrice;
    delete p.listedAt;
  } else {
    if (p.transferStatus !== status) p.listedAt = coach.currentDate;
    if (status === "transfer" && askPrice > 0) p.askPrice = askPrice;
    else delete p.askPrice;
  }
  // Quem sai da lista ou muda de forma encerra as conversas antigas.
  if (p.transferStatus !== status) {
    coach.proposals = coach.proposals.filter((x) => x.playerId !== p.id);
    await Storage.saveCoachInfo(coach);
  }
  p.transferStatus = status;
  await saveToLocal();
  return true;
}

export async function recallLoan(playerId) {
  const coach = await getMarketCoach();
  const entry = coach.market.loansOut.find((l) => l.player.id === playerId);
  if (!entry) return null;
  const p = returnFromLoan(coach, squad, entry);
  await saveToLocal();
  await Storage.saveCoachInfo(coach);
  return p;
}

/** Exerce a opção de compra de quem está emprestado ao seu clube. */
export async function useBuyOption(playerId) {
  const coach = await getMarketCoach();
  const p = squad.find((x) => x && x.id === playerId);
  if (!p?.loan?.option) return { ok: false, error: "Este empréstimo não tem opção de compra." };
  const { option, from, fromFile, key } = p.loan;
  if (option > marketBudget(coach, squad).spendable) {
    return { ok: false, error: `O caixa e o crédito não cobrem ${formatMoney(option)}.` };
  }
  delete p.loan;
  endBorrow(coach, key, { stays: true, fee: option, from: { file: fromFile, name: from } });
  p.contractMonths = 36;
  await saveToLocal();
  pay(coach, `Opção de compra: ${p.name} (${from})`, option, formatGameDateShort(coach.currentDate));
  addHistory(coach, { name: p.name, from, to: coach.teamName, value: option, type: "Opção de compra" });
  await Storage.saveCoachInfo(coach);
  return { ok: true, text: `<strong>${escapeHtml(p.name)}</strong> agora é do clube, com contrato de 36 meses.` };
}

export async function toggleWatch(entry, listing) {
  const coach = await getMarketCoach();
  const m = coach.market;
  const on = !m.watch.some((w) => w.key === entry.key);
  m.watch = m.watch.filter((w) => w.key !== entry.key);
  if (on) m.watch.push({ key: entry.key, wk: windowKey(coach.currentDate), status: listing.status, ask: listing.ask });
  await Storage.saveCoachInfo(coach);
  return on;
}

export async function saveTalk(talk) {
  const coach = await getMarketCoach();
  coach.market.talks[talk.key] = talk;
  await Storage.saveCoachInfo(coach);
}

export async function saveProposal(prop, closed) {
  const coach = await getMarketCoach();
  coach.proposals = closed
    ? coach.proposals.filter((p) => p.id !== prop.id)
    : coach.proposals.map((p) => (p.id === prop.id ? prop : p));
  await Storage.saveCoachInfo(coach);
}
