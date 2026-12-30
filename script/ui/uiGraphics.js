import { escapeHtml } from "../core/appUtils.js";
import {
  getInstantTeamBadgeUrl,
  getInstantLeagueBadgeUrl,
} from "../core/badgeService.js";
import { getLeagueInfo } from "../core/leagueCatalog.js";
import { formatNationalityPt } from "../core/i18nPtBr.js";

// Faixa do OVR: a única regra de cor de OVR do jogo, em metais (EA FC adaptado):
// 90+ azul, 80-89 ouro, 75-79 prata, abaixo de 75 bronze. A nota de desempenho
// tem escala própria (getNoteBand). Arredonda como formatOvr, para a cor bater com o número.
export function getOvrBand(ovr) {
  const n = Math.round(Number(ovr) || 0);
  if (n >= 90) return "blue";
  if (n >= 80) return "gold";
  if (n >= 75) return "silver";
  return "bronze";
}

// Faixa da nota de desempenho (0 a 10), como no Sofascore: a única regra de cor de nota.
// Usa o valor com uma casa, o mesmo exibido (9,96 aparece 10,0 e é azul).
export function getNoteBand(note) {
  const n = Math.round((Number(note) || 0) * 10) / 10;
  if (n >= 10) return "blue";
  if (n >= 7) return "green";
  if (n >= 6.5) return "yellow";
  if (n >= 6) return "orange";
  return "red";
}

export function getRatingColor(rating) {
  return `var(--ovr-${getOvrBand(rating)})`;
}

/**
 * Escala de cores específica para Nota de Desempenho em partida (0.0 a 10.0),
 * independente da escala de OVR (40 a 99) que mede qualidade do atleta.
 */
export function getMatchNoteColor(note) {
  return `var(--perf-${getNoteBand(note)})`;
}

const UI_ICON_PATHS = {
  ball: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 7.5l3.2 2.4-1.2 3.8h-4L8.8 9.9z" fill="currentColor"/><path d="M12 3v4.5M20.5 9.5l-5.3.4M17.5 19l-3.5-5.3M6.5 19l3.5-5.3M3.5 9.5l5.3.4" stroke="currentColor" stroke-width="1.4"/>',
  "card-yellow": '<rect x="6" y="3" width="12" height="18" rx="2" fill="var(--warning, #f5c518)" stroke="rgba(0,0,0,0.35)" stroke-width="1"/>',
  "card-red": '<rect x="6" y="3" width="12" height="18" rx="2" fill="var(--danger, #e5484d)" stroke="rgba(0,0,0,0.35)" stroke-width="1"/>',
  "card-yellow-red": '<rect x="4" y="5" width="9.5" height="14" rx="1.6" fill="var(--warning, #f5c518)" transform="rotate(-10 9 12)"/><rect x="10.5" y="5" width="9.5" height="14" rx="1.6" fill="var(--danger, #e5484d)" stroke="var(--bg, #0b1220)" stroke-width="1" transform="rotate(8 15 12)"/>',
  whistle: '<circle cx="9.5" cy="13.5" r="5.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M14 10h6.5a1.5 1.5 0 0 1 0 3H15M9.5 8V5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  sub: '<path d="M7 18V6M4 9l3-3 3 3" stroke="var(--accent, #2ee59d)" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M17 6v12M14 15l3 3 3-3" stroke="var(--danger, #e5484d)" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  "goal-post": '<path d="M4 20V6h16v14M4 10h16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  flag: '<path d="M5 21V4M5 4h11l-2.5 4L16 12H5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  "corner-flag": '<path d="M6 21V4M6 4l11 4-11 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  var: '<rect x="3" y="5" width="18" height="13" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 21h8M12 18v3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  flame: '<path d="M12 3c1.5 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.5 1.5-4.5 2.5-5.5.3 1.5 1.2 2.3 2 2.5-.5-2.2 0-4.8.5-7z" fill="currentColor"/>',
  fatigue: '<path d="M13 2L4 14h6l-1 8 9-12h-6l1-8z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>',
  target: '<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  "arrow-out": '<path d="M7 17L17 7M9 7h8v8" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
  hand: '<path d="M7 11V5.5a1.5 1.5 0 0 1 3 0V10h.5V4a1.5 1.5 0 0 1 3 0v6h.5V5a1.5 1.5 0 0 1 3 0v7l1.3-2.2a1.5 1.5 0 0 1 2.6 1.5L17.5 17a5.5 5.5 0 0 1-4.8 3H11a5 5 0 0 1-5-5v-2.5A1.5 1.5 0 0 1 7 11z" fill="currentColor"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  medical: '<path d="M9.5 3h5v6.5H20v5h-5.5V21h-5v-6.5H4v-5h5.5z" fill="var(--danger, #e5484d)"/>',
  alert: '<path d="M12 3L2 20h20L12 3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 9v5M12 17h.01" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  check: '<circle cx="12" cy="12" r="9" fill="none" stroke="var(--accent, #2ee59d)" stroke-width="2"/><path d="M8 12.5l2.7 2.7L16.5 9.5" fill="none" stroke="var(--accent, #2ee59d)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
  x: '<circle cx="12" cy="12" r="9" fill="none" stroke="var(--danger, #e5484d)" stroke-width="2"/><path d="M9 9l6 6M15 9l-6 6" fill="none" stroke="var(--danger, #e5484d)" stroke-width="2.2" stroke-linecap="round"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0V4zM8 6H5v2a3 3 0 0 0 3 3M16 6h3v2a3 3 0 0 1-3 3M12 13v4M9 20h6M10 17h4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
  globe: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" fill="none" stroke="currentColor" stroke-width="1.6"/>',
  bolt: '<path d="M13 2L4 14h6l-1 8 9-12h-6l1-8z" fill="currentColor"/>',
  star: '<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9L12 3z" fill="currentColor"/>',
  "star-outline": '<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9L12 3z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" opacity="0.45"/>',
  clipboard: '<rect x="5" y="4" width="14" height="17" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9 4V2.8h6V4M9 10h6M9 14h6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  clock: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 7v5l3.5 2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  save: '<path d="M5 4h11l3 3v13H5V4zM9 4v5h6V4M8 20v-6h8v6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>',
  gear: '<circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  "trend-up": '<path d="M3 17l6-6 4 4 8-8M15 7h6v6" fill="none" stroke="var(--accent, #2ee59d)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
  "trend-down": '<path d="M3 7l6 6 4-4 8 8M15 17h6v-6" fill="none" stroke="var(--danger, #e5484d)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
  sprout: '<path d="M12 21V11M12 13c-4 0-7-2.5-7-6 3.5 0 7 2 7 6zM12 11c0-4 3-6.5 7-6.5 0 3.5-3 6.5-7 6.5z" fill="none" stroke="var(--accent, #2ee59d)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  pen: '<path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  "flag-checkered": '<path d="M5 21V4M5 4h12v9H5M9 4v9M13 4v9M5 8.5h12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  info: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 11v5M12 8h.01" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  dot: '<circle cx="12" cy="12" r="3" fill="currentColor"/>',
};

/** Ícone SVG inline reutilizável (substitui emojis em todas as telas, sem depender de CDN). */
export function uiIcon(name, size = 14, extraClass = "") {
  const path = UI_ICON_PATHS[name] || UI_ICON_PATHS.dot;
  const cls = extraClass ? `ui-svg-icon ${extraClass}` : "ui-svg-icon";
  return `<svg class="${cls}" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${path}</svg>`;
}

export function getStarsHTML(rating) {
  const filled = rating >= 85 ? 5 : rating >= 78 ? 4 : rating >= 70 ? 3 : rating >= 60 ? 2 : 1;
  return (
    Array(filled).fill(uiIcon("star", 13)).join("") +
    Array(5 - filled).fill(uiIcon("star-outline", 13)).join("")
  );
}

export function getCompetitionLogoHTML(name, size = 24) {
  const info = getLeagueInfo(name);
  const norm = (name || "").toLowerCase();
  let icon = "trophy";
  let color = info.color || "var(--warning)";

  if (norm.includes("premier")) {
    icon = "crown";
  } else if (norm.includes("laliga") || norm.includes("liga")) {
    icon = "award";
  } else if (norm.includes("bundesliga")) {
    icon = "shield";
  } else if (norm.includes("serie a")) {
    icon = "star";
  } else if (norm.includes("ligue 1")) {
    icon = "hexagon";
  } else if (norm.includes("champions") || norm.includes("continental")) {
    icon = "globe";
  } else if (norm.includes("libertadores")) {
    icon = "award";
  } else if (norm.includes("copa") || norm.includes("cup")) {
    icon = "medal";
  }

  const instantUrl = getInstantLeagueBadgeUrl(name);
  const srcAttr = instantUrl ? `src="${escapeHtml(instantUrl)}" data-instant="1"` : "";
  const iconSize = Math.max(12, Math.round(size * 0.58));

  // Fallback visível por padrão: a imagem só aparece quando onload confirmar naturalWidth > 1
  return `
    <div style="display: inline-flex; align-items: center; justify-content: center; width: ${size}px; height: ${size}px; margin-right: 8px; flex-shrink: 0; position: relative;">
      <img class="league-logo-img" data-league="${escapeHtml(name)}" ${srcAttr}
        referrerpolicy="no-referrer"
        style="width: ${size}px; height: ${size}px; object-fit: contain; display: none;" 
        onerror="this.style.display='none';if(this.nextElementSibling)this.nextElementSibling.style.display='flex';if(this.dataset.instant==='1'){this.dataset.instantFailed='1';delete this.dataset.loaded;}"
        onload="if(this.naturalWidth>1){this.style.display='block';if(this.nextElementSibling)this.nextElementSibling.style.display='none';}else{this.style.display='none';if(this.nextElementSibling)this.nextElementSibling.style.display='flex';}">
      <div class="league-logo-fallback" style="width: ${size}px; height: ${size}px; background: ${color}; border-radius: 4px; display: flex; align-items: center; justify-content: center; color: #fff;">
        <i data-lucide="${icon}" style="width: ${iconSize}px; height: ${iconSize}px;"></i>
      </div>
    </div>
  `;
}

export function getFlag(nation) {
  if (!nation || nation === "--") return "";
  if (nation === "INT")
    return `<svg viewBox="0 0 24 24" width="16" height="16" fill="var(--warning)" style="vertical-align: middle; margin-right: 4px;"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 17.93c-3.95-.49-7-3.85-7-7.93 0-.62.08-1.21.21-1.79L9 15v1c0 1.1.9 2 2 2v1.93zm6.9-2.54c-.26-.81-1-1.39-1.9-1.39h-1v-3c0-.55-.45-1-1-1H8v-2h2c.55 0 1-.45 1-1V7h2c1.1 0 2-.9 2-2v-.41c2.93 1.19 5 4.06 5 7.41 0 2.08-.8 3.97-2.1 5.39z"/></svg>`;

  const code = (nation || "").trim().toUpperCase();
  const fifaToIso = {
    BRA: "br", ARG: "ar", GER: "de", ESP: "es", FRA: "fr", ITA: "it",
    ENG: "gb-eng", POR: "pt", NED: "nl", BEL: "be", USA: "us", MEX: "mx",
    COL: "co", URU: "uy", CHI: "cl", PAR: "py", ECU: "ec", PER: "pe",
    VEN: "ve", BOL: "bo", CRO: "hr", SRB: "rs", SUI: "ch", DEN: "dk",
    SWE: "se", NOR: "no", POL: "pl", TUR: "tr", RUS: "ru", UKR: "ua",
    GRE: "gr", AUT: "at", CZE: "cz", HUN: "hu", ROU: "ro", BUL: "bg",
    SVK: "sk", FIN: "fi", IRL: "ie", SCO: "gb-sct", WAL: "gb-wls", NIR: "gb-nir",
    JPN: "jp", KOR: "kr", CHN: "cn", AUS: "au", KSA: "sa", UAE: "ae",
    QAT: "qa", EGY: "eg", MAR: "ma", ALG: "dz", TUN: "tn", SEN: "sn",
    NGA: "ng", GHA: "gh", CIV: "ci", CMR: "cm", RSA: "za",
  };
  const nameToIso = {
    brazil: "br", brasil: "br", argentina: "ar", germany: "de", spain: "es",
    france: "fr", italy: "it", england: "gb-eng", scotland: "gb-sct",
    wales: "gb-wls", "northern ireland": "gb-nir", portugal: "pt",
    holland: "nl", netherlands: "nl", belgium: "be", uruguay: "uy",
    colombia: "co", chile: "cl", paraguay: "py", ecuador: "ec", peru: "pe",
    venezuela: "ve", bolivia: "bo", mexico: "mx", "united states": "us",
    usa: "us", canada: "ca", japan: "jp", "korea republic": "kr",
    "south korea": "kr", china: "cn", "china pr": "cn", australia: "au",
    morocco: "ma", senegal: "sn", nigeria: "ng", egypt: "eg", algeria: "dz",
    tunisia: "tn", ghana: "gh", cameroon: "cm", "ivory coast": "ci",
    "cote d'ivoire": "ci", "côte d'ivoire": "ci", "south africa": "za", croatia: "hr", serbia: "rs",
    switzerland: "ch", austria: "at", poland: "pl", denmark: "dk",
    sweden: "se", norway: "no", turkey: "tr", "turkiye": "tr", "türkiye": "tr", ukraine: "ua",
    "czech republic": "cz", czechia: "cz", ireland: "ie",
    "republic of ireland": "ie", greece: "gr", romania: "ro", hungary: "hu",
    slovakia: "sk", slovenia: "si", "bosnia and herzegovina": "ba",
    albania: "al", georgia: "ge", iceland: "is", finland: "fi",
    "saudi arabia": "sa", russia: "ru", bulgaria: "bg", "costa rica": "cr",
    jamaica: "jm", panama: "pa", mali: "ml", "burkina faso": "bf",
    "dr congo": "cd", "congo dr": "cd", guinea: "gn", angola: "ao", mozambique: "mz",
    "cape verde": "cv", "cape verde islands": "cv", "new zealand": "nz", iran: "ir", qatar: "qa",
    "united arab emirates": "ae", israel: "il", luxembourg: "lu",
    montenegro: "me", "north macedonia": "mk", kosovo: "xk",
    "trinidad and tobago": "tt", "antigua and barbuda": "ag", "dominican republic": "do",
    "equatorial guinea": "gq", "guinea-bissau": "gw", "faroe islands": "fo",
    "el salvador": "sv", honduras: "hn", guatemala: "gt", haiti: "ht", curacao: "cw", "curaçao": "cw",
  };

  let lowerCode =
    fifaToIso[code] ||
    nameToIso[nation.trim().toLowerCase()] ||
    nation.trim().toLowerCase();

  if (lowerCode === "en") lowerCode = "gb-eng";
  if (lowerCode === "wa") lowerCode = "gb-wls";
  if (lowerCode === "sc") lowerCode = "gb-sct";
  if (lowerCode === "ni") lowerCode = "gb-nir";

  // Nome do país (PT-BR) no tooltip: em 16x12px bandeiras parecidas se
  // confundem (ex.: Paraguai lido como Holanda).
  const countryPt = formatNationalityPt(nation);
  return `<img src="https://flagcdn.com/${encodeURIComponent(lowerCode)}.svg" width="16" height="12" style="vertical-align: middle; margin-right: 4px; border-radius: 2px; object-fit: cover;" alt="${escapeHtml(countryPt)}" title="${escapeHtml(countryPt)}">`;
}

export function getFormArrowConfig(form) {
  const val = form !== undefined ? parseInt(form, 10) : 0;
  switch (val) {
    case 2:
      return { class: "form-up", char: "→", text: "Excelente" };
    case 1:
      return { class: "form-good", char: "→", text: "Boa" };
    case 0:
      return { class: "form-normal", char: "→", text: "Normal" };
    case -1:
      return { class: "form-poor", char: "→", text: "Ruim" };
    case -2:
      return { class: "form-down", char: "→", text: "Péssima" };
    default:
      return { class: "form-normal", char: "→", text: "Normal" };
  }
}

export function getFormHTML(form) {
  const conf = getFormArrowConfig(form);
  return `<span class="form-arrow ${conf.class}">${conf.char}</span>`;
}

export function getMatchStatusHTML(status) {
  if (status === "yellow")
    return `<div class="match-status-icon status-yellow" title="Amarelado"></div>`;
  if (status === "red")
    return `<div class="match-status-icon status-red" title="Suspenso"></div>`;
  if (status === "injury")
    return `<div class="match-status-icon status-injury" title="Lesionado">✚</div>`;
  return "";
}

export function getMatchStatusLabel(status) {
  const labels = {
    normal: "Apto para Jogo",
    yellow: "Amarelado (Risco)",
    red: "Suspenso",
    injury: "Lesionado",
  };
  return labels[status] || "Apto para Jogo";
}

export function drawRadar(canvasId, stats1, stats2 = null, isGK = false) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const centerX = canvas.width / 2,
    centerY = canvas.height / 2;
  const radius = canvas.width / 2 - 25;

  const labels = isGK
    ? ["alc", "seg", "esp", "REF", "VEL", "POS"]
    : ["VEL", "FIN", "PAS", "DRI", "DEF", "FÍS"];
  const SIDES = labels.length;

  ctx.strokeStyle = "rgba(255,255,255,0.1)";
  ctx.lineWidth = 1;
  for (let level = 1; level <= 5; level++) {
    ctx.beginPath();
    for (let i = 0; i < SIDES; i++) {
      const angle = (Math.PI * 2 * i) / SIDES - Math.PI / 2;
      const r = radius * (level / 5);
      const x = centerX + Math.cos(angle) * r;
      const y = centerY + Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
  }

  ctx.fillStyle = "#888";
  ctx.font = "bold 10px Outfit, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let i = 0; i < SIDES; i++) {
    const angle = (Math.PI * 2 * i) / SIDES - Math.PI / 2;
    ctx.beginPath();
    ctx.moveTo(centerX, centerY);
    ctx.lineTo(
      centerX + Math.cos(angle) * radius,
      centerY + Math.sin(angle) * radius,
    );
    ctx.stroke();
    ctx.fillText(
      labels[i],
      centerX + Math.cos(angle) * (radius + 15),
      centerY + Math.sin(angle) * (radius + 15),
    );
  }

  const getVals = (s) =>
    isGK
      ? [
        s.alc ?? s.sal ?? s.div ?? 75,
        s.seg ?? s.man ?? s.han ?? 75,
        s.esp ?? s.rep ?? s.kic ?? 60,
        s.ref ?? s.def ?? 75,
        s.vel ?? s.spd ?? s.pac ?? 40,
        s.pos ?? s.def ?? 75,
      ].map((v) => v / 100)
      : [
        s.vel ?? s.pac ?? s.spd ?? 50,
        s.fin ?? s.sho ?? s.atk ?? 50,
        s.pas ?? 50,
        s.dri ?? s.atk ?? 50,
        s.def ?? 50,
        s.fis ?? s.phy ?? s.str ?? 50,
      ].map((v) => v / 100);

  const drawPolygon = (playerStats, fillColor, strokeColor) => {
    const values = getVals(playerStats);
    ctx.beginPath();
    for (let i = 0; i < SIDES; i++) {
      const angle = (Math.PI * 2 * i) / SIDES - Math.PI / 2;
      const r = radius * values[i];
      const x = centerX + Math.cos(angle) * r;
      const y = centerY + Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 2;
    ctx.stroke();
  };

  if (stats2) drawPolygon(stats2, "rgba(255, 77, 77, 0.4)", "#ff4d4d");
  drawPolygon(stats1, "rgba(0, 255, 136, 0.4)", "#00ff88");
}

export function renderStatsNumbers(stats1, stats2 = null, isGK = false, containerId = "statsNumbers") {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.innerHTML = "";

  const labels = isGK
    ? [
      { key: "alc", fallback: "div", name: "alc" },
      { key: "seg", fallback: "han", name: "seg" },
      { key: "esp", fallback: "kic", name: "esp" },
      { key: "ref", fallback: "ref", name: "REF" },
      { key: "vel", fallback: "spd", name: "VEL" },
      { key: "pos", fallback: "pos", name: "POS" },
    ]
    : [
      { key: "vel", fallback: "pac", name: "VEL" },
      { key: "fin", fallback: "sho", name: "FIN" },
      { key: "pas", fallback: "pas", name: "PAS" },
      { key: "dri", fallback: "dri", name: "DRI" },
      { key: "def", fallback: "def", name: "DEF" },
      { key: "fis", fallback: "phy", name: "FÍS" },
    ];

  const s1 = stats1 || {};

  labels.forEach((l) => {
    let defVal = 50;
    if (isGK) {
      if (["alc", "seg", "sal", "man", "ref", "pos"].includes(l.key)) defVal = 75;
      else if (l.key === "esp" || l.key === "rep") defVal = 60;
      else if (l.key === "vel") defVal = 40;
      else if (l.key === "sta") defVal = 50;
    } else {
      if (l.key === "sta") defVal = 75;
    }
    const v1 = s1[l.key] ?? s1[l.fallback] ?? defVal;
    let p2Html = "",
      vsHtml = "",
      classV1 = "";

    if (stats2) {
      const v2 = stats2[l.key] || stats2[l.fallback] || defVal;
      let classV2 = "";
      if (v1 > v2) {
        classV1 = "winner";
        classV2 = "loser";
      } else if (v2 > v1) {
        classV1 = "loser";
        classV2 = "winner";
      } else {
        classV1 = "tie";
        classV2 = "tie";
      }
      p2Html = `<div class="stat-val p2 ${classV2}">${v2}</div>`;
      vsHtml = `<div class="stat-vs">VS</div>`;
    }
    container.innerHTML += `<div class="stat-row"><div class="stat-name">${l.name}</div><div class="stat-bar-container"><div class="stat-val p1 ${classV1}">${v1}</div>${vsHtml}${p2Html}</div></div>`;
  });
}

export function normalizeTeamName(name) {
  if (!name) return "";
  const genericToReal = {
    "Lombardia FC": "Inter Milan",
    Latium: "Lazio",
    "Roma FC": "Roma",
    "Napoli FC": "Napoli",
    "Piemonte Calcio": "Juventus",
    "Bergamo Calcio": "Atalanta",
    Salento: "Lecce",
    Brianza: "Monza",
    Udine: "Udinese",
    "VPC Bologna": "Bologna",
    "VPC Empoli": "Empoli",
    "VPC Fiorentina": "Fiorentina",
    "VPC Hellas Verona": "Hellas Verona",
    "VPC Monza": "Monza",
    "VPC Sassuolo": "Sassuolo",
    "VPC Torino": "Torino",
    "Sussex Borough": "Brighton",
    Tyneside: "Newcastle",
    Hampshire: "Southampton",
    "West Midlands Village": "Aston Villa",
    "North London": "Arsenal",
    "East London": "West Ham",
    "South London": "Crystal Palace",
    "West London White": "Fulham",
    "West London Blue": "Chelsea",
    "London FC": "Chelsea",
    "Man Blue": "Manchester City",
    "Man Red": "Manchester United",
    "Merseyside Blue": "Everton",
    "Merseyside Red": "Liverpool",
    "Madrid Rosas": "Atletico Madrid",
    "Madrid White": "Real Madrid",
    Barcelona: "FC Barcelona",
    Vigo: "Celta de Vigo",
    "Sevilla Triana": "Real Betis",
    "Valencia Orange": "Valencia CF",
    Granada: "Granada CF",
  };
  return genericToReal[name] || name;
}

export function getTeamKitColors(teamName) {
  if (!teamName) return { primary: "#64748b", reserve: "#94a3b8" };
  const realName = normalizeTeamName(teamName);
  const normalized = realName
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();

  const teamColors = {
    cruzeiro: { c: "#003aa6", b: "#005ce6" },
    internacional: { c: "#cc0000", b: "#ff3333" },
    gremio: { c: "#0d80bf", b: "#1a9cf0" },
    "atletico mineiro": { c: "#111111", b: "#444444" },
    flamengo: { c: "#c62828", b: "#ff5252" },
    fluminense: { c: "#8a1538", b: "#b81c4a" },
    botafogo: { c: "#111111", b: "#444444" },
    "athletico-pr": { c: "#c8102e", b: "#f01438" },
    fortaleza: { c: "#002868", b: "#003c9c" },
    bahia: { c: "#004c97", b: "#0066cc" },
    vitoria: { c: "#cc0000", b: "#ff3333" },
    coritiba: { c: "#005f31", b: "#008c48" },
    goias: { c: "#006e33", b: "#009947" },
    criciuma: { c: "#d1ab00", b: "#ffdb29" },
    "sport recife": { c: "#cc0000", b: "#ff3333" },
    ceara: { c: "#111111", b: "#444444" },
    juventude: { c: "#006437", b: "#009954" },
    bragantino: { c: "#111111", b: "#444444" },
    santos: { c: "#111111", b: "#444444" },
    "ponte preta": { c: "#111111", b: "#444444" },
    "vasco da gama": { c: "#111111", b: "#444444" },
    palmeiras: { c: "#006437", b: "#009954" },
    "sao paulo": { c: "#c62828", b: "#ff5252" },
    corinthians: { c: "#111111", b: "#444444" },
    "real madrid": { c: "#00529f", b: "#0073e0" },
    barcelona: { c: "#004d98", b: "#a50044" },
    "manchester city": { c: "#6cabdd", b: "#98cbf5" },
    "manchester united": { c: "#da020e", b: "#ff3338" },
    "bayern de munique": { c: "#dc052d", b: "#ff1c47" },
    psg: { c: "#004170", b: "#005a9c" },
    arsenal: { c: "#ef0107", b: "#ff3338" },
    liverpool: { c: "#c8102e", b: "#f01438" },
    chelsea: { c: "#034694", b: "#0563d1" },
    tottenham: { c: "#132257", b: "#1d3485" },
    juventus: { c: "#111111", b: "#444444" },
    "inter milan": { c: "#00519e", b: "#0072de" },
    "ac milan": { c: "#c8102e", b: "#f01438" },
    "bayer leverkusen": { c: "#e32221", b: "#ff4746" },
    "borussia dortmund": { c: "#e6c600", b: "#ffe233" },
    "rb leipzig": { c: "#dd013f", b: "#ff1c5d" },
    "aston villa": { c: "#670e36", b: "#94144e" },
    newcastle: { c: "#111111", b: "#444444" },
    "west ham": { c: "#7a263a", b: "#a83550" },
    brighton: { c: "#0057b8", b: "#007bff" },
    napoli: { c: "#00a9e0", b: "#33c4ff" },
    roma: { c: "#8e1f2f", b: "#bc293e" },
    atalanta: { c: "#2651a8", b: "#3b73e6" },
    lazio: { c: "#87ceeb", b: "#b5e5ff" },
    fiorentina: { c: "#482e92", b: "#6a45cf" },
  };

  if (teamColors[normalized]) {
    return {
      primary: teamColors[normalized].c,
      reserve: teamColors[normalized].b,
    };
  }
  let hash = 0;
  for (let i = 0; i < realName.length; i++) {
    hash = realName.charCodeAt(i) + ((hash << 5) - hash);
  }
  const hue = Math.abs(hash) % 360;
  return {
    primary: `hsl(${hue}, 60%, 40%)`,
    reserve: `hsl(${hue}, 70%, 60%)`,
  };
}

/** Bandeira da seleção no lugar do escudo; sem imagem, a sigla. */
export function getNationCrestHTML(nation, size = 28) {
  const code = escapeHtml(nation?.code || "");
  const img = nation?.iso
    ? `<img src="https://flagcdn.com/w160/${escapeHtml(nation.iso)}.png" alt="" referrerpolicy="no-referrer" style="width:100%;height:auto;border-radius:3px;display:block;" onerror="this.style.display='none';this.nextElementSibling.style.display='block'">`
    : "";
  return `<span title="${escapeHtml(nation?.name || "")}" style="width:${size}px;height:${size}px;flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;">${img}<b style="display:${img ? "none" : "block"};font-size:${Math.max(9, Math.round(size * 0.36))}px;">${code}</b></span>`;
}

export function getTeamLogoHTML(teamName, leagueName = "", size = 28) {
  if (!teamName) return "";
  const realName = normalizeTeamName(teamName);
  const { color, borderCol } = getTeamKitColors(realName);

  const words = realName.trim().split(/\s+/);
  const initials = (
    words.length > 1
      ? words[0][0] + words[words.length - 1][0]
      : realName.substring(0, 2)
  ).toUpperCase();

  const safeReal = escapeHtml(realName);
  const safeLeague = escapeHtml(leagueName);
  const instantUrl = getInstantTeamBadgeUrl(realName);
  const srcAttr = instantUrl ? `src="${escapeHtml(instantUrl)}" data-instant="1"` : "";
  const fontSizePx = Math.max(9, Math.round(size * 0.4));

  // Fallback com iniciais sempre visível até a imagem carregar com naturalWidth > 1
  return `
    <div style="width: ${size}px; height: ${size}px; position: relative; flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center;">
      <img class="team-badge-img" data-name="${safeReal}" data-league="${safeLeague}" ${srcAttr}
        referrerpolicy="no-referrer"
        style="width: ${size}px; height: ${size}px; object-fit: contain; display: none;" 
        onerror="this.style.display='none';if(this.nextElementSibling)this.nextElementSibling.style.display='flex';if(this.dataset.instant==='1'){this.dataset.instantFailed='1';delete this.dataset.loaded;}"
        onload="if(this.naturalWidth>1){this.style.display='block';if(this.nextElementSibling)this.nextElementSibling.style.display='none';}else{this.style.display='none';if(this.nextElementSibling)this.nextElementSibling.style.display='flex';}">
      <div class="team-badge-fallback" style="width: ${size}px; height: ${size}px; border-radius: 50%; background: linear-gradient(135deg, ${color}, #111); color: #fff; display: flex; align-items: center; justify-content: center; font-size: ${fontSizePx}px; font-weight: 900; border: 1px solid ${borderCol}; box-shadow: 0 2px 4px rgba(0,0,0,0.5);" title="${safeReal}">
        ${escapeHtml(initials)}
      </div>
    </div>
  `;
}
