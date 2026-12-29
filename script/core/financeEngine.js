import { getPlayerMarketValue, formatGameDateShort } from "./appUtils.js";
import { careerRNG } from "./rng.js";
import { getGateMultiplier } from "./clubMood.js";

export const FINANCE_CATEGORIES = {
  transfers: "Transferências",
  wages: "Salários",
  matchday: "Bilheteria",
  sponsor: "Patrocínio & TV",
  prizes: "Premiações",
  other: "Outros",
};

/**
 * Salário mensal estimado do atleta proporcional ao valor de mercado.
 */
export function getPlayerMonthlyWage(p) {
  if (!p) return 0;
  // wageMultiplier guarda os aumentos de renovação (1,10 por renovação).
  const mult = Number(p.wageMultiplier) > 0 ? Number(p.wageMultiplier) : 1;
  return Math.max(15000, Math.round(getPlayerMarketValue(p) * 0.0045 * mult));
}

// Renovação de contrato: +24 meses pagando luvas de 3 salários mensais.
export const CONTRACT_RENEWAL_MONTHS = 24;
export const CONTRACT_RENEWAL_WAGE_MONTHS = 3;
export function getContractRenewalCost(p) {
  return getPlayerMonthlyWage(p) * CONTRACT_RENEWAL_WAGE_MONTHS;
}
// Só renova quem tem até 12 meses de vínculo; o vínculo não passa de 60.
export const CONTRACT_RENEWAL_WINDOW_MONTHS = 12;
export const CONTRACT_MAX_MONTHS = 60;
// Cada renovação aumenta o salário em 10%.
export const CONTRACT_RENEWAL_RAISE = 1.1;

export function canRenewContract(p) {
  return (p?.contractMonths ?? 24) <= CONTRACT_RENEWAL_WINDOW_MONTHS;
}

export function renewedContractMonths(p) {
  return Math.min(CONTRACT_MAX_MONTHS, (p?.contractMonths ?? 24) + CONTRACT_RENEWAL_MONTHS);
}

// Agentes livres: jogador liberado por fim de contrato fica 6 meses na lista
// "Sem clube" do Mercado; contratar custa só luvas e assina 24 meses.
export const FREE_AGENT_MAX_MONTHS = 6;
export const FREE_AGENT_CONTRACT_MONTHS = 24;
const monthNumber = (key) => {
  const [y, m] = String(key || "").slice(0, 7).split("-").map(Number);
  return Number.isFinite(y) && Number.isFinite(m) ? y * 12 + (m - 1) : null;
};

export function toFreeAgentEntries(players = [], currentDate = "", fromClub = "") {
  const since = String(currentDate).slice(0, 7);
  return (players || []).filter(Boolean).map((p) => {
    const {
      captain,
      status,
      matchStatus,
      contractRollover,
      promisedRole,
      roleCheck,
      injury,
      injuryGames,
      suspensionGames,
      ...rest
    } = p;
    return {
      faId: `fa-${currentDate}-${p.id}`,
      since,
      fromClub,
      player: { ...rest, contractMonths: 0 },
    };
  });
}

export function pruneFreeAgents(list = [], currentDate = "") {
  const now = monthNumber(currentDate);
  if (now === null) return [...(list || [])];
  return (list || []).filter((e) => {
    const since = monthNumber(e?.since);
    return since !== null && now - since < FREE_AGENT_MAX_MONTHS;
  });
}

// Chance de o jogador recusar: maior para veterano e para craque.
export function getRenewalRefusalChance(p, moodShift = 0) {
  const ovr = parseFloat(p?.baseOvr ?? p?.ovr ?? p?.rating) || 60;
  const age = p?.age || 25;
  let chance = 0.1;
  if (ovr >= 80) chance += 0.15;
  if (ovr >= 85) chance += 0.1;
  if (age >= 31) chance += 0.15;
  return Math.max(0, Math.min(0.5, chance) + moodShift);
}

// Contrato inicial de carreira nova: 12 a 48 meses, pela semente da carreira,
// para o elenco não vencer inteiro no mesmo mês.
export const INITIAL_CONTRACT_MIN_MONTHS = 12;
export const INITIAL_CONTRACT_MAX_MONTHS = 48;
export function assignInitialContracts(players = []) {
  (players || []).filter(Boolean).forEach((p, i) => {
    p.contractMonths = careerRNG("initial-contract", p.id ?? i).int(
      INITIAL_CONTRACT_MIN_MONTHS,
      INITIAL_CONTRACT_MAX_MONTHS,
    );
  });
  return players;
}

/**
 * Folha salarial mensal total do elenco.
 */
export function calculateMonthlyPayroll(squadList = []) {
  return (squadList || [])
    .filter(Boolean)
    .reduce((sum, p) => sum + getPlayerMonthlyWage(p), 0);
}

/**
 * OVR médio dos 11 principais jogadores do elenco.
 * Usa o baseOvr (sem o bônus de forma): senão o patrocínio mensal pulava de
 * faixa (ex.: 3,5M -> 7,5M) só porque o time estava numa boa sequência.
 */
const clubOvrOf = (p) => Number(p.baseOvr ?? p.ovr ?? p.rating) || 75;
export function calculateClubAverageOvr(squadList = []) {
  const valid = (squadList || []).filter(Boolean);
  if (valid.length === 0) return 75;
  const top11 = [...valid].sort((a, b) => clubOvrOf(b) - clubOvrOf(a)).slice(0, 11);
  return top11.reduce((s, p) => s + clubOvrOf(p), 0) / top11.length;
}

/**
 * Receita mensal recorrente de patrocínio e direitos de TV.
 */
export function calculateMonthlySponsorAndTV(clubOvr = 75) {
  const ovr = Number(clubOvr) || 75;
  if (ovr >= 84) return 12_000_000;
  if (ovr >= 80) return 7_500_000;
  if (ovr >= 75) return 3_500_000;
  if (ovr >= 70) return 1_600_000;
  return 750_000;
}

/**
 * Receita de bilheteria em jogos em casa conforme força dos clubes e competição.
 */
export function calculateMatchdayRevenue({
  isHome = true,
  compType = "league",
  clubOvr = 75,
  oppOvr = 75,
  isWin = false,
} = {}) {
  if (!isHome) return 0;
  const avgOvr = (Number(clubOvr || 75) + Number(oppOvr || 75)) / 2;
  const tierBase = Math.max(250_000, Math.round((avgOvr - 55) * 45_000));
  const compMult =
    compType === "continental"
      ? 1.5
      : compType === "cup"
        ? 1.15
        : compType === "friendly"
          ? 0.45
          : 1.0;
  const winMult = isWin ? 1.15 : 1.0;
  return Math.round(tierBase * compMult * winMult);
}

/**
 * Garante campos financeiros coerentes em coachInfo sem quebrar saves antigos.
 */
export function ensureFinanceFields(coachInfo) {
  if (!coachInfo) return null;
  coachInfo.budget = Number.isFinite(Number(coachInfo.budget))
    ? Number(coachInfo.budget)
    : 0;
  if (!Number.isFinite(Number(coachInfo.transferBudget))) {
    coachInfo.transferBudget = Math.max(0, Math.round(coachInfo.budget * 0.75));
  }
  if (!Array.isArray(coachInfo.transactions)) {
    coachInfo.transactions = [];
  }
  return coachInfo;
}

/**
 * Registra transação financeira categorizada e atualiza caixa + verba de transferências.
 */
export function recordFinanceTransaction(
  coachInfo,
  { type, category = "other", desc, amount, dateStr = "" } = {},
) {
  ensureFinanceFields(coachInfo);
  const val = Math.round(Number(amount) || 0);
  if (!Number.isFinite(val) || val <= 0) return coachInfo;

  const isRev = type === "revenue";
  const signedDelta = isRev ? val : -val;
  coachInfo.budget = Math.round((coachInfo.budget || 0) + signedDelta);

  if (category === "transfers") {
    coachInfo.transferBudget = Math.max(
      0,
      Math.min(
        Math.max(0, coachInfo.budget),
        Math.round((coachInfo.transferBudget || 0) + signedDelta),
      ),
    );
  } else {
    coachInfo.transferBudget = Math.max(
      0,
      Math.min(
        Math.max(0, coachInfo.budget),
        Math.round((coachInfo.transferBudget || 0) + signedDelta * 0.5),
      ),
    );
  }

  coachInfo.transactions.push({
    type: isRev ? "revenue" : "expense",
    category: FINANCE_CATEGORIES[category] ? category : "other",
    desc: desc || "Movimentação",
    amount: val,
    date: dateStr || "",
    timestamp: Date.now(),
  });

  if (coachInfo.transactions.length > 250) {
    coachInfo.transactions = coachInfo.transactions.slice(-250);
  }
  return coachInfo;
}

/**
 * Processa balanço mensal na virada de mês: patrocínio/TV menos folha salarial.
 */
export function processMonthlyFinances(coachInfo, squadList = [], gameDate = null) {
  ensureFinanceFields(coachInfo);
  const dateStr = gameDate
    ? formatGameDateShort(gameDate)
    : new Date().toLocaleDateString("pt-BR");
  const clubOvr = calculateClubAverageOvr(squadList);
  const sponsorIncome = calculateMonthlySponsorAndTV(clubOvr);
  const payrollExpense = calculateMonthlyPayroll(squadList);

  recordFinanceTransaction(coachInfo, {
    type: "revenue",
    category: "sponsor",
    desc: "Patrocínio Máster & Direitos de TV (mensal)",
    amount: sponsorIncome,
    dateStr,
  });

  if (payrollExpense > 0) {
    recordFinanceTransaction(coachInfo, {
      type: "expense",
      category: "wages",
      desc: `Folha salarial mensal (${(squadList || []).filter(Boolean).length} atletas)`,
      amount: payrollExpense,
      dateStr,
    });
  }

  return {
    sponsorIncome,
    payrollExpense,
    netMonthly: sponsorIncome - payrollExpense,
  };
}

/**
 * Processa renda de bilheteria após partidas em casa.
 */
export function processMatchdayFinances(
  coachInfo,
  squadList = [],
  {
    isHome = true,
    compType = "league",
    oppName = "Adversário",
    oppOvr = 75,
    isWin = false,
    gameDate = null,
  } = {},
) {
  if (!isHome || !coachInfo) return 0;
  ensureFinanceFields(coachInfo);
  const clubOvr = calculateClubAverageOvr(squadList);
  const amount = Math.round(
    calculateMatchdayRevenue({
      isHome,
      compType,
      clubOvr,
      oppOvr,
      isWin,
    }) * getGateMultiplier(coachInfo),
  );
  if (amount <= 0) return 0;

  const dateStr = gameDate
    ? formatGameDateShort(gameDate)
    : new Date().toLocaleDateString("pt-BR");
  recordFinanceTransaction(coachInfo, {
    type: "revenue",
    category: "matchday",
    desc: `Bilheteria: vs ${oppName}`,
    amount,
    dateStr,
  });
  return amount;
}
