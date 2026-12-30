import { Storage } from "../core/appStorage.js";
import { backButtonHtml } from "../ui/backNav.js";
import { squad } from "../core/appCore.js";
import { getMajorTournamentForYear } from "../core/fifaCalendar.js";
import { fifaEventOf } from "./fifaWindow.js";
import {
  CONFEDERATIONS,
  getNationByCode,
  nationWithPreposition,
  getNationsByConfed,
  resolveNation,
} from "./nationsData.js";
import { buildNationalSquad23, detectClubCallUps } from "./nationalSquads.js";
import {
  getOrInitInternationalData,
  generateNationalJobOffers,
  acceptNationalTeamJob,
  resignNationalTeamJob,
  saveUserCallUps,
} from "./internationalEngine.js";
import {
  renderPosPill,
  renderOvrBadge,
  sortByDisplayPosition,
  renderSpecificSkillPills,
} from "../ui/cardComponents.js";
import { getTacticalPositions } from "../simulation/simTactics.js";
import { escapeHtml, formatPitchShortName, parseGameDate, isGoalkeeper } from "../core/appUtils.js";
import { nationalLineup } from "./nationalMatch.js";

function flagImg(iso, size = 18) {
  const safe = encodeURIComponent(String(iso || "un").toLowerCase());
  return `<img src="https://flagcdn.com/w40/${safe}.png" alt="" style="width:${size}px;height:${Math.round(size * 0.7)}px;object-fit:cover;border-radius:2px;vertical-align:middle;" onerror="this.style.display='none'">`;
}

export { formatPitchShortName };

export async function renderInternationalHub(
  activeTab = "overview",
  selectedConfed = "ALL",
  selectedNationCode = "BRA",
) {
  const container = document.getElementById("internationalView");
  if (!container) return;

  const coachInfo = (await Storage.getCoachInfo()) || {};
  const intlData = await getOrInitInternationalData();
  const isFemale = coachInfo.gender === "female";
  const userNat = resolveNation(coachInfo.nationalTeam);
  const effectiveNationCode =
    getNationByCode(selectedNationCode)?.code || userNat?.code || "BRA";

  const fifaEvent = fifaEventOf(coachInfo, coachInfo.calendarType || "europe");
  const year = coachInfo.currentDate
    ? parseGameDate(coachInfo.currentDate).getFullYear()
    : 2026;
  const yearTourney = getMajorTournamentForYear(year);

  const tabs = [
    { key: "overview", label: "Painel & Ranking" },
    { key: "tournaments", label: "Torneios & Confederações" },
    { key: "squads", label: "Seleções (Titulares)" },
    {
      key: "career",
      label: userNat ? `Minha Seleção (${userNat.code})` : "Carreira de Seleção",
    },
  ];

  const confedPills = [
    { key: "ALL", label: "Global", color: "var(--accent)" },
    ...Object.values(CONFEDERATIONS).map((c) => ({
      key: c.id,
      label: c.id,
      color: c.color,
    })),
  ];

  let bodyHtml = "";
  let callUpPool = null;

  if (activeTab === "overview") {
    const callUps = await detectClubCallUps(
      squad,
      intlData,
      isFemale,
      coachInfo.nationalTeam,
    );
    const rankedList = (intlData.rankings || [])
      .filter((r) => selectedConfed === "ALL" || r.confed === selectedConfed)
      .slice(0, 25);

    bodyHtml = `
      <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap:16px;">
        <div style="background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:18px;">
          <h3 style="margin:0 0 12px 0; font-size:0.95rem; color:var(--accent); text-transform:uppercase;">
            Convocados do Clube (${callUps.length})
          </h3>
          <p style="font-size:0.78rem; color:#777; margin:0 0 12px 0;">
            ${fifaEvent ? `Janela Ativa: <strong style="color:#fff;">${escapeHtml(fifaEvent.name)}</strong>` : `Torneio do Ano (${year}): <strong style="color:#fff;">${escapeHtml(yearTourney.name)}</strong>`}
          </p>
          <div style="display:flex; flex-direction:column; gap:8px; max-height:360px; overflow-y:auto;">
            ${
              callUps.length > 0
                ? sortByDisplayPosition(callUps, (c) => c.slotPos)
                    .map(
                      (c) => `
                  <div style="display:flex; justify-content:space-between; align-items:center; background:var(--surface); border:1px solid var(--border); border-radius:8px; padding:9px 12px;">
                    <div style="display:flex; align-items:center; gap:10px; min-width:0;">
                      ${flagImg(c.nation.iso, 22)}
                      <div style="min-width:0;">
                        <div style="font-weight:800; color:#fff; font-size:0.85rem; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(c.player.name)}</div>
                        <div style="font-size:0.7rem; color:#888;">${escapeHtml(c.nation.name)} (${c.nation.confed}) • ${c.isStarter ? '<span style="color:var(--accent);">Titular</span>' : "Banco"}</div>
                      </div>
                    </div>
                    <div style="display:flex; align-items:center; gap:6px;">
                      ${renderPosPill(c.slotPos)}
                      ${renderOvrBadge(c.player.ovr ?? c.player.rating ?? 75, 0)}
                    </div>
                  </div>
                `,
                    )
                    .join("")
                : `<div style="color: #8a8a8a; font-size:0.85rem; padding:24px; text-align:center;">Nenhum atleta do clube está convocado no momento.</div>`
            }
          </div>
        </div>

        <div style="background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:18px;">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:12px;">
            <h3 style="margin:0; font-size:0.95rem; color:#38bdf8; text-transform:uppercase;">Ranking Mundial FIFA</h3>
            <div style="display:flex; gap:4px; flex-wrap:wrap;">
              ${confedPills
                .map(
                  (cp) =>
                    `<button type="button" class="intl-confed-btn" data-confed="${cp.key}" style="padding:3px 8px; font-size:0.7rem; font-weight:800; border-radius:4px; cursor:pointer; border:1px solid ${selectedConfed === cp.key ? cp.color : "var(--border-strong)"}; background:${selectedConfed === cp.key ? "rgba(56,189,248,0.14)" : "var(--surface-2)"}; color:${selectedConfed === cp.key ? cp.color : "#777"};">${cp.label}</button>`,
                )
                .join("")}
            </div>
          </div>
          <div style="max-height:360px; overflow-y:auto;">
            <table class="roster-table" style="width:100%; font-size:0.82rem;">
              <thead>
                <tr>
                  <th>#</th>
                  <th style="text-align:left;">Seleção</th>
                  <th>Confed.</th>
                  <th>OVR</th>
                  <th>Pts</th>
                </tr>
              </thead>
              <tbody>
                ${rankedList
                  .map(
                    (r, i) => `
                  <tr class="intl-nation-row" data-code="${r.code}" style="cursor:pointer;">
                    <td style="font-weight:900; color:${i < 3 ? "var(--warning)" : "#888"};">${i + 1}º</td>
                    <td style="text-align:left; font-weight:bold; color:#fff; display:flex; align-items:center; gap:8px;">${flagImg(r.iso, 18)} ${escapeHtml(r.name)}</td>
                    <td style="color:${CONFEDERATIONS[r.confed]?.color || "#aaa"}; font-weight:800; font-size:0.72rem;">${r.confed}</td>
                    <td>${r.rating}</td>
                    <td style="font-weight:900; color:var(--accent);">${r.points}</td>
                  </tr>
                `,
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  } else if (activeTab === "tournaments") {
    const history = [...(intlData.history || [])].reverse();
    const recent = [...(intlData.recentResults || [])]
      .filter((m) => selectedConfed === "ALL" || m.confed === selectedConfed || (selectedConfed === "WORLD" && m.confed === "WORLD"))
      .slice(-20)
      .reverse();

    bodyHtml = `
      <div style="display:flex; flex-direction:column; gap:16px;">
        <div style="background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:16px 20px;">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
            <div>
              <div style="font-size:0.7rem; color:#888; font-weight:800; text-transform:uppercase;">Ciclo de 4 Anos • Temporada ${year}</div>
              <div style="font-size:1.15rem; font-weight:900; color:var(--warning); margin-top:3px;">${escapeHtml(yearTourney.name)}</div>
              <div style="font-size:0.8rem; color:#aaa; margin-top:4px;">${escapeHtml(yearTourney.desc)}</div>
            </div>
            <div style="display:flex; gap:5px; flex-wrap:wrap;">
              ${confedPills
                .map(
                  (cp) =>
                    `<button type="button" class="intl-confed-btn" data-confed="${cp.key}" style="padding:5px 10px; font-size:0.7rem; font-weight:800; border-radius:999px; cursor:pointer; border:1px solid ${selectedConfed === cp.key ? cp.color : "var(--border-strong)"}; background:${selectedConfed === cp.key ? "rgba(56,189,248,0.14)" : "var(--surface-2)"}; color:${selectedConfed === cp.key ? cp.color : "#888"};">${cp.label}</button>`,
                )
                .join("")}
            </div>
          </div>
        </div>

        <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap:16px;">
          <div style="background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:16px;">
            <h3 style="margin:0 0 12px 0; font-size:0.9rem; color:var(--warning); text-transform:uppercase;">Campeões Internacionais</h3>
            <div style="display:flex; flex-direction:column; gap:8px; max-height:320px; overflow-y:auto;">
              ${
                history.length > 0
                  ? history
                      .map((h) => {
                        const nat = getNationByCode(h.championCode);
                        return `<div style="background:var(--surface); border:1px solid #282828; border-radius:8px; padding:10px 12px; display:flex; justify-content:space-between; align-items:center;">
                          <div>
                            <div style="font-size:0.72rem; color:${CONFEDERATIONS[h.confed]?.color || "var(--warning)"}; font-weight:800;">${escapeHtml(h.title || h.confed)} • ${h.year}</div>
                            <div style="font-weight:900; color:#fff; margin-top:3px; display:flex; align-items:center; gap:6px;">${nat ? flagImg(nat.iso, 18) : ""} <svg class="ui-svg-icon" viewBox="0 0 24 24" width="15" height="15" style="color:var(--warning);" aria-hidden="true"><path d="M8 4h8v5a4 4 0 0 1-8 0V4zM8 6H5v2a3 3 0 0 0 3 3M16 6h3v2a3 3 0 0 1-3 3M12 13v4M9 20h6M10 17h4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg> ${escapeHtml(h.championName)}</div>
                          </div>
                          <div style="font-size:0.72rem; color:#777;">Vice: ${escapeHtml(h.runnerUpName || "-")}</div>
                        </div>`;
                      })
                      .join("")
                  : `<div style="color: #8a8a8a; font-size:0.82rem; padding:24px; text-align:center;">Nenhum torneio concluído ainda. Avance até a próxima janela internacional!</div>`
              }
            </div>
          </div>

          <div style="background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:16px;">
            <h3 style="margin:0 0 12px 0; font-size:0.9rem; color:var(--accent); text-transform:uppercase;">Últimos Resultados Oficiais</h3>
            <div style="display:flex; flex-direction:column; gap:7px; max-height:320px; overflow-y:auto;">
              ${
                recent.length > 0
                  ? recent
                      .map((m) => {
                        const hn = getNationByCode(m.homeCode);
                        const an = getNationByCode(m.awayCode);
                        return `<div style="background:var(--surface); border:1px solid var(--border); border-radius:8px; padding:8px 12px; display:flex; justify-content:space-between; align-items:center; gap:8px;">
                          <span style="flex:1; text-align:right; color:#fff; font-weight:700; font-size:0.82rem;">${escapeHtml(m.homeName)} ${hn ? flagImg(hn.iso, 16) : ""}</span>
                          <span style="background:var(--surface-2); border:1px solid var(--border); color:var(--accent); padding:2px 10px; border-radius:6px; font-weight:900; font-size:0.85rem;">${m.homeScore} x ${m.awayScore}</span>
                          <span style="flex:1; text-align:left; color:#fff; font-weight:700; font-size:0.82rem;">${an ? flagImg(an.iso, 16) : ""} ${escapeHtml(m.awayName)}</span>
                        </div>`;
                      })
                      .join("")
                  : `<div style="color: #8a8a8a; font-size:0.82rem; padding:24px; text-align:center;">Nenhum confronto internacional simulado ainda nesta carreira.</div>`
              }
            </div>
          </div>
        </div>
      </div>
    `;
  } else if (activeTab === "squads") {
    const confedNations = getNationsByConfed(selectedConfed);
    const viewCode = confedNations.some((n) => n.code === effectiveNationCode)
      ? effectiveNationCode
      : confedNations[0]?.code || "BRA";
    const viewFormation =
      userNat && viewCode === userNat.code ? intlData.userFormation || "4-3-3" : "4-3-3";
    const customKeys =
      userNat && viewCode === userNat.code ? intlData.userCallUps?.[viewCode] || null : null;
    const natSquad = await buildNationalSquad23(
      viewCode,
      squad,
      customKeys,
      isFemale,
      viewFormation,
    );
    // A sua seleção mostra os 11 e as posições salvas no Banco; as outras, a escalação automática.
    const lineup = userNat && viewCode === userNat.code ? nationalLineup(natSquad, intlData, viewCode, viewFormation) : natSquad;
    const pitchSlots = getTacticalPositions(viewFormation, lineup.formations);

    const pitchNodesHtml = lineup.starters
      .map((p, idx) => {
        const slot = pitchSlots[idx] || { x: 50, y: 50, pos: "MC" };
        const xPct = (11 + ((Math.max(12, Math.min(88, slot.y)) - 12) / 76) * 78).toFixed(2);
        const yPct = (93 - ((Math.max(5, Math.min(92, slot.x)) - 5) / 87) * 85).toFixed(2);
        const shortName = formatPitchShortName(p.name);
        return `
          <div title="${escapeHtml(p.name)}" style="position:absolute; left:${xPct}%; top:${yPct}%; transform:translate(-50%,-50%); background:rgba(10,10,10,0.88); border:1px solid ${p.isClubPlayer ? "#38bdf8" : "rgba(0,255,136,0.45)"}; border-radius:7px; padding:3px 5px; width:clamp(58px, 17%, 78px); text-align:center; box-shadow:0 4px 10px rgba(0,0,0,0.6);">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:2px;">
              ${renderPosPill(slot.pos)}
              ${renderOvrBadge(p.ovr ?? p.rating ?? 75, 0)}
            </div>
            <div style="color:#fff; font-size:0.7rem; font-weight:800; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; margin-top:2px;">${escapeHtml(shortName)}</div>
          </div>
        `;
      })
      .join("");
    const starterKeys = new Set(
      (lineup.starters || []).map((s) => s.poolKey || s.id || s.name),
    );

    bodyHtml = `
      <div style="display:flex; flex-direction:column; gap:14px;">
        <div style="background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:14px 18px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
          <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
            <span style="font-size:0.75rem; color:#888; font-weight:800; text-transform:uppercase;">Confederação:</span>
            ${confedPills
              .map(
                (cp) =>
                  `<button type="button" class="intl-confed-btn" data-confed="${cp.key}" style="padding:4px 9px; font-size:0.7rem; font-weight:800; border-radius:4px; cursor:pointer; border:1px solid ${selectedConfed === cp.key ? cp.color : "var(--border-strong)"}; background:${selectedConfed === cp.key ? "rgba(56,189,248,0.14)" : "var(--surface-2)"}; color:${selectedConfed === cp.key ? cp.color : "#888"};">${cp.label}</button>`,
              )
              .join("")}
          </div>
          <div style="display:flex; align-items:center; gap:10px;">
            <select id="intlNationSelect" style="padding:8px 12px; background:var(--surface-2); border:1px solid var(--border); color:#fff; border-radius:6px; font-weight:bold; margin:0; width:auto;">
              ${confedNations
                .map(
                  (n) =>
                    `<option value="${n.code}" ${n.code === viewCode ? "selected" : ""}>${escapeHtml(n.name)} (${n.confed})</option>`,
                )
                .join("")}
            </select>
            <div style="font-size:0.85rem; color:var(--accent); font-weight:900;">OVR Médio: ${lineup.avgOvr}</div>
          </div>
        </div>

        <div style="display:grid; grid-template-columns: minmax(300px, 420px) 1fr; gap:16px;">
          <div style="background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:14px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
              <strong style="color:#fff; display:flex; align-items:center; gap:8px;">${flagImg(natSquad.nation.iso, 22)} ${escapeHtml(natSquad.nation.name)} — 11 Titulares</strong>
              <span style="font-size:0.72rem; color:#888; font-weight:800;">${viewFormation}</span>
            </div>
            <div style="position:relative; height:430px; background:#013220; border:2px solid rgba(255,255,255,0.15); border-radius:10px; overflow:hidden; background-image:repeating-linear-gradient(to bottom, rgba(255,255,255,0.025) 0 10%, transparent 10% 20%);">
              <div style="position:absolute; top:50%; left:0; width:100%; height:1px; background:rgba(255,255,255,0.2);"></div>
              <div style="position:absolute; top:50%; left:50%; width:64px; height:64px; border:1px solid rgba(255,255,255,0.2); border-radius:50%; transform:translate(-50%,-50%);"></div>
              ${pitchNodesHtml}
            </div>
          </div>

          <div style="background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:16px; display:flex; flex-direction:column;">
            <h3 style="margin:0 0 10px 0; font-size:0.9rem; color:#fff; text-transform:uppercase;">Convocados (${natSquad.squad23.length}) • Reservas e Clube Real</h3>
            <div style="flex:1; max-height:430px; overflow-y:auto;">
              <table class="roster-table" style="width:100%; font-size:0.8rem;">
                <thead>
                  <tr>
                    <th>Pos</th>
                    <th style="text-align:left;">Jogador</th>
                    <th style="text-align:left;">Clube</th>
                    <th style="text-align:left;">Perfil &amp; Habilidades</th>
                    <th>Idade</th>
                    <th>OVR</th>
                  </tr>
                </thead>
                <tbody>
                  ${sortByDisplayPosition(natSquad.squad23, (p) => p.aptitude?.[0])
                    .map((p) => {
                      const isStarter = starterKeys.has(p.poolKey || p.id || p.name);
                      const starterBadge = isStarter
                        ? '<span style="color:var(--accent);font-size:0.7rem;font-weight:900;">TIT</span>'
                        : '<span style="color:#666;font-size:0.7rem;">RES</span>';
                      return `<tr>
                        <td>${renderPosPill(p.aptitude?.[0] || "?")}</td>
                        <td style="text-align:left; font-weight:700; color:${p.isClubPlayer ? "#38bdf8" : "#fff"};">${escapeHtml(p.name)} ${starterBadge}</td>
                        <td style="text-align:left; color:#888;">${escapeHtml(p.clubName || (p.isClubPlayer ? coachInfo.teamName || "Seu Clube" : "-"))}</td>
                        <td style="text-align:left; min-width:185px;">${renderSpecificSkillPills(p, { limit: 3, showArchetype: true, showWeakFoot: true, compact: true })}</td>
                        <td>${p.age || 25}</td>
                        <td>${renderOvrBadge(p.ovr ?? p.rating ?? 75, 0)}</td>
                      </tr>`;
                    })
                    .join("")}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    `;
  } else if (activeTab === "career") {
    if (!userNat) {
      if (!Array.isArray(intlData.jobOffers) || intlData.jobOffers.length === 0) {
        intlData.jobOffers = generateNationalJobOffers(coachInfo, squad, intlData);
        await Storage.saveInternationalData(intlData);
      }
      bodyHtml = `
        <div style="background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:22px;">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:16px;">
            <div>
              <h3 style="margin:0; font-size:1.15rem; color:#fff;">Propostas de Federações Nacionais</h3>
              <p style="margin:4px 0 0 0; font-size:0.82rem; color:#888;">Assuma o comando de uma seleção em paralelo ao seu clube, convoque os 23 atletas e dispute Datas FIFA e Copas.</p>
            </div>
            <button id="intlRefreshOffersBtn" class="btn-secondary" style="width:auto; margin:0; padding:8px 14px;">Atualizar Convites</button>
          </div>
          <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap:14px;">
            ${intlData.jobOffers
              .map((o) => {
                const conf = CONFEDERATIONS[o.confed];
                return `
                  <div style="background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:16px; display:flex; flex-direction:column; gap:10px;">
                    <div style="display:flex; align-items:center; gap:10px;">
                      ${flagImg(o.iso, 28)}
                      <div>
                        <div style="font-weight:900; color:#fff; font-size:1rem;">${escapeHtml(o.name)}</div>
                        <div style="font-size:0.7rem; color:${conf?.color || "#aaa"}; font-weight:800;">${conf?.shortName || o.confed} • Rank #${o.fifaRank}</div>
                      </div>
                    </div>
                    <div style="font-size:0.78rem; color:#999;">Força base da seleção: <strong style="color:var(--accent);">${o.baseRating}</strong></div>
                    <button type="button" class="intl-accept-job btn-primary" data-code="${o.code}" style="margin:0; width:100%; padding:9px;">Assumir Seleção</button>
                  </div>
                `;
              })
              .join("")}
          </div>
        </div>
      `;
    } else {
      const form = intlData.userFormation || "4-3-3";
      const customKeys = new Set(intlData.userCallUps?.[userNat.code] || []);
      const natSquad = await buildNationalSquad23(
        userNat.code,
        squad,
        customKeys.size > 0 ? [...customKeys] : null,
        isFemale,
        form,
      );
      const selectedKeys = new Set(natSquad.squad23.map((p) => p.poolKey));
      const formOpts = ["4-3-3", "4-2-3-1", "4-4-2", "3-5-2", "4-1-4-1", "5-3-2", "3-4-3"];
      // Formação salva no Banco pode não estar nesta lista.
      if (!formOpts.includes(form)) formOpts.unshift(form);

      callUpPool = natSquad.pool;
      bodyHtml = `
        <div style="display:flex; flex-direction:column; gap:14px;">
          <div style="background:var(--surface); border:1px solid rgba(56,189,248,0.3); border-radius:12px; padding:16px 20px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
            <div style="display:flex; align-items:center; gap:12px;">
              ${flagImg(userNat.iso, 32)}
              <div>
                <div style="font-size:1.15rem; font-weight:900; color:var(--text);">Técnico ${escapeHtml(nationWithPreposition(userNat.name))}</div>
                <div style="font-size:0.78rem; color:#38bdf8; font-weight:700;">${CONFEDERATIONS[userNat.confed]?.name || userNat.confed} • OVR Titular: ${nationalLineup(natSquad, intlData, userNat.code, form).avgOvr}</div>
              </div>
            </div>
            <div style="display:flex; align-items:center; gap:10px;">
              <select id="intlFormationSelect" style="padding:8px 12px; background:var(--surface-2); border:1px solid var(--border); color:#fff; border-radius:6px; margin:0; width:auto;">
                ${formOpts.map((f) => `<option value="${f}" ${f === form ? "selected" : ""}>${f}</option>`).join("")}
              </select>
              <button id="intlResignBtn" class="btn-danger" style="width:auto; margin:0; padding:8px 14px;">Deixar Seleção</button>
            </div>
          </div>

          <div style="background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:16px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; flex-wrap:wrap; gap:8px;">
              <div>
                <strong id="intlCallUpTitle" style="color:var(--text);">Convocação Oficial (${selectedKeys.size}/23 selecionados)</strong>
                <div style="font-size:0.75rem; color:#777;">Clique para convocar ou dispensar atletas do pool nacional (jogadores do seu clube em azul).</div>
              </div>
              <button id="intlSaveCallUpBtn" class="btn-primary" style="width:auto; margin:0; padding:8px 18px;">Salvar Convocação</button>
            </div>
            <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap; margin-bottom:10px;">
              <div id="intlPoolPosFilters" style="display:flex; gap:4px;">
                ${[["", "Todos"], ["GOL", "GOL"], ["DEF", "DEF"], ["MEI", "MEI"], ["ATA", "ATA"]]
                  .map(([v, l]) => `<button type="button" class="filter-btn${v === "" ? " active" : ""}" data-pos="${v}" style="width:auto; margin:0; padding:6px 10px; border:1px solid var(--border); background:var(--surface-2); color:var(--text-muted); border-radius:6px; font-weight:800; font-size:0.75rem; cursor:pointer;">${l}</button>`)
                  .join("")}
              </div>
              <input id="intlPoolSearch" type="search" placeholder="Buscar pelo nome" autocomplete="off" style="flex:1; min-width:160px; margin:0; padding:7px 10px; background:var(--surface-2); border:1px solid var(--border); color:var(--text); border-radius:6px;">
              <span id="intlPoolCount" style="font-size:0.75rem; color:var(--text-muted);">${natSquad.pool.length} atletas</span>
            </div>
            <div id="intlCallUpPool" style="max-height:400px; overflow-y:auto; display:grid; grid-template-columns: repeat(auto-fill, minmax(270px, 1fr)); gap:8px;"></div>
            </div>
          </div>
        </div>
      `;
    }
  }

  container.innerHTML = `
    <div style="max-width:1160px; margin:0 auto; padding:20px; display:flex; flex-direction:column; gap:16px;">
      <div style="display:flex; justify-content:space-between; align-items:center; background:var(--surface); padding:16px 24px; border-radius:14px; border:1px solid var(--border); flex-wrap:wrap; gap:12px;">
        <div>
          <h1 style="margin:0; font-size:1.75rem; font-weight:900; color:#fff;">Central Internacional &amp; Seleções</h1>
          <p style="margin:4px 0 0 0; font-size:0.82rem; color:#888;">Confederações, ciclo da Copa do Mundo, titulares reais e convocações do clube</p>
        </div>
        ${backButtonHtml("dashboard", { id: "internationalBackBtn", onclick: "window.switchMainView('dashboard')", style: "margin:0; padding:9px 16px;" })}
      </div>

      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        ${tabs
          .map(
            (t) =>
              `<button type="button" class="intl-tab-btn" data-tab="${t.key}" style="padding:9px 16px; border-radius:8px; font-weight:800; font-size:0.8rem; cursor:pointer; border:1px solid ${activeTab === t.key ? "var(--accent)" : "var(--border-strong)"}; background:${activeTab === t.key ? "rgba(0,255,136,0.14)" : "var(--surface-2)"}; color:${activeTab === t.key ? "var(--accent)" : "#aaa"};">${t.label}</button>`,
          )
          .join("")}
      </div>

      ${bodyHtml}
    </div>
  `;
  if (typeof window !== "undefined" && window.lucide) window.lucide.createIcons();

  container.querySelectorAll(".intl-tab-btn").forEach((btn) => {
    btn.onclick = () => renderInternationalHub(btn.dataset.tab, selectedConfed, effectiveNationCode);
  });
  container.querySelectorAll(".intl-confed-btn").forEach((btn) => {
    btn.onclick = () => renderInternationalHub(activeTab, btn.dataset.confed, effectiveNationCode);
  });
  container.querySelectorAll(".intl-nation-row").forEach((row) => {
    row.onclick = () => renderInternationalHub("squads", selectedConfed, row.dataset.code);
  });

  const natSelect = document.getElementById("intlNationSelect");
  if (natSelect) {
    natSelect.onchange = () => renderInternationalHub("squads", selectedConfed, natSelect.value);
  }

  const refreshBtn = document.getElementById("intlRefreshOffersBtn");
  if (refreshBtn) {
    refreshBtn.onclick = async () => {
      // Cada atualização sorteia de novo (contador entra na chave da semente).
      // Relê o save: uma etapa da Data FIFA pode ter sido gravada depois do desenho.
      Object.assign(intlData, await getOrInitInternationalData());
      intlData.offerRefreshCount = (intlData.offerRefreshCount || 0) + 1;
      intlData.jobOffers = generateNationalJobOffers(coachInfo, squad, intlData);
      await Storage.saveInternationalData(intlData);
      renderInternationalHub("career", selectedConfed, effectiveNationCode);
    };
  }

  container.querySelectorAll(".intl-accept-job").forEach((btn) => {
    btn.onclick = async () => {
      await acceptNationalTeamJob(btn.dataset.code, squad);
      renderInternationalHub("career", selectedConfed, btn.dataset.code);
    };
  });

  const resignBtn = document.getElementById("intlResignBtn");
  if (resignBtn) {
    resignBtn.onclick = async () => {
      await resignNationalTeamJob();
      renderInternationalHub("career", selectedConfed, effectiveNationCode);
    };
  }

  const draftKeys = new Set(
    (intlData.userCallUps?.[userNat?.code] && intlData.userCallUps[userNat.code].length > 0
      ? intlData.userCallUps[userNat.code]
      : (userNat ? (await buildNationalSquad23(userNat.code, squad, null, isFemale, intlData.userFormation || "4-3-3")).squad23.map((p) => p.poolKey) : [])),
  );
  // Convocação: o pool inteiro da nacionalidade, por OVR, com filtro de posição e busca.
  // Só as linhas que passam no filtro vão para o DOM.
  const poolGrid = document.getElementById("intlCallUpPool");
  if (poolGrid && callUpPool) {
    const POS_GROUP = {
      GOL: ["GOL", "GL"],
      DEF: ["LD", "ZD", "ZAG", "ZE", "LE"],
      MEI: ["VOL", "MC", "MD", "ME", "MEI"],
      ATA: ["PD", "PE", "SA", "CA"],
    };
    const byOvr = [...callUpPool].sort(
      (a, b) => (Number(b.ovr ?? b.rating) || 0) - (Number(a.ovr ?? a.rating) || 0),
    );
    const norm = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    let posGroup = "";
    let term = "";
    const rowHtml = (p) => {
      const picked = draftKeys.has(p.poolKey);
      return `<button type="button" class="intl-pool-toggle" data-key="${escapeHtml(p.poolKey)}" style="display:flex; flex-direction:column; gap:6px; padding:9px 11px; border-radius:8px; cursor:pointer; text-align:left; border:1px solid ${picked ? "var(--accent)" : "var(--border)"}; background:${picked ? "color-mix(in srgb, var(--accent) 10%, transparent)" : "var(--surface)"};">
        <div style="display:flex; justify-content:space-between; align-items:center; width:100%; gap:8px;">
          <div style="min-width:0;">
            <div style="font-weight:800; font-size:0.8rem; color:${p.isClubPlayer ? "var(--perf-blue)" : "var(--text)"}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${picked ? '<i data-lucide="check" class="btn-inline-icon" aria-hidden="true"></i>' : ""}${escapeHtml(p.name)}</div>
            <div style="font-size:0.7rem; color:var(--text-muted);">${escapeHtml(p.clubName || "Clube")} • ${p.age || 25}A</div>
          </div>
          <div style="display:flex; align-items:center; gap:4px; flex-shrink:0;">
            ${renderPosPill(p.aptitude?.[0] || "?")}
            ${renderOvrBadge(p.ovr ?? p.rating ?? 75, 0)}
          </div>
        </div>
        ${renderSpecificSkillPills(p, { limit: 3, showArchetype: true, showWeakFoot: true, compact: true })}
      </button>`;
    };
    const renderPool = () => {
      const allowed = posGroup ? POS_GROUP[posGroup] : null;
      const q = norm(term.trim());
      const rows = byOvr.filter(
        (p) => (!allowed || allowed.includes(p.aptitude?.[0])) && (!q || norm(p.name).includes(q)),
      );
      poolGrid.innerHTML = rows.length
        ? rows.map(rowHtml).join("")
        : `<div style="grid-column:1/-1; padding:16px; text-align:center; color:var(--text-muted); font-size:0.8rem;">Nenhum atleta com esse filtro.</div>`;
      const count = document.getElementById("intlPoolCount");
      if (count) count.textContent = `${rows.length} de ${byOvr.length} atletas`;
      const title = document.getElementById("intlCallUpTitle");
      if (title) title.textContent = `Convocação Oficial (${draftKeys.size}/23 selecionados)`;
      if (window.lucide?.createIcons) window.lucide.createIcons();
    };
    poolGrid.onclick = (e) => {
      const btn = e.target.closest(".intl-pool-toggle");
      const k = btn?.dataset.key;
      if (!k) return;
      if (draftKeys.has(k)) draftKeys.delete(k);
      else if (draftKeys.size < 23) draftKeys.add(k);
      else return;
      renderPool();
    };
    const posBtns = document.querySelectorAll("#intlPoolPosFilters .filter-btn");
    posBtns.forEach((b) => {
      b.onclick = () => {
        posBtns.forEach((x) => x.classList.toggle("active", x === b));
        posGroup = b.dataset.pos || "";
        renderPool();
      };
    });
    const search = document.getElementById("intlPoolSearch");
    if (search) search.oninput = () => {
      term = search.value;
      renderPool();
    };
    renderPool();
  }

  const saveCallBtn = document.getElementById("intlSaveCallUpBtn");
  if (saveCallBtn && userNat) {
    saveCallBtn.onclick = async () => {
      const formSel = document.getElementById("intlFormationSelect")?.value || "4-3-3";
      await saveUserCallUps(userNat.code, [...draftKeys], formSel);
      renderInternationalHub("career", selectedConfed, userNat.code);
    };
  }
}
