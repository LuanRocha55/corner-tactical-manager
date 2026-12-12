export const LEVEL_AMBIENT = 0;
export const LEVEL_HIGHLIGHT = 1;
export const LEVEL_SPECIAL = 2;

export const EVENT_KINDS = Object.freeze({
  GOL: "gol",
  EXPULSAO: "expulso",
  PENALTI: "penalti",
  FALTA_PERIGOSA: "falta-perigosa",
  BRIGA: "briga",
  DRIBLE: "drible",
  GRANDE_DEFESA: "grande-defesa",
  ESCANTEIO: "escanteio",
  LESAO: "lesao",
  VAR: "var",
  AMARELO: "amarelo",
  ERRO_FORCADO: "erro-forcado",
  EXAUSTAO: "exaustao",
  TRAVE: "trave",
  CHANCE: "chance",
  ROTINA: "rotina",
});

export const ENABLED_SPECIAL_KINDS = Object.freeze([
  EVENT_KINDS.GOL,
  EVENT_KINDS.EXPULSAO,
]);

export const DISABLED_SPECIAL_KINDS = Object.freeze([
  EVENT_KINDS.PENALTI,
  EVENT_KINDS.FALTA_PERIGOSA,
  EVENT_KINDS.BRIGA,
  EVENT_KINDS.DRIBLE,
  EVENT_KINDS.GRANDE_DEFESA,
  EVENT_KINDS.ESCANTEIO,
  EVENT_KINDS.LESAO,
  EVENT_KINDS.VAR,
]);

export const HIGHLIGHT_KINDS = Object.freeze([
  EVENT_KINDS.AMARELO,
  EVENT_KINDS.ERRO_FORCADO,
  EVENT_KINDS.EXAUSTAO,
  EVENT_KINDS.TRAVE,
]);

export const SPECIAL_DURATIONS_MS = Object.freeze({
  normal: {
    [EVENT_KINDS.GOL]: 3400,
    [EVENT_KINDS.EXPULSAO]: 2600,
  },
  short: {
    [EVENT_KINDS.GOL]: 2000,
    [EVENT_KINDS.EXPULSAO]: 1500,
  },
});

export const REDUCED_MOTION_SPECIAL_MS = 800;
export const IMPACT_FRACTION = 0.7;

export function isEnabledSpecialKind(kind) {
  return ENABLED_SPECIAL_KINDS.includes(kind);
}

export function isHighlightKind(kind) {
  return HIGHLIGHT_KINDS.includes(kind);
}

export function specialDurationMs(kind, short) {
  const table = short ? SPECIAL_DURATIONS_MS.short : SPECIAL_DURATIONS_MS.normal;
  return table[kind] ?? 2000;
}
