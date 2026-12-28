# Elencos dos outros clubes

As negociações do usuário valem para os dois lados: quem ele vende joga pelo comprador, quem ele compra sai do outro time e o emprestado atua no outro clube até voltar. Clubes negociando entre si não fazem parte disto.

Feito em `feat/elencos-rivais`, a partir de `feat/integracao-telas` (f360586).

## Como funciona

O save guarda só as mudanças, em `coach.clubMoves`, aplicadas por cima do elenco original na leitura. Por isso vale igual na Base Padrão (que não grava os outros clubes) e na base atualizada, e é gravado junto com o dinheiro do negócio.

`coach.clubMoves = { schema: 1, seq, rev, out, in }`

- `out`: quem saiu do elenco original, `{ file, club, id, name }`. Se a base for renumerada, vale o nome.
- `in`: quem chegou, `{ file, club, player, dealId, loan, since }`. Os ids vão de 700001 em diante.
- `rev`: sobe a cada mudança. `movesKey(coach)` serve de chave de cache.

| Arquivo | Papel |
| --- | --- |
| `script/core/clubMoves.js` | Regras puras: `movePlayer`, `endLoan`, `applyMoves`, `findClubFile` |
| `script/core/clubRosters.js` | Leitura: `loadClubRoster(file)`, `pickBuyerClub`, `syncClubRosters` |
| `build_tools/test_club_rosters.mjs` | `npm run test:rosters` |

## Regras

- Titular que sai é trocado pelo melhor reserva da posição. Quem chega vira titular se for melhor que o pior titular da posição.
- Clube com menos de 16 jogadores, ou sem goleiro, completa com jovens da base. Eles jogam, mas não aparecem no Mercado.
- Emprestado (`onLoan`) aparece no elenco do outro clube, mas não no Mercado.
- A força do clube nos jogos entre os rivais muda com a média dos 11 titulares: `leagueData.rosterShift.byClub[file]`, somado ao `ovr` em `teamStrength` (`leagueCore.js`). O `ovr` da tabela não é alterado.
- Venda direta pela ficha (80% do valor) não tinha comprador: agora é um dos 12 clubes de força mais próxima da do jogador, pela semente.
- Revenda com porcentagem: o jogador passa a outro clube, escolhido do mesmo jeito.
- Recomprar um jogador cancela a porcentagem de revenda e o bônus combinados naquela venda.
- "Atualizar elencos de todos os clubes" devolve todos aos elencos reais, inclusive o do usuário, e por isso zera `clubMoves`, `signedPlayers` e os empréstimos em curso.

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
- A lista do Mercado novo vem de `data/marketIndex.json`, que não conhece estas mudanças. Para os clubes de `touchedClubs(coach, teams, female)`, trocar as linhas pelo resultado de `loadClubRoster(file)`, sem `onLoan` nem `isYouth`.
- `loadOpponentData` lê de `loadClubRoster`. Se aquele branch mudou a leitura do elenco, manter esta.
- Depois do merge: `npm run version:sync`.
