# Checklist – coisas desativadas ou a melhorar

## Desativado / nunca implementado

- [ ] **Rastreio de convites** – guardar quem convidou cada membro (`invitedById`).
      O `getInviter.js` antigo deixou de funcionar e foi apagado; sem isto o
      **AffiliateXp** (`lib/xp.js`) fica sempre a 0.
- [ ] **Mostrar "Convidado por" no `!about`** (depende do ponto anterior).
- [ ] **Contas secundárias (`accFrom`)** – não há comando para ligar uma conta
      secundária à principal; o **OtherAccountsXp** só funciona editando a BD.
- [x] **Subida automática de rank** – tarefa diária em `features/xp/ranks.js`, requisitos
      em `rankRequirements` no `config.js`, `!rank` mostra o progresso.
- [ ] **Boost "D-rank" (`lastDRank`)** – é lido em `applyBoosts` mas nunca é
      definido. Implementar ou remover.
- [ ] **Linktr.ee** – aparece no `!about` mas não há forma de o definir
      (pergunta no questionário ou comando `!linktree`).
- [x] **Canal "Interesting-stuff"** – ID adicionado ao `config.js` (as mensagens
      contavam como "Others"; o histórico antigo não é corrigido).
- [ ] **Campo `plus`** no `user-schema` – não é usado. Remover ou dar-lhe uso.
- [ ] **Comando de admin para ver XP** (o antigo `!xp` foi apagado).

## Pode falhar (serviços externos)

- [ ] **`!meme`** – o Reddit bloqueia (403) pedidos sem autenticação vindos de
      servidores. Usar OAuth do Reddit ou outra fonte de memes.
- [x] **`!lyrics`** – passou a usar a API do LRCLIB (gratuita, sem chave) em vez
      do `genius-lyrics`, que era bloqueado.
- [ ] **Música** – depende do yt-dlp/YouTube; vigiar os logs quando o YouTube muda.

## Melhorias

- [ ] **Validar `config.js` no arranque** – avisar nos logs se algum canal,
      cargo ou categoria já não existe (hoje falha em silêncio).
- [ ] **Recuperar chamadas dinâmicas órfãs** – se o bot estiver offline quando
      a última pessoa sai, o canal, o chat e o cargo ficam para trás.
- [ ] **Timers de XP de chamada após reinício** – quem já estava em chamada
      quando o bot arranca não começa a ganhar XP até alguém entrar/sair.
- [ ] **`getXp` recursivo** – o cálculo de AffiliateXp/OtherAccountsXp faz
      várias consultas por utilizador; pode ficar lento e não tem proteção
      contra ciclos (A convidou B, B convidou A).
- [ ] **Slash commands** (`/play`, `/about`…) em vez de só prefixo `!`.
- [ ] **Leaderboard** (`!top`) com o XP total.
- [ ] **Testes básicos** – já há `npm test` (ranks) e `npm run check` no CI; faltam `lib/utils.js`, `lib/xp.js` e lint.

## Verificar com acesso ao servidor/BD

- [x] Confirmar que todos os IDs em `config.js` ainda existem no Discord (todos OK).
- [ ] Ver na BD quantos utilizadores têm `invitedById: 'error'` (dados antigos)
      e limpar.
- [ ] Ver `docker logs cozyalley-bot` à procura de erros recorrentes.
