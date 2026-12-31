# Histórico de versões

O CozyAlley Bot segue [versões semânticas](https://semver.org/lang/pt-BR/). Como lançar uma versão está
em [`AGENTS.md`](AGENTS.md#versões).

## Por lançar

## 2.11.0 — 2026-12-31

- **O `!bet` é agora um mini poker**, em vez de um sorteio. Entra-se na mesma, com o botão **Join**. Cada um recebe
  2 cartas que só ele vê (**My cards**) e há 3 na mesa. Depois escolhe em segredo: ficar (**Stay**, paga a aposta
  outra vez) ou desistir (**Fold**, perde o que pôs). Saem mais 2 cartas e a melhor mão de 5 leva o pote; num
  empate divide-se. Quem não responder desiste, e se todos desistirem ninguém perde XP.
- Cada ronda pode custar até **duas vezes** a aposta, por isso é preciso ter esse XP para entrar. O **Double**
  continua igual. Também funciona com `!poker`.
- Em Configurações → Comandos → seta do `!bet` há uma opção nova, o tempo para decidir (45 s), e os textos do
  jogo novo. O máximo de jogadores passa a ser 20.

## 2.10.3 — 2026-12-31

- Dependências atualizadas: `ws` 8.23.4 (corrige duas falhas de segurança de gravidade alta, que podiam bloquear o
  bot) e `mongoose` 9.14.2. Nada muda nos comandos nem no painel.

## 2.10.2 — 2026-12-30

- Dependências atualizadas: `mongoose` 9.14.1 e, só no desenvolvimento, `minimatch` 11.0.31 (corrige uma falha de
  segurança moderada). Nada muda nos comandos nem no painel.

## 2.10.1 — 2026-12-28

- Dependências atualizadas: `mongoose` 9.13.7. Nada muda nos comandos nem no painel.

## 2.10.0 — 2026-12-26

- **Série de dias no `!daily`.** Fazer o `!daily` em dias seguidos dá um pequeno bónus: +5 XP no 2.º dia, +10 no
  3.º, até +50 (do 11.º dia em diante). Falhar um dia recomeça a série. A resposta mostra a série e o bónus.
  Os multiplicadores de anos e de Plus/Nitro não se aplicam ao bónus.
- Com o `!daily` de 24 em 24 horas, há mais 24 horas para o fazer sem perder a série; com "um por dia de
  calendário", basta fazê-lo no dia seguinte.
- Configura-se em Configurações → Comandos → seta do `!daily`: ligar ou desligar, XP por dia seguido e máximo. O
  texto também é editável. As séries contam a partir desta versão; os `!daily` antigos não mudam.

## 2.9.0 — 2026-12-25

- **Exportar e importar definições.** Em Configurações há dois botões novos. **Exportar** descarrega todas as
  definições num ficheiro JSON. **Importar…** lê um desses ficheiros e mostra o que muda, valor a valor,
  antes de aplicar; escolhe-se que secções importar, e no fim dá para descarregar as definições de antes, para
  desfazer. A chave da API do Tautulli não vai no ficheiro, e importar mantém a que o bot já tem.
- **`!settings`** (só administradores) envia o mesmo ficheiro por DM; com `/settings`, numa resposta que só
  quem pediu vê. Importar é só no painel, onde se vê primeiro o que muda.

## 2.8.0 — 2026-12-25

- **`!profile` mostra, `!editprofile` edita.** O `!profile` passa a mostrar quem é um membro (o que era o
  `!about`; `!about`, `!sobre` e `!perfil` continuam a funcionar). Editar passa para `!editprofile`
  (`!profileedit`). Quem ainda escrever `!profile linktree <nome>` edita na mesma; no menu `/`, editar é só
  em `/editprofile`.
- **`!xp` para todos.** Mostra de onde vem o XP, as mensagens em cada chat e o tempo em call, que saem do
  `!about`. Os últimos awards e warns, os convidados e as contas secundárias continuam só para
  administradores.
- **`!help <comando>`** explica um comando: o que faz, como se escreve, exemplos, outros nomes e limites.
- **Grupos novos** no `!help` e em Configurações → Comandos: Gerais, Perfil e XP, Jogos, Música, Chamadas,
  Moderação, Gerir XP e membros, e Bot.
- **Correção:** o `!help` cortava a última linha de um grupo com mais de 1024 caracteres.
- As definições guardadas no painel para o `!about` ficam no `!profile`, e as do antigo `!profile` passam para
  o `!editprofile` (menos o nome, os aliases e a descrição, que voltam aos originais).

## 2.7.1 — 2026-12-24

- Dependências atualizadas: `discord.js` 14.29.0. Nada muda nos comandos nem no painel.

## 2.7.0 — 2026-12-20

- **Respostas em inglês.** Os jogos (`!8ball`, `!bet`, `!whosaid`, `!wyr`) e as outras mensagens que ainda
  estavam em português passam a inglês: as respostas, os botões e as descrições. As perguntas do `!wyr`
  que vêm de origem também (as que já foram mudadas no painel ficam como estão). O `!8ball` responde
  Yes, No ou It's complicated. O `!recap` e o `!plex` continuam a responder na língua de cada membro.
- **Textos editáveis.** Em Configurações → Comandos, a seta de cada comando mostra agora os **Textos**: tudo
  o que o comando escreve (respostas, títulos, botões), cada um numa caixa. As palavras entre chavetas,
  como `{member}`, são trocadas pelo valor certo; uma caixa vazia volta ao texto original, e há "repor o
  original". Aplica-se logo. Cobre os comandos dos membros, dos jogos, da música e das calls, e o `!award`,
  `!warn`, `!ban`, `!kick`, `!clean` e `!say`; os outros comandos de moderação ficam para depois.

## 2.6.0 — 2026-12-20

- **Comandos em inglês.** `!aposta` passa a `!bet`, `!quemdisse` a `!whosaid` e `!perfil` a `!profile`. Os
  nomes antigos continuam a funcionar como aliases, e as definições guardadas passam sozinhas para os
  nomes novos.
- **Sai o `!linktree`.** Era redundante: o Linktree muda-se com `!profile linktree <nome ou link>` (ou no
  painel, em Perfil).
- **Separador Comandos novo.** Cada comando tem uma linha com o interruptor, o nome, os aliases e a
  descrição, e uma seta que abre as definições:
  - **nome, aliases e descrição** editáveis (o menu `/` e o `!help` mudam logo; o painel não deixa dois
    comandos com o mesmo nome ou alias);
  - **quem pode usar**: todos, só mods, ou só alguns cargos (e os mods);
  - **em que chats**: canais, categorias inteiras e os **chats das calls** criadas pelo bot (vazio = em todos);
  - **espera por membro**;
  - nos jogos (`!daily`, `!8ball`, `!bet`, `!whosaid`, `!wyr`), as definições do jogo, que saem do
    separador Jogos (o separador desaparece).
- A mensagem de ajuda das calls mostra os comandos com o nome que têm no painel.

## 2.5.0 — 2026-12-20

- **Ligar e desligar comandos no painel.** Novo separador Configurações → **Comandos**, com uma linha
  por comando, agrupados (Gerais, Jogos, Música, Chamadas, Moderação), e uma caixa para procurar. Para
  cada comando:
  - **Ligado**: desligado, responde "está desligado de momento" e sai do menu `/` e do `!help`
    (há "ligar todos" e "desligar todos" por grupo);
  - **Só mods**: só os mods (Administrador ou o cargo de mod) o podem usar;
  - **Espera (s)**: tempo que cada membro espera entre dois usos (0 = sem espera);
  - **Canais**: só funciona nesses canais (e nas threads deles); sem nenhum, funciona em todos.

  Os mods não têm espera nem limite de canais. Tudo se aplica logo, sem reiniciar. O verificador de
  configuração passa a confirmar também os canais escolhidos aqui.
- O interruptor "Ligado" dos jogos (`!daily`, `!8ball`, `!aposta`, `!quemdisse`, `!wyr`) saiu do
  separador Jogos e passou para Comandos. Um jogo que estava desligado continua desligado (a definição
  guardada muda de sítio sozinha no arranque).
- Para outras partes do bot: `isCommandEnabled(nome)` em `lib/commandSettings.js` diz se um comando
  está ligado.

## 2.4.0 — 2026-12-20

- **Ajuda das chamadas mais compacta.** A mensagem que o bot envia no chat de uma chamada nova está
  arrumada em duas secções curtas, 🔊 Call e 🎵 Music, e passa a listar também os comandos de música. Só
  aparecem os comandos que estão ligados; se uma secção ficar vazia, sai, e se nada estiver ligado a
  mensagem não é enviada.

## 2.3.0 — 2026-12-19

- **Ajuda nas chamadas.** Quando uma chamada é criada, o bot envia no chat de texto dela uma mensagem curta
  com os comandos da chamada (`!limit` e `!name`) e um exemplo de cada. Se o envio falhar, a chamada fica
  na mesma.

## 2.2.0 — 2026-12-18

- **Verificador de configuração.** Novo cartão "Configuração" na página Estado do painel, com o botão
  "Verificar outra vez". Além de confirmar que cada canal, categoria e cargo do `config.js` existe, agora
  verifica também:
  - o **tipo**: o canal de criar chamadas tem de ser de voz, os canais de logs, de notícias e de XP de texto;
  - as **permissões do bot** em cada canal e categoria, conforme o uso (ver, escrever, embeds, anexos nos
    arquivos, gerir canais e cargos nas categorias das chamadas e do inquérito, mover membros) e no
    servidor (gerir cargos, gerir canais, gerir servidor para os convites, expulsar se o inquérito
    expulsa). As permissões de uma funcionalidade desligada não contam;
  - a **hierarquia**: os cargos de rank têm de estar abaixo do cargo mais alto do bot;
  - os **limites do Discord**: aviso a partir de 45 canais numa categoria (máximo 50), 450 canais e 225
    cargos no servidor.
- Corre no arranque, como antes, e agora também uma vez por dia. Os problemas vão para o canal de erros;
  a verificação diária só publica quando a lista de problemas muda, para não repetir todos os dias o
  mesmo aviso.

## 2.1.0 — 2026-12-18

- **Versões a sério.** A versão passa a ser a do `package.json` (antes era `2.0.<número de commits>`) e
  sobe em cada PR. O `!version` e o arranque dizem se já há uma versão mais recente lançada no GitHub, em
  vez de contarem commits atrás do `main`.
- **Lançamento automático no merge.** Quando chega a `main` uma versão nova do `package.json`, a CI publica
  a imagem `:latest` (que o Watchtower segue), cria a etiqueta `vX.Y.Z` e a release no GitHub com as notas
  deste ficheiro. Cada push para `main` publica também `:edge`, para testar.
- A CI passa a correr também em cada PR, antes do merge, e falha se um PR mudar o bot sem subir a versão (documentação, CI e testes não
  precisam).
- Instruções para agentes em `AGENTS.md`: branches, commits, PRs e versões.
