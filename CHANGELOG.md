# Changelog - Corner Tactical Manager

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
