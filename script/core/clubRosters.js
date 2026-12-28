// Lê o elenco atual de qualquer clube do save e leva a mudança de força para a liga.
// As regras de quem está onde ficam em clubMoves.js.
import { Storage } from "./appStorage.js";
import { careerRNG } from "./rng.js";
import { applyMoves, clubNameKey, isFemaleClub, movesKey, startersAverage, touchedClubs } from "./clubMoves.js";
import { synthesizeOpponentSquad } from "../match/matchEngine.js";

async function context() {
  const [coach, teams, myFile] = await Promise.all([Storage.getCoachInfo(), Storage.getTeamsList(), Storage.getCurrentTeamFile()]);
  return { coach, teams, myFile, female: isFemaleClub(teams.find((t) => t.file === myFile)) };
}

/** Elenco original: o da base atualizada do save, quando existe, ou o do arquivo. */
async function readOriginal(file) {
  const custom = await Storage.getCustomClubSquad(file);
  if (custom) return { data: custom, squad: custom.squad, name: custom.name || null };
  const res = await fetch("data/teams/" + file, { cache: "no-store" });
  if (!res.ok) return null;
  const data = await res.json();
  return { data, squad: data.fullSquad || data.squad || [], name: data.matchInfo?.home || data.matchInfo?.away || null };
}
const present = (original, file, { coach, teams, female }) => {
  const team = teams.find((t) => t.file === file);
  return applyMoves(coach, file, original.squad, {
    teams,
    female,
    youth: () => synthesizeOpponentSquad(`Base ${team?.name || file}`, (team?.ovr || 70) - 10),
  });
};

/** { name, squad, data } com quem está no clube hoje, ou null se o clube não existe. */
export async function loadClubRoster(file) {
  const original = await readOriginal(file);
  if (!original) return null;
  const ctx = await context();
  return {
    ...original,
    name: original.name || ctx.teams.find((t) => t.file === file)?.name || null,
    squad: present(original, file, ctx),
  };
}

/** Clube comprador quando o jogo não diz qual é: um dos 12 de força mais próxima da do jogador. */
export async function pickBuyerClub(player, seed, exclude = "") {
  const { teams, myFile, female } = await context();
  const ovr = Number(player.baseOvr ?? player.ovr ?? player.rating) || 70;
  const near = teams
    .filter((t) => t.file !== myFile && isFemaleClub(t) === female && clubNameKey(t.name) !== clubNameKey(exclude))
    .sort((a, b) => Math.abs((a.ovr || 70) - ovr) - Math.abs((b.ovr || 70) - ovr) || (a.file < b.file ? -1 : 1))
    .slice(0, 12);
  return near.length ? careerRNG("buyer-club", seed).pick(near) : null;
}

/**
 * Depois de uma mudança de elenco: resolve revendas pendentes e grava na liga quanto cada
 * clube ganhou ou perdeu de força, para os jogos entre eles. Sem mudança, não grava nada.
 */
export async function syncClubRosters() {
  const ctx = await context();
  const { coach, teams, female } = ctx;
  if (!coach) return;
  const resold = (coach.clubMoves?.in || []).filter((e) => e.resale);
  for (const e of resold) {
    const club = await pickBuyerClub(e.player, `${e.dealId}-resale`, e.club);
    delete e.resale;
    if (club) Object.assign(e, { file: club.file, club: club.name });
    coach.clubMoves.rev++;
  }
  if (resold.length) await Storage.saveCoachInfo(coach);

  const key = movesKey(coach);
  const current = await Storage.getLeagueData();
  if (!current || (current.rosterShift?.key ?? "0/0") === key) return;
  const byClub = {};
  for (const file of touchedClubs(coach, teams, female)) {
    const original = await readOriginal(file).catch(() => null);
    if (!original) continue;
    const shift = startersAverage(present(original, file, ctx)) - startersAverage(original.squad);
    if (Math.abs(shift) >= 0.05) byClub[file] = Math.round(shift * 100) / 100;
  }
  // Lê de novo: a leitura dos elencos demora, e a liga pode ter andado.
  const league = await Storage.getLeagueData();
  if (!league) return;
  league.rosterShift = { key, byClub };
  await Storage.saveLeagueData(league);
}
