// Partida da seleção com as telas do clube (etapa 3 do tempo dia a dia).
//
// O técnico de seleção joga a etapa da Data FIFA no mesmo pré-jogo, partida,
// Banco e pós-jogo do clube. Este módulo só prepara e grava: monta os dois
// times no formato que o motor lê e, no fim, registra o placar na janela
// (fifaWindow.js). Nada aqui toca o elenco, o caixa ou o calendário do clube.
import { Storage } from "../core/appStorage.js";
import { careerRNG } from "../core/rng.js";
import { squad as clubSquad } from "../core/appCore.js";
import { smartAssignToSlots } from "../simulation/simTactics.js";
import { getOrInitInternationalData } from "./internationalEngine.js";
import { buildNationalSquad23 } from "./nationalSquads.js";
import { getNationByCode } from "./nationsData.js";
import { activeFifaWindow, playFifaStep, stepIndices, stepMatches, stepShortName, syncCoachToWindow } from "./fifaWindow.js";

// Cores de jogo das seleções (principal e reserva). Fora da lista: cor padrão do jogo.
const NATION_KITS = {
  BRA: ["#f7d417", "#1f4fbf"], ARG: ["#75aadb", "#1b2a5c"], URU: ["#5cbfeb", "#ffffff"], COL: ["#fcd116", "#003893"],
  CHI: ["#d52b1e", "#ffffff"], PAR: ["#d52b1e", "#0038a8"], PER: ["#ffffff", "#d91023"], ECU: ["#ffdd00", "#034ea2"],
  FRA: ["#21409a", "#ffffff"], ESP: ["#c60b1e", "#ffc400"], ENG: ["#ffffff", "#cf081f"], GER: ["#ffffff", "#111111"],
  ITA: ["#0066b3", "#ffffff"], POR: ["#c8102e", "#ffffff"], NED: ["#f36c21", "#1b2a5c"], BEL: ["#c8102e", "#fdda24"],
  CRO: ["#d8232a", "#1b3f8b"], MEX: ["#006847", "#ffffff"], USA: ["#ffffff", "#0a3161"], JPN: ["#0c2c84", "#ffffff"],
  MAR: ["#c1272d", "#ffffff"], SEN: ["#ffffff", "#00853f"],
};

/** Cores no formato de getTeamKitColors, ou null se a seleção não está na lista. */
export function nationKit(code) {
  const k = NATION_KITS[code];
  return k ? { primary: k[0], reserve: k[1] } : null;
}

/** Convocado no formato do motor. Suspensão, lesão e amarelos do clube não valem aqui. */
function toMatchPlayer(p, status) {
  const own = Boolean(p.isClubPlayer);
  const out = { ...p, id: own ? p.id : p.poolKey || p.id, status, matchStatus: "normal", yellowCards: 0, captain: false };
  out.fitness = own && Number.isFinite(Number(p.fitness)) ? Number(p.fitness) : 100;
  delete out.group;
  return out;
}

const splitSquad = (starters, all) => {
  const xi = new Set(starters.map((p) => p.poolKey || p.id));
  return [
    ...starters.map((p) => toMatchPlayer(p, "titular")),
    ...all.filter((p) => !xi.has(p.poolKey || p.id)).map((p) => toMatchPlayer(p, "reserva")),
  ];
};

/** Os 11 salvos no Banco, se todos seguem convocados. */
function savedStarters(pack, keys, formation) {
  if (!Array.isArray(keys) || keys.length !== 11) return null;
  const byKey = new Map(pack.squad23.map((p) => [p.poolKey, p]));
  const xi = keys.map((k) => byKey.get(k)).filter(Boolean);
  return xi.length === 11 ? smartAssignToSlots(xi, formation) : null;
}

const rankOf = (intlData, code) => {
  const i = (intlData?.rankings || []).findIndex((r) => r.code === code);
  return i >= 0 ? { pos: i + 1, points: intlData.rankings[i].points } : null;
};

/** Últimos jogos da seleção, do mais recente ao mais antigo, como lastResults do clube. */
function nationResults(win, intlData, code, n = 5) {
  return [...(intlData?.recentResults || []), ...(win.history || [])]
    .filter((m) => m && (m.homeCode === code || m.awayCode === code))
    .slice(-n)
    .reverse()
    .map((m) => {
      const isHome = m.homeCode === code;
      const [gf, ga] = isHome ? [m.homeScore, m.awayScore] : [m.awayScore, m.homeScore];
      const opp = isHome ? m.awayCode : m.homeCode;
      return { result: gf > ga ? "V" : gf < ga ? "D" : "E", score: `${gf}x${ga}`, opp, oppName: getNationByCode(opp)?.name || opp, type: "fifa" };
    });
}

/**
 * Jogo da seleção do usuário na etapa atual da janela, pronto para o pré-jogo e
 * a partida; null se ela não joga a etapa. O sorteio é preso à etapa: reabrir a
 * partida com as mesmas escolhas dá o mesmo jogo.
 */
export async function buildNationalMatch(win, intlData, userSquad = clubSquad) {
  const code = win?.userNatCode;
  const match = code ? stepMatches(win.plan, win.step).find((m) => m.homeCode === code || m.awayCode === code) : null;
  if (!match) return null;
  const isUserHome = match.homeCode === code;
  const oppCode = isUserHome ? match.awayCode : match.homeCode;
  const formation = intlData?.userFormation || "4-3-3";
  const [mine, theirs] = await Promise.all([
    buildNationalSquad23(code, userSquad, intlData?.userCallUps?.[code] || null, win.isFemale, formation),
    buildNationalSquad23(oppCode, userSquad, null, win.isFemale, "4-3-3"),
  ]);
  const starters = savedStarters(mine, intlData?.userLineups?.[code], formation) || mine.starters;
  const oppSquad = splitSquad(theirs.starters, theirs.squad23);
  const { roundIdx, phaseIdx } = stepIndices(win.plan, win.step);
  return {
    windowId: win.id,
    step: win.step,
    date: win.stepDates[win.step] || win.start,
    code,
    oppCode,
    isUserHome,
    userName: mine.nation.name,
    formation,
    squad: splitSquad(starters, mine.squad23),
    opponent: {
      name: theirs.nation.name,
      coach: "",
      ovr: theirs.avgOvr,
      atk: theirs.avgOvr,
      def: theirs.avgOvr,
      squad: oppSquad.filter((p) => p.status === "titular"),
      fullSquad: oppSquad,
    },
    competition: win.event?.name || "Data FIFA",
    phase: stepShortName(win, win.step),
    allowPenalties: Boolean(win.isTournament),
    seed: careerRNG("intl-user-match", win.start, roundIdx, phaseIdx, match.homeCode, match.awayCode).seed,
    rank: rankOf(intlData, code),
    oppRank: rankOf(intlData, oppCode),
    results: nationResults(win, intlData, code),
    oppResults: nationResults(win, intlData, oppCode),
    saved: null,
    tacticSave: null,
  };
}

/**
 * Registra o placar do usuário e simula os outros jogos da etapa. Lê a janela
 * de novo do save (a aba Seleções pode ter gravado no meio) e só aceita a mesma
 * etapa. Repetir a chamada depois de gravado não joga outra etapa.
 */
export async function saveNationalResult(ctx, { userScore, oppScore, penalties = null, userGoals = [], oppGoals = [] }) {
  if (ctx.saved) return ctx.saved;
  const intlData = await getOrInitInternationalData();
  const win = activeFifaWindow(intlData);
  if (ctx.failed && win?.id === ctx.windowId && win.step === ctx.step + 1) {
    // A tentativa anterior gravou a etapa e falhou no coach: só falta acertar o dia dele.
    const coach = await Storage.getCoachInfo();
    if (coach) {
      syncCoachToWindow(coach, win);
      await Storage.saveCoachInfo(coach);
    }
    const mine = stepMatches(win.plan, ctx.step).find((m) => m.homeCode === ctx.code || m.awayCode === ctx.code);
    ctx.saved = { step: ctx.step, winnerCode: mine?.winnerCode ?? null, rank: rankOf(intlData, ctx.code) };
    return ctx.saved;
  }
  if (!win || win.id !== ctx.windowId || win.step !== ctx.step) {
    throw new Error("Esta etapa da Data FIFA já foi registrada.");
  }
  const byVenue = (mine, theirs) => (ctx.isUserHome ? [mine, theirs] : [theirs, mine]);
  const goals = (list) => list.map((g) => ({ scorer: g.name, min: parseInt(g.label, 10) || 0 }));
  const [homeScore, awayScore] = byVenue(userScore, oppScore);
  const [homeGoals, awayGoals] = byVenue(goals(userGoals), goals(oppGoals));
  let pens = null;
  if (penalties) {
    const [home, away] = byVenue(penalties.home, penalties.away);
    pens = { home, away };
  }
  let out;
  try {
    out = await playFifaStep(win, intlData, clubSquad, { homeScore, awayScore, homeGoals, awayGoals, penalties: pens });
  } catch (err) {
    ctx.failed = true;
    throw err;
  }
  if (!out) throw new Error("Não foi possível registrar a etapa da Data FIFA.");
  ctx.saved = { step: out.step, winnerCode: out.userMatch?.winnerCode ?? null, rank: rankOf(intlData, ctx.code) };
  return ctx.saved;
}

/** "Salvar tática" no Banco: formação e os 11 da seleção (a Prancheta do clube não muda). */
export async function saveNationalTactic(ctx, formation, ids) {
  const byId = new Map(ctx.squad.map((p) => [p.id, p.poolKey]));
  const intlData = await getOrInitInternationalData();
  intlData.userFormation = formation;
  intlData.userLineups = { ...(intlData.userLineups || {}), [ctx.code]: ids.map((id) => byId.get(id)).filter(Boolean) };
  await Storage.saveInternationalData(intlData);
}
