/**
 * Federação: cobra dívida de contrato rompido sem pagar. Cobrança com 30 dias,
 * depois multa, depois transfer ban até quitar (no máximo três janelas).
 *
 * Tudo sai das datas da carreira: `advanceFederation` pode ser chamado quantas
 * vezes for preciso e aplica cada etapa uma vez só, mesmo se o calendário pular
 * várias semanas. As funções mudam o coach e devolvem as mensagens; quem chama
 * grava o coach e põe as mensagens no Inbox.
 */
import { applyGroupEffects } from "./clubMood.js";
import { recordFinanceTransaction } from "./financeEngine.js";
import {
  escapeHtml,
  formatGameDateShort,
  formatMoney,
  isTransferWindowOpen,
  parseGameDate,
  toGameDateStr,
} from "./appUtils.js";

export const FINE_AFTER_DAYS = 30;
export const BAN_AFTER_DAYS = 60;
export const FINE_RATE = 0.1;
export const INSTALLMENTS = 3;
export const INSTALLMENT_DAYS = 30;
export const BAN_MAX_WINDOWS = 3;

export const FEDERATION_EFFECTS = {
  fine: { board: -2, crowd: 0, squad: -1, staff: -2 },
  ban: { board: -3, crowd: -3, squad: -3, staff: -2 },
  settled: { board: 2, crowd: 0, squad: 2, staff: 2 },
};

export function addDays(iso, days) {
  const d = parseGameDate(iso);
  d.setDate(d.getDate() + days);
  return toGameDateStr(d);
}

export const getDebts = (coach) => (Array.isArray(coach?.debts) ? coach.debts : []);
export const findDebt = (coach, id) => getDebts(coach).find((d) => d.id === id) || null;
export const getOpenDebts = (coach) => getDebts(coach).filter((d) => d.stage !== "settled");
export const isTransferBanned = (coach) => getOpenDebts(coach).some((d) => d.stage === "ban" && !d.banEnded);

export const TRANSFER_BAN_TEXT = "O clube está em transfer ban. Quite a dívida em Finanças para voltar a contratar.";

/** Aviso para as telas de contratação; null quando o clube pode contratar. */
export function getTransferBanNotice(coach) {
  if (!isTransferBanned(coach)) return null;
  const total = getOpenDebts(coach)
    .filter((d) => d.stage === "ban" && !d.banEnded)
    .reduce((sum, d) => sum + d.due, 0);
  return `<strong>Transfer ban da Federação</strong><br><br>O clube não pode contratar, nem jogador sem clube, até quitar <strong>${formatMoney(total)}</strong>. Pague em Finanças.`;
}

function message(coach, debt, step, { title, desc, longDesc, icon = "flag", color = "var(--warning)" }) {
  return {
    id: `federacao-${debt.id}-${step}`,
    type: "federation",
    category: "management",
    icon,
    color,
    title,
    desc,
    longDesc,
    actionLabel: "VER CONTRATOS",
    actionView: "finance",
    savedDate: formatGameDateShort(coach.currentDate),
    _contract: { type: "federation", debtId: debt.id },
  };
}

/** Abre o processo de uma dívida nova. `kind`: "sponsor" ou "player". */
export function openDebt(coach, { kind, creditor, amount }) {
  const date = coach.currentDate;
  coach.debts = getDebts(coach);
  coach.debtCount = (Number(coach.debtCount) || 0) + 1;
  const debt = {
    id: `d${coach.debtCount}`,
    kind,
    creditor,
    original: Math.round(amount),
    due: Math.round(amount),
    openedAt: date,
    fineOn: addDays(date, FINE_AFTER_DAYS),
    banOn: addDays(date, BAN_AFTER_DAYS),
    stage: "notice",
    installments: null,
  };
  coach.debts.push(debt);
  const who = escapeHtml(creditor);
  return {
    debt,
    messages: [
      message(coach, debt, "cobranca", {
        title: `Cobrança da Federação: ${who}`,
        desc: `${formatMoney(debt.due)} a pagar até ${formatGameDateShort(debt.fineOn)}`,
        longDesc: `A Federação recebeu a reclamação de <strong>${who}</strong> por contrato rompido sem pagamento.<br><br><strong>Valor cobrado:</strong> ${formatMoney(debt.due)}<br><strong>Prazo:</strong> ${formatGameDateShort(debt.fineOn)}<br><br>O clube pode pagar à vista ou em ${INSTALLMENTS} vezes. Sem pagamento no prazo, a dívida sobe ${FINE_RATE * 100}%. Em ${formatGameDateShort(debt.banOn)}, o clube fica proibido de contratar.`,
      }),
    ],
  };
}

function settle(coach, debt) {
  debt.stage = "settled";
  debt.due = 0;
  debt.settledAt = coach.currentDate;
  applyGroupEffects(coach, FEDERATION_EFFECTS.settled, {
    source: "federacao",
    message: `Dívida com ${debt.creditor} quitada.`,
  });
  const banned = isTransferBanned(coach);
  const who = escapeHtml(debt.creditor);
  return message(coach, debt, "quitada", {
    icon: "check-circle",
    color: "var(--accent)",
    title: `Dívida quitada: ${who}`,
    desc: banned ? "Outra dívida mantém o transfer ban" : "O processo na Federação foi encerrado",
    longDesc: `A Federação confirma o pagamento a <strong>${who}</strong> e encerra o processo.${banned ? "<br><br>O transfer ban continua por causa de outra dívida." : ""}`,
  });
}

function startBan(coach, debt, date, reason) {
  const alreadyBanned = isTransferBanned(coach);
  debt.stage = "ban";
  debt.banAt = date;
  if (!alreadyBanned) {
    applyGroupEffects(coach, FEDERATION_EFFECTS.ban, {
      source: "federacao",
      message: `Transfer ban pela dívida com ${debt.creditor}.`,
      at: date,
    });
  }
  return message(coach, debt, "ban", {
    icon: "ban",
    color: "var(--danger)",
    title: "Transfer ban: o clube não pode contratar",
    desc: `Vale até quitar ${formatMoney(debt.due)} com ${escapeHtml(debt.creditor)}`,
    longDesc: `${reason}<br><br><strong>Valor para liberar:</strong> ${formatMoney(debt.due)}<br><br>O clube não contrata ninguém, nem jogador sem clube. Vender e renovar continuam permitidos. O bloqueio dura no máximo ${BAN_MAX_WINDOWS} janelas, mas a dívida continua.`,
  });
}

/** Data em que a enésima janela fecha depois de `from`, ou null se ainda não fechou até `to`. */
function windowCloseDate(from, to, calendarType, count) {
  let open = isTransferWindowOpen(from, calendarType);
  let closed = 0;
  for (let iso = addDays(from, 1); iso <= to; iso = addDays(iso, 1)) {
    const now = isTransferWindowOpen(iso, calendarType);
    if (open && !now && ++closed === count) return iso;
    open = now;
  }
  return null;
}

function chargeInstallments(coach, debt, date) {
  const plan = debt.installments;
  while (plan && plan.paid < INSTALLMENTS && plan.nextDue <= date) {
    const value = plan.paid === INSTALLMENTS - 1 ? debt.due : Math.min(plan.value, debt.due);
    if ((Number(coach.budget) || 0) < value) {
      const late = plan.nextDue;
      debt.installments = null;
      return [
        startBan(coach, debt, late, `A parcela de ${formatMoney(value)} venceu em ${formatGameDateShort(late)} e o caixa não cobriu.`),
      ];
    }
    payInstallment(coach, debt, value, plan.nextDue);
    if (debt.due <= 0) return [settle(coach, debt)];
  }
  return [];
}

function payInstallment(coach, debt, value, date) {
  const plan = debt.installments;
  recordFinanceTransaction(coach, {
    type: "expense",
    category: "other",
    desc: `Federação: parcela ${plan.paid + 1} de ${INSTALLMENTS} (${debt.creditor})`,
    amount: value,
    dateStr: formatGameDateShort(date),
  });
  plan.paid += 1;
  plan.nextDue = addDays(plan.nextDue, INSTALLMENT_DAYS);
  debt.due -= value;
}

/** Leva cada processo até a data atual da carreira. */
export function advanceFederation(coach) {
  const messages = [];
  const date = coach?.currentDate;
  if (!date) return messages;
  for (const debt of getOpenDebts(coach)) {
    if (debt.stage === "installments") messages.push(...chargeInstallments(coach, debt, date));
    if (debt.stage === "notice" && date > debt.fineOn) {
      const extra = Math.round(debt.due * FINE_RATE);
      debt.due += extra;
      debt.stage = "fine";
      applyGroupEffects(coach, FEDERATION_EFFECTS.fine, {
        source: "federacao",
        message: `Multa da Federação pela dívida com ${debt.creditor}.`,
        at: debt.fineOn,
      });
      messages.push(
        message(coach, debt, "multa", {
          title: `Multa da Federação: +${formatMoney(extra)}`,
          desc: `A dívida com ${escapeHtml(debt.creditor)} subiu para ${formatMoney(debt.due)}`,
          longDesc: `O prazo venceu em ${formatGameDateShort(debt.fineOn)} sem pagamento a <strong>${escapeHtml(debt.creditor)}</strong>.<br><br><strong>Multa:</strong> ${formatMoney(extra)}<br><strong>Total a pagar:</strong> ${formatMoney(debt.due)}<br><br>Se o clube não quitar até ${formatGameDateShort(debt.banOn)}, fica proibido de contratar.`,
        }),
      );
    }
    if (debt.stage === "fine" && date > debt.banOn) {
      messages.push(startBan(coach, debt, debt.banOn, `São ${BAN_AFTER_DAYS} dias sem pagamento a <strong>${escapeHtml(debt.creditor)}</strong>.`));
    }
    if (debt.stage === "ban" && !debt.banEnded) {
      const end = windowCloseDate(debt.banAt, date, coach.calendarType || "eu", BAN_MAX_WINDOWS);
      if (end) {
        debt.banEnded = end;
        messages.push(
          message(coach, debt, "ban-fim", {
            title: isTransferBanned(coach) ? "Um dos bloqueios da Federação terminou" : "Fim do transfer ban",
            desc: `A dívida de ${formatMoney(debt.due)} continua aberta`,
            longDesc: `O bloqueio pela dívida com <strong>${escapeHtml(debt.creditor)}</strong> chegou ao limite de ${BAN_MAX_WINDOWS} janelas e terminou.<br><br><strong>Dívida em aberto:</strong> ${formatMoney(debt.due)}${isTransferBanned(coach) ? "<br><br>Outra dívida ainda impede o clube de contratar." : ""}`,
          }),
        );
      }
    }
  }
  return messages;
}

/** Paga tudo o que falta, em qualquer etapa. */
export function payDebt(coach, debtId) {
  const messages = advanceFederation(coach);
  const debt = findDebt(coach, debtId);
  if (!debt || debt.stage === "settled") return { ok: false, reason: "Esta dívida já foi quitada.", messages };
  if ((Number(coach.budget) || 0) < debt.due) {
    return { ok: false, reason: `O caixa não cobre ${formatMoney(debt.due)}.`, messages };
  }
  recordFinanceTransaction(coach, {
    type: "expense",
    category: "other",
    desc: `Federação: dívida com ${debt.creditor}`,
    amount: debt.due,
    dateStr: formatGameDateShort(coach.currentDate),
  });
  debt.installments = null;
  messages.push(settle(coach, debt));
  return { ok: true, messages };
}

export const installmentValue = (debt) => Math.ceil(debt.due / INSTALLMENTS);

/** Parcela em 3 vezes: a primeira na hora, as outras a cada 30 dias, debitadas do caixa. */
export function splitDebt(coach, debtId) {
  const messages = advanceFederation(coach);
  const debt = findDebt(coach, debtId);
  if (!debt || debt.stage !== "notice") {
    return { ok: false, reason: "O parcelamento só vale dentro do prazo da cobrança.", messages };
  }
  const value = installmentValue(debt);
  if ((Number(coach.budget) || 0) < value) {
    return { ok: false, reason: `O caixa não cobre a primeira parcela, de ${formatMoney(value)}.`, messages };
  }
  debt.stage = "installments";
  debt.installments = { value, paid: 0, nextDue: coach.currentDate };
  payInstallment(coach, debt, value, coach.currentDate);
  messages.push(
    message(coach, debt, "parcelas", {
      title: `Dívida parcelada: ${escapeHtml(debt.creditor)}`,
      desc: `Próxima parcela em ${formatGameDateShort(debt.installments.nextDue)}`,
      longDesc: `A Federação aceitou o pagamento em ${INSTALLMENTS} vezes.<br><br><strong>Parcela:</strong> ${formatMoney(value)}<br><strong>Falta pagar:</strong> ${formatMoney(debt.due)}<br><strong>Próxima parcela:</strong> ${formatGameDateShort(debt.installments.nextDue)}<br><br>As parcelas saem do caixa sozinhas. Se o caixa não cobrir uma delas, começa o transfer ban.`,
    }),
  );
  return { ok: true, messages };
}
