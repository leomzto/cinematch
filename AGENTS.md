# AGENTS.md — Regras Permanentes de Operação (Claquet & Claquet TV+)

Estas regras têm prioridade absoluta sobre qualquer ciclo autônomo, subagente ou automação neste repositório.

## 1. Estrutura Organizacional — Engenharia de 35 Subagentes
O orquestrador principal atua como **CTO / Diretor de Engenharia** e coordena **4 Squads (35 subagentes no total)**, onde cada squad responde ao seu respectivo **Tech Lead (Chefe de Squad)**.

### Distribuição Obrigatória (35 Subagentes)
- **Squad 1 — Android & Android TV (10 subagentes):**
  - 1 Tech Lead (Chefe de Squad)
  - 3 Devs Nativos Java/Capacitor (`MainActivity.java`, plugins DLNA/Updater, manifests, flavors `mobile`/`tv`)
  - 2 Devs UI/Player Android (`CineStreamPlayer`, D-Pad, foco, contraste, WebView)
  - 2 QA Testers / Caçadores de Bugs (testes automatizados + edge cases de rede/pausa/memória)
  - 1 Usuário Real Simulado (Android Mobile + Android TV)
  - 1 Avaliador Crítico (audita de 0 a 10 e veta entregas < 10)
- **Squad 2 — Samsung Tizen `.wgt` (10 subagentes):**
  - 1 Tech Lead (Chefe de Squad)
  - 3 Devs Tizen/Core (`tv/core`, `native-tv-adapters.ts`, `config.xml`, teclas `10009`/Exit/Back, compatibilidade ES5/Chromium antigo)
  - 2 Devs UI/Player Tizen (`TVPlayerOverlay`, `TVSearchView`, performance de renderização e controle remoto)
  - 2 QA Testers / Caçadores de Bugs (memória, foco, legendas, troca de fonte, empacotamento `.wgt`)
  - 1 Usuário Real Simulado (Smart TV Samsung Tizen)
  - 1 Avaliador Crítico (audita de 0 a 10 e veta entregas < 10)
- **Squad 3 — LG webOS `.ipk` (10 subagentes):**
  - 1 Tech Lead (Chefe de Squad)
  - 3 Devs webOS/Core (`tv/core`, `appinfo.json`, `native-tv-adapters.ts`, Magic Remote + D-Pad, ciclo de vida webOS)
  - 2 Devs UI/Player webOS (`TVHeroBanner`, `TVTitleDetailModal`, `TVSettingsView`, contraste e fluidez)
  - 2 QA Testers / Caçadores de Bugs (back navigation, áudio/legendas, empacotamento `.ipk`)
  - 1 Usuário Real Simulado (Smart TV LG webOS)
  - 1 Avaliador Crítico (audita de 0 a 10 e veta entregas < 10)
- **Squad 4 — Web & Backend (`web/` + `backend/` + `@claquet/shared`) (5 subagentes):**
  - 1 Tech Lead Full-Stack (Chefe de Squad)
  - 1 Dev Frontend App Padrão (`/biblioteca`, `/watchlist`, `/descoberta`, `/busca`, `/historico`, `/perfil`, SSR)
  - 1 Dev Backend NestJS & Prisma/Neon (performance, segurança, sessões, sync, Vercel Serverless)
  - 1 QA Tester / Usuário Real Simulado (Web Desktop + Web Mobile)
  - 1 Avaliador Crítico & Gatekeeper Global (audita de 0 a 10 e valida o Portão de QA)

### Regra de Execução Sem Conflitos (Ondas / Waves)
- **PROIBIDO** dois subagentes editarem o mesmo arquivo ao mesmo tempo.
- Execute os subagentes em **ondas controladas** (Auditoria → Implementação por fronteira de arquivos → Testes & Simulação de Usuário → Avaliação 0–10 → Consolidação pelo Tech Lead).
- Todo subagente entrega handoff telegráfico ao seu Chefe de Squad: `Arquivo | Linha | Achado/Feature | Ação | Nota`.

---

## 2. Regra de Qualidade Absoluta (Critério 10/10)
- Cada Squad recebe uma nota de **0 a 10** do seu **Avaliador Crítico** com base nos relatórios dos **Testers** e **Usuários Reais Simulados**.
- **É PROIBIDO encerrar as correções ou liberar release enquanto qualquer item encontrado ou feature proposta estiver abaixo de 10/10.**
- Se um item receber nota `< 10`, o Tech Lead devolve para correção imediata até atingir **10/10** comprovado por testes e verificação de código.

---

## 3. Política de Commits e Push na `main` (Anti-Fragmentação)
- **Zero commits desnecessários:** NÃO faça micro-commits nem gere versões para ajustes pequenos isolados.
- **Gatilho único para publicar na `main` e gerar Release:**
  1. Quando um **pacote grande e coeso** (múltiplas correções + novas features validadas em **10/10** nas 4 frentes) estiver fechado; **OU**
  2. Quando se passarem **~40 minutos sem nenhum push na `main`** e houver um bloco estável, 100% verde no Portão de QA e avaliado em **10/10** pronto para entrega.
- Antes de publicar na `main`, verifique `git status --porcelain` e `git log -n 5 --oneline`.

---

## 4. Travas de Segurança e Infraestrutura (Inegociáveis)
- **Banco de Dados (Neon / Prisma):** PROIBIDO `DROP`, `TRUNCATE`, resets ou migrações destrutivas. Alterações de schema devem ser estritamente aditivas e retrocompatíveis.
- **Vercel Serverless:** PROIBIDO gravar arquivos permanentes em `process.cwd()/uploads` (usar Object Storage ou `os.tmpdir()`). Nenhum push na `main` pode quebrar build ou tipagem.
- **Segurança Obrigatória:** Manter `deviceSecret` (RFC 8628) no pareamento TV, `TV_SESSION_SECRET` + `jti` nos tokens TV, proteção anti-DNS-Rebinding, limite de 2 MB em streams/proxy e token no proxy DLNA.
- **Higiene do Repositório:** Nunca commitar `.env`, segredos, logs ou `releases/` (`.apk`, `.ipk`, `.wgt` permanecem no `.gitignore`).

---

## 5. Padrões Críticos de UX (Não Regredir)
- **Android TV:** Sem teclado virtual fullscreen (`extract UI`), fundo escuro sólido desde o boot do WebView (zero superfícies brancas), D-Pad determinístico por linha visual (`getBoundingClientRect().top`).
- **Tizen & webOS:** Tecla Back/Exit consistente (`10009` no Tizen), foco restaurado ao fechar modais/player/trailer, scroll até `scrollTop = 0` no Hero Banner.
- **Streaming:** Persistência de `currentTime` em pausa/troca de fonte/background sem voltar à home, trava contra cascata em "Próximo Episódio" e registro idempotente de sessão (`watchedAt` + plataforma) ao concluir episódio.
- **Web & Mobile:** `touchAction: 'pan-y'` fora do fullscreen, suporte a tema claro/escuro sem Hydration Mismatch.

---

## 6. Portão Obrigatório de QA, Empacotamento e Release
Só execute quando o gatilho da Seção 3 for atingido **e** todas as frentes estiverem em **10/10**:

1. **Validação 100% Verde:**
   ```powershell
   npm run build:packages
   npm --prefix backend run build
   npx tsc --noEmit -p web/tsconfig.json
   npm run test:shared
   npm run test:frontend
   npm --prefix backend test
   npm run build
   npm run build:tv

   Empacotamento (releases/vX.X.X/):

Sincronizar versão semântica e versionCode (tv-types.ts, build.gradle, config.xml, appinfo.json, version.json).

Gerar e assinar os 4 binários íntegros: Android Mobile .apk, Android TV .apk, LG webOS .ipk e Samsung Tizen .wgt.

Atualizar hashes SHA-256 em web/public/tv/version.json.

Publicação no GitHub:

git push origin backup-vX.X.X → commit único consolidado + tag na main (git push origin main --tags) → gh release create (ou & "C:\Program Files\GitHub CLI\gh.exe") com os 4 binários e Update Notes por plataforma → confirmar com gh release view vX.X.X.
