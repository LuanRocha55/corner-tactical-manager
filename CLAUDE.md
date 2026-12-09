# Corner Tactical Manager

Simulador tático de futebol (Electron + ES modules em `script/`). Testes: `npm run test:app`, `npm run test:tools`, `npm run test:rng`.

## Delegação para subagentes (`.claude/agents/`)

| Situação | Agente |
|---|---|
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
