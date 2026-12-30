/**
 * Converte a data do jogo ("AAAA-MM-DD") em Date no fuso LOCAL.
 * new Date("2024-07-01") é interpretado como UTC e, no Brasil (UTC-3),
 * vira 30/06 — o que fechava a janela de transferências e errava o calendário.
 */
export const escapeHtml = (value) => {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
};

export const isGoalkeeper = (player) => {
  const pos = player?.aptitude?.[0];
  return pos === "GOL" || pos === "GL";
};

export const parseGameDate = (gameDate) => {
  if (gameDate instanceof Date) {
    return isNaN(gameDate.getTime()) ? new Date() : new Date(gameDate.getTime());
  }
  if (typeof gameDate === "string") {
    const m = gameDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3], 12, 0, 0);
  }
  const d = gameDate ? new Date(gameDate) : new Date();
  return isNaN(d.getTime()) ? new Date() : d;
};

/** Formata um Date local como "AAAA-MM-DD" (formato salvo no coachInfo). */
export const toGameDateStr = (date) => {
  const valid = date instanceof Date && !isNaN(date.getTime()) ? date : parseGameDate(date);
  const y = valid.getFullYear();
  const m = String(valid.getMonth() + 1).padStart(2, "0");
  const d = String(valid.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

/** Formata a data do jogo como "DD/MM/AAAA". */
export const formatGameDateShort = (gameDate) =>
  parseGameDate(gameDate).toLocaleDateString("pt-BR");

/** "br" para calendário sul-americano, "eu" para o europeu. */
export const normalizeCalendarType = (type) => {
  const t = String(type || "").toLowerCase();
  return t === "br" || t === "brazil" || t === "southam" ? "br" : "eu";
};

/** Texto com os meses em que a janela abre, conforme o calendário. */
export const getTransferWindowMonthsLabel = (leagueType = "br") =>
  normalizeCalendarType(leagueType) === "br"
    ? "Janeiro, Fevereiro, Julho e Agosto"
    : "Janeiro, Julho e Agosto";

export const normalizeStr = (str) => {
  return str
    ? str
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
    : "";
};

/**
 * Calcula o valor de mercado baseado em OVR e Idade
 */
export const calculateMarketValue = (rating, age = 25) => {
  const r = Math.max(1, parseFloat(rating) || 50);
  // Nova base: 80 OVR ~ 30M | 90 OVR ~ 150M | 95 OVR ~ 250M
  let base = Math.pow(r / 55, 6.5) * 1000000;
  
  // Fator Idade: Jovens valem muito mais, veteranos desvalorizam
  let ageFactor = 1;
  const parsedAge = parseInt(age) || 25;
  if (parsedAge <= 21) ageFactor = 1.6;
  else if (parsedAge <= 25) ageFactor = 1.3;
  else if (parsedAge >= 32) ageFactor = Math.max(0.1, 1 - (parsedAge - 32) * 0.15);
  
  return Math.round(base * ageFactor);
};

/**
 * Curva de variação do momento (p.form entre -2 e +2) estilo PES/eFootball.
 */
// Bônus positivos reduzidos (antes +2/+4): uma única boa atuação (nota >= 8)
// sobe a forma em +1 e inflava o OVR exibido em +2 logo após um jogo (+4 com
// a segunda). Agora cada degrau de forma vale +1 OVR, então um jogo sozinho
// nunca move o OVR exibido mais de 1 ponto. O baseOvr não é alterado por jogos.
export const FORM_OVR_DELTAS = {
  2: 2.0,
  1: 1.0,
  0: 0,
  "-1": -2.5,
  "-2": -5.0,
};

export const FORM_MATCH_FACTORS = {
  2: 1.08,
  1: 1.04,
  0: 1.0,
  "-1": 0.95,
  "-2": 0.9,
};

export const getFormOvrDelta = (form) => {
  const clamped = Math.max(-2, Math.min(2, Math.round(Number(form) || 0)));
  return FORM_OVR_DELTAS[clamped] ?? 0;
};

export const getFormMatchFactor = (form) => {
  const clamped = Math.max(-2, Math.min(2, Math.round(Number(form) || 0)));
  return FORM_MATCH_FACTORS[clamped] ?? 1.0;
};

/**
 * Calcula o OVR efetivo do jogador somando o bônus/penalidade do momento (p.form).
 */
export const getEffectiveOvr = (p) => {
  if (!p) return 75;
  const base = Number(p.baseOvr ?? p.ovr ?? p.rating);
  const safeBase = Number.isFinite(base) && base > 0 ? base : 75;
  const form = Number.isFinite(Number(p.form)) ? Number(p.form) : 0;
  return Math.min(99.9, Math.max(1, Math.round((safeBase + getFormOvrDelta(form)) * 10) / 10));
};

/**
 * Valor de mercado de um jogador do elenco. Muitos jogadores vindos dos
 * arquivos de time não têm `marketValue`, o que gerava propostas e vendas de €0.
 */
export const getPlayerMarketValue = (p) => {
  if (!p) return 0;
  if (p.marketValue && p.marketValue > 0) return p.marketValue;
  const ovr = parseFloat(p.baseOvr ?? p.ovr ?? p.rating) || 60;
  return calculateMarketValue(ovr, p.age || 25);
};

export const normalizePlayer = (p) => {
  if (!p || typeof p !== "object") return null;
  if (Array.isArray(p.aptitude) && p.aptitude.length > 0) {
    p.aptitude = p.aptitude.map((pos) => (pos === "GL" ? "GOL" : pos));
  } else {
    p.aptitude = ["MC"];
  }
  const base = Number(p.baseOvr ?? p.ovr ?? p.rating);
  const safeBase = Number.isFinite(base) && base > 0 ? base : 75;
  p.baseOvr = safeBase;
  p.form = Number.isFinite(Number(p.form)) ? Number(p.form) : 0;
  const effective = getEffectiveOvr(p);
  p.rating = effective;
  p.ovr = Math.round(effective);
  p.fitness = Number.isFinite(Number(p.fitness)) ? Number(p.fitness) : 100;
  p.contractMonths = p.contractMonths ?? 24;
  p.matchStatus = p.matchStatus || "normal";
  p.transferStatus = p.transferStatus || "none";
  p.group = p.group === "principal" || p.group === "B" ? p.group : "B";
  if (!Array.isArray(p.playstyles)) {
    p.playstyles = p.playstyle ? [p.playstyle] : [];
  }
  if (!p.marketValue || p.marketValue <= 0) {
    p.marketValue = getPlayerMarketValue(p);
  }
  return p;
};

/**
 * Formata valores numéricos para moeda (Ex: € 150.5M)
 */
export const formatMoney = (value) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return "€0";
  const isNegative = num < 0;
  const abs = Math.abs(num);
  const sign = isNegative ? "-" : "";
  if (abs >= 1e9) return `${sign}€${(abs / 1e9).toFixed(2).replace(".", ",")}B`;
  if (abs >= 1e6) return `${sign}€${(abs / 1e6).toFixed(1).replace(".", ",")}M`;
  if (abs >= 1e3) return `${sign}€${(abs / 1e3).toFixed(0)}K`;
  return `${sign}€${Math.round(abs)}`;
};

/**
 * Define o orçamento inicial baseado no nível do time
 */
export const getStartingBudget = (teamOvr) => {
  const ovr = parseInt(teamOvr) || 75;
  if (ovr >= 85) return 250000000; // Real Madrid, Man City, etc
  if (ovr >= 80) return 80000000;  // Dortmund, Milan, etc
  if (ovr >= 75) return 25000000;  // Times médios
  return 5000000;  // Times pequenos
};

/**
 * Verifica se a janela de transferências está aberta baseado na liga e data
 * Brasil: Jan/Fev (Início) e Jul/Ago (Meio)
 * Europa: Jul/Ago (Início) e Jan (Meio)
 */
export const isTransferWindowOpen = (gameDate, leagueType = "br") => {
  if (!gameDate) return false;
  const date = parseGameDate(gameDate);
  const month = date.getMonth() + 1; // 1-12

  if (normalizeCalendarType(leagueType) === "br") {
    return [1, 2, 7, 8].includes(month);
  } else {
    // Europa e outros (Jul/Ago e Jan)
    return [1, 7, 8].includes(month);
  }
};

/** Último dia ("AAAA-MM-DD") da janela aberta na data; null com a janela fechada. */
export const transferWindowCloseDate = (gameDate, leagueType = "br") => {
  if (!isTransferWindowOpen(gameDate, leagueType)) return null;
  const day = parseGameDate(gameDate);
  // Fim do mês: a janela sempre abre e fecha em meses inteiros.
  const endOfMonth = (offset) => toGameDateStr(new Date(day.getFullYear(), day.getMonth() + offset + 1, 0));
  let offset = 0;
  while (isTransferWindowOpen(endOfMonth(offset + 1), leagueType)) offset++;
  return endOfMonth(offset);
};

/**
 * Formata a data do jogo para exibição
 */
export const formatGameDate = (gameDate) => {
  const date = parseGameDate(gameDate);
  const daysOfWeek = [
    "Domingo",
    "Segunda",
    "Terça",
    "Quarta",
    "Quinta",
    "Sexta",
    "Sábado",
  ];
  const day = date.getDate().toString().padStart(2, "0");
  const months = [
    "Janeiro",
    "Fevereiro",
    "Março",
    "Abril",
    "Maio",
    "Junho",
    "Julho",
    "Agosto",
    "Setembro",
    "Outubro",
    "Novembro",
    "Dezembro",
  ];
  return `${daysOfWeek[date.getDay()]}, ${day} de ${months[date.getMonth()]} de ${date.getFullYear()}`;
};

const PITCH_NAME_SUFFIX_RE = /^(jr\.?|sr\.?|filho|neto|sobrinho|ii|iii|iv)$/i;

/** Nome curto no campinho: o sobrenome, com o anterior quando ele é só um sufixo ("Vini Jr."). */
export function formatPitchShortName(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  const last = parts[parts.length - 1];
  if (parts.length >= 2 && PITCH_NAME_SUFFIX_RE.test(last)) {
    return `${parts[parts.length - 2]} ${last}`;
  }
  return last;
}
