---
name: performance-audit
description: >-
  Workflow para investigar e otimizar latência de API, queries Prisma, cache
  Redis, cold start serverless e rendering React/Next.js no CineMatch.
---

# Workflow: Performance Audit

1. Identifique o fluxo/endpoint lento e leia apenas o caminho crítico (handler -> service -> Prisma/external APIs -> frontend `api.ts`).
2. Procure gargalos reais: queries sequenciais paralelizáveis (`Promise.all`), excesso de `include`, ausência de cache/cooldown, requests duplicadas no client ou bundles pesados.
3. Em `CONSULTORIA:`, liste gargalos por impacto e correção sugerida; em `EXECUTAR:`, aplique melhorias pontuais e valide com testes existentes e build.
