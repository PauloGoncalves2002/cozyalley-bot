# CozyAlley Bot — regras para agentes

Regras para qualquer agente (Claude, Codex e outros). Não há `CLAUDE.md`: o Claude Code lê este ficheiro.

## Comandos

- Node.js 22 (é o que a CI usa).
- Instalar: `npm ci`
- Correr: `npm start` (precisa de `TOKEN` e `MONGO_URI`; ver `README.md`). Para experimentar usa `BOT_MODE=dev`: o modo
  por omissão (`main`) é o bot a sério, que cria canais e muda cargos no servidor.
- Verificar: `npm run check`, `npm run lint` e `npm test`. Nenhum precisa do Discord nem da base de dados. Um só ficheiro de
  testes: `node --test test/xp.test.js`.

Antes de dar o trabalho por acabado, corre as três verificações.

## Git: branches, commits e PRs

- `main` é o único branch permanente e está sempre pronto a lançar. Tudo entra por PR, nunca por push direto.
- Um branch por assunto, a partir do `main` mais recente: `tipo/descricao-curta` (ex.: `feat/perfil-web`,
  `fix/reconnect`). Se a ferramenta impuser um prefixo, fica `claude/tipo-descricao-curta`.
- Commits e título do PR em [Conventional Commits](https://www.conventionalcommits.org/), em inglês:
  `feat`, `fix`, `docs`, `refactor`, `test`, `chore` (dependências, CI, arrumações). Ex.: `feat: slash commands give XP`.
- Se partir compatibilidade (variável de ambiente nova obrigatória, dados antigos que deixam de servir, comando removido):
  `feat!:` ou `fix!:`, e o PR explica o que é preciso fazer.
- Merge com **squash**: o título do PR passa a ser o commit em `main`. O branch apaga-se depois do merge.
- Descrição do PR: o que mudou, que ficheiros, que verificações correste e com que resultado, e o que ficou por testar.

## Versões

A versão é a do `package.json` e aparece no `!version`, no arranque e no painel web.

Cada PR que muda o bot sobe a versão. PRs que só mexem em documentação, CI ou testes (`*.md`, `docs/`,
`.github/`, `test/`) **não** sobem a versão nem criam release; as notas, se as houver, ficam em
`## Por lançar` até à próxima versão.

Para subir a versão:

1. No branch, sobe a versão em `package.json` e `package-lock.json` (`npm version minor --no-git-tag-version`
   ou `patch`): novidades sobem o número do meio (2.1.0 → 2.2.0), só correções sobem o último
   (2.1.0 → 2.1.1), e alterações que partem compatibilidade sobem o primeiro (2.1.0 → 3.0.0).
2. No `CHANGELOG.md`, passa as notas de `## Por lançar` para uma secção nova `## X.Y.Z — AAAA-MM-DD`, logo
   abaixo. O título `## Por lançar` fica, vazio.
3. Se o `main` avançar entretanto (outro PR com a mesma versão), atualiza o branch e volta a subir a versão.

**Não se criam etiquetas à mão.** O lançamento é automático no merge (`.github/workflows/docker.yml`):

- **PR**: corre os testes e falha se mudar o bot sem subir a versão do `package.json`.
- **Merge para `main`**: publica sempre a imagem `:edge`. Se a versão do `package.json` ainda não tem etiqueta,
  publica também `:latest`, `:X.Y.Z` e `:X.Y`, e cria a etiqueta `vX.Y.Z` e a release no GitHub com as notas
  do `CHANGELOG.md`. O Watchtower no Unraid segue `:latest`, por isso o bot atualiza-se sozinho alguns
  minutos depois do merge.

## A ter em conta

- O repositório é público: tokens, chaves e dados de membros não entram no código, nos testes nem nas capturas.
- O que se guarda no painel web fica na base de dados e sobrepõe-se ao `config.js`. Mudar um valor por omissão no
  `config.js` não muda o bot se esse valor já foi guardado no painel; avisa no PR quando for o caso.
- As definições de cada comando guardam-se pelo nome do ficheiro. Ao mudar o nome a um ficheiro de `commands/`, acrescenta
  o par a `RENAMED` em `lib/commandSettings.js`, senão perdem-se.
- Mudar `lib/xpRules.js` recalcula também o XP antigo de toda a gente. Se a regra só deve valer daqui para a frente,
  precisa de uma data de início, como `BIRTHDAY_FROM`.

## Língua

O código, os comentários e as mensagens de commit estão em inglês. A documentação (`README.md`,
`UNRAID.md`, `CHANGELOG.md`, este ficheiro) está em português de Portugal.
