# Changelog - Corner Tactical Manager

## 3.8.1

### Confiança por resultado de partida (carreira)
- Vitória do usuário: diretoria +1, torcida +2; vitória por 3 ou mais gols de margem dá +1 extra à torcida.
- Empate: sem variação de confiança nem troca da causa exibida.
- Derrota: diretoria -2, torcida -2; derrota por 3 ou mais gols de margem dá -1 extra à torcida.
- Aplicado apenas na partida do usuário, uma única vez por resultado (idempotência via `matchKey`), com clamp 0-100 e causa em português (placar e adversário).
- Verificação de ultimato após cada variação de confiança.
- Causa da última variação passível de exibição na dashboard de confiança.
