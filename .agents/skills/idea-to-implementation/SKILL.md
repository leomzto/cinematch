---
name: idea-to-implementation
description: >-
  Workflow ponta a ponta (Modo EXECUTAR) para transformar uma ideia em
  funcionalidade implementada no CineMatch com consumo mínimo de tokens.
---

# Workflow: Idea to Implementation

1. Consulte `.agents/skills/cinematch-project-context/SKILL.md` para localizar módulos e regras sem varrer o repo.
2. Mapeie somente os arquivos impactados (`shared` / `database` / `backend` / `frontend`) com busca direcionada.
3. Defina a abordagem mais simples compatível com contratos Zod, Prisma e tokens CSS do CineMatch.
4. Implemente de forma incremental (do schema/DTO ao backend e frontend), sem alterar módulos não relacionados.
5. Valide uma única vez ao final usando os testes direcionados (`jest` / `vitest`) e `npm run build` se houver mudança de tipos/rotas.
6. Corrija eventuais falhas e entregue resumo curto com caminhos clicáveis.
