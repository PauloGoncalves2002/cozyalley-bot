# Checklist – coisas desativadas ou a melhorar

## Feito

- [x] **Rastreio de convites** – `features/xp/invites.js` guarda `invitedById` quando alguém
      entra (precisa da permissão **Gerir servidor**). Só conta para o AffiliateXp quem acabou o
      questionário e não é conta secundária.
- [x] **"Convidado por" no `!about`**.
- [x] **Contas secundárias (`accFrom`)** – comando `!alt <@secundária> <@principal | remove>`.
- [x] **Subida automática de rank** – tarefa diária em `features/xp/ranks.js`, requisitos
      em `rankRequirements` no `config.js`, `!rank` mostra o progresso.
- [x] **Boost "D-rank" (`lastDRank`)** – removido (nunca era definido).
- [x] **Linktr.ee** – comando `!linktree`.
- [x] **Canal "Interesting-stuff"** – ID adicionado ao `config.js` (as mensagens
      contavam como "Others"; o histórico antigo não é corrigido).
- [x] **Campo `plus`** – removido do `user-schema`.
- [x] **Comando de admin para ver XP** – `!xp [user]`.
- [x] **`!meme`** – removido (o Reddit bloqueava os pedidos).
- [x] **`!lyrics`** – passou a usar a API do LRCLIB (gratuita, sem chave) em vez
      do `genius-lyrics`, que era bloqueado.
- [x] **Validar `config.js` no arranque** – `lib/configCheck.js` avisa nos logs.
- [x] **Recuperar chamadas dinâmicas órfãs** – feito no arranque em `features/dynamic-calls.js`.
- [x] **Timers de XP de chamada após reinício** – feito no arranque em `features/xp/callXpAdd.js`.
- [x] **`getXp` recursivo** – com cache (partilhada na atualização diária) e proteção contra ciclos.
- [x] **Slash commands** – todos os comandos, via `lib/slashCommands.js`.
- [x] **Leaderboard** – `!top [total | chat | call]`, a partir dos snapshots diários.
- [x] **Testes básicos e lint** – `npm test` (utils, xp, ranks, convites, slash commands…) e
      `npm run lint` (ESLint), ambos no CI.
- [x] **Backups da BD** – automáticos (intervalo configurável), manuais, download/upload e
      restauro pelo painel ou `!backup` (`lib/backup.js`).

## Por fazer

- [ ] **Editar o perfil de um membro** (género, de onde é, data de nascimento, descrição,
      idioma…) – um comando (ex.: `!perfil editar <campo> <valor>`, com slash command) e uma
      página no painel web. Cada membro pode editar o seu; os mods podem editar o de qualquer um
      (`!perfil editar @membro <campo> <valor>`). Validar como no inquérito (M/F, datas) e
      registar nos logs quem mudou o quê.

## A vigiar

- [ ] **Música** – depende do yt-dlp/YouTube; vigiar os logs quando o YouTube muda.
- [ ] **Slash commands** – se os logs disserem que não há acesso para os registar, convidar
      o bot outra vez com o scope `applications.commands`.

## Verificar com acesso ao servidor/BD

- [x] Confirmar que todos os IDs em `config.js` ainda existem no Discord (todos OK).
- [ ] Ver na BD quantos utilizadores têm `invitedById: 'error'` (dados antigos)
      e limpar. (O `!about` e o `!xp` já mostram "unknown" para estes; um convite novo
      substitui o `'error'`. `!invitedby` sem argumentos diz quantos são e corrige-os um a um.)
- [ ] Ver `docker logs cozyalley-bot` à procura de erros recorrentes.
- [ ] Montar o volume `/data/backups` no container (ver UNRAID.md) e confirmar que o
      painel → Backups não mostra o aviso de "não está num volume".

## Ideias para outro dia

Ideias do dia que o dono quer fazer mais tarde. A revisão diária não as volta a sugerir como
novas, mas pode lembrá-las.

| Data | Ideia | Origem |
| --- | --- | --- |
| 2026-12-17 | Benefícios por rank – lista (editável no painel) do que cada rank desbloqueia, no `!rank`, no anúncio de subida e num `!ranks` | Trello [Lista de Beneficios](https://trello.com/c/chqitvzc/19-lista-de-beneficios) |

## Ideias rejeitadas ou ignoradas

Ideias do dia que o dono recusou ou a que não respondeu. A revisão diária não volta a
sugerir nada parecido.

| Data | Ideia | Estado | Motivo |
| --- | --- | --- | --- |
| 2026-12 | `!lfg` – procurar parceiros para jogar | Rejeitada | O servidor é demasiado pequeno |
| 2026-12-15 | `!lembrete` – lembretes pessoais por DM | Rejeitada | Redundante: os membros já têm muitas outras apps para isso |
