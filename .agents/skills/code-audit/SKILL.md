---
name: code-audit
description: >-
  Auditoria técnica estritamente somente leitura (Arquitetura, Performance e
  Segurança) no Claquet e Claquet TV+. Quando usar: em pedidos de revisão,
  diagnóstico arquitetural, caça a gargalos ou checklist de segurança (Modo
  CONSULTORIA). Quando NÃO usar: quando o usuário pedir para implementar ou
  corrigir código (use feature-workflow ou bug-investigation).
---

# Workflow: Code Audit (Somente Leitura)

**Regra estrita:** NÃO altere, crie ou remova arquivos durante este workflow (salvo mudança explícita de modo solicitada pelo usuário).

Consulte `.agents/skills/claquet-context/SKILL.md` e inspecione apenas os módulos, endpoints, queries ou componentes diretamente ligados ao escopo pedido.

## 1. Checklist de Arquitetura
- **Limites do monorepo:**
  - Contratos e constantes compartilhadas ficam em `packages/shared/` e `packages/tv-addon-*`.
  - Acesso ao banco fica restrito ao `backend/` via `@claquet/database`.
- **Prisma & Neon (`packages/database/prisma/schema.prisma`):**
  - Novas colunas/modelos preservam dados existentes (`@@map`/`@map` quando aplicável) e mantêm compatibilidade com `prisma/migrations/`.
  - Verifique se há risco de quebra em deploy automático (`scripts/migrate-deploy-safe.mjs`).
- **Vercel & Serverless:**
  - Confira `api/index.js` (`../backend/dist/serverless`), `vercel.json` (`outputDirectory: "web/.next"`, `includeFiles`) e `web/next.config.ts` (`transpilePackages`).
- **Paridade TV (`tv/core/`):**
  - Builds empacotados de Tizen, webOS e Android TV devem consumir o bundle local 1:1 de `web/src/app/tv/page.tsx` sem redirecionamento remoto.
- **Regras de negócio:**
  - Valide consistência da escala de 6 baldes de pipoca, N5/RF034/RF106, N7/S3 e `EXCLUDED_REALITY_VARIETY_WHERE` entre Web e TV.

## 2. Checklist de Performance
- **Backend & Prisma:**
  - Identifique queries sequenciais paralelizáveis (`Promise.all`).
  - Procure overfetching (`include` amplo no lugar de `select` enxuto) e padrões N+1 em `/series`, `/library`, `/catalog` e `/tv`.
- **Cache & Serverless:**
  - Confira uso de Redis (`ioredis` com fallback em memória) para chamadas externas (TMDB, Trakt, Watchmode, MDBList, streams Stremio).
  - Verifique cooldowns e impacto de dependências no cold start de `api/index.js`.
- **Frontend & TV:**
  - Procure re-renders desnecessários (falta de `memo`/`useCallback` em listas de `MediaCard`).
  - Verifique requests duplicadas em `web/src/lib/api.ts` e propriedades CSS pesadas (`backdrop-filter`, sombras e transições longas) no bundle de TV.

## 3. Checklist de Segurança
- **Autenticação & Guards:**
  - Endpoints privados usam `@UseGuards(JwtAuthGuard)` (`backend/src/common/jwt-auth.guard.ts`); endpoints híbridos usam `OptionalJwtAuthGuard`.
  - Valide assinatura HMAC e expiração de `X-Claquet-Tv-Token` (`backend/src/common/tv-token.util.ts`).
- **Isolamento por `userId`:**
  - Toda leitura/mutação privada deve filtrar por `@CurrentUser().id` (nunca confiar em `userId` vindo de `body`, `params` ou `query`).
- **Validação, Rate Limit e Webhooks:**
  - Entradas validadas com `ZodValidationPipe`, limites via `@Throttle` / `RATE_LIMIT_POLICIES`, CORS restrito em `backend/src/common/cors.util.ts` e verificação de assinatura Svix nos webhooks do Clerk.
- **Proteção de dados:**
  - Headers `Cache-Control: private, no-store` em dados privados e zero exposição de segredos, tokens ou PII em logs, respostas de erro ou DTOs.

## 4. Formato da Entrega
- Liste apenas achados verificados em código com:
  - **Arquivo + linha**
  - **Severidade / impacto** (Crítico, Alto, Médio, Baixo)
  - **Correção mínima recomendada**
- Ao final, destaque explicitamente:
  - Pontos conformes verificados
  - Riscos de regressão caso alguma mudança seja aplicada
- Não sugira reescritas amplas sem ganho técnico concreto.
