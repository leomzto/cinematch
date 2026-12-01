# CineMatch

Plataforma completa de descoberta, avaliação, acompanhamento e organização de filmes e séries, construída com **NestJS 11**, **Next.js 16 + React 19 + Tailwind CSS 4**, **Prisma 6**, **PostgreSQL 16** e **Socket.IO**.

---

## Arquitetura do Monorepositório

- `apps/backend` (`@cinematch/backend`): API REST (`/api/v1`) e gateway WebSocket (`/coop`) em NestJS 11 + TypeScript, validação Zod, logs estruturados com Pino, CORS restrito, Helmet e rate limiting (`@nestjs/throttler`).
  - **13 módulos funcionais:** `auth`, `settings`, `catalog`, `discovery`, `library`, `search`, `series`, `timeline`, `collections`, `recommendations`, `stats`, `coop`, `notifications` + endpoint `/api/v1/health`.
- `apps/frontend` (`@cinematch/frontend`): aplicação web em Next.js 16 (App Router) + Tailwind CSS 4 com 26 rotas (fluxos autenticados + links públicos compartilháveis de coleções e retrospectivas).
- `packages/database` (`@cinematch/database`): schema Prisma v7 (`prisma/schema.prisma`), migration inicial consolidada (`prisma/migrations/20261129200845_init/migration.sql` com Trigger B1, 19 CHECKs, 9 índices manuais GIN/parciais e 4 arrays `NOT NULL`), guardrail lexical de migrations (`tests/pg/migration-guardrail.ts`) e suíte de validação PostgreSQL real (`tests/pg/`).
- `packages/shared` (`@cinematch/shared`): tipos DTO, normalização de classificação indicativa BR (`N7/S3`), cálculo N2 de notas efetivas e utilitários compartilhados (`escapeCsvField`, constantes de rate limit).
- `docs/`: [acompanhamento de desenvolvimento](docs/ACOMPANHAMENTO_DESENVOLVIMENTO.md), [matriz de rastreabilidade final](docs/MATRIZ_RASTREABILIDADE_FINAL.md), planos de migração e documentos de referência da Revisão 7.

---

## Pré-requisitos

- **Node.js** `>= 22` e **npm** `>= 10`
- **PostgreSQL 16** (ou `15+` com extensões `pg_trgm` e `unaccent`)
  - Em desenvolvimento local sem Docker, o projeto inclui PostgreSQL 16.16 embarcado via `npm run db:local`.
- **Redis 7+** (opcional em dev; quando indisponível, o backend utiliza fallback seguro em memória).

---

## Configuração Inicial

1. Instale as dependências:
   ```bash
   npm install
   ```

2. Configure o arquivo `.env` na raiz a partir de `.env.example` (nunca versione `.env` nem exponha chaves reais):
   ```bash
   cp .env.example .env
   ```
   Preencha localmente `DATABASE_URL`, segredos JWT fortes e suas chaves de backend (`TMDB_API_KEY`, `OMDB_API_KEY`) quando desejar sincronização ao vivo.

3. Inicie o PostgreSQL local (via serviço embarcado ou Docker):
   ```bash
   # Opção A: PostgreSQL 16.16 embarcado local (sem Docker)
   npm run db:local

   # Opção B: Containers PostgreSQL + Redis
   docker compose up -d
   ```

4. Aplique as migrations e gere o Prisma Client:
   ```bash
   npx prisma migrate deploy --schema packages/database/prisma/schema.prisma
   npm run db:generate
   ```

5. Compile todos os pacotes e aplicações:
   ```bash
   npm run build
   ```

---

## Execução em Desenvolvimento e Produção

- **Backend (NestJS, porta padrão `3001`):**
  ```bash
  npm run dev:backend
  ```
  Health check: `GET http://localhost:3001/api/v1/health`

- **Frontend (Next.js, porta padrão `3000`):**
  ```bash
  npm run dev:frontend
  ```

- **Produção (após `npm run build`):**
  ```bash
  npm run start --workspace=@cinematch/backend
  npm run start --workspace=@cinematch/frontend
  ```

---

## Suítes de Testes e Verificação

- **Typecheck e build completo do monorepo:**
  ```bash
  npm run build
  npm run typecheck --workspace=@cinematch/frontend
  npm run typecheck:tests --workspace=@cinematch/database
  ```

- **Testes unitários do guardrail de migrations (offline):**
  ```bash
  npm run test:unit --workspace=@cinematch/database
  ```

- **Suíte PostgreSQL 16 real (catálogo, Trigger B1, UUID v7, concorrência Coop e detecção de drift):**
  ```bash
  RUN_PG_TESTS=true npm run test:pg --workspace=@cinematch/database
  ```

- **Testes unitários e E2E completos (Shared + Backend NestJS + PostgreSQL 16 + Frontend Vitest):**
  ```bash
  npm test
  ```

- **Suíte E2E ponta a ponta no navegador (Playwright Chromium contra Backend + Frontend + PG 16):**
  ```bash
  npx --workspace=@cinematch/frontend playwright test --workers=1 --reporter=list
  ```
  *(Requer backend ouvindo em `http://localhost:3001` e frontend em `http://localhost:3000`, com PostgreSQL ativo.)*

---

## Política de Migrations

Todas as alterações de schema devem preservar as invariantes definidas na Revisão 7:

```bash
npx prisma migrate dev --create-only --schema packages/database/prisma/schema.prisma
npx prisma migrate deploy --schema packages/database/prisma/schema.prisma
npm run db:generate
npm run db:diff
```

Nenhuma migration pode remover os índices manuais, arrays `NOT NULL`, `CHECK` constraints ou a trigger `Content_reset_collection_poster_cover_trg` (Alternativa B1) sem autorização explícita validada por `migration-guardrail.ts`.
