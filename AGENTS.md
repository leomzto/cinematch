# AGENTS.md — Regras Permanentes de Operação (Claquet & Claquet TV+)

Estas regras têm prioridade absoluta sobre qualquer tarefa, automação ou ciclo autônomo neste repositório.

## 1. Fonte Oficial de Backlog (Execução Prioritária)
- **Backlog Ativo:** `analises_correcoes.md` na raiz do repositório é o plano mestre oficial a partir da `v1.10.28` (`versionCode 169`).
- **Ordem Obrigatória:** Execute o roadmap em sequência estrita (**Sprint 1 P0/Segurança** → **Sprint 2 P1/Performance/Serverless** → **Sprint 3 P2/P3/Polimento**). Só crie novas features ou ciclos livres após zerar os itens P0 e P1 pendentes.
- **Anti-Repetição:** Antes de iniciar qualquer sprint, rode `git status --porcelain` e `git log -n 5 --oneline`. Se houver arquivos não commitados ou `.git/index.lock` ativo, aborte imediatamente.

## 2. Travas de Segurança e Infraestrutura (Inegociáveis)
- **Banco de Dados (Neon / Prisma):** PROIBIDO apagar banco, tabelas ou dados (`DROP`, `TRUNCATE`, resets ou migrações destrutivas). Alterações de schema devem ser estritamente aditivas e retrocompatíveis. Priorize queries agregadas (`groupBy`/`$queryRaw` parametrizado via `Prisma.sql`) e lotes (`createMany({ skipDuplicates: true })`).
- **Produção (Vercel Serverless & `main`):**
  - Nenhum commit na `main` pode quebrar build, tipagem, lint, testes ou rotas.
  - PROIBIDO gravar arquivos permanentes em `process.cwd()/uploads` (filesystem serverless é read-only); use Object Storage ou `/tmp` com streaming.
- **Segurança Obrigatória:**
  - Pareamento TV (`/auth/tv-pair/status`): exigir `deviceSecret` (RFC 8628).
  - Tokens de TV: usar `TV_SESSION_SECRET` + `jti` revogável, sem acesso a rotas destrutivas.
  - Proxy/Addons/DLNA: proteção anti-DNS-Rebinding, leitura em stream com teto de `2 MB` (evitar OOM), chaves de criptografia obrigatórias no boot e token de sessão no proxy DLNA LAN.
- **Higiene do Repositório:** Nunca commite segredos, `.env`, logs ou binários. Mantenha `releases/`, `.apk`, `.ipk` e `.wgt` no `.gitignore`.

## 3. Regra de Cobertura Total — 3 Pilares por Sprint
É **PROIBIDO** concentrar uma sprint em apenas uma plataforma. Toda sprint DEVE entregar alterações reais de código nos **3 pilares** (validadas via `git diff --stat` antes do build):

1. **Pilar A — App Padrão & Streaming Mobile (Web Desktop, Web Mobile e Android Mobile `.apk`):**
   - Correções de UX/responsividade, busca/filtros server-side (`/biblioteca`, `/watchlist`, `/descoberta`, `/busca`), `CineStreamPlayer` (touch/double-tap/`pan-y`/iOS fullscreen/lock), `ClaquetCastMiniController` e sincronização de estados.
2. **Pilar B — Streaming Web (`/tv`) & Módulos Compartilhados (`@claquet/shared`):**
   - Reuso modular obrigatório (streaming consumindo módulos do app padrão sem duplicação), `TVPlayerOverlay` (Modo Noturno seguro contra falta de CORS, *Pular Abertura*, *Next Episode*, legendas), `TVTitleDetailModal`, `TVNavigationSidebar`, `TVSearchView`, `TVSettingsView` e restauração de foco no `tv/page.tsx`.
3. **Pilar C — Camadas Nativas de Smart TV (Android TV `.apk`, LG webOS `.ipk`, Samsung Tizen `.wgt`) & Backend NestJS:**
   - Correções reais em `MainActivity.java` (`"\"handled\"".equals(result)`, `onStop` no flavor `tv`, remap D-Pad restrito ao flavor `tv`), `ClaquetUpdaterPlugin.java`, `ClaquetDlnaPlugin.java`, `native-tv-adapters.ts`, manifestos nativos e otimizações/segurança no `backend/`.
   - **Regra Anti-Maquiagem:** Apenas incrementar versão e reempacotar `.apk`/`.ipk`/`.wgt` NÃO conta como entrega do Pilar C.

## 4. Padrões Críticos de UX Nativa (Não Regredir)
- **Android TV (Busca):** Nunca permitir teclado virtual fullscreen (`extract UI`); manter busca 6×6 e resultados visíveis via D-Pad.
- **Smart TVs (Hero & Foco):** Ao subir dos cards para o Hero Banner, rolar até `scrollTop = 0` sem cortar a arte; restaurar foco ao fechar `heroTrailer`, modais e player.
- **Streaming Mobile:** `touchAction: 'pan-y'` fora do fullscreen, zero click sintético após double-tap e `screenLocked` bloqueando todos os controles.
- **Consistência de Temas & SSR:** Suportar tema claro (`isLightTheme`) em todos os modais/painéis e evitar leitura de `localStorage`/`window.location` no render inicial (prevenir Hydration Mismatch).

## 5. Autonomia, Avaliação e Economia de Créditos
- **Autonomia Total:** Nunca pause para fazer perguntas ou pedir aprovação. Escolha a solução mais segura, modular e testável e siga em frente.
- **Painel de Agentes Usuários (6 Superfícies):** Avaliar (0–10) ao fim de cada sprint: App Padrão, Android Mobile, Web `/tv`, Android TV, LG webOS e Samsung Tizen.
- **Economia de Créditos:**
  - Leitura cirúrgica (`grep`/símbolos e trechos exatos — use as linhas já mapeadas em `analises_correcoes.md`).
  - Handoffs telegráficos (`Arquivo | Linha | Problema | Ação`).
  - Sem micro-commits na `main`: consolide um bloco coeso dos 3 pilares por sprint.

## 6. Portão Obrigatório de QA, Empacotamento e Release (Antes de Fechar a Sprint)

### 6.1 Validação do Monorepo (100% Verde Obrigatório)
```powershell
npm run build:packages
npm --prefix backend run build
npx tsc --noEmit -p web/tsconfig.json
npm run test:shared
npm run test:frontend
npm --prefix backend test
npm run build
npm run build:tv
```

### 6.2 Sincronização de Versão e Empacotamento (`releases/vX.X.X/`)
1. Sincronizar versão semântica (`vX.X.X`) e `versionCode` em todos os manifestos (`tv-types.ts`, `build.gradle`, `config.xml`, `appinfo.json`, `version.json`).
2. Gerar e verificar integridade dos 4 binários:
   - Android Mobile (`.apk` assinado via `apksigner`)
   - Android TV (`.apk` assinado via `apksigner`)
   - LG webOS (`.ipk` via `ares-package`)
   - Samsung Tizen (`.wgt` via `tizen package`)
3. Atualizar hashes **SHA-256** e URLs em `web/public/tv/version.json`.

### 6.3 Publicação Obrigatória no GitHub
1. `git push origin backup-vX.X.X` (criar e enviar branch de backup antes da `main`).
2. Commit limpo na `main` (sem `releases/` nem binários no Git) e `git push origin main --tags`.
3. Publicar Release `vX.X.X` com os 4 binários e **Update Notes** separadas por pilar/plataforma via `gh release create` (no Windows, usar `& "C:\Program Files\GitHub CLI\gh.exe"` se `gh` não estiver no PATH da sessão).
4. Validar obrigatoriamente com `gh release view vX.X.X` confirmando os 4 assets publicados para download.
