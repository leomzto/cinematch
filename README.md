# CineMatch

Plataforma completa de descoberta, avaliação, acompanhamento e organização de filmes e séries, construída com **NestJS 11**, **Next.js 16 + React 19 + Tailwind CSS 4**, **Prisma 6**, **PostgreSQL 16** e **Socket.IO**.

---

## Principais Funcionalidades

- **Avaliação em 6 baldes de pipoca (`1..6`):**
  - Notas `1..3` marcam automaticamente **Assistido + Não Gostou**; notas `4..6` marcam **Assistido + Gostou**.
  - Ajuste manual posterior entre Gostei / Não Gostei preserva a nota atribuída e permite divergência; nova avaliação em baldes re-sincroniza a preferência.
- **Navegação pública sem autenticação:**
  - Acesso direto à página inicial (`/`), descoberta (`/descoberta`), busca (`/busca`), detalhes (`/conteudo/[id]`), coleções públicas e retrospectivas, com endpoints públicos `/api/v1/contents/popular`, `/api/v1/contents/:id` e `/api/v1/discovery`.
- **Onboarding opcional pós-cadastro (`/onboarding`):**
  - Fluxo inicial para indicar gostos em filmes e séries populares (`Gostou`, `Não Gostou`, `Watchlist`, `1..6` baldes e `Pular`) que alimenta os pesos do modo Smart e salva o estado `OnboardingStatus` no perfil sem reaparecer após conclusão ou pulo.
- **Recomendações Smart sem repetição:**
  - Exclui assistidos, Watchlist, pulados na janela configurada e títulos recomendados recentemente; considera notas em 6 baldes, gostos manuais, gêneros, perfil Smart e histórico.
- **Modo Coop em tempo real (`/coop` e `/coop/[code]`):**
  - Pool compartilhado de candidatos com ordens independentes por participante, troca automática ao pular (`POST /api/v1/coop/rooms/:code/rounds/:roundId/skip`), preservação de quórum dinâmico e encerramento automático persistido no banco (`autoCloseAt` de 10 minutos após atingir a meta de matches) preservando histórico de rodadas.
- **Segurança de conta e configurações modernas (`/configuracoes`):**
  - Troca de senha (`POST /api/v1/auth/change-password`), e-mail imutável no frontend e backend, campos de senha com exibir/ocultar e indicador de Caps Lock, seletor pesquisável de fuso IANA e switches ON/OFF para preferências binárias.

---

## Arquitetura do Monorepositório

- `apps/backend` (`@cinematch/backend`): API REST (`/api/v1`) e gateway WebSocket (`/coop`) em NestJS 11 + TypeScript, validação Zod, logs estruturados com Pino (com redação de credenciais), CORS com suporte dinâmico a LAN em desenvolvimento, Helmet e rate limiting (`@nestjs/throttler`).
  - **13 módulos funcionais:** `auth`, `settings`, `catalog`, `discovery`, `library`, `search`, `series`, `timeline`, `collections`, `recommendations`, `stats`, `coop`, `notifications` + endpoint `/api/v1/health`.
- `apps/frontend` (`@cinematch/frontend`): aplicação web em Next.js 16 (App Router) + Tailwind CSS 4 com 23 rotas compiladas, proxy `/api/v1/:path*` para o backend e resolução dinâmica de origem WebSocket em rede local.
- `packages/database` (`@cinematch/database`): schema Prisma (`prisma/schema.prisma`), migrations incrementais (`20261129200845_init` e `20261201000000_cinematch_evolution` com `OnboardingStatus`, escala `1..6`, `CoopRoom.autoCloseAt`, `CoopVoteAction` e Trigger B1), guardrail lexical (`tests/pg/migration-guardrail.ts`) e suíte PostgreSQL real (`tests/pg/`).
- `packages/shared` (`@cinematch/shared`): constantes (`MAX_RATING_BUCKETS = 6`), helpers (`classifyRatingBucket`, `computeEffectiveRating`), normalização de classificação indicativa BR e tipos DTO compartilhados.
- `scripts/`: scripts de inicialização (`scripts/dev.mjs`, `scripts/pg-local.mjs`).
- `docs/`: documentação de arquitetura, plano e matriz de rastreabilidade.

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

2. Configure os arquivos de ambiente locais a partir dos exemplos (nunca versione `.env` nem exponha chaves reais):
   - Raiz: `.env.example` -> `.env`
   - Backend (opcional/específico): `apps/backend/.env.example`
   - Frontend (opcional/específico): `apps/frontend/.env.example`

   ```bash
   cp .env.example .env
   ```
   Preencha localmente `DATABASE_URL`, segredos do Clerk e suas chaves (`TMDB_API_KEY`, `TRAKT_CLIENT_ID`, `WATCHMODE_API_KEY`) para sincronização ao vivo de catálogos, tendências e streaming.

3. Inicie o PostgreSQL local (via serviço embarcado ou Docker):
   ```bash
   # Opção A: PostgreSQL 16.16 embarcado local (sem Docker)
   npm run db:local

   # Opção B: Containers PostgreSQL + Redis
   docker compose up -d
   ```

4. Aplique as migrations existentes (nunca apague `.local/postgres-data` se quiser preservar seus dados locais) e gere o Prisma Client:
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

- **Ambiente completo unificado (PostgreSQL embarcado + Backend `0.0.0.0:3001` + Frontend `0.0.0.0:3000`):**
  ```bash
  npm run dev
  ```

- **Execução separada em desenvolvimento:**
  ```bash
  # Backend (NestJS em 0.0.0.0:3001)
  npm run dev:backend

  # Frontend (Next.js em 0.0.0.0:3000)
  npm run dev:frontend
  ```
  Health check: `GET http://localhost:3001/api/v1/health`

- **Produção (após `npm run build`):**
  ```bash
  npm run start --workspace=@cinematch/backend
  npm run start --workspace=@cinematch/frontend
  ```

---

## Acesso pelo Celular na Rede Local (LAN)

Tanto o frontend (`0.0.0.0:3000`) quanto o backend (`0.0.0.0:3001`) escutam na rede local em desenvolvimento:

1. Descubra o IPv4 local da sua máquina na mesma rede Wi-Fi do celular (ex.: `192.168.1.50` via `ipconfig` no Windows ou `hostname -I` no Linux).
2. No navegador do celular, acesse:
   ```text
   http://<IP-DA-MAQUINA>:3000
   ```
3. As chamadas REST do frontend são roteadas via proxy `/api/v1/:path*` no Next.js (`apps/frontend/next.config.ts`) e o CORS/WebSocket `/coop` aceitam automaticamente origens privadas da rede local (`192.168.*`, `10.*`, `172.16-31.*`, `localhost`, `*.local`) em desenvolvimento, sem precisar fixar um único IP em `NEXT_PUBLIC_API_URL`.
4. **Dica no Windows:** caso o celular não consiga conectar, libere as portas TCP `3000` e `3001` no Firewall do Windows para perfil de rede Privada.

---

## Suítes de Testes e Verificação

- **Typecheck e build completo do monorepo:**
  ```bash
  npm run build
  npm run typecheck --workspace=@cinematch/frontend
  npm run typecheck:tests --workspace=@cinematch/database
  ```

- **Testes de pacotes, backend, frontend e banco:**
  ```bash
  npm run test:shared
  npm run test:unit --workspace=@cinematch/database
  RUN_PG_TESTS=true npm run test:pg --workspace=@cinematch/database
  npm test --workspace=@cinematch/backend
  npm run test:e2e --workspace=@cinematch/backend
  npm test --workspace=@cinematch/frontend
  ```

- **Suíte E2E ponta a ponta no navegador (Playwright Chromium):**
  ```bash
  npx --workspace=@cinematch/frontend playwright test --workers=1 --reporter=list
  ```
  *(Requer backend ouvindo na porta `3001` e frontend na porta `3000`, com PostgreSQL ativo.)*

---

## Política de Migrations

Todas as alterações de schema devem ser incrementais e preservar os índices manuais, `CHECK` constraints (`1..6`), arrays `NOT NULL` e a trigger `Content_reset_collection_poster_cover_trg` (Alternativa B1), validados pelo `migration-guardrail.ts`:

```bash
npx prisma migrate dev --create-only --schema packages/database/prisma/schema.prisma
npx prisma migrate deploy --schema packages/database/prisma/schema.prisma
npm run db:generate
npm run db:diff
```
