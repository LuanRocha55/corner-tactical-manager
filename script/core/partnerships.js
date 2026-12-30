/**
 * Jogos como titular e jogos por dupla. Só registro: nada aqui muda força nem partida.
 *
 * - `starts` e `compStats[comp].starts`: temporada atual, zerados na virada como `matchesPlayed`.
 * - `benchGames` e `compStats[comp].benchGames`: jogos da temporada em que entrou vindo do banco.
 * - `pairGames`: { [id do companheiro]: jogos em que os dois começaram juntos }, na carreira toda.
 * - `foundingSquad`: já estava no elenco quando o registro começou (quem chega depois não tem).
 *
 * O número fica gravado nos dois jogadores e vale o menor: assim, um id reaproveitado por
 * outra contratação não herda os jogos de quem saiu.
 */

const count = (player, otherId) => Number(player?.pairGames?.[otherId]) || 0;

/** Jogos em que os dois foram titulares juntos. */
export const getPairGames = (a, b) => (a && b ? Math.min(count(a, b.id), count(b, a.id)) : 0);

/**
 * Marca o elenco de partida uma vez por elenco. Devolve true se marcou.
 * `coach`: quem está emprestado a outro clube também já era do elenco.
 */
export function markFoundingSquad(squad, coach = null) {
  const players = (squad || []).filter(Boolean);
  if (!players.length || players.some((p) => p.foundingSquad || p.pairGames)) return false;
  const away = [...(coach?.market?.loansOut || []), ...(coach?.dealDesk?.loans || [])].map((l) => l?.player).filter(Boolean);
  [...players, ...away].forEach((p) => { p.foundingSquad = true; });
  return true;
}

/** Elenco inteiro trocado (sincronização, importação): o registro recomeça com ele. */
export function restartFoundingSquad(squad) {
  (squad || []).filter(Boolean).forEach((p) => {
    p.foundingSquad = true;
    p.pairGames = {};
  });
}

/** Volta de empréstimo com id novo: os companheiros passam a contar pelo id novo. */
export function movePartnerId(squad, player, newId) {
  (squad || []).filter((mate) => mate && mate !== player).forEach((mate) => {
    const games = getPairGames(player, mate);
    if (games) mate.pairGames[newId] = games;
    else if (mate.pairGames) delete mate.pairGames[newId];
  });
  player.id = newId;
}

/** Registra os 11 que começaram um jogo do clube e quem entrou depois (`playedIds` traz todos). */
export function recordStarters(squad, starterIds, compType, playedIds = []) {
  markFoundingSquad(squad);
  const ids = new Set(starterIds || []);
  const played = new Set(playedIds);
  (squad || []).filter((p) => p && played.has(p.id) && !ids.has(p.id)).forEach((p) => {
    p.benchGames = (Number(p.benchGames) || 0) + 1;
    const comp = p.compStats?.[compType];
    if (comp) comp.benchGames = (Number(comp.benchGames) || 0) + 1;
  });
  const starters = (squad || []).filter((p) => p && ids.has(p.id));
  starters.forEach((p) => {
    p.starts = (Number(p.starts) || 0) + 1;
    const comp = p.compStats?.[compType];
    if (comp) comp.starts = (Number(comp.starts) || 0) + 1;
    p.pairGames ||= {};
  });
  starters.forEach((a, i) => starters.slice(i + 1).forEach((b) => {
    const games = getPairGames(a, b) + 1;
    a.pairGames[b.id] = games;
    b.pairGames[a.id] = games;
  }));
}

/** Cópia do jogador sem o que só valia no elenco de antes. */
export function withoutPartnerships(player) {
  const { starts, benchGames, pairGames, foundingSquad, ...rest } = player;
  return rest;
}
