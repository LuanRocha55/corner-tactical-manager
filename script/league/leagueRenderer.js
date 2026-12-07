import { Storage } from "../core/appStorage.js";
import { getMatchDate, formatMatchDate, updateMonthUI } from "./leagueMain.js";
import {
  repairNationalCupIfNeeded,
  resolveLeagueCountry,
  isSouthAmericanLeague,
  isEuropeanLeague,
  getNationalCupName,
} from "./leagueCore.js";
import { escapeHtml, normalizeStr } from "../core/appUtils.js";
import {
  getTeamLogoHTML,
  normalizeTeamName,
  getCompetitionLogoHTML,
} from "../ui/uiGraphics.js";
import { loadBadgesLazy, loadLeagueLogosLazy } from "../ui/teams.js";
import { getLeagueDisplayName, isFemaleLeague } from "../core/leagueCatalog.js";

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

export async function renderLeagueData() {
  const data = await Storage.getLeagueData();
  await repairNationalCupIfNeeded(data);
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
      tbody.innerHTML = `<tr><td colspan="10" style="padding: 30px; color: #888;">Nenhuma competição ativa nesta carreira. Clique em "GERAR CAMPEONATO" para começar!</td></tr>`;
    }
    const fixturesContainer = document.getElementById("leagueMatchesList");
    if (fixturesContainer) {
      fixturesContainer.innerHTML = `<div style="text-align: center; color: #888; padding: 20px;">Crie uma nova liga para ver o calendário.</div>`;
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

  const leagueTitleEl = document.getElementById("leagueTitleDisplay");
  if (leagueTitleEl) {
    const compLogo = getCompetitionLogoHTML(currentDiv.name, 28);
    leagueTitleEl.innerHTML = `${compLogo} ${escapeHtml(getLeagueDisplayName(normalizeTeamName(currentDiv.name)))} - Temporada ${escapeHtml(data.seasonName || "2026")}`;
  }

  if (!tbody) return;

  currentDiv.table.sort((a, b) => {
    if (b.pts !== a.pts) return b.pts - a.pts;
    if (b.w !== a.w) return b.w - a.w;
    if (b.gd !== a.gd) return b.gd - a.gd;
    return b.gf - a.gf;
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
    fixturesContainer.innerHTML = `<div style="text-align: center; color: #888; padding: 20px;">Nenhuma liga ativa. Crie uma nova liga para ver o calendário.</div>`;
    return;
  }

  const currentDiv = data.divisions[currentViewDivision] || data.divisions[0];
  const totalRounds = currentDiv?.rounds?.length || 0;
  const currentRoundIdx =
    totalRounds > 0 ? Math.min(data.currentRound - 1, totalRounds - 1) : 0;

  if (forceUpdateParams || typeof selectedRoundIndex === "undefined") {
    const safeTotal = Math.max(1, totalRounds);
    updateLeagueState({
      selectedRoundIndex: currentRoundIdx,
      selectedMonth: Math.floor((currentRoundIdx * 10) / safeTotal),
    });
  }
  updateMonthUI();

  fixturesContainer.innerHTML = "";

  const teamData = (currentDiv?.table || []).reduce((acc, team) => {
    acc[team.id] = team;
    return acc;
  }, {});

  let matchesFound = false;

  if (fixtureViewMode === "month") {
    const userTeamId = getUserTeamId(data);
    const schedule = [];

    if (totalRounds > 0) {
      currentDiv.rounds.forEach((round, rIndex) => {
        const roundMonth = Math.floor((rIndex * 10) / totalRounds);
        if (roundMonth === selectedMonth) {
          const userMatch = round.find(
            (m) => m.home === userTeamId || m.away === userTeamId,
          );
          if (userMatch) {
            schedule.push({
              type: "league",
              index: rIndex,
              match: userMatch,
              title: `Rodada ${rIndex + 1}`,
            });
          }
        }
      });
    }

    if (data.cup) {
      for (let phaseIdx = 0; phaseIdx < data.cup.phases.length; phaseIdx++) {
        const dateNum = getMatchDate("cup", phaseIdx, totalRounds);
        const matchMonth = Math.floor(dateNum / 30);
        if (matchMonth === selectedMonth) {
          const phaseMatches = data.cup.phases[phaseIdx];
          const userMatch = phaseMatches.find(
            (m) => m.home === userTeamId || m.away === userTeamId,
          );
          if (userMatch) {
            schedule.push({
              type: "cup",
              index: phaseIdx,
              match: userMatch,
              title: `Copa - ${data.cup.phaseNames[phaseIdx]}`,
            });
          }
        }
      }
    }

    if (data.continentalCup) {
      data.continentalCup.groups.forEach((group) => {
        group.matches.forEach((m) => {
          if (m.home === userTeamId || m.away === userTeamId) {
            const dateNum = getMatchDate(
              "continental",
              m.round - 1,
              totalRounds,
            );
            const matchMonth = Math.floor(dateNum / 30);
            if (matchMonth === selectedMonth) {
              schedule.push({
                type: "continental",
                index: m.round - 1,
                match: m,
                title: `${data.continentalCup.name} - Rodada ${m.round}`,
              });
            }
          }
        });
      });

      for (
        let knockoutIdx = 0;
        knockoutIdx < data.continentalCup.phases.length;
        knockoutIdx++
      ) {
        const phaseIdx = knockoutIdx + 3;
        const dateNum = getMatchDate("continental", phaseIdx, totalRounds);
        const matchMonth = Math.floor(dateNum / 30);
        if (matchMonth === selectedMonth) {
          const phaseMatches = data.continentalCup.phases[knockoutIdx];
          const userMatch = phaseMatches.find(
            (m) => m.home === userTeamId || m.away === userTeamId,
          );
          if (userMatch) {
            schedule.push({
              type: "continental",
              index: phaseIdx,
              match: userMatch,
              title: `${data.continentalCup.name} - ${data.continentalCup.phaseNames[phaseIdx] || "Mata-Mata"}`,
            });
          }
        }
      }
    }

    schedule.forEach((item) => {
      item.dateNum = getMatchDate(item.type, item.index, totalRounds);
    });
    schedule.sort((a, b) => a.dateNum - b.dateNum);

    if (schedule.length > 0) {
      const frag = document.createDocumentFragment();
      matchesFound = true;
      schedule.forEach((item) => {
        const match = item.match;
        let statusLabel = "";

        if (item.type === "league") {
          if (data.currentRound - 1 === item.index) {
            statusLabel = `<span style="float: right; color: var(--warning); font-size: 0.7rem;">PRÓXIMO JOGO</span>`;
          } else if (data.currentRound - 1 > item.index) {
            statusLabel = `<span style="float: right; color: #888; font-size: 0.7rem;">FINALIZADA</span>`;
          }
        } else if (item.type === "cup") {
          if (data.cup.currentPhaseIndex === item.index && !match.played) {
            statusLabel = `<span style="float: right; color: var(--warning); font-size: 0.7rem;">PRÓXIMO JOGO</span>`;
          } else if (match.played) {
            statusLabel = `<span style="float: right; color: #888; font-size: 0.7rem;">FINALIZADA</span>`;
          }
        } else if (item.type === "continental") {
          if (
            data.continentalCup.currentPhaseIndex === item.index &&
            !match.played
          ) {
            statusLabel = `<span style="float: right; color: var(--warning); font-size: 0.7rem;">PRÓXIMO JOGO</span>`;
          } else if (match.played) {
            statusLabel = `<span style="float: right; color: #888; font-size: 0.7rem;">FINALIZADA</span>`;
          }
        }

        const roundHeader = document.createElement("div");
        roundHeader.style.cssText =
          "margin-top: 15px; margin-bottom: 5px; color: var(--accent); font-weight: bold; font-size: 0.85rem; text-transform: uppercase; border-bottom: 1px solid #333; padding-bottom: 5px; display: flex; justify-content: space-between;";
        const dateStr = formatMatchDate(
          item.dateNum,
          data.startMonth || 0,
          data.baseYear || 2026,
        );
        roundHeader.innerHTML = `<span>📅 ${dateStr} - ${item.title}</span> ${statusLabel}`;

        const getTeamNameInfo = (id) => {
          let t = teamData[id];
          if (t) return normalizeTeamName(t.name);
          if (data.continentalCup && data.continentalCup.teams) {
            let c = data.continentalCup.teams.find((x) => x.id === id);
            if (c) return normalizeTeamName(c.name);
          }
          if (data.cup && data.cup.teams) {
            let ct = data.cup.teams.find((x) => x.id === id);
            if (ct) return normalizeTeamName(ct.name);
          }
          return "Desconhecido";
        };

        const homeTeamName = getTeamNameInfo(match.home);
        const awayTeamName = getTeamNameInfo(match.away);

        const matchEl = document.createElement("div");
        matchEl.className = "fixture-item user-match";
        if (item.type === "cup") matchEl.style.borderColor = "var(--warning)";
        if (item.type === "continental") matchEl.style.borderColor = "#00aaff";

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
                          ${getTeamLogoHTML(homeTeamName, currentDiv.name)}
                      </div>
                      <div class="fixture-score">
                          ${scoreHtml}
                      </div>
                      <div class="fixture-team away" style="display: flex; align-items: center; justify-content: flex-start; gap: 10px;">
                          ${getTeamLogoHTML(awayTeamName, currentDiv.name)}
                          <span>${escapeHtml(awayTeamName)}</span>
                      </div>
                  `;
        frag.appendChild(roundHeader);
        frag.appendChild(matchEl);
      });
      fixturesContainer.appendChild(frag);
    }

    if (!matchesFound) {
      fixturesContainer.innerHTML = `<div style="text-align: center; color: #888; padding: 20px;">Nenhum jogo do seu time programado para este mês.</div>`;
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
        statusLabel = `<span style="float: right; color: var(--warning); font-size: 0.85rem; font-weight: bold;">RODADA ATUAL</span>`;
      } else if (data.currentRound - 1 > selectedRoundIndex) {
        statusLabel = `<span style="float: right; color: #888; font-size: 0.85rem; font-weight: bold;">FINALIZADA</span>`;
      }

      const header = document.createElement("div");
      header.style.cssText =
        "margin-top: 15px; margin-bottom: 10px; display: flex; justify-content: space-between; align-items: center;";
      header.innerHTML = `<span></span>${statusLabel}`;
      if (statusLabel) frag.appendChild(header);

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
      fixturesContainer.innerHTML = `<div style="text-align: center; color: #888; padding: 20px;">Rodada não encontrada.</div>`;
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
    container.innerHTML =
      "<div style='text-align:center; color:#888; padding:20px;'>Crie uma nova Liga para gerar a Copa Continental!</div>";
    return;
  }
  if (title)
    title.innerHTML = `${getCompetitionLogoHTML(data.continentalCup.name, 28)} ${escapeHtml(getLeagueDisplayName(normalizeTeamName(data.continentalCup.name)))}`;
  container.innerHTML = "";

  const getTeamName = (id) => {
    let t = data.continentalCup.teams.find((x) => x.id === id);
    if (t) return t.name;
    const flat = data.divisions ? data.divisions.flatMap((d) => d.table) : [];
    t = flat.find((x) => x.id === id);
    return t ? t.name : "Desconhecido";
  };

  if (data.continentalCup.finished) {
    const winnerName = getTeamName(data.continentalCup.winner);
    container.innerHTML = `<h3 style='color:var(--warning); text-align:center; margin-bottom:20px;'>🏆 O ${escapeHtml(normalizeTeamName(winnerName))} é o Campeão da ${escapeHtml(normalizeTeamName(data.continentalCup.name))}!</h3>`;
  }

  // FASE DE GRUPOS
  if (
    data.continentalCup.currentPhaseIndex < 3 ||
    (data.continentalCup.phases.length === 0 && !data.continentalCup.finished)
  ) {
    const groupsDiv = document.createElement("div");
    groupsDiv.style.display = "grid";
    groupsDiv.style.gridTemplateColumns =
      "repeat(auto-fit, minmax(300px, 1fr))";
    groupsDiv.style.gap = "20px";

    data.continentalCup.groups.forEach((g) => {
      const gBox = document.createElement("div");
      gBox.className = "league-card";
      gBox.style.padding = "10px";

      const rows = [...g.teams]
        .sort((a, b) => b.pts - a.pts || b.gd - a.gd || b.gf - a.gf)
        .map(
          (t, idx) => `
        <tr style="${idx < 2 ? "background: rgba(0, 170, 255, 0.05);" : ""}">
          <td style="padding: 5px; color: ${idx < 2 ? "var(--accent)" : "#888"}; font-weight: bold;">${idx + 1}º</td>
          <td style="padding: 5px; display: flex; align-items: center; gap: 5px;">${getTeamLogoHTML(t.name)} <span style="font-size: 0.85rem;">${escapeHtml(normalizeTeamName(t.name))}</span></td>
          <td style="padding: 5px; text-align: center; font-weight: bold; color: var(--accent);">${t.pts}</td>
          <td style="padding: 5px; text-align: center; font-size: 0.75rem; color: #aaa;">${t.p}</td>
          <td style="padding: 5px; text-align: center; font-size: 0.75rem; color: #aaa;">${t.gd}</td>
        </tr>
      `,
        )
        .join("");

      gBox.innerHTML = `
        <h4 style="color: var(--warning); margin-bottom: 10px; text-align: center; border-bottom: 1px solid #333; padding-bottom: 5px;">Grupo ${escapeHtml(g.name)}</h4>
        <table style="width: 100%; border-collapse: collapse;">
          <thead>
            <tr style="font-size: 0.7rem; color: #888; text-transform: uppercase;">
              <th style="text-align: left; padding: 5px;">Pos</th>
              <th style="text-align: left; padding: 5px;">Time</th>
              <th style="padding: 5px;">Pts</th>
              <th style="padding: 5px;">J</th>
              <th style="padding: 5px;">SG</th>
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
    const userTeamId = getUserTeamId(data);
    const knockoutContainer = document.createElement("div");
    knockoutContainer.style.marginTop = "30px";

    for (let i = data.continentalCup.phases.length - 1; i >= 0; i--) {
      const phaseMatches = data.continentalCup.phases[i];
      const phaseName =
        data.continentalCup.phaseNames[i + 3] || "Mata-Mata";

      const phaseDiv = document.createElement("div");
      phaseDiv.style.marginBottom = "15px";
      const rowsHtml = [`<h4 style="color:#00aaff; margin-bottom: 10px; border-bottom: 1px solid #333; padding-bottom: 5px;">${escapeHtml(phaseName)}</h4>`];

      phaseMatches.forEach((m) => {
        const hName = getTeamName(m.home);
        const aName = getTeamName(m.away);
        let scoreText = "VS";
        if (m.played) {
          if (m.homePen !== null && m.homePen !== undefined)
            scoreText = `<strong>${m.homeScore}</strong> (${m.homePen}) - (${m.awayPen}) <strong>${m.awayScore}</strong>`;
          else
            scoreText = `<strong>${m.homeScore}</strong> - <strong>${m.awayScore}</strong>`;
        }
        const isUserMatch = m.home === userTeamId || m.away === userTeamId;
        const bg = isUserMatch ? "rgba(0, 255, 136, 0.1)" : "#1a1a1a";
        const border = isUserMatch ? "#00aaff" : "#333";

        rowsHtml.push(`
              <div style="display:flex; justify-content:space-between; align-items:center; background:${bg}; border: 1px solid ${border}; padding: 10px; border-radius: 8px; margin-bottom: 5px;">
                  <div style="flex:1; text-align:right; display:flex; align-items:center; justify-content:flex-end; gap:8px;">
                      <span style="font-weight:${isUserMatch ? "bold" : "normal"}; color:${isUserMatch ? "#00aaff" : "#fff"}">${escapeHtml(normalizeTeamName(hName))}</span>
                      ${getTeamLogoHTML(hName)}
                  </div>
                  <div style="margin: 0 20px; color:var(--warning); font-size:1rem; min-width: 90px; text-align:center;">${scoreText}</div>
                  <div style="flex:1; text-align:left; display:flex; align-items:center; justify-content:flex-start; gap:8px;">
                      ${getTeamLogoHTML(aName)}
                      <span style="font-weight:${isUserMatch ? "bold" : "normal"}; color:${isUserMatch ? "#00aaff" : "#fff"}">${escapeHtml(normalizeTeamName(aName))}</span>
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

/**
 * Função Genérica para renderizar tabelas de estatísticas (Artilharia, Assistência, Notas)
 */
async function renderGenericStatTable({
  tbodyId,
  dataKey,
  valueKey,
  valueLabel,
  valueColor,
  emptyMessage,
  formatValue = (v) => v,
  isRating = false,
  sortOrder = "desc",
}) {
  const data = await Storage.getLeagueData();
  const tbody = document.getElementById(tbodyId);

  if (!tbody) return;

  if (!data || !data.divisions) {
    tbody.innerHTML = `<tr><td colspan="3" style="padding: 30px; color: #888;">Crie uma liga para ver as estatísticas.</td></tr>`;
    return;
  }

  const currentDiv = data.divisions[currentViewDivision];
  if (!data[dataKey] || Object.keys(data[dataKey]).length === 0) {
    tbody.innerHTML = `<tr><td colspan="3" style="padding: 30px; color: #888;">${emptyMessage}</td></tr>`;
    return;
  }

  let statsArray = Object.values(data[dataKey]);

  if (isRating) {
    statsArray = statsArray
      .filter((r) => r.matches > 0)
      .map((r) => ({ ...r, avgRating: r.sumRatings / r.matches }));
  } else {
    // Filtrar zeros para outras estatísticas
    statsArray = statsArray.filter((s) => (s[valueKey] || 0) > 0);
  }

  statsArray.sort((a, b) => {
    return sortOrder === "desc"
      ? b[valueKey] - a[valueKey]
      : a[valueKey] - b[valueKey];
  });

  const topStats = statsArray.slice(0, 20);
  const userTeamName = currentDiv?.table.find((t) => t.isUser)?.name;

  tbody.innerHTML = "";
  topStats.forEach((player, index) => {
    const isUserPlayer = player.team === userTeamName;
    const highlightStyle = isUserPlayer
      ? "background: rgba(0, 255, 136, 0.1);"
      : "";

    let displayColor = valueColor;
    if (isRating) {
      const val = player[valueKey];
      displayColor =
        val >= 8.5
          ? "var(--rating-top)"
          : val >= 7.5
            ? "var(--rating-high)"
            : val >= 6.0
              ? "var(--rating-mid)"
              : val >= 5.0
                ? "var(--rating-low)"
                : "var(--rating-bad)";
    }

    const tr = document.createElement("tr");
    tr.style.cssText = highlightStyle;
    tr.innerHTML = `
            <td style="font-weight: bold; color: ${index < 3 ? "var(--warning)" : "#aaa"};">${index + 1}º</td>
            <td style="text-align: left; font-weight: bold; color: ${isUserPlayer ? "var(--accent)" : "#fff"};">
                ${player.name}
                <div style="font-size: 0.65rem; color: #888; font-weight: normal; margin-top: 2px; display: flex; align-items: center; gap: 4px;">
                    ${getTeamLogoHTML(player.team)}
                    <span>${player.team}</span>
                </div>
            </td>
            <td style="font-weight: 900; color: ${displayColor}; font-size: 1.1rem;">${formatValue(player[valueKey])}</td>
        `;
    tbody.appendChild(tr);
  });

  if (window.lucide) window.lucide.createIcons();
}

export async function renderSeasonHistory() {
  const historyList = document.getElementById("seasonHistoryList");
  if (!historyList) return;
  const history = (await Storage.getSeasonHistory()) || [];
  if (history.length === 0) {
    historyList.innerHTML = `<div style="text-align: center; color: #888; padding: 20px;">Nenhuma temporada finalizada ainda. Avance de temporada para gerar o histórico.</div>`;
    return;
  }
  historyList.innerHTML = "";
  const reversed = [...history].reverse();
  reversed.forEach((season) => {
    const item = document.createElement("div");
    item.style.cssText =
      "background: #1a1a1a; border: 1px solid #333; border-radius: 8px; padding: 15px; display: flex; justify-content: space-between; align-items: center;";
    item.innerHTML = `
            <div>
                <h4 style="color: var(--accent); margin: 0 0 10px 0;">Temporada ${season.season}</h4>
                <div style="font-size: 0.85rem; color: #ccc;">
                    <div><strong style="color: var(--warning);">Campeão da Liga:</strong> ${season.leagueWinner}</div>
                    <div style="margin-top: 5px;"><strong style="color: var(--warning);">Campeão da Copa:</strong> ${season.cupWinner}</div>
                </div>
            </div>
            <div style="text-align: right; font-size: 0.85rem; color: #ccc;">
                <div style="color: #00aaff; margin-bottom: 5px;"><strong>Artilheiro:</strong></div>
                <div style="font-weight: bold; font-size: 1.1rem;">${season.topScorer}</div>
            </div>
        `;
    historyList.appendChild(item);
  });
}

export async function renderCup() {
  const data = await Storage.getLeagueData();
  await repairNationalCupIfNeeded(data);
  const container = document.getElementById("cupBracket");
  const cupTitleEl = document.querySelector("#leagueCupContent h3");
  if (!container) return;
  if (!data || !data.cup) {
    if (cupTitleEl) cupTitleEl.textContent = "🏆 Chaveamento da Copa";
    container.innerHTML =
      "<div style='text-align:center; color:#888; padding:20px;'>Crie uma nova Liga para gerar a Copa Nacional!</div>";
    return;
  }
  if (cupTitleEl) {
    const fallbackName = data.divisions?.[0]?.name
      ? getNationalCupName(data.divisions[0].name)
      : "Chaveamento da Copa";
    cupTitleEl.textContent = `🏆 ${data.cup.name || fallbackName}`;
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
    container.innerHTML = `<h3 style='color:var(--warning); text-align:center; margin-bottom:20px;'>🏆 O ${escapeHtml(normalizeTeamName(winnerName))} é o Campeão da ${escapeHtml(data.cup.name || "Copa")}!</h3>`;
  }

  const userTeamId = getUserTeamId(data);
  for (let i = data.cup.phases.length - 1; i >= 0; i--) {
    const phaseMatches = data.cup.phases[i];
    const phaseName = data.cup.phaseNames[i] || "Copa";

    const phaseDiv = document.createElement("div");
    phaseDiv.style.marginBottom = "15px";
    const rowsHtml = [`<h4 style="color:var(--accent); margin-bottom: 10px; border-bottom: 1px solid var(--border); padding-bottom: 5px;">${getCompetitionLogoHTML(data.cup.name || "Copa")} ${escapeHtml(phaseName)}</h4>`];

    phaseMatches.forEach((m) => {
      const hName = getTeamName(m.home);
      const aName = getTeamName(m.away);
      let scoreText = "VS";
      if (m.played) {
        if (m.homePen !== null && m.homePen !== undefined)
          scoreText = `<strong>${m.homeScore}</strong> (${m.homePen}) - (${m.awayPen}) <strong>${m.awayScore}</strong>`;
        else
          scoreText = `<strong>${m.homeScore}</strong> - <strong>${m.awayScore}</strong>`;
      }

      const isUserMatch = m.home === userTeamId || m.away === userTeamId;
      const bg = isUserMatch ? "rgba(16, 229, 140, 0.1)" : "var(--surface-2)";
      const border = isUserMatch ? "var(--accent)" : "var(--border)";

      rowsHtml.push(`
            <div style="display:flex; justify-content:space-between; align-items:center; background:${bg}; border: 1px solid ${border}; padding: 10px 14px; border-radius: 10px; margin-bottom: 6px;">
                <div style="flex:1; text-align:right; display:flex; align-items:center; justify-content:flex-end; gap:8px;">
                    <span style="font-weight:${isUserMatch ? "bold" : "normal"}; color:${isUserMatch ? "var(--accent)" : "var(--text)"}">${escapeHtml(normalizeTeamName(hName))}</span>
                    ${getTeamLogoHTML(hName)}
                </div>
                <div style="margin: 0 20px; color:var(--warning); font-size:1rem; min-width: 90px; text-align:center;">${scoreText}</div>
                <div style="flex:1; text-align:left; display:flex; align-items:center; justify-content:flex-start; gap:8px;">
                    ${getTeamLogoHTML(aName)}
                    <span style="font-weight:${isUserMatch ? "bold" : "normal"}; color:${isUserMatch ? "var(--accent)" : "var(--text)"}">${escapeHtml(normalizeTeamName(aName))}</span>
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

export async function renderLeagueScorers() {
  const filter = document.getElementById("statsCompFilter")?.value || "total";
  const squadData = await Storage.getSquad();
  if (!Array.isArray(squadData)) return;

  const renderTable = (tbodyId, type) => {
    const tbody = document.getElementById(tbodyId);
    if (!tbody) return;
    tbody.innerHTML = "";

    const players = squadData.filter(Boolean);
    const stats = [];

    players.forEach((p) => {
      let val = 0;
      if (type === "total") {
        if (tbodyId === "leagueScorersBody") val = p.goals || 0;
        else if (tbodyId === "leagueAssistsBody") val = p.assists || 0;
        else if (tbodyId === "leagueRatingsBody") val = p.avgRating || 0;
      } else if (p.compStats && p.compStats[type]) {
        if (tbodyId === "leagueScorersBody") val = p.compStats[type].goals || 0;
        else if (tbodyId === "leagueAssistsBody")
          val = p.compStats[type].assists || 0;
        else if (tbodyId === "leagueRatingsBody")
          val = p.compStats[type].sumRatings / p.compStats[type].matches || 0;
      }
      if (val > 0) stats.push({ name: p.name, value: val });
    });

    stats.sort((a, b) => b.value - a.value);
    if (stats.length === 0) {
      tbody.innerHTML = `<tr><td colspan="3" style="padding: 20px; color: #666;">Sem dados para este filtro.</td></tr>`;
      return;
    }

    stats.forEach((s, i) => {
      const row = document.createElement("tr");
      row.innerHTML = `
        <td style="text-align: center;">${i + 1}</td>
        <td style="text-align: left;">${escapeHtml(s.name)}</td>
        <td style="font-weight: bold; color: ${tbodyId === "leagueRatingsBody" ? "var(--warning)" : "var(--accent)"};">
            ${tbodyId === "leagueRatingsBody" ? s.value.toFixed(1) : s.value}
        </td>
      `;
      tbody.appendChild(row);
    });
  };

  renderTable("leagueScorersBody", filter);
  renderTable("leagueAssistsBody", filter);
  renderTable("leagueRatingsBody", filter);
}
