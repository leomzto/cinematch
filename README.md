# Claquet & Claquet TV+

Super App multiplataforma de descoberta social de filmes e séries (**Claquet**) e streaming 10-foot UI com suporte a add-ons Stremio, legendas simultâneas e DLNA (**Claquet TV+**).

---

## Plataformas Suportadas (`v1.10.27`)

| Superfície | Tecnologia | Artefato / Deploy |
| :--- | :--- | :--- |
| **Web Desktop & Mobile** | Next.js 16 (App Router) + Tailwind CSS | Produção na Vercel (`main`) |
| **Android Mobile** | Capacitor 6 + WebView nativa + DLNA + PiP + Auto-Updater SHA-256 | `Claquet-vX.X.X-Android-Mobile.apk` |
| **Streaming Web (`/tv`)** | Interface 10-foot UI compartilhada (mouse, teclado e D-Pad) | Rota `/tv` na Vercel |
| **Android TV** | Capacitor TV flavor + `ClaquetWebView` sem IME fullscreen + Voz + Updater | `Claquet-TV-vX.X.X-AndroidTV.apk` |
| **LG webOS** | Bundle local 1:1 Vite + `webOSSystem` / Magic Remote / Back nativo | `Claquet-TV-vX.X.X-LG-webOS.ipk` |
| **Samsung Tizen** | Bundle local 1:1 Vite + `tizen.tvinputdevice` (setas, mídia e cores) | `Claquet-TV-vX.X.X-Samsung-Tizen.wgt` |

---

## Principais Funcionalidades

### Claquet (App Padrão)
- **Descoberta (`/descoberta`):** Swipe estilo baralho com filtros avançados (gêneros, provedores, ano, nota TMDB, faixa etária BR e *Sessão curta*), modo SMART, desfazer ação e prefetch automático.
- **Busca & Catálogo (`/busca`, `/tendencias`, `/calendario`, `/conteudo/[id]`):** Busca global com presets rápidos, tendências por janela, calendário de estreias com alertas de lançamento, ficha completa com elenco, trailer, provedores, sessões de visualização e avaliações em **6 baldes de pipoca**.
- **Recomendações & Sorteio (`/recomendacoes`, `/sorteio`):** Recomendações personalizadas por perfil de gosto, filtro *Sessão rápida* e sorteio com filtros na Watchlist ou no Motor SMART (com exclusão de títulos rejeitados).
- **Séries & Biblioteca (`/series`, `/watchlist`, `/biblioteca`):** Acompanhamento por temporada/episódio com próximo episódio, status de produção, marcação em lote e busca filtrada.
- **Social, Coleções & Diário (`/coop`, `/colecoes`, `/historico`, `/estatisticas`, `/perfil`, `/configuracoes`, `/notificacoes`):** Salas Coop em tempo real via Socket.IO, coleções manuais e SMART com compartilhamento público, linha do tempo, diário cinematográfico com heatmap e autocomplete, estatísticas anuais (*Claquet Wrapped*), personalização de perfil/capa/avatar, importação (Letterboxd, IMDb, Trakt, TV Time, Netflix) e exportação JSON/CSV.

### Claquet TV+ (`/tv` e Smart TVs)
- **Interface 10-foot UI:** Hero Banner com scroll completo até o topo (`scrollTop = 0`), trilhos horizontais, carrosséis e sidebar expansível sem layout shift.
- **Busca Sem IME Fullscreen:** Teclado virtual 6×6 integrado à esquerda com grade de resultados à direita e retorno determinístico de foco.
- **Player Avançado (`TVPlayerOverlay` e `CineStreamPlayer`):**
  - Reprodução HLS (`hls.js`), DASH (`dash.js`) e MP4 direto com *Smart Source Handoff* automático em falha de fonte.
  - Legendas simples e **duplas simultâneas** (inclusive via SubDL), ajuste de delay (`[`/`]`), tamanho e fonte.
  - Controles de velocidade, *Pular Abertura (+85s)*, *Modo Noturno* (Web Audio compressor com cleanup seguro), bloqueio de tela, gestos verticais de brilho/volume no mobile e Picture-in-Picture (Web + Android nativo).
  - Sync remoto de progresso e *Continuar assistindo* multi-dispositivo.
- **Auto-Update Seguro:** Verificação de `version.json` com download HTTPS, validação estrita de **SHA-256** e instalação nativa no Android Mobile e Android TV.

---

## Estrutura do Monorepo

```text
├── web/                  # @claquet/web — Frontend Next.js (App Router, Claquet Web + /tv)
├── backend/              # @claquet/backend — API NestJS 11 + Socket.IO + Clerk + Stremio Addons
├── api/                  # Entrypoint serverless da Vercel (api/index.js -> backend/dist/serverless)
├── packages/
│   ├── database/         # @claquet/database — Schema Prisma, migrations e Neon/PostgreSQL
│   ├── shared/           # @claquet/shared — DTOs, constantes e utilitários compartilhados
│   ├── tv-addon-types/   # @claquet/tv-addon-types
│   ├── tv-addon-utils/   # @claquet/tv-addon-utils
│   ├── tv-addon-sdk/     # @claquet/tv-addon-sdk
│   └── tv-addon-testing/ # @claquet/tv-addon-testing
├── tv/
│   ├── core/             # Projeto Vite que compila web/src/app/tv/page.tsx em bundle 1:1 para TVs
│   ├── tizen/            # App Samsung Tizen (.wgt) — config.xml + CSP + bundle
│   ├── webos/            # App LG webOS (.ipk) — appinfo.json + bundle
│   └── androidtv/        # Referência Android TV (compilado via mobile/android flavor tv)
├── mobile/               # Capacitor 6 (flavors Android Mobile e Android TV + Java bridges)
├── releases/             # Binários locais por versão (gitignored)
├── scripts/              # Utilitários de setup, dev, migrations seguras e build-tv-bundle.mjs
└── docs/                 # Documentação técnica (CLERK.md, RESEND.md, CLAQUET_TV_ADDONS.md)
```

---

## Principais Comandos

```bash
# Desenvolvimento local (backend + frontend)
npm run dev

# Build dos pacotes compartilhados e build completo (Web + Backend)
npm run build:packages
npm run build

# Typecheck
npx tsc --noEmit -p backend/tsconfig.build.json
npx tsc --noEmit -p web/tsconfig.json

# Compilar bundle local 1:1 das Smart TVs (atualiza tv/tizen, tv/webos e mobile/android/app/src/tv/assets/public)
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
  .\gradlew.bat assembleMobileRelease assembleTvRelease
  # Assinar ambos com apksigner e atualizar SHA-256 em web/public/tv/version.json
  ```
- **LG webOS (`.ipk`):**
  ```bash
  npx --yes -p @webos-tools/cli ares-package tv/webos -o releases/vX.X.X
  ```
- **Samsung Tizen (`.wgt`):**
  ```bash
  tizen package -t wgt -o releases/vX.X.X -- tv/tizen
  ```

---

## Segurança, Banco de Dados e Add-ons
- **Neon / PostgreSQL:** Migrations estritamente aditivas (`npm run db:migrate:deploy:safe`); nunca execute resets destrutivos em produção.
- **Add-ons Padrão do Claquet TV+:** **FenixFlix**, **King Cine**, **SubDL** (legendas PT-BR) e **Streailer** (trailers/recaps PT-BR), com proteção SSRF e criptografia AES-256-GCM (`CINESTREAM_ADDON_ENCRYPTION_KEY`) para credenciais.
- **Autenticação & Tokens:** Clerk no Web/Backend, pareamento QR/PIN para Smart TVs (`x-claquet-tv-token` assinado com HMAC-SHA256 sem fallback em produção) e `JwtAuthGuard` obrigatório nas rotas de mutação/DLNA.
