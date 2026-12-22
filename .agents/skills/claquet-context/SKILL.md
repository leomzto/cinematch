---
name: claquet-context
description: >-
  Contexto técnico permanente do monorepo Claquet / Claquet TV+ (estrutura real,
  pacotes @claquet/*, Neon/Prisma, Clerk, integrações, regras de negócio e
  comandos). Quando usar: antes de investigar código no repositório para
  economizar tokens. Quando NÃO usar: para tarefas puramente conceituais sem
  leitura de código.
---

# Contexto Técnico Permanente — Claquet & Claquet TV+

## 1. Estrutura Real do Monorepo (`claquet-monorepo`, Node `>=22`, npm `>=10`)
- `web/` (`@claquet/web`):
  - Next.js `16.4.6` (Turbopack), React `19.3.1`, Tailwind CSS `4`, `lucide-react`, `socket.io-client`.
  - Contém o Claquet Web e a interface `/tv` (Claquet TV+).
- `backend/` (`@claquet/backend`):
  - API REST + WebSocket NestJS `11.2.12`, Zod, `ioredis` (fallback em memória), `helmet`, `@nestjs/throttler`, `resend`, `sharp`, `pdfkit`.
- `api/index.js`:
  - Entrypoint serverless da Vercel (CommonJS); delega para `../backend/dist/serverless`.
- `packages/database/` (`@claquet/database`):
  - Schema e migrations Prisma `6.19.3` (`prisma/schema.prisma`, Neon PostgreSQL).
- `packages/shared/` (`@claquet/shared`):
  - Constantes, DTOs e helpers (`BR_AGE_SCALE`, `MAX_RATING_BUCKETS`, `classifyRatingBucket`, `RATE_LIMIT_POLICIES`).
- `packages/tv-addon-{types,utils,sdk,testing}/` (`@claquet/tv-addon-*`):
  - Contratos, normalização, SDK e fixtures de teste para add-ons Stremio do Claquet TV+.
- `tv/core/`, `tv/tizen/`, `tv/webos/`, `tv/androidtv/`:
  - `tv/core/` (`tv/core/vite.config.ts`) compila `web/src/app/tv/page.tsx` em bundle estático 1:1 (`npm run build:tv`).
  - Copia automaticamente para `tv/tizen/` (`config.xml`), `tv/webos/` (`appinfo.json`) e `mobile/android/app/src/tv/assets/public/`.
- `mobile/` (`claquet-mobile`):
  - Projeto Capacitor (`mobile/capacitor.config.ts`, `mobile/android/` com flavors `mobile` `br.com.cinematch.app` e `tv` `br.com.claquet.tv`).
- `releases/vX.X.X/`:
  - Artefatos locais por versão (`releases/.gitignore` ignora `.apk`, `.idsig`, `.wgt`, `.ipk`, `.ipa`).

## 2. Autenticação, Banco e Deploy
- **Clerk + TV Token:** `@clerk/nextjs` + `@clerk/backend`, `JwtAuthGuard` (`backend/src/common/jwt-auth.guard.ts`) e `OptionalJwtAuthGuard` (`backend/src/common/optional-jwt-auth.guard.ts`).
- **TV Token:** header `X-Claquet-Tv-Token` HMAC (`backend/src/common/tv-token.util.ts`) para Smart TVs em origem empacotada.
- **CORS (`backend/src/common/cors.util.ts`):** aceita `null`, `file://`, `capacitor://`, `https://localhost`, `http://localhost` e domínios configurados.
- **Neon PostgreSQL + Prisma:** `DATABASE_URL` e `DIRECT_URL` (`sa-east-1`). Nunca alterar nomes de tabelas/colunas sem `@@map`/`@map`, nem executar reset em produção.
- **Vercel (`vercel.json`):** região `gru1`, `outputDirectory: "web/.next"`, `buildCommand: "npm run build:vercel"`, rewrites `/api/v1/*` e `/api/*` → `/api/index`, `includeFiles` com `backend/dist/**` e `packages/database/dist/**`.

## 3. Módulos Backend e Rotas Frontend
- **Backend (`backend/src/modules/`):**
  - `auth`, `catalog`, `cinestream`, `collections`, `coop`, `discovery`, `library`, `mail`, `notifications`, `ratings`, `recommendations`, `search`, `series`, `settings`, `stats`, `timeline`, `trakt`, `trends-calendar`.
- **Frontend (`web/src/app/`):**
  - `/` (Home), `/descoberta`, `/biblioteca`, `/watchlist`, `/historico`, `/series`, `/busca`, `/tendencias`, `/calendario`, `/recomendacoes`, `/colecoes`, `/colecoes/[id]`, `/compartilhar/colecao/[token]`, `/conteudo/[id]`, `/coop`, `/coop/[code]`, `/sorteio`, `/estatisticas`, `/perfil`, `/perfil/gosto`, `/configuracoes`, `/notificacoes`, `/onboarding`, `/login`, `/cadastro`, `/esqueci-senha`, `/redefinir-senha`, `/sso-callback`, `/verificar-conta`, `/privacidade`, `/termos`.
  - Claquet TV+ e APIs Next: `/tv`, `/tv/pair`, `/tv/trailer`, `/api/app-version`, `/api/tmdb-image`.

## 4. Integrações, Add-ons Padrão e Regras de Negócio
- **Metadados e E-mail:** TMDB (pt-BR, certificação e elenco), Trakt (tendências/histórico), Watchmode (disponibilidade BR), MDBList + Cinemeta (`ExternalRatingCache`), Resend (e-mails transacionais).
- **Add-ons Padrão (`backend/src/modules/cinestream/addons/default-addons.service.ts`):**
  - **FenixFlix** (`global:com.fenixflix`) — Streams 4K/1080p/720p/SD dublado e legendado.
  - **King Cine** (`global:com.kingcine`) — Streams de filmes e séries (`king-cine.onrender.com`).
  - **SubDL** (`global:subdl.ptbr`) — Legendas PT-BR.
  - **Streailer** (`global:streailer.ptbr`) — Trailers e recaps PT-BR.
- **Escala de avaliação:** 1 a 6 baldes de pipoca (`MAX_RATING_BUCKETS = 6`); 1–3 = Não gostei (`liked: false`), 4–6 = Gostei (`liked: true`).
- **Descoberta (N5 / RF034 / RF106):** exclui assistidos e watchlist do baralho; `isWatched: false` devolve elegibilidade ao título.
- **Classificação BR (N7 / S3) & Realities:** `effectiveBrAge <= limite` (oculta `NULL` quando ativo); `EXCLUDED_REALITY_VARIETY_WHERE` filtra realities.
- **Paridade 1:1 Smart TVs:** Tizen, webOS e Android TV rodam bundle local de `/tv` (zero redirect remoto); `web/public/tv/version.json` e `/api/app-version` alimentam o auto-update Android.
- **Idioma:** toda a UI, mensagens e erros sempre em Português do Brasil (`pt-BR`).

## 5. Comandos Essenciais (PowerShell)
- **Typecheck:** `npx tsc --noEmit -p backend/tsconfig.build.json` e `npx tsc --noEmit -p web/tsconfig.json`.
- **Bundle TV:** `npm run build:tv` (`node scripts/build-tv-bundle.mjs`).
- **Testes:** `cd backend; npx jest` · `cd web; npx vitest run --maxWorkers=4 --testTimeout=15000`.
- **Build & Banco:** `npm run build:packages` · `npm run build` · `npm run db:validate` · `npm run db:generate`.
