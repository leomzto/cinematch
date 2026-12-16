# Claquet & Claquet TV+

Monorepo oficial do **Claquet** (descoberta social de filmes e séries, watchlist, avaliações em baldes de pipoca e acompanhamento de séries) e do **Claquet TV+** (experiência de streaming 10-foot UI para Web, Android TV, Samsung Tizen e LG webOS).

## Estrutura do Monorepo (`v1.8.0`)

```text
├── web/                  # @claquet/web — Frontend Next.js (App Router, Claquet Web + /tv)
├── backend/              # @claquet/backend — API NestJS 11 + Socket.IO + Clerk + Stremio Addons
├── api/                  # Entrypoint serverless da Vercel (api/index.js -> backend/dist/serverless)
├── packages/
│   ├── database/         # @claquet/database — Schema Prisma, migrations e Neon/PostgreSQL
│   ├── shared/           # @claquet/shared — DTOs e tipos compartilhados
│   ├── tv-addon-types/   # @claquet/tv-addon-types
│   ├── tv-addon-utils/   # @claquet/tv-addon-utils
│   ├── tv-addon-sdk/     # @claquet/tv-addon-sdk
│   └── tv-addon-testing/ # @claquet/tv-addon-testing
├── tv/
│   ├── core/             # Projeto Vite que empacota web/src/app/tv/page.tsx em bundle local 1:1
│   ├── tizen/            # App Samsung Tizen (.wgt)
│   ├── webos/            # App LG webOS (.ipk)
│   └── androidtv/        # Referência do flavor Android TV (compilado via mobile/android)
├── mobile/               # Capacitor (flavors Android Mobile e Android TV + workflow iOS .ipa)
├── releases/             # Binários locais organizados por versão (releases/vX.X.X/)
├── scripts/              # Utilitários de setup, dev, migrations e build do bundle TV
└── docs/                 # Documentação técnica (CLERK.md, RESEND.md, CLAQUET_TV_ADDONS.md)
```

## Principais Comandos

```bash
# Desenvolvimento local (backend + frontend)
npm run dev

# Build dos pacotes compartilhados e build completo (Vercel)
npm run build:packages
npm run build

# Typecheck
npx tsc --noEmit -p backend/tsconfig.build.json
npx tsc --noEmit -p web/tsconfig.json

# Compilar bundle local 1:1 das Smart TVs (atualiza tv/tizen, tv/webos e mobile/android/app/src/tv/assets/public)
npm run build:tv

# Testes
npm test
```

## Empacotamento Nativo (`releases/vX.X.X/`)
- **LG webOS (`.ipk`):** `npx --yes -p @webos-tools/cli ares-package tv/webos -o releases/vX.X.X`
- **Samsung Tizen (`.wgt`):** `tizen package -t wgt` a partir de `tv/tizen/` (suportado via Docker `ghcr.io/georift/install-jellyfin-tizen:latest`)
- **Android TV & Mobile (`.apk`):** em `mobile/android`, `./gradlew assembleTvDebug assembleMobileDebug` (JDK 17 + Android SDK)
- **iOS (`.ipa`):** GitHub Actions manual em `.github/workflows/build-ios-ipa.yml`

## Add-ons Padrão do Claquet TV+
- **FenixFlix**, **King Cine**, **SubDL** (legendas PT-BR) e **Streailer** (trailers/recaps PT-BR).
