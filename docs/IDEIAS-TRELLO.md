# Ideias e documentação antiga (Trello)

Tudo o que estava no quadro **CozyAlley** do Trello (2020–2023), organizado por tema e
comparado com o que o bot faz hoje. O quadro **GamerTuga** (2020) é a versão anterior do
mesmo quadro; tudo o que lá estava foi copiado para o CozyAlley, por isso só se refere aqui
quando a ideia mudou.

Isto **não** é uma lista de tarefas: muitas ideias são antigas e precisam de ser revistas
antes de entrarem no `TODO.md`.

Legenda: ✅ já existe · 🟡 existe, mas diferente do que estava no Trello · ⬜ não existe ·
❔ por decidir / não é do bot · ❌ decidido não fazer

---

## 1. Sistema de XP

| Ideia (Trello) | Estado | Notas |
|---|---|---|
| XP por mensagens enviadas | ✅ | `features/xp/chatXpAdd.js`, valor por canal em `config.js` |
| XP por tempo em chamada | ✅ | `features/xp/callXpAdd.js` |
| Warns e awards (XP perdido/ganho, manual e automático) | 🟡 | `!warn` e `!award` existem (manuais). Os **automáticos** não existem |
| `!daily` | ✅ | 100 XP por dia |
| Programa de afiliado: 1 000 XP por convidado + 10 % do XP dele | ✅ | `lib/xp.js` (AffiliateXp) |
| Multiplicador de novo utilizador: x5 na primeira semana | ✅ | `applyBoosts` em `lib/xp.js` |
| Multiplicador de nº de pessoas na chamada | 🟡 | Existe, mas com outros valores (ver abaixo) |
| Multiplicador de tempo desde a última mensagem no mesmo chat | 🟡 | Existe como anti-spam (menos XP se a mensagem vier logo a seguir à anterior). O cartão não tinha descrição, por isso não sei se a ideia era só esta |
| Multiplicador de aniversário: x10 no dia de anos | 🟡 | Ficou x5 no XP e no `!daily` (decidido em dez. 2026), `isBirthday` em `lib/xpRules.js` |
| Multiplicador de cargo: +0,3 %/dia sem descer de rank (exceto Copper e Bronze); volta a 100 % se descer | ❌ | Não se faz (decidido em dez. 2026). O `!about` 3.0 previa "dias sem d-rank". O antigo `lastDRank` foi removido |
| Multiplicador temporário (ou award) para quem ganha eventos | ⬜ | Estava em "ideias não confirmadas" |
| Conquistas ("aka awards") | ⬜ | Estava em "ideias não confirmadas" |

**Multiplicador de grupo, Trello vs. código:**

| Pessoas na chamada | 1 | 2 | 3 | 4 | 5 | 6 | 7+ |
|---|---|---|---|---|---|---|---|
| Trello (CozyAlley) | 0.1 | 1 | 1.25 | **1.50** | **1.40** | **1.30** | **1.30** |
| Código atual | 0.1 | 1 | 1.25 | 1.35 | 1.5 | 1.35 | 1.35 |

(No GamerTuga o pico era nas 5 pessoas, como no código: 0.1 / 1 / 1.15 / 1.35 / 1.5 / 1.4 / 1.4.)

### Anti-exploit (checklists dos cartões de XP)

| Ideia | Estado | Notas |
|---|---|---|
| Chamada: mover para AFK quem está surdo há ~1 min | ⬜ | |
| Chamada: mover para AFK quem está sozinho numa sala há ~5 min | ⬜ | Hoje quem está sozinho só ganha x0.1 |
| Grupo: não contar bots | ✅ | |
| Grupo: não contar contas secundárias | ✅ | |
| Mensagens: tirar o XP de mensagens apagadas | ⬜ | Também estava em "Bugs a corrigir" |
| Afiliado: resolver o problema das contas secundárias | ✅ | Contas secundárias não contam como convites |
| Afiliado: tirar o XP de entrada se o convidado sair | ❔ | Confirmar o que acontece hoje |
| Afiliado: só a partir de Silver | ⬜ | Hoje qualquer rank recebe AffiliateXp. Estava também nos benefícios de Silver ("% de afiliado") |

---

## 2. Ranks

Ordem: Copper → Bronze → Silver → Gold → Emerald → Ruby → Diamond ✅

### Requisitos

| Rank | Total | Chamada | Chat | Recente (Trello) | Recente (código) |
|---|---|---|---|---|---|
| Copper | — | — | — | — | — |
| Bronze | 1 000 | — | — | 1 000 / ano | 1 000 / 365 dias |
| Silver | 5 000 | 1 000 | 1 000 | 1 000 / 6 meses | **1 000 / 30 dias** |
| Gold | 25 000 | 5 000 | 5 000 | 1 000 / mês | **1 000 / 7 dias** |
| Emerald | 50 000 | 10 000 | 10 000 | 1 000 / 2 semanas | **1 000 / 2 dias** |
| Ruby | 100 000 | 20 000 | 20 000 | 2 000 / semana | **2 000 / 2 dias** |
| Diamond | 200 000 | 50 000 | 50 000 | 1 000 / dia | **1 500 / 1 dia** |

Os totais, chamada e chat são iguais. Os requisitos "recentes" do código são bastante mais
apertados do que os do Trello.

### Benefícios por rank (cartão "Lista de Benefícios")

| Rank | Benefícios | Estado |
|---|---|---|
| Copper | Acesso básico ao servidor | ❔ permissões no Discord |
| Bronze | Enviar ficheiros; enviar links | ❔ permissões no Discord |
| Silver | Sem slowmode; TTS; % de afiliado | ❔ / ⬜ (afiliado é para todos) |
| Gold | Skip instantâneo na música; rádio favorita a tocar sozinha quando é o único na rádio | ⬜ |
| Emerald | Trocar de rádio sem votação; limite de chamada alargado ("até 5h"); anúncio da primeira vez | 🟡 o anúncio existe |
| Ruby | Emoji único; anúncio da primeira vez | 🟡 o anúncio existe |
| Diamond | Cargo único personalizável; anúncio da primeira vez | 🟡 o anúncio existe |

O anúncio de "atingiu X pela primeira vez" já existe para todos os ranks (canal *good news*).
As ideias de rádio e de skip vêm do tempo dos bots de música/rádio separados (ver §7).

---

## 3. Comandos (cartão "CozyAlley Bot")

| Grupo | Comando | Estado |
|---|---|---|
| Moderação | kick, ban, say, warn, award | ✅ |
| Moderação | clean | ✅ |
| Moderação | mute | ⬜ |
| Moderação | status | ⬜ (não diz o que era) |
| Utilizadores | about | ✅ |
| Utilizadores | xp | ✅ (`!xp`, só admin) |
| Utilizadores | stats | 🟡 as estatísticas estão no `!about` |
| Utilizadores | warns, awards (ver os próprios) | ⬜ só aparecem como totais no `!about` |
| Úteis | daily | ✅ |
| Úteis | calc | ⬜ |
| Fun | poligrafo, love, moe, meme, food, cute, ppt, fasttype | ⬜ (`!meme` existiu e foi removido porque o Reddit bloqueava) |
| Ideias novas | !rank, !leaderboard | ✅ (`!rank`, `!top`) |
| Ideias novas | salas dinâmicas 2.0 | ✅ |
| Ideias novas | !about 3.0 | 🟡 ver §4 |
| Feito na altura | novo GT limit, getinviterid, salas dinâmicas | ✅ (`!limit`, convites, chamadas dinâmicas) |

### Eventos automáticos

| Ideia | Estado |
|---|---|
| Anti-publicidade | ⬜ planeado (ver *Ideias para outro dia* no `TODO.md`) |
| Reação automática com emojis ("auto emoji rate") | ⬜ |
| Canais que escalam (salas dinâmicas) | ✅ |
| Questionário de boas-vindas | ✅ |
| Mensagens de entrada/saída | ✅ |
| Contar chamada / contar chat (contadores de estatísticas) | ⬜ |
| Backup de chamada / chat | ✅ |

### Bugs que estavam por corrigir

| Bug | Estado |
|---|---|
| "Horas infinitas" em chamada | ✅ timers com mais de 1 dia são ignorados e recuperados no arranque |
| Tirar o XP de mensagens apagadas | ⬜ |
| Backup de ficheiros | ✅ backups da BD; o histórico do questionário vai para um canal |

---

## 4. `!about` 3.0

| Página | Campos | Estado |
|---|---|---|
| 1 | Nome, género, local, idade e aniversário, membro desde, rank, "Plus desde", sobre mim | ✅ menos "Plus desde" (o Plus foi removido) |
| 2 | (vazia no Trello) | — |
| 3 | XP por chat: main, bot, ask-call, call-chat, outros, 8 temáticos, tempo em chamada | ✅ |
| 4 | Chat XP, Call XP, awards, warns, convites, AffiliateXp, dias sem descer de rank, Plus, total | 🟡 faltam "dias sem descer de rank" e o número de convites |

A versão antiga ("CozyAlley About", arquivada) tinha também o ID, a tag e a data de criação da conta
do Discord.

---

## 5. Outras ideias para o bot

| Ideia | Estado | Notas |
|---|---|---|
| Linktr.ee nos perfis | ✅ | `!linktree` |
| Regra/sistema para contas secundárias | ✅ | `!alt` |
| Rastrear quem convidou quem | ✅ | |
| Comando "árvore de convites" | 🟡 | Existe no painel web (não como comando) |
| Histórico do chat das chamadas | ✅ | O chat da chamada dinâmica é guardado como ficheiro de texto antes de ser apagado (`lib/call-backup.js`, canais em Configurações → Logs e arquivos) |
| Looking for group automático | ⬜ | `!lookingfor cs` → o bot menciona quem está online e à procura desse jogo |
| User stats com gráficos (Canvas) | ⬜ | Demografia do servidor, atividade de um utilizador, atividade do servidor |
| Limite da chamada com emojis (reações em vez de comando) | ⬜ | Hoje faria mais sentido com botões |
| Comandos divertidos | ✅ | `!8ball`, `!aposta` (entre membros, com dobrar), `!quemdisse` e `!wyr` (dez. 2026). Configuráveis no painel (Jogos) |
| RPG de texto (personagem, dano/vida/destreza, caçar por moedas, loja, duelos) | ⬜ | Estava em "ideias não confirmadas" |
| Tag especial de Donator/Supporter | ✅ | Marcado como feito no Trello (cargo no Discord) |
| Thumbnails para os eventos ("essencial") | ❔ | Não é do bot |
| Acessibilidade para quem não fala português | ✅ | O questionário funciona em PT e EN; os comandos estão em inglês |
| Leaderboard | ✅ | `!top` |
| Nome novo (sem "Gamer" nem "Tuga") | ✅ | Passou de GamerTuga a CozyAlley |
| Programa de moderador (inquérito Google) | ❔ | A checklist estava vazia |
| Moderadores 24/7 por turnos | ❔ | Arquivado |
| Discord Partner | ❔ | Arquivado |

---

## 6. Manual do servidor (textos para o Discord)

### Regras (cartão "rules")

1. Discord TOS
2. No NSFW
3. No raids
4. No alts
5. No spam
6. No off-topic
7. No shitpost
8. No self-promotion
9. No personal info
10. No drama
11. Extra notes

Comentários (jan 2021):
- atualizar a regra de self-promotion para incluir DMs;
- remover a regra do shitpost, por ser demasiado subjetiva?

"No alts" já não bate certo com o `!alt` (as contas secundárias passaram a ser permitidas se
estiverem ligadas).

O cartão **Rules2** (2022) só tem notas soltas: "L", "M of c", "Profile pic", "Status",
"Fancytext", "Shounens", "Ht csvt".

### FAQ

- **Porquê sem NSFW?** Para chegar a um público mais *family friendly*.
- **Como ser mod?** Ser responsável, ver o cargo como responsabilidade e não como privilégio, não
  se meter em dramas, ter boa reputação, ser compreensivo e ativo.
- **Como reportar?** Explicar o `!report`.
- **Como sugerir?** Explicar o `!suggest`.
- **Demasiadas notificações?** Explicar o que desativar.
- **CozyAlley Plus** (sem texto).

### Estado dos textos (cartão "Estrutura")

| Canal | Estado no Trello |
|---|---|
| rules | ✅ |
| rank-system | ✅ |
| xp-system | ⬜ (já existem textos novos nos commits recentes) |
| commands | ⬜ |
| faq | ⬜ |

---

## 7. Estrutura do servidor (cartão "Estrutura")

- **server-info:** announcements, good-news, bad-news
- **manual:** rules, xp-system, rank-system, commands, faq
- **chats:** main-chat, bots-chat, ask-call-chat
- **others-chats:** funny, games, anime-and-japan, movies-and-series, music, technology,
  sports-and-esports, politics-and-philosophy
- **calls:** "enter to create a call" + chamada e chat de cada pessoa
- **mods-area:** mods-chat, mods-spam, reports-and-suggests
- **server-log:** chat-log, call-log, invites-log, bot-log
- **archive**, **Welcome** (vazios)

Hoje há canais que não estavam aqui: promotion, money, cars e interesting-stuff (`config.js`).

No tempo do GamerTuga havia vários bots separados: GamerTuga Bot, três MusicBots e um RadioBot
24/7. Hoje a música está toda neste bot. A rádio não existe.

---

## 8. Dinheiro / CozyAlley Plus

### Ideias gerais (lista "Money", 2020)

- Áreas privadas só para apoiantes do Patreon
- Doações (ideia: 1 € = 10 000 XP)
- Cobrar para divulgar outros servidores
- Produtos de afiliado
- Competições pagas (PayPal)
- Poder mudar o nickname
- Poder usar emojis externos

### Patreon (2021)

| Escalão | XP no `!daily` | Desconto em merch | Chat VIP | Mudar nome | Emojis externos |
|---|---|---|---|---|---|
| Free | 100 | — | — | — | — |
| Booster | 500 | 5 % | — | — | — |
| 2 € | 1 000 | 10 % | ✔ | ✔ | — |
| 4 € | 2 000 | 10 % | ✔ | ✔ | ✔ |
| 6 € | 3 000 | 20 % | ✔ | ✔ | ✔ |
| 8 € | 4 000 | 40 % | ✔ | ✔ | ✔ |
| 10 € | 5 000 | 50 % | ✔ | ✔ | ✔ |

### CozyAlley Plus (2023, à la carte)

| Área | Extra | Preço |
|---|---|---|
| Discord | Emojis externos | 1,99 |
| Discord | Multiplicador de XP x2 | 1,99 |
| Discord | Multiplicador de XP x5 | 3,99 |
| Discord | 5 coins no daily | 1,99 |
| Discord | 10 coins no daily | 3,99 |
| Discord | Soundboard | 3,99 |
| Minecraft | WorldEdit (c) | 3,99 |
| Minecraft | Speed (c, l) | 1,99 |
| Minecraft | TP (c, l) | 1,99 |
| Minecraft | Weather (c, s, l, sb) | 1,99 |
| Minecraft | Time set (c, s, l, sb) | 1,99 |
| Minecraft | Fly (l) | 3,99 |
| Minecraft | Map ghost (c, s, l, sb) | 3,99 |
| Media | Acesso | 1,99 |
| Media | Pedidos | 3,99 |
| IA | Stable Diffusion | 3,99 |
| IA | Chat | 1,99 |
| Outros | n8n | 3,99 |
| Outros | FreshRSS | 1,99 |
| Outros | Vaultwarden | 1,99 |

As letras do Minecraft devem ser os modos/servidores (c = creative, s = survival, l = lobby?,
sb = skyblock?). Não está explicado no Trello.

Nada disto existe no bot: o campo `plus` foi removido do `user-schema`. As "coins" também não existem.

**Decidido em dez. 2026:** quem tem o cargo Plus (`roles.plus` no `config.js`) ou faz boost ao
servidor com Nitro recebe **x2 em todo o XP** e **x5 no `!daily`**. O resto (Patreon, coins,
escalões) não volta.

---

## 9. Divulgação (2021)

- **Direta:** juntar três servidores de amigos e convidar uma comunidade (os nomes estão no Trello)
- **Externa:** fóruns do osu! e do MyAnimeList
- **Programa de afiliado:** ✅ existe (§1)

---

## Pontos decididos (dez. 2026)

1. **Requisitos "recentes" dos ranks:** ficam como estão por agora; rever mais tarde.
2. **Multiplicador de grupo:** ficam os valores atuais (pico nas 5 pessoas).
3. **Afiliado só a partir de Silver?** Não, continua para todos.
4. **Multiplicadores:** aniversário x5 no XP e no `!daily` (feito); o de cargo não se faz.
5. **Regra "No alts"** vs. `!alt`: deixar como está.
6. **Rádio, skip instantâneo e TTS como benefícios de rank:** não se fazem.
7. **CozyAlley Plus:** Plus e Nitro Boosters recebem x2 no XP e x5 no `!daily` (feito).
   Patreon e coins não voltam.

Como se juntam: o x5 de membro novo e o de aniversário não somam (conta o maior); o x2 de apoiante
multiplica por cima. No `!daily`, aniversário e apoiante multiplicam (x25 no dia de anos de um
apoiante). O bónus de aniversário só conta a partir de 10/12/2026; o de apoiante fica guardado em
cada evento, porque depende do cargo nesse momento.
