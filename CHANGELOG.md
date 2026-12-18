# Histórico de versões

O CozyAlley Bot segue [versões semânticas](https://semver.org/lang/pt-BR/). Como lançar uma versão está
em [`AGENTS.md`](AGENTS.md#versões-sobem-sempre).

## Por lançar

## 2.1.0 — 2026-12-18

- **Versões a sério.** A versão passa a ser a do `package.json` (antes era `2.0.<número de commits>`) e
  sobe em cada PR. O `!version` e o arranque dizem se já há uma versão mais recente lançada no GitHub, em
  vez de contarem commits atrás do `main`.
- **O bot só atualiza quando se lança uma versão.** A imagem `:latest`, que o Watchtower segue, passa a
  sair só das etiquetas `vX.Y.Z`. Cada push para `main` publica `:edge`, para testar.
- A CI passa a correr também em cada PR, antes do merge.
- Instruções para agentes em `AGENTS.md`: branches, commits, PRs e versões.
