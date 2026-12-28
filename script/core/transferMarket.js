import { squad, saveToLocal, calculateOVR } from "../core/appCore.js";
import { showCustomModal } from "../ui/uiModal.js";
import { getRatingColor, getFlag, getTeamLogoHTML, getFormHTML } from "../ui/uiGraphics.js";
import {
  renderPosPill,
  renderOvrBadge,
  renderEmptyState,
  renderSpecificSkillPills,
  renderDetailedSkillsGrid,
} from "../ui/cardComponents.js";
import { renderApp } from "../ui/render.js";
import { Storage } from "../core/appStorage.js";
import { getLeagueDisplayName } from "./leagueCatalog.js";
import { loadBadgesLazy } from "../ui/teams.js";
import {
  formatMoney,
  calculateMarketValue,
  isTransferWindowOpen,
  getPlayerMarketValue,
  getTransferWindowMonthsLabel,
  normalizeStr,
  escapeHtml,
} from "../core/appUtils.js";
import { getTransferBanNotice } from "./federation.js";

let teamsListCache = [];

let _marketInitialized = false;
// Valor da opção "Sem clube" no seletor de liga (jogadores liberados por fim de contrato).
const FREE_AGENTS_KEY = "__free_agents__";

export async function initTransferMarket() {
  if (_marketInitialized) return;

  const leagueSelect = document.getElementById("transferLeagueSelect");
  const teamSelect = document.getElementById("transferTeamSelect");
  const searchBtn = document.getElementById("transferSearchBtn");
  const resultsList = document.getElementById("transferResultsList");

  if (!leagueSelect || !teamSelect || !searchBtn || !resultsList) return;

  teamsListCache = await Storage.getTeamsList();
  if (!teamsListCache.length) {
    leagueSelect.innerHTML = '<option value="">Nenhuma liga disponível</option>';
    teamSelect.disabled = true;
    searchBtn.disabled = true;
    return;
  }
  _marketInitialized = true;

  const leagues = [
    ...new Set(teamsListCache.map((t) => t.league || "Outros")),
  ].sort((a, b) =>
    getLeagueDisplayName(a).localeCompare(getLeagueDisplayName(b), "pt-BR"),
  );
  leagueSelect.innerHTML =
    '<option value="">-- Selecione uma Liga --</option>' +
    `<option value="${FREE_AGENTS_KEY}">Sem clube (agentes livres)</option>`;
  leagues.forEach((l) => {
    const opt = document.createElement("option");
    opt.value = l;
    opt.innerText = getLeagueDisplayName(l);
    leagueSelect.appendChild(opt);
  });

  leagueSelect.onchange = () => {
    const lg = leagueSelect.value;
    if (lg === FREE_AGENTS_KEY) {
      teamSelect.innerHTML = `<option value="${FREE_AGENTS_KEY}">Jogadores sem clube</option>`;
      teamSelect.value = FREE_AGENTS_KEY;
      teamSelect.disabled = true;
      searchBtn.disabled = false;
      return;
    }
    if (!lg) {
      teamSelect.innerHTML =
        '<option value="">Selecione a Liga primeiro</option>';
      teamSelect.disabled = true;
      searchBtn.disabled = true;
      return;
    }
    const teamsInLeague = teamsListCache
      .filter((t) => (t.league || "Outros") === lg)
      .sort((a, b) => a.name.localeCompare(b.name));
    teamSelect.innerHTML = '<option value="">-- Selecione o Clube --</option>';
    teamsInLeague.forEach((t) => {
      const opt = document.createElement("option");
      opt.value = t.file;
      opt.innerText = t.name;
      teamSelect.appendChild(opt);
    });
    teamSelect.disabled = false;
    searchBtn.disabled = true;
  };

  teamSelect.onchange = () => {
    searchBtn.disabled = !teamSelect.value;
  };

  ["transferSearchInput", "transferMinOvr"].forEach((id) => {
    document.getElementById(id)?.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !searchBtn.disabled) {
        e.preventDefault();
        searchBtn.click();
      }
    });
  });

  searchBtn.onclick = async () => {
    const file = teamSelect.value;
    if (!file) return;

    const searchTerm = normalizeStr(
      document.getElementById("transferSearchInput")?.value,
    );
    const posFilter = document.getElementById("transferPosFilter")?.value;
    const minOvr =
      parseInt(document.getElementById("transferMinOvr")?.value) || 0;

    searchBtn.disabled = true;
    searchBtn.innerText = "Buscando...";
    resultsList.innerHTML =
      "<div style='text-align:center; padding: 20px;'><span style='color:var(--accent);'>Analisando rede de olheiros...</span></div>";

    try {
      const isFreeList = file === FREE_AGENTS_KEY;
      let teamData;
      if (isFreeList) {
        const coachFa = (await Storage.getCoachInfo()) || {};
        teamData = {
          matchInfo: { home: "Sem clube" },
          squad: (coachFa.freeAgents || []).map((e) => ({
            ...e.player,
            faId: e.faId,
            fromClub: e.fromClub,
          })),
        };
      }
      const customClub = isFreeList ? null : await Storage.getCustomClubSquad(file);
      if (isFreeList) {
        // lista "Sem clube" já montada acima
      } else if (customClub && Array.isArray(customClub.squad) && customClub.squad.length > 0) {
        teamData = {
          matchInfo: {
            home:
              customClub.name ||
              teamsListCache.find((t) => t.file === file)?.name ||
              "Clube",
          },
          squad: customClub.squad,
          fullSquad: customClub.squad,
        };
      } else {
        const res = await fetch("data/teams/" + file, { cache: "no-store" });
        if (!res.ok) throw new Error("Falha ao carregar time");
        teamData = await res.json();
      }
      const clubName =
        teamData.matchInfo?.home ||
        teamsListCache.find((t) => t.file === file)?.name ||
        "Clube";
      const coachNow = (await Storage.getCoachInfo()) || {};
      const myFile = await Storage.getCurrentTeamFile();
      if (file === myFile) {
        resultsList.innerHTML = renderEmptyState("shield", "Este é o seu próprio clube.", "Escolha outro time para buscar reforços.");
        if (window.lucide) window.lucide.createIcons();
        return;
      }
      const signed = new Set(coachNow.signedPlayers || []);
      const oppSquad = (teamData.fullSquad || teamData.squad || []).filter(
        (p) => p && !signed.has(`${file}#${p.id}`),
      );

      resultsList.innerHTML = "";

      const processedSquad = oppSquad.map((p) => {
        const isGK = p.aptitude?.[0] === "GOL" || p.aptitude?.[0] === "GL";
        const calcOvr =
          p.ovr || p.rating || calculateOVR(p.stats, 0, isGK, p.aptitude?.[0]);
        return {
          ...p,
          clubName,
          clubFile: file,
          computedOvr: calcOvr,
          computedMarketValue:
            p.marketValue || calculateMarketValue(calcOvr, p.age || 25),
        };
      });

      const filtered = processedSquad.filter((p) => {
        const matchName = searchTerm
          ? normalizeStr(p.name).includes(searchTerm)
          : true;
        const matchOvr = p.computedOvr >= minOvr;

        let matchPos = true;
        if (posFilter) {
          const apts = Array.isArray(p.aptitude) ? p.aptitude : [];
          if (posFilter === "GL" || posFilter === "GOL")
            matchPos = apts.some((pos) => pos === "GL" || pos === "GOL");
          else if (posFilter === "ZE")
            matchPos = apts.some((pos) => ["ZE", "ZD", "LE", "LD"].includes(pos));
          else if (posFilter === "VOL")
            matchPos = apts.some((pos) => ["VOL", "MC", "MEI", "ME", "MD"].includes(pos));
          else if (posFilter === "CA")
            matchPos = apts.some((pos) => ["CA", "SA", "PE", "PD"].includes(pos));
        }

        return matchName && matchOvr && matchPos;
      });

      if (filtered.length === 0) {
        resultsList.innerHTML = oppSquad.length === 0
          ? isFreeList
            ? renderEmptyState("user-x", "Nenhum jogador sem clube no momento.", "Jogadores liberados por fim de contrato aparecem aqui por 6 meses.")
            : renderEmptyState("user-x", "Nenhum jogador disponível neste clube.", "Você já contratou todos ou o elenco não foi carregado. Tente outro clube.")
          : renderEmptyState("filter-x", "Nenhum jogador corresponde aos filtros.", "Afrouxe o OVR mínimo, a posição ou o nome buscado.");
        if (window.lucide) window.lucide.createIcons();
        return;
      }

      filtered
        .sort((a, b) => b.computedOvr - a.computedOvr)
        .forEach((p) => {
          const ovr = p.computedOvr;
          const ovrColor = getRatingColor(ovr);
          const marketValue = p.computedMarketValue;
          p.marketValue = marketValue;

          const card = document.createElement("div");
          card.dataset.playerKey = `${file}#${p.id}`;
          card.className = "pc-market-card";

          const safeName = escapeHtml(p.name);
          const safePos = p.aptitude?.[0] || "?";
          const safeFoot = escapeHtml(p.foot || "?");

          card.innerHTML = `
          <div style="display: flex; align-items: center; gap: 14px; min-width: 0;">
            ${renderOvrBadge(ovr, 1, "pc-ovr-lg")}
            <div style="min-width: 0;">
              <div style="font-weight: bold; color: #fff; font-size: 1.05rem; display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                ${renderPosPill(safePos)}
                ${getFlag(p.nationality)}
                <span>${safeName}</span>
                ${getFormHTML(p.form)}
              </div>
              <div style="font-size: 0.82rem; color: #777; margin-top: 5px; display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                ${
                  p.faId
                    ? `<span style="display: inline-flex; align-items: center; gap: 6px; color: #bbb;"><i data-lucide="user-round-x" style="width:16px;height:16px;"></i> <b>Sem clube</b>${p.fromClub ? ` (ex-${escapeHtml(p.fromClub)})` : ""}</span>`
                    : `<span style="display: inline-flex; align-items: center; gap: 6px; color: #bbb;">${getTeamLogoHTML(clubName, leagueSelect.value, 18)} <b>${escapeHtml(clubName)}</b></span>`
                }
                <span>Idade: <b style="color:#aaa;">${parseInt(p.age, 10) || 25}</b></span>
                <span>Pé: <b style="color:#aaa;">${safeFoot}</b></span>
                <span style="color:var(--accent); font-weight:bold;">${formatMoney(marketValue)}</span>
              </div>
              ${renderSpecificSkillPills(p, { limit: 4, showArchetype: true, showWeakFoot: true })}
            </div>
          </div>
          <div style="display: flex; align-items: center; gap: 8px; flex-shrink: 0;">
            <button type="button" class="toggle-skills-btn btn-secondary" style="width: auto; padding: 9px 12px; border-radius: 8px; font-weight: 700; font-size: 0.72rem;">Ver habilidades</button>
            <button class="buy-btn btn-primary" style="width: auto; padding: 10px 20px; border-radius: 8px; font-weight: bold;">${p.faId ? "CONTRATAR SEM TAXA" : "CONTRATAR"}</button>
          </div>
          <div class="pc-market-card-expanded" style="display: none;"></div>
        `;

          const toggleSkillsBtn = card.querySelector(".toggle-skills-btn");
          const expandedPanel = card.querySelector(".pc-market-card-expanded");
          if (toggleSkillsBtn && expandedPanel) {
            toggleSkillsBtn.onclick = () => {
              const opening = expandedPanel.style.display === "none";
              if (opening && !expandedPanel.innerHTML) {
                expandedPanel.innerHTML = renderDetailedSkillsGrid(p);
              }
              expandedPanel.style.display = opening ? "block" : "none";
              toggleSkillsBtn.textContent = opening ? "Ocultar habilidades" : "Ver habilidades";
            };
          }

          const buyBtn = card.querySelector(".buy-btn");
          if (buyBtn) {
            buyBtn.onclick = async () => {
              if (p.faId) {
                // Agente livre: assina a qualquer momento, sem taxa.
                const { signFreeAgent } = await import("../player/playerEditor.js");
                if (await signFreeAgent(p.faId)) card.remove();
                return;
              }
              const coach = (await Storage.getCoachInfo()) || {};
              const calType = coach.calendarType || "eu";
              const banNotice = getTransferBanNotice(coach);
              if (banNotice) {
                showCustomModal(banNotice, "alert", "btn-danger");
                return;
              }

              if (!isTransferWindowOpen(coach.currentDate, calType)) {
                showCustomModal(
                  `<strong>Janela de Transferências Fechada!</strong><br><br>As negociações só são permitidas em ${getTransferWindowMonthsLabel(calType)}.`,
                  "alert",
                  "btn-danger",
                );
                return;
              }

              import("../ui/render.js").then((m) => {
                m.renderNegotiation(p.id, null, true, p);
              });
            };
          }

          resultsList.appendChild(card);
        });
      loadBadgesLazy();
      if (isFreeList && window.lucide) window.lucide.createIcons();
    } catch (e) {
      resultsList.innerHTML =
        "<div style='text-align:center; color:#ff4444; padding:20px;'>Erro ao carregar jogadores deste clube.</div>";
    } finally {
      searchBtn.disabled = !teamSelect.value;
      searchBtn.innerText = "INICIAR BUSCA";
    }
  };
}

export function removeSignedPlayerFromResults(clubFile, playerId) {
  const resultsList = document.getElementById("transferResultsList");
  if (!resultsList || !clubFile) return;
  const targetKey = `${clubFile}#${playerId}`;
  const card = [...resultsList.children].find(
    (el) => el.dataset?.playerKey === targetKey,
  );
  if (card) card.remove();
}

export async function renderMyTransferMarketHub() {
  const list = document.getElementById("myTransferListedPlayers");
  if (!list) return;

  const listedPlayers = squad.filter(
    (p) => p && p.transferStatus && p.transferStatus !== "none",
  );

  if (listedPlayers.length === 0) {
    list.innerHTML = renderEmptyState("tag", "Nenhum atleta do seu elenco está listado para venda.", "No perfil do jogador, mude o status de mercado para colocá-lo à venda.");
  } else {
    list.innerHTML = "";
    listedPlayers.forEach((p) => {
      const card = document.createElement("div");
      card.className = "pc-market-card";

      const statusLabel =
        p.transferStatus === "transfer" ? "À VENDA" : "EMPRÉSTIMO";
      const statusColor =
        p.transferStatus === "transfer" ? "var(--accent)" : "#00aaff";
      const ovr = parseFloat(p.ovr ?? p.rating) || 75;

      card.innerHTML = `
                <div style="display: flex; align-items: center; gap: 12px;">
                    ${renderOvrBadge(ovr, 1, "pc-ovr-lg")}
                    <div>
                        <div style="color: #fff; font-weight: bold; font-size: 0.92rem; display: flex; align-items: center; gap: 6px;">${renderPosPill(p.aptitude?.[0] || "?")} ${escapeHtml(p.name)}</div>
                        <div style="font-size: 0.65rem; color: ${statusColor}; font-weight: 800; text-transform: uppercase; margin-top: 3px;">${statusLabel}</div>
                    </div>
                </div>
                <div style="text-align: right;">
                    <div style="color: #fff; font-weight: 800; font-size: 0.85rem;">${formatMoney(getPlayerMarketValue(p))}</div>
                    <button class="delist-btn btn-secondary" style="font-size: 0.6rem; padding: 4px 8px; margin-top: 5px; width: auto;" data-id="${p.id}">REMOVER DA LISTA</button>
                </div>
            `;
      list.appendChild(card);
    });

    list.querySelectorAll(".delist-btn").forEach((btn) => {
      btn.onclick = () => {
        const id = parseInt(btn.dataset.id, 10);
        const player = squad.find((x) => x && x.id === id);
        if (player) {
          player.transferStatus = "none";
          saveToLocal();
          renderApp();
          renderMyTransferMarketHub();
        }
      };
    });
  }

  const info = await Storage.getCoachInfo();
  if (info) {
    const { renderProposals } = await import("../ui/render.js");
    await renderProposals(info, "marketProposalsList", null, null);
  }

  if (window.lucide) window.lucide.createIcons();
}
