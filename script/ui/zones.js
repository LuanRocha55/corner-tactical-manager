export function highlightZones(player) {
  const pitch = document.getElementById("pitch");
  if (!pitch) return;
  pitch.classList.add("active-selection");
  document.querySelectorAll(".grid-cell").forEach((cell) => {
    cell.classList.remove("highlight", "primary", "secondary");
    cell.style.boxShadow = "";
  });
  if (player && player.aptitude) {
    player.aptitude.forEach((pos, index) => {
      const normPos = pos === "GL" ? "GOL" : pos;
      const cell = document.querySelector(`[data-pos="${normPos}"]`);
      if (cell) {
        cell.classList.add("highlight");
        if (index === 0) cell.style.boxShadow = "inset 0 0 20px var(--accent)";
      }
    });
  }
}

export function clearZones() {
  const pitch = document.getElementById("pitch");
  if (pitch) {
    pitch.classList.remove("active-selection");
    pitch.classList.remove("drag-over");
  }
  document.querySelectorAll(".drag-over-player, .drag-over-reserve, .drag-over").forEach((el) => {
    el.classList.remove("drag-over-player", "drag-over-reserve", "drag-over");
  });
}
