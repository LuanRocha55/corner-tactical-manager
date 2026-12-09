# Graph Report - corner-tactical-manager  (2026-12-09)

## Corpus Check
- 81 files · ~152,216 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 3 file(s) not represented in the graph (top: (none) 1, .csv 1, .db 1)

## Summary
- 903 nodes · 2972 edges · 42 communities (31 shown, 11 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 111 edges (avg confidence: 0.84)
- Token cost: 141,068 input · 0 output

## Community Hubs (Navigation)
- Núcleo UI e Painel
- Liga, Calendário e Escudos
- Inicialização, Logs e Times
- Sincronização de Elencos
- Gerador de Times e Migração DB
- Docs, Agentes e Telas
- Testes e Mocks
- Seleções e Datas FIFA
- Importação Ratings EA
- App Electron e package.json
- Atualização de Elencos
- Motor de Partida e Narração
- Enriquecimento de Posições
- Organização América do Sul
- Armazenamento e Saves
- Backfill Times ESPN
- Datas do Jogo e Pós-Jogo
- Simulação de Seleções
- Áudio da Partida
- Workflow CI Jobs
- IndexedDB KeyVal
- RNG com Semente
- Workflow CI Steps
- Táticas e Força em Campo
- Workflow CI Env
- Workflow Input source
- Workflow Input debug_team
- Workflow Input dry_run
- Workflow Input input_url
- Workflow Input keep_orphans
- Workflow Gatilhos
- Finanças (doc + tela)
- Hub Internacional (doc + tela)
- Prancheta Tática (doc + tela)
- Exemplo de Chaves API
- Banco de Reservas
- Modal Customizado
- Menu Principal
- Tabela do Elenco
- Seleção de Time
- Estatísticas do Time
- OVR Efetivo (doc)

## God Nodes (most connected - your core abstractions)
1. `escapeHtml()` - 70 edges
2. `openMatchSimulation()` - 44 edges
3. `showCustomModal()` - 37 edges
4. `normalizeStr()` - 36 edges
5. `isGoalkeeper()` - 34 edges
6. `setupEventListeners()` - 34 edges
7. `syncSquadWithAPI()` - 29 edges
8. `openFIFAMatchSimulation()` - 29 edges
9. `saveToLocal()` - 25 edges
10. `render()` - 25 edges

## Surprising Connections (you probably didn't know these)
- `Code review priority checklist (simulation, RNG, calendar, dates, saves)` --implements--> `Career date rule (coachInfo.currentDate, never system clock)`  [INFERRED]
  .claude/agents/code-reviewer.md → CLAUDE.md
- `Code review priority checklist (simulation, RNG, calendar, dates, saves)` --implements--> `No game-rule/balance change without explicit request`  [INFERRED]
  .claude/agents/code-reviewer.md → CLAUDE.md
- `data-auditor subagent` --conceptually_related_to--> `Player database update pipeline (update_all.js: EA API/CSV -> teams JSON -> SQLite)`  [INFERRED]
  .claude/agents/data-auditor.md → README.md
- `Code review priority checklist (simulation, RNG, calendar, dates, saves)` --implements--> `Seeded RNG preservation rule (no Math.random in match/simulation)`  [INFERRED]
  .claude/agents/code-reviewer.md → CLAUDE.md
- `Code review priority checklist (simulation, RNG, calendar, dates, saves)` --implements--> `Single-source calendar rule (buildUserSeasonSchedule / getNextUserFixture)`  [INFERRED]
  .claude/agents/code-reviewer.md → CLAUDE.md

## Import Cycles
- 2-file cycle: `script/ui/dragDrop.js -> script/ui/render.js -> script/ui/dragDrop.js`
- 2-file cycle: `script/ui/render.js -> script/ui/teams.js -> script/ui/render.js`
- 2-file cycle: `script/league/leagueCore.js -> script/league/leagueRenderer.js -> script/league/leagueCore.js`
- 2-file cycle: `script/league/leagueRenderer.js -> script/ui/teams.js -> script/league/leagueRenderer.js`
- 3-file cycle: `script/simulation/simCore.js -> script/ui/teams.js -> script/simulation/simMain.js -> script/simulation/simCore.js`
- 3-file cycle: `script/ui/dragDrop.js -> script/ui/render.js -> script/ui/teams.js -> script/ui/dragDrop.js`
- 3-file cycle: `script/ui/render.js -> script/ui/teams.js -> script/ui/views.js -> script/ui/render.js`
- 3-file cycle: `script/player/playerEditor.js -> script/ui/uiMain.js -> script/ui/render.js -> script/player/playerEditor.js`
- 3-file cycle: `script/league/leagueCore.js -> script/league/leagueRenderer.js -> script/league/leagueMain.js -> script/league/leagueCore.js`
- 3-file cycle: `script/league/leagueEvents.js -> script/league/leagueRenderer.js -> script/league/leagueMain.js -> script/league/leagueEvents.js`
- 4-file cycle: `script/player/playerEditor.js -> script/ui/uiMain.js -> script/ui/render.js -> script/ui/uiTableView.js -> script/player/playerEditor.js`
- 4-file cycle: `script/player/playerEditor.js -> script/ui/uiMain.js -> script/ui/views.js -> script/ui/uiTableView.js -> script/player/playerEditor.js`
- 4-file cycle: `script/league/leagueCore.js -> script/league/leagueRenderer.js -> script/ui/teams.js -> script/league/leagueMain.js -> script/league/leagueCore.js`
- 4-file cycle: `script/league/leagueEvents.js -> script/league/leagueRenderer.js -> script/ui/teams.js -> script/league/leagueMain.js -> script/league/leagueEvents.js`
- 4-file cycle: `script/player/playerEditor.js -> script/ui/uiMain.js -> script/ui/init.js -> script/ui/teams.js -> script/player/playerEditor.js`
- 4-file cycle: `script/player/playerEditor.js -> script/ui/uiMain.js -> script/ui/render.js -> script/ui/teams.js -> script/player/playerEditor.js`
- 4-file cycle: `script/league/leagueCore.js -> script/league/leagueRenderer.js -> script/ui/teams.js -> script/ui/render.js -> script/league/leagueCore.js`
- 4-file cycle: `script/player/playerEditor.js -> script/ui/uiMain.js -> script/ui/init.js -> script/ui/uiEvents.js -> script/player/playerEditor.js`
- 4-file cycle: `script/player/playerEditor.js -> script/ui/uiMain.js -> script/ui/views.js -> script/ui/render.js -> script/player/playerEditor.js`
- 4-file cycle: `script/league/leagueCore.js -> script/league/leagueRenderer.js -> script/league/leagueMain.js -> script/league/leagueEvents.js -> script/league/leagueCore.js`

## Hyperedges (group relationships)
- **Project subagent roster (read-only reviewers + test/docs writers, none commit)** — _claude_agents_code_reviewer_code_reviewer_agent, _claude_agents_data_auditor_data_auditor_agent, _claude_agents_docs_writer_docs_writer_agent, _claude_agents_test_runner_test_runner_agent, claude_subagent_delegation [EXTRACTED 1.00]
- **Core project invariants (seeded RNG, career date, single calendar, no rebalancing)** — claude_seeded_rng_rule, claude_career_date_rule, claude_single_source_calendar_rule, claude_no_balance_change_rule, _claude_agents_code_reviewer_review_priorities [INFERRED 0.95]
- **Main app views switched by global nav** — index_dashboard_view, index_inbox_view, index_table_view, index_pitch, index_simulation_view, index_league_view, index_transfer_view, index_team_stats_view, index_international_view, index_finance_view, index_training_view [INFERRED 0.85]

## Communities (42 total, 11 thin omitted)

### Community 0 - "Núcleo UI e Painel"
Cohesion: 0.06
Nodes (111): activePlayerId, advanceSeason(), ALL_POSITIONS, applyStatDeltaToOvr(), calculateOVR(), defaultFormations, removePlayer(), setActivePlayerId() (+103 more)

### Community 1 - "Liga, Calendário e Escudos"
Cohesion: 0.05
Nodes (115): API_KEYS_CONFIG, config, ./apiKeys.js, formatGameDate(), normalizeStr(), buildTeamKeyVariants(), ensureLeagueTeamsCached(), fetchFromAPIFootball() (+107 more)

### Community 2 - "Inicialização, Logs e Times"
Cohesion: 0.07
Nodes (82): downloadJSON(), ensureCaptain(), formations, healSquad(), initSystem(), matchHistory, performSwap(), resetFormationAlignment() (+74 more)

### Community 3 - "Sincronização de Elencos"
Cohesion: 0.13
Nodes (46): expandAptitudes(), logWarn(), isApiNativeLeague(), isFemaleLeague(), broadRole(), buildCanonicalDetailedStats(), buildGlobalSquadsFromDataset(), buildPlayerStats() (+38 more)

### Community 4 - "Gerador de Times e Migração DB"
Cohesion: 0.09
Nodes (36): loadKnownTeamsByLeague(), CANONICAL_HEADERS, parseCliArgs(), buildColumnIndex(), buildUniqueSlug(), clampStat(), convertRowsToTeamData(), extractAptitudes() (+28 more)

### Community 5 - "Docs, Agentes e Telas"
Cohesion: 0.07
Nodes (29): code-reviewer subagent, data-auditor subagent, docs-writer subagent, npm run test:app (test_resilience_nav.js), npm run test:rng (test_rng_determinism.mjs), test-runner subagent, npm run test:tools (test_pipeline.js), CLAUDE.md project instructions (+21 more)

### Community 6 - "Testes e Mocks"
Cohesion: 0.07
Nodes (24): assert, createMockClassList(), createMockDom(), createMockElement(), fs, mockDom, mockIdb, mockLs (+16 more)

### Community 7 - "Seleções e Datas FIFA"
Cohesion: 0.16
Nodes (30): getFIFAEvent(), getMajorTournamentForYear(), acceptNationalTeamJob(), createInitialIntlState(), generateNationalJobOffers(), getOrInitInternationalData(), pickRealScorer(), resignNationalTeamJob() (+22 more)

### Community 8 - "Importação Ratings EA"
Cohesion: 0.13
Nodes (30): buildRowFromMap(), buildTeamNameMap(), computeAgeFromBirthdate(), escapeCsvValue(), extractDirectTeamName(), extractPlayStyles(), extractTeamId(), extractTeamsFromFiltersPayload() (+22 more)

### Community 9 - "App Electron e package.json"
Cohesion: 0.07
Nodes (27): { app, BrowserWindow, protocol, net }, path, { pathToFileURL }, author, dependencies, better-sqlite3@^11.0.0, description, devDependencies (+19 more)

### Community 10 - "Atualização de Elencos"
Cohesion: 0.17
Nodes (30): calculateMarketValue(), applyTransferPatch(), buildTeamDiff(), calcTeamOvr(), clampStat(), defaultDetailedStats(), defaultStatsForPlayer(), enrichPlayersFromCsv() (+22 more)

### Community 11 - "Motor de Partida e Narração"
Cohesion: 0.13
Nodes (25): matchInfo, registerMatchResult(), Storage, degradeStamina(), getRandomReferee(), getTeamDef(), loadOpponentData(), REFEREES (+17 more)

### Community 12 - "Enriquecimento de Posições"
Cohesion: 0.13
Nodes (22): COVER_TIERS, fetchFotmobSquad(), fotmobSearchTerms(), matchTsdbPlayer(), normalize(), parseDescriptionPosition(), parseFotmobSquadHtml(), parsePositionText() (+14 more)

### Community 13 - "Organização América do Sul"
Cohesion: 0.13
Nodes (24): ALT_POSITION_FOR, API_NATIVE_LEAGUES, BRASILEIRAO_CLUB_BASE_OVR, BRASILEIRAO_SERIE_B_CLUB_BASE_OVR, buildCsvRowFromValues(), buildSynthesizedStats(), clampStat(), CONMEBOL_CLUB_LEAGUES (+16 more)

### Community 14 - "Armazenamento e Saves"
Cohesion: 0.19
Nodes (16): _badgeWriteQueue, clear(), clearAllMirrors(), CRITICAL_MIRROR_SUFFIXES, del(), get(), getIdb(), getLocalStorageSafe() (+8 more)

### Community 15 - "Backfill Times ESPN"
Cohesion: 0.21
Nodes (17): addKnownTeam(), addToIndex(), backfillMissingTeamsFromEspn(), buildLeagueRosterIndex(), CLUB_AFFIXES, ESPN_LEAGUE_SLUGS, fetchJsonBestEffort(), flattenEspnAthletes() (+9 more)

### Community 16 - "Datas do Jogo e Pós-Jogo"
Cohesion: 0.26
Nodes (11): applyMatchResults(), replaceUnavailableStarter(), formatGameDateShort(), parseGameDate(), toGameDateStr(), advanceAfterFIFAWindow(), advanceAfterMatch(), getSeasonWeek() (+3 more)

### Community 17 - "Simulação de Seleções"
Cohesion: 0.36
Nodes (13): generateConfederationMatchday(), getSortedCodesForConfed(), simulateNationalMatch(), openFIFAMatchSimulation(), advanceKnockoutRound(), formatMatchScoreStr(), getAllActiveMatchesForCurrentStep(), getDisplayContext() (+5 more)

### Community 18 - "Áudio da Partida"
Cohesion: 0.27
Nodes (10): createNoiseBuffer(), getAudioContext(), isAudioMuted(), playGoal(), playMiss(), playSound(), playWhistle(), soundGoal (+2 more)

### Community 19 - "Workflow CI Jobs"
Cohesion: 0.20
Nodes (9): concurrency, cancel-in-progress, group, jobs, update, name, permissions, contents (+1 more)

### Community 20 - "IndexedDB KeyVal"
Cohesion: 0.36
Nodes (9): clear(), createStore(), openDB(), del(), get(), getDefaultStore(), keys(), promisifyRequest() (+1 more)

### Community 21 - "RNG com Semente"
Cohesion: 0.31
Nodes (5): createRNG(), generateSeed(), hashSeed(), mulberry32(), normalizeSeed()

### Community 22 - "Workflow CI Steps"
Cohesion: 0.25
Nodes (8): if, name, run, uses, with, steps, cache, node-version

### Community 23 - "Táticas e Força em Campo"
Cohesion: 0.57
Nodes (7): getFormMatchFactor(), calculateMatchPowers(), getPlayerOvr(), getRole(), getTacticalPositions(), normalizePos(), smartAssignToSlots()

### Community 24 - "Workflow CI Env"
Cohesion: 0.33
Nodes (6): INPUT_DRY_RUN, INPUT_KEEP_ORPHANS, INPUT_SOURCE, INPUT_URL, POSITION_DEBUG_TEAM, env

### Community 25 - "Workflow Input source"
Cohesion: 0.33
Nodes (6): source, default, description, options, required, type

### Community 26 - "Workflow Input debug_team"
Cohesion: 0.40
Nodes (5): default, description, required, type, debug_team

### Community 27 - "Workflow Input dry_run"
Cohesion: 0.40
Nodes (5): default, description, required, type, dry_run

### Community 28 - "Workflow Input input_url"
Cohesion: 0.40
Nodes (5): default, description, required, type, input_url

### Community 29 - "Workflow Input keep_orphans"
Cohesion: 0.40
Nodes (5): keep_orphans, default, description, required, type

### Community 30 - "Workflow Gatilhos"
Cohesion: 0.40
Nodes (5): on, schedule, workflow_dispatch, cron, inputs

## Knowledge Gaps
- **24 isolated node(s):** `RFC-4180`, `RFC-4180`, `./apiKeys.js`, `RFC-4180`, `Effective OVR (baseOvr + form x 1.5)` (+19 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 239 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **11 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `syncSquadWithAPI()` connect `Sincronização de Elencos` to `App Electron e package.json`, `Inicialização, Logs e Times`, `Gerador de Times e Migração DB`?**
  _High betweenness centrality (0.248) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `openMatchSimulation()` (e.g. with `applyMatchResults()` and `registerMatchResult()`) actually correct?**
  _`openMatchSimulation()` has 3 INFERRED edges - model-reasoned connections that need verification._
- **What connects `RFC-4180`, `RFC-4180`, `./apiKeys.js` to the rest of the system?**
  _24 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Núcleo UI e Painel` be split into smaller, more focused modules?**
  _Cohesion score 0.05639097744360902 - nodes in this community are weakly interconnected._
- **Why does `on` connect `Workflow Gatilhos` to `Workflow CI Jobs`?**
  _High betweenness centrality (0.060) - this node is a cross-community bridge._
- **Should `Liga, Calendário e Escudos` be split into smaller, more focused modules?**
  _Cohesion score 0.05048518227117755 - nodes in this community are weakly interconnected._
- **Should `Inicialização, Logs e Times` be split into smaller, more focused modules?**
  _Cohesion score 0.071150766415008 - nodes in this community are weakly interconnected._