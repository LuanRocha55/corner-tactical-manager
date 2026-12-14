import { createVisualRandom } from "./visualSeed.js";
import { EVENT_KINDS, IMPACT_FRACTION } from "./matchEventKinds.js";
import { territoryForRegister } from "./territory.js";
import { parseColorToRgb, relativeLuminance } from "./teamColors.js";

const W = 1050;
const H = 680;
const MARGIN_X = 55;
const MARGIN_Y = 45;
const PLAY_W = W - MARGIN_X * 2;
const PLAY_H = H - MARGIN_Y * 2;

function slotToXY(slot) {
  return {
    x: MARGIN_X + (slot.x / 100) * PLAY_W,
    y: MARGIN_Y + (slot.y / 100) * PLAY_H,
  };
}

function oppSlotToXY(slot) {
  return slotToXY({ x: 100 - slot.x, y: slot.y });
}

const HIGHLIGHT_LABELS = {
  [EVENT_KINDS.AMARELO]: "CARTÃO AMARELO",
  [EVENT_KINDS.ERRO_FORCADO]: "ERRO FORÇADO",
  [EVENT_KINDS.EXAUSTAO]: "EXAUSTÃO",
  [EVENT_KINDS.TRAVE]: "NA TRAVE!",
  [EVENT_KINDS.ESCANTEIO]: "ESCANTEIO",
  [EVENT_KINDS.VAR]: "VAR",
};

export function blockHintsFromTactics(t = {}) {
  let shift = 0;
  let width = 1;
  let compact = 1;
  let speed = 1;
  if (t.posture === "offensive") {
    shift += 14;
    width *= 1.12;
    compact *= 1.06;
  } else if (t.posture === "defensive") {
    shift -= 14;
    width *= 0.85;
    compact *= 0.88;
  }
  if (t.pressure === "high") {
    shift += 5;
    compact *= 0.95;
  } else if (t.pressure === "low") {
    shift -= 5;
    width *= 1.08;
  }
  if (t.marking === "individual") {
    width *= 0.9;
    compact *= 0.94;
  } else if (t.marking === "frouxa") {
    width *= 1.12;
    compact *= 1.05;
  }
  if (t.rhythm === "high") speed = 1.35;
  else if (t.rhythm === "low") speed = 0.7;
  return { shift, width, compact, speed };
}

export function applyBlockToSlots(slots, block) {
  const list = Array.isArray(slots) ? slots : [];
  if (list.length === 0) return [];
  const cx = list.reduce((sum, s) => sum + (Number(s.x) || 50), 0) / list.length;
  const cy = 50;
  const shift = Number(block?.shift) || 0;
  const width = Number(block?.width) || 1;
  const compact = Number(block?.compact) || 1;
  return list.map((s) => ({
    x: Math.max(2, Math.min(98, cx + ((Number(s.x) || 50) - cx) * compact + shift)),
    y: Math.max(2, Math.min(98, cy + ((Number(s.y) || 50) - cy) * width)),
  }));
}

export function specialActorPoint(nx, ny, side, kind) {
  const clamp01 = (v, lo, hi) => Math.max(lo, Math.min(hi, Number.isFinite(v) ? v : 0.5));
  const isUser = side === "user";
  if (kind === EVENT_KINDS.GOL) {
    return {
      x: isUser ? clamp01(nx, 0.8, 0.97) : clamp01(nx, 0.03, 0.2),
      y: clamp01(ny, 0.32, 0.68),
    };
  }
  if (kind === EVENT_KINDS.EXPULSAO) {
    return {
      x: isUser ? clamp01(nx, 0.34, 0.97) : clamp01(nx, 0.03, 0.66),
      y: clamp01(ny, 0.15, 0.85),
    };
  }
  return { x: clamp01(nx, 0, 1), y: clamp01(ny, 0, 1) };
}

export const MIN_POINT_SEPARATION_PX = 34;

export const TERRITORY_OPACITIES = Object.freeze([0.18, 0.26, 0.34, 0.44, 0.55]);
export const TERRITORY_ZONE_FRONT = Object.freeze({
  defesa: 0.28,
  meio: 0.52,
  ataque: 0.76,
  area: 0.95,
});
export const TERRITORY_SLIDE_MS = 400;

export function territoryShadowFor(entry) {
  if (!entry) return null;
  const side = entry.side === "opp" ? "opp" : "user";
  const danger = Math.max(0, Math.min(4, Math.round(Number(entry.danger) || 0)));
  const cut = entry.label === "Intervalo" || entry.label === "Fim de jogo";
  const frontFromOwnGoal = TERRITORY_ZONE_FRONT[entry.zone] ?? TERRITORY_ZONE_FRONT.meio;
  return {
    side,
    zone: entry.zone,
    danger,
    label: entry.label,
    cut,
    opacity: TERRITORY_OPACITIES[danger],
    arrows: Math.min(3, danger),
    areaOutline: danger >= 3 && !cut,
    front: side === "opp" ? 1 - frontFromOwnGoal : frontFromOwnGoal,
  };
}

export function territoryPresenceBoost(colorHex, otherHex) {
  const mine = relativeLuminance(colorHex);
  const other = relativeLuminance(otherHex);
  if (mine >= other) return 1;
  return 1 + Math.min(0.5, other - mine);
}

export function buildTerritoryByMinute(registers) {
  const byMinute = {};
  for (const register of Array.isArray(registers) ? registers : []) {
    for (const entry of territoryForRegister(register)) {
      byMinute[entry.minute] = entry;
    }
  }
  return byMinute;
}

export function separatePoints(points, minDist = MIN_POINT_SEPARATION_PX, passes = 3) {
  const pts = (Array.isArray(points) ? points : []).map((p) => ({ ...p }));
  const clampPt = (p) => {
    p.x = Math.max(MARGIN_X, Math.min(W - MARGIN_X, p.x));
    p.y = Math.max(MARGIN_Y, Math.min(H - MARGIN_Y, p.y));
  };
  for (let pass = 0; pass < passes; pass++) {
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const a = pts[i];
        const b = pts[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let d = Math.hypot(dx, dy);
        if (d >= minDist) continue;
        if (d < 0.001) {
          const ang = (((i + 1) * (j + 3) * 37) % 360) * (Math.PI / 180);
          dx = Math.cos(ang);
          dy = Math.sin(ang);
          d = 1;
        } else {
          dx /= d;
          dy /= d;
        }
        const push = (minDist - (Math.hypot(b.x - a.x, b.y - a.y) || 0)) / 2;
        const move = d < 0.001 ? minDist / 2 : push;
        a.x -= dx * move;
        a.y -= dy * move;
        b.x += dx * move;
        b.y += dy * move;
        clampPt(a);
        clampPt(b);
      }
    }
  }
  return pts;
}

export function mountMatchStage(deps) {
  const {
    canvas,
    legendEl,
    sealEl,
    skipBtn,
    captionEl,
    labelEl,
    tacticsTabBtn,
    tacticsPanelEl,
    presenter,
    getState,
    reducedMotion = false,
  } = deps;
  const ctx = canvas.getContext("2d");
  let rafId = null;
  let destroyed = false;
  let activeEntry = null;
  let highlight = null;
  let ambientMinute = -1;
  let ambientWaypoints = [];
  let ambientCycleMs = 4200;
  let smoothBlock = null;
  let shadowState = null;
  let lastTerritoryLabel = null;

  if (legendEl) {
    const st0 = getState();
    legendEl.textContent = `● ${st0.userName} (você)   ◆ ${st0.oppName}`;
  }

  const onKeyDown = (e) => {
    if (e.key === "Escape" && presenter?.isHolding?.()) presenter.skipCurrent();
  };
  document.addEventListener("keydown", onKeyDown);
  const onSkipClick = () => presenter?.skipCurrent?.();
  if (skipBtn) skipBtn.addEventListener("click", onSkipClick);
  const onTabClick = () => tacticsPanelEl?.classList.toggle("open");
  if (tacticsTabBtn) tacticsTabBtn.addEventListener("click", onTabClick);

  function buildAmbient(state) {
    const rng = createVisualRandom(state.seed, state.minute, EVENT_KINDS.ROTINA);
    const touches = rng.int(2, 5);
    ambientCycleMs = Math.round(3600 / Math.max(0.5, state.block?.speed || 1));
    ambientWaypoints = [];
    let userBall = rng.next() * 100 < state.possession;
    for (let i = 0; i <= touches; i++) {
      const slots = userBall ? state.userSlots : state.oppSlots;
      const names = userBall ? state.userNames : state.oppNames;
      if (!slots || slots.length === 0) break;
      const idx = Math.floor(rng.next() * slots.length) % slots.length;
      const pt = userBall ? slotToXY(slots[idx]) : oppSlotToXY(slots[idx]);
      ambientWaypoints.push({ x: pt.x, y: pt.y, userBall, name: names?.[idx] || "" });
      if (rng.next() < 0.25) userBall = !userBall;
    }
    if (ambientWaypoints.length === 0) {
      ambientWaypoints = [{ x: W / 2, y: H / 2, userBall: true, name: "" }];
    }
  }

  function ballAmbientPos(now) {
    if (ambientWaypoints.length === 1) return ambientWaypoints[0];
    const cycle = reducedMotion ? ambientCycleMs * 4 : ambientCycleMs;
    const t = ((now % cycle) / cycle) * (ambientWaypoints.length - 1);
    const i = Math.floor(t);
    const f = t - i;
    const a = ambientWaypoints[i];
    const b = ambientWaypoints[Math.min(i + 1, ambientWaypoints.length - 1)];
    if (reducedMotion) return f < 0.5 ? a : b;
    return {
      x: a.x + (b.x - a.x) * f,
      y: a.y + (b.y - a.y) * f,
      userBall: a.userBall,
      name: a.name,
    };
  }

  function drawPitch() {
    ctx.fillStyle = "#0a2417";
    ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 10; i++) {
      ctx.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.03)" : "rgba(0,0,0,0.05)";
      ctx.fillRect(MARGIN_X + (PLAY_W / 10) * i, MARGIN_Y, PLAY_W / 10, PLAY_H);
    }
    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.lineWidth = 3;
    ctx.strokeRect(MARGIN_X, MARGIN_Y, PLAY_W, PLAY_H);
    ctx.beginPath();
    ctx.moveTo(W / 2, MARGIN_Y);
    ctx.lineTo(W / 2, MARGIN_Y + PLAY_H);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, 80, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeRect(MARGIN_X, H / 2 - 130, 130, 260);
    ctx.strokeRect(W - MARGIN_X - 130, H / 2 - 130, 130, 260);
    ctx.fillStyle = "rgba(255,255,255,0.75)";
    ctx.fillRect(MARGIN_X - 14, H / 2 - 45, 14, 90);
    ctx.fillRect(W - MARGIN_X, H / 2 - 45, 14, 90);
  }

  function rgbaOf(hex, alpha) {
    const rgb = parseColorToRgb(hex) || { r: 241, g: 245, b: 249 };
    return `rgba(${rgb.r},${rgb.g},${rgb.b},${alpha})`;
  }

  function currentShadowFront(now) {
    if (!shadowState) return null;
    if (reducedMotion) return shadowState.toFront;
    const k = Math.min(1, Math.max(0, (now - shadowState.startedAt) / TERRITORY_SLIDE_MS));
    return shadowState.fromFront + (shadowState.toFront - shadowState.fromFront) * k;
  }

  function drawTerritory(now, state) {
    const shadow = territoryShadowFor(state.territoryEntry);
    if (!shadow) {
      shadowState = null;
      return;
    }
    const shownMinute = state.clockMinute ?? state.minute;
    const key = `${shownMinute}|${shadow.side}|${shadow.zone}|${shadow.danger}|${shadow.label}`;
    if (!shadowState || shadowState.key !== key) {
      let fromFront = shadow.front;
      if (shadowState && !reducedMotion && !shadow.cut && !shadowState.cut) {
        const cur = currentShadowFront(now);
        if (cur !== null) fromFront = cur;
      }
      shadowState = { ...shadow, key, fromFront, toFront: shadow.front, startedAt: now };
    }
    const isUser = shadow.side === "user";
    const color = isUser ? state.userColor : state.oppColor;
    const teamName = isUser ? state.userName : state.oppName;

    if (labelEl) {
      const labelText = shadow.cut
        ? shadow.label
        : `${isUser ? "●" : "◆"} ${teamName} - ${shadow.label}`;
      if (labelText !== lastTerritoryLabel) {
        lastTerritoryLabel = labelText;
        labelEl.textContent = labelText;
        if (labelEl.style) labelEl.style.color = shadow.cut ? "#f1f5f9" : color;
      }
    }

    if (shadow.cut) return;

    const front = currentShadowFront(now) ?? shadow.front;
    const frontX = MARGIN_X + front * PLAY_W;
    const left = isUser ? MARGIN_X : frontX;
    const right = isUser ? frontX : W - MARGIN_X;
    const dir = isUser ? 1 : -1;

    ctx.save();
    ctx.beginPath();
    ctx.rect(left, MARGIN_Y, Math.max(0, right - left), PLAY_H);
    ctx.clip();
    const grad = isUser
      ? ctx.createLinearGradient(left, 0, right, 0)
      : ctx.createLinearGradient(right, 0, left, 0);
    const boost = territoryPresenceBoost(color, isUser ? state.oppColor : state.userColor);
    const effOpacity = Math.min(0.8, shadow.opacity * boost);
    grad.addColorStop(0, rgbaOf(color, effOpacity));
    grad.addColorStop(1, rgbaOf(color, effOpacity * 0.5));
    ctx.fillStyle = grad;
    ctx.fillRect(left, MARGIN_Y, Math.max(0, right - left), PLAY_H);
    if (isUser) {
      ctx.lineWidth = 18;
      ctx.beginPath();
      for (let d = -PLAY_H; d < PLAY_W + PLAY_H; d += 64) {
        ctx.moveTo(left + d, MARGIN_Y);
        ctx.lineTo(left + d + PLAY_H * 0.55, MARGIN_Y + PLAY_H);
      }
      ctx.strokeStyle = `rgba(255,255,255,${0.07 * boost})`;
      ctx.stroke();
      ctx.beginPath();
      for (let d = -PLAY_H + 32; d < PLAY_W + PLAY_H; d += 64) {
        ctx.moveTo(left + d, MARGIN_Y);
        ctx.lineTo(left + d + PLAY_H * 0.55, MARGIN_Y + PLAY_H);
      }
      ctx.strokeStyle = "rgba(0,0,0,0.05)";
      ctx.stroke();
    } else {
      ctx.fillStyle = "rgba(255,255,255,0.2)";
      for (let x = left + 8; x < right; x += 17) {
        for (let y = MARGIN_Y + 8; y < MARGIN_Y + PLAY_H; y += 17) {
          ctx.beginPath();
          ctx.arc(x, y, 3, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.restore();

    if (shadow.areaOutline) {
      ctx.save();
      ctx.strokeStyle = rgbaOf(color, 0.95);
      ctx.lineWidth = 4;
      if (isUser) ctx.strokeRect(W - MARGIN_X - 130, H / 2 - 130, 130, 260);
      else ctx.strokeRect(MARGIN_X, H / 2 - 130, 130, 260);
      ctx.restore();
    }

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(frontX, MARGIN_Y);
    ctx.quadraticCurveTo(frontX + dir * 18, H / 2, frontX, MARGIN_Y + PLAY_H);
    ctx.strokeStyle = rgbaOf(color, effOpacity * 0.45);
    ctx.lineWidth = 10;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(frontX, MARGIN_Y);
    ctx.quadraticCurveTo(frontX + dir * 18, H / 2, frontX, MARGIN_Y + PLAY_H);
    ctx.strokeStyle = rgbaOf(color, 0.95);
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.strokeStyle = rgbaOf(color, 0.95);
    ctx.lineWidth = 3.5;
    for (let i = 0; i < shadow.arrows; i++) {
      const cx = frontX - dir * (16 + i * 30);
      const cy = H / 2 + (i - (shadow.arrows - 1) / 2) * 36;
      ctx.beginPath();
      ctx.moveTo(cx - dir * 10, cy - 8);
      ctx.lineTo(cx + dir * 8, cy);
      ctx.lineTo(cx - dir * 10, cy + 8);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawPlayerShape(x, y, isUser, color, opts = {}) {
    ctx.save();
    ctx.translate(x, y);
    if (opts.highlight) {
      ctx.beginPath();
      ctx.arc(0, 0, 24, 0, Math.PI * 2);
      ctx.strokeStyle = "#ffd60a";
      ctx.lineWidth = 4;
      ctx.stroke();
    }
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.fillStyle = color;
    ctx.beginPath();
    if (isUser) {
      ctx.arc(0, 0, 15, 0, Math.PI * 2);
    } else {
      ctx.moveTo(0, -18);
      ctx.lineTo(15, 0);
      ctx.lineTo(0, 18);
      ctx.lineTo(-15, 0);
      ctx.closePath();
    }
    ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.55)";
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,0.95)";
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.restore();
  }

  function drawBall(x, y) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, 8, 0, Math.PI * 2);
    ctx.fillStyle = "#f1f5f9";
    ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.6)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  function banner(text, color = "#ffd60a") {
    ctx.save();
    ctx.font = "900 54px Barlow Condensed, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const w = ctx.measureText(text).width + 56;
    ctx.fillStyle = "rgba(6,9,17,0.85)";
    ctx.fillRect(W / 2 - w / 2, 22, w, 76);
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.strokeRect(W / 2 - w / 2, 22, w, 76);
    ctx.fillStyle = color;
    ctx.fillText(text, W / 2, 62);
    ctx.restore();
  }

  function goalProgress(entry, now) {
    const start = entry.startedAt || now;
    const dur = Math.max(1, entry.durationMs || 1);
    return Math.min(1, Math.max(0, (now - start) / dur));
  }

  function draw(now) {
    if (destroyed) return;
    const state = getState();
    const shownMinute = state.clockMinute ?? state.minute;
    if (shownMinute !== ambientMinute) {
      ambientMinute = shownMinute;
      buildAmbient(state);
    }
    drawPitch();
    drawTerritory(now, state);
    const sway = reducedMotion ? 0 : Math.sin(now / 900) * 3;
    const targetBlock = state.block || { shift: 0, width: 1, compact: 1, speed: 1 };
    if (!smoothBlock || reducedMotion) {
      smoothBlock = {
        shift: targetBlock.shift || 0,
        width: targetBlock.width || 1,
        compact: targetBlock.compact || 1,
        speed: targetBlock.speed || 1,
      };
    } else {
      const k = 0.06;
      smoothBlock.shift += ((targetBlock.shift || 0) - smoothBlock.shift) * k;
      smoothBlock.width += ((targetBlock.width || 1) - smoothBlock.width) * k;
      smoothBlock.compact += ((targetBlock.compact || 1) - smoothBlock.compact) * k;
      smoothBlock.speed = targetBlock.speed || 1;
    }
    const shiftedUserSlots = applyBlockToSlots(state.userSlots || [], smoothBlock);
    let userPts = shiftedUserSlots.map((s, i) => {
      const p = slotToXY(s);
      return {
        x: p.x,
        y: p.y + (i % 2 === 0 ? sway : -sway),
        name: state.userNames?.[i] || "",
      };
    });
    const momentumShift = ((state.possession - 50) / 50) * 0.05 * PLAY_W;
    let oppPts = (state.oppSlots || []).map((s, i) => {
      const p = oppSlotToXY(s);
      return {
        x: p.x - momentumShift,
        y: p.y + (i % 2 === 0 ? -sway : sway),
        name: state.oppNames?.[i] || "",
      };
    });

    {
      const separated = separatePoints([...userPts, ...oppPts]);
      userPts = separated.slice(0, userPts.length);
      oppPts = separated.slice(userPts.length);
    }

    let scorerPt = null;
    let actorPt = null;
    let expelledPt = null;
    let expelledIsUser = true;
    let ballPos = null;
    let specialProgress = 0;
    let impacted = false;

    if (activeEntry?.evt) {
      const evt = activeEntry.evt;
      specialProgress = goalProgress(activeEntry, now);
      impacted = specialProgress >= IMPACT_FRACTION;
      const isUserSide = evt.side === "user";
      const pts = isUserSide ? userPts : oppPts;
      const targetName = evt.kind === EVENT_KINDS.GOL ? evt.scorer : evt.player;
      scorerPt = pts.find((p) => p.name && p.name === targetName) || null;
      {
        const baseNx = scorerPt ? (scorerPt.x - MARGIN_X) / PLAY_W : 0.5;
        const baseNy = scorerPt ? (scorerPt.y - MARGIN_Y) / PLAY_H : 0.5;
        const ap = specialActorPoint(baseNx, baseNy, evt.side, evt.kind);
        actorPt = {
          x: MARGIN_X + ap.x * PLAY_W,
          y: MARGIN_Y + ap.y * PLAY_H,
        };
      }
      if (evt.kind === EVENT_KINDS.EXPULSAO) {
        expelledPt = scorerPt;
        expelledIsUser = isUserSide;
      }
      if (evt.kind === EVENT_KINDS.GOL) {
        const from = actorPt || { x: W / 2, y: H / 2 };
        const goalX = isUserSide ? W - MARGIN_X - 6 : MARGIN_X + 6;
        const goalY = H / 2 + (impacted ? 0 : Math.sin(now / 200) * 12);
        const bp = Math.min(1, specialProgress / IMPACT_FRACTION);
        ballPos = {
          x: from.x + (goalX - from.x) * bp,
          y: from.y + (goalY - from.y) * bp,
        };
        if (impacted && !reducedMotion) {
          const rng = createVisualRandom(state.seed, evt.minute, "gol-fx");
          ctx.save();
          for (let i = 0; i < 26; i++) {
            const a = rng.between(0, Math.PI * 2);
            const d = rng.between(20, 130) * (specialProgress - IMPACT_FRACTION) * 3;
            ctx.fillStyle = i % 2 === 0 ? "#ffd60a" : "#10e58c";
            ctx.beginPath();
            ctx.arc(ballPos.x + Math.cos(a) * d, ballPos.y + Math.sin(a) * d, 4, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }
      }
    }

    if (activeEntry?.evt) {
    const isExpulsionWalk = activeEntry?.evt?.kind === EVENT_KINDS.EXPULSAO && expelledPt;
    userPts.forEach((p) => {
      if (isExpulsionWalk && p === expelledPt) return;
      const isActor =
        scorerPt && p === scorerPt && activeEntry?.evt?.kind !== EVENT_KINDS.GOL;
      drawPlayerShape(p.x, p.y, true, state.userColor, { highlight: isActor });
    });
    oppPts.forEach((p) => {
      if (isExpulsionWalk && p === expelledPt) return;
      const isActor =
        scorerPt &&
        p === scorerPt &&
        activeEntry?.evt?.side === "opp" &&
        activeEntry?.evt?.kind !== EVENT_KINDS.GOL;
      drawPlayerShape(p.x, p.y, false, state.oppColor, { highlight: isActor });
    });

    if (actorPt && activeEntry?.evt?.kind === EVENT_KINDS.GOL) {
      const golIsUser = activeEntry.evt.side === "user";
      drawPlayerShape(
        actorPt.x,
        actorPt.y,
        golIsUser,
        golIsUser ? state.userColor : state.oppColor,
        { highlight: true },
      );
    }

    if ((expelledPt || actorPt) && activeEntry?.evt?.kind === EVENT_KINDS.EXPULSAO) {
      const walk = Math.min(1, specialProgress / IMPACT_FRACTION);
      const benchY = H - MARGIN_Y - 24;
      const startPt = actorPt || expelledPt;
      const hx = startPt.x;
      const hy = startPt.y + (benchY - startPt.y) * (reducedMotion ? (impacted ? 1 : 0) : walk);
      drawPlayerShape(hx, hy, expelledIsUser, expelledIsUser ? state.userColor : state.oppColor, {
        highlight: true,
      });
      if (impacted) {
        ctx.save();
        ctx.fillStyle = "#e11d48";
        ctx.fillRect(hx + 14, hy - 34, 16, 24);
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 2;
        ctx.strokeRect(hx + 14, hy - 34, 16, 24);
        ctx.restore();
      }
    }
    }

    if (!ballPos) {
      const terrShadow = territoryShadowFor(state.territoryEntry);
      if (terrShadow && !terrShadow.cut) {
        const frontNow = currentShadowFront(now) ?? terrShadow.front;
        const fromOwnGoal = terrShadow.side === "user" ? frontNow : 1 - frontNow;
        const spot = fromOwnGoal * 0.72;
        const ballFracX = terrShadow.side === "user" ? spot : 1 - spot;
        const holderPts = terrShadow.side === "user" ? userPts : oppPts;
        const slotPt = holderPts.length ? holderPts[(shownMinute * 7) % holderPts.length] : null;
        ballPos = {
          x: MARGIN_X + ballFracX * PLAY_W,
          y: slotPt ? slotPt.y : H / 2,
        };
      } else {
        const ap = ballAmbientPos(now);
        ballPos = { x: ap.x, y: ap.y };
      }
    }
    drawBall(ballPos.x, ballPos.y);

    if (activeEntry?.evt?.kind === EVENT_KINDS.GOL && impacted) {
      banner("GOOOOL!", activeEntry.evt.side === "user" ? "#10e58c" : "#ffd60a");
    }
    if (activeEntry?.evt?.kind === EVENT_KINDS.EXPULSAO && impacted) {
      banner("EXPULSO!", "#fb7185");
    }

    if (highlight && now < highlight.until) {
      banner(highlight.label, "#ffd60a");
    } else if (highlight) {
      highlight = null;
    }

    rafId = requestAnimationFrame(draw);
  }

  function onStart(evt, entry) {
    activeEntry = entry;
    if (skipBtn) skipBtn.style.display = "inline-flex";
    if (sealEl) sealEl.style.display = evt?.varReview ? "block" : "none";
    if (captionEl) {
      const label =
        evt.kind === EVENT_KINDS.GOL
          ? `⚽ GOL — ${evt.scorer || ""}`
          : `🟥 EXPULSÃO — ${evt.player || ""}`;
      captionEl.textContent = label;
    }
  }

  function onEnd() {
    activeEntry = null;
    if (skipBtn) skipBtn.style.display = "none";
    if (sealEl) sealEl.style.display = "none";
    if (captionEl) captionEl.textContent = "";
  }

  function flashHighlight(kind, label) {
    highlight = {
      kind,
      label: label || HIGHLIGHT_LABELS[kind] || String(kind || "").toUpperCase(),
      until: performance.now() + 950,
    };
  }

  rafId = requestAnimationFrame(draw);

  return {
    onStart,
    onEnd,
    flashHighlight,
    destroy() {
      destroyed = true;
      if (rafId != null) cancelAnimationFrame(rafId);
      document.removeEventListener("keydown", onKeyDown);
      if (skipBtn) skipBtn.removeEventListener("click", onSkipClick);
      if (tacticsTabBtn) tacticsTabBtn.removeEventListener("click", onTabClick);
    },
  };
}
