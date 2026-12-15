<div align="center">

<img src="apps/frontend/public/icons/claquet-logo.svg" alt="Claquet Logo" width="72" />

# Claquet

**Plataforma completa de descoberta, avaliação, organização e decisão em grupo de filmes e séries.**

[![Next.js](https://img.shields.io/badge/Next.js-16.4-0B101B?style=flat-square&logo=next.js&logoColor=white)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19.3-0B101B?style=flat-square&logo=react&logoColor=687BFF)](https://react.dev/)
[![NestJS](https://img.shields.io/badge/NestJS-11.2-0B101B?style=flat-square&logo=nestjs&logoColor=687BFF)](https://nestjs.com/)
[![Prisma](https://img.shields.io/badge/Prisma-6.19-0B101B?style=flat-square&logo=prisma&logoColor=white)](https://www.prisma.io/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Neon-0B101B?style=flat-square&logo=postgresql&logoColor=687BFF)](https://neon.tech/)
[![Clerk](https://img.shields.io/badge/Auth-Clerk-0B101B?style=flat-square&logo=clerk&logoColor=white)](https://clerk.com/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4.3-0B101B?style=flat-square&logo=tailwindcss&logoColor=687BFF)](https://tailwindcss.com/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-0B101B?style=flat-square&logo=typescript&logoColor=687BFF)](https://www.typescriptlang.org/)

</div>

---

## Visão Geral

O **Claquet** é um monorepo full-stack pensado para tornar o acompanhamento e a descoberta de filmes e séries rápidos, fluidos e personalizados em **Desktop, Tablet e Mobile** (com temas **Dark**, **Light** e **OLED**).

### Principais Funcionalidades

- **Descoberta Fluida (`/descoberta`):** baralho estilo Tinder com gestos de *swipe* (ligável/desligável), ações otimistas instantâneas, atalhos por teclado e toast flutuante para desfazer. Títulos marcados como assistidos ou Watchlist são filtrados do baralho.
- **Avaliação em 6 Baldes de Pipoca (`1..6`):** notas `1..3` marcam automaticamente **Assistido + Não gostou**; notas `4..6` marcam **Assistido + Gostou**, mantendo suporte a ajuste manual e diário de sessões.
- **Biblioteca, Watchlist & Histórico (`/biblioteca`, `/watchlist`, `/historico`):** gestão completa com filtros por plataforma, gênero e classificação indicativa BR (`L`, `10`, `12`, `14`, `16`, `18`), sorteio na Watchlist (`/sorteio`) e remoção automática da Watchlist ao avaliar ou marcar como assistido.
- **Rastreador de Séries (`/series` & `/calendario`):** progresso por temporada e episódio, próximo episódio a assistir e calendário de estreias.
- **Recomendações Smart & Perfil de Gosto (`/recomendacoes`, `/perfil/gosto`):** recomendações sem repetição baseadas em notas, gostos, gêneros e histórico, além de onboarding opcional (`/onboarding`).
- **Claquet Match em Tempo Real (`/coop` & `/coop/[code]`):** salas sincronizadas via Socket.IO para decidir o que assistir em grupo com *matches* e histórico de rodadas.
- **Coleções Compartilháveis (`/colecoes` & `/compartilhar/colecao/[token]`):** listas manuais ou inteligentes com capa customizável e link público de compartilhamento.
- **Claquet TV+ (`/stream`, `/stream/[id]`):** catálogo unificado (TMDB ou add-ons Stremio), filtro por **Serviços de Streaming** (Netflix, Prime Video, Disney+, HBO Max, Apple TV+, Paramount+, Globoplay, Crunchyroll) sem realities/talk shows, player estilo streaming com **verificação automática de fontes em segundo plano**, controle de velocidade e **personalização completa de legendas** (atraso/sincronia, cor, tamanho, fonte, fundo, contorno e posição).
- **Claquet Cast (Google Cast + DLNA Nativo):** transmissão direta para Smart TVs com descoberta SSDP/UPnP na Wi-Fi via app Android (com proxy HTTP `Range` local para compatibilidade máxima com TVs UPnP 716/501) e mini controlador flutuante persistente.
- **Claquet TV+ para Smart TVs (`/tv` & `/tv/pair`):** interface *10-foot UI* otimizada para controle remoto (sem baralho de descoberta), com **login simplificado via QR Code / código de 6 dígitos**, Watchlist, avaliações em baldes de pipoca e pacotes prontos para **Android TV (`.apk`)**, **LG webOS (`.ipk`)** e **Samsung Tizen (`.wgt`)**.
- **App Mobile Android (Capacitor):** rotação paisagem nativa em tela cheia com modo imersivo e suporte a área da câmera/notch, navegação pelo botão Voltar e retorno automático do OAuth Google via Android App Links.
- **Avaliações Agregadas & Estatísticas (`/conteudo/[id]`, `/estatisticas`):** notas agregadas (TMDB, IMDb, Rotten Tomatoes, Metacritic, Letterboxd via MDBList/Cinemeta) com cache em banco e painéis de atividade.

---

## Downloads (Mobile & Smart TVs)

Os instaladores prontos estão disponíveis em **[GitHub Releases](https://github.com/leomzto/cinematch/releases/latest)**:

| Plataforma | Arquivo / Acesso | Como instalar |
| :--- | :--- | :--- |
| **Android (Celular + Android TV / Google TV / Fire TV)** | `Claquet-v*-Android-Mobile-e-TV.apk` | Baixe e instale o `.apk` diretamente no aparelho. |
| **LG Smart TV (webOS)** | `Claquet-v*-LG-webOS.ipk` | Ative o app **Developer Mode** na TV LG e instale via **webOS Dev Manager** no PC. |
| **Samsung Smart TV (Tizen)** | `Claquet-v*-Samsung-Tizen.wgt` | Ative o **Developer Mode** (`12345` em Apps) na TV Samsung e envie via **Tizen Studio** (`tv/tizen/`). |
| **iOS (iPhone / iPad)** | `https://cinematch-azure.vercel.app` | Abra no **Safari** → **Compartilhar** → **Adicionar à Tela de Início** (ou compile o `.ipa` via `.github/workflows/build-ios-ipa.yml`). |
| **Qualquer Smart TV (Navegador)** | `https://cinematch-azure.vercel.app/tv` | Acesse direto pelo navegador da TV e faça login com **QR Code / 6 dígitos**. |

---

## Estrutura do Monorepo

```text
CineMatch/
├── api/
│   └── index.js                 # Entrypoint Serverless da Vercel -> apps/backend/dist/serverless
├── apps/
│   ├── backend/                 # API REST + WebSocket NestJS 11 (18 módulos + TV Pairing)
│   │   └── src/modules/         # auth, catalog, cinestream, collections, coop, discovery,
│   │                            # library, mail, notifications, ratings, recommendations,
│   │                            # search, series, settings, stats, timeline, trakt, trends-calendar
│   └── frontend/                # App Web Next.js 16 (App Router, Turbopack, Tailwind CSS 4)
│       └── src/app/             # Páginas (inclui /stream, /tv, /tv/pair), Proxy (/api/v1) e estilos
├── mobile/                      # App nativo Capacitor Android (DLNA nativo, orientação, App Links)
├── tv/                          # Pacotes Smart TV: LG webOS (tv/webos/) e Samsung Tizen (tv/tizen/)
├── packages/
│   ├── database/                # Schema Prisma, migrations PostgreSQL e client gerado
│   └── shared/                  # Constantes, tipos DTO e regras compartilhadas (BR age, 6 baldes)
├── scripts/
│   ├── setup.mjs                # Setup inicial multiplataforma (Windows / macOS / Linux)
│   ├── dev.mjs                  # Sobe Postgres local + Backend + Frontend juntos
│   ├── pg-local.mjs             # PostgreSQL 16 embarcado (desenvolvimento sem Docker)
│   ├── migrate-deploy-safe.mjs  # Deploy seguro de migrations no build da Vercel
│   ├── migrate-local-to-neon.mjs# Migração assistida de banco local -> Neon
│   ├── clerk-migrate-users.mjs  # Utilitário de migração de usuários para Clerk
│   └── start-demo.ps1           # Sobe o ambiente completo com túnel HTTPS público (ngrok)
├── docs/                        # Documentação técnica, integrações e arquitetura
├── .env.example                 # Modelo completo de variáveis de ambiente
├── docker-compose.yml           # Postgres 16 + Redis 7 + MinIO opcionais via Docker
├── tsconfig.base.json           # Base TypeScript compartilhada entre workspaces
└── vercel.json                  # Configuração de build, funções serverless e rewrites na Vercel
```

---

## Pré-requisitos

- **Node.js `>= 22.0.0`** e **npm `>= 10.0.0`**
- **PostgreSQL** (Neon em nuvem, `docker compose` ou o PostgreSQL embarcado incluso via `npm run db:local`)
- Contas/chaves de integração no `.env`:
  - **Obrigatórias:** `DATABASE_URL`, `DIRECT_URL`, Clerk (`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`) e `TMDB_API_KEY`
  - **Opcionais / Complementares:** `REDIS_URL` (o backend usa fallback em memória se ausente), `TRAKT_CLIENT_ID`, `WATCHMODE_API_KEY`, `MDBLIST_API_KEY`, `RESEND_API_KEY`, `CLERK_WEBHOOK_SIGNING_SECRET`, `CINESTREAM_MEDIA_MANIFEST_JSON`

---

## Como Rodar em Qualquer Máquina

### 1. Setup automático em 1 comando

Clone o repositório e execute o script de setup (funciona em **Windows, macOS e Linux**):

```bash
git clone https://github.com/leomzto/cinematch.git
cd cinematch
npm run setup
```

O script `npm run setup`:
1. Valida a versão do Node (`>= 22`).
2. Cria `.env` a partir de `.env.example` (sem sobrescrever caso já exista).
3. Instala todas as dependências do monorepo (`npm install`).
4. Gera o Prisma Client (`npm run db:generate`).
5. Compila os pacotes internos `@cinematch/shared` e `@cinematch/database`.

### 2. Configure o `.env`

Edite o arquivo `.env` na raiz com sua string de conexão PostgreSQL/Neon e chaves do Clerk/TMDB.
Consulte [`.env.example`](.env.example) para ver todas as variáveis comentadas.

### 3. Aplique as migrations (se for um banco novo)

```bash
npx prisma migrate deploy --schema packages/database/prisma/schema.prisma
```

### 4. Inicie a aplicação completa

```bash
npm run dev
```

Isso inicia em paralelo:
- **PostgreSQL local** (se configurado via `db:local`)
- **Backend NestJS** em `http://localhost:3001` (`GET /api/v1/health`)
- **Frontend Next.js** em `http://localhost:3000`

> **Alternativa com Docker (PostgreSQL + Redis + MinIO):**
> ```bash
> docker compose up -d
> npm run dev:backend
> npm run dev:frontend
> ```

---

## Scripts Disponíveis

| Comando | Descrição |
| :--- | :--- |
| `npm run setup` | Prepara `.env`, instala pacotes, gera Prisma Client e compila `shared`/`database` |
| `npm run dev` | Inicia banco local + backend + frontend em um único terminal |
| `npm run dev:backend` | Inicia apenas a API NestJS (`localhost:3001`) |
| `npm run dev:frontend` | Inicia apenas o app Next.js (`localhost:3000`) |
| `npm run build` | Compila `shared`, `database`, `backend` e `frontend` para produção |
| `npm run build:vercel` | Executa migrations seguras (`migrate-deploy-safe.mjs`) + build completo |
| `npm run test` | Executa suítes de testes (`shared`, `backend` + e2e, `frontend`) |
| `npm run db:local` | Sobe o PostgreSQL 16 embarcado localmente (sem Docker) |
| `npm run db:validate` | Valida o `schema.prisma` |
| `npm run db:generate` | Gera o `@prisma/client` |
| `npm run demo:public` | *(Windows)* Inicia tudo localmente e expõe via túnel ngrok |
| `npm run format:check` | Verifica formatação com Prettier |

### Testes por Workspace

```bash
# Backend (Jest)
npm run test --workspace=@cinematch/backend

# Frontend (Vitest)
npm run test --workspace=@cinematch/frontend

# Shared
npm run test --workspace=@cinematch/shared
```

---

## Deploy (Vercel + Neon)

O repositório já está configurado para deploy unificado na **Vercel** via [`vercel.json`](vercel.json):
- **Build:** `npm run build:vercel` (aplica migrations pendentes no Neon + compila pacotes, backend e Next.js).
- **API Serverless:** requisições `/api/v1/*` e `/api/*` são encaminhadas para [`api/index.js`](api/index.js) (`apps/backend/dist/serverless`).
- **Variáveis na Vercel:** cadastre as variáveis de [`.env.example`](.env.example) no painel do projeto na Vercel com `NEXT_PUBLIC_API_URL=/api/v1`.

---

## Documentação Complementar (`docs/`)

- [`docs/DOCUMENTACAO_CINEMATCH.md`](docs/DOCUMENTACAO_CINEMATCH.md) — Documentação geral do sistema
- [`docs/ARQUITETURA_INICIAL.md`](docs/ARQUITETURA_INICIAL.md) — Decisões arquiteturais base
- [`docs/MATRIZ_RASTREABILIDADE_FINAL.md`](docs/MATRIZ_RASTREABILIDADE_FINAL.md) — Rastreabilidade de requisitos
- [`docs/ACOMPANHAMENTO_DESENVOLVIMENTO.md`](docs/ACOMPANHAMENTO_DESENVOLVIMENTO.md) — Histórico de evolução
- [`docs/CLERK.md`](docs/CLERK.md) — Configuração e fluxo de autenticação Clerk
- [`docs/RESEND.md`](docs/RESEND.md) — Configuração de e-mails transacionais Resend
- [`docs/cinestream-providers.md`](docs/cinestream-providers.md) — Guia de extensão de provedores no CineStream
