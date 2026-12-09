// Dicionário Dinâmico de Narração Esportiva - Versão Premium
import { createRNG } from "../core/rng.js";
const goalPhrases = [
  "GOOOOOOOOOOOOOOOOOOOL! É NOSSO! Uma pintura de {player}! Bateu na bola com um carinho enorme e estufou a rede adversária! Que golaço!",
  "GOOOOOOOL! {player} manda um foguete de fora da área e a coruja dorme! Golaço espetacular!",
  "GOOOOOOOL! Cruzamento na medida e {player} sobe mais que a zaga para testar pro fundo do gol!",
  "GOOOOOOOL! Sobrou o rebote na pequena área e o matador {player} não perdoa!",
  "GOOOOOOOL! Linda jogada coletiva, a bola chega limpa e {player} só tem o trabalho de empurrar pro fundo do gol!",
  "GOOOOOOOL! {player} limpa a marcação com frieza e toca na saída do goleiro! Que categoria!",
  "GOOOOOOOL! {player} solta uma bomba que ainda desvia na zaga antes de entrar! Sorte de campeão!",
  "GOOOOOOOL! Cobrança de falta magistral de {player}! A bola faz a curva e entra no ângulo!",
];

const goalWithDisadvantagePhrases = [
  "GOOOOOOOOOOOOOOOOOOOL! É NOSSO! MESMO COM UM A MENOS! {player} tira um coelho da cartola e incendeia a torcida!",
  "GOL HERÓICO! GOOOOOOOL! O time se supera com um a menos e {player} guarda no fundo das redes!",
  "CONTRA TUDO E CONTRA TODOS! GOOOOOL! {player} marca um gol que vale por dois!",
];

const goalWithAdvantagePhrases = [
  "GOOOOOOOOOOOOOOOOOOOL! É NOSSO! Aproveitando a vantagem numérica, {player} acha espaço e não perdoa!",
  "GOOOOOOOL! Com um homem a mais fica fácil! {player} bota a bola na casinha!",
  "MASSACRE! {player} aproveita o buraco na zaga e marca mais um!",
];

const missPhrases = [
  "Peeeeeeeeerdeu! {player} recebe em excelente condição, prepara o canhão, mas a bola passa tirando tinta da trave!",
  "Uuuuh! {player} faz linda jogada individual, chuta cruzado e a bola raspa a trave!",
  "Inacreditável! {player} na cara do gol, tentou encobrir o goleiro e mandou pra fora!",
  "Que perigo! {player} solta uma bomba e a bola passa assustando o goleiro!",
  "Isolou! {player} pegou muito embaixo na bola e mandou lá na arquibancada!",
  "NA TRAAAAAAAAVE! {player} solta o grito de gol, mas o poste salvou o adversário!",
];

const savePhrases = [
  "ESPAAAAAAAAAAAAAAALMA {goleiro}! {oppAttacker} apareceu cara a cara, mandou o petardo e o nosso camisa 1 voa bonito!",
  "MILAGRE DE {goleiro}! Reflexo de gato para defender a cabeçada à queima-roupa de {oppAttacker}!",
  "GIGANTE {goleiro}! Fechou o ângulo e bloqueou o chute venenoso de {oppAttacker}!",
  "Defesaça! {goleiro} se estica todo e vai buscar a bola no cantinho após o chute de {oppAttacker}!",
  "O NOME DELE É {goleiro}! Uma defesa que vale como um gol em cima de {oppAttacker}!",
];

const awayGoalPhrases = [
  "GOOOOOOOOOOOOOOOOOOOL! É do {awayTeam}! Cochilo da nossa defesa e {oppAttacker} não perdoa!",
  "GOOOOOOOL... Que ducha de água fria. {oppAttacker} ganha na corrida e chuta cruzado pra marcar.",
  "GOOOOOOOL! Falha na marcação e {oppAttacker} sobe sozinho no escanteio para balançar a nossa rede.",
  "GOOOOOOOL! Um balaço de {oppAttacker} de muito longe, sem chances para o nosso goleiro.",
  "SILÊNCIO NO ESTÁDIO! {oppAttacker} marca um belo gol para o {awayTeam}.",
];

const awayGoalWithDisadvantagePhrases = [
  "GOOOOOOOOOOOOOOOOOOOL! É do {awayTeam}! Mesmo com um a menos, eles encontram um contra-ataque mortal!",
  "Inacreditável... Tomamos gol de um time com jogador a menos. {oppAttacker} marca para o {awayTeam}.",
];

const awayGoalWithAdvantagePhrases = [
  "GOOOOOOOOOOOOOOOOOOOL! O {awayTeam} aproveita nossa desvantagem numérica e {oppAttacker} marca.",
  "A pressão de ter um a menos pesou... {oppAttacker} bota pra dentro. É gol do {awayTeam}.",
];

const oppSavePhrases = [
  "DEFENDEU {goleiro}! {player} finaliza bem, mas o paredão adversário faz grande defesa!",
  "MILAGRE DE {goleiro}! {player} tinha o gol aberto, mas o arqueiro operou um milagre!",
  "ESPALMA {goleiro}! Chute forte de {player} e a bola vai pra escanteio.",
  "GIGANTE {goleiro}! O camisa 1 sai fechando o ângulo e impede o gol de {player}!",
];

// Última frase usada por lista, presa à instância de RNG da partida: evita a
// mesma frase duas vezes seguidas sem consumir sorteios extras do RNG (a
// sequência com a mesma semente continua idêntica) e sem vazar estado entre
// partidas diferentes.
const _lastPickByRng = new WeakMap();

/**
 * Sorteia um item de `arr` com `rng` evitando repetir o último item escolhido
 * para a mesma `key` nesta partida. Usa exatamente UMA chamada a rng.next().
 */
export const pickNoRepeat = (rng, arr, key) => {
  if (!Array.isArray(arr) || arr.length === 0) return undefined;
  const r = rng || createRNG();
  let idx = Math.floor(r.next() * arr.length);
  if (arr.length > 1 && rng && typeof rng === "object") {
    let memo = _lastPickByRng.get(rng);
    if (!memo) {
      memo = new Map();
      _lastPickByRng.set(rng, memo);
    }
    const memoKey = key ?? arr;
    if (memo.get(memoKey) === idx) idx = (idx + 1) % arr.length;
    memo.set(memoKey, idx);
  }
  return arr[idx];
};

export const getRandomPhrase = (arr, vars, rng = null) => {
  let phrase = pickNoRepeat(rng, arr);
  for (const [key, value] of Object.entries(vars || {})) {
    phrase = phrase.replaceAll(`{${key}}`, () => String(value ?? ""));
  }
  return phrase;
};

export const getHomeGoalPhrase = (playerName, homeReds, awayReds, rng = null) => {
  if (homeReds > awayReds)
    return getRandomPhrase(goalWithDisadvantagePhrases, { player: playerName }, rng);
  if (homeReds < awayReds)
    return getRandomPhrase(goalWithAdvantagePhrases, { player: playerName }, rng);
  return getRandomPhrase(goalPhrases, { player: playerName }, rng);
};

export const getAwayGoalPhrase = (
  awayTeamName,
  oppAttackerName,
  awayReds,
  homeReds,
  rng = null,
) => {
  if (awayReds > homeReds)
    return getRandomPhrase(
      awayGoalWithDisadvantagePhrases,
      {
        awayTeam: awayTeamName,
        oppAttacker: oppAttackerName,
      },
      rng,
    );
  if (awayReds < homeReds)
    return getRandomPhrase(
      awayGoalWithAdvantagePhrases,
      {
        awayTeam: awayTeamName,
        oppAttacker: oppAttackerName,
      },
      rng,
    );
  return getRandomPhrase(
    awayGoalPhrases,
    {
      awayTeam: awayTeamName,
      oppAttacker: oppAttackerName,
    },
    rng,
  );
};

export const getOppSavePhrase = (playerName, goleiroName, rng = null) =>
  getRandomPhrase(oppSavePhrases, { player: playerName, goleiro: goleiroName }, rng);
export const getMissPhrase = (playerName, rng = null) =>
  getRandomPhrase(missPhrases, { player: playerName }, rng);
export const getSavePhrase = (goleiroName, oppAttackerName, rng = null) =>
  getRandomPhrase(
    savePhrases,
    {
      goleiro: goleiroName,
      oppAttacker: oppAttackerName,
    },
    rng,
  );
