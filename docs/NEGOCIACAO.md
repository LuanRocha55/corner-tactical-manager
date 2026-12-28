# Negociação

Tela cheia no lugar da lista do Mercado, com regras próprias. Feita em `feat/negociacao`, a partir de `feat/telas-pc-trabalho` (9c8a893).

## Arquivos

| Arquivo | Papel |
| --- | --- |
| `script/core/dealDesk.js` | Regras puras: recebem `coach` e `squad`, não tocam em tela nem em save |
| `script/ui/negotiationView.js` | Tela, faixa "Em negociação" no Mercado, contador amarelo da aba |
| `css/negotiation.css` | Estilo (`.ngx*`), cresce com a janela |
| `assets/fonts/` | Outfit e Courier Prime locais, com licença |
| `build_tools/test_negotiation.mjs` | `npm run test:negotiation` |

## Regras

- Toda resposta sua a outro lado volta no dia seguinte. São 3 rodadas; cada recusa gasta 1 de paciência, e papel abaixo do pedido pelo jogador gasta 2.
- Proposta recebida: 3 dias. Acerto com o jogador, depois do sim do clube: 4 dias.
- Recusar tira aquele clube da disputa por aquele jogador até o fim da janela.
- Acima da verba avisa. Só bloqueia quando o caixa não cobre o pagamento do dia.
- "Avançar um dia" adia o próximo jogo dentro da mesma semana (até 4 dias na liga, 1 em copa ou continental). A temporada não cresce.
- Formas: compra definitiva, empréstimo com opção (taxa de 10%), 2 parcelas com a segunda em 6 meses.
- Bônus por metas: 20 jogos na temporada. Porcentagem de venda futura também vale nos dois sentidos.
- Sorteios usam `careerRNG`.

## Ligação com o jogo

1. `script/ui/views.js`, fim de `switchMainView`: chama `onViewChange(view, options)`. É o único gancho; a mesa anda na data da carreira a cada troca de tela, fora da partida.
2. `script/ui/render.js`: `renderNegotiation` só repassa para `openNegotiation`. O cartão de proposta tem um botão "NEGOCIAR".
3. `script/ui/cardComponents.js`: `SPECIFIC_SKILL_META` exportado.
4. `index.html`: um `<link>` e dois módulos no import map. No merge, resolva o import map com `npm run version:sync`.

Para abrir uma negociação de qualquer tela: `switchMainView("negotiation", { dealId })`. Sem `dealId`, abre a de prazo mais curto.

## Estado no save

`coach.dealDesk = { schema: 1, deals, blocks, loans, payables, goals, sellOns, owed, refused }`. Save antigo ganha a mesa vazia ao abrir, e as propostas abertas passam a contar 3 dias dali. Jogador contratado ganha `dealId`, `wageMultiplier` e `promisedRole`.

## O que o Inbox lê

- Validade: `proposal.deadline` (AAAA-MM-DD, último dia válido), em `coach.proposals`.
- Histórico: `refusedOffers(coach, clube)` de `dealDesk.js`, da mais nova para a mais velha: `{ date, club, playerId, name, value, form }`. `form` é chave de `FORMS`. São as últimas 60.
- Rodadas da negociação aberta: `findDeal(coach, dealId).steps`.
- Mensagens da mesa trazem `dealId`. O botão deve chamar `switchMainView(msg.actionView, { dealId: msg.dealId })`.
- Vencimento é da mesa, não de `settleExpiredEvents`: aquele prazo é por mês e lê só o catálogo de eventos. Nada a ligar.
- Recusar apagando a proposta de `coach.proposals` continua valendo: a mesa registra a recusa e bloqueia o clube.

## Merge com `feat/inbox-novo` (ensaiado com f14b254)

Dois conflitos: em `index.html` ficam os dois lados; em `script/ui/render.js` fica o `renderInbox` do Inbox. Depois, `npm run version:sync`. Com isso passaram `test:app`, `test:visual`, `test:career-events`, `test:negotiation` e uma negociação completa no navegador. O Inbox já passa o `dealId` e lê validade e recusas direto do save.

## Merge com `claude/project-thread-42joj6`

Escrito sem ver o código daquele branch, só pelo relatório da rodada. Confira os nomes antes de aplicar.

| Assunto | Fica | Sai |
| --- | --- | --- |
| Rodadas, paciência, contraproposta, etapa do jogador | `dealDesk.js` | equivalente em `transferEngine.js` |
| Tela de negociação | `negotiationView.js` | a de `marketView.js` |
| Lista, filtros e abas do Mercado | `marketView.js` | nada; ligar os botões de comprar e responder a `openNegotiation` ou `switchMainView("negotiation", { dealId })` |
| Quem recebe proposta e de quem | o gerador do 42joj6 | nada; precisa gravar em `coach.proposals` com `id, playerId, playerName, from, value, type ("Compra" ou empréstimo), date` |
| Prazo e validade de proposta | `dealDesk.js` | qualquer outro vencimento, para não vencer duas vezes |
| Empréstimo | uma das duas voltas, nunca ambas | conferir quem devolve o jogador no fim da temporada |

Conferir também:

- Proposta já em andamento no save do 42joj6, com rodada e paciência próprias, entra na mesa como nova.
- A faixa "Em negociação" é inserida no topo de `#transferView`. Se `marketView.js` redesenhar esse elemento, chame-a depois.
- Se a ficha do jogador ainda vender na hora por 80% do valor, decidir se esse atalho continua. Aqui ele não foi mexido.

## Ligação com contratos e clima do clube

- Transfer ban (`federation.js`): `draftPurchase` e `respond` recusam compra, e `advanceDeals` cancela as compras abertas antes de ler as respostas, para nenhuma assinar sozinha. O clube vendedor não fica marcado: quitada a dívida, dá para voltar na mesma janela. Vender continua livre.
- Verba: `projectBudget` usa `getTransferAllowance`, então o clima da Diretoria muda a verba mostrada e o aviso de passar dela.
- Papel prometido (`rolePromises.js`): a cada 5 jogos com o jogador à disposição, titular precisa ter jogado 3 e rotação, 1. Se não jogou, Elenco −2 e mensagem no Inbox. Entrar do banco conta como jogo; lesão e suspensão não contam contra.
- As parcelas de `payables` são cobradas aqui e não abrem processo na Federação.

## Pendências conhecidas

- A devolução de jogador emprestado ao clube não existe: hoje só há empréstimo de saída.
- Ficaram sem uso, de propósito, para o merge ter menos conflito: imports em `render.js` (`careerRNG`, `groupForNewSigning`, `recordFinanceTransaction`, `getTransferWindowMonthsLabel`, `renderSpecificSkillPills`) e `.negotiation-grid` em `css/views.css`. Limpar depois.
