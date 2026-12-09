# Corner Tactical Manager

Simulador tático de futebol (Electron + ES modules em `script/`). Testes: `npm run test:app`, `npm run test:tools`, `npm run test:rng`.

## Economia de tokens

- Consulte `graphify-out/` primeiro: `GRAPH_REPORT.md` e consultas filtradas (`graphify query "<pergunta>"`, `graphify def|callers|callees|importers|outline <nome>`). Abra só os arquivos/linhas relevantes; nunca carregue `graph.json` ou `graph.html` inteiros.
- Subagente só quando o tamanho da mudança ou a área sensível justificar; tarefa pequena é feita direto.
- Rode só os testes afetados pela mudança; suíte completa só antes de commit grande ou push.
- Um item por vez, com commit no meio; não arraste contexto de tarefa encerrada.
- Reporte resumo, não log gigante; log inteiro só quando o erro estiver escondido nele.

## Grafo do código (`graphify-out/`)

- Atualize o grafo depois de mudança grande: `/graphify . --update`.
- Escopo: código e docs, sem `data/` (exclusões em `graphify-out/.graphify_build.json`).

## Delegação para subagentes (`.claude/agents/`)

| Situação | Agente |
| --- | --- |
| Mudança em simulação, partida, calendário ou save | `code-reviewer` |
| Bug corrigido, ou código novo sem teste | `test-runner` |
| Mudança em dados de jogador/clube/liga ou em fonte externa | `data-auditor` |
| Mudança de comportamento visível, comando, estrutura de pastas, formato de save ou testes | `docs-writer` |

- Tarefa trivial: faça direto, sem subagente.
- Rodar teste existente não precisa de subagente.
- Agentes nunca commitam nem fazem push.
- Use subagente com critério: cada um custa tokens.

## Regras do projeto

- RNG com semente (`script/core/rng.js`) preservado: nada de `Math.random()` em partida/simulação.
- Data exibida ao jogador vem sempre da carreira (`coachInfo.currentDate`), nunca do relógio do sistema.
- Calendário de fonte única: `buildUserSeasonSchedule` / `getNextUserFixture` em `script/league/leagueCore.js`.
- Não mudar regra de jogo nem balanceamento sem pedido explícito.
