# Contexto Vivo — Claquet & Claquet TV+

> **Fonte única de verdade.** Leia no **Passo 0** antes de explorar o código e **atualize constantemente ao final de cada conversa/tarefa** (**Passo Final**), registrando alterações de código, decisões, preferências, builds, releases ou novas restrições.

## 1. Identidade e Versão Atual
- **Projeto:** **Claquet** (app principal) e **Claquet TV+** (experiência de streaming 10-foot UI).
- **Monorepo:** `claquet-monorepo` (`npm workspaces`: `backend`, `web`, `packages/*`, Node `>=22`).
- **Versão Atual:** **`v1.8.12`** (`versionCode 37` em `mobile/android/app/build.gradle`, `web/public/tv/version.json`, `web/src/components/tv/tv-types.ts`, `tv/tizen/config.xml` e `tv/webos/appinfo.json`).
- **Plataformas Suportadas:**
  - **Web / PWA:** Next.js `16.4.6` na Vercel (`web/`, `outputDirectory: "web/.next"`).
  - **API Backend:** NestJS `11.2.12` + Neon PostgreSQL (`backend/`, entrypoint serverless `api/index.js` → `backend/dist/serverless`).
  - **Android Mobile:** Capacitor (`mobile/android`, flavor `mobile`, `br.com.cinematch.app`).
  - **Android TV:** Capacitor com bundle local 1:1 (`mobile/android`, flavor `tv`, `br.com.claquet.tv`).
  - **Samsung Tizen & LG webOS:** apps empacotados locais 1:1 (`tv/tizen/*.wgt` e `tv/webos/*.ipk`) compilados a partir de `tv/core/` (`npm run build:tv`).
  - *(Workflow de iOS `.ipa` removido em `d61407d`.)*

## 2. Mapa de Funcionalidades Ativas
- **Claquet Web & Mobile (`web/` + `backend/`):** descoberta social de filmes/séries (`/descoberta`), watchlist, histórico, biblioteca, avaliação em 6 baldes de pipoca, gostei/não gostei, acompanhamento de episódios (`/series`), coleções, coop (`/coop`), sorteio, calendário, notificações e auth via Clerk (com reload automático na WebView Mobile ao voltar do navegador em `MainActivity.java`).
- **Claquet TV+ (`/tv` e apps empacotados):**
  - Bundle local estático gerado por `tv/core/vite.config.ts` a partir de `web/src/app/tv/page.tsx` (zero redirecionamento remoto).
  - Login na TV via **QR Code / 6 dígitos** (`tv-pairing.controller.ts` + `X-Claquet-Tv-Token`) e **Usuário/E-mail + Senha** (`POST /auth/tv-pair/password-login`).
  - **Add-ons padrão globais (`default-addons.service.ts`):** FenixFlix, King Cine (`king-cine.onrender.com`), SubDL (legendas PT-BR) e Streailer (trailers/recaps PT-BR).
  - **Sincronização bidirecional:** `/series` ↔ player do Claquet TV+ (progresso `>= 90%`/`ended` atualiza episódio e percentual).
  - **Auto-Updater Android (`TVUpdateModal.tsx` + `ClaquetUpdaterPlugin.java`):** consulta `/api/app-version?platform=tv|mobile` com fallback `/tv/version.json`.

## 3. Preferências e Regras Inegociáveis
- **Idioma e UI:** `pt-BR`; tokens CSS em `web/src/app/globals.css` (`--bg`, `--bg-elevated`, `--bg-muted`, `--border`, `--text`, `--text-muted`, `--primary`, `--gold`, `--star`, `--danger-text`) com paridade **Dark / Light / OLED**.
- **Regras de Negócio:** 6 baldes de pipoca (`1–3` = Não gostei, `4–6` = Gostei); N5/RF034/RF106 (Descoberta); N7/S3 (Classificação BR); `EXCLUDED_REALITY_VARIETY_WHERE` (sem realities).
- **Banco e Segurança:** nunca alterar nomes de tabelas/colunas do Neon sem `@@map`/`@map`; endpoints privados protegidos por `JwtAuthGuard` + `@CurrentUser().id`; nunca commitar `.env*`, keystores ou binários em `releases/`.
- **Travas:** nunca executar `git commit`, `git push`, `prisma migrate deploy`, reset de banco, criação de release ou instalação em TV sem ordem explícita.
- **Economia e Atualização Contínua:** ler `docs/contexto.md` no início (Passo 0), passar briefing curto a subagentes e atualizar `docs/contexto.md` ao final de toda conversa/entrega (Passo Final).

## 4. Histórico Recente de Alterações
- **`2026-12-22` (`v1.8.12`):** Sprint 4/5 Anti-Monofoco — `/stream/[id]` (Streaming Mobile) com `fetchPriority="high"`/`decoding="async"` no hero, `loading="lazy"`/`decoding="async"` nas miniaturas de episódios e `touch-manipulation` + `aria-current` nos cards de episódio; `MobileTopBar` e `MobileBottomNav` com `touch-manipulation` e `aria-current="page"`; `/conteudo/[id]` (App Padrão) com `fetchPriority="high"`/`decoding="async"` no hero e `loading="lazy"`/`decoding="async"` em 10 imagens abaixo da dobra; testes unitários em `tv-navigation-and-search.test.tsx`.
- **`2026-12-22` (`v1.8.11`):** Sprint 3/5 Anti-Monofoco — `PosterCard.tsx` (App Padrão) com `loading="lazy"`, `decoding="async"`, `touch-manipulation` e cleanup de timer long-press no unmount; `TVHeroBanner.tsx` (Web `/tv`) com botão `"Destaque anterior"`, `aria-current` nos indicadores e reset seguro de índice; `TVNavigationSidebar.tsx` com `aria-label` e `aria-current="page"`; cobertura unitária em `tv-navigation-and-search.test.tsx`.
- **`2026-12-22` (`v1.8.10`):** Sprint 2/5 Anti-Monofoco — `fetchPriority="high"` + `decoding="async"` nos Hero backdrops e `loading="lazy"` + `decoding="async"` nos pôsteres da Home (`web/src/app/page.tsx`), `decoding="async"` no card de Descoberta (`web/src/app/descoberta/page.tsx`), e `touch-manipulation` + `aria-pressed` nos controles de transporte do player (`CineStreamPlayer.tsx`).
- **`2026-12-21` (`v1.8.9`):** Sprint 1/5 Anti-Monofoco — reuso modular de `CLAQUET_STREAMING_CATALOG_SERVICES` (`web/src/lib/streaming-providers.ts`) entre App Padrão (`/stream`) e Web `/tv` (`tv-types.ts`); atalho `/` para foco instantâneo em `/busca`; `loading="lazy"` + `decoding="async"` em cards/logos de `/stream` e cobertura em `streaming-providers.test.ts`.
- **`2026-12-21` (`v1.8.8`):** Ciclo 2/5 — paridade LG webOS sem `flex-gap` em `RatingPopcornSelector.tsx` e `TVTitleDetailModal.tsx`; `aria-pressed` nos 6 baldes de pipoca e reações; exibição de duração (`runtimeMinutes`) e classificação BR (`effectiveBrAge`) + `decoding="async"` no backdrop de `TVTitleDetailModal.tsx`; teste unitário para `RatingPopcornSelector`.
- **`2026-12-21` (`v1.8.7`):** Ciclo 1/5 — paridade LG webOS sem `flex-gap` no HUD inferior de `TVPlayerOverlay.tsx`, `aria-label` nos controles de player (`Voltar do player`, `Voltar 15 segundos`, `Avançar 15 segundos`), `aria-pressed` no botão de legendas e `decoding="async"` na imagem de proteção OLED.
- **`2026-12-21` (`v1.8.6`):** Fase 4 Ciclo 3 — paridade LG webOS sem `flex-gap` em `TVUpdateModal.tsx` e `TVTrailerModal.tsx`; correção do typo `leopm` → `leomzto` em `mobile.apkUrl` de `web/public/tv/version.json`; teste automatizado de contrato entre `CLAQUET_APP_VERSION` e `version.json`; publicação das Releases `v1.8.5` e `v1.8.6` no GitHub via `gh`.
- **`2026-12-21` (`v1.8.5`):** Fase 4 Ciclo 2 — paridade LG webOS sem CSS Grid / `flex-gap` em `tv/page.tsx` (`streaming-bar`, `explore-grid`, `watchlist-grid`), `TVPlayerOverlay.tsx` e `TVSettingsView.tsx` (`settings-addons`, `settings-theme`); CTA `"Explorar Catálogo"` na Watchlist vazia; skeleton de largura fixa no Explore; foco automático D-Pad no erro de stream (`"Trocar Fonte"`).
- **`2026-12-21` (`v1.8.4`):** Fase 4 Ciclo 1 — botão focável `"Próximo destaque"` no `TVHeroBanner.tsx` para troca manual de destaques via D-Pad; ação `"Limpar busca e filtros"` no estado vazio do `TVSearchView.tsx`; paridade LG webOS sem `flex-gap` em `TVSearchView.tsx` e `TVProfileView.tsx`; `safe-area-inset-top` no `MobileTopBar` (`MobileBottomNav.tsx`).
- **`2026-12-21` (`v1.8.3`):** Fase 3 — encaminhamento nativo de teclas de mídia (`MEDIA_PLAY_PAUSE`, `MEDIA_PLAY`, `MEDIA_PAUSE`, `MEDIA_FAST_FORWARD`, `MEDIA_REWIND`, `MEDIA_STOP`) em `MainActivity.java` e suporte a `MediaStop` com confirmação de saída em `TVPlayerOverlay.tsx`; Hero Banner 10-foot UI (`fetchPriority="high"`, gêneros e badges `Dublado PT-BR`/`Leg. PT-BR`); paridade de espaçamento sem `flex-gap` no LG webOS em `TVHeroBanner.tsx`, `TVNavigationSidebar.tsx` e `TVTitleDetailModal.tsx`.
- **`2026-12-21` (`v1.8.2`):** Fase 2 — reuso de `TMDB_BR_STREAMING_PROVIDERS` entre app padrão e `TVSearchView`, estabilização de callbacks em `MediaRail`/`tv/page.tsx` para preservar `React.memo`, reset de `loadedMoreRef` para paginação contínua nos trilhos, substituição de `flex gap` por margens explícitas em `MediaRail` (LG webOS), cleanup de timer long-press e `decoding="async"` em `MediaCard`, remoção de props mortas (`onRemoveContinue`/`onMoveLeftToSidebar`/`onRemoveContinueItem`) e correção de URL em `version.json`.
- **`2026-12-21` (`v1.8.1`):** Correção P0.1 (`ClaquetWebView.java` + `bridge_layout_main.xml` + `MainActivity.java` + `TVSearchView.tsx` suprimindo IME/Extract UI na busca do Android TV e corrigindo `Backspace` físico), correção P0.2 (`TVHeroBanner.tsx` + `useTVGridNavigation.ts` garantindo `scrollTop = 0` ao retornar o foco ao Hero Banner/topo em todas as Smart TVs), testes automatizados Vitest para navegação/busca TV e atualização de `addons.spec.ts` para os 4 add-ons padrão.
- **`2026-12-16` (`v1.8.0` / `.agents`):** Consolidação de `.agents/skills/` de 12 para 6 skills (`claquet-context`, `feature-workflow`, `bug-investigation`, `ui-design-system`, `code-audit`, `qa-and-release`), atualização de `AGENTS.md` e criação de `docs/contexto.md` (não commitado).
- **`2026-12-16` (`d61407d`):** Remoção do workflow iOS `.github/workflows/build-ios-ipa.yml` e limpeza de tags antigas (mantidas `v1.7.5` e `v1.8.0`); criada branch `backup-1.8.0-stable`.
- **`2026-12-16` (`08d0a5a`):** Correção no `MainActivity.java` (reload da WebView Mobile ao retornar do login no navegador) + APK Mobile `v1.8.0` atualizado na release; `.wgt` `v1.8.0` instalado na Samsung TV.
- **`2026-12-16` (`aae942c`):** Definido `"outputDirectory": "web/.next"` em `vercel.json`.
- **`2026-12-16` (`4393f6b` / `f5524b2`):** Refatoração modular v1.8.0 (`apps/frontend` → `web/`, `apps/backend` → `backend/`, `tv/app` → `tv/core/`, `@cinematch/*` → `@claquet/*`, `packages/tv-addon-*`), criação de `releases/v1.7.5/` e `releases/v1.8.0/`, limpeza de `notas/`, `android-twa/` e `docs/` antigos, atualização do `README.md` e publicação da Release `v1.8.0`.
- **`2026-12-16` (`c9218b6`):** Release `v1.7.5` (paridade 1:1 Tizen/webOS/Android TV, King Cine, login QR + senha, busca Flexbox, `DPAD DOWN` pipoca/reação, confirmação ao sair do player com `BACK`, CORS `https://localhost`, fluidez 0ms); branch `backup-1.7.5-stable`.

## 5. Pontos de Atenção / Restrições Conhecidas
- **LG webOS (Chromium legado):** não aceita `new Headers(undefined)` (usar `Record<string, string>` em `web/src/lib/api.ts`), não suporta CSS Grid/`flex gap` de forma confiável (usar `flex flex-wrap` com margens), `backdrop-filter` causa lentidão (`tv/core/src/tv.css` desativa) e `tv/webos/appinfo.json` deve permanecer em `resolution: "1280x720"`.
- **Android TV / Mobile (`mobile/android`):** builds Gradle requerem JDK 17 (`C:\Program Files\Microsoft\jdk-17.0.21.103-hotspot`) e Android SDK (`%LOCALAPPDATA%\Android\Sdk`); CORS do backend (`cors.util.ts`) deve manter `https://localhost` e `http://localhost` liberados.
- **D-Pad & Cache TV:** `useTVGridNavigation.ts` deve usar `getBoundingClientRect()` (nunca `offsetLeft`/`offsetTop` dentro de `MediaCard` `relative`); `NON_CACHEABLE_GET_PREFIXES` em `api.ts` deve manter `/auth` para não travar polling do QR Code.
- **Keystores:** cópias de segurança salvas fora do repo em `C:\Users\leopm\Desktop\Claquet-Keystores-Backup\` (`claquet-release.jks` e `android.keystore`).
