# CozyAlley Bot

Bot de Discord do servidor **CozyAlley**. Trata do sistema de XP e ranks, do
questionário de boas-vindas, das chamadas de voz dinâmicas, dos logs do
servidor, da moderação e de música.

Feito em Node.js com [discord.js v14](https://discord.js.org/),
[DisTube](https://distube.js.org/) (música) e MongoDB (via Mongoose). Corre
num container Docker que se atualiza sozinho a cada push para `main`.

## Funcionalidades

| Funcionalidade | O que faz | Variável para ligar/desligar |
|---|---|---|
| **Chamadas dinâmicas** | Entrar no canal "criar chamada" cria uma chamada de voz pessoal com um chat de texto privado; tudo é apagado quando a última pessoa sai. | `DYNAMIC_CALLS` |
| **Questionário de boas-vindas** | Cada membro novo recebe um canal privado com 5 perguntas (idioma, género, origem, data de nascimento, descrição), em português ou inglês. No fim, a conversa é guardada como ficheiro de texto num canal de backup e o canal é apagado. | `SURVEY` |
| **Logs do servidor** | Mensagens de entrada/saída e logs de mensagens, chamadas e convites nos canais de log. | `SERVER_LOG` |
| **XP** | XP por mensagem (o valor depende do canal) e por tempo em chamada (com bónus de grupo). Membros novos ganham x5 durante a primeira semana. | `XP` |
| **Ranks** | Uma vez por dia o bot guarda o XP de cada membro e atualiza o rank (copper → diamond). Cada rank exige XP total, XP de chamada, XP de chat e XP ganho num período recente (ver `rankRequirements` no `config.js`). Sobe-se logo; desce-se no máximo 1 rank por semana. | `XP` |
| **Estado do bot** | "Watching cozyalley.net" no bot principal, "Playing DEV mode" no bot de testes. | sempre ligado |

## Comandos

O prefixo é `!` no bot principal (e `?` no bot de testes). `!help` lista todos
os comandos que o utilizador pode usar.

**Geral**

| Comando | Descrição |
|---|---|
| `!help` | Lista os comandos (`!ajuda`, `!commands`) |
| `!ping` | Mede o atraso do bot |
| `!version` | Mostra a versão do bot (muda a cada commit) e se está atualizado com o último commit do GitHub (`!v`, `!versao`) |
| `!about [user]` | Mostra informação de um utilizador (`!sobre`) |
| `!daily` | Recebe 100 XP por dia |
| `!rank [user]` | Mostra o rank e o que falta para o próximo (`!ranks`, `!nivel`) |
| `!report <@user> <motivo>` | Reporta um utilizador aos mods |
| `!suggest <sugestão>` | Envia uma sugestão para o servidor (`!sugerir`) |
| `!meme` | Envia um meme aleatório do Reddit |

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
| `!award <@user> <xp> <motivo>` | Dá XP a um utilizador |
| `!warn <@user> <xp> <motivo>` | Avisa um utilizador e tira-lhe XP |
| `!kick <@user> <motivo>` | Expulsa um utilizador |
| `!ban <@user> <motivo>` | Bane um utilizador |
| `!clean <quantidade>` | Apaga as últimas mensagens do canal (máx. 50) |
| `!backupsurveys [confirm]` | Guarda cada questionário terminado (categorias "survey archive" e os que ficaram na categoria do questionário) como ficheiro de texto no canal de backup e apaga o canal (sem `confirm` só mostra quantos são) |
| `!say <texto>` | Escreve uma mensagem como o bot |
| `!simjoin` / `!simleft` | Simula a entrada/saída de um membro (para testes) |

## Requisitos

- **Node.js 22** ou mais recente (ou Docker)
- Uma **aplicação de bot** no [Discord Developer Portal](https://discord.com/developers/applications),
  com os *Privileged Gateway Intents* **Server Members Intent** e
  **Message Content Intent** ligados (sem eles o bot não arranca)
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
| `DYNAMIC_CALLS`, `SURVEY`, `SERVER_LOG`, `XP` | não | `true`/`false` para ligar ou desligar cada funcionalidade |
| `SURVEY_BACKUP_CHANNEL` | não | ID do canal onde fica a cópia em texto de cada questionário terminado. Sem ela, o bot usa (ou cria) um canal `📁│survey-backups` só para mods. |

### IDs do servidor

Os IDs de canais, categorias e cargos do servidor, o XP por canal e as
subreddits do `!meme` estão todos em [`config.js`](config.js). Se o bot for
usado noutro servidor, ou se algum canal/cargo mudar, é aí que se altera.

## Correr localmente

```bash
npm install
# cria um ficheiro .env com TOKEN e MONGO_URI (ver acima)
npm start
```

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
lib/              Código partilhado: carregador, handler de comandos, XP, música, moderação
models/           Schemas do Mongoose (utilizadores, XP, awards, warns)
```

Para adicionar um comando, cria um ficheiro em `commands/<categoria>/` que
exporte `{ description, usage?, aliases?, permissions?, run }`. O nome do
comando é o nome do ficheiro e é carregado automaticamente no arranque.

## O que falta fazer

A lista de funcionalidades desativadas, problemas conhecidos e melhorias
planeadas está em [TODO.md](TODO.md).
