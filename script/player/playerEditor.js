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
} from "../core/financeEngine.js";
import { careerRNG } from "../core/rng.js";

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

  const restriction = checkMinimumSquadRestriction(p);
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

export async function releasePlayer(id) {
  const p = squad.filter(Boolean).find((x) => x.id === id);
  if (!p) {
    showCustomModal("Jogador não encontrado no elenco.", "alert", "btn-warning");
    return;
  }

  const restriction = checkMinimumSquadRestriction(p);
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
