---
name: qa-and-release
description: >-
  Pipeline de QA completo (Jest backend, Vitest frontend, build do monorepo e
  empacotamento TV/Mobile em releases/vX.X.X/) e checklist de release
  Neon/Prisma/Vercel. Quando usar: antes de entregas importantes, geração de
  artefatos ou publicação de release. Quando NÃO usar: para testes unitários
  rápidos de uma única edição (use feature-workflow ou bug-investigation).
---

# Workflow: QA & Release

## Trava de Segurança Obrigatória
**NUNCA** execute `git commit`, `git push`, `prisma migrate deploy`, reset de banco, criação de release no GitHub ou instalação em Smart TV sem **autorização explícita do usuário**.

## 1. Pipeline de QA (Agrupado — Evite Rodar a Cada Pequena Edição)
0. **Passo 0 obrigatório:** leia `docs/contexto.md` para confirmar versão atual, módulos ativos e restrições antes de rodar checks ou empacotar.
1. **Pacotes e Typecheck:**
   - `npm run build:packages`
   - `npx tsc --noEmit -p backend/tsconfig.build.json`
   - `npx tsc --noEmit -p web/tsconfig.json`
2. **Suítes de Testes (Windows PowerShell):**
   - Shared: `npm run test:shared`
   - Backend (unitário): `cd backend; npx jest`
   - Backend (e2e, quando aplicável): `cd backend; npx jest --config jest-e2e.config.ts --runInBand`
   - Frontend (Vitest): `cd web; npx vitest run --maxWorkers=4 --testTimeout=15000`
3. **Build de Produção & Bundle TV:**
   - `npm run build` (valida compilação de `@claquet/shared`, `@claquet/tv-addon-*`, `@claquet/database`, `@claquet/backend` e `@claquet/web`)
   - `npm run build:tv` (atualiza `tv/tizen/`, `tv/webos/` e `mobile/android/app/src/tv/assets/public/` via Vite)

## 2. Checklist de Release (Somente Quando Autorizado)
1. **Working Tree & Segredos:**
   - Confira `git status -s` garantindo que `.env*`, keystores e binários em `releases/` não entrem no commit (`releases/.gitignore`).
   - Garanta `package-lock.json` sincronizado (`npm ci` limpo na Vercel).
2. **Alinhamento de Versão (`vX.X.X`):** confira e mantenha sincronizados:
   - `web/src/components/tv/tv-types.ts` (`CLAQUET_APP_VERSION`)
   - `web/public/tv/version.json` (`version`, `versionCode`, `apkUrl` TV/Mobile e `changelog`)
   - `mobile/android/app/build.gradle` (`versionCode` e `versionName`)
   - `tv/tizen/config.xml` (`version`)
   - `tv/webos/appinfo.json` (`version`)
3. **Neon/Prisma & Vercel:**
   - Valide schema com `npm run db:validate` e `npm run db:generate`.
   - Em produção na Vercel, `npm run build:vercel` executa `node scripts/migrate-deploy-safe.mjs && npm run build`.
   - Confira `vercel.json` (`outputDirectory: "web/.next"`, `includeFiles`) e `api/index.js`.
4. **Empacotamento Nativo em `releases/vX.X.X/`:**
   - **LG webOS (`.ipk`):**
     - `npx --yes -p @webos-tools/cli ares-package tv/webos -o releases/vX.X.X`
   - **Samsung Tizen (`.wgt`):**
     - `tizen package -t wgt` em `tv/tizen/` (via Docker `ghcr.io/georift/install-jellyfin-tizen:latest`)
   - **Android TV & Mobile (`.apk`):**
     - Em `mobile/android` (JDK 17 + Android SDK): `.\gradlew.bat assembleTvDebug assembleMobileDebug`
     - Copie para `releases/vX.X.X/Claquet-TV-vX.X.X-AndroidTV.apk` e `Claquet-vX.X.X-Android-Mobile.apk`.

## 3. Relatório Final e Passo Final
- **Passo Final obrigatório:** atualize `docs/contexto.md` (versão, histórico recente e restrições) após concluir validações ou releases autorizadas.
- Informe exatamente:
  - Comandos executados e status de saída
  - Contagens reais de testes/builds observadas
  - Caminhos exatos dos artefatos gerados em `releases/vX.X.X/`
  - Status do `git status -s` antes de qualquer commit autorizado
- Só reporte testes/builds como aprovados se executados após a última edição.
- Em caso de falha, registre o erro exato e os passos pendentes sem mascarar resultados.
