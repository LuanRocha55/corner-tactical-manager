// Regra única do botão Voltar: mesmo ícone (seta lucide "arrow-left"), mesma
// classe .btn-back e rótulo que diz para onde vai ("Voltar ao Painel").
// O destino de cada botão é fixo; só o Voltar do perfil do jogador depende da
// tela de origem, e mesmo assim o rótulo mostra esse destino.

export const BACK_DESTINATIONS = {
  dashboard: "ao Painel",
  pitch: "à Prancheta",
  table: "ao Elenco",
  training: "aos Treinos",
  league: "à Liga",
  international: "à Central Internacional",
  transfer: "ao Mercado",
  finance: "às Finanças",
  teamStats: "às Estatísticas",
  inbox: "à Caixa de Entrada",
  marketSearch: "à Busca",
  mainMenu: "ao Menu",
  coachProfile: "ao Perfil",
  gender: "à Modalidade",
  leagues: "aos Campeonatos",
};

export function backLabel(destination) {
  return `Voltar ${BACK_DESTINATIONS[destination] || BACK_DESTINATIONS.dashboard}`;
}

export function backButtonInner(destination) {
  return `<i data-lucide="arrow-left" class="btn-back-icon" aria-hidden="true"></i><span class="btn-back-label">${backLabel(destination)}</span>`;
}

export function backButtonHtml(destination, { id = "", className = "btn-secondary", onclick = "", style = "" } = {}) {
  const attrs = [
    id ? `id="${id}"` : "",
    `type="button"`,
    `class="${className} btn-back"`,
    `data-back-to="${destination}"`,
    onclick ? `onclick="${onclick}"` : "",
    style ? `style="${style}"` : "",
  ].filter(Boolean).join(" ");
  return `<button ${attrs}>${backButtonInner(destination)}</button>`;
}

// Atualiza um botão já existente (ex.: o do Mercado, cujo destino muda com a aba).
export function setBackButton(el, destination) {
  if (!el) return;
  el.dataset.backTo = destination;
  el.classList.add("btn-back");
  el.innerHTML = backButtonInner(destination);
  if (typeof window !== "undefined" && window.lucide) window.lucide.createIcons();
}
