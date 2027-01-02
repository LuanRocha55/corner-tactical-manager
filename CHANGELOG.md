# Changelog - Corner Tactical Manager

## Em desenvolvimento

### Correções de elenco e registro de duplas
- Drible detalhado preenchido nos 17.883 jogadores, a partir do `all_players.csv` (`node build_tools/fill_dribbling.js`).
- A etiqueta de forma na Ficha mostra o valor que entra no OVR (+1, +2, −2,5 ou −5).
- O destaque *Artilheiro* do Elenco usa os gols do elenco principal, com traço antes do primeiro gol.
- A Inbox traz um destaque só do elenco, em vez de duas mensagens quase iguais.
- O save passa a guardar jogos como titular (`starts`) e jogos por dupla (`pairGames`), em `script/core/partnerships.js`. Ainda sem efeito na partida.

### Prancheta nova
- Tela refeita pela maquete v2 de 29/12, em três colunas: controles e força do time, campo deitado com os reservas embaixo, e o jogador escolhido com quem cobre melhor a vaga.
- A nota no campo já desconta a posição, pela mesma conta da partida: 100% na posição dele, 85% na mesma linha, 65% em outra. Antes a tela mostrava uma queda bem menor.
- Arrastar mostra onde o jogador rende. *Arrumar* desfaz o desenho, *Salvar como tática* cria uma sua, e trocar de formação guarda o desenho de cada uma.
- Tocar num reserva com um titular escolhido compara os dois antes da troca. Suspenso ou lesionado mostra quem pode subir do Time B.
- O estilo de jogo é escolhido na Prancheta e vale desde o apito.
- Postura, pressão e ritmo também são escolhidos na Prancheta, ficam salvos na carreira e valem desde o apito. Trocar no Banco vale só naquele jogo. Os avisos apontam combinações que se contradizem.
- Força em quatro setores (Gol, Defesa, Meio e Ataque) e estrelas *na liga*, com meias: 3 é a média dos outros clubes da divisão e cada meia estrela vale 1,5 de OVR.
- Sem jogador escolhido, a coluna da direita mostra o radar do time e os bônus de estilo e formação.
- *Auto-escalar* preenche a vaga sem especialista com quem mais rende nela.
- A energia mostrada e usada na força do time é a prevista para o dia do jogo.
- Corrigido: vaga arrastada até a borda do campo contava como meio de campo.

### Elenco em três visões
- A tabela de 15 colunas virou três visões: *Geral*, *Contrato* (salário, fim do contrato, renovação e situação no mercado) e *Temporada* (jogos como titular e como reserva, gols, notas e amarelos).
- Filtro por botões GOL, DEF, MEI e ATA, com contagem, pela posição natural do jogador.
- Menu ⋯ em cada linha: abrir a ficha, subir ou descer e mudar a situação no mercado, que trava depois que você responde a uma proposta por ele. O botão de subir e descer continua na linha.
- A situação separa titular, reserva, suspenso, lesionado e pendurado; no Time B, aparece *Disponível*.
- O rodapé resume a lista: OVR e idade médios, folha, contratos que terminam no ano, gols e nota média.
- O save passa a guardar os jogos em que cada um entrou do banco (`benchGames`). Quem já tinha jogos antes desse registro mostra traço em *Titular* e *Reserva* até a próxima temporada.
- Corrigido: nomes cortados embaixo nos cartões de destaque.

### Ficha do jogador
- Ficha refeita em três colunas: quem é e onde joga, atributos com as habilidades específicas e a temporada, e o que dá para fazer com ele.
- Abre também jogadores de outros clubes: *Ver ficha completa* no Mercado compara com o seu titular da posição, e na Negociação mostra a conversa e o que muda se ele sair ou chegar.
- Vindo do Elenco, as setas da tela e do teclado passam para o anterior e o próximo, com o filtro e a ordem da lista.
- As barras usam as cores das notas de desempenho, com azul a partir de 90. O contrato aparece com mês e ano.
- Venda rápida e Rescindir ficam no menu ⋯. Eles e a situação no mercado só travam depois que você responde a uma proposta, também em *Minhas vendas*.
- O save passa a guardar jogos do banco por competição (`compStats[...].benchGames`).
- Corrigido: a regra de escala única tinha um parêntese faltando e o navegador a ignorava. Elenco, Ficha, Treinos, Liga, Seleções, Finanças, Stats, Inbox e menus voltam a crescer em telas maiores que 1366x768.

### Rival com estilo de jogo
- O adversário entra com Posse, Contra-ataque, Ataque total ou Retranca, conforme a diferença de força, o mando e o elenco. Antes só você tinha os bônus de estilo, e a partida ficava mais fácil do que devia.
- O pré-jogo mostra o estilo dos dois times. Vale também nos jogos da seleção que você treina.
- Impressão digital 424242: idêntica com a regra desligada (`coachInfo.rivalTactics = false`). Terceira impressão em `fingerprint_424242_rival.json`, com ela ligada.

### Tempo dia a dia

- A data da carreira passa a ser o dia de hoje, e o dia do próximo jogo fica guardado à parte. Fora do dia de jogo, o botão amarelo do cabeçalho vira Continuar (passa um dia); "Ir até o jogo" avança sozinho e para no primeiro dia que pede decisão (proposta, negociação, evento, Federação, patrocínio).
- Tudo que dependia do pulo entre jogos passa a acontecer no dia certo: virada do mês no dia 1, contratos e Federação, Sem clube, Mercado, mesa de negociação e eventos. As datas dos jogos e a temporada continuam as mesmas.
- Propostas por jogadores à venda são sorteadas todo dia, com a chance diária ajustada para dar a mesma chance semanal de receber proposta. Como cada dia sorteia, a média semanal sobe um pouco (interesse alto: de 0,45 para cerca de 0,57 proposta por semana; continua o limite de 3 por jogador). Nos pulos (Data FIFA, virada de temporada) a chance soma os dias do pulo.
- Os botões de jogo dos cartões da Inbox seguem a mesma regra: antes do dia do jogo, avançam até ele parando no que pede decisão. O treino continua sorteado pelo dia do jogo, então treinar em outro dia da semana não muda o resultado.
- O "Avançar um dia" da negociação só passa o dia; não adia mais o jogo.
- Save antigo abre no dia do jogo, como antes.
- Impressão digital 424242: os 10 jogos, sorteios, gols, cartões, lesões e tabela iguais. Referência regravada só por causa do extrato: a oferta das mangas agora chega no dia seguinte ao 1º jogo, a marca padrão é escolhida em 24/01 e a 1ª parcela (+€185.000) já entra no fechamento de 01/02; o extrato fica em ordem cronológica (caixa de 29.310.161 para 29.495.161).
- Segunda impressão 424242 (mercado entre clubes ligado): placares, tabela e negócios entre clubes iguais; regravada pelo mesmo motivo das mangas (caixa de 29.310.161 para 29.495.161, verba de transferências de 19.655.081 para 19.747.581).
- Continuar e "Ir até o jogo" atualizam os elencos dos outros clubes, como a troca de aba; sem isso os rivais chegavam ao dia do jogo com a força da semana anterior.

### Data FIFA dia a dia

- A Data FIFA vira uma sequência de dias: o torneio é montado e gravado no primeiro dia, cada rodada ou fase cai no seu dia (Eliminatórias nos dias 0 e 3; Copas Continentais 0, 7 e 14; Copa do Mundo 0, 5, 10 e 15), e os dias entre elas são dias normais, com Continuar, Mercado e o resto. O botão mostra "Simular · evento · etapa", ou Jogar para o técnico da seleção que joga.
- O fechamento (histórico, campeões, propostas de seleção, retorno dos convocados e a mensagem "Retorno Data FIFA") acontece uma vez, depois da última etapa, e o próximo jogo do clube fica na mesma data de antes.
- Sorteios presos ao dia de início da janela, como antes; os placares só mudam se o elenco do clube mudar entre uma etapa e outra. Resultados e histórico do técnico passam a levar a data de cada etapa.
- Durante a Data FIFA, o "Depois da partida" do Painel mostra o próximo jogo do clube (antes pulava um).
- Save fechado no meio da janela continua do mesmo ponto. Clique duplo em Concluir, falha ao gravar uma etapa e queda do app no fechamento não repetem nem pulam etapas. Na virada de temporada, uma janela ainda aberta é descartada.

### Técnico de seleção joga como no clube

- Na Data FIFA, quem treina uma seleção joga cada etapa pelo pré-jogo, pela partida, pelo Banco e pelo pós-jogo do clube: formação, estilo, trocas e pênaltis no mata-mata. A tela antiga da seleção saiu.
- O placar jogado entra na etapa, no Ranking FIFA e no histórico do técnico. Depois do pós-jogo aparecem os outros jogos da rodada, e a súmula vai para o Inbox.
- Salvar tática, na partida da seleção, guarda a formação, as posições arrastadas e os 11 da seleção para as próximas partidas, e a aba Seleções mostra esse time. Se um dos 11 sair ou se machucar, só a vaga dele muda. A tática, as finanças e a tabela do clube não mudam.
- Convocados do seu clube pela seleção que você treina voltam com o que fizeram nas partidas que você jogou: jogos, gols, assistências, nota, energia e lesão, com a mesma recuperação e a mesma duração de lesão do clube. O cansaço passa de uma rodada para a outra, e quem se machuca fica fora do resto da janela. Cartões não geram suspensão. As outras seleções continuam no sorteio de antes.
- Nomes curtos nos campinhos mantêm o sufixo: "Vini Jr." em vez de "Jr.".
- Falha ao gravar no fechamento da Data FIFA não soma mais jogos e gols em dobro na nova tentativa.
- Corrigido: nos pênaltis, com o seu time visitante, o placar das cobranças aparecia invertido (vale também para o clube).

### Energia dia a dia

- A energia volta um pouco por dia até o próximo jogo, em vez de voltar toda logo após a partida. O total é o mesmo de antes: +25 para quem jogou e +35 para quem não jogou, até 100.
- Os avisos de energia do Painel, do cabeçalho e do Inbox usam a energia prevista para o dia do jogo.

### Os clubes negociam entre si
- A cada janela, os outros clubes compram e vendem conforme a verba e o setor mais fraco. Elenco, Mercado, partida e força na liga acompanham (regras e medições em `docs/ELENCOS_DOS_CLUBES.md`).
- Os jogadores dos outros clubes envelhecem, evoluem, caem e se aposentam a cada temporada. Um jovem do país ocupa a vaga.
- Propostas por jogador à venda vêm de clubes do nível dele ou, até os 23 anos, do nível que ele deve alcançar. Antes eram sempre os mesmos 10 clubes.
- Mercado: a lista mostra cada jogador no clube, com a idade e a força de hoje, e *Movimentações* mostra os negócios que aconteceram de verdade. Observado que muda de clube gera aviso.
- Empréstimo de chegada e pré-contrato também tiram o jogador do outro time; o emprestado volta a ele no fim.
- Inbox avisa só o que mexe com você: ex-jogador que troca de clube, rival que contrata um dos melhores da liga e, no relatório do adversário, quem chegou ou saiu.
- Venda direta pela ficha: só compra clube com interesse, vaga e verba. Pode não haver comprador.
- Clube com elenco curto contrata sem clube e no mercado antes de subir jovens da base.
- Impressão digital 424242: idêntica com o mercado entre clubes desligado (`coachInfo.worldMarket`). Segunda impressão em `fingerprint_424242_mundo.json`, com ele ligado.

### Negociações valem para os dois lados
- Quem você vende joga pelo comprador e quem você compra sai do outro time, no Mercado, na partida e no elenco mostrado na Liga. Emprestado atua no outro clube até voltar (regras em `docs/ELENCOS_DOS_CLUBES.md`).
- O rival repõe o titular que perdeu, e a força dele nos jogos da liga e das copas acompanha a mudança.
- Vale na Base Padrão e na base atualizada. Save antigo: compras e empréstimos em curso são reconhecidos; vendas já feitas, não.
- Venda direta pela ficha do jogador agora diz qual clube compra.
- Corrigido: PSG e Bayern podiam receber proposta do próprio clube.

## 3.12.0

### Mercado novo
- Tela refeita pela maquete de 17/12: faixa de orçamento (verba, folha, vagas, crédito e prazo da janela, com aviso em amarelo), filtros por posição, OVR, preço e idade, abas *Comprar*, *Minhas vendas*, *Observados* e *Movimentações*, coluna *vs titular*, preço contra valor de mercado e sugestões para as posições mais fracas.
- Compra e venda abrem a tela de Negociação; empréstimo com opção de compra; pré-contrato que fecha em julho; propostas recebidas pelos seus jogadores. Tudo fica no save, e saves antigos ganham os campos novos ao abrir.
- Correção: aceitar uma proposta de *Empréstimo* vendia o jogador em definitivo. As vendas agora respeitam o elenco mínimo.

### Negociação
- Tela de Negociação com prazos, rodadas e acerto com o jogador (regras em `docs/NEGOCIACAO.md`).
- Cada proposta tem um prazo só, de 3 dias, e o clube vendedor segue o preço pedido na lista do Mercado.
- A compra definitiva pode deixar o caixa no vermelho, até o limite de crédito (3 meses de patrocínio e TV). A tela mostra como o caixa fica antes de confirmar; a Diretoria perde confiança enquanto houver dívida.
- O transfer ban vale na Negociação: não abre nem envia compra e cancela as que estavam em andamento. Vale também para empréstimo de chegada e pré-contrato. Vender continua livre.
- Jogador emprestado pela Negociação volta no fim do prazo e não pode ser chamado antes.
- A verba da Negociação acompanha o clima da Diretoria.
- O papel prometido ao jogador passa a valer: a cada 5 jogos à disposição, titular espera jogar 3 e rotação, 1. Se não jogar, o Elenco perde 2 de clima e chega um aviso no Inbox. A tela avisa antes de assinar.

### Inbox por assunto
- Mensagens agrupadas em conversas, com um papel para cada remetente (dossiê, ficha médica, súmula, planilha). O agrupamento é só na exibição.
- Propostas e decisões ficam em *Esperando sua resposta*, com o efeito de cada opção antes de confirmar. Prazo vencido aplica a opção padrão e avisa.
- Lesão mostra a parte do corpo, e o pós-jogo dos últimos 40 jogos reabre pelo Inbox.
- Carta da torcida quando o resultado muda a confiança dela em 3 ou mais, no máximo uma por semana.

### Contratos, rescisões e Federação
- Clima dos quatro grupos (0 a 100, 50 é neutro), com peso na gestão: Diretoria na verba (−20% a +10%), Torcida na bilheteria (±15%), Elenco na chance de recusar renovação (±10 pontos) e Funcionários no treino (±10%). Vitória e derrota mexem 1 ponto no Elenco; Elenco e Funcionários voltam 1 ponto por mês em direção a 50. O Painel mostra os quatro.
- Patrocínio das mangas: três marcas por temporada, com pagamento mensal e reação da Diretoria e da Torcida. Escolha no Inbox ou em Finanças em 21 dias; sem escolha, vale Seguros Quatro Ventos. Substitui o evento "patrocínio extra", que não é mais sorteado.
- Três saídas, para a marca e para o jogador: acordo (60% de chance, uma tentativa por mês), romper pagando e romper sem pagar. O custo e o efeito nos quatro grupos aparecem antes de confirmar. Dispensar jogador deixou de ser grátis.
- Federação: contrato rompido sem pagar vira cobrança de 30 dias, multa de 10% e, aos 60 dias, transfer ban até quitar (no máximo três janelas). Dá para pagar à vista ou em 3 vezes. O bloqueio vale para compra, negociação e jogador sem clube.
- Save antigo abre com os quatro grupos em 50 ou no valor que já tinha, sem contrato e sem dívida.
- Impressão digital 424242: placar, eventos e sorteios iguais. Segunda referência gravada só para o extrato, porque a torcida agora muda a bilheteria (caixa de 29.250.168 para 29.310.161).

### Escudos
- Os 739 clubes têm fonte conferida; quase todos com 500 px ou mais. Antes, a maioria dependia de uma busca que estava desligada e mostrava só as iniciais.
- Removida a regra de CSS que serrilhava toda imagem reduzida.
- Escudos trocados corrigidos: Athletic Club, Gimnasia e GC Zürich.

### Narração
- Cada tipo de lance tem várias frases, que só se repetem depois de todas usadas. O gol diz o que mudou no placar, e o intervalo e o apito final comentam o resultado.
- Placares, sorteios e estatísticas não mudam. A referência 424242 foi regravada só por causa do texto dos gols.

### Elenco, Prancheta e escolha de time
- Elenco sem a coluna *Perfil & Habilidades*, que fica só no perfil do jogador. *Grupo* perdeu a etiqueta e ganhou um botão maior de subir ou descer; a célula inteira responde ao clique.
- Linhas do Elenco sempre da mesma altura, com a nacionalidade inteira.
- Card padrão do jogador, do mesmo tamanho para todos: o titular da Prancheta mostra posição, forma, OVR, nome e energia; o reserva acrescenta as duas habilidades específicas de maior nota. O Banco da partida também mostra as duas habilidades.
- Escolha de campeonato e de time com uma caixa só por cartão, e escudos maiores nela, na Liga, no Painel, no Mercado e no pré-jogo.

### Saves em arquivo
- Com `npm run jogar` ou no Electron, cada carreira também fica gravada em `Documentos/Corner Tactical Manager/saves`. Trocar de porta, de navegador ou de versão não perde mais o save: ao abrir, vale a cópia mais nova. Se duas janelas avançarem a mesma carreira separadas, as duas versões ficam na lista.
- Carreiras que já estão no navegador vão para a pasta na primeira abertura. Carreira excluída vai para a subpasta `excluidos`.
- No GitHub Pages e no Live Server, o save continua só no navegador.

### Telas no desktop
- Letra mínima legível em todas as telas, e uma escala única: todas crescem com a janela na mesma proporção, sem degraus. Antes, Elenco, Treinos e Stats ficavam até 50% maiores que o Painel, a Prancheta e a partida.
- Elenco inteiro em 1366x768, cartas da Prancheta sem sobreposição, OVR visível nas ligas com quatro fileiras de clubes e nome curto correto no Painel ("Bayern München", não "FC").

### Correções
- A data não volta mais na virada de temporada. Com a temporada do clube encerrada, Data FIFA e amistoso param no início da próxima, e *Jogar* avisa para avançar a temporada.
- Jovem da base não recebe o nome de quem já está no clube, emprestado ou na mesma leva.

## 3.11.1

### Partida: acréscimos e adversário mais ativo
- Acréscimos reais nos dois tempos: o jogo segue em 45+X' e 90+X', e o intervalo e o apito final saem só quando o relógio chega lá. *Finalizar* aparece só no fim real.
- O adversário faz substituições por lesão, por desgaste e por placar e minuto, nunca depois dos 90'.
- Faltas e escanteios em volume mais realista, com gerador próprio que não gasta sorteio da partida.
- Descanso mínimo de 3 dias entre partidas, inclusive em saves antigos.
- **Nova impressão digital da semente 424242:** Vasco x Botafogo passa de 2x1 com 1217 sorteios para 3x0 com 1364, por causa das mudanças acima. A referência em `build_tools/fixtures/fingerprint_424242.json` foi regravada.

### Notas, MVP e narração
- MVP igual na tela de pós-jogo, no Inbox e no histórico; as notas mantêm a posição tática do pré-jogo.
- Quem sai fica com a nota do momento da troca; quem entra tem o resultado ponderado pelos minutos em campo. Assistências e cartões contam na nota do adversário.
- Gol narrado com o assistente, sem assistência em gol de falta ou de rebote; singular e plural corretos; alerta de exaustão só para quem está desgastado.

### Elenco, ficha e scouting
- Habilidades específicas e perfil técnico no elenco e na ficha, e também no Mercado, nas Ligas e nas Seleções.
- Coluna de jogos ordenável no Elenco, com a tabela sem rolagem horizontal em 1366x768; ficha do jogador em grade 2x3.
- Banco: seleção de titulares, troca de posição e braçadeira corrigidas no campinho.
- Seleções: selo TIT/RES, laterais na convocação automática e nome curto corrigidos.
- Adversário vindo da API: OVR sem travar em 84, XI balanceado e técnico preenchido.

### Interface
- Ícones SVG e Lucide no lugar de todos os emojis, vírgula decimal em notas, xG e relatórios, e indicador de casa e fora (C/F) no Painel e na Liga.
- Perfil do treinador sem rolagem e com contraste corrigido; nomes do mesmo tamanho nas duas colunas de notas.

### Telas da partida e Painel no layout da referência de 16/12
- Pré-jogo, Jogo, Banco, Pós-jogo e Painel refeitos a partir das maquetes, responsivos em 1366x768 e 1920x1080 sem rolagem de página, com a faixa usando a imagem do tema da competição.
- Pré-jogo: favoritismo pela força dos elencos e pelo mando (sem gastar sorteio), último confronto do histórico real ou aviso de que não há, sem árbitro; Sair só antes de começar.
- Jogo: velocidades 1x 2x 4x 6x, Espaço pausa, Finalizar só no apito final, legenda do fluxo com a sigla do time.
- Banco: abrir pausa a partida e Voltar ao jogo retoma (se já estava pausada na mão, continua pausada). Quadro da troca mostra só avisos. Troca ou substituição confirmada durante um lance (escanteio, VAR, cartão) fica marcada e vale quando o lance termina; conta no limite de 5, é cancelada se quem sairia for expulso e não entra se a partida acabar antes.
- Pós-jogo em tela dedicada: MVP, notas dos dois times (o adversário inclui quem saiu, com o minuto, e essas notas contam na liga), estatísticas, fluxo e o que mudou na tabela.
- Painel: cartão do próximo jogo, listas Antes/Depois da partida, notícias por dia ligadas ao Inbox, confiança com variação desde o último jogo, finanças e calendário do mês. Propostas saem do Painel (seguem no Mercado e no Inbox).
- Botão Jogar único, amarelo, no canto direito do cabeçalho, em todas as abas fora da partida.
- Mais respiro nas 4 telas da partida; CSS do Painel antigo removido. Impressão digital 424242 sem mudança.

### Rodada 2, A4: fluxo da partida
- Gráfico estilo SofaScore abaixo de narração e estatísticas, na largura toda (132 px em 1366, 188 px em 1920): uma barra por minuto com o valor de `flowForRegisters` (sem alterar os registros), mandante para cima e visitante para baixo, cada lado na cor do time (verde o seu, prata o adversário). Linha tracejada no intervalo, eixo de 0' a 90' com marcas a cada 15', minutos futuros só no trilho.
- Marcas no minuto do evento: bolinha de gol e retângulo de cartão do lado de quem fez, cruz de lesão e seta dupla de substituição (dos dois times, do registro da A1) sobre o eixo; minuto e jogadores no hover.
- Só entram os lances já revelados pelo relógio; o fluxo substitui a barra de progresso.
- Para caber em 1366x768: velocidade e botões da partida sobem para a barra do topo (valem no Jogo e no Banco), artilheiros e cartões ficam numa linha dentro do placar (80 px), e o título das estatísticas divide a linha com a legenda. Narração e estatísticas com 442 px em 1366 (linhas de 37 px) e 674 px em 1920 (58 px), sem rolagem de página.

### Rodada 2, A3: barras e caixas da tela Jogo
- Barras de estatística: mandante real à esquerda (inclusive com o Vasco fora de casa), número, rótulo e número numa linha e a barra dividida embaixo (6 px em 1366, 8 px em 1920). Seu time em verde (`--side-user`, o `--accent`) e o adversário em prata (`--side-opp`, o `--ovr-silver`) em todas as 11 linhas; faltas, cartões e impedimentos deixam o cinza neutro da F3, como pede a especificação. Com 0 dos dois lados fica só o trilho.
- As 11 linhas em uma coluna, sem rolagem em 1366x768 e 1920x1080.
- Narração: minuto numa coluna fixa (44 px em 1366, 56 px em 1920), ícone do tipo e texto. Lance comum é uma linha simples com separador; gol, expulsão, pênalti e apitos de fim de tempo ganham fundo `--surface-2`, fio de 3 px na cor do time e texto em 15 px. Mais novo em cima.
- Corrigido: lance de acréscimo do 1º tempo aparecia como 46' acima do apito do intervalo (o minuto era rotulado quando o lance era revelado, já no 2º tempo). Agora o rótulo sai na hora do evento (45+1').
- Corrigido: o botão "Rolar a Bola (2º Tempo)" aparecia aos 44', antes de o relógio chegar ao intervalo. Agora aparece junto com o cartão do intervalo, quando o relógio mostra 45'.
- Corrigido: no Banco, o texto da tática ficava colado no rótulo Estilo de Jogo; ganhou folga e separador.

### Símbolos do campinho legíveis
- Gol vira bola de futebol desenhada (antes um círculo branco liso); gols do mesmo jogador ficam numa bola só, com o número ao lado e todos os minutos no hover. Cartões com contorno escuro; troca é uma seta verde de entrada. Cores só dos tokens do tema.
- Símbolos maiores: 14 px em 1366 e 17 px em 1920 (antes 12 e 14, como na especificação), a pedido do Luan, que não conseguia ler.
- O afastamento dos nós passa a rodar também quando o campinho aparece (aba Banco aberta) ou muda de tamanho; antes ficava sem efeito se o campinho tivesse sido desenhado escondido.

### Campinho do Banco sem nós encostados
- No 4-2-3-1 em 1366x768 o selo de nota do ZE encostava no nome do VOL. Agora, depois de desenhar, os nós que se tocam são afastados na vertical, medindo o que aparece (círculo, selo, símbolos e nome). Só exibição: formação, tática salva e motor não mudam, e uma vaga arrastada pelo usuário fica onde ele pôs. Conferido nas 19 formações em 1366x768 e 1920x1080, sem encosto e sem nada fora do campinho.

### Narração do apito sem repetir
- Retomar o jogo depois de uma parada (expulsão, lesão, pausa) narra "Bola rolando de novo! O jogo recomeça." na hora. Antes, no 2º tempo, cada retomada repetia "Começa a etapa complementar e os 45 minutos finais!". A frase do início e a da volta do intervalo saem uma vez só. Só texto; o motor e a impressão digital 424242 não mudam.

### Notas do pós-jogo pela maior nota
- No fim do jogo as notas voltam a vir da maior para a menor; empate segue do GOL ao CA. As outras listas continuam do GOL ao CA.

### Rodada 2, A2: poder da Prancheta no Banco
- Barra Arrumar, Auto-escalar e Salvar tática acima do campinho, visível sem rolagem em 1366x768. PNG e JSON ficam só na Prancheta.
- Auto-escalar reorganiza só os 11 em campo nas melhores vagas da formação e não gasta substituição.
- Arrastar um reserva sobre um titular (no campinho ou na lista) marca o alvo e deixa o Confirmar troca pronto; a troca em si segue as regras de sempre.
- Tocar um titular mostra os dois atributos mais fortes e a posição ocupada contra a natural, com o OVR estimado quando está fora de posição.
- Salvar tática pede confirmação e grava ao fim da partida, no formato da Prancheta (11 vagas `{t, l}` em `futTactics`, formação atual e os 11 como titulares). Durante a partida o motor segue com a tática de antes. Recusa com aviso se houver expulso ou se a formação não tiver exatamente um goleiro.
- Durante um lance especial as ferramentas avisam e esperam; o expulso no lance do cartão já não pode ser escolhido. Impressão digital 424242 idêntica numa partida sem toques.

### Rodada 2, A1: Banco com nota ao vivo e símbolos no campinho
- Cada nó do campinho do Banco tem o círculo com a posição, o sobrenome abaixo, o selo da nota ao vivo no canto superior direito (cores de desempenho, uma casa, atualiza a cada lance) e, no canto inferior esquerdo, bola de gol, cartão amarelo, cartão vermelho e seta de troca, com o minuto ao passar o mouse; até 3 símbolos e depois ×N. Medidas: círculo 30/40 px, selo 28x16/34x20 px, símbolos 12/14 px em 1366/1920; nada sai do nó nem do campinho.
- Expulso fica a 40% no lance do cartão e vira vaga no lance seguinte. A seta de troca fica no nó de quem entrou, com "Saiu X, entrou Y" e o minuto.
- Substituição vira evento no snapshot (`substitutions`: minuto, lado, quem sai, quem entra), do usuário e do adversário, sem sorteio novo. Impressão digital 424242 idêntica.

### OVR em metais (EA FC adaptado)
- OVR: 90+ azul (`--ovr-blue`), 80 a 89 ouro (`--ovr-gold`), 75 a 79 prata (`--ovr-silver`), abaixo de 75 bronze (`--ovr-bronze`). A nota de desempenho segue no esquema do Sofascore.
- Tons claros o bastante para o número escuro do selo: contraste de 5,9:1 (azul) a 10,5:1 (prata). Mesma função de faixa (`getOvrBand`) em Elenco, Ficha, Banco, Prancheta, Mercado e convocação.

### PNG da Prancheta volta a exportar
- O html2canvas abortava ao ler as cores de `color-mix` (que o navegador devolve como `color(srgb …)`). Agora a cópia que ele desenha recebe essas cores em `rgba()` (`script/ui/pngExport.js`); a página não muda. Exportação JSON sem mudança.

### Notas e OVR nas cores do Sofascore
- Nota de desempenho: 10 azul, 7,0 ou mais verde, 6,5 a 6,9 amarelo, 6,0 a 6,4 laranja, abaixo de 6,0 vermelho. Uma função decide a faixa (`getNoteBand`) e todas as telas usam ela: pós-jogo, forma recente, ficha (incluindo nota média e última nota), Elenco, Stats da Liga, notícias e notas por competição. Antes a Liga e as notícias tinham faixas próprias.
- OVR no mesmo esquema: 90+ azul, 85 a 89 verde, 80 a 84 amarelo, 75 a 79 laranja, abaixo de 75 vermelho. O prata e o ouro saem; tokens `--perf-*` (cinco cores) e `--ovr-*` apontando para eles.
- Vermelho aqui é faixa de desempenho, exceção declarada à regra do vermelho só como sinal.

### Rodada 2, C6: formação e PNG/JSON só na Prancheta
- A coluna com DNA, formação, Auto-Escalar, Salvar Tática, PNG, JSON, importar elenco e radar aparece só na Prancheta; Elenco e Treinos ganham a largura toda. As 10 abas conferidas em 1366x768 e 1920x1080.
- Exportar JSON segue funcionando na Prancheta. Exportar PNG já falhava antes desta rodada (html2canvas não lê `color-mix`), sem mudança aqui.

### Rodada 2, C7: Seleções com o pool inteiro
- A convocação mostra todos os atletas da nacionalidade (antes só os 45 primeiros), por OVR, com filtro GOL/DEF/MEI/ATA, busca pelo nome e contador; o título conta os convocados enquanto você marca.
- "Técnico do Brasil", "da Argentina", "de Portugal", "dos Estados Unidos": artigo por país numa tabela (`nationWithPreposition`), cobrindo as 60 seleções.
- Teste novo (`test_selecoes_convocacao.mjs`, no `test:app`): convocar um atleta fora dos 45 salva e ele volta nos 23.

### Rodada 2, C4: goleiro primeiro, centroavante por último
- Banco do jogo (titulares e reservas), reservas da Prancheta, Elenco, notas do pós-jogo e Seleções listam do GOL ao CA (GOL, LD, ZD, ZAG, ZE, LE, VOL, MC, MD, ME, MEI, PD, PE, SA, CA), empate por OVR. No Banco e no Elenco essa passa a ser a ordem padrão; OVR e energia seguem nos botões.
- A ordem é só de exibição: `sortByDisplayPosition` devolve cópia, e `ALL_POSITIONS` e os arrays do motor não mudam. A impressão digital da semente 424242 segue idêntica.

### Rodada 2, C5: OVR por cor
- A faixa do jogador se lê pela cor do selo, igual em todo o jogo: 90 ou mais amarelo (`--ovr-gold` = `--action`), 85 a 89 azul (`--ovr-blue`, novo, #5b9dff), 80 a 84 verde (`--ovr-green` = `--accent`), 79 ou menos prata (`--ovr-silver`, novo, #c3ccd8). Tons azul e prata são proposta, para aprovação pelos prints.
- Uma função decide a faixa (`getOvrBand` em `uiGraphics.js`); `getRatingColor` devolve a cor dela, e o selo (`renderOvrBadge`) tem 28x20 px em 1366 e 34x24 px em 1920, cantos de 4 px, número escuro, sem sombra nem borda.

### Rodada 2, C3: Jogo sem estatísticas duplicadas
- Sai a barra de posse, chutes e xG embaixo da narração, que repetia o painel Estatísticas ao lado; a narração ganha a altura.
- `simulation.css` sem hex fora dos tokens.

### Rodada 2, C2: barra da Liga acompanha a competição
- Ao trocar para Copa ou Continental, a barra superior da Liga mostra a competição selecionada, a temporada e a fase (Rodada 1 de 38 na liga; 16 avos, ida na copa; Fase de grupos, jogo 1 de 3 na continental). Antes ficava a liga com a rodada dela.

### Rodada 2, C1: Jogar de volta ao Painel
- O JOGAR amarelo volta ao destaque Central do Treinador do Painel, como antes de f079987, agora com o próximo adversário e (C)/(F) ao lado. O cabeçalho fica com identidade, data, abas e o menu ⋯, sem Jogar; o "Ir para o jogo" da barra lateral continua fora.
- `views.css` sem hex fora dos tokens (botão Jogar e cores da narração).

### Rodada 2, fatia 0: impressão digital da semente 424242
- `build_tools/fixtures/fingerprint_424242.json`, gravada a partir de f079987: Vasco x Botafogo com semente 424242 (2x1, 1217 sorteios, autores e minutos dos gols) e 10 jogos de carreira do Vasco no Brasileirão com a mesma semente (placar, eventos e sorteios de cada jogo, tabela, placares da liga, lesões e extrato).
- `npm run test:rng` compara contra a referência: qualquer mudança de resultado fica vermelha. Regenerar só para regra nova sob bandeira: `node build_tools/fingerprint_424242.mjs --write`, declarando a segunda impressão aqui.

### Estrutura das telas: fundação e cabeçalho (fatias 0 e 1)
- Paleta por papel em `css/base.css`: azul bem escuro (fundos, bordas, texto), verde claro (ativo, seleção, valor bom), amarelo (uma ação principal por tela e atenção) e vermelho só como sinal (cartão vermelho, rebaixamento, Rescindir, Sair da partida). Ciano, laranja e roxo saem de `base.css` e `components.css`, que passam a usar só tokens.
- Medidas por resolução com `clamp()` entre 1366 e 1920: cabeçalho de 92/104 px, margens, gutter e linha de tabela; grade de 12 colunas (`.grid-12`).
- Componentes de jogador reaproveitáveis: Linha (`renderPlayerRow`) e Card (`renderPlayerCard`) em `script/ui/cardComponents.js`, com página de amostra em `build_tools/amostra_componentes.html` (abrir em `app://game/build_tools/amostra_componentes.html`).
- Cabeçalho: identidade numa linha com data e janela; botão Jogar amarelo fixo no mesmo ponto em todas as telas, com o próximo adversário e (C)/(F) (ou o evento de Data FIFA); menu ⋯ com Treinador, Config, Logs e Sair.
- Saíram do cabeçalho: Treinador (vai para o menu ⋯), DNA (vai para a barra da Prancheta) e Caixa (fica em Finanças; Mercado e Negociação mostram a verba).
- Saíram também o botão Voltar ao painel de todas as telas (as abas são permanentes), o Jogar do Painel e o "Ir para o jogo" da barra lateral (o Jogar mora no cabeçalho).
- Só apresentação: motor, sorteios (Vasco x Botafogo, semente 424242: 2x1 com 1217 sorteios) e formato de save intactos; save da 3.11.0 abre normalmente.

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
