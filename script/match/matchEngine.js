import { matchInfo } from "../core/appCore.js";
import { isGoalkeeper } from "../core/appUtils.js";
import { Storage } from "../core/appStorage.js";
import { createRNG } from "../core/rng.js";
import { organizeSquadGroups, comparePlayers } from "../core/squadGroups.js";

export const REFEREES = [
  {
    name: "Anderson Daronco",
    varChance: 0.1,
    goalCancelRate: 0.2,
    cardCancelRate: 0.2,
  },
  {
    name: "Wilton P. Sampaio",
    varChance: 0.4,
    goalCancelRate: 0.6,
    cardCancelRate: 0.5,
  },
  {
    name: "Raphael Claus",
    varChance: 0.25,
    goalCancelRate: 0.5,
    cardCancelRate: 0.4,
  },
  {
    name: "Bráulio Machado",
    varChance: 0.2,
    goalCancelRate: 0.4,
    cardCancelRate: 0.6,
  },
  {
    name: "Edina Alves Batista",
    varChance: 0.15,
    goalCancelRate: 0.4,
    cardCancelRate: 0.3,
  },
];

export function getRandomReferee(rng = null) {
  const activeRng = rng || createRNG();
  if (typeof activeRng.pick === "function") {
    return activeRng.pick(REFEREES);
  }
  return REFEREES[Math.floor(activeRng.next() * REFEREES.length)];
}

export function synthesizeOpponentSquad(teamName = "Adversário", ovr = 75) {
  const baseOvr = Math.max(55, Math.min(92, Math.round(Number(ovr) || 75)));
  const clampStat = (v) => Math.max(35, Math.min(95, Math.round(v)));

  const firstNames = [
    "Lucas", "Gabriel", "Mateus", "Rafael", "Bruno", "Felipe", "Rodrigo",
    "Pedro", "Thiago", "André", "Daniel", "Carlos", "Marcos", "João",
    "Eduardo", "Gustavo", "Leonardo", "Diego",
  ];
  const lastNames = [
    "Silva", "Santos", "Oliveira", "Souza", "Costa", "Pereira", "Almeida",
    "Ferreira", "Rodrigues", "Gomes", "Lima", "Ribeiro", "Martins", "Carvalho",
    "Mendes", "Barbosa", "Nunes", "Rocha",
  ];

  let seed = 0;
  for (let i = 0; i < teamName.length; i++) {
    seed = (seed * 31 + teamName.charCodeAt(i)) >>> 0;
  }

  const slots = [
    { pos: "GOL", status: "titular", num: 1 },
    { pos: "LE", status: "titular", num: 6 },
    { pos: "ZE", status: "titular", num: 4 },
    { pos: "ZD", status: "titular", num: 3 },
    { pos: "LD", status: "titular", num: 2 },
    { pos: "VOL", status: "titular", num: 5 },
    { pos: "MC", status: "titular", num: 8 },
    { pos: "MEI", status: "titular", num: 10 },
    { pos: "PE", status: "titular", num: 11 },
    { pos: "CA", status: "titular", num: 9 },
    { pos: "PD", status: "titular", num: 7 },
    { pos: "GOL", status: "reserva", num: 12 },
    { pos: "ZE", status: "reserva", num: 13 },
    { pos: "LE", status: "reserva", num: 16 },
    { pos: "VOL", status: "reserva", num: 14 },
    { pos: "MC", status: "reserva", num: 18 },
    { pos: "PE", status: "reserva", num: 17 },
    { pos: "CA", status: "reserva", num: 19 },
    { pos: "LD", status: "reserva", num: 20 },
    { pos: "ZD", status: "reserva", num: 21 },
    { pos: "MD", status: "reserva", num: 22 },
    { pos: "PD", status: "reserva", num: 23 },
    { pos: "SA", status: "reserva", num: 24 },
  ];

  return slots.map((slot, idx) => {
    const fName = firstNames[(seed + idx * 3) % firstNames.length];
    const lName = lastNames[(seed + idx * 5) % lastNames.length];
    const delta = ((seed + idx) % 7) - 3;
    const pOvr = clampStat(baseOvr + delta - (slot.status === "reserva" ? 3 : 0));
    const isGK = slot.pos === "GOL";

    const stats = isGK
      ? {
          alc: clampStat(pOvr),
          seg: clampStat(pOvr - 1),
          esp: clampStat(pOvr - 2),
          ref: clampStat(pOvr + 1),
          pos: clampStat(pOvr),
          vel: 45,
          sta: 85,
        }
      : {
          vel: clampStat(pOvr + (["PE", "PD", "LE", "LD"].includes(slot.pos) ? 4 : -2)),
          fin: clampStat(pOvr + (["CA", "SA", "PE", "PD"].includes(slot.pos) ? 4 : -8)),
          pas: clampStat(pOvr + (["MC", "MEI", "VOL"].includes(slot.pos) ? 4 : -2)),
          dri: clampStat(pOvr + (["MEI", "PE", "PD", "CA"].includes(slot.pos) ? 3 : -4)),
          def: clampStat(pOvr + (["ZE", "ZD", "LE", "LD", "VOL"].includes(slot.pos) ? 4 : -18)),
          fis: clampStat(pOvr + (["ZE", "ZD", "VOL", "CA"].includes(slot.pos) ? 3 : -3)),
          sta: clampStat(78 + ((seed + idx) % 12)),
        };

    return {
      id: 900000 + idx + 1,
      number: slot.num,
      name: `${fName} ${lName}`,
      ovr: pOvr,
      rating: pOvr,
      status: slot.status,
      aptitude: [slot.pos],
      group: "principal",
      age: 21 + ((seed + idx) % 10),
      foot: idx % 4 === 1 ? "Canhoto" : "Destro",
      stats,
    };
  });
}

export const CLUB_COACHES = {
  "Athletico-PR": "Odair Hellmann",
  "Atlético-MG": "Cuca",
  "Bahia": "Rogério Ceni",
  "Botafogo": "Renato Paiva",
  "Chapecoense": "Gilmar Dal Pozzo",
  "Corinthians": "Ramón Díaz",
  "Coritiba": "Mozart",
  "Cruzeiro": "Leonardo Jardim",
  "Flamengo": "Filipe Luís",
  "Fluminense": "Renato Gaúcho",
  "Grêmio": "Gustavo Quinteros",
  "Internacional": "Roger Machado",
  "Mirassol": "Rafael Guanaes",
  "Palmeiras": "Abel Ferreira",
  "Red Bull Bragantino": "Fernando Seabra",
  "Remo": "Daniel Paulista",
  "Santos": "Pedro Caixinha",
  "São Paulo": "Luis Zubeldía",
  "Vasco da Gama": "Fábio Carille",
  "Vitória": "Thiago Carpini",
  "América Mineiro": "William Batista",
  "Atlético Goianiense": "Cláudio Tencati",
  "Avaí": "Enderson Moreira",
  "Botafogo-SP": "Márcio Zanardi",
  "Ceará": "Léo Condé",
  "CRB": "Umberto Louzer",
  "Criciúma": "Zé Ricardo",
  "Cuiabá": "Bernardo Franco",
  "Fortaleza": "Juan Pablo Vojvoda",
  "Goiás": "Jair Ventura",
  "Juventude": "Fábio Matias",
  "Real Madrid": "Carlo Ancelotti",
  "FC Barcelona": "Hansi Flick",
  "Atlético Madrid": "Diego Simeone",
  "Manchester City": "Pep Guardiola",
  "Arsenal": "Mikel Arteta",
  "Liverpool": "Arne Slot",
  "Chelsea": "Enzo Maresca",
  "Manchester United": "Ruben Amorim",
  "Tottenham Hotspur": "Ange Postecoglou",
  "Inter": "Simone Inzaghi",
  "AC Milan": "Sérgio Conceição",
  "Juventus": "Igor Tudor",
  "SSC Napoli": "Antonio Conte",
  "AS Roma": "Claudio Ranieri",
  "FC Bayern München": "Vincent Kompany",
  "Bayer 04 Leverkusen": "Xabi Alonso",
  "Borussia Dortmund": "Niko Kovač",
  "Paris Saint-Germain": "Luis Enrique",
  "SL Benfica": "Bruno Lage",
  "FC Porto": "Martín Anselmi",
  "Sporting CP": "Rui Borges",
  "River Plate": "Marcelo Gallardo",
  "Boca Juniors": "Fernando Gago",
};

const FALLBACK_COACH_FIRST = [
  "Marcelo", "Eduardo", "Gustavo", "Ricardo", "Paulo", "Roberto",
  "Sérgio", "Fernando", "Cláudio", "Henrique", "Alexandre", "Maurício",
];
const FALLBACK_COACH_LAST = [
  "Almeida", "Mendes", "Barbosa", "Ferreira", "Nogueira", "Cardoso",
  "Tavares", "Ribeiro", "Monteiro", "Pinto", "Castro", "Azevedo",
];

/** Técnico determinístico para o adversário (zero RNG): dado do clube, mapa ou hash estável. */
export function resolveClubCoach(teamName = "", oppData = null) {
  const explicit = String(oppData?.coach || oppData?.matchInfo?.coach || "").trim();
  if (explicit) return explicit;
  const cleanName = String(teamName || "").trim();
  if (!cleanName) return "Comissão Técnica";
  if (CLUB_COACHES[cleanName]) return CLUB_COACHES[cleanName];
  const lower = cleanName.toLowerCase();
  for (const [k, v] of Object.entries(CLUB_COACHES)) {
    if (k.toLowerCase() === lower) return v;
  }
  let h = 0;
  for (let i = 0; i < cleanName.length; i++) {
    h = (h * 31 + cleanName.charCodeAt(i)) >>> 0;
  }
  const f = FALLBACK_COACH_FIRST[h % FALLBACK_COACH_FIRST.length];
  const l = FALLBACK_COACH_LAST[Math.floor(h / 7) % FALLBACK_COACH_LAST.length];
  return `${f} ${l}`;
}

export async function loadOpponentData(selectedValue, leagueData = null) {
  if (!selectedValue || typeof selectedValue !== "string") {
    selectedValue = "generic";
  }

  if (selectedValue.startsWith("abs_")) {
    let teamName = "Adversário Genérico";
    let ovr = 75;
    if (leagueData) {
      let t = null;
      if (leagueData.divisions) {
        for (const d of leagueData.divisions) {
          t = d.table.find((x) => x.id === selectedValue);
          if (t) break;
        }
      } else if (leagueData.table) {
        t = leagueData.table.find((x) => x.id === selectedValue);
      }
      if (!t && leagueData.cup?.teams) {
        t = leagueData.cup.teams.find((x) => x.id === selectedValue);
      }
      if (!t && leagueData.continentalCup?.teams) {
        t = leagueData.continentalCup.teams.find((x) => x.id === selectedValue);
      }
      if (t) {
        teamName = t.name;
        ovr = t.ovr || 75;
      }
    }
    const fullSquad = synthesizeOpponentSquad(teamName, ovr);
    return {
      name: teamName,
      coach: resolveClubCoach(teamName),
      atk: ovr,
      def: ovr,
      squad: fullSquad.filter((p) => p.status === "titular"),
      fullSquad,
    };
  }

  if (selectedValue === "generic") {
    const teamName = matchInfo.away || "Adversário Genérico";
    const fullSquad = synthesizeOpponentSquad(teamName, 68);
    return {
      name: teamName,
      coach: resolveClubCoach(teamName),
      atk: 68,
      def: 68,
      squad: fullSquad.filter((p) => p.status === "titular"),
      fullSquad,
    };
  }

  try {
    const customClub = await Storage.getCustomClubSquad(selectedValue);
    if (customClub && Array.isArray(customClub.squad) && customClub.squad.length > 0) {
      const allPlayers = customClub.squad;
      organizeSquadGroups(allPlayers);
      const oppTitulares = allPlayers.filter(
        (p) => p.status === "titular" && p.group !== "B",
      );
      const principalReservas = allPlayers
        .filter((p) => p.group !== "B" && p.status !== "titular")
        .sort(comparePlayers);
      const activeList = [...oppTitulares, ...principalReservas].slice(0, 11);
      const len = activeList.length > 0 ? activeList.length : 11;
      let resolvedName = customClub.name;
      if (!resolvedName) {
        const list = await Storage.getTeamsList();
        resolvedName = list.find((t) => t.file === selectedValue)?.name || "Adversário Desconhecido";
      }
      return {
        name: resolvedName,
        coach: resolveClubCoach(resolvedName, customClub),
        atk:
          activeList.reduce(
            (sum, p) => sum + ((p.stats?.fin ?? 65) + (p.stats?.vel ?? 65)) / 2,
            0,
          ) / len,
        def:
          activeList.reduce(
            (sum, p) => sum + ((p.stats?.def ?? 65) + (p.stats?.fis ?? 65)) / 2,
            0,
          ) / len,
        squad: activeList,
        fullSquad: allPlayers,
      };
    }

    const res = await fetch("data/teams/" + selectedValue, {
      cache: "no-store",
    });
    if (res.ok) {
      const oppData = await res.json();
      const allPlayers = oppData.squad || [];
      organizeSquadGroups(allPlayers);
      const oppTitulares = allPlayers.filter(
        (p) => p.status === "titular" && p.group !== "B",
      );
      const principalReservas = allPlayers
        .filter((p) => p.group !== "B" && p.status !== "titular")
        .sort(comparePlayers);
      const activeList = [...oppTitulares, ...principalReservas].slice(0, 11);
      const len = activeList.length > 0 ? activeList.length : 11;
      const oppName =
        oppData.matchInfo?.home ||
        oppData.matchInfo?.away ||
        "Adversário Desconhecido";

      return {
        name: oppName,
        coach: resolveClubCoach(oppName, oppData),
        atk:
          activeList.reduce(
            (sum, p) => sum + ((p.stats?.fin ?? 65) + (p.stats?.vel ?? 65)) / 2,
            0,
          ) / len,
        def:
          activeList.reduce(
            (sum, p) => sum + ((p.stats?.def ?? 65) + (p.stats?.fis ?? 65)) / 2,
            0,
          ) / len,
        squad: activeList,
        fullSquad: allPlayers,
      };
    }
  } catch (e) {
    console.error("Erro ao carregar o arquivo:", e);
  }

  const fallbackSquad = synthesizeOpponentSquad("Adversário", 65);
  return {
    name: "Adversário (Erro de Leitura)",
    coach: resolveClubCoach("Adversário"),
    atk: 65,
    def: 65,
    squad: fallbackSquad.filter((p) => p.status === "titular"),
    fullSquad: fallbackSquad,
  };
}

export function getTeamAtk(activePlayers) {
  const onPitch = (activePlayers || []).filter((p) => p && !p.isExpelled);
  if (onPitch.length === 0) return 10;
  return (
    (onPitch.reduce((sum, p) => {
      const baseAtk = (p.stats?.fin ?? 50) * 0.6 + (p.stats?.vel ?? 50) * 0.4;
      const staminaMult = 0.5 + (p.currentStamina ?? 100) / 200;
      return sum + baseAtk * staminaMult;
    }, 0) /
      onPitch.length) *
    (onPitch.length / 11)
  );
}

export function getTeamDef(activePlayers) {
  const onPitch = (activePlayers || []).filter((p) => p && !p.isExpelled);
  if (onPitch.length === 0) return 10;
  return (
    (onPitch.reduce((sum, p) => {
      const s = p.stats || {};
      const baseDef = isGoalkeeper(p)
        ? ((s.ref ?? 70) + (s.pos ?? 70) + (s.alc ?? 70)) / 3
        : (s.def ?? 50) * 0.7 + (s.fis ?? 50) * 0.3;
      const staminaMult = 0.5 + (p.currentStamina ?? 100) / 200;
      return sum + baseDef * staminaMult;
    }, 0) /
      onPitch.length) *
    (onPitch.length / 11)
  );
}

export function degradeStamina(
  players,
  isHome,
  homeFitnessTracker,
  staminaDrainFactor = 1.0,
) {
  (players || [])
    .filter((p) => p && !p.isExpelled)
    .forEach((p) => {
      const isGK = isGoalkeeper(p);
      const sta = p.stats?.sta || p.stats?.stm || (isGK ? 90 : 75);

      let loss = ((100 - sta) * 0.03 + 0.4) * staminaDrainFactor;
      if (isGK) loss = loss * 0.02;

      p.currentStamina = Math.max(5, (p.currentStamina ?? 100) - loss);
      if (isHome && homeFitnessTracker)
        homeFitnessTracker[p.id] = p.currentStamina;
    });
}
