# Elencos dos outros clubes

As negociações do usuário valem para os dois lados: quem ele vende joga pelo comprador, quem ele compra sai do outro time e o emprestado atua no outro clube até voltar. A cada janela, os outros clubes também compram e vendem entre si.

Feito em `feat/elencos-rivais`, a partir de `feat/integracao-telas` (f360586).

## Como funciona

O save guarda só as mudanças, em `coach.clubMoves`, aplicadas por cima do elenco original na leitura. Por isso vale igual na Base Padrão (que não grava os outros clubes) e na base atualizada, e é gravado junto com o dinheiro do negócio.

`coach.clubMoves = { schema: 1, seq, rev, out, in }`

- `out`: quem saiu, `{ file, club, id, name, movedFrom }`. `movedFrom` só existe em quem o mundo já tinha movido antes de você comprar. Se a base for renumerada, vale o nome.
- `in`: quem chegou, `{ file, club, player, dealId, loan, since }`. Os ids vão de 700001 em diante.
- `fees`: dinheiro dos seus negócios na verba do outro clube.
- `rev`: sobe a cada mudança. Para cache, use `rostersKey()`, que inclui o mundo.

| Arquivo | Papel |
| --- | --- |
| `script/core/clubMoves.js` | Regras puras: `movePlayer`, `endLoan`, `applyMoves`, `findClubFile` |
| `script/core/clubRosters.js` | Leitura: `loadClubRoster(file)`, `pickBuyerClub`, `syncClubRosters` |
| `script/core/worldMarket.js` | Regras do mercado entre os outros clubes, sem DOM e sem Storage |
| `script/core/clubAging.js` | Idade, evolução, aposentadoria e jovens dos outros clubes, sem DOM e sem Storage |
| `data/youthNames.json` | Nomes por nacionalidade para os jovens, gerado junto com o `worldIndex.json` |
| `data/worldIndex.json` | Resumo dos 739 elencos, gerado por `npm run build:world-index` (o `update_all.js` já gera) |
| `build_tools/test_club_rosters.mjs`, `test_world_market.mjs` | `npm run test:rosters` |

## O mundo se mexe

`syncClubRosters` roda a cada troca de tela e processa as semanas de janela que passaram. O resultado fica em `worldMoves`, chave própria do save: `{ week, rev, seq, moves, log, cash, month, year, seasons, rivalNews }`. Em `moves`, a chave é `arquivo#id` do clube de origem, ou `@id` para quem você vendeu, e o valor é `[arquivo atual, nome, id, data]`.

- Cada clube vai ao mercado uma vez por janela, em semana definida pela semente. O que perdeu força vai toda semana.
- Procura primeiro no setor mais fraco: gol, laterais, zaga, meio e ataque.
- A verba da janela depende da força original do clube. Vender aumenta, comprar diminui.
- 30% dos titulares, sorteados a cada janela, aceitam sair, e custam 35% a mais. Há preferência pela mesma liga e pelo mesmo país.
- Os negócios não afastam um clube mais de cerca de 1,5 ponto da força original (máximo medido: 1,56). É o que segura o equilíbrio.
- Não se movem: seus jogadores, emprestados, quem mudou de clube há menos de 330 dias, quem você está negociando e quem tem porcentagem de revenda sua.
- Só a modalidade da carreira (masculina ou feminina) é simulada.
- O Inbox só avisa o que mexe com você: um ex-jogador seu que troca de clube e, no máximo uma vez por mês, um rival da liga que contrata um dos melhores dela. Reforço, perda e ex-jogador seu no próximo adversário aparecem no relatório dele (`recentChanges`).
- Todos os outros negócios ficam em `worldMoves.log` para a tela de Mercado: o mês atual, 330 dias da sua liga e os 60 maiores do mundo.
- `coach.worldMarket === false` desliga tudo. Serve à impressão digital 424242; não há opção na tela.

## Os outros clubes envelhecem

Quando `leagueData.baseYear` avança, `seasons` sobe. Os elencos são recalculados a cada leitura a partir da semente (`ageSquad`), então a idade não ocupa espaço no save.

- Até os 27 anos o jogador cresce em direção a um potencial, calculado pela idade e pela força, com variação de até 4 pontos. Dos 33 em diante perde de 0 a 2 pontos por ano.
- A aposentadoria usa a mesma regra do seu elenco (`getRetirementChance`): anunciada um ano, efetivada no seguinte.
- A vaga de quem para vira um jovem de 17 a 19 anos do país da liga. No auge, ele fica perto do nível original da vaga. É isso que segura a força das ligas a longo prazo.
- O id do jovem é o do antecessor mais 100000000 por geração. Ele só é reconhecido pelo id, nunca pelo nome.
- Quem você vendeu fica em `clubMoves.in` e envelhece lá (`ageSold`).
- Save antigo começa a envelhecer da temporada em que está: ninguém ganha anos de uma vez. "Atualizar elencos" zera a contagem.
- As seleções continuam usando a base original.

## Propostas por jogador à venda

`findBidders` escolhe entre os clubes do nível do jogador, onde ele jogaria. Até os 23 anos, também entram clubes do nível que ele deve alcançar, que pagam até 30% acima do valor, no limite da verba. Clubes da mesma liga e do mesmo país têm leve preferência. Pode não haver interessado.

## Medições

Simulação de 20 a 32 temporadas com Vasco (duas sementes), Liverpool e Chelsea feminino. A força média dos clubes ficou a até 1,1 ponto da original no masculino e 1,5 no feminino, em ondas que sobem e descem, sem tendência. O save cresceu 120 KB na primeira temporada, 370 KB na décima e cerca de 500 KB por volta da trigésima. No navegador, a virada levou até 0,17 s e uma semana de janela, o mesmo.

## Regras

- Titular que sai é trocado pelo melhor reserva da posição. Quem chega vira titular se for melhor que o pior titular da posição.
- Clube com menos de 16 jogadores, ou sem goleiro, contrata um sem clube; com a janela aberta, também compra. Só o que faltar é completado com jovens da base. Eles jogam, mas não aparecem no Mercado.
- Emprestado (`onLoan`) aparece no elenco do outro clube, mas não no Mercado.
- A força do clube nos jogos entre os rivais muda com a média dos 11 titulares: `leagueData.rosterShift.byClub[file]`, somado ao `ovr` em `teamStrength` (`leagueCore.js`). O `ovr` da tabela não é alterado.
- Venda direta pela ficha (80% do valor) não tinha comprador: agora é um clube com interesse, vaga e verba. Se nenhum quiser, a tela avisa e a venda não acontece.
- Revenda com porcentagem: o jogador passa a outro clube, escolhido do mesmo jeito ou, sem interessado, o de força mais próxima.
- Recomprar um jogador cancela a porcentagem de revenda e o bônus combinados naquela venda.
- "Atualizar elencos de todos os clubes" devolve todos aos elencos reais, inclusive o do usuário, e por isso zera `clubMoves`, `signedPlayers` os empréstimos em curso, as compras em andamento e `worldMoves`.

## Saves antigos

- Compras: `signedPlayers` continua valendo e tira o jogador do outro time.
- Empréstimos em curso: entram no outro clube na primeira tela aberta.
- Vendas antigas: não dá para recuperar, porque o save não guardou o jogador vendido.

## Merge com `claude/project-thread-42joj6`

Escrito sem ver o código daquele branch. Toda mudança de elenco do Mercado novo deve passar por `movePlayer`, na mesma gravação do `coach`:

```js
movePlayer(coach, { player, from: { file, name } });                    // compra ou pré-contrato
movePlayer(coach, { player, to: { file, name } });                      // venda
movePlayer(coach, { player, to: { name }, loan: true, dealId });        // empréstimo de saída
endLoan(coach, dealId, { stays });                                      // volta, ou opção exercida
movePlayer(coach, { player, from: { file, name } });                    // empréstimo de entrada
movePlayer(coach, { player, to: { file, name } });                      // devolução do empréstimo de entrada
await syncClubRosters();                                                // depois de gravar o coach
```

- Em `from`, `player.id` é o id naquele elenco, não o id no elenco do usuário.
- Negócio fechado por `dealDesk.js` já registra sozinho: não chamar duas vezes.
- A lista do Mercado novo vem de `data/marketIndex.json`, que não conhece estas mudanças. Com o mundo se mexendo, quase todo clube muda: ao abrir um clube, trocar as linhas pelo resultado de `loadClubRoster(file)`, sem `onLoan` nem `isYouth`.
- `loadOpponentData` lê de `loadClubRoster`. Se aquele branch mudou a leitura do elenco, manter esta.
- As movimentações informativas daquele Mercado devem ler `(await Storage.getWorldMoves())?.log` (`{ date, from, to, name, pos, ovr, fee }`), que é o que aconteceu de verdade. `from` e `to` são arquivos de clube. Para a aba de Movimentações:

  ```js
  const log = (await Storage.getWorldMoves())?.log || [];
  const latest = [...log].reverse(); // da mais nova para a mais antiga
  const league = latest.filter((d) => rivals.has(d.from) || rivals.has(d.to)); // rivals: Set com os arquivos da sua liga
  ```
- A idade e a força no `marketIndex.json` são as do início da carreira. Depois da primeira virada, só `loadClubRoster(file)` traz as atuais e os jovens.
- Se aquele branch mudou a lista fixa de clubes que fazem propostas em `appCore.js`, manter `findBidders`.
- Depois do merge: `npm run version:sync`.
