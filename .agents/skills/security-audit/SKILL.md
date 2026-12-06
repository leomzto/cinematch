---
name: security-audit
description: >-
  Workflow para auditoria de autenticação Clerk, guards, isolamento por userId,
  validação Zod, webhooks Svix e proteção de dados no CineMatch.
---

# Workflow: Security Audit

1. Consulte `cinematch-project-context` e inspecione apenas os endpoints, guards (`JwtAuthGuard`, `OptionalJwtAuthGuard`), DTOs Zod e middlewares do escopo.
2. Verifique: autorização por `userId`, prevenção de vazamento de PII/segredos, headers `Cache-Control: private, no-store` em dados privados, rate limits (`@Throttle`) e assinatura de webhooks (Svix).
3. Relate apenas vulnerabilidades reais com severidade e correção mínima; não reescreva módulos inteiros sem necessidade.
