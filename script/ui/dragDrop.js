import { highlightZones, clearZones } from "./zones.js";
import { render } from "./render.js";
import { squad, performSwap, saveToLocal } from "../core/appCore.js";
import {
  handlePlayerMove,
  swapTitulares,
  fromVisualPitchCoords,
  getEfootballPosition,
} from "../tactics/pitchTactics.js";
import { showCustomModal } from "./uiModal.js";
import { isSwapMode, setSwapSelectedPlayer } from "./state.js";

let _suppressClickUntil = 0;
let _activeDragCleanup = null;

export function consumeSuppressClick() {
  if (Date.now() < _suppressClickUntil) {
    _suppressClickUntil = 0;
    return true;
  }
  return false;
}

function isUnavailableReserve(player) {
  return (
    player &&
    (player.matchStatus === "red" || player.matchStatus === "injury")
  );
}

function showUnavailableModal() {
  showCustomModal(
    "Jogadores suspensos ou machucados não podem ser escalados.",
    "alert",
    "btn-danger",
  );
}

function swapStarterWithPreferredReserve(starter) {
  const fitReserves = squad
    .slice(11)
    .filter(
      (r) =>
        r &&
        r.status === "reserva" &&
        r.group !== "B" &&
        r.matchStatus !== "red" &&
        r.matchStatus !== "injury",
    );
  const isStarterGK =
    starter.aptitude?.[0] === "GOL" || starter.aptitude?.[0] === "GL";
  const preferred = isStarterGK
    ? fitReserves.find(
        (r) => r.aptitude?.[0] === "GOL" || r.aptitude?.[0] === "GL",
      ) || fitReserves[0]
    : fitReserves.find(
        (r) => r.aptitude?.[0] !== "GOL" && r.aptitude?.[0] !== "GL",
      ) || fitReserves[0];

  if (!preferred) {
    showCustomModal(
      "Não há reservas aptos disponíveis para substituir este titular.",
      "alert",
      "btn-warning",
    );
    return;
  }
  performSwap(starter.id, preferred.id);
  render();
}

export function handleSubstitution(reserveId, dropX, dropY) {
  const resPlayer = squad.find((x) => x && x.id === reserveId);
  if (isUnavailableReserve(resPlayer)) {
    showUnavailableModal();
    return;
  }

  let closestTitularId = null;
  let minDistance = Infinity;
  document.querySelectorAll(".player").forEach((playerEl) => {
    const rect = playerEl.getBoundingClientRect();
    const distance = Math.hypot(
      rect.left + rect.width / 2 - dropX,
      rect.top + rect.height / 2 - dropY,
    );
    if (distance < minDistance) {
      minDistance = distance;
      closestTitularId = parseInt(playerEl.dataset.id, 10);
    }
  });

  if (closestTitularId && minDistance < 85) {
    performSwap(closestTitularId, reserveId);
    render();
    return;
  }

  let firstEmptySlot = -1;
  for (let i = 0; i < 11; i++) {
    if (!squad[i]) {
      firstEmptySlot = i;
      break;
    }
  }

  if (firstEmptySlot !== -1) {
    const resIndex = squad.findIndex((x) => x && x.id === reserveId);
    if (resIndex !== -1) {
      const p = squad[resIndex];
      p.status = "titular";
      squad[firstEmptySlot] = p;
      if (resIndex >= 11) {
        squad.splice(resIndex, 1);
      } else {
        squad[resIndex] = null;
      }
      saveToLocal();
      render();
    }
  }
}

function attachPointerDrag(el, dragType) {
  el.onpointerdown = (e) => {
    if (isSwapMode) return;
    if (e.button !== undefined && e.button !== 0) return;
    if (e.target?.closest?.("button, select, input")) return;

    const id = parseInt(el.dataset.id, 10);
    const draggedPlayer = squad.find((x) => x && x.id === id);
    if (!draggedPlayer) return;

    if (dragType === "reserve" && isUnavailableReserve(draggedPlayer)) {
      return;
    }

    if (e.pointerType === "mouse") {
      e.preventDefault();
    }

    const rect = el.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const grabOffsetX = e.clientX - centerX;
    const grabOffsetY = e.clientY - centerY;
    const startX = e.clientX;
    const startY = e.clientY;
    const pointerId = e.pointerId;

    let started = false;
    let ghost = null;
    let zoneTag = null;
    let currentHoveredEl = null;

    const clearHovered = () => {
      if (currentHoveredEl) {
        currentHoveredEl.classList.remove("drag-over-player", "drag-over-reserve", "drag-over");
        currentHoveredEl = null;
      }
    };

    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("blur", onCancel);
      el.classList.remove("is-dragging");
      if (ghost && ghost.parentNode) ghost.parentNode.removeChild(ghost);
      ghost = null;
      zoneTag = null;
      clearHovered();
      clearZones();
      _activeDragCleanup = null;
    };

    const updateGhostPos = (cx, cy) => {
      if (!ghost) return;
      ghost.style.left = `${cx - grabOffsetX}px`;
      ghost.style.top = `${cy - grabOffsetY}px`;
    };

    const onMove = (ev) => {
      if (ev.pointerId !== pointerId) return;
      if (!started) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
        started = true;
        _activeDragCleanup = cleanup;
        el.classList.add("is-dragging");
        highlightZones(draggedPlayer);

        ghost = el.cloneNode(true);
        ghost.classList.remove("is-dragging", "swap-selected");
        ghost.classList.add("pc-drag-ghost");
        ghost.style.width = `${rect.width}px`;
        ghost.style.height = `${rect.height}px`;
        if (dragType === "starter") {
          zoneTag = document.createElement("div");
          zoneTag.className = "pc-drag-zone-tag";
          ghost.appendChild(zoneTag);
        }
        document.body.appendChild(ghost);
      }

      updateGhostPos(ev.clientX, ev.clientY);

      const benchList = document.getElementById("benchList");
      if (benchList) {
        const bRect = benchList.getBoundingClientRect();
        if (
          ev.clientY >= bRect.top &&
          ev.clientY <= bRect.bottom &&
          bRect.width > 0
        ) {
          if (ev.clientX < bRect.left + 44) benchList.scrollLeft -= 14;
          else if (ev.clientX > bRect.right - 44) benchList.scrollLeft += 14;
        }
      }

      clearHovered();
      const stack = document.elementsFromPoint
        ? document.elementsFromPoint(ev.clientX, ev.clientY)
        : [];
      const playerTarget = stack.find(
        (n) => n.classList?.contains("player") && parseInt(n.dataset.id, 10) !== id,
      );
      const reserveTarget =
        dragType === "starter"
          ? stack.find(
              (n) => n.classList?.contains("reserve-item") && parseInt(n.dataset.id, 10) !== id,
            )
          : null;
      const pitchEl = stack.find((n) => n.id === "pitch");

      if (playerTarget) {
        playerTarget.classList.add("drag-over-player");
        currentHoveredEl = playerTarget;
      } else if (reserveTarget) {
        reserveTarget.classList.add("drag-over-reserve");
        currentHoveredEl = reserveTarget;
      } else if (pitchEl) {
        pitchEl.classList.add("drag-over");
        currentHoveredEl = pitchEl;
      }

      if (zoneTag) {
        const pitchNode = document.getElementById("pitch");
        if (pitchEl && pitchNode) {
          const pRect = pitchNode.getBoundingClientRect();
          if (pRect.width > 0 && pRect.height > 0) {
            const vT = ((ev.clientY - grabOffsetY - pRect.top) / pRect.height) * 100;
            const vL = ((ev.clientX - grabOffsetX - pRect.left) / pRect.width) * 100;
            const logical = fromVisualPitchCoords(vT, vL);
            zoneTag.textContent = getEfootballPosition(logical.t, logical.l);
            zoneTag.style.display = "block";
          }
        } else {
          zoneTag.style.display = "none";
        }
      }
    };

    const onUp = (ev) => {
      if (ev.pointerId !== pointerId) return;
      const wasDragging = started;
      cleanup();
      if (!wasDragging) return;

      _suppressClickUntil = Date.now() + 250;
      setSwapSelectedPlayer(null);

      const stack = document.elementsFromPoint
        ? document.elementsFromPoint(ev.clientX, ev.clientY)
        : [];
      const playerTarget = stack.find(
        (n) => n.classList?.contains("player") && parseInt(n.dataset.id, 10) !== id,
      );
      const reserveTarget = stack.find(
        (n) => n.classList?.contains("reserve-item") && parseInt(n.dataset.id, 10) !== id,
      );
      const benchTarget = stack.find((n) => n.id === "benchList");
      const pitchTarget = stack.find((n) => n.id === "pitch");

      if (dragType === "starter") {
        if (playerTarget) {
          swapTitulares(id, parseInt(playerTarget.dataset.id, 10));
          render();
        } else if (reserveTarget) {
          const resId = parseInt(reserveTarget.dataset.id, 10);
          const resPlayer = squad.find((x) => x && x.id === resId);
          if (isUnavailableReserve(resPlayer)) {
            showUnavailableModal();
            return;
          }
          performSwap(id, resId);
          render();
        } else if (benchTarget) {
          const idx = squad.findIndex((x) => x && x.id === id);
          if (idx !== -1 && idx < 11) {
            swapStarterWithPreferredReserve(squad[idx]);
          }
        } else if (pitchTarget) {
          handlePlayerMove(id, ev.clientX, ev.clientY, grabOffsetX, grabOffsetY);
          render();
        }
      } else if (dragType === "reserve") {
        if (playerTarget) {
          performSwap(parseInt(playerTarget.dataset.id, 10), id);
          render();
        } else if (pitchTarget) {
          handleSubstitution(id, ev.clientX, ev.clientY);
        }
      }
    };

    const onCancel = () => {
      cleanup();
    };

    const onKeyDown = (ev) => {
      if (ev.key === "Escape") {
        cleanup();
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("blur", onCancel);
  };
}

export function initDragAndDrop() {
  if (_activeDragCleanup) {
    _activeDragCleanup();
  }

  const pitch = document.getElementById("pitch");
  const benchList = document.getElementById("benchList");

  if (isSwapMode) {
    document.querySelectorAll(".player").forEach((card) => {
      card.draggable = false;
      card.onpointerdown = null;
      card.ondragstart = null;
      card.ondragend = null;
      card.ondragover = null;
      card.ondragleave = null;
      card.ondrop = null;
    });
    document.querySelectorAll(".reserve-item").forEach((res) => {
      res.draggable = false;
      res.onpointerdown = null;
      res.ondragstart = null;
      res.ondragend = null;
      res.ondragover = null;
      res.ondragleave = null;
      res.ondrop = null;
      res.style.borderColor = "";
    });
    if (pitch) {
      pitch.ondragover = null;
      pitch.ondragleave = null;
      pitch.ondrop = null;
      pitch.classList.remove("drag-over");
    }
    if (benchList) {
      benchList.ondragover = null;
      benchList.ondragleave = null;
      benchList.ondrop = null;
    }
    return;
  }

  document.querySelectorAll(".player").forEach((card) => {
    card.draggable = true;
    attachPointerDrag(card, "starter");
  });

  document.querySelectorAll(".reserve-item").forEach((res) => {
    res.draggable = true;
    attachPointerDrag(res, "reserve");
    res.ondragstart = (e) => {
      if (_activeDragCleanup) {
        e.preventDefault();
        return;
      }
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("reserveId", res.dataset.id);
      }
      const p = squad.find((x) => x && x.id === parseInt(res.dataset.id, 10));
      if (p) highlightZones(p);
    };
    res.ondragend = clearZones;
    res.ondragover = (e) => {
      e.preventDefault();
      if (e.dataTransfer?.types?.includes?.("playerid") || e.dataTransfer?.types?.includes?.("playerId")) {
        res.classList.add("drag-over-reserve");
      }
    };
    res.ondragleave = (e) => {
      if (!e?.relatedTarget || !res.contains?.(e.relatedTarget)) {
        res.classList.remove("drag-over-reserve");
      }
    };
    res.ondrop = (e) => {
      e.preventDefault();
      e.stopPropagation();
      res.classList.remove("drag-over-reserve");
      clearZones();
      setSwapSelectedPlayer(null);
      const pId = e.dataTransfer?.getData("playerId");
      if (pId) {
        const resPlayer = squad.find(
          (x) => x && x.id === parseInt(res.dataset.id, 10),
        );
        if (isUnavailableReserve(resPlayer)) {
          showUnavailableModal();
          return;
        }
        performSwap(parseInt(pId, 10), parseInt(res.dataset.id, 10));
        render();
      }
    };
  });

  if (pitch) {
    pitch.ondragover = (e) => {
      e.preventDefault();
      pitch.classList.add("drag-over");
    };
    pitch.ondragleave = (e) => {
      if (!e?.relatedTarget || !pitch.contains?.(e.relatedTarget)) {
        pitch.classList.remove("drag-over");
      }
    };
    pitch.ondrop = (e) => {
      e.preventDefault();
      clearZones();
      setSwapSelectedPlayer(null);
      const reserveId = e.dataTransfer?.getData("reserveId");
      if (reserveId) {
        return handleSubstitution(parseInt(reserveId, 10), e.clientX, e.clientY);
      }
      const playerId = e.dataTransfer?.getData("playerId");
      if (playerId) {
        handlePlayerMove(parseInt(playerId, 10), e.clientX, e.clientY);
        render();
      }
    };
  }

  if (benchList) {
    benchList.ondragover = (e) => e.preventDefault();
    benchList.ondragleave = null;
    benchList.ondrop = (e) => {
      e.preventDefault();
      clearZones();
      setSwapSelectedPlayer(null);
      const pId = e.dataTransfer?.getData("playerId");
      if (pId) {
        const parsedId = parseInt(pId, 10);
        const pIdx = squad.findIndex((x) => x && x.id === parsedId);
        if (pIdx !== -1 && pIdx < 11) {
          swapStarterWithPreferredReserve(squad[pIdx]);
        }
      }
    };
  }
}
