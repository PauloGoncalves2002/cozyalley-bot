# Correr o CozyAlley Bot no Unraid

O bot corre num container Docker. As credenciais (`TOKEN` e `MONGO_URI`) são
passadas como variáveis de ambiente e **nunca** ficam dentro da imagem nem do Git.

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
