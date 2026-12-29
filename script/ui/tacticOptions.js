// Opções do seletor de formação da Prancheta: as táticas salvas ficam num grupo próprio.
export const MY_TACTICS_LABEL = "Minhas táticas";

export function addTacticOption(select, name) {
  if (!select || [...(select.options || [])].some((o) => o.value === name)) return;
  let group = select.querySelector?.("optgroup[data-mine]");
  if (!group && select.querySelector) {
    group = document.createElement("optgroup");
    group.label = MY_TACTICS_LABEL;
    group.dataset.mine = "1";
    select.appendChild(group);
  }
  const opt = document.createElement("option");
  opt.value = opt.innerText = name;
  (group || select).appendChild(opt);
}
