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
| `data/worldIndex.json` | Resumo dos 739 elencos, gerado por `npm run build:world-index` (o `update_all.js` já gera) |
| `build_tools/test_club_rosters.mjs`, `test_world_market.mjs` | `npm run test:rosters` |

## O mundo se mexe

`syncClubRosters` roda a cada troca de tela e processa as semanas de janela que passaram. O resultado fica em `worldMoves`, chave própria do save: `{ week, rev, seq, moves, log, cash, month }`. Em `moves`, a chave é `arquivo#id` do clube de origem, ou `@id` para quem você vendeu, e o valor é `[arquivo atual, nome, id, data]`.

- Cada clube vai ao mercado uma vez por janela, em semana definida pela semente. O que perdeu força vai toda semana.
- Procura primeiro no setor mais fraco: gol, laterais, zaga, meio e ataque.
- A verba da janela depende da força original do clube. Vender aumenta, comprar diminui.
- 30% dos titulares, sorteados a cada janela, aceitam sair, e custam 35% a mais. Há preferência pela mesma liga e pelo mesmo país.
- Os negócios não afastam um clube mais de cerca de 1,5 ponto da força original (máximo medido: 1,56). É o que segura o equilíbrio.
- Não se movem: seus jogadores, emprestados, quem mudou de clube há menos de 330 dias, quem você está negociando e quem tem porcentagem de revenda sua.
- Só a modalidade da carreira (masculina ou feminina) é simulada.
- No fim do mês, o Inbox traz os negócios da sua liga e os cinco maiores do mundo.
- `coach.worldMarket === false` desliga tudo. Serve à impressão digital 424242; não há opção na tela.

Medido em 10 temporadas (Vasco e Liverpool): a diferença de força entre os clubes ficou estável, o save cresceu cerca de 110 KB na primeira temporada e 360 KB na décima, e uma semana de janela custou de 0,04 a 0,17 s no navegador. Fora da janela, quase nada.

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
- As movimentações informativas daquele Mercado devem ler `(await Storage.getWorldMoves())?.log` (`{ date, from, to, name, pos, ovr, fee }`), que é o que aconteceu de verdade.
- Depois do merge: `npm run version:sync`.
