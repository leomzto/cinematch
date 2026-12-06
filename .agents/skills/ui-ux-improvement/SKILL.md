---
name: ui-ux-improvement
description: >-
  Workflow para ajustes de interface, usabilidade, tokens Figma (Dark/Light/OLED)
  e responsividade Mobile/PC no frontend do CineMatch.
---

# Workflow: UI/UX Improvement

1. Consulte `cinematch-project-context` e leia somente o componente/página alvo e seus estilos/tokens (`--bg`, `--bg-elevated`, `--bg-muted`, `--border`, `--text`, `--primary`, `--gold`).
2. Verifique estados de carregamento, erro, vazio, acessibilidade (`aria-*`, foco, teclado) e toque vs clique desktop.
3. Implemente mudanças visuais com classes Tailwind + variáveis CSS existentes, mantendo paridade Dark/Light/OLED e textos em `pt-BR`.
4. Atualize/execute o teste Vitest da página ou componente afetado (`--maxWorkers=4 --testTimeout=15000`).
