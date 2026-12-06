---
name: architecture-review
description: >-
  Workflow do Modo CONSULTORIA para revisar decisões arquiteturais, schema
  Prisma, contratos de API e integrações no CineMatch.
---

# Workflow: Architecture Review

**Regra estrita:** NÃO altere código neste workflow (salvo solicitação expressa).

1. Leia `cinematch-project-context` e apenas os arquivos/contratos diretamente ligados à decisão.
2. Avalie acoplamento, impacto em migrations Neon/Prisma, limites serverless Vercel (`api/index.ts`), segurança e custo de manutenção.
3. Compare no máximo 2–3 alternativas objetivas (prós, contras e riscos).
4. Recomende a opção mais simples e compatível com a arquitetura existente em formato curto.
