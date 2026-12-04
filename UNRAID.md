# Correr o CozyAlley Bot no Unraid

## Como funciona a atualização automática

1. Fazes push para o branch `main` no GitHub.
2. O GitHub Actions constrói a imagem nova e publica-a em
   `ghcr.io/paulogoncalves2002/cozyalley-bot:latest` (~2-3 min).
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

Sempre que fazes push para `main`/`master`, o GitHub Actions constrói a imagem
`ghcr.io/paulogoncalves2002/cozyalley-bot:latest`.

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

Não precisa de portas nem volumes. *Apply*. Os logs vêem-se no ícone do
container → *Logs*. Para atualizar: *Check for Updates* → *Update*.

## 2b. Com o plugin Compose Manager

1. Instala o plugin **Docker Compose Manager** (Apps / Community Applications).
2. *Docker* → *Add New Stack* → `cozyalley-bot`.
3. Cola o conteúdo de `docker-compose.yml` e cria um `.env` no stack com:

   ```
   TOKEN=...
   MONGO_URI=...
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
