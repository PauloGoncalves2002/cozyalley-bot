# CozyAlley Bot — regras para agentes

Regras para qualquer agente (Claude, Codex e outros). Não há `CLAUDE.md`: o Claude Code lê este ficheiro.

## Comandos

- Node.js 22 (é o que a CI usa).
- Instalar: `npm ci`
- Correr: `npm start` (precisa de `TOKEN` e `MONGO_URI`; ver `README.md`).
- Antes de abrir um PR: `npm run check`, `npm run lint` e `npm test`. A CI corre os três em cada PR.

## Git: branches, commits e PRs

- `main` é o único branch permanente e tem de estar sempre pronto a lançar. Nunca fazer push direto
  para `main`: tudo entra por PR.
- Um branch por assunto, criado a partir do `main` mais recente, com o nome `tipo/descricao-curta`
  (ex.: `feat/perfil-web`, `fix/reconnect`). Se a ferramenta impuser um prefixo (o Claude Code cria
  `claude/...`), fica `claude/tipo-descricao-curta`.
- Commits e título do PR no formato [Conventional Commits](https://www.conventionalcommits.org/):
  `tipo: descrição`. Tipos: `feat` (novidade), `fix` (correção), `docs`, `refactor`, `test`,
  `chore` (dependências, CI, arrumações). Ex.: `feat: slash commands give XP`.
- Alteração que parte compatibilidade (variável de ambiente nova obrigatória, dados antigos que deixam de
  servir, comando removido): `feat!:` ou `fix!:`, e explicar no PR o que é preciso fazer.
- Merge com **squash**: o título do PR passa a ser o commit em `main`, por isso tem de seguir o formato
  acima. O branch apaga-se depois do merge.
- Na descrição do PR: o que mudou, que ficheiros, o que foi e não foi testado.

## Versões: sobem sempre

O bot segue [versões semânticas](https://semver.org/lang/pt-BR/) (`MAIOR.MENOR.CORREÇÃO`). A versão é a do
`package.json` e aparece no `!version`, no arranque e no painel web.

Cada PR que vai para `main` sobe a versão:

1. No branch, sobe a versão em `package.json` e `package-lock.json` (`npm version minor --no-git-tag-version`
   ou `patch`): novidades sobem o número do meio (2.1.0 → 2.2.0), só correções sobem o último
   (2.1.0 → 2.1.1), e alterações que partem compatibilidade sobem o primeiro (2.1.0 → 3.0.0).
2. No `CHANGELOG.md`, passa as notas de `## Por lançar` para uma secção nova `## X.Y.Z — AAAA-MM-DD`, logo
   abaixo. O título `## Por lançar` fica, vazio.
3. Se o `main` avançar entretanto (outro PR com a mesma versão), atualiza o branch e volta a subir a versão.
4. A etiqueta `vX.Y.Z` cria-se só depois do merge, no commit de `main`:
   `git tag -a vX.Y.Z -m "Versão X.Y.Z"` e depois `git push --follow-tags`.

### O que a etiqueta faz

- **PR**: só corre os testes.
- **Push para `main`**: publica a imagem `:edge` (para testar). O bot no Unraid **não** a usa.
- **Etiqueta `vX.Y.Z`**: publica `:latest`, `:X.Y.Z` e `:X.Y`, e cria a release no GitHub com as notas do
  `CHANGELOG.md`. O Watchtower no Unraid segue `:latest`, por isso é a etiqueta que atualiza o bot.
  Nunca criar a etiqueta num branch. A CI recusa uma etiqueta que não bata com o `package.json`.

## Língua

O código, os comentários e as mensagens de commit estão em inglês. A documentação (`README.md`,
`UNRAID.md`, `CHANGELOG.md`, este ficheiro) está em português de Portugal.
