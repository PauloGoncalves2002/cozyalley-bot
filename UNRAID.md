# Correr o CozyAlley Bot no Unraid

## Como funciona a atualização automática

1. Lanças uma versão: depois do merge do PR, crias a etiqueta `vX.Y.Z` em `main`
   (`git tag -a vX.Y.Z -m "Versão X.Y.Z"` e `git push --follow-tags`).
2. O GitHub Actions constrói a imagem nova e publica-a em
   `ghcr.io/paulogoncalves2002/cozyalley-bot:latest` (~2-3 min). Pushes para
   `main` sem etiqueta só publicam `:edge`, que o bot não usa.
3. O **Watchtower**, a correr no Unraid, verifica a cada 5 minutos, descarrega a
   imagem nova e reinicia o bot.

Os logs do bot (arranque, login, MongoDB, comandos usados, erros) aparecem com
data/hora no ícone do container → *Logs*, ou com `docker logs -f cozyalley-bot`.

O bot corre num container Docker. As credenciais (`TOKEN` e `MONGO_URI`) são
passadas como variáveis de ambiente e **nunca** ficam dentro da imagem nem do Git.

## 0. Ativar os intents no Discord (obrigatório)

No [Discord Developer Portal](https://discord.com/developers/applications) → a
tua aplicação → *Bot* → *Privileged Gateway Intents*, liga:

- **Server Members Intent** (entradas/saídas, questionário)
- **Message Content Intent** (comandos `!`, XP, questionário, log de mensagens)

Sem isto o bot não arranca (erro "Used disallowed intents").

## 1. Obter a imagem

Sempre que lanças uma versão (etiqueta `vX.Y.Z`), o GitHub Actions constrói a imagem
`ghcr.io/paulogoncalves2002/cozyalley-bot:latest`. Cada push para `main` publica
também `:edge`, para testar antes de lançar.

Como o repositório é privado, o pacote também fica privado. Escolhe uma opção:

- **Tornar o pacote público** (a imagem não contém segredos): GitHub → o teu
  perfil → *Packages* → `cozyalley-bot` → *Package settings* → *Change visibility*.
- **Ou fazer login no Unraid** (terminal do Unraid), com um token GitHub com
  permissão `read:packages`:

  ```bash
  docker login ghcr.io -u paulogoncalves2002
  ```

## 2a. Pelo separador Docker do Unraid (mais simples)

*Docker* → *Add Container*:

| Campo        | Valor                                              |
|--------------|----------------------------------------------------|
| Name         | `cozyalley-bot`                                    |
| Repository   | `ghcr.io/paulogoncalves2002/cozyalley-bot:latest`  |
| Network Type | `bridge`                                           |

Depois *Add another Path, Port, Variable…* → **Variable**, duas vezes:

- Key `TOKEN` → o token do bot (Discord Developer Portal)
- Key `MONGO_URI` → a connection string do MongoDB

Para o **painel web** (opcional), junta mais duas *Variable* e uma *Port*:

- Key `WEB_PORT` → `3000`
- Key `WEB_PASSWORD` → uma password forte
- *Port*: Container Port `3000`, Host Port `3000` (ou outra livre)

O painel fica em `http://ip-do-unraid:3000` (ver "Painel web" no README).

Para o **login com Discord** no painel, junta também (ver "Login com Discord" no README):

- Key `DISCORD_CLIENT_SECRET` → o Client Secret (Developer Portal → OAuth2)
- Key `DISCORD_REDIRECT_URI` → `http://ip-do-unraid:3000/api/auth/discord/callback` (o mesmo em OAuth2 → Redirects)

Para os **backups da base de dados** não se perderem a cada atualização, junta um **Path**:

- Container Path `/data/backups`, Host Path `/mnt/user/appdata/cozyalley-bot/backups`

Os ficheiros ficam nessa pasta do Unraid (ver "Backups" no README). *Apply*. Os logs vêem-se no ícone do
container → *Logs* (ou no painel). Para atualizar: *Check for Updates* → *Update*.

## 2b. Com o plugin Compose Manager

1. Instala o plugin **Docker Compose Manager** (Apps / Community Applications).
2. *Docker* → *Add New Stack* → `cozyalley-bot`.
3. Cola o conteúdo de `docker-compose.yml` e cria um `.env` no stack com:

   ```
   TOKEN=...
   MONGO_URI=...
   WEB_PASSWORD=...   # painel web na porta 3000 (opcional)
   DISCORD_CLIENT_SECRET=...   # login com Discord no painel (opcional)
   DISCORD_REDIRECT_URI=http://ip-do-unraid:3000/api/auth/discord/callback
   ```

4. *Compose Up*.

## 2c. Construir diretamente no Unraid (sem GitHub Actions)

No terminal do Unraid:

```bash
cd /mnt/user/appdata && git clone https://github.com/PauloGoncalves2002/cozyalley-bot.git
```

```bash
cd /mnt/user/appdata/cozyalley-bot && docker build -t cozyalley-bot .
```

```bash
docker run -d --name cozyalley-bot --restart unless-stopped -e TOKEN=... -e MONGO_URI=... cozyalley-bot
```

## 2d. Bot de testes (dev) ao lado do bot principal

O mesmo código corre como bot principal ou como bot de testes, consoante a
variável `BOT_MODE`. Cada um usa o seu próprio `TOKEN` e `MONGO_URI`.

| | `BOT_MODE=main` (por omissão) | `BOT_MODE=dev` |
|---|---|---|
| Prefixo | `!` | `?` |
| Quem pode usar comandos | todos | só administradores (os outros são ignorados em silêncio) |
| Chamadas dinâmicas | ligadas | desligadas |
| Questionário de boas-vindas | ligado | desligado |
| Logs e mensagens de entrada/saída | ligados | desligados |
| XP de chat e chamada | ligado | desligado |
| Estado | "Watching cozyalley.net" | ausente, "Playing DEV mode" |

Assim o bot de dev pode estar no mesmo servidor sem os membros darem por ele.
Em dev, os anúncios do `?award`/`?warn` e os logs de `?ban`/`?kick` aparecem no
canal onde o comando foi usado, nunca nos canais públicos.

**Base de dados do dev:** pode usar o mesmo cluster do principal, mas com outro
nome de base de dados no fim do `MONGO_URI` (ex.: `.../CozyAlleyBotDev?retryWrites=...`
em vez de `.../CozyAlleyBot?...`). Não uses a mesma base de dados: comandos como
`?daily`, `?award` ou `?warn` alterariam os dados reais. Nos logs aparece
`MongoDB: connected (database "...")` para confirmares qual está a ser usada.

Cada opção pode ser mudada com uma variável, para testar uma funcionalidade no
dev: `PREFIX`, `ADMINS_ONLY`, `DYNAMIC_CALLS`, `SURVEY`, `SERVER_LOG`, `XP`, `ACTIVITY_LOG`
(valores `true`/`false`). Ex.: `SURVEY=true` liga o questionário no dev.
Cuidado: ligar uma funcionalidade no dev com o principal também ligado faz as
duas correrem ao mesmo tempo (ex.: dois questionários para o mesmo membro).

- **Compose (2b):** o `docker-compose.yml` já tem o serviço `cozyalley-bot-dev`;
  cria também um `.env.dev` no stack com o `TOKEN` e `MONGO_URI` do bot de dev.
- **Separador Docker (2a):** cria um segundo container `cozyalley-bot-dev` com a
  mesma imagem e as variáveis `TOKEN`, `MONGO_URI` (do dev) e `BOT_MODE` = `dev`
  (e, se quiseres backups no dev, um Path `/data/backups` →
  `/mnt/user/appdata/cozyalley-bot-dev/backups`).

## 3. Atualização automática com Watchtower

Se usaste o `docker-compose.yml` (opção 2b) o Watchtower já vem incluído.

Se criaste o bot pelo separador Docker (opção 2a):

1. No container `cozyalley-bot` → *Edit* → *Add another Path, Port, Variable,
   Label or Device* → **Label**: Key `com.centurylinklabs.watchtower.enable`,
   Value `true`.
2. Cria o Watchtower no terminal do Unraid:

   ```bash
   docker run -d --name watchtower --restart unless-stopped -v /var/run/docker.sock:/var/run/docker.sock -e WATCHTOWER_LABEL_ENABLE=true -e WATCHTOWER_POLL_INTERVAL=300 -e WATCHTOWER_CLEANUP=true nickfedor/watchtower:latest
   ```

**Importante:** o mais simples é tornar o pacote GHCR público (ver passo 1).
Se o deixares privado, o Watchtower precisa das credenciais do `docker login`,
e no Unraid o `/root` é apagado a cada reboot.

A opção 2c (build local) **não** se atualiza sozinha: aí terias de fazer
`git pull` e `docker build` outra vez.
