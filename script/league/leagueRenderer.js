import { Storage } from "../core/appStorage.js";
import {
  buildUserSeasonSchedule,
  getNextUserFixture,
  updateMonthUI,
} from "./leagueMain.js";
import {
  repairNationalCupIfNeeded,
  resolveLeagueCountry,
  isSouthAmericanLeague,
  isEuropeanLeague,
  getNationalCupName,
} from "./leagueCore.js";
import { escapeHtml, normalizeStr, formatGameDate } from "../core/appUtils.js";
import {
  getTeamLogoHTML,
  normalizeTeamName,
  getCompetitionLogoHTML,
  getMatchNoteColor,
  uiIcon,
} from "../ui/uiGraphics.js";
import { loadBadgesLazy, loadLeagueLogosLazy } from "../ui/teams.js";
import { getLeagueDisplayName, isFemaleLeague } from "../core/leagueCatalog.js";
import { loadOpponentData } from "../match/matchEngine.js";
import {
  renderPosPill,
  renderOvrBadge,
  renderSpecificSkillPills,
  sortByDisplayPosition,
} from "../ui/cardComponents.js";
import { showCustomModal } from "../ui/uiModal.js";

function finalizeZones(rawZones, tableLen) {
  if (!tableLen || tableLen <= 0) return [];
  const valid = rawZones
    .filter(
      (z) =>
        z &&
        Number.isInteger(z.startIdx) &&
        Number.isInteger(z.endIdx) &&
        z.startIdx < tableLen &&
        z.endIdx >= 0,
    )
    .map((z) => ({
      ...z,
      startIdx: Math.max(0, z.startIdx),
      endIdx: Math.min(tableLen - 1, z.endIdx),
    }))
    .filter((z) => z.startIdx <= z.endIdx)
    .sort((a, b) => a.startIdx - b.startIdx);

  const nonOverlapping = [];
  for (const z of valid) {
    if (nonOverlapping.length === 0) {
      nonOverlapping.push(z);
      continue;
    }
    const prev = nonOverlapping[nonOverlapping.length - 1];
    if (z.startIdx <= prev.endIdx) {
      const adjustedStart = prev.endIdx + 1;
      if (adjustedStart <= z.endIdx) {
        nonOverlapping.push({ ...z, startIdx: adjustedStart });
      }
    } else {
      nonOverlapping.push(z);
    }
  }
  return nonOverlapping;
}

export function getStandingsZones(
  leagueName,
  tableLen,
  divLevel = 1,
  isFemale = false,
) {
  if (!tableLen || tableLen <= 0) return [];
  if (tableLen < 4) {
    return [{ startIdx: 0, endIdx: 0, label: "Campeão", tone: "champion" }];
  }

  const norm = normalizeStr(leagueName || "");
  const country = resolveLeagueCountry(leagueName || "");
  const isLowerDiv =
    divLevel > 1 ||
    /championship|league one|league two|hypermotion|serie b|bundesliga 2|3\. liga|ligue 2|2a divisao|3a divisao|2ª divis/i.test(
      norm,
    );

  const zones = [];

  if (isLowerDiv) {
    if (country === "brasil" && tableLen >= 16) {
      zones.push(
        {
          startIdx: 0,
          endIdx: 0,
          label: "Campeão · Acesso à Série A",
          tone: "champion",
        },
        {
          startIdx: 1,
          endIdx: 3,
          label: "Acesso à Série A (G-4)",
          tone: "promotion",
        },
        {
          startIdx: tableLen - 4,
          endIdx: tableLen - 1,
          label: "Zona de Rebaixamento (Série C)",
          tone: "relegation",
        },
      );
      return finalizeZones(zones, tableLen);
    }

    zones.push({
      startIdx: 0,
      endIdx: 0,
      label: "Campeão · Acesso Direto",
      tone: "champion",
    });

    const isEflTop = /championship|league one/i.test(norm);
    const isGerFra2 = /bundesliga 2|ligue 2/i.test(norm) && tableLen <= 18;
    const promoEnd = isEflTop || isGerFra2 ? 1 : tableLen >= 20 ? 2 : 1;
    zones.push({
      startIdx: 1,
      endIdx: promoEnd,
      label: "Acesso Direto",
      tone: "promotion",
    });

    if (tableLen >= 16) {
      const poStart = promoEnd + 1;
      const poEnd = isGerFra2 ? poStart : poStart + 3;
      zones.push({
        startIdx: poStart,
        endIdx: poEnd,
        label: "Playoffs de Acesso",
        tone: "playoff",
      });
    }

    if (tableLen >= 12) {
      const relegCount = /league two/i.test(norm)
        ? 2
        : tableLen >= 18
          ? 3
          : 2;
      zones.push({
        startIdx: tableLen - relegCount,
        endIdx: tableLen - 1,
        label: "Zona de Rebaixamento",
        tone: "relegation",
      });
    }

    return finalizeZones(zones, tableLen);
  }

  if (country === "brasil" && tableLen >= 16) {
    zones.push(
      {
        startIdx: 0,
        endIdx: 0,
        label: "Campeão · Copa Libertadores",
        tone: "champion",
      },
      {
        startIdx: 1,
        endIdx: 3,
        label: "Copa Libertadores (Fase de Grupos)",
        tone: "libertadores",
      },
      { startIdx: 4, endIdx: 5, label: "Pré-Libertadores", tone: "pre-lib" },
      { startIdx: 6, endIdx: 11, label: "Copa Sul-Americana", tone: "sula" },
      {
        startIdx: tableLen - 4,
        endIdx: tableLen - 1,
        label: "Zona de Rebaixamento (Série B)",
        tone: "relegation",
      },
    );
    return finalizeZones(zones, tableLen);
  }

  if (isSouthAmericanLeague(leagueName)) {
    if (tableLen >= 16) {
      const relegCount = tableLen >= 20 ? 4 : 3;
      zones.push(
        {
          startIdx: 0,
          endIdx: 0,
          label: "Campeão · Copa Libertadores",
          tone: "champion",
        },
        {
          startIdx: 1,
          endIdx: 3,
          label: "Copa Libertadores",
          tone: "libertadores",
        },
        {
          startIdx: 4,
          endIdx: 7,
          label: "Copa Sul-Americana",
          tone: "sula",
        },
        {
          startIdx: tableLen - relegCount,
          endIdx: tableLen - 1,
          label: "Zona de Rebaixamento",
          tone: "relegation",
        },
      );
    } else if (tableLen >= 8) {
      zones.push(
        {
          startIdx: 0,
          endIdx: 0,
          label: "Campeão · Copa Libertadores",
          tone: "champion",
        },
        {
          startIdx: 1,
          endIdx: 2,
          label: "Copa Libertadores",
          tone: "libertadores",
        },
        { startIdx: 3, endIdx: 4, label: "Copa Sul-Americana", tone: "sula" },
        {
          startIdx: tableLen - 2,
          endIdx: tableLen - 1,
          label: "Zona de Rebaixamento",
          tone: "relegation",
        },
      );
    } else {
      zones.push(
        {
          startIdx: 0,
          endIdx: 0,
          label: "Campeão · Copa Libertadores",
          tone: "champion",
        },
        {
          startIdx: 1,
          endIdx: 1,
          label: "Copa Libertadores",
          tone: "libertadores",
        },
        { startIdx: 2, endIdx: 2, label: "Copa Sul-Americana", tone: "sula" },
      );
      if (tableLen >= 5) {
        zones.push({
          startIdx: tableLen - 1,
          endIdx: tableLen - 1,
          label: "Zona de Rebaixamento",
          tone: "relegation",
        });
      }
    }
    return finalizeZones(zones, tableLen);
  }

  if (isFemale && isEuropeanLeague(leagueName)) {
    zones.push({
      startIdx: 0,
      endIdx: 0,
      label: "Campeão · UEFA Women's Champions League",
      tone: "champion",
    });
    if (tableLen >= 8) {
      zones.push({
        startIdx: 1,
        endIdx: 2,
        label: "UEFA Women's Champions League",
        tone: "ucl",
      });
    }
    const femReleg = tableLen >= 12 ? 2 : tableLen >= 6 ? 1 : 0;
    if (femReleg > 0) {
      zones.push({
        startIdx: tableLen - femReleg,
        endIdx: tableLen - 1,
        label: "Zona de Rebaixamento",
        tone: "relegation",
      });
    }
    return finalizeZones(zones, tableLen);
  }

  const top5EuroCountries = new Set([
    "inglaterra",
    "espanha",
    "italia",
    "alemanha",
    "franca",
  ]);
  if (top5EuroCountries.has(country) && !isFemale) {
    zones.push(
      { startIdx: 0, endIdx: 0, label: "Campeão", tone: "champion" },
      {
        startIdx: 1,
        endIdx: 3,
        label: "UEFA Champions League",
        tone: "ucl",
      },
      { startIdx: 4, endIdx: 4, label: "UEFA Europa League", tone: "uel" },
      {
        startIdx: 5,
        endIdx: 5,
        label: "UEFA Conference League",
        tone: "uecl",
      },
    );
    if (country === "alemanha" && tableLen === 18) {
      zones.push(
        {
          startIdx: 15,
          endIdx: 15,
          label: "Playoff de Rebaixamento",
          tone: "playoff",
        },
        {
          startIdx: 16,
          endIdx: 17,
          label: "Zona de Rebaixamento",
          tone: "relegation",
        },
      );
    } else if (tableLen >= 10) {
      zones.push({
        startIdx: tableLen - 3,
        endIdx: tableLen - 1,
        label: "Zona de Rebaixamento",
        tone: "relegation",
      });
    }
    return finalizeZones(zones, tableLen);
  }

  if (isEuropeanLeague(leagueName)) {
    const uclEnd = tableLen >= 16 ? 2 : 1;
    const uelIdx = uclEnd + 1;
    const ueclIdx = uelIdx + 1;
    zones.push(
      { startIdx: 0, endIdx: 0, label: "Campeão", tone: "champion" },
      {
        startIdx: 1,
        endIdx: uclEnd,
        label: "UEFA Champions League",
        tone: "ucl",
      },
    );
    if (uelIdx < tableLen - 2) {
      zones.push({
        startIdx: uelIdx,
        endIdx: uelIdx,
        label: "UEFA Europa League",
        tone: "uel",
      });
    }
    if (tableLen >= 12 && ueclIdx < tableLen - 2) {
      zones.push({
        startIdx: ueclIdx,
        endIdx: ueclIdx,
        label: "UEFA Conference League",
        tone: "uecl",
      });
    }
    const euroReleg = tableLen >= 16 ? 3 : tableLen >= 10 ? 2 : 0;
    if (euroReleg > 0) {
      zones.push({
        startIdx: tableLen - euroReleg,
        endIdx: tableLen - 1,
        label: "Zona de Rebaixamento",
        tone: "relegation",
      });
    }
    return finalizeZones(zones, tableLen);
  }

  if (/\bmls\b|\bnwsl\b/i.test(norm)) {
    const poEnd = Math.min(7, Math.max(3, Math.floor(tableLen / 2) - 1));
    zones.push(
      {
        startIdx: 0,
        endIdx: 0,
        label: "Campeão · Fase Regular",
        tone: "champion",
      },
      {
        startIdx: 1,
        endIdx: poEnd,
        label: "Classificação aos Playoffs",
        tone: "playoff",
      },
    );
    return finalizeZones(zones, tableLen);
  }

  zones.push({ startIdx: 0, endIdx: 0, label: "Campeão", tone: "champion" });
  if (tableLen >= 8) {
    zones.push({
      startIdx: 1,
      endIdx: 2,
      label: "Copa Continental",
      tone: "ucl",
    });
  }
  const otherReleg = tableLen >= 14 ? 3 : tableLen >= 10 ? 2 : 0;
  if (otherReleg > 0) {
    zones.push({
      startIdx: tableLen - otherReleg,
      endIdx: tableLen - 1,
      label: "Zona de Rebaixamento",
      tone: "relegation",
    });
  }
  return finalizeZones(zones, tableLen);
}

function getUserTeamId(data) {
  if (!data) return "meu_time";
  const divs = data.divisions || (data.table ? [{ table: data.table }] : []);
  for (const d of divs) {
    const u = (d.table || []).find((t) => t.isUser);
    if (u) return u.id;
  }
  return "meu_time";
}

export let fixtureViewMode = "month";
export let selectedRoundIndex = 0;
export let selectedMonth = 0;
export let currentViewDivision = 0;

/** Ordem alfabética estável (pt-BR) para desempate visual da classificação. */
export function compareTeamNames(a, b) {
  return String(a?.name || a?.id || "").localeCompare(
    String(b?.name || b?.id || ""),
    "pt-BR",
    { sensitivity: "base" },
  );
}
let _divisionManuallySelected = false;

export function updateLeagueState(updates) {
  if (updates.fixtureViewMode !== undefined)
    fixtureViewMode = updates.fixtureViewMode;
  if (updates.selectedRoundIndex !== undefined)
    selectedRoundIndex = updates.selectedRoundIndex;
  if (updates.selectedMonth !== undefined)
    selectedMonth = updates.selectedMonth;
  if (updates.currentViewDivision !== undefined) {
    currentViewDivision = updates.currentViewDivision;
    _divisionManuallySelected = true;
  }
}

// Fase escrita como na barra: "Oitavas (Ida)" vira "Oitavas, ida".
function phaseLabel(name) {
  const m = String(name || "").match(/^(.*?)\s*\((Ida|Volta)\)$/i);
  return m ? `${m[1]}, ${m[2].toLowerCase()}` : String(name || "");
}

// Barra superior da Liga: competição, temporada e fase da sub-aba ativa
// (Liga, Copa ou Continental). Antes só a tabela da liga escrevia nela.
export function renderCompetitionBar(data) {
  const titleEl = document.getElementById("leagueTitleDisplay");
  if (!titleEl || !data) return;
  const active = document.querySelector("#tournamentSubNav .league-sub-tab-btn.active")?.id;
  let name;
  let phase = null;
  if (active === "subTabCup" && data.cup) {
    name =
      data.cup.name ||
      (data.divisions?.[0]?.name ? getNationalCupName(data.divisions[0].name) : "Copa Nacional");
    phase = data.cup.finished ? "Encerrada" : phaseLabel(data.cup.phaseNames?.[data.cup.currentPhaseIndex ?? 0]);
  } else if (active === "subTabContinental" && data.continentalCup) {
    const cont = data.continentalCup;
    const idx = cont.currentPhaseIndex ?? 0;
    const groupRounds = (cont.phaseNames || []).filter((n) => n === "Fase de Grupos").length || 3;
    name = getLeagueDisplayName(normalizeTeamName(cont.name));
    phase = cont.finished
      ? "Encerrada"
      : idx < groupRounds
        ? `Fase de grupos, jogo ${idx + 1} de ${groupRounds}`
        : phaseLabel(cont.phaseNames?.[idx]);
  } else {
    const div = data.divisions?.[currentViewDivision] || data.divisions?.[0];
    name = getLeagueDisplayName(normalizeTeamName(div?.name || "Liga Nacional"));
  }
  titleEl.innerHTML = `<span class="league-hero-crest">${getCompetitionLogoHTML(name, 28)}</span><span class="league-hero-title-text">${escapeHtml(name)}</span><span class="league-season-pill">Temporada ${escapeHtml(data.seasonName || "2026")}</span>`;
  const roundBadge = document.getElementById("leagueRoundBadge");
  const phaseBadge = document.getElementById("leaguePhaseBadge");
  // style.display e não [hidden]: .league-round-badge define display e venceria o atributo.
  if (roundBadge) roundBadge.style.display = phase === null ? "" : "none";
  if (phaseBadge) {
    phaseBadge.style.display = phase === null ? "none" : "";
    phaseBadge.textContent = phase || "";
  }
}

export async function renderLeagueData() {
  const data = await Storage.getLeagueData();
  await repairNationalCupIfNeeded(data);
  if (typeof document !== "undefined") {
    const coach = await Storage.getCoachInfo();
    const dateEl = document.getElementById("dashGameDate");
    if (dateEl && coach?.currentDate) {
      dateEl.innerText = formatGameDate(coach.currentDate);
    }
  }
  if (data && !_divisionManuallySelected && Array.isArray(data.divisions) && data.divisions.length > 1) {
    const userDivIdx = data.divisions.findIndex((d) =>
      (d.table || []).some((t) => t.isUser),
    );
    if (userDivIdx !== -1) currentViewDivision = userDivIdx;
  }
  const tbody = document.getElementById("leagueTableBody");
  const currentRoundEl = document.getElementById("leagueCurrentRound");
  const totalRoundsEl = document.getElementById("leagueTotalRounds");
  if (!data) {
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="10" style="padding: 36px 20px; color: var(--text-dim);">Nenhuma competição ativa nesta carreira. Clique em "GERAR CAMPEONATO" para começar!</td></tr>`;
    }
    const fixturesContainer = document.getElementById("leagueMatchesList");
    if (fixturesContainer) {
      fixturesContainer.innerHTML = `<div class="league-empty-state">Crie uma nova liga para ver o calendário.</div>`;
    }
    const newLeagueBtn = document.getElementById("newLeagueBtn");
    if (newLeagueBtn) newLeagueBtn.style.display = "block";
    return;
  }

  const newLeagueBtn = document.getElementById("newLeagueBtn");
  if (newLeagueBtn) newLeagueBtn.style.display = "none";

  if (!data.divisions && data.table) {
    data.divisions = [
      { level: 1, name: "1ª Divisão", table: data.table, rounds: data.rounds },
    ];
  }

  const divSelect = document.getElementById("leagueDivisionSelect");
  if (divSelect) {
    if (data.divisions.length > 1) {
      divSelect.style.display = "block";
      divSelect.innerHTML = data.divisions
        .map(
          (d, i) =>
            `<option value="${i}" ${i === currentViewDivision ? "selected" : ""}>${escapeHtml(getLeagueDisplayName(d.name))}</option>`,
        )
        .join("");
    } else {
      divSelect.style.display = "none";
    }
  }

  const currentDiv = data.divisions[currentViewDivision] || data.divisions[0];
  const totalRounds = currentDiv?.rounds?.length || 0;
  const maxDivRounds = Math.max(
    0,
    ...data.divisions.map((d) => (d.rounds ? d.rounds.length : 0)),
  );

  const nextSeasonBtn = document.getElementById("nextSeasonBtn");
  if (nextSeasonBtn) {
    if (
      data.currentRound > maxDivRounds &&
      (!data.cup || data.cup.finished) &&
      (!data.continentalCup || data.continentalCup.finished)
    )
      nextSeasonBtn.style.display = "block";
    else nextSeasonBtn.style.display = "none";
  }

  if (currentRoundEl) {
    currentRoundEl.innerText =
      totalRounds > 0 ? Math.min(data.currentRound, totalRounds) : 0;
  }
  if (totalRoundsEl) {
    totalRoundsEl.innerText = totalRounds;
  }

  renderCompetitionBar(data);

  if (!tbody) return;

  // Desempate final por nome: antes da 1ª rodada todos têm 0 ponto e a
  // ordem caía na do sorteio (tabela criada embaralhada), parecendo aleatória.
  // Só afeta a exibição; acesso/rebaixamento seguem os critérios do core.
  currentDiv.table.sort((a, b) => {
    if (b.pts !== a.pts) return b.pts - a.pts;
    if (b.w !== a.w) return b.w - a.w;
    if (b.gd !== a.gd) return b.gd - a.gd;
    if (b.gf !== a.gf) return b.gf - a.gf;
    return compareTeamNames(a, b);
  });

  const zones = getStandingsZones(
    currentDiv.name,
    currentDiv.table.length,
    currentDiv.level || 1,
    data.gender === "female" || isFemaleLeague(currentDiv.name),
  );
  const getZoneForIndex = (idx) =>
    zones.find((z) => idx >= z.startIdx && idx <= z.endIdx) || null;

  tbody.innerHTML = "";
  const frag = document.createDocumentFragment();
  currentDiv.table.forEach((t, i) => {
    const zone = getZoneForIndex(i);
    if (zone && zone.startIdx === i) {
      const zoneRow = document.createElement("tr");
      zoneRow.className = `standings-zone-row standings-zone--${zone.tone}`;
      zoneRow.innerHTML = `<td colspan="10"><div class="standings-zone-bar"><span>${escapeHtml(zone.label)}</span></div></td>`;
      frag.appendChild(zoneRow);
    } else if (!zone && i > 0 && getZoneForIndex(i - 1)) {
      const midRow = document.createElement("tr");
      midRow.className = "standings-zone-row standings-zone--neutral";
      midRow.innerHTML = `<td colspan="10"><div class="standings-zone-divider"><span>Meio de Tabela</span></div></td>`;
      frag.appendChild(midRow);
    }

    const tr = document.createElement("tr");
    tr.className = `standings-team-row${t.isUser ? " standings-user-row" : ""}`;
    tr.setAttribute("tabindex", "0");
    tr.setAttribute("title", "Clique para ver elenco e habilidades específicas");
    tr.setAttribute("role", "button");
    const posToneClass = `standings-pos--${zone ? zone.tone : "neutral"}`;
    tr.innerHTML = `
            <td class="standings-pos-cell ${posToneClass}">${i + 1}º</td>
            <td style="text-align: left;">
                <div style="display: flex; align-items: center; gap: 8px; font-weight: ${t.isUser ? "bold" : "normal"}; color: ${t.isUser ? "var(--accent)" : "#fff"};">
                    ${getTeamLogoHTML(t.name, currentDiv.name)}
                    <span>${escapeHtml(normalizeTeamName(t.name))}</span>
                </div>
            </td>
            <td style="font-weight: 900; color: var(--warning);">${t.pts}</td>
            <td>${t.p}</td><td>${t.w}</td><td>${t.d}</td><td>${t.l}</td><td>${t.gf}</td><td>${t.ga}</td>
            <td style="font-weight: bold;">${t.gd > 0 ? "+" + t.gd : t.gd}</td>
        `;
    const openClubSquad = async () => {
      let clubPlayers = [];
      let clubLabel = normalizeTeamName(t.name);
      if (t.isUser) {
        clubPlayers = ((await Storage.getSquad()) || []).filter(Boolean);
      } else {
        const opp = await loadOpponentData(t.id, data);
        clubLabel = normalizeTeamName(opp?.name || t.name);
        clubPlayers = (opp?.fullSquad || opp?.squad || []).filter(Boolean);
      }
      const ordered = sortByDisplayPosition(clubPlayers);
      const rowsHtml = ordered.length
        ? ordered
            .map((p) => {
              const pos = p.aptitude?.[0] || "?";
              const ovr = Math.round(Number(p.ovr ?? p.rating) || 70);
              return `<div class="league-club-squad-row">
                <div class="league-club-squad-id">
                  ${renderPosPill(pos)}
                  <strong class="league-club-squad-name">${escapeHtml(p.name || "--")}</strong>
                  <span class="league-club-squad-age">${p.age || 25}a</span>
                  ${renderOvrBadge(ovr, 0)}
                </div>
                ${renderSpecificSkillPills(p, { limit: 3, showArchetype: true, showWeakFoot: true, compact: true })}
              </div>`;
            })
            .join("")
        : `<div style="color: #8a8a8a; padding: 18px; text-align: center;">Elenco indisponível para este clube.</div>`;
      showCustomModal(
        `<div style="max-width: 720px; width: 100%; text-align: left;">
          <div style="display:flex; align-items:center; gap:10px; margin-bottom:12px;">
            ${getTeamLogoHTML(clubLabel, currentDiv.name, 36)}
            <div>
              <strong style="font-size:1.05rem; color:#fff;">${escapeHtml(clubLabel)}</strong>
              <div style="font-size:0.75rem; color:#94a3b8;">${escapeHtml(getLeagueDisplayName(currentDiv.name))} · ${ordered.length} atletas</div>
            </div>
          </div>
          <div class="league-club-squad-list">${rowsHtml}</div>
        </div>`,
        "alert",
        "btn-primary",
      );
      loadBadgesLazy();
    };
    tr.onclick = openClubSquad;
    tr.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openClubSquad();
      }
    };
    frag.appendChild(tr);
  });
  tbody.appendChild(frag);

  await renderFixtures(true);
  if (window.lucide) window.lucide.createIcons();

  // Logos reais
  loadBadgesLazy();
  loadLeagueLogosLazy();
}

export async function renderFixtures(forceUpdateParams = false) {
  const data = await Storage.getLeagueData();
  const fixturesContainer = document.getElementById("leagueMatchesList");
  const currentRoundDisplay = document.getElementById("currentRoundDisplay");

  if (!fixturesContainer) return;
  if (!data || !data.divisions) {
    updateMonthUI();
    fixturesContainer.innerHTML = `<div class="league-empty-state">Nenhuma liga ativa. Crie uma nova liga para ver o calendário.</div>`;
    return;
  }

  const currentDiv = data.divisions[currentViewDivision] || data.divisions[0];
  const userDiv =
    data.divisions.find((d) => (d.table || []).some((t) => t.isUser)) ||
    currentDiv;
  const totalRounds = currentDiv?.rounds?.length || 0;
  const userTotalRounds = userDiv?.rounds?.length || 0;
  const currentRoundIdx =
    totalRounds > 0 ? Math.min(data.currentRound - 1, totalRounds - 1) : 0;

  const userTeamId = getUserTeamId(data);
  // Fonte única: mesmas datas do Painel (relógio interno da carreira)
  const coachClock = await Storage.getCoachInfo();
  const fullSchedule = buildUserSeasonSchedule(data, userTeamId, coachClock);
  const nextFixture = getNextUserFixture(data, userTeamId, coachClock);

  if (forceUpdateParams || typeof selectedRoundIndex === "undefined") {
    const safeTotal = Math.max(1, totalRounds);
    const defaultMonth =
      nextFixture && Number.isFinite(nextFixture.relativeMonth)
        ? Math.max(0, Math.min(11, nextFixture.relativeMonth))
        : Math.floor((currentRoundIdx * 10) / safeTotal);
    updateLeagueState({
      selectedRoundIndex: currentRoundIdx,
      selectedMonth: defaultMonth,
    });
  }
  updateMonthUI();

  fixturesContainer.innerHTML = "";

  const teamData = data.divisions
    .flatMap((d) => d.table || [])
    .reduce((acc, team) => {
      acc[team.id] = team;
      return acc;
    }, {});

  let matchesFound = false;

  if (fixtureViewMode === "month") {
    const schedule = fullSchedule.filter(
      (item) => item.relativeMonth === selectedMonth,
    );

    if (schedule.length > 0) {
      const frag = document.createDocumentFragment();
      matchesFound = true;
      schedule.forEach((item) => {
        const match = item.match;
        let statusLabel = "";

        if (nextFixture && item.key === nextFixture.key) {
          statusLabel = `<span class="fixture-status-pill fixture-status-pill--next">Próximo Jogo</span>`;
        } else if (
          match.played ||
          (item.type === "league" && data.currentRound - 1 > item.index)
        ) {
          statusLabel = `<span class="fixture-status-pill fixture-status-pill--done">Finalizada</span>`;
        }

        const compTag =
          item.type === "cup"
            ? `<span class="fixture-comp-badge fixture-comp-badge--cup">Copa</span>`
            : item.type === "continental"
              ? `<span class="fixture-comp-badge fixture-comp-badge--continental">Continental</span>`
              : `<span class="fixture-comp-badge fixture-comp-badge--league">Liga</span>`;

        const venueTag = `<span class="fixture-venue-badge ${item.isHome ? "is-home" : "is-away"}">${item.isHome ? "Casa" : "Fora"}</span>`;
        const roundHeader = document.createElement("div");
        roundHeader.className = "fixture-date-header";
        roundHeader.innerHTML = `<span class="fixture-date-left">${compTag}${venueTag}<span>${escapeHtml(item.dateDisplay)} · ${escapeHtml(item.title)}</span></span>${statusLabel}`;

        const homeTeamName = normalizeTeamName(item.homeName);
        const awayTeamName = normalizeTeamName(item.awayName);

        const matchEl = document.createElement("div");
        matchEl.className = "fixture-item user-match";
        if (item.type === "cup") matchEl.classList.add("fixture-cup");
        if (item.type === "continental") matchEl.classList.add("fixture-continental");

        let scoreHtml = match.played
          ? `<strong>${match.homeScore}</strong> - <strong>${match.awayScore}</strong>`
          : "VS";
        if (
          match.played &&
          match.homePen !== null &&
          match.homePen !== undefined
        ) {
          scoreHtml = `<strong>${match.homeScore}</strong> (${match.homePen}) - (${match.awayPen}) <strong>${match.awayScore}</strong>`;
        }

        matchEl.innerHTML = `
                      <div class="fixture-team home" style="display: flex; align-items: center; justify-content: flex-end; gap: 10px;">
                          <span>${escapeHtml(homeTeamName)}</span>
                          ${getTeamLogoHTML(homeTeamName, userDiv.name)}
                      </div>
                      <div class="fixture-score">
                          ${scoreHtml}
                      </div>
                      <div class="fixture-team away" style="display: flex; align-items: center; justify-content: flex-start; gap: 10px;">
                          ${getTeamLogoHTML(awayTeamName, userDiv.name)}
                          <span>${escapeHtml(awayTeamName)}</span>
                      </div>
                  `;
        frag.appendChild(roundHeader);
        frag.appendChild(matchEl);
      });
      fixturesContainer.appendChild(frag);
    }

    if (!matchesFound) {
      fixturesContainer.innerHTML = `<div class="league-empty-state">Nenhum jogo do seu time programado para este mês.</div>`;
    }
  } else {
    if (currentRoundDisplay)
      currentRoundDisplay.innerText = `Rodada ${selectedRoundIndex + 1}`;

    const round = currentDiv.rounds[selectedRoundIndex];
    if (round) {
      matchesFound = true;
      const frag = document.createDocumentFragment();

      let statusLabel = "";
      if (data.currentRound - 1 === selectedRoundIndex) {
        statusLabel = `<span class="fixture-status-pill fixture-status-pill--next">Rodada Atual</span>`;
      } else if (data.currentRound - 1 > selectedRoundIndex) {
        statusLabel = `<span class="fixture-status-pill fixture-status-pill--done">Finalizada</span>`;
      }

      if (statusLabel) {
        const header = document.createElement("div");
        header.className = "fixture-date-header";
        header.innerHTML = `<span class="fixture-date-left"><span class="fixture-comp-badge fixture-comp-badge--league">${escapeHtml(getLeagueDisplayName(currentDiv.name))}</span><span>Rodada ${selectedRoundIndex + 1}</span></span>${statusLabel}`;
        frag.appendChild(header);
      }

      round.forEach((match) => {
        const homeTeam = teamData[match.home] || { name: "Time Desconhecido" };
        const awayTeam = teamData[match.away] || { name: "Time Desconhecido" };

        const matchEl = document.createElement("div");
        matchEl.className = "fixture-item";
        if (homeTeam.isUser || awayTeam.isUser) {
          matchEl.classList.add("user-match");
        }

        matchEl.innerHTML = `
                    <div class="fixture-team home" style="display: flex; align-items: center; justify-content: flex-end; gap: 10px;">
                        <span>${escapeHtml(normalizeTeamName(homeTeam.name))}</span>
                        ${getTeamLogoHTML(homeTeam.name, currentDiv.name)}
                    </div>
                    <div class="fixture-score">
                        ${match.played ? `<strong>${match.homeScore}</strong> - <strong>${match.awayScore}</strong>` : "VS"}
                    </div>
                    <div class="fixture-team away" style="display: flex; align-items: center; justify-content: flex-start; gap: 10px;">
                        ${getTeamLogoHTML(awayTeam.name, currentDiv.name)}
                        <span>${escapeHtml(normalizeTeamName(awayTeam.name))}</span>
                    </div>
                `;
        frag.appendChild(matchEl);
      });
      fixturesContainer.appendChild(frag);
    }

    if (!matchesFound) {
      fixturesContainer.innerHTML = `<div class="league-empty-state">Rodada não encontrada.</div>`;
    }
  }
  if (window.lucide) window.lucide.createIcons();
  loadBadgesLazy();
  loadLeagueLogosLazy();
}

export async function renderContinental() {
  const data = await Storage.getLeagueData();
  const container = document.getElementById("continentalBracket");
  const title = document.getElementById("continentalTitle");
  if (!container) return;
  if (!data || !data.continentalCup) {
    if (title) title.innerHTML = `${uiIcon("globe", 18)} <span>Copa Continental</span>`;
    container.innerHTML =
      `<div class="league-empty-state">Crie uma nova Liga para gerar a Copa Continental!</div>`;
    return;
  }
  renderCompetitionBar(data);
  if (title) {
    title.innerHTML = `${getCompetitionLogoHTML(data.continentalCup.name, 26)}<span>${escapeHtml(getLeagueDisplayName(normalizeTeamName(data.continentalCup.name)))}</span>`;
  }
  container.innerHTML = "";

  const getTeamName = (id) => {
    let t = data.continentalCup.teams.find((x) => x.id === id);
    if (t) return t.name;
    const flat = data.divisions ? data.divisions.flatMap((d) => d.table) : [];
    t = flat.find((x) => x.id === id);
    return t ? t.name : "Desconhecido";
  };

  const userTeamId = getUserTeamId(data);

  if (data.continentalCup.finished) {
    const winnerName = getTeamName(data.continentalCup.winner);
    const banner = document.createElement("div");
    banner.className = "cup-champion-banner";
    banner.innerHTML = `<span>${uiIcon("trophy", 16)} O <strong>${escapeHtml(normalizeTeamName(winnerName))}</strong> é o Campeão da ${escapeHtml(normalizeTeamName(data.continentalCup.name))}!</span>`;
    container.appendChild(banner);
  }

  // FASE DE GRUPOS
  if (
    data.continentalCup.currentPhaseIndex < 3 ||
    (data.continentalCup.phases.length === 0 && !data.continentalCup.finished)
  ) {
    const groupsDiv = document.createElement("div");
    groupsDiv.className = "continental-groups-grid";

    data.continentalCup.groups.forEach((g) => {
      const gBox = document.createElement("div");
      gBox.className = "continental-group-card";

      const rows = [...g.teams]
        .sort(
          (a, b) =>
            b.pts - a.pts || b.gd - a.gd || b.gf - a.gf || compareTeamNames(a, b),
        )
        .map((t, idx) => {
          const isQual = idx < 2;
          const isUser = t.id === userTeamId;
          const rowClasses = [
            isQual ? "is-qualifying" : "",
            isUser ? "is-user-team" : "",
          ]
            .filter(Boolean)
            .join(" ");
          const gdLabel = t.gd > 0 ? `+${t.gd}` : t.gd;
          return `
        <tr class="${rowClasses}">
          <td style="font-weight: 800; width: 32px;">${idx + 1}º</td>
          <td>
            <div style="display: flex; align-items: center; gap: 7px;">
              ${getTeamLogoHTML(t.name)}
              <span>${escapeHtml(normalizeTeamName(t.name))}</span>
            </div>
          </td>
          <td style="text-align: center; font-weight: 900; color: var(--warning);">${t.pts}</td>
          <td style="text-align: center; color: var(--text-muted);">${t.p}</td>
          <td style="text-align: center; color: var(--text-muted);">${gdLabel}</td>
        </tr>`;
        })
        .join("");

      gBox.innerHTML = `
        <div class="continental-group-header">
          <h4>Grupo ${escapeHtml(g.name)}</h4>
          <span class="continental-qual-tag">Top 2 Avançam</span>
        </div>
        <table class="continental-group-table">
          <thead>
            <tr>
              <th style="text-align: left;">Pos</th>
              <th style="text-align: left;">Clube</th>
              <th style="text-align: center;">Pts</th>
              <th style="text-align: center;">J</th>
              <th style="text-align: center;">SG</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      `;
      groupsDiv.appendChild(gBox);
    });
    container.appendChild(groupsDiv);
  }

  // MATA-MATA
  if (data.continentalCup.phases.length > 0) {
    const knockoutContainer = document.createElement("div");
    knockoutContainer.style.display = "flex";
    knockoutContainer.style.flexDirection = "column";
    knockoutContainer.style.gap = "14px";

    for (let i = data.continentalCup.phases.length - 1; i >= 0; i--) {
      const phaseMatches = data.continentalCup.phases[i];
      const phaseName =
        data.continentalCup.phaseNames[i + 3] || "Mata-Mata";

      const phaseDiv = document.createElement("div");
      phaseDiv.className = "cup-phase-block";
      const rowsHtml = [
        `<div class="cup-phase-header is-continental">${getCompetitionLogoHTML(data.continentalCup.name, 18)}<span>${escapeHtml(phaseName)}</span></div>`,
      ];

      phaseMatches.forEach((m) => {
        const hName = getTeamName(m.home);
        const aName = getTeamName(m.away);
        let scoreText = "VS";
        if (m.played) {
          if (m.homePen !== null && m.homePen !== undefined)
            scoreText = `${m.homeScore} (${m.homePen}) - (${m.awayPen}) ${m.awayScore}`;
          else scoreText = `${m.homeScore} - ${m.awayScore}`;
        }
        const isUserMatch = m.home === userTeamId || m.away === userTeamId;

        rowsHtml.push(`
          <div class="cup-match-card is-continental${isUserMatch ? " is-user" : ""}">
            <div class="cup-match-side home">
              <span>${escapeHtml(normalizeTeamName(hName))}</span>
              ${getTeamLogoHTML(hName)}
            </div>
            <div class="cup-score-pill">${scoreText}</div>
            <div class="cup-match-side away">
              ${getTeamLogoHTML(aName)}
              <span>${escapeHtml(normalizeTeamName(aName))}</span>
            </div>
          </div>`);
      });
      phaseDiv.innerHTML = rowsHtml.join("");
      knockoutContainer.appendChild(phaseDiv);
    }
    container.appendChild(knockoutContainer);
  }

  if (window.lucide) window.lucide.createIcons();
  loadBadgesLazy();
  loadLeagueLogosLazy();
}

export async function renderSeasonHistory() {
  const historyList = document.getElementById("seasonHistoryList");
  if (!historyList) return;
  const history = (await Storage.getSeasonHistory()) || [];
  if (history.length === 0) {
    historyList.innerHTML = `<div class="league-empty-state">Nenhuma temporada finalizada ainda. Avance de temporada para gerar o histórico.</div>`;
    return;
  }
  historyList.innerHTML = "";
  const reversed = [...history].reverse();
  reversed.forEach((season) => {
    const item = document.createElement("div");
    item.className = "season-history-card";
    item.innerHTML = `
      <div>
        <span class="season-history-season">Temporada ${escapeHtml(String(season.season || "--"))}</span>
        <div class="season-history-winners">
          <div><strong>Campeão da Liga:</strong> ${escapeHtml(normalizeTeamName(season.leagueWinner || "--"))}</div>
          <div><strong>Campeão da Copa:</strong> ${escapeHtml(normalizeTeamName(season.cupWinner || "--"))}</div>
        </div>
      </div>
      <div class="season-history-scorer">
        <div class="season-history-scorer-label">Artilheiro da Temporada</div>
        <div class="season-history-scorer-name">${escapeHtml(season.topScorer || "--")}</div>
      </div>
    `;
    historyList.appendChild(item);
  });
}

export async function renderCup() {
  const data = await Storage.getLeagueData();
  await repairNationalCupIfNeeded(data);
  const container = document.getElementById("cupBracket");
  const cupTitleEl = document.querySelector("#leagueCupContent .league-panel-title");
  if (!container) return;
  if (!data || !data.cup) {
    if (cupTitleEl) cupTitleEl.innerHTML = `${uiIcon("trophy", 18)} <span>Chaveamento da Copa</span>`;
    container.innerHTML =
      `<div class="league-empty-state">Crie uma nova Liga para gerar a Copa Nacional!</div>`;
    return;
  }
  const cupName =
    data.cup.name ||
    (data.divisions?.[0]?.name
      ? getNationalCupName(data.divisions[0].name)
      : "Copa Nacional");
  renderCompetitionBar(data);
  if (cupTitleEl) {
    cupTitleEl.innerHTML = `${getCompetitionLogoHTML(cupName, 26)}<span>${escapeHtml(cupName)}</span>`;
  }
  container.innerHTML = "";
  const flatTeams = (data.divisions || []).flatMap((d) => d.table);
  const getTeamName = (id) => {
    const t = flatTeams.find((x) => x.id === id);
    if (t) return t.name;
    const ct = data.cup.teams?.find((x) => x.id === id);
    if (ct) return ct.name;
    return "Desconhecido";
  };

  if (data.cup.finished) {
    const winnerName = getTeamName(data.cup.winner);
    const banner = document.createElement("div");
    banner.className = "cup-champion-banner";
    banner.innerHTML = `<span>${uiIcon("trophy", 16)} O <strong>${escapeHtml(normalizeTeamName(winnerName))}</strong> é o Campeão da ${escapeHtml(cupName)}!</span>`;
    container.appendChild(banner);
  }

  const userTeamId = getUserTeamId(data);
  for (let i = data.cup.phases.length - 1; i >= 0; i--) {
    const phaseMatches = data.cup.phases[i];
    const phaseName = data.cup.phaseNames[i] || "Copa";

    const phaseDiv = document.createElement("div");
    phaseDiv.className = "cup-phase-block";
    const rowsHtml = [
      `<div class="cup-phase-header">${getCompetitionLogoHTML(cupName, 18)}<span>${escapeHtml(phaseName)}</span></div>`,
    ];

    phaseMatches.forEach((m) => {
      const hName = getTeamName(m.home);
      const aName = getTeamName(m.away);
      let scoreText = "VS";
      if (m.played) {
        if (m.homePen !== null && m.homePen !== undefined)
          scoreText = `${m.homeScore} (${m.homePen}) - (${m.awayPen}) ${m.awayScore}`;
        else scoreText = `${m.homeScore} - ${m.awayScore}`;
      }

      const isUserMatch = m.home === userTeamId || m.away === userTeamId;

      rowsHtml.push(`
        <div class="cup-match-card${isUserMatch ? " is-user" : ""}">
          <div class="cup-match-side home">
            <span>${escapeHtml(normalizeTeamName(hName))}</span>
            ${getTeamLogoHTML(hName)}
          </div>
          <div class="cup-score-pill">${scoreText}</div>
          <div class="cup-match-side away">
            ${getTeamLogoHTML(aName)}
            <span>${escapeHtml(normalizeTeamName(aName))}</span>
          </div>
        </div>`);
    });
    phaseDiv.innerHTML = rowsHtml.join("");
    container.appendChild(phaseDiv);
  }

  if (window.lucide) window.lucide.createIcons();
  loadBadgesLazy();
  loadLeagueLogosLazy();
}

const getStatRatingColor = (val) => getMatchNoteColor(val);

function renderStatRows(tbodyId, rows, { isRating = false, accentColor = "var(--accent)", emptyMessage = "Sem dados registrados ainda." } = {}) {
  const tbody = document.getElementById(tbodyId);
  if (!tbody) return;
  tbody.innerHTML = "";

  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="3" style="text-align: center; color: var(--text-dim); padding: 26px 14px;">${escapeHtml(emptyMessage)}</td></tr>`;
    return;
  }

  const frag = document.createDocumentFragment();
  rows.forEach((entry, i) => {
    const tr = document.createElement("tr");
    if (entry.isUser) tr.className = "stat-row-user";
    const rankClass = i < 3 ? ` top-${i + 1}` : "";
    const valColor = isRating ? getStatRatingColor(entry.value) : accentColor;
    const formattedVal = isRating ? Number(entry.value).toFixed(1).replace(".", ",") : entry.value;

    tr.innerHTML = `
      <td style="text-align: center;">
        <span class="stat-rank-badge${rankClass}">${i + 1}</span>
      </td>
      <td>
        <div class="stat-player-cell">
          <span class="stat-player-name">${escapeHtml(entry.name)}</span>
          ${entry.team ? `<span class="stat-player-club">${getTeamLogoHTML(entry.team)}<span>${escapeHtml(normalizeTeamName(entry.team))}</span></span>` : ""}
        </div>
      </td>
      <td class="stat-value-cell" style="color: ${valColor};">${formattedVal}</td>
    `;
    frag.appendChild(tr);
  });
  tbody.appendChild(frag);
}

export async function renderLeagueScorers() {
  const filter = document.getElementById("statsCompFilter")?.value || "league_all";
  const [leagueData, squadData, coach] = await Promise.all([
    Storage.getLeagueData(),
    Storage.getSquad(),
    Storage.getCoachInfo(),
  ]);

  const validSquad = Array.isArray(squadData) ? squadData.filter(Boolean) : [];
  const allDivTeams = (leagueData?.divisions || []).flatMap((d) => d.table || []);
  const userTeamEntry = allDivTeams.find((t) => t.isUser);
  const userTeamName = userTeamEntry?.name || coach?.teamName || "";
  const normUserTeam = normalizeStr(userTeamName);

  if (filter === "league_all") {
    const buildLeagueLeaderRows = (dataKey, valueField, isRating) => {
      const merged = new Map();
      const rawMap = leagueData?.[dataKey] || {};

      Object.values(rawMap).forEach((entry) => {
        if (!entry || !entry.name) return;
        const val = isRating
          ? entry.matches > 0
            ? entry.sumRatings / entry.matches
            : 0
          : Number(entry[valueField]) || 0;
        if (val <= 0) return;
        const team = entry.team || "";
        const dedupKey = `${normalizeStr(entry.name)}|${normalizeStr(team)}`;
        merged.set(dedupKey, {
          name: entry.name,
          team,
          value: val,
          isUser: normUserTeam && normalizeStr(team) === normUserTeam,
        });
      });

      validSquad.forEach((p) => {
        const leagueComp = p.compStats?.league;
        const val = isRating
          ? leagueComp?.matches > 0
            ? leagueComp.sumRatings / leagueComp.matches
            : Number(p.avgRating) || 0
          : Number(leagueComp?.[valueField] ?? p[valueField]) || 0;
        if (val <= 0) return;
        const dedupKey = `${normalizeStr(p.name)}|${normUserTeam}`;
        if (!merged.has(dedupKey)) {
          merged.set(dedupKey, {
            name: p.name,
            team: userTeamName,
            value: val,
            isUser: true,
          });
        }
      });

      return Array.from(merged.values())
        .sort((a, b) => b.value - a.value)
        .slice(0, 20);
    };

    const emptyMsg = "Nenhuma partida disputada ainda nesta temporada.";
    renderStatRows(
      "leagueScorersBody",
      buildLeagueLeaderRows("scorers", "goals", false),
      { isRating: false, accentColor: "var(--accent)", emptyMessage: emptyMsg },
    );
    renderStatRows(
      "leagueAssistsBody",
      buildLeagueLeaderRows("assists", "assists", false),
      { isRating: false, accentColor: "#38bdf8", emptyMessage: emptyMsg },
    );
    renderStatRows(
      "leagueRatingsBody",
      buildLeagueLeaderRows("ratings", "avgRating", true),
      { isRating: true, accentColor: "var(--warning)", emptyMessage: emptyMsg },
    );
  } else {
    const buildSquadRows = (field, isRating) => {
      const list = [];
      validSquad.forEach((p) => {
        let val = 0;
        if (filter === "total") {
          val = Number(p[field]) || 0;
        } else if (p.compStats?.[filter]) {
          const cs = p.compStats[filter];
          val = isRating
            ? cs.matches > 0
              ? cs.sumRatings / cs.matches
              : 0
            : Number(cs[field]) || 0;
        }
        if (val > 0) {
          list.push({
            name: p.name,
            team: userTeamName,
            value: val,
            isUser: true,
          });
        }
      });
      return list.sort((a, b) => b.value - a.value).slice(0, 20);
    };

    renderStatRows("leagueScorersBody", buildSquadRows("goals", false), {
      isRating: false,
      accentColor: "var(--accent)",
      emptyMessage: "Sem dados para este filtro.",
    });
    renderStatRows("leagueAssistsBody", buildSquadRows("assists", false), {
      isRating: false,
      accentColor: "#38bdf8",
      emptyMessage: "Sem dados para este filtro.",
    });
    renderStatRows("leagueRatingsBody", buildSquadRows("avgRating", true), {
      isRating: true,
      accentColor: "var(--warning)",
      emptyMessage: "Sem dados para este filtro.",
    });
  }

  loadBadgesLazy();
}
