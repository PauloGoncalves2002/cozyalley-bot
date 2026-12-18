# Histórico de versões

O CozyAlley Bot segue [versões semânticas](https://semver.org/lang/pt-BR/). Como lançar uma versão está
em [`AGENTS.md`](AGENTS.md#versões).

## Por lançar

## 2.1.0 — 2026-12-18

- **Versões a sério.** A versão passa a ser a do `package.json` (antes era `2.0.<número de commits>`) e
  sobe em cada PR. O `!version` e o arranque dizem se já há uma versão mais recente lançada no GitHub, em
  vez de contarem commits atrás do `main`.
- **Lançamento automático no merge.** Quando chega a `main` uma versão nova do `package.json`, a CI publica
  a imagem `:latest` (que o Watchtower segue), cria a etiqueta `vX.Y.Z` e a release no GitHub com as notas
  deste ficheiro. Cada push para `main` publica também `:edge`, para testar.
- A CI passa a correr também em cada PR, antes do merge, e falha se um PR mudar o bot sem subir a versão (documentação, CI e testes não
  precisam).
- Instruções para agentes em `AGENTS.md`: branches, commits, PRs e versões.
