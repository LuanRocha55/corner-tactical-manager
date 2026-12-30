# ⚽ Corner — Tactical Manager

O **Corner — Tactical Manager** é uma plataforma de gestão técnica e simulação de futebol construída com JavaScript modular, prancheta tática interativa, análise visual de elenco e motor de partidas em tempo real — executável tanto no navegador quanto como aplicativo desktop via Electron.

## Visão Geral

### Prancheta Tática
Arraste os jogadores em campo e veja quanto cada um rende na vaga, compare titular e reserva antes de trocar, use a auto-escalação e escolha o estilo de jogo que vale desde o apito.

### Motor de Simulação em Tempo Real
Acompanhe placar dinâmico, log de eventos minuto a minuto, rigor do árbitro e estatísticas detalhadas de posse de bola, finalizações, passes e desarmes.

## Principais Funcionalidades

### Gestão de Carreira e Perfil
* **Múltiplos saves:** slots de carreira isolados no IndexedDB, com espelho em `localStorage` e memória caso o IndexedDB falhe, auto-reparo de banco vazio e backup completo (todas as carreiras) em JSON. Saves antigos (v1) continuam importáveis.
* **Perfil do treinador:** definição de estilo tático (Posse de Bola, Contra-Ataque, Ataque Total e Retranca) e formação favorita.
* **Base ampla de clubes:** 739 clubes reais em `data/teams/`, organizados em 64 ligas e competições com nomes em português, país, bandeira e escudos reais (`leagueCatalog.js`, `teamBadgeMap.js`, `badgeService.js`).
* **Elenco atualizado ao criar a carreira:** um save novo sincroniza o elenco do clube escolhido (veja *Sincronização de elencos* abaixo).
* **Caixa de entrada:** resultados de partidas, vendas e reforços e avisos da seleção (guarda até 120 mensagens, sem duplicatas). As datas vêm sempre da carreira (`coachInfo.currentDate`), nunca do relógio do sistema.
* **Painel:** cartão do próximo jogo (posição, OVR médio, forma e favoritismo), listas *Antes da partida* (último jogo, lesões, pendurados, energia dos titulares) e *Depois da partida* (próximo jogo, seleção/Data FIFA, janela de transferências), notícias agrupadas por dia com as não lidas ligadas à caixa de entrada (*Ver todas no Inbox*), confiança da diretoria e da torcida com a variação desde o último jogo, finanças (renda do último jogo em casa, saldo e folha, em €) e calendário do mês ligado à agenda da liga. Propostas recebidas ficam no Mercado e na caixa de entrada.
* **Botão Jogar:** um único botão amarelo no canto direito do cabeçalho (ex.: "▶ Jogar · Vasco × Remo · casa"), visível em todas as abas fora da partida.
* **Interface em pt-BR:** valores com vírgula decimal (ex.: €80,0M), competições com artigo ("pelo Brasileirão", "pela Premier League") e botão *Voltar ao Painel*.

### Gerenciamento de Elenco
* **Editor de atletas:** edição de atributos, posições, pé preferido, idade, nacionalidade e estilo de jogo.
* **Análise visual:** gráficos de radar em Canvas API para comparação de atributos entre atletas.
* **Mercado de transferências:** busca e filtros sobre todos os clubes, comparação com o titular da posição, negociação em duas etapas (clube e jogador) com paciência e rodadas, empréstimo com opção de compra, pré-contrato, propostas recebidas, observados e movimentações dos outros clubes, dentro da verba da diretoria.
* **Contratos:** em uma carreira nova, os vínculos iniciais variam de 12 a 48 meses pela semente da carreira. A renovação só pode ser proposta quando faltam 12 meses ou menos; se aceita, acrescenta 24 meses, aumenta o salário em 10% e cobra luvas de três salários mensais. A recusa não cobra luvas e fica registrada naquele mês: uma nova tentativa no mesmo mês não faz outro sorteio.
* **Agentes livres:** ao vencer, o contrato libera o jogador para a lista *Sem clube (agentes livres)* do Mercado por seis meses, sem taxa de transferência. Ele pode ser recontratado sem taxa, preservando o salário anterior; a assinatura cobra luvas de três salários mensais e estabelece um novo contrato de 24 meses. Para manter ao menos 11 atletas e um goleiro, a saída é adiada em um mês quando necessário.
* **Treinamento 2.0:** foco por setor (ataque, meio, defesa, goleiro, físico) ou por posição (`pos:XX`) para ensinar posições vizinhas, potencial de evolução por idade, plano semanal do time e sugestão automática dos melhores slots.
* **OVR efetivo pelo momento:** o OVR exibido e usado em jogo é o `baseOvr` somado ao bônus da forma (forma +1/+2 → +1/+2; forma −1/−2 → −2,5/−5). Um jogo move a forma em no máximo um degrau, então não sobe o OVR exibido mais de 1 ponto; o `baseOvr` continua valendo para mercado e evolução.
* **Estatísticas do time:** gols, assistências, notas médias e histórico da temporada.
* **Cores separadas:** badges de OVR (40-99) e de nota de partida (0-10) usam escalas de cor diferentes (`cardComponents.js`).

### Finanças
* **Folha salarial e receitas:** salário mensal proporcional ao valor de mercado, patrocínio e direitos de TV conforme o OVR do clube e renda de bilheteria por jogo em casa (`financeEngine.js`).
* **Extrato:** cada entrada e saída fica registrada, com fechamento automático na virada do mês.
* **Caixa x verba:** a tela de Finanças mostra o **Saldo em Caixa** (todo o dinheiro do clube) e a **Verba de Transferências**, a parte do caixa liberada pela diretoria para reforços (o restante fica reservado para folha e operação). O caixa não aparece no cabeçalho.

### Seleções (Hub Internacional)
* **Convites de seleções:** propostas para treinar seleções, renovadas depois de cada Data FIFA, com aceitar ou deixar o cargo (`script/international/`).
* **Convocação:** lista de 23 nomes (pelo menos 2 goleiros) escolhida na base global de jogadores e enviada até 7 dias antes da Data FIFA. O auxiliar só sugere.
* **Escalação e plano:** você escolhe os 11, o capitão, a formação e o estilo, que valem na partida jogada e na simulada.
* **Mundo:** ranking das 60 seleções com o OVR dos 11 titulares, vagas na Copa, últimos jogos e calendário.
* **Datas FIFA:** eliminatórias por confederação e amistosos internacionais seguem o calendário FIFA (`fifaCalendar.js`).

### Prancheta Tática
* **19 formações:** de 4-2-3-1 e 4-3-3 a 5-2-1-2 e 4-1-2-1-2 (`data/tactics.json`).
* **Posicionamento interativo:** arrastar jogadores no campo mostra onde cada um rende 100%, 85% ou 65%, e a nota na vaga usa a mesma conta da partida. Cada formação guarda o seu desenho, com *Arrumar* e *Salvar como tática*.
* **Força em campo:** ataque, defesa e controle do time com os bônus de estilo e formação, e os avisos de quem está fora de posição ou cansado.
* **Comparação:** titular e reserva lado a lado antes da troca, com o efeito na força do time.
* **Estilo do rival:** o adversário também entra com Posse, Contra-ataque, Ataque total ou Retranca, conforme o confronto (`rivalPlan` em `simTactics.js`).
* **Auto-escalação:** algoritmo que monta o melhor time titular conforme aptidão tática e avaliação.
* **Exportação:** salvamento da prancheta em imagem PNG (`html2canvas`) ou configuração JSON.

### Motor de Simulação e Temporada
* **Fluxo da partida em telas próprias:** Pré-jogo → Jogo → Banco → Pós-jogo, no layout das maquetes, sem rolagem de página em 1366x768 e 1920x1080, com a faixa da imagem do tema da competição.
  * **Pré-jogo** (abre ao clicar em Jogar): escalações em campo, OVR médio, destaque, técnico, posição na tabela, últimos 5 jogos e desfalques; favoritismo calculado pela força dos elencos e pelo mando, sem consumir sorteio do RNG; último confronto do histórico real ou aviso de que não há confronto anterior. Botões *Ajustar time* e *Começar partida*; sair só é possível antes de começar.
  * **Jogo:** placar, relógio, velocidades 1x, 2x, 4x e 6x, Espaço pausa, árbitro no cabeçalho, linha do tempo, narração (*Todos* / *Lances chave*), estatísticas e gráfico de fluxo da partida com a sigla do time na legenda (ex.: "Pressão do VAS"). *Finalizar* só aparece no apito final.
  * **Banco:** abrir pausa a partida e *Voltar ao jogo* retoma (se já estava pausada à mão, continua pausada). Tática, mini-campo arrastável com notas, reservas com filtros e cartões SAI/ENTRA; o quadro abaixo mostra só avisos (setor ou lado trocado, improvisado, capitão). Troca ou substituição confirmada durante um lance (escanteio, VAR, cartão) fica marcada como "entra quando o lance terminar" e é aplicada quando o lance termina: já conta no limite de 5, é cancelada com aviso se quem sairia for expulso no lance e não entra se a partida acabar antes.
  * **Pós-jogo** (tela própria, não mais modal): placar, gols com assistências, MVP unificado entre tela, Inbox e histórico, notas no estilo SofaScore dos dois times com a posição tática do pré-jogo (as do adversário incluem quem saiu, com o minuto, e contam nas notas da liga), estatísticas, fluxo e "o que mudou na tabela" com a posição antes e depois. *Confirmar* volta ao Painel. O pós-jogo dos últimos 40 jogos fica guardado no save e reabre pelo botão *Ver pós-jogo* do Inbox.
* **Simulação dinâmica:** narração e log de eventos com gols, cartões, substituições (somente antes dos 90'), pênaltis, VAR e sons de estádio sintetizados com Web Audio. A narração não repete a mesma frase em seguida (sorteio pelo RNG com semente), respeita concordância singular/plural e só alerta exaustão em jogadores realmente desgastados.
* **Simulação unificada dos jogos da IA:** liga, copa nacional e fases continentais usam o mesmo modelo de jogos automáticos. A quantidade esperada de gols depende da diferença de OVR dos elencos e do mando de campo (fator de casa, fator visitante ou campo neutro); a distribuição de gols usa Poisson limitada a 7 gols por equipe. Em finais ou decisões empatadas, a disputa de pênaltis tem conversão baseada no OVR de cada lado. Jogos controlados pelo usuário continuam no motor interativo próprio e não são substituídos por esta simulação.
* **Semente da carreira:** cada save guarda uma semente; com a mesma semente e a mesma sequência de ações, os resultados sorteados são reproduzíveis. Ela determina jogos simulados pela IA, copas e sorteios, lesões, propostas e convites, treinos e evolução de temporada. Cada partida simulada também registra sua própria semente no histórico.
* **Acréscimos e placar:** lances após 45' e 90' aparecem como acréscimo (45+2', 90+1'); artilheiros e cartões ficam numa lista compacta, sem nomes cortados.
* **Lesões e expulsões:** a partida pausa em lesão para substituição; expulsão do goleiro abre a vaga certa no gol.
* **Estatísticas completas:** posse de bola, chutes no alvo, passes, desarmes e defesas do goleiro.
* **Fator árbitro:** variação de rigor disciplinar em cada partida.
* **Ligas com divisões:** carreiras no Brasil ligam Série A e Série B; as faixas da tabela (classificação, rebaixamento) seguem o padrão EA FC. Empate em pontos, saldo e gols pró é desempatado pela ordem alfabética (pt-BR), o que também ordena a tabela inicial.
* **Calendário único:** Painel, Liga, caixa de entrada e simulador usam a mesma fonte (`buildUserSeasonSchedule` / `getNextUserFixture` em `leagueCore.js`): um só *Próximo Jogo*, com datas projetadas a partir da data da carreira e sem dois jogos no mesmo dia. Ao avançar pela Liga uma rodada cujo jogo do usuário ainda não foi jogado, a data da carreira usa o mesmo fluxo pós-jogo/mensal do Painel, mantendo cronograma compartilhado e caixa de entrada sincronizados.
* **Copas e continentais:** copa nacional por país (ex.: Copa do Brasil com 32 clubes brasileiros) e fases continentais.
* **Ligas sul-americanas:** clubes separados por país (Argentina, Chile, Colômbia etc.), com Brasileirão Série A sincronizado pela ESPN.

### Confiança, Objetivos e Eventos de Carreira
* **Confiança da diretoria e da torcida:** escala 0 a 100, inteira, começando em 50 em cada carreira nova. Exibida no Painel com medidores, a variação desde o último jogo (em saves antigos, a partir da primeira partida jogada na versão nova), a causa da última variação em uma frase e limite aplicado (clamp 0–100) depois de cada variação.
* **Objetivos de temporada:** três objetivos por temporada (Liga, Copa — só de competição disputada — e Gestão), com avaliação no meio e no fim pela caixa de entrada.
* **Ultimato:** dispara abaixo de 20 de confiança da diretoria, uma vez por queda, e reativa a partir de 30. Sem demissão nesta versão.
* **Eventos com decisão:** no máximo 1 evento por mês, 4 a 6 por temporada, sem repetir. Cada evento tem escolhas com consequências exatas (caixa, orçamento de transferências e confiança) e probabilidade quando há chance, prazo com escolha padrão aplicada automaticamente se não houver decisão, cancelamento se o alvo mudou e bloqueio se quebrar caixa ou elenco. O evento pendente sobrevive a salvar e recarregar, e a escolha é idempotente. O prazo vence no fim do 2º mês depois da oferta: no jogo seguinte vale a opção padrão, com aviso no Inbox (se o clube não pode mais cumprir a decisão, ela só se encerra). Decisão aberta atravessa a virada da temporada.
* **Carta da torcida:** chega ao Inbox depois de um resultado que muda a confiança da torcida em 3 ou mais (na prática, goleada feita ou sofrida), no máximo uma por semana. Cita o próximo jogo e não altera a confiança.
* **Determinismo isolado:** sub-semente própria derivada de hash(semente da carreira, temporada, "eventos"); a agenda da temporada é sorteada de uma vez na virada e o estado do gerador fica gravado no save. Nada de `Date.now` ou `Math.random` nos eventos.
* **Migração de save antigo:** idempotente, com backup, sem consumir o gerador aleatório. Temporada em andamento recebe confiança 50/50 e nenhum evento até a próxima virada.

## Tecnologias Utilizadas

| Camada | Tecnologias |
| --- | --- |
| **Interface & Core** | HTML5 Semântico, CSS3 Modular (Custom Properties, Grid, Flexbox) e JavaScript ES6+ Modules |
| **Desktop & Banco** | Electron (`^31.0.0`) e SQLite (`better-sqlite3`) com migração local |
| **Armazenamento Web** | IndexedDB (`idbKeyval`) para persistência offline no navegador |
| **Visualização & Mídia** | Canvas API (radares), Lucide 0.344.0 local, `html2canvas`, áudios OGG e Web Audio |
| **Dados externos** | EA FC Ratings API, ESPN, TheSportsDB (elencos e escudos), FotMob (posições detalhadas) e API-Football (opcional, com chave) |
| **Automação & Testes** | GitHub Actions e `node:test` |

## Estrutura do Projeto

```bash
corner/
├── assets/
│   ├── vendor/
│   │   └── lucide/         # Bundle local dos ícones Lucide 0.344.0
│   └── sounds/             # Efeitos sonoros de estádio e arbitragem (.ogg)
├── .github/workflows/
│   ├── tests.yml           # CI: roda test:app, test:tools e test:rng a cada push e PR
│   └── update-players.yml  # Atualização automática da base de jogadores
├── build_tools/
│   ├── update_all.js       # Pipeline completo: CSV → times JSON → SQLite
│   ├── fetch_ea_ratings.js # Coleta da EA FC Ratings API / importação de CSV externo
│   ├── gerador.js          # Gera data/teams/*.json a partir do CSV
│   ├── backfill_espn_teams.js     # Preenche clubes vazios via ESPN
│   ├── organize_south_america.js  # Separa ligas sul-americanas e sincroniza o Brasileirão
│   ├── update_squads.js    # Atualiza elencos (CSV, TheSportsDB, API-Football ou patch)
│   ├── sync_version.js     # Repassa APP_VERSION para o index.html (`npm run version:sync`)
│   ├── test_pipeline.js    # Testes do pipeline de dados
│   ├── test_rng_determinism.mjs   # Testes de determinismo do RNG
│   ├── test_fingerprint_424242.mjs # Impressão digital da partida com semente 424242
│   ├── test_ai_match_sim.js       # Testes da simulação unificada dos jogos da IA
│   ├── test_selecoes_convocacao.mjs # Testes de convocação das seleções
│   ├── test_selecoes_tela.mjs     # Testes das regras da tela de Seleções (lista, 11, prazo e força)
│   ├── test_career_events.mjs     # Testes de confiança, objetivos e eventos de carreira
│   ├── test_inbox_threads.mjs     # Testes das conversas do Inbox (agrupar, ler e arquivar)
│   ├── test_club_contracts.mjs   # Testes de clima, patrocínio, saídas de contrato e Federação
│   ├── test_negotiation.mjs      # Testes das regras de negociação
│   ├── test_negotiation_contracts.mjs # Negociação com transfer ban, verba e papel prometido
│   ├── test_squad_groups.mjs      # Testes dos grupos do elenco (principal e banco)
│   ├── test_visual_stage.mjs, test_visual_determinism.mjs, test_prematch.mjs # Testes das telas e do determinismo visual
│   └── test_resilience_nav.js     # Testes de storage, navegação, ligas, sync e regressões
├── assets/flags/           # Bandeiras das seleções (country-flag-icons, MIT)
├── css/                    # Folhas de estilo modularizadas (base, board, national, simulation, views)
├── data/
│   ├── teams/              # Arquivos JSON individuais de elencos e clubes
│   ├── tactics.json        # Configurações de formações táticas
│   └── teamsList.json      # Índice de clubes disponíveis
├── database/
│   ├── migrate_db.js       # Script de migração para SQLite
│   └── players.db          # Base local de jogadores
├── script/
│   ├── core/               # Motor central, storage, finanças, transferências, calendário, treino, ligas, escudos, sync de elencos e logs
│   ├── international/      # Seleções: convites, convocações e jogos internacionais
│   ├── league/             # Gestão de ligas, rodadas e eventos de temporada
│   ├── match/              # Match engine, narrador, pós-jogo e pênaltis
│   ├── player/             # Editor de atletas
│   ├── simulation/         # Áudio, núcleo de simulação (simCore) e táticas em jogo (simTactics)
│   ├── tactics/            # Posicionamento em campo e algoritmos táticos
│   └── ui/                 # Renderização, drag-and-drop, modais e gráficos
├── all_players.csv         # Base canônica de jogadores (EA FC)
├── index.html              # Ponto de entrada da aplicação
├── main.js                 # Processo principal do Electron (`npm start`)
└── package.json            # Dependências e scripts (Electron / SQLite)
```

## Como Executar

### Opção 1 — Navegador (Live Server)
Como o projeto usa **ES6 Modules**, não abra o `index.html` diretamente via `file://`.

1. Abra a pasta do projeto no [VS Code](https://code.visualstudio.com/).
2. Instale a extensão **Live Server**.
3. Clique em **Go Live** no canto inferior direito para abrir em `http://127.0.0.1:5500`.

**Recomendado para jogar:** `npm run jogar` (ou `node desktop/serve.js`) e abra `http://localhost:8010`. Além do navegador, as carreiras ficam em `Documentos/Corner Tactical Manager/saves` (mude com a variável `CORNER_SAVES`), então sobrevivem a troca de porta, navegador ou versão. O Electron usa a mesma pasta.

Ou, com Python instalado: `python3 -m http.server` na pasta do projeto e abra `http://localhost:8000`.

O jogo também roda no **GitHub Pages**, publicado a partir da branch `main`.

### Publicar uma nova versão
A versão de cache do jogo fica só em `script/core/appVersion.js` (`APP_VERSION`, hoje `3.12.0`). A cada deploy:

1. Mude `APP_VERSION`.
2. Rode `npm run version:sync`. Ele atualiza o `?v=` dos CSS e scripts e o rótulo de versão do rodapé no `index.html`, e regenera o import map que versiona cada módulo de `script/`.

Não edite o bloco `IMPORTMAP` do `index.html` à mão. Ao criar um arquivo de módulo novo em `script/`, rode `npm run version:sync` também, para ele entrar no import map. Assim o navegador com cache antigo não mistura arquivos de deploys diferentes.

### Opção 2 — Aplicativo Desktop (Electron)
O `main.js` abre o jogo numa janela própria e serve os arquivos do projeto pelo endereço interno `app://game/`, então os ES Modules e a leitura de `data/` funcionam como no navegador. Use **F12** (ou **Ctrl+Shift+I**) para abrir o DevTools.

```bash
npm install
npm start
```

Para rodar a migração da base SQLite quando necessário:
```bash
npm run migrate
```

### Atualização Automatizada da Base de Jogadores

* **Via GitHub Actions (recomendado se a rede local bloquear `drop-api.ea.com`):**
  1. No repositório do GitHub, acesse **Actions → Update Players Database → Run workflow** (também roda automaticamente todo dia 1º do mês).
  2. O workflow atualiza `all_players.csv`, `data/teams/*.json`, `data/teamsList.json` e `database/players.db` e faz commit na `main`.
  3. Depois, basta rodar `git pull` localmente.

* **Atualização completa direto da EA Ratings API** (baixa/atualiza `all_players.csv`, regenera `data/teams/*.json` + `data/teamsList.json`, remove órfãos e migra para `database/players.db`):
```bash
npm run update:all
```

* **Importar e padronizar um CSV externo (Kaggle / SoFIFA / EA FC 26+)** e regenerar tudo:
```bash
npm run update:all -- --source=csv --input=./eafc26.csv
```

* **Apenas regenerar clubes e SQLite a partir do `all_players.csv` atual**:
```bash
npm run update:all -- --skip-fetch
```

> **Proxy corporativo / TLS:** Se a rede interceptar HTTPS com certificado próprio, execute usando o repositório de certificados do sistema (`node --use-system-ca build_tools/update_all.js`) ou informe o certificado via `NODE_EXTRA_CA_CERTS=<caminho.pem>`.

### Atualizar elencos de clubes específicos
O `update_squads.js` atualiza só os clubes que você escolher:
```bash
node build_tools/update_squads.js --source=csv --csv=./eafc26.csv --team="Real Madrid"
node build_tools/update_squads.js --source=thesportsdb --team="Real Madrid"
node build_tools/update_squads.js --source=apifootball --team="Arsenal" --key=SUA_CHAVE
node build_tools/update_squads.js --source=patch --patch=./build_tools/transfers_patch.example.json
```
Todos aceitam `--dry-run`. Rode `npm run update:squads` sem argumentos para ver a ajuda.

**Fontes com papéis distintos:** TheSportsDB é usado na sincronização de elencos e na busca de escudos, inclusive por `build_tools/update_squads.js`. FotMob é usado nos scripts de `build_tools` para enriquecer posições detalhadas; não substitui TheSportsDB. No enriquecimento, o setor vem da ESPN, os detalhes de posição vêm do FotMob e o pé preferido pode vir da TheSportsDB.

### Opções úteis do `update:all`
| Opção | O que faz |
| --- | --- |
| `--dry-run` | Simula sem gravar nada |
| `--keep-orphans` | Mantém JSONs de clubes que saíram do CSV |
| `--no-espn-backfill` | Não preenche clubes vazios via ESPN |
| `--no-organize-sa` | Não reorganiza as ligas sul-americanas |
| `--no-brasileirao` | Não sincroniza o Brasileirão Série A pela ESPN |
| `--skip-sqlite` / `--strict-sqlite` | Pula a migração SQLite / falha se `better-sqlite3` faltar |

A lista completa sai com `npm run update:all -- --help`.

## Sincronização de Elencos no Jogo

Dentro do jogo, o elenco do clube é atualizado assim (`script/core/squadSync.js`):

1. **API-Football**, se houver chave configurada (veja abaixo).
2. Senão, **TheSportsDB** (grátis) ou **ESPN** ao vivo, cruzando os atletas com a base EA FC para manter os atributos.
3. Ligas fora do EA FC usam só a API, sem ler o `all_players.csv`.
4. Sem rede, o jogo usa a base local (`all_players.csv` / `data/teams`).

Também dá para **importar um elenco em JSON ou CSV** pelo botão *Importar Elenco* no app.

### Chave da API-Football (opcional)
O arquivo `script/core/apiKeys.js` fica no `.gitignore` e **não existe** no GitHub Pages. Para usar a API-Football localmente, copie `script/core/apiKeys.example.js` para `script/core/apiKeys.js` e preencha sua chave, ou salve-a no `localStorage` em `FUT_API_KEY`. O jogo carrega a chave de forma opcional (`apiConfig.js`), então funciona sem ela.

## Testes

```bash
npm run test:tools   # pipeline de dados (EA, CSV, ESPN, ligas sul-americanas) — 20 testes
npm run test:app     # storage, navegação entre as 13 telas, ligas/copas, contratos, agentes livres, simulação da IA, convocações, Data FIFA, tempo dia a dia, Lucide e regressões — 148 testes
npm run test:rng     # determinismo do RNG de partidas e da carreira, impressão digital 424242 — 15 testes
npm run test:visual  # telas da partida, pré-jogo e determinismo visual — 95 testes
npm run test:career-events  # confiança, objetivos, ultimato e eventos de carreira — 30 testes
npm run test:board          # Prancheta: rendimento na vaga, força do time e estilo do rival — 9 testes
npm run test:squad-groups   # grupos do elenco (principal e banco) — 12 testes
npm run test:saves      # saves em arquivo — 9 testes
npm run test:market     # regras e save do Mercado — 23 testes
npm run test:crests     # escudos de todos os clubes — 5 testes
npm run test:narrator   # narração sem mudar o resultado — 6 testes
node build_tools/playtest_mercado.mjs   # joga o fluxo do Mercado no Chrome
npm run test:contracts      # clima, patrocínio, saídas de contrato e Federação — 27 testes
npm run test:negotiation    # negociação, transfer ban e papel prometido — 42 testes
npm run test:rosters        # elencos dos outros clubes e mercado entre eles — 43 testes
```
O workflow de atualização da base roda `test:tools` antes de gravar qualquer dado. O `test:app` falha se o `index.html` estiver desatualizado em relação a `APP_VERSION` (falta rodar `npm run version:sync`).

**CI:** o workflow `.github/workflows/tests.yml` roda `test:app`, `test:tools` e `test:rng` a cada push e pull request (aba **Actions → Testes** no GitHub). Ele só avisa: o GitHub Pages publica direto da `main`, então um teste falhando marca o commit com ❌, mas não impede a publicação.

## Proteção Anti-Crash

O `index.html` inclui um monitor de inicialização que detecta abertura incorreta via `file://`, captura erros de carregamento de módulos (404) e exibe alertas amigáveis com instruções de diagnóstico em caso de falha assíncrona.

* **Logs de diagnóstico:** o `appLogger.js` guarda erros de runtime, avisos de sync e eventos de partida/escalação. Pelo alerta de erro dá para ver, copiar ou baixar os logs em `.txt`.
* **CSP:** o `index.html` tem uma Content-Security-Policy que só libera os domínios usados (EA/ESPN/TheSportsDB/API-Football, flagcdn, cdnjs, Google Fonts). Ao adicionar uma API nova, inclua o domínio no `connect-src` ou `img-src`.
* **Ícones:** o bundle UMD minificado de [Lucide 0.344.0](https://www.npmjs.com/package/lucide/v/0.344.0) vem do pacote npm e é servido localmente de `assets/vendor/lucide/`, sem CDN, sob a [licença ISC](assets/vendor/lucide/LICENSE). O arquivo local omite a referência ao mapa de código-fonte. O parâmetro `?v=` segue a versão do app via `npm run version:sync`.
* **Cache-busting:** CSS, scripts e todos os módulos de `script/` (via import map) são carregados com `?v=X.Y.Z`, a partir de `APP_VERSION`. Veja [Publicar uma nova versão](#publicar-uma-nova-versão).

## Changelog

### 3.12.0 (atual)
* **Mercado e Negociação:** lista com filtros, tela de negociação com prazos e rodadas, empréstimo com opção de compra, pré-contrato e compra no crédito.
* **Inbox por assunto:** conversas com um papel para cada remetente, decisões respondidas ali mesmo e carta da torcida.
* **Contratos:** patrocínio das mangas, dispensas, Federação e clima de quatro grupos.
* **Saves em arquivo**, 739 clubes com fonte de escudo conferida, narração variada e telas em escala única.

### 3.11.1
* **Telas dedicadas da partida:** Pré-jogo → Jogo → Banco → Pós-jogo (no lugar do modal), com tema da competição, fluxo da partida, linha do tempo, notas SofaScore dos dois times e impacto na tabela/agregado.
* **Painel e navegação:** Painel reorganizado e botão *Jogar* único no canto direito do cabeçalho.
* **Partida:** acréscimos reais nos dois tempos, adversário com substituições táticas e por desgaste, e descanso mínimo de 3 dias entre jogos. A referência da semente `424242` mudou de 2x1 para 3x0.
* **Elenco e scouting:** habilidades específicas e perfil técnico na ficha, no Mercado, nas Ligas e nas Seleções, e coluna de jogos ordenável.
* **Correções de playtest:** calibração de OVR da API nativa (sem travar em 84), XI balanceado, técnico do adversário preenchido, bloqueio de substituições da IA aos 90+, MVP unificado entre pós-jogo/Inbox/histórico, posições táticas preservadas do pré-jogo ao pós-jogo, perfil do treinador sem rolagem e com contraste corrigido, concordância singular/plural na narração, alerta de exaustão restrito a desgaste real, volume realista de faltas e escanteios sem gastar sorteio da partida e vírgula decimal padronizada.

### 3.11.0
* **Camada visual da partida:** palco determinístico com semente visual isolada, especiais de gol/expulsão e relógio minuto a minuto.

### 3.10.0
* Elenco principal de 23 relacionados + Time B (`squadGroups.js`) e estabilidade de alturas/scrollbars nas telas.

### 3.9.0
* Agência tática em partida (postura, pressão, ritmo e marcação), liga API com posições da base local e causa explícita na confiança.

### 3.8.1
* Impacto do resultado de cada partida na confiança da diretoria e da torcida (com idempotência por `matchKey` e verificação de ultimato).

### 3.8.0
* Confiança da diretoria e da torcida (0–100, início 50), três objetivos de temporada, ultimato abaixo de 20 e eventos com decisão determinísticos na inbox.
* Migração de save antigo idempotente com backup.
* Nova suíte `test:career-events` (atualmente com 26 testes).

## Autor

Desenvolvido por **Luan Rocha** ([@LuanRocha55](https://github.com/LuanRocha55)).
