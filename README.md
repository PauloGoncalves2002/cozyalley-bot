# CozyAlley Bot

Bot de Discord do servidor **CozyAlley**. Trata do sistema de XP e ranks, do
questionário de boas-vindas, das chamadas de voz dinâmicas, dos logs do
servidor, da moderação e de música.

Feito em Node.js com [discord.js v14](https://discord.js.org/),
[DisTube](https://distube.js.org/) (música) e MongoDB (via Mongoose). Corre
num container Docker que se atualiza sozinho a cada versão lançada (ver [`AGENTS.md`](AGENTS.md)).

## Funcionalidades

| Funcionalidade | O que faz | Variável para ligar/desligar |
|---|---|---|
| **Chamadas dinâmicas** | Entrar no canal "criar chamada" cria uma chamada de voz pessoal com um chat de texto privado; tudo é apagado quando a última pessoa sai. Ao arrancar, o bot apaga as chamadas que ficaram vazias enquanto esteve offline (e os chats e cargos que sobraram) e acerta os cargos de quem está em cada chamada. | `DYNAMIC_CALLS` |
| **Questionário de boas-vindas** | Cada membro novo recebe um canal privado com 5 perguntas (idioma, género, origem, data de nascimento, descrição), em português ou inglês. No fim, a conversa é guardada como ficheiro de texto num canal de backup e o canal é apagado, e o membro recebe uma DM de boas-vindas a avisar do bónus de membro novo (XP x5 na primeira semana). Quem sai a meio tem o canal arquivado e recomeça do zero se voltar; quem não acabar em 7 dias (muda-se no painel, 0 = nunca) recebe uma DM e é expulso, podendo voltar com um convite. Tudo se configura no painel (*Configurações → Inquérito*): ligar/desligar cada pergunta, torná-la obrigatória, os textos em português e inglês, as mensagens, o nome do canal, se os mods o veem e a resposta a brincar no fim. | `SURVEY` |
| **Logs do servidor** | Mensagens de entrada/saída e logs de mensagens, chamadas e convites nos canais de log. | `SERVER_LOG` |
| **XP** | XP por mensagem (o valor depende do canal) e por tempo em chamada (com bónus de grupo). Membros novos ganham x5 durante a primeira semana, toda a gente ganha x5 no dia de anos, e quem tem o cargo Plus ou faz boost com Nitro ganha x2. No dia de anos, o bot envia uma DM de parabéns (a partir das 9h, hora de Lisboa, uma vez por ano) a avisar do bónus. Quem já está em chamada quando o bot arranca continua a ganhar XP. | `XP` |
| **Ranks** | Uma vez por dia o bot guarda o XP de cada membro e atualiza o rank (copper → diamond). Cada rank exige XP total, XP de chamada, XP de chat e XP ganho num período recente (ver `rankRequirements` no `config.js`). Sobe-se logo; desce-se no máximo 1 rank por semana. **Streak de rank:** de Silver para cima, cada dia sem descer de rank dá +0,3% de XP no chat e nas chamadas, até +30% (100 dias); subir mantém o streak, descer recomeça-o. O `!rank` mostra-o, e configura-se no painel (Configurações → XP → Streak de rank). **Aviso de descida:** na atualização diária, quem vai descer de rank no dia seguinte ao ritmo atual (média de XP por dia na última semana) recebe uma DM com o XP que lhe falta e o streak que perde; no máximo um aviso por semana. Tudo configurável no painel (Configurações → XP → Aviso de descida de rank). As mudanças são anunciadas: subidas no canal *good news* ("atingiu X pela primeira vez" ou "voltou ao rank X", consoante já o tenha tido), descidas no canal *bad news*. | `XP` |
| **Convites** | Guarda quem convidou cada membro novo (compara os usos de cada convite). Quem convida ganha 1000 XP + 10% do XP do convidado (AffiliateXp) quando este acaba o questionário. Precisa da permissão **Gerir servidor**. | `XP` |
| **Contas secundárias** | Uma conta ligada a outra com `!alt` dá todo o seu XP à conta principal, categoria a categoria (chat como chat, call como call...), e não conta para o bónus de grupo nas chamadas. Não tem rank nem aparece no `!top`. | `XP` |
| **Registo de XP** | Cada mensagem, tempo em chamada e `!daily` fica guardado como um evento (`xpEvents`), sem o XP. O XP sai das regras em `lib/xpRules.js`: mudar uma regra (no código ou o XP por canal no painel web) faz o bot recalcular tudo, passado incluído, e também as fotos diárias usadas pelos ranks. Os comandos leem o XP da memória, por isso respondem logo. Ver *Como o XP é guardado* abaixo. | `XP` |
| **Recap anual** | O ano de cada membro: mensagens, horas em call, mapa de calor por dia, canais onde mais escreveu (os chats das calls contam como um), com quem esteve mais em call, dia e hora favoritos, posição no servidor e uma etiqueta divertida. No painel (aba Recap, um separador por ano, com uma introdução em slides e uma imagem para partilhar), com `/recap`, e por DM a 1 de janeiro (Silver para cima, ou quem ligar com `/recap dm:on`). Abre a 31 de dezembro às 20h; tudo ajustável no painel (Configurações → Recap). Os anos antes do registo de XP vêm da importação do histórico do Discord. | — |
| **Slash commands** | Todos os comandos funcionam também com `/` (`/play`, `/profile`…), com as mesmas permissões. Os comandos de admin só aparecem a quem os pode usar. Cada slash command conta como uma mensagem no canal onde foi usado: dá XP com as mesmas regras e entra nas estatísticas (contagens, recap). | `SLASH_COMMANDS` |
| **Backups da BD** | Guarda todas as coleções da base de dados num ficheiro (por omissão uma vez por semana, configurável) e permite restaurá-las pelo painel web ou com `!backup`. Ver [Backups](#backups). | `BACKUPS` |
| **Log de DMs** | Cada DM que o bot envia (boas-vindas, aniversário, recap, `!dm`) e cada DM que os membros enviam ao bot fica registada uma vez: uma linha (DMs enviadas, DMs que não chegaram, DMs recebidas) e a DM inteira no arquivo de DMs, por omissão um canal `📬│dm-log` só para mods. Onde vai cada uma escolhe-se em *Logs e arquivos*. | `DM_LOG` (só as recebidas) |
| **Logs e arquivos** | No painel web, em *Configurações → Logs e arquivos*, uma tabela: cada linha é um tipo de log (42: membros, mensagens, chamadas, servidor, moderação e comandos, XP e ranks, inquérito, DMs, painel web, sistema, erros e os arquivos em texto) e cada coluna um destino (a consola e os canais do Discord que quiseres, vários por linha). Muda sem reiniciar. Sem nenhum canal para um arquivo, o canal do inquérito ou o chat da chamada é apagado sem cópia. Os erros aparecem sempre na consola. | painel web (`logging` no `config.js`) |
| **Verificação do config** | Ao arrancar, avisa nos logs se algum canal, categoria ou cargo do `config.js` já não existe no servidor. | sempre ligado |
| **Registo de atividade** | Escreve nos logs (consola e painel web) tudo o que acontece: entradas e saídas, mudanças de nome e cargos, mensagens enviadas/editadas/apagadas, entradas e saídas de chamadas, mute/stream, canais, cargos, convites e bans. Ligado também no bot de dev (só escreve nos logs, não publica nada). | `ACTIVITY_LOG` |
| **Estado do bot** | Estado (online, ausente, não incomodar, invisível) e atividade ("Watching cozyalley.net" por omissão; "Playing DEV mode" no bot de testes). Muda-se no painel web (*Configurações → Geral → Status do bot*) ou com `!status`, sem reiniciar. | sempre ligado |

## Comandos

O prefixo é `!` no bot principal (e `?` no bot de testes). `!help` lista todos
os comandos que o utilizador pode usar. Todos funcionam também como slash
command: `/rank`, `/play`, `/award`…

**Geral**

| Comando | Descrição |
|---|---|
| `!help [comando]` | Lista os comandos; com um comando à frente (`!help xp`), explica-o: o que faz, como se escreve, exemplos, outros nomes e limites (`!ajuda`, `!commands`) |
| `!ping` | Mede o atraso do bot |
| `!version` | Mostra a versão do bot e se já há uma versão mais recente lançada no GitHub (`!v`, `!versao`) |
| `!report <@user> <motivo>` | Reporta um utilizador aos mods |
| `!suggest <sugestão>` | Envia uma sugestão para o servidor (`!sugerir`) |

**Perfil e XP**

| Comando | Descrição |
|---|---|
| `!profile [user]` | Mostra quem é um membro: idade, de onde é, descrição, Linktree, quando entrou e quem convidou (`!perfil`, `!about`, `!sobre`) |
| `!editprofile [@membro] [campo] [valor]` | Edita o perfil: género, de onde é, data de nascimento, descrição, idioma, Linktree (`!editprofile linktree <nome ou link>`; `-` apaga). Sem campo, mostra os valores atuais. Cada um edita o seu; os mods editam o de qualquer um. A data de nascimento, depois de definida, só um mod a muda (dá o bónus de aniversário). Também no painel web, em *Perfil* (`!profileedit`) |
| `!xp [user]` | Mostra de onde vem o XP (chat, calls, daily, jogos, awards, warns, convites, outras contas), as mensagens em cada chat e o tempo em call. Os administradores veem também os últimos awards e warns, quem convidou, os convidados e as contas secundárias |
| `!rank [user]` | Mostra o rank e o que falta para o próximo (`!ranks`, `!nivel`) |
| `!top [total \| chat \| call]` | Leaderboard com os 10 membros com mais XP e a tua posição (`!leaderboard`, `!lb`). Ao vivo; só contas principais. |
| `!daily` | Recebe 100 XP por dia (x5 no dia de anos, x5 para Plus e Nitro Boosters). Em dias seguidos há um bónus: +5 XP por cada dia a mais, até +50; falhar um dia recomeça a série. O XP, os multiplicadores, o bónus e quando reinicia (24 h desde o último, ou um por dia de calendário num fuso e hora à escolha) configuram-se no painel, em Configurações → Comandos (seta do `!daily`) |
| `!recap [ano] [@membro] [dm on\|off]` | O teu recap do ano em resumo, com o link para o recap completo no painel (`/recap`, `!wrapped`). Só os mods veem o de outros membros. `dm off`/`dm on` desliga/liga a DM de 1 de janeiro. |

**Jogos** (cada um liga-se, desliga-se e configura-se no painel web, em Configurações → Comandos, na seta de cada jogo). Cada jogo tem uma espera **para todo o servidor**: só há um jogo de cada tipo de cada vez e, quando acaba, ninguém começa outro igual até passar a espera (8ball 10 s, bet e whosaid 2 min, wyr 1 min, por defeito)

| Comando | Descrição |
|---|---|
| `!8ball <pergunta>` | A bola mágica responde **Sim** ou **Não** e, raramente, **Complicado** (5 % por defeito). A mesma pergunta da mesma pessoa tem sempre a mesma resposta, por isso não dá para repetir até sair a que se quer (`!bola`, `!poligrafo`) |
| `!bet [@convidados]` | Mini poker para vários jogadores (até 10). Quem quiser carrega em **Join** (30 s, ou quem abriu carrega em **Start now**) e põe no pote o valor de um `!daily` (configurável). Cada um recebe 2 cartas que só ele vê (**My cards**) e há 3 na mesa. Em 45 s, cada um escolhe em segredo: ficar (**Stay**, paga o mesmo outra vez) ou desistir (**Fold**, perde o que pôs; quem não responde desiste). Saem mais 2 cartas e **a melhor mão de 5 leva o pote**; num empate divide-se. Se todos desistirem, ninguém perde XP. Depois, quem quiser carrega em **Double** e, com 2 ou mais, joga outra vez pelo dobro (até 3 vezes). É preciso ter o XP para entrar e ficar, ou seja, duas vezes a aposta (`!poker`, `!aposta`, `!sorteio`) |
| `!whosaid` | O bot mostra uma mensagem antiga dos chats com XP (só médias e longas, 80+ caracteres) e quatro nomes. O primeiro a acertar quem a escreveu ganha 50 XP. Mensagens removidas de contas suspensas ou apagadas não aparecem (opção no painel). Um palpite por pessoa; o autor não joga, a não ser que se ligue "O autor também pode adivinhar" no painel (`!quemdisse`, `!quemfoi`) |
| `!wyr` | "Preferias…?": uma pergunta com duas opções e votação por botões durante 60 segundos. As perguntas editam-se no painel (`!preferias`) |

O XP ganho ou perdido nos jogos fica no registo de XP como eventos `game` (ver *Como o XP é
guardado*) e aparece à parte no `!xp` (Games). Conta para o XP total, não
para o XP de chat ou de chamadas dos ranks.

**Chamadas** (dentro de uma chamada dinâmica)

| Comando | Descrição |
|---|---|
| `!name <nome>` | Dá um nome à chamada (`!setname`) |
| `!limit <número \| auto \| remove>` | Define o limite de pessoas na chamada (`!setlimit`) |

**Música**

| Comando | Descrição |
|---|---|
| `!play <música \| link>` | Toca uma música, link ou playlist do YouTube (`!p`, `!tocar`) |
| `!pause` / `!resume` | Pausa / retoma |
| `!skip` | Salta a música atual (`!s`, `!pular`) |
| `!stop` | Pára a música e limpa a fila |
| `!queue` | Mostra a fila (`!q`, `!fila`) |
| `!jump <posição>` | Salta para uma música da fila |
| `!shuffle` | Baralha a fila |
| `!repeat [0 \| 1 \| 2]` | Modo de repetição: desligado, música, fila (`!loop`) |
| `!seek <segundos>` | Vai para um momento da música |
| `!volume <0-100>` | Muda o volume (`!vol`) |
| `!effect <efeito \| off>` | Liga/desliga um efeito de áudio (`!filter`) |
| `!lyrics` | Mostra a letra da música atual (`!letra`) |

**Moderação** (só administradores)

| Comando | Descrição |
|---|---|
| `!kick <@user> <motivo>` | Expulsa um utilizador |
| `!ban <@user> <motivo>` | Bane um utilizador |
| `!clean <quantidade>` | Apaga as últimas mensagens do canal (máx. 50) |

**Gerir XP e membros** (só administradores)

| Comando | Descrição |
|---|---|
| `!award <@user> <xp> <motivo>` | Dá XP a um utilizador |
| `!warn <@user> <xp> <motivo>` | Avisa um utilizador e tira-lhe XP |
| `!rankupdate <@membro \| all> [check]` | Atualiza já o rank de um membro ou de todos, como a atualização diária (sobe logo, desce um rank por semana). Com `check` (ou `!rankcheck`) só mostra o que mudaria e porquê, sem mudar nada. Por membro também corrige o cargo do rank. |
| `!alt <@secundária> <@principal \| remove>` | Liga uma conta secundária à principal (ou desliga). Sem argumentos, lista as contas secundárias. |
| `!invitedby <@membro> [@quem convidou \| remove]` | Mostra, define ou apaga quem convidou um membro (para corrigir o rastreio de convites). Recusa loops (A convidou B e B convidou A). Sem argumentos, diz quantos membros têm o convidante desconhecido (`'error'`) (`!inviter`). |

**Bot** (só administradores)

| Comando | Descrição |
|---|---|
| `!say <texto>` | Escreve uma mensagem como o bot |
| `!dm <@user> <texto>` | Envia uma DM ao membro como o bot (fica registada em *Logs e arquivos*, com o mod que a enviou) |
| `!status [online\|idle\|dnd\|invisible] [playing\|watching\|listening\|competing\|custom\|none] [texto]` | Mostra ou muda o estado do bot (`!status reset` volta ao do `config.js`). Também no painel web |
| `!backup [now \| restore <n.º \| nome> [confirm]]` | Lista os backups da BD, faz um agora (`now`) ou restaura um (`restore`; sem `confirm` só mostra o que vai fazer). Ver [Backups](#backups). |
| `!settings` | Envia-te por DM um ficheiro JSON com as definições do bot, sem segredos (com `/settings`, numa resposta privada). Importa-se no painel web. Ver [Exportar e importar definições](#exportar-e-importar-definições) (`!exportsettings`) |
| `!simjoin` / `!simleft` | Simula a entrada/saída de um membro (para testes) |

## Como o XP é guardado

- **`xpEvents`**: o que aconteceu, nunca quanto XP valeu. Um documento por mensagem (canal e
  categoria), por período numa chamada (duração e quantas pessoas estavam), por `!daily` e por
  resultado de um jogo (`!bet`, `!whosaid`). Os jogos são o único evento que guarda o XP
  (`xp`, negativo numa aposta perdida), porque o resultado é o que aconteceu.
- **`xpDaily`**: o XP de cada membro em cada dia, por categoria, calculado a partir dos eventos.
  Cada evento novo soma-se logo. É uma cache: pode ser apagada e refeita a partir dos eventos.
- **`xpLegacy`**: o XP de antes do registo de eventos (só havia totais). Se uma regra mudar, estes
  totais são ajustados na mesma proporção (ex.: um canal passar de 10 para 20 XP por mensagem
  duplica esse XP de chat). O anti-spam, o x5 e o bónus de grupo dessa altura ficam como estavam.
- **`xpMeta`**: quando começou o registo e com que versão das regras a cache foi feita.
- **Memória**: o XP de todos, mais awards, warns, convites e contas secundárias. Os comandos
  (`!rank`, `!profile`, `!xp`, `!top`) leem daqui, sem ir à BD. Awards, warns, convites e contas
  são relidos no máximo a cada 30 segundos, ou logo quando um comando os muda.
- **`userxps`**: agora só guarda estado (última mensagem por canal para o anti-spam, quem está em
  chamada, último `!daily` e a sua série de dias). Os campos de XP antigos ficaram congelados no momento da mudança.

**Mudar as regras** (`lib/xpRules.js`, ou o XP por canal no painel web): o bot repara que a versão
mudou (no arranque, ou no máximo um minuto depois de uma mudança no painel), refaz a `xpDaily` a
partir dos eventos e recalcula as fotos diárias (`xpSnapshots`) com as regras novas. As fotos de
antes do registo não têm eventos: são deslocadas pelo mesmo valor que a primeira foto depois do
registo, para o XP ganho entre as duas continuar certo. Durante o recálculo, o XP novo espera e é
somado no fim.

Restaurar um backup de antes do registo de eventos recomeça o registo a partir dos totais desse
backup.

**Limpeza no arranque** (`lib/dbCleanup.js`): antes de o XP carregar, o bot junta os membros
guardados duas vezes (em `users` e em `userxps`; versões antigas do bot faziam isso) e cria índices
únicos para não voltar a acontecer. Também corrige ligações sem sentido: um membro convidado por si
próprio ou por uma das suas contas, conta secundária de si própria, conta secundária de uma conta
secundária (passa para a principal) e loops de contas secundárias. Cada correção fica no log. As
contas secundárias nunca contam como convite para o XP de afiliado.

**Convites para o XP** (`relations()` em `lib/xpRules.js`): um membro e as suas contas secundárias
são um só convite, de quem convidou a conta que entrou primeiro no servidor (convites feitos pelo
próprio grupo não contam; mesma data de entrada: o documento mais antigo). Quem não tem convidante
conta como convidado pelo dono do servidor (NatsuNight) no XP, no `!profile`, no `!xp`, no
`!invitedby` e na árvore de convites do painel; na base de dados continua sem `invitedById`.

## Requisitos

- **Node.js 22** ou mais recente (ou Docker)
- Uma **aplicação de bot** no [Discord Developer Portal](https://discord.com/developers/applications),
  com os *Privileged Gateway Intents* **Server Members Intent** e
  **Message Content Intent** ligados (sem eles o bot não arranca), convidada
  com os scopes `bot` e `applications.commands` (este último para os slash
  commands; se faltar, o bot avisa nos logs) e com a permissão **Gerir
  servidor** (para saber que convite cada membro usou)
- Uma base de dados **MongoDB** (por exemplo, MongoDB Atlas)
- Para música: **Python 3** (usado pelo yt-dlp) e **ffmpeg** no PATH (ou indicado em
  `FFMPEG_PATH`). A imagem Docker já traz os dois.

## Configuração

### Variáveis de ambiente

As credenciais nunca vão para o Git: ficam num ficheiro `.env` (já está no
`.gitignore`) ou são passadas ao container.

```env
TOKEN=token-do-bot
MONGO_URI=mongodb+srv://utilizador:password@cluster/CozyAlleyBot?retryWrites=true&w=majority
```

| Variável | Obrigatória | Descrição |
|---|---|---|
| `TOKEN` | sim | Token do bot (Discord Developer Portal → *Bot*) |
| `MONGO_URI` | recomendada | Connection string do MongoDB. Sem ela o bot arranca, mas o XP, o questionário e os comandos que usam a BD não funcionam. |
| `BOT_MODE` | não | `main` (por omissão) ou `dev` (bot de testes, ver abaixo) |
| `PREFIX` | não | Muda o prefixo (`!` em main, `?` em dev) |
| `ADMINS_ONLY` | não | `true` para só os administradores poderem usar comandos (por omissão: `true` em dev, `false` em main) |
| `DYNAMIC_CALLS`, `SURVEY`, `SERVER_LOG`, `XP`, `ACTIVITY_LOG`, `BACKUPS`, `DM_LOG` | não | `true`/`false` para ligar ou desligar cada funcionalidade |
| `SLASH_COMMANDS` | não | `false` para não registar os slash commands (por omissão `true`) |
| `SURVEY_BACKUP_CHANNEL` | não | Canal por omissão do arquivo de inquéritos (antes de mudar em *Logs e arquivos*). Sem ela, o bot usa (ou cria) um canal `📁│survey-backups` só para mods. |
| `SURVEY_KICK_DAYS` | não | Ao fim de quantos dias é expulso quem não acabou o questionário (por omissão `7`; `0` = nunca). Também se muda no painel. O bot precisa da permissão "Expulsar membros". |
| `CALL_BACKUP_CHANNEL` | não | Canal por omissão do arquivo de chats de chamadas (antes de mudar em *Logs e arquivos*). Sem ela, o bot usa (ou cria) um canal `📁│call-backups` só para mods. |
| `DM_LOG_CHANNEL` | não | Canal por omissão do arquivo de DMs (antes de mudar em *Logs e arquivos*). Sem ela, o bot usa (ou cria) um canal `📬│dm-log` só para mods. |
| `ERROR_CHANNEL` | não | Canal extra para os erros, por omissão. Os canais dos erros mudam-se em *Logs e arquivos*; o bot de dev só envia erros para este. |
| `BACKUP_DIR` | não | Pasta dos backups da BD. Na imagem Docker é `/data/backups` (monta lá um volume!); fora do Docker, `./backups`. |
| `BACKUP_INTERVAL_HOURS` | não | De quantas em quantas horas é feito o backup automático (por omissão `168` = semanal; `24` = diário). Também se muda no painel. |
| `BACKUP_KEEP` | não | Quantos backups automáticos guardar (por omissão `8`). Também se muda no painel. |
| `BACKUP_CHANNEL` | não | ID de um canal **privado** do Discord para onde vai uma cópia de cada backup automático (até 10 MB). Contém dados pessoais dos membros (datas de nascimento, descrições): só admins devem ver o canal. |
| `WEB_PORT` | não | Porta do painel web (ex.: `3000`). Sem ela o painel fica desligado. |
| `WEB_PASSWORD` | para o painel* | Password do painel (acesso total). *O painel arranca com esta password, com o login com Discord, ou com os dois. Sem nenhum fica desligado, mesmo com `WEB_PORT`. Sem `WEB_PASSWORD` só há login com Discord. |
| `WEB_USER` | não | Utilizador do painel (por omissão `admin`) |
| `DISCORD_CLIENT_SECRET` | para o login com Discord | *Client Secret* da aplicação do bot (Developer Portal → a aplicação → OAuth2). Ver [Login com Discord](#login-com-discord). |
| `DISCORD_REDIRECT_URI` | para o login com Discord | Endereço do painel + `/api/auth/discord/callback` (ex.: `https://bot.exemplo.pt/api/auth/discord/callback`). Tem de estar igual em OAuth2 → Redirects. |
| `WEB_PUBLIC_URL` | não | Endereço público do painel (ex.: `https://bot.cozyalley.net`), para o link do recap no `/recap` e na DM. Vazio: usa o endereço de `DISCORD_REDIRECT_URI`. |
| `TAUTULLI_URL` | não | Endereço do Tautulli (ex.: `http://192.168.1.64:8181`), para a parte do Plex no recap. Também se muda no painel (Configurações → Recap). |
| `TAUTULLI_API_KEY` | não | Chave da API do Tautulli (Settings → Web Interface → API Key). Também se pode colar no painel. |
| `RECAP_HOST` | não | Endereço próprio do recap (ex.: `recap.cozyalley.net`). O bot serve lá o recap na raiz e os links do `/recap` e da DM passam a apontar para lá. Precisa da rota no túnel para a porta do painel e do redirect `https://<RECAP_HOST>/api/auth/discord/callback` no Discord Developer Portal. Vazio: o recap fica em `<painel>/recap`. |
| `DISCORD_CLIENT_ID` | não | ID da aplicação. Por omissão, o do próprio bot. |
| `WEB_TRUST_PROXY` | não | `true` se o painel estiver atrás de um reverse proxy (usa `X-Forwarded-For`/`-Proto` para o IP e o cookie `Secure`) |

### IDs do servidor

Os IDs de canais, categorias e cargos do servidor e o XP por canal estão
todos em [`config.js`](config.js). Se o bot for
usado noutro servidor, ou se algum canal/cargo mudar, é aí que se altera — ou
no painel web, sem mexer no código (ver abaixo).

## Painel web

Com `WEB_PORT` e `WEB_PASSWORD` (e/ou o [login com Discord](#login-com-discord)) definidos, o bot
serve um painel de administração (ex.: `http://ip-do-unraid:3000`) com login:

- **Estado** – bot online, latência, versão, BD, memória, servidores, funcionalidades ligadas.
- **Base de dados** – todas as coleções do MongoDB: procurar por nome/ID de
  membro do Discord ou com filtro JSON, editar, criar e apagar documentos
  (em JSON; datas como `{"$date": "..."}`). Os `discordId` aparecem com o nome
  do membro. Em todo o painel, quem já saiu do servidor aparece com o nome que o Discord
  ainda tem para a conta (guardado na coleção `discordUsers` e atualizado a cada semana); se a
  conta foi apagada, com o último `user#tag` do log de entradas e saídas, ou "Conta apagada".
  O mesmo vale para os comandos (`!profile`, `!rank`, `!xp`, `!alt`, `!invitedby`,
  `!rankupdate`): quem saiu aparece como **nome** (left) em vez de uma menção "@unknown-user"
  (ver `lib/names.js`).
- **Estatísticas** – **Timeline**: gráficos ao longo do tempo, desde a criação do servidor até
  hoje, por dia, semana ou mês: membros ativos, mensagens, horas em chamada, novos membros e
  total de membros. As contas secundárias contam como a conta principal. Mensagens e chamadas
  existem desde o início do registo de eventos do XP. Para o passado há o botão **Importar
  histórico**, que lê do Discord as mensagens de todos os canais e threads, o log de chamadas
  (para as horas em chamada) e o log de entradas e saídas (para quantos estavam no servidor e
  quantos saíram). Corre em segundo plano (3 canais de cada vez), pode demorar, continua onde parou se o bot
  reiniciar e não mexe no XP nem nos ranks (fica em `historyActivity`, `historyMembers` e
  `historyMeta`). O Discord limita a leitura, por isso o bot espera entre pedidos; na consola
  aparece o primeiro aviso de "rate limit" e depois um resumo por minuto. Daí em diante as entradas e saídas ficam registadas na hora. Sem
  importação, os membros ativos de antes vêm dos snapshots diários de XP (guardados ~400
  dias), e o resto aparece como "sem dados". Também há uma vista em tabela e a opção **Suavizar** (média móvel de 3, 7 ou 30 períodos nos membros
  ativos, mensagens e horas em chamada; o valor real continua no hover). Por baixo, **Atividade por membro**: uma linha por membro (dias ativos,
  mensagens ou horas em chamada por período), todos a cinzento e até 8 escolhidos a cores
  (por omissão os 5 mais ativos; adicionam-se pelo nome).
  **Árvore de convites**, em dois modos: **Normal** (como o XP conta: só contas principais, os
  convites das secundárias contam para a principal e quem não tem convidante fica por baixo
  do dono do servidor) e **Real** (o convidante guardado de cada conta, com as secundárias, e
  quem não tem convidante numa lista à parte). Desenhada de cima para baixo, com um cartão por membro (avatar,
  rank, quem saiu, se é conta secundária e de quem, se não acabou o questionário, quantos
  convidou e quantos contam para o XP de afiliado). Os convidados que não convidaram ninguém
  ficam num bloco compacto por baixo de quem os convidou. Dá para abrir/fechar ramos, fazer
  zoom e arrastar. Clicar num membro abre uma janela para mudar **quem o convidou** e **de
  quem é conta secundária** (escreve-se o nome ou o ID; as mesmas regras de `!invitedby` e
  `!alt`: sem loops, só um nível de contas secundárias), ou para ver só o ramo dele. Também
  tem os 10 que mais convidaram; procura por membro; e quantos têm o convidante desconhecido.
- **Configurações** – todas as secções do `config.js`, em separadores (Geral,
  Comandos, Canais e cargos, XP e ranks, Inquérito, Recap, Backups, Logs e arquivos, Ambiente) e com campos próprios: interruptores
  para ligar/desligar, caixas de números, seletor de cor e listas com os canais,
  categorias e cargos do servidor (IDs que já não existem aparecem a vermelho; "Outro
  ID…" aceita qualquer ID). Em **Comandos**, cada comando tem uma linha (ligado/desligado,
  nome, aliases e descrição) e uma seta que abre as definições: nome, aliases e descrição
  editáveis, quem o pode usar (todos, só mods ou alguns cargos), em que chats funciona
  (canais, categorias inteiras ou os chats das calls; vazio = em todos), a espera por membro
  e, nos jogos, as definições do jogo. Também lá ficam os **Textos** do comando (o que
  ele escreve, com `{marcadores}` para os valores), editáveis. Aplica-se logo; um comando desligado sai também do
  menu `/` e do `!help`, e os mods não têm espera nem limite de chats. Os requisitos dos ranks e o XP por canal editam-se numa
  tabela (com adicionar/remover canais). Cada secção também se pode editar em JSON.
  As alterações ficam pendentes até **Guardar**, que grava todas as secções mudadas
  de uma vez. Os valores guardados ficam na BD (coleção `settings`, um documento por
  modo main/dev) e sobrepõem-se ao `config.js`. Canais, categorias, cargos, ranks, XP
  por canal e backups aplicam-se logo; o resto precisa de reiniciar (há um botão
  **Reiniciar bot**, que sai do processo para o Docker o voltar a arrancar).
  As variáveis de ambiente aparecem só para leitura, com os segredos escondidos.
  **Exportar** e **Importar…** guardam e repõem tudo num ficheiro JSON (ver abaixo).
- **Backups** – lista dos backups da BD: fazer um agora, descarregar, enviar um ficheiro, restaurar (escolhendo as coleções) e apagar. Ver [Backups](#backups).
- **Logs** – os logs ao vivo, filtráveis por nível e texto. Ficam também na BD
  (coleção capped `botLogs`, ~50 MB), por isso os de antes de um reinício ou
  crash continuam visíveis.

### Exportar e importar definições

Em *Configurações*, **Exportar** descarrega `cozyalley-settings-<modo>-<data>.json` com o valor atual de
todas as secções (as alterações por guardar não vão). O `!settings` envia o mesmo ficheiro.

- **Segredos:** a chave da API do Tautulli não vai no ficheiro (nem o endereço, se tiver um login lá dentro).
  Ao importar, o bot mantém os que já tem. As variáveis de ambiente também não vão. O ficheiro tem IDs de
  canais e cargos e o endereço do Tautulli na rede local.
- **Importar…** mostra primeiro o que muda em cada secção e deixa escolher quais importar. Tudo é
  verificado antes, e grava-se tudo ou nada; uma secção com erros não se pode escolher.
- O que não estiver no ficheiro fica como está, menos nos **Comandos** e no **XP por canal**, em que a lista
  do ficheiro substitui a atual. Valores iguais aos do `config.js` voltam a "padrão".
- No fim, **Descarregar as de antes** dá um ficheiro para desfazer.
- Um ficheiro de uma versão antiga do bot é convertido. Mudar regras de XP recalcula também o XP antigo, e a
  pré-visualização avisa.

### Login com Discord

Além do utilizador e password, o painel tem o botão **Entrar com Discord**:

- quem **não está no servidor** não entra;
- **membros** do servidor entram, mas por agora só veem uma página de boas-vindas (a API não lhes
  dá acesso a nada);
- **mods** têm acesso a tudo, como com a password. Mod = quem tem a permissão **Administrator**
  (a mesma que os comandos de mod, como `!dm`, pedem) **ou** o cargo de mod (`roles.mod` em
  Configurações → Canais e cargos).

O cargo é verificado em cada pedido: tirar o cargo de mod a alguém tira-lhe logo o acesso, e quem
sai do servidor fica com a sessão terminada. O login pede ao Discord só o scope `identify` (quem é
a pessoa); se está no servidor e que cargos tem, vê-o o bot.

Para ligar:

1. Em <https://discord.com/developers/applications>, abre a aplicação do bot → **OAuth2**.
2. Copia o **Client Secret** (Reset Secret, se nunca o viste) para `DISCORD_CLIENT_SECRET` no `.env`.
3. Em **Redirects**, adiciona o endereço do painel + `/api/auth/discord/callback`, exatamente como
   o browser o vê (ex.: `https://bot.exemplo.pt/api/auth/discord/callback` ou
   `http://192.168.1.10:3000/api/auth/discord/callback`), e põe o mesmo em `DISCORD_REDIRECT_URI`.
4. Reinicia o bot. No arranque aparece "Web panel: listening on port 3000 (Discord login on)".

O login com a password (`WEB_PASSWORD`) continua a funcionar e dá acesso total; para ficar só com
o Discord, tira `WEB_PASSWORD` do `.env`. O bot de dev, se tiver outra aplicação, precisa do seu
próprio secret e redirect no `.env.dev`.

Segurança: a sessão é um cookie assinado (`HttpOnly`, `SameSite=Strict`, 7
dias); mudar `WEB_PASSWORD` ou `DISCORD_CLIENT_SECRET` termina todas as sessões. Ao fim de 5 logins errados
o IP fica bloqueado 15 minutos. Todas as alterações (BD, configurações,
reinícios, logins) ficam registadas nos logs. O painel usa HTTP simples: não o
exponhas à Internet sem um reverse proxy com HTTPS (ex.: Nginx Proxy Manager,
com `WEB_TRUST_PROXY=true`) ou uma VPN (ex.: Tailscale).

## Backups

O bot guarda todas as coleções do MongoDB (documentos, opções e índices) num ficheiro
`cozyalley-<tipo>-<data>.jsonl.gz` (JSON comprimido; abre-se com qualquer descompressor gzip).
Os logs (`botLogs`) ficam de fora, por serem grandes.

**Onde ficam:** na pasta `BACKUP_DIR`, que no container é `/data/backups`. É preciso montar
essa pasta num volume, senão os backups desaparecem a cada atualização (o Watchtower recria o
container). O `docker-compose.yml` já a monta em `/mnt/user/appdata/cozyalley-bot/backups` no
Unraid; no separador Docker do Unraid junta um *Path* (ver [UNRAID.md](UNRAID.md)). Se não
estiver num volume, o bot avisa nos logs e no painel. Para ter também uma cópia fora do servidor,
define `BACKUP_CHANNEL`.

**Quando:** automaticamente a cada `intervalHours` horas (por omissão 168 = 1 semana), ficando
os últimos `keep` (8). Mudam-se no painel (Configurações → Backups, aplica-se logo) ou com
`BACKUP_INTERVAL_HOURS` / `BACKUP_KEEP`. Também se fazem à mão no painel ou com `!backup now`.
Os manuais e os enviados nunca são apagados automaticamente.

**Restaurar:** no painel (Backups → Restaurar, dá para escolher só algumas coleções) ou com
`!backup restore <nome> confirm`. O ficheiro é verificado por inteiro antes de mexer na BD, cada
coleção é carregada à parte e só depois trocada pela atual, por isso um ficheiro estragado ou um
erro a meio não deixam nada meio restaurado. Antes de restaurar é feito um backup "antes de
restauro" dos dados atuais, para se poder desfazer. No fim, reinicia o bot. Um backup
descarregado pode ser enviado de novo pelo painel (Enviar ficheiro…), por exemplo para o
restaurar no bot de dev.

## Correr localmente

```bash
npm install
# cria um ficheiro .env com TOKEN e MONGO_URI (ver acima)
npm start
```

Antes de fazer push: `npm run check` (carrega todos os módulos), `npm run lint`
(ESLint) e `npm test`. O CI corre os três e só publica a imagem se passarem.

Os logs aparecem na consola com data e hora, por exemplo
`Logged in as CozyAlley#1234 - serving 1 server(s)` e
`MongoDB: connected (database "CozyAlleyBot")`.

## Bot de testes (modo dev)

O mesmo código pode correr como bot de testes com `BOT_MODE=dev`, usando outro
`TOKEN` e outra base de dados. Pode estar no mesmo servidor que o principal sem
os membros darem por ele:

- prefixo `?` em vez de `!`;
- só responde a administradores (ignora os outros em silêncio);
- chamadas dinâmicas, questionário, logs e XP desligados por omissão;
- os anúncios de `?award`/`?warn` e os logs de `?ban`/`?kick` ficam no canal
  onde o comando foi usado, nunca nos canais públicos.

Usa sempre uma base de dados diferente para o dev (por exemplo
`.../CozyAlleyBotDev?...`), senão comandos como `?daily` ou `?award` alteram
os dados reais.

## Deploy (Docker / Unraid)

Cada push para `main` faz o GitHub Actions construir e publicar a imagem
`ghcr.io/paulogoncalves2002/cozyalley-bot:latest`. No servidor, o
[Watchtower](https://github.com/nicholas-fedor/watchtower) verifica a cada 5
minutos e reinicia o bot com a imagem nova.

A forma mais rápida de pôr tudo a correr é com o
[`docker-compose.yml`](docker-compose.yml), que já inclui o bot principal, o
bot de dev e o Watchtower:

```bash
# .env com TOKEN e MONGO_URI do bot principal
# .env.dev com TOKEN e MONGO_URI do bot de dev (ou apaga o serviço cozyalley-bot-dev)
docker compose up -d
docker logs -f cozyalley-bot
```

O guia passo a passo para o Unraid (separador Docker, Compose Manager, build
local e acesso ao pacote privado no GHCR) está em [UNRAID.md](UNRAID.md).

## Estrutura do projeto

```
index.js          Arranque: cliente Discord, MongoDB, comandos e funcionalidades
config.js         IDs do servidor, modo main/dev e interruptores das funcionalidades
commands/         Um ficheiro por comando, agrupados por categoria (a pasta é a categoria)
features/         Funcionalidades que reagem a eventos (cada pasta/ficheiro pode ser desligado)
lib/              Código partilhado: carregador, handler de comandos e slash commands, XP, música, moderação
lib/timeline.js   Dados da timeline das estatísticas do painel
lib/names.js      Nomes de contas por ID, incluindo quem saiu (painel e comandos)
lib/history.js    Importa do Discord a atividade antiga (mensagens, chamadas, entradas/saídas)
lib/web/          Servidor do painel web (login, API da BD, configurações, logs)
web/              Páginas do painel web (HTML/CSS/JS, sem build)
models/           Schemas do Mongoose (utilizadores, XP, awards, warns)
test/             Testes (node --test)
```

Para adicionar um comando, cria um ficheiro em `commands/<categoria>/` que
exporte `{ description, usage?, aliases?, permissions?, slash?, run }`. O nome do
comando é o nome do ficheiro e é carregado automaticamente no arranque, também
como slash command. Sem `slash`, o slash command tem uma opção de texto feita a
partir do `usage` (a explicação e os exemplos do `!help <comando>` ficam em `lib/commandHelp.js`); com `slash: { options, ephemeral }` escolhem-se as opções
(`user`, `string`, `integer`) e se a resposta é privada.

## O que falta fazer

A lista de funcionalidades desativadas, problemas conhecidos e melhorias
planeadas está em [TODO.md](TODO.md).
