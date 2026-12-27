// Narração da partida: só texto, nenhuma regra de jogo.
//
// Cada lista abaixo tem TIPOS de lance e cada tipo tem algumas frases. O tipo sai
// de um único sorteio do RNG da partida, na mesma ordem de sempre, porque ele
// decide coisa de jogo (falta e rebote não têm assistência, "no escanteio" conta
// escanteio). A frase dentro do tipo sai de um baralho próprio, que não gasta
// sorteio da partida e só repete depois de usar todas.
//
// Ao escrever frase nova: não invente o que o motor não sabe (perna, distância
// exata) e mantenha as palavras que o simCore lê: "cobrança de falta" e "rebote"
// (sem assistência), "no escanteio", "pra escanteio", "trave", "GOOO".
import { createRNG } from "../core/rng.js";
export const goalPhrases = [
  [
    "GOOOOOOOOOOOOOOOOOOOL! É NOSSO! Uma pintura de {player}! Bateu com carinho e estufou a rede! Que golaço!",
    "GOOOOOOOOOOOOL! Pode emoldurar! {player} coloca onde a coruja dorme e a torcida vem abaixo!",
    "GOOOOOOOOOOOOL! {player} resolve do jeito mais bonito que tem! Golaço para rever muitas vezes!",
    "GOOOOOOOOOOOOL! Que categoria de {player}! A bola sai do pé e já sai com endereço!",
  ],
  [
    "GOOOOOOOL! {player} manda um foguete de fora da área e a coruja dorme! Golaço espetacular!",
    "GOOOOOOOL! De longe! {player} arrisca de fora da área e a bola morre no canto!",
    "GOOOOOOOL! Deram espaço, {player} soltou o pé da intermediária e balançou a rede!",
    "GOOOOOOOL! Pancada de {player} de fora da área! O goleiro voou e só viu a bola passar!",
  ],
  [
    "GOOOOOOOL! Cruzamento na medida e {player} sobe mais que a zaga para testar pro fundo do gol!",
    "GOOOOOOOL! Bola na área, {player} ganha pelo alto e cabeceia firme, no chão, como manda o manual!",
    "GOOOOOOOL! O cruzamento vem no segundo pau e {player} aparece sozinho para completar de cabeça!",
    "GOOOOOOOL! {player} antecipa a marcação na primeira trave e desvia o cruzamento para a rede!",
  ],
  [
    "GOOOOOOOL! Sobrou o rebote na pequena área e {player} não perdoa!",
    "GOOOOOOOL! Bate e rebate, o rebote cai nos pés de {player} e aí é só empurrar!",
    "GOOOOOOOL! O goleiro dá rebote e {player} chega antes de todo mundo!",
    "GOOOOOOOL! Faro de gol! {player} acredita no lance, pega o rebote e guarda!",
  ],
  [
    "GOOOOOOOL! Linda jogada coletiva, a bola chega limpa e {player} só tem o trabalho de empurrar pro fundo do gol!",
    "GOOOOOOOL! Toque, passa, toque! A defesa se perde e {player} fecha a jogada!",
    "GOOOOOOOL! Tabela de cinema na entrada da área e {player} conclui no contrapé do goleiro!",
    "GOOOOOOOL! O time troca passes até achar a brecha e {player} finaliza com a meta escancarada!",
  ],
  [
    "GOOOOOOOL! {player} limpa a marcação com frieza e toca na saída do goleiro! Que categoria!",
    "GOOOOOOOL! {player} dispara nas costas da zaga e desloca o goleiro com um toque!",
    "GOOOOOOOL! Cara a cara, {player} espera o goleiro cair e rola para o outro lado!",
    "GOOOOOOOL! {player} corta o primeiro, corta o segundo e bate cruzado para marcar!",
  ],
  [
    "GOOOOOOOL! {player} solta uma bomba que ainda desvia na zaga antes de entrar! Sorte de campeão!",
    "GOOOOOOOL! O chute de {player} pega na zaga, engana o goleiro e entra! Vale do mesmo jeito!",
    "GOOOOOOOL! {player} chuta no meio do bolo, a bola desvia e morre no fundo da rede!",
  ],
  [
    "GOOOOOOOL! Cobrança de falta magistral de {player}! A bola faz a curva e entra no ângulo!",
    "GOOOOOOOL! Cobrança de falta perfeita! {player} tira da barreira e tira do goleiro!",
    "GOOOOOOOL! Silêncio, autorização, cobrança de falta de {player}... e a rede balança!",
  ],
];

export const goalWithDisadvantagePhrases = [
  [
    "GOOOOOOOOOOOOOOOOOOOL! É NOSSO! MESMO COM UM A MENOS! {player} tira um coelho da cartola e incendeia a torcida!",
    "GOOOOOOOOOOOOL! Quem disse que falta gente? Com um a menos, {player} aparece e resolve!",
  ],
  [
    "GOL HEROICO! GOOOOOOOL! O time se supera com um a menos e {player} guarda no fundo das redes!",
    "GOOOOOOOL! Que entrega! Em desvantagem numérica, {player} acha forças para marcar!",
  ],
  [
    "CONTRA TUDO E CONTRA TODOS! GOOOOOL! {player} marca um gol que vale por dois!",
    "GOOOOOOOL! Um contra-ataque, uma chance, um gol! {player} castiga mesmo com o time reduzido!",
  ],
];

export const goalWithAdvantagePhrases = [
  [
    "GOOOOOOOOOOOOOOOOOOOL! É NOSSO! Aproveitando a vantagem numérica, {player} acha espaço e não perdoa!",
    "GOOOOOOOOOOOOL! O jogador a mais faz diferença: {player} recebe livre e marca!",
  ],
  [
    "GOOOOOOOL! Com um a mais o campo fica grande! {player} bota a bola na casinha!",
    "GOOOOOOOL! O time roda a bola, abre a defesa desfalcada e {player} completa!",
  ],
  [
    "GOOOOOOOL! {player} aproveita o buraco na zaga desfalcada e balança a rede!",
    "GOOOOOOOL! Pressão até a defesa ceder! {player} faz valer a superioridade em campo!",
  ],
];

const missPhrases = [
  [
    "Peeeeeeeeerdeu! {player} recebe em excelente condição, prepara o canhão, mas a bola passa tirando tinta da trave!",
    "Por centímetros! {player} bate colocado e a bola lambe a trave antes de sair!",
    "Quase! {player} finaliza no cantinho e a trave só vê a bola passar!",
  ],
  [
    "Uuuuh! {player} faz linda jogada individual, chuta cruzado e a bola raspa a trave!",
    "{player} deixa a marcação para trás e bate cruzado... a bola passa rente à trave!",
    "Que arrancada de {player}! Faltou só o capricho: a bola tira a trave de raspão e sai!",
  ],
  [
    "Inacreditável! {player} na cara do gol, tentou encobrir o goleiro e mandou pra fora!",
    "Não pode perder! {player} fica frente a frente com o goleiro e chuta pra fora!",
    "A torcida já levantava! {player} escolhe o canto, erra o alvo e manda pra fora!",
  ],
  [
    "Que perigo! {player} solta uma bomba e a bola passa assustando o goleiro!",
    "{player} pega de primeira e a bola passa assustando! Faltou pouco!",
    "Chute venenoso de {player}! A bola faz uma curva e passa assustando a defesa!",
  ],
  [
    "Isolou! {player} pegou muito embaixo na bola e mandou lá na arquibancada!",
    "{player} encheu o pé e a bola foi parar na arquibancada! Tinha opção de passe.",
    "Pegou mal! {player} tenta de longe e manda na arquibancada.",
  ],
  [
    "NA TRAAAAAAAAVE! {player} solta o grito de gol, mas o poste salva o adversário!",
    "NO TRAVESSÃO! {player} bate forte e a bola explode no travessão! Que azar!",
    "NA TRAVE! O chute de {player} beija o poste e a zaga afasta de qualquer jeito!",
  ],
];

export const savePhrases = [
  [
    "ESPALMAAAAAAA {goleiro}! {oppAttacker} apareceu cara a cara, mandou o petardo e o nosso camisa 1 voa bonito!",
    "ESPALMAAAAAAA {goleiro}! {oppAttacker} bateu com endereço certo, mas o endereço tinha dono!",
    "{goleiro} espalma! {oppAttacker} já corria para comemorar!",
  ],
  [
    "MILAGRE DE {goleiro}! Reflexo de gato para defender a cabeçada à queima-roupa de {oppAttacker}!",
    "MILAGRE! {oppAttacker} testa para baixo e {goleiro} tira em cima da linha!",
    "É milagre que chama? {oppAttacker} cabeceia sozinho e {goleiro} busca!",
  ],
  [
    "GIGANTE {goleiro}! Fechou o ângulo e bloqueou o chute venenoso de {oppAttacker}!",
    "GIGANTE {goleiro}! Sai do gol na hora certa e abafa a finalização de {oppAttacker}!",
    "{goleiro} fica gigante na frente de {oppAttacker} e salva o time!",
  ],
  [
    "Defesaça! {goleiro} se estica todo e vai buscar a bola no cantinho após o chute de {oppAttacker}!",
    "Defesaça de {goleiro}! O chute de {oppAttacker} ia direto no cantinho!",
    "Que defesaça! {oppAttacker} bate de longe, a bola pega efeito e {goleiro} chega nela!",
  ],
  [
    "O NOME DELE É {goleiro}! Uma defesa que vale como um gol em cima de {oppAttacker}!",
    "{goleiro}, {goleiro}, {goleiro}! Defesa que vale o ingresso no chute de {oppAttacker}!",
    "Defesa que vale três pontos! {goleiro} diz não para {oppAttacker}!",
  ],
];

export const awayGoalPhrases = [
  [
    "GOOOOOOOL do {awayTeam}. Cochilo da nossa defesa e {oppAttacker} não perdoa!",
    "GOOOOOOOL do {awayTeam}. Erramos na saída, {oppAttacker} agradece e marca.",
    "GOOOOOOOL do {awayTeam}. A zaga parou pedindo falta, {oppAttacker} seguiu e fez.",
  ],
  [
    "GOOOOOOOL... Que ducha de água fria. {oppAttacker} ganha na corrida e chuta cruzado pra marcar.",
    "GOOOOOOOL do {awayTeam}. {oppAttacker} aparece nas costas da nossa zaga e toca na saída do goleiro.",
    "GOOOOOOOL do {awayTeam}. Contra-ataque rápido, {oppAttacker} chega na frente e conclui.",
  ],
  [
    "GOOOOOOOL! Falha na marcação e {oppAttacker} sobe sozinho no escanteio para balançar a nossa rede.",
    "GOOOOOOOL do {awayTeam}. Bola parada: {oppAttacker} ganha de todo mundo no escanteio e cabeceia para a rede.",
    "GOOOOOOOL do {awayTeam}. Ninguém acompanhou {oppAttacker} no escanteio e o castigo veio.",
  ],
  [
    "GOOOOOOOL! Um balaço de {oppAttacker} de muito longe, sem chances para o nosso goleiro.",
    "GOOOOOOOL do {awayTeam}. {oppAttacker} acerta um chutaço de fora da área. Difícil culpar alguém.",
    "GOOOOOOOL do {awayTeam}. Demos espaço na intermediária e {oppAttacker} mandou no ângulo.",
  ],
  [
    "SILÊNCIO NA TORCIDA! {oppAttacker} marca um belo gol para o {awayTeam}.",
    "GOOOOOOOL do {awayTeam}. Bonita jogada de {oppAttacker}, é preciso reconhecer.",
    "GOOOOOOOL do {awayTeam}. {oppAttacker} faz fila na nossa defesa e bate sem chance.",
  ],
];

export const awayGoalWithDisadvantagePhrases = [
  [
    "GOOOOOOOL do {awayTeam}! Mesmo com um a menos, eles encontram um contra-ataque mortal com {oppAttacker}!",
    "GOOOOOOOL do {awayTeam}. Com um a mais, nosso time se abriu e {oppAttacker} castigou.",
  ],
  [
    "Inacreditável... Tomamos gol de um time com jogador a menos. {oppAttacker} marca para o {awayTeam}.",
    "GOOOOOOOL do {awayTeam}. Eles têm um a menos e quem marca é {oppAttacker}. Difícil de explicar.",
  ],
];

export const awayGoalWithAdvantagePhrases = [
  [
    "GOOOOOOOL. O {awayTeam} aproveita nossa desvantagem numérica e {oppAttacker} marca.",
    "GOOOOOOOL do {awayTeam}. Faltou perna para cobrir o espaço e {oppAttacker} entrou livre.",
  ],
  [
    "A pressão de ter um a menos pesou... {oppAttacker} bota pra dentro. É gol do {awayTeam}.",
    "GOOOOOOOL do {awayTeam}. O time resistia com um a menos, até {oppAttacker} achar a brecha.",
  ],
];

export const oppSavePhrases = [
  [
    "DEFENDEU {goleiro}! {player} finaliza bem, mas o paredão adversário faz grande defesa!",
    "DEFENDEU {goleiro}! {player} caprichou no canto e o goleiro foi junto!",
    "Defendeu! {player} bate firme e {goleiro} aparece no lugar certo!",
    "Grande defesa de {goleiro}! {player} põe a mão na cabeça!",
  ],
  [
    "MILAGRE DE {goleiro}! {player} tinha o gol aberto, mas o arqueiro operou um milagre!",
    "MILAGRE DE {goleiro}! A bola de {player} ia entrando e sai na ponta dos dedos!",
    "Só milagre para tirar essa! {player} chuta à queima-roupa e {goleiro} defende com o pé!",
    "MILAGRE! {goleiro} cai, levanta e ainda impede o gol de {player}!",
  ],
  [
    "ESPALMAAAAAAA {goleiro}! Chute forte de {player} e a bola vai pra escanteio.",
    "{goleiro} espalma o chute de {player} por cima e a bola vai pra escanteio.",
    "{player} solta a bomba, {goleiro} espalma e a bola vai pra escanteio.",
  ],
  [
    "GIGANTE {goleiro}! O camisa 1 sai fechando o ângulo e impede o gol de {player}!",
    "GIGANTE {goleiro}! {player} invade a área e encontra um muro pela frente!",
    "{goleiro} cresce, fica gigante e abafa a chance de {player}!",
  ],
];

// Lances que o motor narra sem sortear nada: a variação sai só do baralho.
const LINES = {
  kickoff: [
    "Autoriza o árbitro! Rola a pelota para {home} e {away}!",
    "Autoriza o árbitro! {home} e {away} em campo, começa o jogo!",
    "Autoriza o árbitro! Bola em jogo e olho no relógio: são noventa minutos pela frente!",
  ],
  secondHalf: [
    "Rola de novo a bola! Começa a etapa complementar!",
    "Rola de novo a bola! Agora é a etapa complementar: 45 minutos para decidir!",
  ],
  offside: [
    "Saiu antes da hora.",
    "A linha de defesa subiu na hora certa.",
    "Passe atrasado, posição irregular.",
    "Por muito pouco.",
    "A zaga levantou o braço e o assistente concordou.",
  ],
  cornerWon: [
    "Escanteio para o nosso time! Os zagueiros sobem para a área.",
    "Escanteio para o nosso time! A pressão continua.",
    "Escanteio para o nosso time! Boa chance na bola parada.",
    "Escanteio para o nosso time! A área vai enchendo.",
  ],
  cornerDeflected: [
    "A defesa adversária corta pela linha de fundo: vai pra escanteio!",
    "Cruzamento bloqueado, a bola vai pra escanteio!",
    "O zagueiro chega no carrinho e a bola vai pra escanteio!",
    "Pressão nossa pelo lado: a bola bate na marcação e vai pra escanteio!",
  ],
  oppCornerDeflected: [
    "Nossa zaga desvia pela linha de fundo! Escanteio para o {away}.",
    "Corte importante da nossa defesa. Escanteio para o {away}.",
    "Nossa marcação trava o cruzamento. Escanteio para o {away}.",
    "Bola perigosa na nossa área, a defesa tira como dá. Escanteio para o {away}.",
  ],
  oppCornerSaved: [
    "A bola ainda sai pela linha de fundo. Escanteio para o {away}.",
    "No desvio, a bola se perde pela linha de fundo. Escanteio para o {away}.",
    "O perigo continua: escanteio para o {away}.",
  ],
  oppMiss: [
    "{player} arrisca pelo {away}, mas a bola sai pela linha de fundo.",
    "{player} chuta torto e a bola se perde pela linha de fundo. Respira a nossa defesa.",
    "Chegada do {away} com {player}, que manda por cima e pela linha de fundo.",
    "{player} tenta de primeira e pega mal. Tiro de meta para o nosso time.",
    "Nosso goleiro só acompanha com os olhos: o chute de {player} vai pela linha de fundo.",
    "{player} finaliza apertado pela marcação, pela linha de fundo.",
  ],
  foul: [
    "Falta de {player}. O árbitro só conversa.",
    "{player} chega um pouco atrasado e comete a falta. Sem cartão.",
    "Falta de {player} no meio do caminho, para matar a jogada. Passou sem cartão.",
    "O juiz marca falta de {player}. Reclamação de um lado, bronca do outro e segue o jogo.",
    "{player} segura pela camisa: falta marcada, sem cartão.",
  ],
  oppFoul: [
    "Falta para o nosso time! {player}, do {away}, leva só uma advertência verbal.",
    "{player} derruba o nosso jogador: falta. O árbitro deixa o cartão no bolso.",
    "Falta de {player}, do {away}. Bola parada para o nosso time.",
    "{player} para a jogada com falta. Sem cartão, mas ficou o aviso.",
  ],
  yellow: [
    "CARTÃO AMARELO! {player} chega atrasado na marcação e é advertido pelo juiz.",
    "Amarelo para {player}! Falta dura no meio-campo e o árbitro não perdoa.",
    "{player} leva amarelo por parar o contra-ataque. Agora é jogar com cuidado.",
    "Cartão amarelo para {player}, que ainda reclama da marcação.",
  ],
  oppYellow: [
    "Falta tática de {player} do {away}, que recebe o cartão amarelo.",
    "Amarelo para {player}, do {away}! Entrada forte e punição justa.",
    "{player}, do {away}, parou o nosso ataque com falta e vai para o caderninho.",
  ],
  tired: [
    "{player} parece exausto em campo, respirando ofegante após uma sequência intensa.",
    "{player} parece exausto: mãos na cintura e pouca volta para marcar.",
    "{player} parece exausto. O banco pode ser uma boa ideia.",
  ],
  oppSub: [
    "SUBSTITUIÇÃO NO ADVERSÁRIO: Sai {out} para a entrada de {in}.",
    "SUBSTITUIÇÃO NO ADVERSÁRIO: Sai {out} e entra {in}. O banco deles se mexe.",
    "SUBSTITUIÇÃO NO ADVERSÁRIO: Sai {out}, sangue novo com {in}.",
  ],
  halfWin: ["Vantagem nossa no intervalo.", "Vamos para o vestiário na frente.", "Bom primeiro tempo: o placar é nosso."],
  halfDraw: ["Tudo igual no intervalo.", "Jogo aberto, tudo por decidir.", "Ninguém leva vantagem para o vestiário."],
  halfLoss: ["Hora de conversar no vestiário: estamos atrás.", "O placar é deles, por enquanto.", "Quinze minutos para achar uma solução."],
  endBigWin: ["Que atuação! Goleada para guardar.", "Passeio do nosso time, do começo ao fim."],
  endWin: ["Vitória nossa!", "Três toques no apito e festa da nossa torcida!", "Resultado garantido, vitória no bolso!"],
  endDraw: ["Tudo igual no fim.", "Empate no placar e cada um conta a sua versão.", "Ninguém conseguiu desatar o nó."],
  endLoss: ["Derrota dura.", "Não foi hoje.", "Fica a lição para a próxima partida."],
  endBigLoss: ["Jogo para esquecer. O adversário mandou na partida.", "Placar pesado, vai ter conversa séria no vestiário."],
};

export const homeCornerOutcomes = [
  [
    "Cobrança na área... A zaga adversária sobe mais alto e afasta o perigo!",
    "Cobrança no meio da área e a defesa rebate de cabeça!",
    "A cobrança vem baixa e o primeiro zagueiro corta.",
  ],
  [
    "Cruzamento fechado, mas o goleiro sai de soco e resolve a situação.",
    "O goleiro deles sai bem, sobe no meio de todo mundo e fica com a bola.",
    "Bola na pequena área, trombada, e o goleiro consegue socar para longe.",
  ],
  [
    "A bola viaja na área, passa por todo mundo e sai em tiro de meta.",
    "Cobrança longa demais: ninguém alcança e é tiro de meta.",
    "Faltou alguém no segundo pau! A bola cruza a área e sai em tiro de meta.",
  ],
  [
    "Desvio de cabeça na primeira trave, mas a bola vai por cima do gol! Tiro de meta.",
    "Cabeçada na altura da primeira trave e por cima! Subiu bem, mas faltou direção.",
  ],
];
export const awayCornerOutcomes = [
  ["Cobrança perigosa... Nossa zaga afasta de cabeça!", "Nossa defesa ganha pelo alto e alivia.", "Bate, rebate e a nossa zaga tira da área!"],
  ["Cruzamento na área, mas o goleiro sobe firme e segura a bola.", "Nosso goleiro sai do gol com autoridade e encaixa.", "Bola no meio da área e o nosso goleiro resolve com um soco."],
  ["A bola cruza toda a extensão da grande área e se perde pela linha de fundo.", "Ninguém deles alcança e a bola sai pela linha de fundo. Que susto!"],
  ["Cabeçada do ataque adversário, mas a bola vai sem perigo por cima da meta.", "Eles ganham pelo alto, mas a cabeçada sai fraca e por cima."],
];

/**
 * O que o gol muda no jogo, com o placar na ordem da tela. us/them já com o gol.
 * wasBehind: quem marcou já esteve atrás no placar nesta partida.
 */
export function goalContext({ us, them, scorer, scorerGoals = 1, wasBehind = false, minute = 0, board }) {
  const lead = us - them;
  let what;
  if (lead === 0) what = "Tudo igual";
  else if (lead < 0) what = "Desconta";
  else if (lead === 1) what = us === 1 ? "Abre o placar" : wasBehind ? "É a virada" : "De novo na frente";
  else if (lead >= 4) what = "Goleada";
  else what = "Amplia a vantagem";
  if (minute >= 85 && lead >= 0 && lead <= 1) what += " no fim do jogo";
  const count = scorerGoals === 2 ? ` Segundo gol de ${scorer} na partida.` : scorerGoals === 3 ? ` É o terceiro de ${scorer}: pode pedir a bola do jogo!` : scorerGoals > 3 ? ` Já são ${scorerGoals} gols de ${scorer}!` : "";
  return ` ${what}: ${board}.${count}`;
}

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

// Baralho de frases por partida: gerador próprio (derivado da semente), então a
// mesma semente conta a mesma história e o RNG da partida não anda.
const _decksByRng = new WeakMap();
function drawVariant(rng, variants) {
  if (!rng || typeof rng !== "object") return variants[0];
  let deck = _decksByRng.get(rng);
  if (!deck) {
    deck = { rngs: new Map(), left: new Map(), last: new Map() };
    _decksByRng.set(rng, deck);
  }
  let left = deck.left.get(variants);
  if (!left?.length) {
    // Um gerador por lista: narrar um lance não muda a frase dos outros.
    let own = deck.rngs.get(variants);
    if (!own) {
      let h = 0x4e415252;
      for (const ch of variants[0]) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
      own = createRNG(((rng.seed ?? 0) ^ h) >>> 0);
      deck.rngs.set(variants, own);
    }
    left = variants.map((_, i) => i);
    for (let i = left.length - 1; i > 0; i--) {
      const j = Math.floor(own.next() * (i + 1));
      [left[i], left[j]] = [left[j], left[i]];
    }
    // Baralho novo não começa pela última frase do anterior.
    if (left.length > 1 && left.at(-1) === deck.last.get(variants)) left.reverse();
    deck.left.set(variants, left);
  }
  const idx = left.pop();
  deck.last.set(variants, idx);
  return variants[idx];
}

const fill = (phrase, vars) => {
  let out = phrase;
  for (const [key, value] of Object.entries(vars || {})) out = out.replaceAll(`{${key}}`, () => String(value ?? ""));
  return out;
};

/** Sorteia o tipo (um sorteio da partida) e devolve uma frase dele. */
export const getRandomPhrase = (arr, vars, rng = null, key) => {
  const kind = pickNoRepeat(rng, arr, key);
  return fill(Array.isArray(kind) ? drawVariant(rng, kind) : kind, vars);
};

/** Frase de um lance sem sorteio da partida. rng só identifica a partida. */
export const say = (key, vars, rng) => fill(drawVariant(rng, LINES[key]), vars);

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
