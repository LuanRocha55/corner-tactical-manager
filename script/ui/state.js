export let showOnlyFitPlayers = false;
export let isSwapMode = false;
export let swapSelectedPlayerId = null;

export function toggleFitFilter() {
  showOnlyFitPlayers = !showOnlyFitPlayers;
  return showOnlyFitPlayers;
}

export function resetFitFilter() {
  showOnlyFitPlayers = false;
}

export function toggleSwapMode() {
  isSwapMode = !isSwapMode;
  if (!isSwapMode) swapSelectedPlayerId = null;
  return isSwapMode;
}

export function setSwapSelectedPlayer(id) {
  swapSelectedPlayerId = id ?? null;
}

export function resetSwapState() {
  isSwapMode = false;
  swapSelectedPlayerId = null;
}
