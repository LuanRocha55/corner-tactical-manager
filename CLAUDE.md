# Corner Tactical Manager

Simulador tático de futebol (Electron + ES modules em `script/`). Testes: `npm run test:app`, `npm run test:tools`, `npm run test:rng`.

## Economia de tokens

- Consulte `graphify-out/` primeiro: `GRAPH_REPORT.md` e consultas filtradas (`graphify query "<pergunta>"`, `graphify def|callers|callees|importers|outline <nome>`). Abra só os arquivos/linhas relevantes; nunca carregue `graph.json` ou `graph.html` inteiros.
- Subagente só quando o tamanho da mudança ou a área sensível justificar; tarefa pequena é feita direto.
- Rode só os testes afetados pela mudança; suíte completa só antes de commit grande ou push.
- Um item por vez, com commit no meio; não arraste contexto de tarefa encerrada.
- Reporte resumo, não log gigante; log inteiro só quando o erro estiver escondido nele.

## Economia de agentes

Classifique a tarefa antes de delegar. Pequena: um arquivo ou correção localizada sem regra de negócio nova. Um único agente resolve direto, sem orchestrator e sem revisão, salvo se o prompt pedir. Média: vários arquivos ou comportamento visível. Implementação mais uma revisão, no máximo 1 ciclo de correção das ressalvas. Grande ou sensível: regra de negócio, save, dinheiro, segurança ou sistema novo. Pipeline completo com revisão e até 2 ciclos.

O número de agentes não é o desperdício, a leitura repetida é. O orchestrator monta um pacote de contexto único no início, com causa provável, arquivos e trechos relevantes vindos do graphify-out/, e cada subagente recebe esse pacote em vez de explorar o repositório de novo. Subagente só abre arquivo fora do pacote se registrar por quê. O revisor lê o diff e o entorno imediato, não o módulo inteiro. Relatório de subagente é resumo curto com evidência, nunca transcrição do que foi lido. Rode as suítes afetadas uma vez no fim de cada ciclo, não a cada passo. Se a exploração passar de 10 arquivos sem localizar a causa, pare e reporte o que já foi descartado.

Modelo por etapa quando houver escolha: exploração e documentação no nível mais barato que resolve, implementação e revisão no nível forte.

O prompt do proprietário pode elevar ou reduzir o nível da tarefa. Na dúvida entre dois níveis, escolha o menor e registre a escolha no relatório.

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
| Mudança visual, de layout, navegação ou texto de tela | `ui-ux-reviewer` |

- Tarefa trivial: faça direto, sem subagente.
- Rodar teste existente não precisa de subagente.
- Agentes nunca commitam nem fazem push.
- Use subagente com critério: cada um custa tokens.

## Iniciativa dos agentes

Vale para a sessão principal e para os agentes de `.claude/agents/`.

1. Erro encontrado durante a execução: se for pequeno, estiver no caminho da tarefa atual e houver teste provando a correção, corrija na hora e reporte no resumo final. Se for grande, fora do caminho ou sem teste, não corrija: reporte com evidência e sugestão.
2. Melhoria identificada: nunca implemente por conta própria. Sugira no resumo final, no máximo 3 por tarefa, cada uma com benefício, custo estimado em tokens e risco.
3. Nunca mude regra de negócio, balanceamento ou comportamento visível por iniciativa própria.
4. Iniciativa não autoriza commit nem push além do que já foi pedido, nem chamar subagente extra só para caçar melhoria.
5. Sugestão repetida e recusada não volta.

## Autocorreção de erros de ambiente

Erros de ambiente recuperáveis não param a tarefa. Ao encontrar um, interprete a causa, corrija e continue, registrando no relatório o que aconteceu e como foi resolvido. Casos conhecidos:

- `npm` bloqueado pela política de execução do PowerShell: use `npm.cmd`. O mesmo vale para `npx`, que vira `npx.cmd`.
- Caminho em formato Unix (`/c/Users/...`) não encontrado no Windows: converta para o formato Windows (`C:\Users\...`) e tente de novo.
- Pasta ou arquivo ainda inexistente que a própria tarefa deve criar: crie e continue.
- Comando que falhou por sintaxe de shell diferente entre PowerShell e bash: reescreva na sintaxe do shell atual e tente de novo.
- Teste que falha por `index.html` desatualizado após mudança de versão: rode `npm.cmd run version:sync` e rode o teste outra vez.

Limites da autocorreção: no máximo 2 tentativas por erro. Pare e reporte ao proprietário apenas quando o erro envolver permissão negada pelo ambiente, decisão de produto, risco de perda de dados, push, gasto externo ou quando as tentativas se esgotarem. Nunca contorne uma negação de permissão trocando de ferramenta ou de caminho para o mesmo efeito.

## Regras do projeto

- RNG com semente (`script/core/rng.js`) preservado: nada de `Math.random()` em partida/simulação.
- Data exibida ao jogador vem sempre da carreira (`coachInfo.currentDate`), nunca do relógio do sistema.
- Calendário de fonte única: `buildUserSeasonSchedule` / `getNextUserFixture` em `script/league/leagueCore.js`.
- Não mudar regra de jogo nem balanceamento sem pedido explícito.

## Time de agentes (12)

`orchestrator`, `product-manager`, `software-architect`, `frontend-developer`, `backend-developer`, `ui-ux-reviewer`, `test-runner`, `code-reviewer`, `security-auditor`, `data-auditor`, `docs-writer`, `release-manager`.

- Pedido pequeno: apenas 1 agente resolve, ou execução direta se for trivial. Não chame o time inteiro.
- Problema grande: vários agentes podem rodar em paralelo adiantando frentes independentes, respeitando dependências e sem duplicar esforço. O `orchestrator` monta o plano quando o tamanho justificar.
- Agentes nunca commitam nem fazem push por iniciativa própria.
