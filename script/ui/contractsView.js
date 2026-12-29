/**
 * Telas dos contratos: propostas das mangas, saída de contrato (marca ou jogador),
 * processos da Federação e o painel de Finanças que reúne tudo. O clique numa opção
 * só seleciona; quem fecha é o botão de confirmar.
 *
 * `mountSleeveOffer`, `mountDebt` e `mountContractMessage` desenham dentro de
 * qualquer elemento, para o Inbox usar o mesmo bloco de escolha.
 */
import { squad, removePlayer, saveToLocal } from "../core/appCore.js";
import { Storage } from "../core/appStorage.js";
import { escapeHtml, formatGameDateShort, formatMoney } from "../core/appUtils.js";
import { MOOD_GROUPS, describeMoodEffects, getClubMood } from "../core/clubMood.js";
import {
  REFUSE_BRANDS,
  REFUSE_EFFECTS,
  SLEEVE_BRANDS,
  chooseSleeveBrand,
  ensureContracts,
  exitPlayer,
  exitSponsor,
  findBrand,
  quotePlayerExit,
  quoteSponsorExit,
} from "../core/clubContracts.js";
import {
  FEDERATION_EFFECTS,
  INSTALLMENTS,
  findDebt,
  getOpenDebts,
  installmentValue,
  isTransferBanned,
  payDebt,
  splitDebt,
} from "../core/federation.js";
import { showToast } from "./uiUtils.js";

const signed = (n) => `${n > 0 ? "+" : "−"}${Math.abs(n)}`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Efeito nos quatro grupos. Com `all`, mostra também quem não muda. */
function effectChips(effects = {}, all = false) {
  return MOOD_GROUPS.map(({ key, label }) => {
    const v = Number(effects[key]) || 0;
    if (!v) return all ? `<span>${label} 0</span>` : "";
    return `<span class="${v > 0 ? "up" : "down"}">${label} ${signed(v)}</span>`;
  }).join("");
}

/** Lê o coach mais novo, aplica a ação, grava e põe as mensagens no Inbox. */
async function applyToCoach(action) {
  const coach = await Storage.getCoachInfo();
  if (!coach) return { ok: false, reason: "Carreira não encontrada." };
  const result = action(coach);
  await Storage.saveCoachInfo(coach);
  for (const msg of result.messages || []) await Storage.appendInboxMessage(msg);
  return result;
}

/**
 * Bloco de escolha: cartões, depois a confirmação. `options` traz
 * { id, html, question, note, confirm, danger, blocked }. `run(id)` devolve { ok, reason }.
 */
function mountChoices(host, { options, run, onDone }) {
  let picked = null;
  let error = "";
  let busy = false;

  const draw = (focus) => {
    const option = options.find((o) => o.id === picked);
    host.innerHTML = `<div class="ctr-options">${options
      .map(
        (o) => `<button type="button" class="ctr-option${o.highlight ? " default" : ""}" data-option="${o.id}" aria-pressed="${o.id === picked}"${o.blocked ? " disabled" : ""}>${o.html}${o.blocked ? `<small class="ctr-blocked">${escapeHtml(o.blocked)}</small>` : ""}</button>`,
      )
      .join("")}</div>
      ${option ? `<div class="ctr-confirm"><div><b>${escapeHtml(option.question)}</b>${escapeHtml(option.note)}</div><button type="button" class="ctr-btn" data-back>Voltar</button><button type="button" class="ctr-btn ${option.danger ? "danger" : "primary"}" data-confirm>${escapeHtml(option.confirm)}</button></div>` : ""}
      ${error ? `<p class="ctr-error" role="alert">${escapeHtml(error)}</p>` : ""}`;
    host.querySelectorAll("[data-option]").forEach((b) => {
      b.onclick = () => {
        if (busy) return;
        picked = b.dataset.option;
        error = "";
        draw("[data-confirm]");
      };
    });
    const back = host.querySelector("[data-back]");
    if (back) {
      back.onclick = () => {
        if (busy) return;
        const previous = picked;
        picked = null;
        draw(`[data-option="${previous}"]`);
      };
    }
    const confirm = host.querySelector("[data-confirm]");
    if (confirm) {
      confirm.onclick = async () => {
        if (busy) return;
        busy = true;
        confirm.disabled = true;
        try {
          const result = await run(picked);
          if (result.ok) return void (await onDone(result));
          error = result.reason;
          if (result.options) options = result.options;
          picked = null;
        } catch (err) {
          console.error("[contratos]", err);
          error = "Não foi possível concluir. Tente de novo.";
        } finally {
          busy = false;
        }
        draw("[data-option]:not([disabled])");
      };
    }
    if (focus) host.querySelector(focus)?.focus();
  };
  draw();
}

// --- Propostas das mangas -----------------------------------------------------

export function mountSleeveOffer(host, coach, onDone) {
  const { offer } = ensureContracts(coach);
  const brandOption = (b) => ({
    id: b.id,
    highlight: b.default,
    html: `<span class="ctr-brand"><i style="background:${b.color}">${b.initials}</i><span><b>${b.name}</b><small>${b.trade}</small></span></span>
      <span class="ctr-pay up">+${formatMoney(offer.monthly[b.id])}<small>/mês</small>${b.default ? "<em>PADRÃO</em>" : ""}${b.disliked ? '<em class="warn">MALVISTO</em>' : ""}</span><span class="ctr-effects">${effectChips(b.sign)}</span>`,
    question: `Fechar com ${b.name}?`,
    note: "O contrato vai até o fim da temporada. Dá para sair antes, com custo.",
    confirm: "Confirmar patrocínio",
  });
  mountChoices(host, {
    options: [
      ...SLEEVE_BRANDS.map(brandOption),
      {
        id: REFUSE_BRANDS,
        html: `<span class="ctr-brand"><i class="none">—</i><span><b>Recusar as três</b><small>Camisa sem marca na manga</small></span></span><span class="ctr-pay">Sem dinheiro</span><span class="ctr-effects">${effectChips(REFUSE_EFFECTS)}</span>`,
        question: "Recusar as três marcas?",
        note: "A camisa fica sem marca na manga até a próxima temporada.",
        confirm: "Confirmar recusa",
      },
    ],
    run: (id) => applyToCoach((c) => chooseSleeveBrand(c, id, { offerId: offer.id })),
    onDone: async (result) => {
      showToast("Decisão registrada", "success");
      await onDone?.(result);
    },
  });
}

// --- Processo da Federação ------------------------------------------------------

const STAGES = {
  notice: (d) => `Cobrança: pagar até ${formatGameDateShort(d.fineOn)}`,
  fine: (d) => `Multa aplicada. Transfer ban depois de ${formatGameDateShort(d.banOn)}`,
  ban: (d) => (d.banEnded ? "Bloqueio encerrado, dívida em aberto" : "Transfer ban até quitar"),
  installments: (d) => `Parcelada: ${d.installments.paid} de ${INSTALLMENTS} pagas, próxima em ${formatGameDateShort(d.installments.nextDue)}`,
  settled: () => "Quitada",
};

export const debtStatus = (debt) => STAGES[debt.stage](debt);

export function mountDebt(host, coach, debtId, onDone) {
  const debt = findDebt(coach, debtId);
  if (!debt || debt.stage === "settled") {
    host.innerHTML = `<p class="ctr-status">${debt ? "Dívida quitada." : "Este processo não existe mais."}</p>`;
    return;
  }
  const cash = Number(coach.budget) || 0;
  const optionsFor = () => {
    const list = [
      {
        id: "pay",
        html: `<b>Pagar tudo</b><span class="ctr-pay down">−${formatMoney(debt.due)}</span><span class="ctr-effects">${effectChips(FEDERATION_EFFECTS.settled)}</span>`,
        question: `Pagar ${formatMoney(debt.due)}?`,
        note: "O processo termina na hora.",
        confirm: "Confirmar pagamento",
        blocked: cash < debt.due ? "O caixa não cobre este valor." : null,
      },
    ];
    if (debt.stage === "notice") {
      const value = installmentValue(debt);
      list.push({
        id: "split",
        html: `<b>Parcelar em ${INSTALLMENTS} vezes</b><span class="ctr-pay down">−${formatMoney(value)}<small> hoje</small></span><small>As outras saem do caixa a cada 30 dias. Atrasar uma leva ao transfer ban.</small>`,
        question: `Parcelar em ${INSTALLMENTS} vezes de ${formatMoney(value)}?`,
        note: "A primeira parcela sai do caixa agora.",
        confirm: "Confirmar parcelas",
        blocked: cash < value ? "O caixa não cobre a primeira parcela." : null,
      });
    }
    return list;
  };
  host.innerHTML = `<p class="ctr-status${debt.stage === "ban" && !debt.banEnded ? " bad" : ""}">${escapeHtml(debtStatus(debt))}</p><div></div>`;
  mountChoices(host.lastElementChild, {
    options: optionsFor(),
    run: (id) => applyToCoach((c) => (id === "pay" ? payDebt(c, debtId) : splitDebt(c, debtId))),
    onDone: async (result) => {
      showToast("Pagamento registrado", "success");
      await onDone?.(result);
    },
  });
}

// --- Mensagem do Inbox -------------------------------------------------------------

/**
 * Estado atual da mensagem de contrato, ou null se ela for de outro assunto.
 * `pending` leva a conversa para "Esperando sua resposta"; `late` diz o que
 * acontece se o prazo passar.
 */
export function contractMessageState(coach, msg) {
  const link = msg?._contract;
  if (link?.type === "sleeve-offer") {
    const offer = coach?.sleeve?.offer;
    const open = Boolean(offer && offer.id === link.offerId);
    return { pending: open, deadline: open ? offer.expiresAt : null, late: `sem escolha, vale ${SLEEVE_BRANDS.find((b) => b.default).name}` };
  }
  if (link?.type === "federation") {
    const debt = findDebt(coach, link.debtId);
    const deadline = debt?.stage === "notice" ? debt.fineOn : debt?.stage === "fine" ? debt.banOn : null;
    return { pending: Boolean(deadline), deadline, late: debt?.stage === "notice" ? "depois, multa de 10%" : "depois, transfer ban", debt };
  }
  return null;
}

/** Desenha o bloco de escolha da mensagem dentro de `host`. */
export function mountContractMessage(host, coach, msg, onDone) {
  const link = msg?._contract;
  if (link?.type === "federation") return mountDebt(host, coach, link.debtId, onDone);
  if (link?.type !== "sleeve-offer") return;
  if (contractMessageState(coach, msg).pending) return mountSleeveOffer(host, coach, onDone);
  host.innerHTML = `<p class="ctr-status">Esta proposta já foi respondida.</p>`;
}

// --- Saída de contrato ---------------------------------------------------------------

function exitOptions(quote) {
  return quote.options.map((o) => ({
    id: o.id,
    blocked: o.blocked,
    danger: true,
    html: `<b>${o.label}</b><span class="ctr-pay down">${o.debt ? `Dívida de ${formatMoney(o.cost)}` : `−${formatMoney(o.cost)}`}</span>${o.chance ? `<small>${Math.round(o.chance * 100)}% de chance de aceitarem. Uma tentativa por mês.</small>` : ""}<span class="ctr-effects">${effectChips(o.effects, true)}</span><small>${escapeHtml(o.after)}</small>`,
    question: `${o.label} com ${quote.subject}?`,
    note: o.debt
      ? `Nada sai do caixa hoje. A Federação cobra ${formatMoney(o.cost)} em 30 dias.`
      : o.chance
        ? `Se aceitarem, saem ${formatMoney(o.cost)} do caixa agora.`
        : `Saem ${formatMoney(o.cost)} do caixa agora.`,
    confirm: o.chance ? "Propor acordo" : "Confirmar saída",
  }));
}

/** Janela com as três saídas. Resolve com o resultado, ou null se fechar sem sair. */
function openExitDialog(getQuote, run) {
  return new Promise((resolve) => {
    const quote = getQuote();
    const dialog = document.createElement("dialog");
    dialog.className = "ctr-dialog";
    dialog.setAttribute("aria-labelledby", "ctrDialogTitle");
    dialog.innerHTML = `<div class="ctr-dialog-head"><h2 id="ctrDialogTitle">${escapeHtml(quote.title)}</h2><button type="button" class="ctr-btn" data-close>Fechar</button></div>
      <p class="ctr-facts">${formatMoney(quote.monthly)} por mês · ${plural(quote.months, "mês restante", "meses restantes")} · ${quote.remainingLabel}: <b>${formatMoney(quote.remaining)}</b></p><div data-choices></div>`;
    let outcome = null;
    dialog.addEventListener("close", () => {
      dialog.remove();
      resolve(outcome);
    });
    dialog.querySelector("[data-close]").onclick = () => dialog.close();
    mountChoices(dialog.querySelector("[data-choices]"), {
      options: exitOptions(quote),
      run: async (id) => {
        const result = await run(id);
        return result.ok ? result : { ...result, options: exitOptions(getQuote()) };
      },
      onDone: (result) => {
        outcome = result;
        dialog.close();
      },
    });
    document.body.appendChild(dialog);
    dialog.showModal();
  });
}

export async function openSponsorExit() {
  let coach = await Storage.getCoachInfo();
  if (!coach || !quoteSponsorExit(coach)) return null;
  const result = await openExitDialog(
    () => quoteSponsorExit(coach),
    (id) =>
      applyToCoach((latest) => {
        coach = latest;
        return exitSponsor(latest, id);
      }),
  );
  if (result) showToast("Contrato encerrado", "success");
  return result;
}

/** Dispensa um jogador do elenco. Elenco é gravado antes do coach, como no resto do jogo. */
export async function openPlayerExit(player) {
  let coach = await Storage.getCoachInfo();
  if (!coach) return null;
  return openExitDialog(
    () => quotePlayerExit(coach, player, squad),
    async (id) => {
      if (!squad.includes(player)) return { ok: false, reason: "Este jogador não está mais no elenco." };
      coach = await Storage.getCoachInfo();
      const result = exitPlayer(coach, player, squad, id);
      if (result.ok) removePlayer(player.id);
      await saveToLocal();
      await Storage.saveCoachInfo(coach);
      for (const msg of result.messages) await Storage.appendInboxMessage(msg);
      return result;
    },
  );
}

// --- Painel de Finanças -----------------------------------------------------------------

function sponsorHtml(coach) {
  const { contract, offer, skipSeason } = coach.sleeve;
  if (contract) {
    const b = findBrand(contract.brandId);
    return `<div class="ctr-brand"><i style="background:${b.color}">${b.initials}</i><span><b>${b.name}</b><small>${b.trade}</small></span></div>
      <p class="ctr-pay up">+${formatMoney(contract.monthly)}<small>/mês</small></p><p class="ctr-note">${plural(contract.monthsLeft, "pagamento restante", "pagamentos restantes")} nesta temporada.</p>
      <button type="button" class="ctr-btn" data-exit-sponsor>Sair do contrato</button>`;
  }
  if (offer) return `<p class="ctr-status">Escolher até ${formatGameDateShort(offer.expiresAt)}. Sem escolha, vale ${SLEEVE_BRANDS.find((b) => b.default).name}.</p>`;
  if (getOpenDebts(coach).some((d) => d.kind === "sponsor")) return `<p class="ctr-note">Nenhuma marca negocia até o clube quitar a dívida do rompimento.</p>`;
  return `<p class="ctr-note">${skipSeason ? "Novas marcas só na próxima temporada." : "Nenhuma marca na mesa agora."}</p>`;
}

function moodHtml(coach) {
  const mood = getClubMood(coach);
  const effects = describeMoodEffects(coach);
  return MOOD_GROUPS.map(
    ({ key, label }) => `<div class="ctr-mood"><span>${label}</span><span class="ctr-meter" role="img" aria-label="${label}: ${mood[key]} de 100"><i class="${mood[key] >= 60 ? "good" : mood[key] >= 35 ? "" : "bad"}" style="width:${mood[key]}%"></i></span><b>${mood[key]}</b><small>${effects[key]}</small></div>`,
  ).join("");
}

/** Bloco "Contratos e clima do clube" de Finanças. `onChange` redesenha a tela. */
export async function renderContractsPanel(host, onChange) {
  const coach = await Storage.getCoachInfo();
  if (!host || !coach) return;
  ensureContracts(coach);
  const debts = getOpenDebts(coach);
  const banned = isTransferBanned(coach);
  host.className = "ctr-panel";
  host.innerHTML = `
    <section class="ctr-block"><h3>Patrocínio das mangas</h3>${sponsorHtml(coach)}</section>
    <section class="ctr-block"><h3>Federação${banned ? '<em class="ctr-ban">TRANSFER BAN</em>' : ""}</h3>${debts.length ? "" : '<p class="ctr-note">Nenhuma dívida em aberto.</p>'}<div data-debts></div></section>
    <section class="ctr-block"><h3>Clima do clube</h3>${moodHtml(coach)}</section>
    ${coach.sleeve.offer ? '<div class="ctr-wide" data-offer></div>' : ""}`;
  for (const debt of debts) {
    const box = document.createElement("div");
    box.className = "ctr-debt";
    box.innerHTML = `<p><b>${escapeHtml(debt.creditor)}</b> · ${formatMoney(debt.due)}</p><div></div>`;
    mountDebt(box.lastElementChild, coach, debt.id, onChange);
    host.querySelector("[data-debts]").appendChild(box);
  }
  const offerHost = host.querySelector("[data-offer]");
  if (offerHost) mountSleeveOffer(offerHost, coach, onChange);
  const exit = host.querySelector("[data-exit-sponsor]");
  if (exit) {
    exit.onclick = async () => {
      if (await openSponsorExit()) await onChange?.();
    };
  }
}
