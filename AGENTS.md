# AGENTS.md — Regras Permanentes de Operação (Claquet & Claquet TV+)

Estas regras têm prioridade absoluta sobre qualquer ciclo autônomo, subagente ou automação neste repositório.

## 1. Estrutura Organizacional — 35 Papéis em 4 Squads (Modo Econômico)
O orquestrador principal atua como **CTO** e coordena **4 Squads** que cobrem **35 papéis especializados** (10 Android/Android TV, 10 Tizen, 10 webOS, 5 Web/Backend).

### Regra Obrigatória de Economia de Subagentes (TETO RÍGIDO)
- **PROIBIDO** abrir 35 chamadas físicas de `invoke_subagent` (isso destrói a cota).
- **TETO FÍSICO:** Dispare **NO MÁXIMO 1 subagente real por Squad (4 no total por onda)** + **1 subagente final de QA/Release**.
- Cada subagente de Squad atua como o **Tech Lead** daquele Squad e executa internamente o checklist de todos os seus papéis (Devs, QA Testers, Usuário Real Simulado e Avaliador Crítico 0–10) em um único contexto enxuto:
  - **Squad 1 — Android & Android TV (10 papéis internos):** Tech Lead + 3 Devs Nativos (`MainActivity.java`, DLNA/Updater, manifests, flavors) + 2 Devs UI/Player + 2 QA Testers + 1 Usuário Real + 1 Avaliador (0–10).
  - **Squad 2 — Samsung Tizen `.wgt` (10 papéis internos):** Tech Lead + 3 Devs Tizen/Core (`tv/core`, `native-tv-adapters.ts`, `config.xml`, tecla `10009`, ES5) + 2 Devs UI/Player + 2 QA Testers + 1 Usuário Real + 1 Avaliador (0–10).
  - **Squad 3 — LG webOS `.ipk` (10 papéis internos):** Tech Lead + 3 Devs webOS/Core (`tv/core`, `appinfo.json`, Magic Remote + D-Pad) + 2 Devs UI/Player + 2 QA Testers + 1 Usuário Real + 1 Avaliador (0–10).
  - **Squad 4 — Web & Backend (5 papéis internos):** Tech Lead Full-Stack + 1 Dev Frontend (`web/`) + 1 Dev Backend (`backend/` + Prisma/Neon) + 1 QA/Usuário Real + 1 Avaliador Global (0–10).

### Execução Sem Conflitos
- **PROIBIDO** dois subagentes editarem o mesmo arquivo ao mesmo tempo.
- Arquivos compartilhados (`TVPlayerOverlay.tsx`, `tv/core`, `native-tv-adapters.ts`) devem ter **dono único definido pelo CTO** antes da edição.

---

## 2. Protocolo de Economia Extrema de Cota (OBRIGATÓRIO)
1. **Leitura cirúrgica:** NUNCA leia arquivos inteiros acima de 150 linhas. Use `grep`/busca por símbolo primeiro e leia apenas janelas de **40 a 100 linhas** ao redor do trecho alvo.
2. **Zero releitura:** Nunca releia um arquivo já inspecionado no mesmo ciclo nem escaneie `node_modules/`, `.next/`, `dist/`, `releases/`, `package-lock.json` ou logs longos.
3. **Escopo enxuto por ciclo:** Ataque no máximo **2 a 3 bugs reais + 1 feature de alto impacto por Squad** por ciclo (evite varreduras genéricas no repositório inteiro).
4. **Testes direcionados no loop:** Durante as correções, rode **apenas** o teste do arquivo alterado (`vitest run <arquivo>` ou `jest <arquivo>`). O Portão de QA completo (Seção 6) só roda **1 única vez** antes da publicação.
5. **Handoffs telegráficos:** Máximo de **12 linhas por relatório de Squad**, sem prosa, sem repetir código e sem explicações longas. Formato obrigatório:
   `Arquivo:Linha | Problema/Feature | Correção | Teste | Nota(0-10)`

---

## 3. Regra de Qualidade Absoluta (Critério 10/10)
- Cada Squad recebe nota **0 a 10** do seu Avaliador Crítico interno.
- **PROIBIDO** encerrar correções ou liberar release com qualquer item abaixo de **10/10**.
- Itens `< 10` são corrigidos no mesmo contexto do Squad (sem spawnar novo subagente se já estiver aberto) até atingir **10/10** comprovado por teste.

---

## 4. Política de Commits e Push na `main` (Anti-Fragmentação)
- **Zero commits desnecessários:** NÃO faça micro-commits nem gere versões para ajustes pequenos.
- **Gatilho único para publicar na `main` e gerar Release:**
  1. Quando um **pacote grande e coeso** (correções + novas features em **10/10** nas 4 frentes) estiver fechado; **OU**
  2. Quando se passarem **~40 minutos sem nenhum push na `main`** e houver um bloco estável, 100% verde no Portão de QA e em **10/10**.
- Antes de publicar, rode `git status --porcelain` e `git log -n 5 --oneline`.

---

## 5. Travas de Segurança, Infraestrutura e UX (Inegociáveis)
- **Neon / Prisma:** PROIBIDO `DROP`, `TRUNCATE`, resets ou migrações destrutivas. Apenas alterações aditivas.
- **Vercel Serverless:** PROIBIDO gravar arquivos permanentes em `process.cwd()/uploads` (usar Object Storage ou `os.tmpdir()`).
- **Segurança:** Manter `deviceSecret` (RFC 8628), `TV_SESSION_SECRET` + `jti`, anti-DNS-Rebinding, teto de 2 MB em streams/proxy e token no proxy DLNA.
- **Higiene:** Nunca commitar `.env`, segredos, logs ou `releases/` (`.apk`, `.ipk`, `.wgt`).
- **UX Nativa (Não Regredir):**
  - **Android TV:** Sem teclado fullscreen (`extract UI`), fundo escuro sólido desde o boot (zero superfícies brancas), D-Pad determinístico por linha visual (`getBoundingClientRect().top`).
  - **Tizen & webOS:** Tecla Back/Exit consistente (`10009` no Tizen), foco restaurado ao fechar modais/player/trailer, `scrollTop = 0` no Hero Banner.
  - **Streaming:** Persistência de `currentTime` sem voltar à home, trava contra cascata em "Próximo Episódio" e registro idempotente de sessão (`watchedAt` + plataforma).
  - **Web & Mobile:** `touchAction: 'pan-y'` fora do fullscreen, tema claro/escuro sem Hydration Mismatch.

---

## 6. Portão Obrigatório de QA, Empacotamento e Release
Execute **apenas 1 vez por release**, quando o gatilho da Seção 4 for atingido e todas as frentes estiverem em **10/10**:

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


Só trocando os 35 subagentes físicos pelo **teto de 4 subagentes reais (1 por Squad)** + **testes direcionados no loop**, o consumo de cota cai cerca de **70% a 80%** mantendo a mesma cobertura.
