import { squad, ALL_POSITIONS, calculateOVR } from "../core/appCore.js";
import {
  getRatingColor,
  getMatchNoteColor,
  getFlag,
  getMatchStatusHTML,
  getFormHTML,
} from "./uiGraphics.js";
import {
  renderPosPill,
  renderOvrBadge,
  renderStaminaBar,
  renderStatusBadges,
} from "./cardComponents.js";
import { openMenu } from "../player/playerEditor.js";
import {
  normalizeStr,
  formatMoney,
  getPlayerMarketValue,
  escapeHtml,
  isGoalkeeper,
  getEffectiveOvr,
} from "../core/appUtils.js";
import {
  formatNationalityPt,
  formatPlayerPlaystylesPt,
} from "../core/i18nPtBr.js";

export let isTableView = false;
export let tableSortCol = "rating";
export let tableSortDesc = true;

export function setTableView(val) {
  isTableView = val;
}

export function renderHighlights() {
  const container = document.getElementById("squadHighlights");
  if (!container) return;
  container.innerHTML = "";

  const statsConfig = [
    { key: "vel", fallback: "pac", label: "Mais Rápido (VEL)" },
    { key: "fin", fallback: "sho", label: "Artilheiro (FIN)" },
    { key: "pas", fallback: "pas", label: "Garçom (PAS)" },
    { key: "dri", fallback: "dri", label: "Liso (DRI)" },
    { key: "def", fallback: "def", label: "Xerife (DEF)" },
    { key: "fis", fallback: "phy", label: "Trator (FÍS)" },
    { key: "sta", fallback: "stm", label: "Motor (FÔL)" },
  ];

  const validSquad = squad.filter(Boolean);
  statsConfig.forEach((stat) => {
    let topPlayer = null;
    let maxVal = -1;

    validSquad.forEach((p) => {
      const val = p.stats
        ? (p.stats[stat.key] ?? p.stats[stat.fallback] ?? 50)
        : 50;
      if (val > maxVal) {
        maxVal = val;
        topPlayer = p;
      }
    });

    if (topPlayer) {
      const card = document.createElement("div");
      card.className = "highlight-card";
      card.setAttribute("tabindex", "0");
      card.setAttribute("role", "button");
      card.setAttribute("aria-label", `${stat.label}: ${topPlayer.name} (${maxVal})`);
      card.innerHTML = `
        <span class="highlight-card-title">${stat.label}</span>
        <strong class="highlight-card-name">${escapeHtml(topPlayer.name)}</strong>
        <span class="highlight-card-val">${maxVal}</span>
      `;
      card.onclick = () => openMenu(topPlayer.id);
      card.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openMenu(topPlayer.id);
        }
      };
      container.appendChild(card);
    }
  });
}

export function renderTable() {
  const tbody = document.getElementById("rosterTableBody");
  if (!tbody) return;
  tbody.innerHTML = "";

  renderHighlights();

  document.querySelectorAll(".sortable").forEach((th) => {
    th.classList.remove("asc", "desc");
    if (th.dataset.sort === tableSortCol) {
      th.classList.add(tableSortDesc ? "desc" : "asc");
      th.setAttribute?.("aria-sort", tableSortDesc ? "descending" : "ascending");
    } else {
      th.setAttribute?.("aria-sort", "none");
    }
  });

  const searchTerm = normalizeStr(
    document.getElementById("tableSearchInput")?.value,
  );
  const posFilter = document.getElementById("tablePosFilter")?.value || "";

  const filteredPlayers = squad.filter((p) => {
    if (!p) return false;
    const matchName = normalizeStr(p.name).includes(searchTerm);
    const matchPos = posFilter
      ? p.aptitude && p.aptitude.includes(posFilter)
      : true;
    return matchName && matchPos;
  });

  const getStyleText = (p) => formatPlayerPlaystylesPt(p, "--");

  filteredPlayers.sort((a, b) => {
    let valA, valB;
    switch (tableSortCol) {
      case "name":
        valA = a.name || "";
        valB = b.name || "";
        break;
      case "rating":
        valA = getEffectiveOvr(a);
        valB = getEffectiveOvr(b);
        break;
      case "goals":
        valA = a.goals || 0;
        valB = b.goals || 0;
        break;
      case "assists":
        valA = a.assists || 0;
        valB = b.assists || 0;
        break;
      case "avgRating":
        valA = a.avgRating || 0;
        valB = b.avgRating || 0;
        break;
      case "fitness":
        valA = a.fitness !== undefined ? a.fitness : 100;
        valB = b.fitness !== undefined ? b.fitness : 100;
        break;
      case "age":
        valA = a.age || 0;
        valB = b.age || 0;
        break;
      case "foot":
        valA = a.foot || "";
        valB = b.foot || "";
        break;
      case "nationality":
        valA = formatNationalityPt(a.nationality || "");
        valB = formatNationalityPt(b.nationality || "");
        break;
      case "playstyle":
        valA = getStyleText(a);
        valB = getStyleText(b);
        break;
      case "form":
        valA = a.form || 0;
        valB = b.form || 0;
        break;
      case "status":
        valA = a.status || "";
        valB = b.status || "";
        break;
      case "marketValue":
        valA = getPlayerMarketValue(a);
        valB = getPlayerMarketValue(b);
        break;
      case "pos":
        valA = ALL_POSITIONS.indexOf(a.aptitude?.[0]);
        if (valA === -1) valA = 99;
        valB = ALL_POSITIONS.indexOf(b.aptitude?.[0]);
        if (valB === -1) valB = 99;
        break;
      default:
        valA = getEffectiveOvr(a);
        valB = getEffectiveOvr(b);
        break;
    }
    if (typeof valA === "string")
      return tableSortDesc
        ? valB.localeCompare(valA)
        : valA.localeCompare(valB);
    return tableSortDesc ? valB - valA : valA - valB;
  });

  if (filteredPlayers.length === 0) {
    tbody.innerHTML = `<tr><td colspan="14" style="text-align: center; padding: 36px 15px; color: #888; font-size: 0.9rem;">Nenhum jogador encontrado com esses filtros.</td></tr>`;
    return;
  }

  const frag = document.createDocumentFragment();
  filteredPlayers.forEach((p) => {
    const tr = document.createElement("tr");
    tr.classList.add("is-clickable");
    const mainPos = p.aptitude && p.aptitude.length > 0 ? p.aptitude[0] : "--";
    const isGK = isGoalkeeper(p);
    const pRating = getEffectiveOvr(p);
    tr.setAttribute("tabindex", "0");
    tr.setAttribute("aria-label", `${p.name}, ${mainPos}, OVR ${pRating.toFixed(1).replace(".", ",")}`);
    const ratingColor = getRatingColor(pRating);
    const rawNat = p.nationality || "--";
    const natDisplay = formatNationalityPt(rawNat);
    const flagHtml = getFlag(rawNat);
    const mStatusHtml = getMatchStatusHTML(p.matchStatus);
    const fitLevel = p.fitness !== undefined ? p.fitness : 100;
    const fitColor =
      fitLevel > 70
        ? "var(--accent)"
        : fitLevel > 40
          ? "var(--warning)"
          : "var(--danger)";
    const fitColumnHtml = `<div style="display: flex; align-items: center; gap: 6px;" title="Energia: ${Math.floor(fitLevel)}%"><div style="flex: 1; height: 8px; background: rgba(0,0,0,0.8); border: 1px solid #000; border-radius: 4px; box-shadow: inset 0 1px 2px rgba(0,0,0,0.5);"><div style="height: 100%; width: ${fitLevel}%; background: ${fitColor}; border-radius: 3px; transition: width 0.3s ease;"></div></div><span style="font-size: 0.7rem; color: ${fitColor}; font-weight: bold; width: 30px;">${Math.floor(fitLevel)}%</span></div>`;
    const styleText = getStyleText(p);
    const statusText = (p.status || "reserva").toUpperCase();

    tr.innerHTML = `
      <td>${renderPosPill(mainPos)}</td>
      <td><div style="display:inline-flex; align-items:center; gap:8px;">${renderStatusBadges(p, { showForm: false, showCaptain: true, showMatchStatus: true })}<strong style="font-size: 0.95rem; color: #fff;">${escapeHtml(p.name)}</strong></div></td>
      <td style="min-width: 90px;">${renderStaminaBar(fitLevel, true)}</td>
      <td style="text-align: center;">${getFormHTML(p.form)}</td>
      <td>${renderOvrBadge(pRating, 1)}</td>
      <td style="text-align: center; font-weight: bold; color: var(--accent);">${p.goals || 0}</td>
      <td style="text-align: center; font-weight: bold; color: #00aaff;">${p.assists || 0}</td>
      <td style="text-align: center; font-weight: bold; color: ${p.avgRating ? getMatchNoteColor(p.avgRating) : "#666"};">${p.avgRating ? p.avgRating.toFixed(1).replace(".", ",") : "--"}</td>
      <td>${p.age || "--"}</td>
      <td>${escapeHtml(p.foot || "--")}</td>
      <td><span style="font-size: 0.7rem; border: 1px solid #444; padding: 2px 4px; border-radius: 4px; display: inline-flex; align-items: center;">${flagHtml}${escapeHtml(natDisplay)}</span></td>
      <td style="color: var(--accent); font-size: 0.75rem; font-weight: bold;">${escapeHtml(styleText)}</td>
      <td>
        <span style="font-size: 0.65rem; padding: 4px 8px; border-radius: 4px; font-weight: 800; border: 1px solid ${p.status === "titular" ? "var(--accent)" : "#555"}; color: ${p.status === "titular" ? "var(--accent)" : "#888"};">
          ${escapeHtml(statusText)}
        </span>
      </td>
      <td style="text-align: center; color: var(--accent); font-weight: 800; font-size: 0.85rem;">
        ${formatMoney(getPlayerMarketValue(p))}
      </td>
    `;
    tr.onclick = () => openMenu(p.id);
    tr.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openMenu(p.id);
      }
    };
    frag.appendChild(tr);
  });
  tbody.appendChild(frag);
}

let _tableEventsInitialized = false;
export function initTableEvents() {
  if (_tableEventsInitialized) return;
  _tableEventsInitialized = true;
  document
    .getElementById("tableSearchInput")
    ?.addEventListener("input", renderTable);
  document
    .getElementById("tablePosFilter")
    ?.addEventListener("change", renderTable);
  const triggerSort = (th) => {
    const col = th.dataset.sort;
    if (tableSortCol === col) {
      tableSortDesc = !tableSortDesc;
    } else {
      tableSortCol = col;
      const numericDesc = ["rating", "goals", "assists", "avgRating", "fitness", "marketValue", "form"];
      const numericAsc = ["age", "pos"];
      if (numericDesc.includes(col)) tableSortDesc = true;
      else if (numericAsc.includes(col)) tableSortDesc = false;
      else tableSortDesc = false;
    }
    renderTable();
  };
  document.querySelectorAll(".sortable").forEach((th) => {
    th.setAttribute?.("tabindex", "0");
    th.addEventListener("click", () => triggerSort(th));
    th.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        triggerSort(th);
      }
    });
  });
}
