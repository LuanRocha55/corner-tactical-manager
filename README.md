# ⚽ Corner — Tactical Manager

O **Corner — Tactical Manager** é uma plataforma de gestão técnica e simulação de futebol construída com JavaScript modular, prancheta tática interativa, análise visual de elenco e motor de partidas em tempo real — executável tanto no navegador quanto como aplicativo desktop via Electron.

## Capturas do Jogo

### Prancheta Tática e Entrosamento
Arraste e posicione os jogadores em campo, visualize conexões de entrosamento, ative a auto-escalação pelo melhor XI e alterne estilos de jogo em tempo real.

### Motor de Simulação em Tempo Real
Acompanhe placar dinâmico, log de eventos minuto a minuto, rigor do árbitro e estatísticas detalhadas de posse de bola, finalizações, passes e desarmes.

## Principais Funcionalidades

### Gestão de Carreira e Perfil
* **Múltiplos saves:** sistema de slots de salvamento local com IndexedDB e exportação/importação de backup em JSON.
* **Perfil do treinador:** definição de estilo tático (Posse de Bola, Contra-Ataque, Ataque Total e Retranca) e formação favorita.
* **Base ampla de clubes:** seleção visual de equipes reais carregadas a partir de arquivos JSON individuais em `data/teams/`.

### Gerenciamento de Elenco
* **Editor de atletas:** edição de atributos, posições, pé preferido, idade, nacionalidade e estilo de jogo.
* **Análise visual:** gráficos de radar em Canvas API para comparação de atributos entre atletas.
* **Mercado de transferências:** compra, venda e controle de orçamento do clube ao longo da temporada.
* **Treinamento e histórico:** acompanhamento de gols, assistências, notas médias e evolução do elenco.

### Prancheta Tática
* **Posicionamento interativo:** arrastar e soltar jogadores no campo com atualização imediata de posição e nota.
* **Auto-escalação:** algoritmo que monta o melhor time titular conforme aptidão tática e avaliação.
* **Entrosamento:** visualização das conexões entre atletas em campo.
* **Exportação:** salvamento da prancheta em imagem PNG (`html2canvas`) ou configuração JSON.

### Motor de Simulação e Temporada
* **Simulação dinâmica:** narração e log de eventos com gols, cartões, substituições, pênaltis e efeitos sonoros de estádio.
* **Estatísticas completas:** posse de bola, chutes no alvo, passes, desarmes e defesas do goleiro.
* **Fator árbitro:** variação de rigor disciplinar em cada partida.
* **Campeonatos e calendário:** gerenciamento de rodadas, tabela, competições continentais e calendário da temporada.

## Tecnologias Utilizadas

| Camada | Tecnologias |
| --- | --- |
| **Interface & Core** | HTML5 Semântico, CSS3 Modular (Custom Properties, Grid, Flexbox) e JavaScript ES6+ Modules |
| **Desktop & Banco** | Electron (`^31.0.0`) e SQLite (`better-sqlite3`) com migração local |
| **Armazenamento Web** | IndexedDB (`idbKeyval`) para persistência offline no navegador |
| **Visualização & Mídia** | Canvas API (radares), [Lucide Icons](https://www.google.com/search?q=https%3A%2F%2Flucide.dev%2F), `html2canvas` e áudios OGG |

## Estrutura do Projeto

```bash
corner/
├── assets/
│   └── sounds/             # Efeitos sonoros de estádio e arbitragem (.ogg)
├── build_tools/
│   └── gerador.js          # Utilitário de geração e mapeamento de atletas
├── css/                    # Folhas de estilo modularizadas (base, pitch, sidebar, simulation, views)
├── data/
│   ├── teams/              # Arquivos JSON individuais de elencos e clubes
│   ├── tactics.json        # Configurações de formações táticas
│   └── teamsList.json      # Índice de clubes disponíveis
├── database/
│   ├── migrate_db.js       # Script de migração para SQLite
│   └── players.db          # Base local de jogadores
├── docs/
│   └── screenshots/        # Capturas de tela exibidas neste README
├── script/
│   ├── core/               # Motor central, storage, transferências, calendário e treino
│   ├── league/             # Gestão de ligas, rodadas e eventos de temporada
│   ├── match/              # Match engine, narrador, pós-jogo e pênaltis
│   ├── player/             # Editor de atletas
│   ├── simulation/         # Áudio, núcleo de simulação e ajustes táticos
│   ├── tactics/            # Posicionamento em campo e algoritmos táticos
│   └── ui/                 # Renderização, drag-and-drop, modais e gráficos
├── index.html              # Ponto de entrada da aplicação
└── package.json            # Dependências e scripts (Electron / SQLite)
```

## Como Executar

### Opção 1 — Navegador (Live Server)
Como o projeto usa **ES6 Modules**, não abra o `index.html` diretamente via `file://`.

1. Abra a pasta do projeto no [VS Code](https://www.google.com/search?q=https%3A%2F%2Fcode.visualstudio.com%2F).
2. Instale a extensão **Live Server**.
3. Clique em **Go Live** no canto inferior direito para abrir em `http://127.0.0.1:5500`.

### Opção 2 — Aplicativo Desktop (Electron)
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

## Proteção Anti-Crash

O `index.html` inclui um monitor de inicialização que detecta abertura incorreta via `file://`, captura erros de carregamento de módulos (404) e exibe alertas amigáveis com instruções de diagnóstico em caso de falha assíncrona.

## Autor

Desenvolvido por **Luan Rocha** ([@LuanRocha55](https://www.google.com/search?q=https%3A%2F%2Fgithub.com%2FLuanRocha55)).
