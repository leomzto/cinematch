---
name: bug-investigation
description: >-
  Workflow econômico para diagnosticar causa raiz e corrigir bugs no CineMatch
  (Modo EXECUTAR ou CONSULTORIA se o usuário pedir apenas diagnóstico).
---

# Workflow: Bug Investigation

1. Reproduza mentalmente ou via log/teste o sintoma exato informado pelo usuário.
2. Consulte `cinematch-project-context` e busque diretamente o símbolo/rota onde o erro ocorre.
3. Leia somente os trechos suspeitos (controller, service, chamada em `api.ts`, estado/efeito React ou config Vercel/Prisma).
4. Confirme a causa raiz antes de editar (ex.: race condition, cache, guard, BOM, regra de exclusão).
5. Se em `CONSULTORIA:`, explique causa raiz e correção sem editar; se em `EXECUTAR:`, aplique correção mínima, crie teste de regressão e valide os testes do escopo.
