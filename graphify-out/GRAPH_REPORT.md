# Graph Report - corner-tactical-manager  (2026-12-09)

## Corpus Check
- 81 files · ~154,407 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 936 nodes · 2854 edges · 45 communities (41 shown, 4 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 125 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Elenco e Prancheta
- Calendário Único e Partida
- Núcleo do App (appCore)
- Escudos e APIs Externas
- Configuração de API
- Testes de Navegação
- Seleções Internacionais
- Sincronização de Elencos
- Fluxo da Liga
- Ratings EA
- Electron Main
- Enriquecimento de Posições
- Parser CSV e Merge
- Organização América do Sul
- RNG com Semente
- Backfill ESPN
- Armazenamento IndexedDB
- Temporada e Treino
- Gerador de Dados
- Motor Financeiro
- Áudio da Partida
- Agentes do Projeto
- Workflow de Atualização
- Telas de Início
- Views Principais
- IDB Keyval
- Mata-mata FIFA
- Prancheta e Simulação (docs)
- Táticas da Simulação
- Steps do Workflow
- Regras do CLAUDE.md
- Variáveis de Ambiente CI
- Input source do Workflow
- Finanças e Mercado (docs)
- Input debug_team
- Input dry_run
- Input input_url
- Input keep_orphans
- Gatilhos do Workflow
- Proteção Anti-Crash e CSP
- Data da Carreira e Inbox
- Entrada de Módulo
- Exemplo de API Keys
- Modal Customizado
- Interface pt-BR

## God Nodes (most connected - your core abstractions)
1. `escapeHtml()` - 70 edges
2. `normalizeStr()` - 36 edges
3. `isGoalkeeper()` - 34 edges
4. `syncSquadWithAPI()` - 27 edges
5. `openMatchSimulation()` - 26 edges
6. `saveToLocal()` - 25 edges
7. `formatGameDateShort()` - 24 edges
8. `fetchApiNativeLeagueFromEspn()` - 23 edges
9. `renderTable()` - 23 edges
10. `formatMoney()` - 21 edges

## Surprising Connections (you probably didn't know these)
- `data-auditor subagent` --conceptually_related_to--> `Sincronização de Elencos no Jogo (squadSync)`  [INFERRED]
  .claude/agents/data-auditor.md → README.md
- `Code review priority checklist (simulation, RNG, calendar, dates, saves)` --implements--> `Regra: data vem da carreira (coachInfo.currentDate)`  [INFERRED]
  .claude/agents/code-reviewer.md → CLAUDE.md
- `Code review priority checklist (simulation, RNG, calendar, dates, saves)` --implements--> `Regra: não mudar regra de jogo/balanceamento sem pedido`  [INFERRED]
  .claude/agents/code-reviewer.md → CLAUDE.md
- `Code review priority checklist (simulation, RNG, calendar, dates, saves)` --implements--> `Regra: calendário de fonte única`  [INFERRED]
  .claude/agents/code-reviewer.md → CLAUDE.md
- `Regra: calendário de fonte única` --references--> `buildUserSeasonSchedule()`  [EXTRACTED]
  CLAUDE.md → script/league/leagueCore.js

## Import Cycles
- 2-file cycle: `script/league/leagueCore.js -> script/league/leagueRenderer.js -> script/league/leagueCore.js`
- 2-file cycle: `script/ui/dragDrop.js -> script/ui/render.js -> script/ui/dragDrop.js`
- 3-file cycle: `script/player/playerEditor.js -> script/ui/uiMain.js -> script/ui/render.js -> script/player/playerEditor.js`
- 3-file cycle: `script/ui/render.js -> script/ui/teams.js -> script/ui/views.js -> script/ui/render.js`
- 3-file cycle: `script/ui/dragDrop.js -> script/ui/render.js -> script/ui/teams.js -> script/ui/dragDrop.js`
- 3-file cycle: `script/league/leagueEvents.js -> script/league/leagueRenderer.js -> script/league/leagueMain.js -> script/league/leagueEvents.js`
- 3-file cycle: `script/simulation/simCore.js -> script/ui/teams.js -> script/simulation/simMain.js -> script/simulation/simCore.js`
- 3-file cycle: `script/league/leagueCore.js -> script/league/leagueRenderer.js -> script/league/leagueMain.js -> script/league/leagueCore.js`
- 4-file cycle: `script/player/playerEditor.js -> script/ui/uiMain.js -> script/ui/views.js -> script/ui/render.js -> script/player/playerEditor.js`
- 4-file cycle: `script/player/playerEditor.js -> script/ui/uiMain.js -> script/ui/render.js -> script/ui/teams.js -> script/player/playerEditor.js`
- 4-file cycle: `script/player/playerEditor.js -> script/ui/uiMain.js -> script/ui/render.js -> script/ui/uiTableView.js -> script/player/playerEditor.js`
- 4-file cycle: `script/league/leagueCore.js -> script/league/leagueRenderer.js -> script/league/leagueMain.js -> script/league/leagueEvents.js -> script/league/leagueCore.js`
- 4-file cycle: `script/league/leagueEvents.js -> script/league/leagueRenderer.js -> script/ui/teams.js -> script/league/leagueMain.js -> script/league/leagueEvents.js`
- 4-file cycle: `script/player/playerEditor.js -> script/ui/uiMain.js -> script/ui/init.js -> script/ui/teams.js -> script/player/playerEditor.js`
- 4-file cycle: `script/player/playerEditor.js -> script/ui/uiMain.js -> script/ui/init.js -> script/ui/uiEvents.js -> script/player/playerEditor.js`
- 4-file cycle: `script/league/leagueCore.js -> script/league/leagueRenderer.js -> script/ui/teams.js -> script/league/leagueMain.js -> script/league/leagueCore.js`
- 4-file cycle: `script/player/playerEditor.js -> script/ui/uiMain.js -> script/ui/views.js -> script/ui/uiTableView.js -> script/player/playerEditor.js`
- 5-file cycle: `script/player/playerEditor.js -> script/ui/uiMain.js -> script/ui/init.js -> script/ui/views.js -> script/ui/render.js -> script/player/playerEditor.js`
- 5-file cycle: `script/player/playerEditor.js -> script/ui/uiMain.js -> script/ui/init.js -> script/ui/uiEvents.js -> script/ui/render.js -> script/player/playerEditor.js`
- 5-file cycle: `script/player/playerEditor.js -> script/ui/uiMain.js -> script/ui/views.js -> script/ui/render.js -> script/ui/teams.js -> script/player/playerEditor.js`

## Hyperedges (group relationships)
- **Calendário único: Painel, Liga, Inbox e Simulador** — readme_unified_calendar, claude_single_source_calendar_rule, index_dashboard_view, index_league_view, index_inbox_view, index_simulation_view [INFERRED 0.85]
- **Fluxo de nova carreira (menu -> treinador -> clube)** — index_main_menu_screen, index_coach_creation_screen, index_squad_sync_mode_selector, index_team_selection_screen [INFERRED 0.85]
- **Proteção de inicialização (anti-crash, CSP, cache-busting)** — readme_anti_crash_protection, index_anti_crash_monitor, index_content_security_policy, readme_csp_policy, readme_cache_busting [EXTRACTED 1.00]

## Communities (45 total, 4 thin omitted)

### Community 0 - "Elenco e Prancheta"
Cohesion: 0.07
Nodes (84): ALL_POSITIONS, calculateOVR(), removePlayer(), setActivePlayerId(), squad, escapeHtml(), formatGameDate(), formatMoney() (+76 more)

### Community 1 - "Calendário Único e Partida"
Cohesion: 0.07
Nodes (82): Calendário único (Próximo Jogo), applyMatchResults(), FORM_MATCH_FACTORS, FORM_OVR_DELTAS, formatGameDateShort(), getStartingBudget(), isTransferWindowOpen(), normalizeCalendarType() (+74 more)

### Community 2 - "Núcleo do App (appCore)"
Cohesion: 0.07
Nodes (66): activePlayerId, defaultFormations, downloadJSON(), ensureCaptain(), formations, healSquad(), initSystem(), matchHistory (+58 more)

### Community 3 - "Escudos e APIs Externas"
Cohesion: 0.08
Nodes (58): buildTeamKeyVariants(), ensureLeagueTeamsCached(), fetchFromAPIFootball(), fetchFromTheSportsDB(), fetchLeagueByIdFromTheSportsDB(), fetchLeagueFromTheSportsDB(), getAllTheSportsDBLeagues(), getApiFootballKey() (+50 more)

### Community 4 - "Configuração de API"
Cohesion: 0.11
Nodes (50): API_KEYS_CONFIG, config, ./apiKeys.js, expandAptitudes(), logWarn(), normalizePlayer(), isApiNativeLeague(), broadRole() (+42 more)

### Community 5 - "Testes de Navegação"
Cohesion: 0.07
Nodes (24): assert, createMockClassList(), createMockDom(), createMockElement(), fs, mockDom, mockIdb, mockLs (+16 more)

### Community 6 - "Seleções Internacionais"
Cohesion: 0.14
Nodes (30): Storage, acceptNationalTeamJob(), createInitialIntlState(), generateConfederationMatchday(), generateNationalJobOffers(), getOrInitInternationalData(), getSortedCodesForConfed(), pickRealScorer() (+22 more)

### Community 7 - "Sincronização de Elencos"
Cohesion: 0.15
Nodes (32): posMap, API_NATIVE_LEAGUES, API_NATIVE_LEAGUE_SET, applyTransferPatch(), buildTeamDiff(), calcTeamOvr(), clampStat(), defaultDetailedStats() (+24 more)

### Community 8 - "Fluxo da Liga"
Cohesion: 0.12
Nodes (24): registerMatchResult(), computeFinalPlayerRating(), handleMatchPostGame(), awayGoalPhrases, awayGoalWithAdvantagePhrases, awayGoalWithDisadvantagePhrases, getAwayGoalPhrase(), getHomeGoalPhrase() (+16 more)

### Community 9 - "Ratings EA"
Cohesion: 0.13
Nodes (30): buildRowFromMap(), buildTeamNameMap(), computeAgeFromBirthdate(), escapeCsvValue(), extractDirectTeamName(), extractPlayStyles(), extractTeamId(), extractTeamsFromFiltersPayload() (+22 more)

### Community 10 - "Electron Main"
Cohesion: 0.07
Nodes (27): { app, BrowserWindow, protocol, net }, path, { pathToFileURL }, author, dependencies, better-sqlite3@^11.0.0, description, devDependencies (+19 more)

### Community 11 - "Enriquecimento de Posições"
Cohesion: 0.12
Nodes (24): balanceSides(), COVER_TIERS, ensureWideCoverage(), fetchFotmobSquad(), fotmobSearchTerms(), matchTsdbPlayer(), normalize(), parseDescriptionPosition() (+16 more)

### Community 12 - "Parser CSV e Merge"
Cohesion: 0.12
Nodes (20): CANONICAL_HEADERS, parseCliArgs(), buildColumnIndex(), parseCSVLine(), mergeBrasileiraoIntoRows(), organizeSouthAmericanLeagues(), extractTopPlayersFromRows(), fs (+12 more)

### Community 13 - "Organização América do Sul"
Cohesion: 0.15
Nodes (22): ALT_POSITION_FOR, BRASILEIRAO_CLUB_BASE_OVR, BRASILEIRAO_SERIE_B_CLUB_BASE_OVR, buildCsvRowFromValues(), buildSynthesizedStats(), clampStat(), CONMEBOL_CLUB_LEAGUES, CONMEBOL_NATION_TO_LEAGUE (+14 more)

### Community 14 - "RNG com Semente"
Cohesion: 0.14
Nodes (13): matchInfo, createRNG(), generateSeed(), hashSeed(), mulberry32(), normalizeSeed(), degradeStamina(), getRandomReferee() (+5 more)

### Community 15 - "Backfill ESPN"
Cohesion: 0.20
Nodes (19): addKnownTeam(), addToIndex(), backfillMissingTeamsFromEspn(), buildLeagueRosterIndex(), CLUB_AFFIXES, ESPN_LEAGUE_SLUGS, fetchJsonBestEffort(), flattenEspnAthletes() (+11 more)

### Community 16 - "Armazenamento IndexedDB"
Cohesion: 0.17
Nodes (17): _badgeWriteQueue, clear(), clearAllMirrors(), CRITICAL_MIRROR_SUFFIXES, del(), formatInboxGameDate(), get(), getIdb() (+9 more)

### Community 17 - "Temporada e Treino"
Cohesion: 0.21
Nodes (16): advanceSeason(), applyStatDeltaToOvr(), syncPlayerOvrFromForm(), calculateMarketValue(), isGoalkeeper(), ADJACENT_POS_MAP, applyTeamTrainingPlan(), getAdjacentTrainablePositions() (+8 more)

### Community 18 - "Gerador de Dados"
Cohesion: 0.23
Nodes (12): buildUniqueSlug(), calculateMarketValue(), clampStat(), convertRowsToTeamData(), extractAptitudes(), FEM_LEAGUES, fs, generateFromCsv() (+4 more)

### Community 19 - "Motor Financeiro"
Cohesion: 0.35
Nodes (11): calculateClubAverageOvr(), calculateMatchdayRevenue(), calculateMonthlyPayroll(), calculateMonthlySponsorAndTV(), clubOvrOf(), ensureFinanceFields(), FINANCE_CATEGORIES, getPlayerMonthlyWage() (+3 more)

### Community 20 - "Áudio da Partida"
Cohesion: 0.27
Nodes (10): createNoiseBuffer(), getAudioContext(), isAudioMuted(), playGoal(), playMiss(), playSound(), playWhistle(), soundGoal (+2 more)

### Community 21 - "Agentes do Projeto"
Cohesion: 0.22
Nodes (6): code-reviewer subagent, data-auditor subagent, npm run test:app (test_resilience_nav.js), npm run test:rng (test_rng_determinism.mjs), test-runner subagent, npm run test:tools (test_pipeline.js)

### Community 22 - "Workflow de Atualização"
Cohesion: 0.20
Nodes (9): concurrency, cancel-in-progress, group, jobs, update, name, permissions, contents (+1 more)

### Community 23 - "Telas de Início"
Cohesion: 0.20
Nodes (10): Coach Creation Screen (coachCreationScreen), Main Menu Screen (mainMenuScreen), Squad sync mode selector (default/global_csv/league_api/custom_patch), Team Selection Screen, Chave opcional da API-Football (apiKeys.js / FUT_API_KEY), Base de 739 clubes em 82 ligas, Sincronização de Elencos no Jogo (squadSync), Suítes de teste (test:tools, test:app, test:rng) (+2 more)

### Community 24 - "Views Principais"
Cohesion: 0.20
Nodes (10): Dashboard View (news feed, calendar, JOGAR), Global navigation bar (globalNavBar), International View, League View (torneios, calendário, estatísticas, histórico), Roster Table View (tableView), Team Stats View, Training Center View, Seleções (Hub Internacional) e Datas FIFA (+2 more)

### Community 25 - "IDB Keyval"
Cohesion: 0.36
Nodes (9): clear(), createStore(), openDB(), del(), get(), getDefaultStore(), keys(), promisifyRequest() (+1 more)

### Community 26 - "Mata-mata FIFA"
Cohesion: 0.51
Nodes (10): openFIFAMatchSimulation(), advanceKnockoutRound(), formatMatchScoreStr(), getAllActiveMatchesForCurrentStep(), getDisplayContext(), hasMoreSteps(), renderClubCallUpBanner(), renderHeader() (+2 more)

### Community 27 - "Prancheta e Simulação (docs)"
Cohesion: 0.22
Nodes (9): docs-writer subagent, Bottom bench (swap mode, fit filter), Pitch with chemistry lines and tactical zone grid, Simulation View (broadcast 3 zones, mini-pitch, bench, stats), Tactics sidebar (formationSelect, auto-escalar, export PNG/JSON, radar), Corner — Tactical Manager (README), Motor de Simulação dinâmica (narração, VAR, Web Audio), Múltiplos saves (IndexedDB + localStorage fallback) (+1 more)

### Community 28 - "Táticas da Simulação"
Cohesion: 0.50
Nodes (8): getFormMatchFactor(), calculateMatchPowers(), getPlayerOvr(), getRole(), getTacticalPositions(), normalizePos(), smartAssignToSlots(), getEfootballPosition()

### Community 29 - "Steps do Workflow"
Cohesion: 0.25
Nodes (8): if, name, run, uses, with, steps, cache, node-version

### Community 30 - "Regras do CLAUDE.md"
Cohesion: 0.47
Nodes (4): Corner Tactical Manager (CLAUDE.md project guide), Grafo do código (graphify-out), Delegação para subagentes, OVR efetivo pelo momento (baseOvr + forma)

### Community 31 - "Variáveis de Ambiente CI"
Cohesion: 0.33
Nodes (6): INPUT_DRY_RUN, INPUT_KEEP_ORPHANS, INPUT_SOURCE, INPUT_URL, POSITION_DEBUG_TEAM, env

### Community 32 - "Input source do Workflow"
Cohesion: 0.33
Nodes (6): source, default, description, options, required, type

### Community 33 - "Finanças e Mercado (docs)"
Cohesion: 0.33
Nodes (6): Finance View (renderFinances), Negotiation View (renderNegotiation), Transfer Market View, Caixa x verba de transferências, Finanças (folha, receitas, extrato), Mercado de transferências com controle de orçamento

### Community 34 - "Input debug_team"
Cohesion: 0.40
Nodes (5): default, description, required, type, debug_team

### Community 35 - "Input dry_run"
Cohesion: 0.40
Nodes (5): default, description, required, type, dry_run

### Community 36 - "Input input_url"
Cohesion: 0.40
Nodes (5): default, description, required, type, input_url

### Community 37 - "Input keep_orphans"
Cohesion: 0.40
Nodes (5): keep_orphans, default, description, required, type

### Community 38 - "Gatilhos do Workflow"
Cohesion: 0.40
Nodes (5): on, schedule, workflow_dispatch, cron, inputs

### Community 39 - "Proteção Anti-Crash e CSP"
Cohesion: 0.40
Nodes (5): Super alarme anti-crash (file:// check, 404 and unhandledrejection handlers), index.html CSP meta tag, Proteção Anti-Crash, CSP (Content-Security-Policy), Aplicativo Desktop Electron (app://game/)

### Community 40 - "Data da Carreira e Inbox"
Cohesion: 0.50
Nodes (3): Global app header (coach badge, dashGameDate, dashBudget), Inbox View, Caixa de entrada (até 120 mensagens)

## Knowledge Gaps
- **27 isolated node(s):** `./apiKeys.js`, `RFC-4180`, `RFC-4180`, `RFC-4180`, `npm run test:app (test_resilience_nav.js)` (+22 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 252 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **4 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `syncSquadWithAPI()` connect `Configuração de API` to `Escudos e APIs Externas`, `Electron Main`, `Núcleo do App (appCore)`, `Parser CSV e Merge`?**
  _High betweenness centrality (0.262) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `openMatchSimulation()` (e.g. with `applyMatchResults()` and `registerMatchResult()`) actually correct?**
  _`openMatchSimulation()` has 3 INFERRED edges - model-reasoned connections that need verification._
- **What connects `./apiKeys.js`, `RFC-4180`, `RFC-4180` to the rest of the system?**
  _27 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Elenco e Prancheta` be split into smaller, more focused modules?**
  _Cohesion score 0.07008864151721295 - nodes in this community are weakly interconnected._
- **Why does `Regra: calendário de fonte única` connect `Calendário Único e Partida` to `Agentes do Projeto`, `Regras do CLAUDE.md`?**
  _High betweenness centrality (0.118) - this node is a cross-community bridge._
- **Should `Calendário Único e Partida` be split into smaller, more focused modules?**
  _Cohesion score 0.07035998129967275 - nodes in this community are weakly interconnected._
- **Why does `Code review priority checklist (simulation, RNG, calendar, dates, saves)` connect `Agentes do Projeto` to `Data da Carreira e Inbox`, `Calendário Único e Partida`, `Regras do CLAUDE.md`?**
  _High betweenness centrality (0.074) - this node is a cross-community bridge._