import {
  squad,
  setActivePlayerId,
  removePlayer,
  saveToLocal,
} from "../core/appCore.js";
import { showCustomModal } from "../ui/uiModal.js";
import { renderApp } from "../ui/uiMain.js";
import {
  formatMoney,
  getPlayerMarketValue,
  formatGameDateShort,
  getTransferWindowMonthsLabel,
  isTransferWindowOpen,
  escapeHtml,
  isGoalkeeper,
} from "../core/appUtils.js";
import { Storage } from "../core/appStorage.js";
import {
  recordFinanceTransaction,
  getContractRenewalCost,
  getPlayerMonthlyWage,
  canRenewContract,
  renewedContractMonths,
  getRenewalRefusalChance,
  CONTRACT_RENEWAL_WINDOW_MONTHS,
  CONTRACT_RENEWAL_RAISE,
  FREE_AGENT_CONTRACT_MONTHS,
} from "../core/financeEngine.js";
import { careerRNG } from "../core/rng.js";
import { nextPlayerId } from "../core/transferEngine.js";
import { groupForNewSigning } from "../core/squadGroups.js";

export async function openMenu(id) {
  setActivePlayerId(id);
  const { switchMainView } = await import("../ui/views.js");
  const { renderPlayerDetail } = await import("../ui/render.js");

  switchMainView("playerDetail");
  renderPlayerDetail(id);
}

function checkMinimumSquadRestriction(player) {
  const validSquad = squad.filter(Boolean);
  if (validSquad.length <= 11) {
    return "Você precisa manter pelo menos 11 jogadores no elenco para disputar as partidas.";
  }
  if (isGoalkeeper(player)) {
    const gkCount = validSquad.filter((pl) => isGoalkeeper(pl)).length;
    if (gkCount <= 1) {
      return "Você precisa manter pelo menos 1 goleiro no elenco.";
    }
  }
  return null;
}

/** Quem está emprestado ao clube não pode ser vendido, dispensado nem renovado. */
export function loanRestriction(p) {
  return p?.loan
    ? `<strong>${escapeHtml(p.name)}</strong> está emprestado pelo ${escapeHtml(p.loan.from)} e volta em ${formatGameDateShort(p.loan.until)}.`
    : null;
}

export async function sellPlayer(id) {
  const coach = await Storage.getCoachInfo();
  const calType = coach?.calendarType || "eu";
  if (!coach || !isTransferWindowOpen(coach.currentDate, calType)) {
    showCustomModal(
      `<strong>Janela Fechada!</strong><br><br>Vendas só são permitidas durante os períodos de transferência (${getTransferWindowMonthsLabel(calType)}).`,
      "alert",
      "btn-danger",
    );
    return;
  }

  const p = squad.filter(Boolean).find((x) => x.id === id);
  if (!p) {
    showCustomModal("Jogador não encontrado no elenco.", "alert", "btn-warning");
    return;
  }

  const restriction = loanRestriction(p) || checkMinimumSquadRestriction(p);
  if (restriction) {
    showCustomModal(restriction, "alert", "btn-warning");
    return;
  }

  const sellValue = Math.round(getPlayerMarketValue(p) * 0.8);
  const safeName = escapeHtml(p.name);

  const proceed = await showCustomModal(
    `Deseja vender <strong>${safeName}</strong>?<br><br>Retorno financeiro: <strong>${formatMoney(sellValue)}</strong>.`,
    "confirm",
    "btn-danger",
  );

  if (proceed) {
    const latestCoach = (await Storage.getCoachInfo()) || coach;
    const saleDate = latestCoach.currentDate
      ? formatGameDateShort(latestCoach.currentDate)
      : new Date().toLocaleDateString("pt-BR");
    recordFinanceTransaction(latestCoach, {
      type: "revenue",
      category: "transfers",
      desc: `Venda de ${p.name} (mercado)`,
      amount: sellValue,
      dateStr: saleDate,
    });
    latestCoach.proposals = (latestCoach.proposals || []).filter(
      (x) => x.playerId !== id,
    );
    await Storage.saveCoachInfo(latestCoach);
    await Storage.appendInboxMessage({
      id: `transfer-sell-${id}-${Date.now()}`,
      type: "transfer",
      category: "market",
      icon: "banknote",
      color: "var(--accent)",
      title: `Venda Concluída: ${escapeHtml(p.name)}`,
      desc: `Negociação direta rendeu ${formatMoney(sellValue)} ao caixa do clube.`,
      longDesc: `O atleta <strong>${safeName}</strong> foi negociado no mercado por <strong>${formatMoney(sellValue)}</strong>.<br><br>O valor já foi creditado no saldo do clube e na verba de transferências.`,
      actionLabel: "VER FINANÇAS",
      actionView: "finance",
      savedDate: saleDate,
    });
    removePlayer(id);
    const { goBackView } = await import("../ui/views.js");
    renderApp();
    await showCustomModal(
      `Venda realizada! ${formatMoney(sellValue)} adicionados ao orçamento.`,
      "alert",
      "btn-primary",
    );
    goBackView("dashboard");
  }
}

export async function renewPlayerContract(id) {
  const p = squad.filter(Boolean).find((x) => x.id === id);
  if (!p) {
    showCustomModal("Jogador não encontrado no elenco.", "alert", "btn-warning");
    return;
  }
  const coach = await Storage.getCoachInfo();
  const cost = getContractRenewalCost(p);
  const safeName = escapeHtml(p.name);
  if (p.loan) {
    showCustomModal(loanRestriction(p), "alert", "btn-warning");
    return;
  }
  if (!canRenewContract(p)) {
    showCustomModal(
      `A renovação só abre quando faltam ${CONTRACT_RENEWAL_WINDOW_MONTHS} meses ou menos de contrato.`,
      "alert",
      "btn-warning",
    );
    return;
  }
  const monthKey = String(coach?.currentDate || "").slice(0, 7);
  if (p.renewalRefusedMonth && p.renewalRefusedMonth === monthKey) {
    showCustomModal(
      `<strong>${safeName}</strong> já recusou a renovação neste mês. Tente de novo no mês que vem.`,
      "alert",
      "btn-warning",
    );
    return;
  }
  if (!coach || (coach.budget || 0) < cost) {
    showCustomModal(
      `Saldo insuficiente para renovar com <strong>${safeName}</strong>.<br><br>As luvas custam <strong>${formatMoney(cost)}</strong>.`,
      "alert",
      "btn-warning",
    );
    return;
  }
  const proceed = await showCustomModal(
    `Propor renovação a <strong>${safeName}</strong>?<br><br>Novo vínculo: <strong>${renewedContractMonths(p)} meses</strong><br>Salário: ${formatMoney(getPlayerMonthlyWage(p))} → <strong>${formatMoney(Math.round(getPlayerMonthlyWage(p) * CONTRACT_RENEWAL_RAISE))}</strong> /mês<br>Luvas: <strong>${formatMoney(cost)}</strong> (3 salários), pagas só se ele aceitar.`,
    "confirm",
    "btn-primary",
  );
  if (!proceed) return;

  const latestCoach = (await Storage.getCoachInfo()) || coach;
  // Confere de novo: um segundo clique pode ter renovado enquanto este
  // confirm esperava na fila de modais.
  if (!canRenewContract(p) || p.renewalRefusedMonth === monthKey) {
    showCustomModal("Esta proposta já foi respondida.", "alert", "btn-warning");
    return;
  }
  if ((latestCoach.budget || 0) < cost) {
    showCustomModal("Saldo insuficiente para pagar as luvas.", "alert", "btn-warning");
    return;
  }
  // Resposta do jogador pela semente da carreira; vale para o mês inteiro.
  if (careerRNG("renewal", p.id, monthKey).next() < getRenewalRefusalChance(p)) {
    p.renewalRefusedMonth = monthKey;
    await saveToLocal();
    await showCustomModal(
      `<strong>${safeName}</strong> recusou a proposta de renovação. Tente de novo no mês que vem.`,
      "alert",
      "btn-warning",
    );
    return;
  }
  // Contrato primeiro: se algo falhar depois, o clube não paga sem renovar.
  const newMonths = renewedContractMonths(p);
  p.contractMonths = newMonths;
  p.wageMultiplier = Math.round((Number(p.wageMultiplier) > 0 ? Number(p.wageMultiplier) : 1) * CONTRACT_RENEWAL_RAISE * 1000) / 1000;
  delete p.renewalRefusedMonth;
  delete p.contractRollover;
  await saveToLocal();
  recordFinanceTransaction(latestCoach, {
    type: "expense",
    category: "wages",
    desc: `Luvas de renovação: ${p.name}`,
    amount: cost,
    dateStr: formatGameDateShort(latestCoach.currentDate),
  });
  await Storage.saveCoachInfo(latestCoach);
  renderApp();
  await openMenu(id);
  await showCustomModal(
    `Contrato de <strong>${safeName}</strong> renovado: ${newMonths} meses de vínculo, salário de ${formatMoney(getPlayerMonthlyWage(p))} /mês.`,
    "alert",
    "btn-secondary",
  );
}

// Contrata jogador da lista "Sem clube": sem taxa de transferência, só luvas
// de 3 salários e contrato de 24 meses.
export async function signFreeAgent(faId) {
  const coach = await Storage.getCoachInfo();
  const entry = (coach?.freeAgents || []).find((x) => x.faId === faId);
  if (!entry) {
    showCustomModal("Este jogador não está mais disponível.", "alert", "btn-warning");
    return false;
  }
  const p = entry.player;
  const safeName = escapeHtml(p.name);
  const cost = getContractRenewalCost(p);
  // Quem recusou renovar (ou recusou voltar) neste mês recusa de novo.
  const monthKey = String(coach.currentDate || "").slice(0, 7);
  if (p.renewalRefusedMonth === monthKey) {
    showCustomModal(
      `<strong>${safeName}</strong> já recusou voltar neste mês. Tente de novo no mês que vem.`,
      "alert",
      "btn-warning",
    );
    return false;
  }
  if ((coach.budget || 0) < cost) {
    showCustomModal(
      `Saldo insuficiente para contratar <strong>${safeName}</strong>.<br><br>As luvas custam <strong>${formatMoney(cost)}</strong>.`,
      "alert",
      "btn-warning",
    );
    return false;
  }
  const proceed = await showCustomModal(
    `Contratar <strong>${safeName}</strong> sem custo de transferência?<br><br>Contrato: <strong>${FREE_AGENT_CONTRACT_MONTHS} meses</strong><br>Salário: <strong>${formatMoney(getPlayerMonthlyWage(p))}</strong> /mês<br>Luvas: <strong>${formatMoney(cost)}</strong> (3 salários), pagas só se ele aceitar.`,
    "confirm",
    "btn-primary",
  );
  if (!proceed) return false;

  const latest = (await Storage.getCoachInfo()) || coach;
  const stillThere = (latest.freeAgents || []).some((x) => x.faId === faId);
  if (!stillThere || (latest.budget || 0) < cost) {
    showCustomModal("Não foi possível concluir a contratação.", "alert", "btn-warning");
    return false;
  }
  // Resposta pela semente da carreira, como na renovação; vale para o mês.
  if (careerRNG("fa-sign", faId, monthKey).next() < getRenewalRefusalChance(p)) {
    const stored = (latest.freeAgents || []).find((x) => x.faId === faId);
    if (stored) stored.player.renewalRefusedMonth = monthKey;
    await Storage.saveCoachInfo(latest);
    await showCustomModal(
      `<strong>${safeName}</strong> recusou a proposta. Tente de novo no mês que vem.`,
      "alert",
      "btn-warning",
    );
    return false;
  }
  delete p.renewalRefusedMonth;
  const valid = squad.filter(Boolean);
  const used = new Set(valid.map((x) => x.number));
  const number =
    p.number && !used.has(p.number)
      ? p.number
      : [...Array(98).keys()].map((n) => n + 2).find((n) => !used.has(n)) ?? 99;
  squad.push({
    ...p,
    id: nextPlayerId(valid, latest),
    group: groupForNewSigning(valid),
    status: "reserva",
    matchStatus: "normal",
    captain: false,
    fitness: 100,
    form: 0,
    transferStatus: "none",
    contractMonths: FREE_AGENT_CONTRACT_MONTHS,
    number,
  });
  await saveToLocal();

  const dateStr = formatGameDateShort(latest.currentDate);
  latest.freeAgents = (latest.freeAgents || []).filter((x) => x.faId !== faId);
  recordFinanceTransaction(latest, {
    type: "expense",
    category: "transfers",
    desc: `Luvas: ${p.name} (sem clube)`,
    amount: cost,
    dateStr,
  });
  await Storage.saveCoachInfo(latest);
  await Storage.appendInboxMessage({
    id: `transfer-free-${faId}`,
    type: "transfer",
    category: "market",
    icon: "user-plus",
    color: "#00aaff",
    title: `Reforço Anunciado: ${safeName}`,
    desc: `Contratado sem custo de transferência (luvas de ${formatMoney(cost)}).`,
    longDesc: `O atleta <strong>${safeName}</strong> estava sem clube e assinou contrato de ${FREE_AGENT_CONTRACT_MONTHS} meses. Luvas de <strong>${formatMoney(cost)}</strong>.`,
    actionLabel: "VER NA PRANCHETA",
    actionView: "pitch",
    savedDate: dateStr,
  });
  renderApp();
  await showCustomModal(
    `<strong>${safeName}</strong> já está integrado ao seu elenco.`,
    "alert",
    "btn-primary",
  );
  return true;
}

export async function releasePlayer(id) {
  const p = squad.filter(Boolean).find((x) => x.id === id);
  if (!p) {
    showCustomModal("Jogador não encontrado no elenco.", "alert", "btn-warning");
    return;
  }

  const restriction = loanRestriction(p) || checkMinimumSquadRestriction(p);
  if (restriction) {
    showCustomModal(restriction, "alert", "btn-warning");
    return;
  }

  const safeName = escapeHtml(p.name);
  const proceed = await showCustomModal(
    `Deseja rescindir o contrato de <strong>${safeName}</strong>?<br><br><span style="color:var(--danger); font-weight:bold;">Atenção:</span> O clube não receberá nenhum valor por esta ação.`,
    "confirm",
    "btn-danger",
  );

  if (proceed) {
    const coach = await Storage.getCoachInfo();
    if (coach && coach.proposals) {
      coach.proposals = coach.proposals.filter((x) => x.playerId !== id);
      await Storage.saveCoachInfo(coach);
    }
    removePlayer(id);
    const { goBackView } = await import("../ui/views.js");
    renderApp();
    await showCustomModal(
      `Contrato de <strong>${safeName}</strong> rescindido.`,
      "alert",
      "btn-secondary",
    );
    goBackView("dashboard");
  }
}

// Funções legadas mantidas para compatibilidade
export function setEditMode() {}
export function initEditorEvents() {}
export function closeMenu() {
  import("../ui/views.js").then((m) => (m.goBackView || m.switchMainView)("dashboard"));
}
