# CineMatch — Arquitetura Inicial do Monorepositório

## 1. Visão geral

Monorepositório estruturado com **npm workspaces** (`npm 11.20.0`, Node.js `v26.13.1`):

- `apps/backend` (`@cinematch/backend`): API REST em **NestJS 11** (`11.2.12`) + TypeScript + Jest.
- `apps/frontend` (`@cinematch/frontend`): aplicação web em **Next.js 16** + React 19 + TypeScript + Tailwind CSS 4 + Vitest + Playwright.
- `packages/database` (`@cinematch/database`): schema Prisma v7 (`prisma/schema.prisma`), **Prisma 6.19.3** e rascunho de SQL manual pós-migration (`prisma/manual-sql/`).
- `packages/shared` (`@cinematch/shared`): tipos e constantes compartilhados (escala indicativa brasileira `BR_AGE_SCALE`, políticas de rate limiting `RATE_LIMIT_POLICIES`, contratos de erro/health).
- `docs/`: documentação arquitetural, plano de migração e cópias de referência da Revisão 7 (`plano_revisao7.md`, `matriz_rastreabilidade_v7.md`).

## 2. Versões e justificativas técnicas

- **Prisma `6.19.3` (fixado):** conforme decisão de projeto, sem atualização automática para versões major superiores.
- **TypeScript `5.9.3` (fixado):** embora o pacote `typescript` mais recente seja `7.0.2`, `ts-jest@29.4.15` declara peer dependency `typescript >=4.3 <7`. Fixar `5.9.3` garante compatibilidade integral em todo o monorepo (NestJS, ts-jest, Prisma e Next.js).
- **NestJS `11.2.12` + `@nestjs/config@4.0.4` (fixados):** NestJS `12.x` (`12.6.3`) passou a distribuir pacotes puramente ESM (`"type": "module"`), causando erro no Jest/ts-jest CommonJS ao carregar `@nestjs/common`. A série `11.2.12` mantém compatibilidade CommonJS nativa com `ts-jest`, `supertest`, `@cinematch/database` e `@cinematch/shared`.
- **npm workspaces:** escolhido por já vir integrado ao npm `11.20.0` sem ferramentas extras de orquestração no MVP.

## 3. Segurança e configuração base implementadas no backend

- **Validação de variáveis de ambiente (`src/config/env.schema.ts`):** esquema Zod executando no boot via `@nestjs/config`. Em `production`, rejeita `CORS_ORIGIN=*`, placeholders (`change-me...`) ou segredos JWT com menos de 32 caracteres.
- **Segredos fora do código e Git:** `.env` ignorado no `.gitignore`; chaves externas (`TMDB_API_KEY`, `OMDB_API_KEY`, `FCM_*`, `MINIO_*`) mantidas somente em variáveis de ambiente do backend.
- **CORS e cabeçalhos HTTP:** `helmet()` + `enableCors({ origin, credentials: true })` com prefixo global `/api/v1`.
- **Rate limiting (`@nestjs/throttler`):** configurado globalmente com os limites iniciais da decisão **D5** (`default` 120 req/min, além das políticas declaradas para `search` 60 req/min, `swipe` 120 req/min e `login` 10 tentativas/15 min).
- **Tratamento global de erros (`AllExceptionsFilter`):** padroniza payloads JSON (`ApiErrorResponse`) e oculta stack traces/mensagens internas em erros `5xx` de produção.
- **Logs estruturados (`nestjs-pino` + `pino`):** logs JSON com redação automática de `authorization`, `cookie`, `password`, `token` e `refreshToken` (`RNF044`).

## 4. Divergências identificadas em relação à documentação anterior

Sem alterar `DOCUMENTACAO_CINEMATCH.md`, registram-se as divergências entre a especificação original e as decisões desta etapa:

1. **Framework frontend:** esta etapa definiu **Next.js + TypeScript**, divergindo da sugestão preliminar **React + Vite** em `DOCUMENTACAO_CINEMATCH.md` (§7.1) e nas revisões anteriores.
2. **Autenticação:** adotado **JWT próprio no NestJS** (decisão T2/N1), divergindo da sugestão preliminar de **Supabase Auth** em `DOCUMENTACAO_CINEMATCH.md` (§7.4).
3. **Runner de testes no backend:** adotado **Jest** no NestJS e **Vitest + Playwright** no frontend (decisão T10), detalhando §7.6 da documentação original.
4. **Refinamentos funcionais aprovados na Revisão 7 (`N2`, `N4`, `N5`):** detalhados em [docs/referencia/plano_revisao7.md](referencia/plano_revisao7.md) para `RF037` (nota principal independente com fallback), `RF082`/`RF091` (séries reabertas permanecem em Assistidos) e `RF034` (remoção preserva sessões e avaliação principal).
