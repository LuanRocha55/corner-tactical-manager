# Item 3 — Confiança, Determinismo, Objetivos, Ultimato e Eventos de Carreira

Módulo: `script/core/careerEvents.js` (novo) com integração em:
- `script/core/appCore.js` (migração, confiança, objetivos, agenda na virada, oferta mensal de evento)
- `script/ui/render.js` (confiança no Painel, escolha de evento na inbox)
- `script/ui/teams.js` (carreira nova inicia com confiança 50/50 e schema 2)
- `index.html` (card de confiança no Painel; importmap versionado)

## 1. Confiança da diretoria e da torcida (0–100, inteiro, início 50)

- `boardConfidence` e `crowdConfidence` iniciam em 50 (`initConfidence`).
- Variações aplicam `clamp(0, 100)` e gravam `confidenceLastChange` com `{source, delta, target, message, at}` — a causa da última variação em uma frase.
- `getConfidence()` retorna `{board, crowd, last}`.
- `applyConfidenceChange()` aplica a variação, clampa e grava a causa.
- Visível no Painel (`updateDashboardCoach`): dois medidores com barra e texto da causa da última variação; alerta de ultimato quando a diretoria está abaixo de 20.

## 2. Determinismo isolado (sub-semente própria)

- RNG de eventos derivado de `careerRNG("eventos", careerSeed, temporada, "eventos")` — sem `Date.now` / `Math.random`.
- `rollSeasonAgenda(coach, leagueData, season)` sorteia de uma vez, na virada, de 4 a 6 eventos por temporada, máximo 1 por mês, sem repetir.
- O estado do gerador (`events.rngSeed`, `events.seasonAgenda`, `events.history`) é gravado no save e retomido no recarregamento (`initEventsState`).
- Semente do evento escolhido derivada de `careerRNG("evento-escolha", careerSeed, eventoId, data)` — mesma escolha, mesmo resultado.

## 3. Três objetivos por temporada (avaliação meio e fim pela inbox)

- `initSeasonObjectives()` cria 3 objetivos: Liga, Copa (só se disputada) ou Gestão, e Gestão do Elenco.
- `evaluateObjectives(coach, leagueData, moment)` avalia no meio (`mid`) e no fim (`end`), sem reavaliar o já avaliado.
- Mensagens de fim de temporada gravadas na inbox por objetivo.

## 4. Ultimato abaixo de 20, uma vez por queda, reativa a partir de 30

- `isUltimatoActive()`: verdadeiro quando `boardConfidence < 20` e `ultimatoActive`.
- `checkUltimato()`: dispara uma vez por queda; reativa (desarma) a partir de 30. Sem demissão nesta versão.
- Alerta exibido no Painel.

## 5–7. Eventos com decisão na inbox

- Catálogo enxuto com efeitos só em caixa, orçamento (transferBudget) e confiança (`getEventCatalog`).
- Máximo 1 evento por mês, 4 a 6 por temporada, sem repetir.
- Escolhas com consequências exatas (effect) e probabilidade quando há `chance` (success/failure).
- Prazo com escolha padrão aplicada automaticamente se não houver escolha (`maybeOfferMonthEvent`).
- Cancelamento se o alvo mudou: `canChooseEvent` retorna `bloqueado-elenco-caixa` quando a condição falha.
- Bloqueio se quebrar caixa ou elenco: condições por evento (ex.: reforma exige caixa ≥ 60.000).
- Evento pendente sobrevive a salvar e recarregar (estado no save).
- Escolha idempotente: `resolveEventChoice` retorna `already: true` se já resolvido.

## 8. Migração de save antigo (idempotente, com backup, sem consumir RNG)

- `migrateCoachForEvents()`: idempotente via `careerSchema` (>= 2 não migra).
- Saves antigos recebem confiança 50/50, `seasonObjectives = []`, `events = {seasonAgenda: [], history: [], rngSeed: 0, season: null}`, `ultimatoActive = false`.
- Temporada em andamento recebe 50/50 e nenhum evento até a próxima virada.
- Não consome gerador aleatório (não toca `careerSeed`).

## 9. Sem alteração de modelo de partidas / simulação IA / contratos

- Somente efeitos explícitos de evento escolhido (caixa, orçamento, confiança).

## Testes

- `build_tools/test_career_events.mjs`: 17 testes de regressão, todos passando (`npm.cmd run test:career-events`).
- `test:app`: 60/60 passando.
- `test:rng`: 11/11 passando.

## Arquivos

Implementação:
- `script/core/careerEvents.js` (novo)
- `script/core/appCore.js`
- `script/ui/render.js`
- `script/ui/teams.js`
- `index.html` (card confiança + importmap)

Testes:
- `build_tools/test_career_events.mjs` (novo)

Documentação:
- este arquivo (`DOC_ITEM3_CARREIRA.md`)
