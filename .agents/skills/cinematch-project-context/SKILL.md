---
name: cinematch-project-context
description: >-
  Contexto técnico permanente do monorepo CineMatch (stack, módulos, banco,
  autenticação, integrações, regras de negócio, tokens visuais e comandos).
  Leia antes de investigar o código para economizar tokens e leituras repetidas.
---

# Contexto Técnico Permanente — CineMatch

## 1. Estrutura do Monorepo (`npm workspaces`, Node `>=22`)
- `apps/frontend` (`@cinematch/frontend`) — App web Next.js + React.
- `apps/backend` (`@cinematch/backend`) — API REST + WebSocket NestJS.
- `packages/shared` (`@cinematch/shared`) — Constantes, tipos e helpers compartilhados (ex.: `BR_AGE_SCALE`, `MAX_RATING_BUCKETS`, `classifyRatingBucket`, `RATE_LIMIT_POLICIES`).
- `packages/database` (`@cinematch/database`) — Schema e migrations Prisma (`prisma/schema.prisma`).
- `api/index.js` — Entrypoint serverless da Vercel (CommonJS) que delega para `apps/backend/dist/serverless`.
- `tsconfig.json` (raiz, sem BOM) — Configuração TypeScript raiz; as compilações reais ocorrem em `apps/*` e `packages/*`.

## 2. Stack e Versões Verificadas
- **Linguagem:** TypeScript `5.9.3` (strict).
- **Frontend:** Next.js `16.4.6` (Turbopack), React `19.3.1`, Tailwind CSS `4.3.5` (`@tailwindcss/postcss`), `lucide-react` `1.82.0`, `socket.io-client` `^4.8.4`.
- **Testes Frontend:** Vitest `5.1.2` + `@testing-library/react` `16.3.3` + `happy-dom` `21.0.4`, Playwright `1.65.1`.
- **Backend:** NestJS `11.2.12`, Zod `4.6.7`, `ioredis` `^6.1.0` (com fallback em memória), `helmet` `8.3.0`, `@nestjs/throttler` `6.8.0`, `resend` `^6.41.0`, `sharp` `^0.35.6`, `pdfkit` `^0.21.0`.
- **Testes Backend:** Jest `30.5.2` + `ts-jest` `29.4.15` + Supertest `7.3.2`.
- **Banco e ORM:** PostgreSQL no **Neon** (sa-east-1) via **Prisma `6.19.3`** (`DATABASE_URL` / `DIRECT_URL`).
- **Autenticação:** **Clerk** (`@clerk/nextjs` `^7.10.11`, `@clerk/backend` `^3.34.0`), `JwtAuthGuard` e `OptionalJwtAuthGuard` com verificação RS256 (`ClerkTokenVerifierService`) e provisionamento/sync de usuário.
- **Deploy:** Vercel (`vercel.json`, região `gru1`, `buildCommand: npm run build:vercel`, proxy `/api/v1/*` → `/api/index`).

## 3. Módulos Backend (`apps/backend/src/modules/`)
17 módulos ativos:
`auth`, `catalog`, `collections`, `coop`, `discovery`, `library`, `mail`, `notifications`, `ratings`, `recommendations`, `search`, `series`, `settings`, `stats`, `timeline`, `trakt`, `trends-calendar`.

## 4. Rotas Frontend (`apps/frontend/src/app/`)
`/` (Home), `/descoberta`, `/biblioteca`, `/watchlist`, `/historico`, `/series`, `/busca`, `/tendencias`, `/calendario`, `/recomendacoes`, `/colecoes`, `/colecoes/[id]`, `/compartilhar/colecao/[token]`, `/conteudo/[id]`, `/coop`, `/coop/[code]`, `/sorteio`, `/estatisticas`, `/perfil`, `/perfil/gosto`, `/configuracoes`, `/notificacoes`, `/onboarding`, `/login`, `/cadastro`, `/esqueci-senha`, `/redefinir-senha`, `/sso-callback`, `/verificar-conta`, `/privacidade`, `/termos`, plus route `/api/tmdb-image`.

## 5. Integrações Externas
- **TMDB:** metadados, pôsteres, traduções pt-BR, elenco e certificação indicativa.
- **Trakt:** tendências, sincronização e histórico.
- **Watchmode:** disponibilidade em streamings (BR) e reposição por fonte.
- **MDBList + Cinemeta:** avaliações agregadas (IMDb, Rotten Tomatoes, Metacritic, Letterboxd, etc.) com cache em `ExternalRatingCache` no Postgres.
- **Resend:** e-mails transacionais e alertas de lançamento.

## 6. Regras de Negócio Críticas e Padrões
- **Escala de avaliação:** 1 a 6 baldes de pipoca (`MAX_RATING_BUCKETS = 6`); 1–3 = Não gostei (`liked: false`), 4–6 = Gostei (`liked: true`).
- **N5 / RF034 / RF106 (Descoberta):** títulos marcados como assistidos ou watchlist são excluídos do baralho; títulos explicitamente desmarcados de Assistidos (`isWatched: false`) voltam a ficar elegíveis mesmo mantendo nota/sessão. Em `/descoberta`, clique no pôster abre `/conteudo/[id]` e swipe pode ser ligado/desligado via toggle persistido em `localStorage`.
- **N7 / S3 (Classificação indicativa BR):** filtro conservador (`effectiveBrAge <= limite` e oculta `NULL` quando ativo).
- **Reality / Variedades:** filtrados na origem (`EXCLUDED_REALITY_VARIETY_WHERE`).
- **Identidade visual (Figma):** usar tokens CSS (`--bg`, `--bg-elevated`, `--bg-muted`, `--border`, `--text`, `--text-muted`, `--primary`, `--gold`, `--star`, `--danger-text`), garantindo paridade em **Dark, Light e OLED** e responsividade Mobile/Desktop.
- **Idioma da UI e mensagens:** Português do Brasil (`pt-BR`).

## 7. Comandos Úteis (Windows PowerShell)
- **Build completo:** `npm run build` (gera Prisma client, compila `shared`, `database`, `backend` e `frontend`).
- **Backend Jest (unitário):** `cd apps/backend; npx jest` (ou arquivo específico `npx jest src/modules/<mod>/<file>.spec.ts`).
- **Frontend Vitest:** `cd apps/frontend; npx vitest run --maxWorkers=4 --testTimeout=15000` (ou arquivo específico antes de `--maxWorkers=4`).
- **Banco:** `npm run db:validate` · `npm run db:generate` (nunca resetar banco de produção).

## 8. Política de Atualização deste Contexto
Atualize este arquivo somente quando houver alteração duradoura de arquitetura, versão de dependência principal, novo módulo ou nova regra de negócio global.
