# Changelog - Corner Tactical Manager

## 3.11.0

### Camada 2 visual da partida
- Palco 2D (Canvas 105/68) no topo da coluna central, em dois ritmos: ambiente, com lances curtos de 2–5 toques por minuto sincronizados com a narração, e especiais de gol e expulsão que seguram o relógio de apresentação — placar e log só mudam no quadro de impacto.
- Destaques curtos sem pausar (cartão amarelo, erro forçado da pressão alta, exaustão e trave) e quadro parado de VAR com selo, durante as pausas já existentes.
- Botão Pular (e tecla Esc) nos especiais, com orçamento de tempo segurado por partida (25s em 1x, 60% em 2x, 35% em 4x) e versão curta quando perto do teto; movimento reduzido respeitado.
- Cores de kit com reserva quando as cores se confundem (usuário sempre na principal, mesmo visitante), formas distintas por time (círculo × losango) para daltonismo, separação mínima entre pontos e saída do autor na área/setor do lance.
- 1x assistível: partida completa em cerca de 4 minutos reais (2x e 4x proporcionais), com especiais incluídos.
- Postura, pressão, ritmo e marcação movem visivelmente o bloco no palco (altura, largura, compactação e velocidade), com transição suave após a troca — inclusive os selects ligando na abertura da partida.
- Prancheta vira overlay com aba abaixo de 1180px; tela da partida cabe em 1366×768 e 1280×720 sem rolagem da página, com transmissão com altura mínima legível e rolagem interna.
- Determinismo preservado: nenhum sorteio novo no motor; a apresentação usa semente visual própria e a mesma semente com as mesmas decisões produz o mesmo jogo e a mesma apresentação (com ou sem palco).

## 3.10.0

### Elenco principal de 23 relacionados + Time B
- Cada clube tem dois grupos: Principal (relacionados, no máximo 23 = 11 titulares + 12 no banco) e Time B (não relacionados).
- Organização automática inicial e botão "Organizar pelos melhores": escolhe os 23 por OVR (desempate por idade menor e id) respeitando cobertura mínima por linha — 2 goleiros, laterais LE/LD, alas PE/PD, defesa, meio e ataque — sem depender de sorteio.
- Manual no Elenco: abas Principal (x/23) e Time B, com ação de subir/descer por jogador; promover com o Principal cheio exige trocar com um relacionado (sugerimos o de menor OVR da mesma linha, sempre com confirmação); descer um titular repõe a escalação a partir do banco do Principal.
- Titulares e banco saem só do Principal — inclusive nos times da IA e nas substituições — e o Time B não aparece no banco nem entra em partida sem promoção.
- Jovem da fornada entra no Time B por padrão; contratado entra no Principal havendo vaga e no B caso contrário. Contratos, salários, mercado e aposentadoria valem para os dois grupos; liberado continua indo para os agentes livres.
- Saves antigos são migrados uma única vez na primeira carga (organização automática), sem consumir a sorte das partidas; salvar e recarregar preserva os grupos e as escolhas manuais.

### Estabilidade de layout
- Alturas reservadas nos painéis que antes pulavam ao receber conteúdo (placar, artilheiros, preview de substituição, banco da Prancheta, destaques do elenco, toolbar do inbox, plano de treino, KPIs e cabeçalho), com listas longas rolando por dentro.
- `scrollbar-gutter: stable` nos rolagens internas, para a barra de rolagem não alterar a largura do conteúdo ao aparecer e sumir.
- Transições restritas a `transform`/`opacity` e propriedades de pintura; troca de tela não anima mais altura ou largura de painéis, e o scroll é preservado ao filtrar elenco e ao ler mensagens.

## 3.9.0

### Agência tática na partida
- Postura, pressão, ritmo e marcação ajustáveis durante o jogo, com efeito real no cálculo de chances dos dois lados e na narração da causa.
- Padrão neutro sem efeito no resultado; sugestão de decisão no intervalo pode ser ignorada.

### Sincronização com a liga API
- Posições detalhadas (LD/LE/PD/PE) vêm da base local na criação via API; idade, OVR e atributos continuam vindo da API.
- Opção `league_api` preselecionada e em evidência na criação de carreira.

### Confiança por resultado
- Causa da variação nomeia o adversário também nas partidas fora de casa, em vitória e em derrota.

## 3.8.1

### Confiança por resultado de partida (carreira)
- Vitória do usuário: diretoria +1, torcida +2; vitória por 3 ou mais gols de margem dá +1 extra à torcida.
- Empate: sem variação de confiança nem troca da causa exibida.
- Derrota: diretoria -2, torcida -2; derrota por 3 ou mais gols de margem dá -1 extra à torcida.
- Aplicado apenas na partida do usuário, uma única vez por resultado (idempotência via `matchKey`), com clamp 0-100 e causa em português (placar e adversário).
- Verificação de ultimato após cada variação de confiança.
- Causa da última variação passível de exibição na dashboard de confiança.
