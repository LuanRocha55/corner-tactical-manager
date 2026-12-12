import {
  LEVEL_SPECIAL,
  IMPACT_FRACTION,
  REDUCED_MOTION_SPECIAL_MS,
  isEnabledSpecialKind,
  specialDurationMs,
} from "./matchEventKinds.js";

export const HOLD_BUDGET_MS = 25000;

export function holdCapMs(speed) {
  const s = Number(speed) || 1;
  if (s >= 4) return Math.round(HOLD_BUDGET_MS * 0.35);
  if (s >= 2) return Math.round(HOLD_BUDGET_MS * 0.6);
  return HOLD_BUDGET_MS;
}

export function createStagePresenter(options = {}) {
  const scheduler = options.scheduler || {
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id),
    now: () => Date.now(),
  };
  const getSpeed = options.getSpeed || (() => 1);
  const reducedMotion = !!options.reducedMotion;
  const fastDelays = !!options.fastDelays;
  const onEventStart = options.onEventStart || null;
  const onEventEnd = options.onEventEnd || null;

  const stats = {
    heldMs: 0,
    specials: 0,
    downgraded: 0,
    skipped: 0,
  };

  let current = null;

  function finish(entry, skipped) {
    if (entry.done) return;
    entry.done = true;
    if (entry.impactTimer != null) scheduler.clearTimeout(entry.impactTimer);
    if (entry.endTimer != null) scheduler.clearTimeout(entry.endTimer);
    entry.impactTimer = null;
    entry.endTimer = null;
    if (!entry.impactApplied) {
      entry.impactApplied = true;
      if (entry.apply) entry.apply();
    }
    if (current === entry) current = null;
    if (skipped) stats.skipped += 1;
    if (onEventEnd) onEventEnd(entry.evt, { skipped, held: entry.held });
    entry.resolve({
      held: entry.held,
      skipped,
      durationMs: entry.durationMs,
      downgraded: entry.downgraded,
    });
  }

  function fireImpact(entry) {
    if (entry.done || entry.impactApplied) return;
    entry.impactApplied = true;
    entry.impactedAt = scheduler.now();
    if (entry.apply) entry.apply();
  }

  function present(evt, apply) {
    const kind = evt?.kind;
    const level = Number(evt?.level ?? LEVEL_SPECIAL);
    const speed = Math.max(1, Number(getSpeed()) || 1);

    if (!evt || level < LEVEL_SPECIAL || !isEnabledSpecialKind(kind)) {
      if (apply) apply();
      return Promise.resolve({ held: false, skipped: false, durationMs: 0, downgraded: false });
    }

    if (fastDelays) {
      stats.specials += 1;
      if (apply) apply();
      return Promise.resolve({ held: false, skipped: false, durationMs: 0, downgraded: false });
    }

    const fullMs = reducedMotion
      ? REDUCED_MOTION_SPECIAL_MS
      : specialDurationMs(kind, false) / speed;
    const shortMs = reducedMotion
      ? REDUCED_MOTION_SPECIAL_MS
      : specialDurationMs(kind, true) / speed;
    const cap = holdCapMs(speed);
    const remaining = cap - stats.heldMs;

    let durationMs = fullMs;
    let downgraded = false;
    if (remaining < shortMs) {
      if (apply) apply();
      stats.downgraded += 1;
      return Promise.resolve({ held: false, skipped: false, durationMs: 0, downgraded: true });
    }
    if (remaining < fullMs) {
      durationMs = shortMs;
      downgraded = true;
    }

    stats.specials += 1;
    stats.heldMs += Math.round(durationMs * speed);
    if (downgraded) stats.downgraded += 1;

    return new Promise((resolve) => {
      const entry = {
        evt,
        apply: typeof apply === "function" ? apply : null,
        resolve,
        held: true,
        downgraded,
        durationMs,
        startedAt: scheduler.now(),
        impactAt: scheduler.now() + durationMs * IMPACT_FRACTION,
        impactedAt: 0,
        impactApplied: false,
        impacted: false,
        done: false,
        impactTimer: null,
        endTimer: null,
      };
      entry.impacted = false;
      current = entry;
      if (onEventStart) onEventStart(evt, entry);
      entry.impactTimer = scheduler.setTimeout(() => {
        entry.impacted = true;
        fireImpact(entry);
      }, Math.max(0, durationMs * IMPACT_FRACTION));
      entry.endTimer = scheduler.setTimeout(() => finish(entry, false), durationMs);
    });
  }

  function skipCurrent() {
    if (!current || current.done) return false;
    finish(current, true);
    return true;
  }

  return {
    present,
    hold: present,
    skipCurrent,
    isHolding: () => !!current,
    getCurrent: () => current,
    getStats: () => ({ ...stats }),
    reset() {
      stats.heldMs = 0;
      stats.specials = 0;
      stats.downgraded = 0;
      stats.skipped = 0;
    },
  };
}
