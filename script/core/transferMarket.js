import { squad, saveToLocal, calculateOVR } from "../core/appCore.js";
import { showCustomModal } from "../ui/uiModal.js";
import { getRatingColor, getFlag, getTeamLogoHTML } from "../ui/uiGraphics.js";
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

let teamsListCache = [];

let _marketInitialized = false;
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
  leagueSelect.innerHTML = '<option value="">-- Selecione uma Liga --</option>';
  leagues.forEach((l) => {
    const opt = document.createElement("option");
    opt.value = l;
    opt.innerText = getLeagueDisplayName(l);
    leagueSelect.appendChild(opt);
  });

  leagueSelect.onchange = () => {
    const lg = leagueSelect.value;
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
      const res = await fetch("data/teams/" + file, { cache: "no-store" });
      if (!res.ok) throw new Error("Falha ao carregar time");
      const teamData = await res.json();
      const clubName =
        teamData.matchInfo?.home ||
        teamsListCache.find((t) => t.file === file)?.name ||
        "Clube";
      const coachNow = (await Storage.getCoachInfo()) || {};
      const myFile = await Storage.getCurrentTeamFile();
      if (file === myFile) {
        resultsList.innerHTML =
          "<div style='text-align:center; color:#888; padding:20px;'>Este é o seu próprio clube. Escolha outro time.</div>";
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
        resultsList.innerHTML =
          "<div style='text-align:center; color:#888; padding:20px;'>Nenhum jogador corresponde aos filtros.</div>";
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
          card.style.cssText =
            "background: #151515; border: 1px solid #222; border-radius: 12px; padding: 15px; display: flex; justify-content: space-between; align-items: center; transition: all 0.2s; margin-bottom: 5px;";

          card.onmouseover = () => {
            card.style.borderColor = "var(--accent)";
            card.style.background = "#1a1a1a";
          };
          card.onmouseout = () => {
            card.style.borderColor = "#222";
            card.style.background = "#151515";
          };

          const safeName = escapeHtml(p.name);
          const safePos = escapeHtml(p.aptitude?.[0] || "?");
          const safeFoot = escapeHtml(p.foot || "?");

          card.innerHTML = `
          <div style="display: flex; align-items: center; gap: 15px;">
            <div style="position: relative;">
              <div style="background: ${ovrColor}; color: #000; padding: 10px; border-radius: 10px; font-weight: 900; font-size: 1.3rem; min-width: 50px; text-align: center; box-shadow: 0 4px 10px rgba(0,0,0,0.3);">${(ovr || 0).toFixed(0)}</div>
              <div style="position: absolute; bottom: -5px; right: -5px; background: #000; border-radius: 50%; width: 20px; height: 20px; display: flex; align-items: center; justify-content: center; font-size: 10px; border: 1px solid #333;">${safePos}</div>
            </div>
            <div>
              <div style="font-weight: bold; color: #fff; font-size: 1.15rem; display: flex; align-items: center; gap: 8px;">${getFlag(p.nationality)} ${safeName}</div>
              <div style="font-size: 0.85rem; color: #666; margin-top: 4px; display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                <span style="display: inline-flex; align-items: center; gap: 6px; color: #bbb;">${getTeamLogoHTML(clubName, leagueSelect.value, 18)} <b>${escapeHtml(clubName)}</b></span>
                <span>Idade: <b style="color:#aaa;">${parseInt(p.age, 10) || 25}</b></span>
                <span>Pé: <b style="color:#aaa;">${safeFoot}</b></span>
                <span style="color:var(--accent); font-weight:bold;">${formatMoney(marketValue)}</span>
              </div>
            </div>
          </div>
          <button class="buy-btn btn-primary" style="width: auto; padding: 10px 20px; border-radius: 8px; font-weight: bold;">CONTRATAR</button>
        `;

          const buyBtn = card.querySelector(".buy-btn");
          if (buyBtn) {
            buyBtn.onclick = async () => {
              const coach = (await Storage.getCoachInfo()) || {};
              const calType = coach.calendarType || "eu";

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
    list.innerHTML = `<div style="text-align: center; color: #444; padding: 40px; border: 1px dashed #222; border-radius: 10px;">
            <i data-lucide="info" style="width: 2rem; height: 2rem; margin-bottom: 10px; opacity: 0.2;"></i>
            <p>Nenhum atleta do seu elenco está listado para venda.</p>
            <small>Use a lista de elenco para colocar jogadores no mercado.</small>
        </div>`;
  } else {
    list.innerHTML = "";
    listedPlayers.forEach((p) => {
      const card = document.createElement("div");
      card.style.cssText =
        "background: #1a1a1a; border: 1px solid #333; padding: 15px; border-radius: 10px; display: flex; justify-content: space-between; align-items: center;";

      const statusLabel =
        p.transferStatus === "transfer" ? "À VENDA" : "EMPRÉSTIMO";
      const statusColor =
        p.transferStatus === "transfer" ? "var(--accent)" : "#00aaff";
      const ovr = parseFloat(p.ovr ?? p.rating) || 75;

      card.innerHTML = `
                <div style="display: flex; align-items: center; gap: 12px;">
                    <div style="background: ${getRatingColor(ovr)}; color: #000; width: 35px; height: 35px; border-radius: 6px; display: flex; align-items: center; justify-content: center; font-weight: 900;">${ovr.toFixed(0)}</div>
                    <div>
                        <div style="color: #fff; font-weight: bold; font-size: 0.9rem;">${escapeHtml(p.name)}</div>
                        <div style="font-size: 0.65rem; color: ${statusColor}; font-weight: 800; text-transform: uppercase;">${statusLabel}</div>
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
