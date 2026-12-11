# Changelog - Corner Tactical Manager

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
