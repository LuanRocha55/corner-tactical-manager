import { createVisualRandom } from "./visualSeed.js";
import { EVENT_KINDS, IMPACT_FRACTION } from "./matchEventKinds.js";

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
    territoryEl,
    momentumEl,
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
    if (state.minute !== ambientMinute) {
      ambientMinute = state.minute;
      buildAmbient(state);
    }
    drawPitch();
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

    if (!ballPos) {
      const ap = ballAmbientPos(now);
      ballPos = { x: ap.x, y: ap.y };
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

    if (territoryEl) territoryEl.style.width = `${Math.max(0, Math.min(100, state.possession))}%`;
    if (momentumEl) {
      const m = Math.max(0, Math.min(100, 50 + (state.scoreDiff || 0) * 14 + (state.possession - 50) * 0.6));
      momentumEl.style.width = `${m}%`;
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
