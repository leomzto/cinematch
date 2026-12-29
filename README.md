# Claquet & Claquet TV+

<p align="center">
  <strong>Super App multiplataforma de descoberta social de filmes e séries (<em>Claquet</em>) e streaming 10-foot UI com add-ons Stremio, legendas duplas, downloads offline, controle remoto via celular e watch party sincronizada (<em>Claquet TV+</em>).</strong>
</p>

<p align="center">
  <img alt="Versão" src="https://img.shields.io/badge/version-v1.10.48-0064FF?style=flat-square" />
  <img alt="Next.js" src="https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=next.js" />
  <img alt="NestJS" src="https://img.shields.io/badge/NestJS-11-E0234E?style=flat-square&logo=nestjs" />
  <img alt="Prisma" src="https://img.shields.io/badge/Prisma%20%2B%20Neon-PostgreSQL-2D3748?style=flat-square&logo=prisma" />
  <img alt="Capacitor" src="https://img.shields.io/badge/Android%20%26%20TV-Capacitor%206-119EFF?style=flat-square" />
</p>

---

## Plataformas Suportadas (`v1.10.48`)

| Superfície | Tecnologia & Experiência | Artefato / Deploy |
| :--- | :--- | :--- |
| **Web Desktop & Mobile** | Next.js 16 (App Router) + Tailwind CSS + Design System Dark/Light/OLED | Produção na Vercel (`main`) |
| **Android Mobile** | Capacitor 6 + WebView nativa + Downloads Offline + Long-Press + PiP + Auto-Updater SHA-256 | `Claquet-v1.10.48-Android-Mobile.apk` |
| **Streaming Web (`/tv`)** | Interface 10-foot UI compartilhada (mouse, teclado e D-Pad) | Rota `/tv` na Vercel |
| **Android TV** | Capacitor TV flavor + `ClaquetWebView` sem IME fullscreen + Voz + D-Pad determinístico + Updater | `Claquet-TV-v1.10.48-AndroidTV.apk` |
| **LG webOS** | Bundle local 1:1 Vite (ES5) + `webOSSystem` / Magic Remote / Tecla Back nativa | `br.com.claquet.tv_1.10.48_all.ipk` |
| **Samsung Tizen** | Bundle local 1:1 Vite (ES5) + `tizen.tvinputdevice` (setas, mídia, `10009`) + AVPlay | `Claquet-TV-v1.10.48-Tizen.wgt` |

---

## Principais Funcionalidades

### Claquet (Web Desktop & Mobile)
- **Descoberta & Radar (`/descoberta`, `/watchlist`, `/sorteio`):** Swipe estilo baralho com filtros avançados (gêneros, provedores, ano, nota TMDB, faixa etária BR e *Sessão curta*), modo SMART, Radar Watchlist e sorteio inteligente.
- **Busca, Tendências & Fichas (`/busca`, `/tendencias`, `/calendario`, `/conteudo/[id]`):** Busca global instantânea, calendário de estreias com alertas, ficha completa com elenco, **trailers reproduzidos in-app** (`youtube-nocookie.com/embed` sem abrir apps externos), provedores e avaliações em **6 baldes de pipoca**.
- **Perfis da Casa & Modo Kids com PIN (`/perfil`):** Múltiplos perfis familiares com filtro automático de classificação indicativa brasileira (`maxBrAge`) e PIN de 4 dígitos para sair do Modo Kids.
- **Claquet Social & CineParty (`/`, `/coop/[code]`, `/colecoes`, `/estatisticas`, `/historico`):**
  - Seguir amigos por `@username`, Feed dos Amigos na Home e Resenhas da Comunidade com **trava anti-spoiler** por padrão.
  - Salas Coop em tempo real via Socket.IO e **CineParty** pós-Match com sincronização de reprodução e reações ao vivo (`🍿`, `🔥`, `😂`).
  - Card *Claquet Wrapped* em PNG (`/estatisticas`), importação express 1-clique (Letterboxd, IMDb, Netflix, Trakt, TV Time) e exportação JSON/CSV.

### Claquet TV+ (`/tv`, `/stream` e Smart TVs)
- **Interface 10-foot UI & Busca Sem IME:** Hero Banner com scroll no topo (`scrollTop = 0`), trilhos horizontais, teclado virtual 6×6 com camada de **Acentos (Á É Ç)** e restauração determinística de foco.
- **Claquet Remote & Continuar na TV:** Pareamento seguro RFC 8628, envio direto do título/segundo atual do celular para a TV pareada e controle remoto básico pelo celular.
- **Player Avançado (`TVPlayerOverlay` e `CineStreamPlayer`):**
  - HLS (`hls.js`), DASH (`dash.js`), MP4 e Samsung AVPlay com *Smart Source Handoff* em falhas.
  - **Legendas simples e duplas simultâneas** (inclusive via SubDL), opacidade/fundo configurável na TV, ajuste de delay, tamanho e modo **"O Que Ele Disse?"** (-10s com legenda PT-BR temporária de 15s).
  - Indicador **"Termina às HH:MM"**, **Pular Abertura & Recap Inteligente** com auto-skip configurável, *Modo Noturno*, Picture-in-Picture e **CineParty Sync** na TV.
  - **Continuar Assistindo Confiável:** Persistência real de remoção (`dismissedAt` no PostgreSQL), ordenação determinística (`updatedAt DESC`) e exclusão automática de séries concluídas.
- **Downloads Rápidos & Smart Downloads (Android Mobile):**
  - **Long-Press (segurar card ou banner):** Menu rápido com **Baixar** — filmes em 1 toque e séries com seletor de episódios individuais ou **"Baixar Temporada X inteira"** sem abrir o player.
  - **Smart Downloads:** Download automático do próximo episódio e limpeza opcional dos assistidos.
- **Trailers 100% In-App:** Reprodução embutida em modal/overlay (`/tv/trailer` e `youtube-nocookie.com/embed`) com navegação bloqueada contra redirecionamento externo no WebView Android.
- **Auto-Update Seguro:** Verificação de `version.json` com download HTTPS, validação estrita de **SHA-256** e instalação nativa no Android Mobile/TV (e aviso de atualização em Tizen/webOS).

---

## Estrutura do Monorepo

```text
├── web/                  # @claquet/web — Frontend Next.js (App Router, Claquet Web + /tv)
├── backend/              # @claquet/backend — API NestJS 11 + Socket.IO + Clerk + Stremio Addons
├── api/                  # Entrypoint serverless da Vercel (api/index.js -> backend/dist/serverless)
├── packages/
│   ├── database/         # @claquet/database — Schema Prisma, migrations aditivas e Neon/PostgreSQL
│   ├── shared/           # @claquet/shared — DTOs, constantes e utilitários compartilhados
│   ├── tv-addon-types/   # @claquet/tv-addon-types
│   ├── tv-addon-utils/   # @claquet/tv-addon-utils
│   ├── tv-addon-sdk/     # @claquet/tv-addon-sdk
│   └── tv-addon-testing/ # @claquet/tv-addon-testing
├── tv/
│   ├── core/             # Projeto Vite que compila web/src/app/tv/page.tsx em bundle 1:1 (ES5)
│   ├── tizen/            # App Samsung Tizen (.wgt) — config.xml + CSP + bundle
│   ├── webos/            # App LG webOS (.ipk) — appinfo.json + bundle
│   └── androidtv/        # Referência Android TV (compilado via mobile/android flavor tv)
├── mobile/               # Capacitor 6 (flavors Android Mobile e Android TV + Java bridges)
├── releases/             # Binários locais por versão (gitignored)
├── scripts/              # Utilitários de setup, dev, migrations seguras e build-tv-bundle.mjs
└── docs/                 # Documentação técnica (CLERK.md, RESEND.md, CLAQUET_TV_ADDONS.md)
```

---

## Comandos Principais & Portão de QA

```bash
# Desenvolvimento local (backend + frontend)
npm run dev

# Build dos pacotes compartilhados e build completo (Web + Backend)
npm run build:packages
npm run build

# Typecheck
npx tsc --noEmit -p backend/tsconfig.build.json
npx tsc --noEmit -p web/tsconfig.json

# Compilar bundle local 1:1 das Smart TVs (tv/tizen, tv/webos e Android TV assets)
npm run build:tv

# Suítes de testes (Shared, Frontend Vitest, Backend Jest)
npm run test:shared
npm run test:frontend
npm --prefix backend test
```

---

## Empacotamento Nativo (`releases/vX.X.X/`)

- **Android Mobile & Android TV (`.apk`):**
  ```powershell
  cd mobile/android
  .\gradlew.bat assembleTvDebug assembleMobileDebug
  # Para release assinada: assembleMobileRelease assembleTvRelease + apksigner
  ```
- **LG webOS (`.ipk`):**
  ```bash
  npx --yes -p @webos-tools/cli ares-package tv/webos -o releases/vX.X.X
  ```
- **Samsung Tizen (`.wgt`):**
  ```powershell
  & "C:\tizen-studio\tools\ide\bin\tizen.bat" package -t wgt -o "C:\caminho\para\releases\vX.X.X" -- tv/tizen
  ```

---

## Deploy & Variáveis de Ambiente

- **Banco de Dados (Neon / PostgreSQL):** Sempre aplicar migrations aditivas com `npm --workspace=@claquet/database exec prisma migrate deploy` antes do rollout em produção.
- **Variáveis de Ambiente:** Consulte `.env.example` na raiz e em `backend/.env.example` (`DATABASE_URL`, `DIRECT_URL`, `CLERK_*`, `TMDB_API_KEY`, `TV_SESSION_SECRET`, `CINESTREAM_SUBDL_MANIFEST_URL`).
