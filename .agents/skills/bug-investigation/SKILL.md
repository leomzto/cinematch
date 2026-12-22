---
name: bug-investigation
description: >-
  Diagnóstico econômico de causa raiz e correção de bugs no Claquet / Claquet
  TV+ (Modo EXECUTAR ou somente diagnóstico sem editar arquivos). Quando usar:
  ao investigar erros, regressões, falhas de API/CORS, D-Pad ou player. Quando
  NÃO usar: para novas features (use feature-workflow) ou auditorias amplas de
  repositório (use code-audit).
---

# Workflow: Bug Investigation

## 1. Regras de Modo (Execução vs Somente Diagnóstico)
- **Modo `EXECUTAR` (padrão quando o usuário pede correção):**
  - Diagnostica a causa raiz, aplica correção mínima, valida com typecheck/teste e resume.
- **Modo `CONSULTORIA` (quando pede apenas diagnóstico/causa):**
  - **PROIBIDO** editar ou criar arquivos; entregue apenas causa raiz confirmada em código, evidências e correção recomendada.

## 2. Isolamento Econômico da Causa Raiz
1. Reproduza mentalmente ou via log/teste o sintoma exato informado pelo usuário.
2. **Passo 0 obrigatório:** leia `docs/contexto.md` e `.agents/skills/claquet-context/SKILL.md` (repassando briefing curto a subagentes, se houver) e busque diretamente o símbolo, rota HTTP ou componente onde o erro acontece.
3. Leia somente os trechos suspeitos ao longo do caminho crítico:
   - **Frontend / TV:** página (`web/src/app/`), componente (`web/src/components/`), cliente HTTP (`web/src/lib/api.ts`) ou adapter (`tv/core/src/`).
   - **Backend / Serverless:** `controller` → `service` → Prisma/cache/integração → `api/index.js` / `vercel.json`.
   - **Nativo Android / TV:** `mobile/android/app/src/main/java/br/com/cinematch/app/` (`MainActivity.java`, `ClaquetUpdaterPlugin.java`, `ClaquetDlnaPlugin.java`), `tv/tizen/config.xml`, `tv/webos/appinfo.json`.
4. Verifique armadilhas recorrentes do projeto antes de investigar módulos não relacionados:
   - **Cache GET (`web/src/lib/api.ts`):** `NON_CACHEABLE_GET_PREFIXES` deve incluir rotas dinâmicas de auth/sessão (`/auth`, `/coop`, `/discovery`, `/health`, `/notifications`).
   - **Chromium legado (LG webOS):** evitar `new Headers(undefined)`, CSS Grid moderno/`flex gap` e `backdrop-filter`; usar `Record<string, string>` e Flexbox com margens explícitas.
   - **CORS (`backend/src/common/cors.util.ts`):** validar suporte a `null`, `file://`, `capacitor://`, `https://localhost` e `http://localhost`.
   - **Auth na TV (`JwtAuthGuard` / `tv-auth-shim.tsx`):** verificar envio de `X-Claquet-Tv-Token` e fallback de storage (`inMemoryTvToken`, `localStorage`, `sessionStorage`, cookie).
   - **D-Pad (`useTVGridNavigation.ts`):** usar `getBoundingClientRect()` em wrappers `relative` (nunca `offsetLeft`/`offsetTop` puro) e isolar `scrollBox` (`data-tv-scroll-container="true"`).
   - **WebView Mobile (`MainActivity.java`):** confirmar reload/sync de cookies ao retornar do login no navegador externo.
   - **Auto-update Android (`TVUpdateModal.tsx` / `ClaquetUpdaterPlugin.java`):** checar fallback `/tv/version.json`, redirects 301/302 e `FileProvider`.

## 3. Correção Segura (Sem Quebrar Contratos)
1. Corrija a causa raiz de forma pontual, preservando:
   - Assinaturas de API (`/api/v1/*`)
   - Schemas/DTOs Zod
   - Dados existentes no banco Neon/PostgreSQL
2. Não mascare erros com `catch` vazio que oculte falhas reais de rede, auth ou banco.
3. Evite refatorações amplas fora do escopo do bug.

## 4. Teste de Regressão e Validação
1. Sempre que aplicável, adicione ou atualize um teste unitário/componente reproduzindo o cenário corrigido.
2. Execute os checks pertinentes:
   - Backend: `npx tsc --noEmit -p backend/tsconfig.build.json`
   - Frontend: `npx tsc --noEmit -p web/tsconfig.json`
   - Teste direcionado: `cd backend; npx jest <arquivo>` ou `cd web; npx vitest run <arquivo> --maxWorkers=4 --testTimeout=15000`
3. Se a correção tocar `/tv`, `tv/core/` ou `web/src/lib/api.ts`, execute:
   - `npm run build:tv`
4. **Trava obrigatória:** nunca execute `git commit`, `git push`, deploy ou instalação em TV sem autorização explícita.

## 5. Entrega e Passo Final
- **Passo Final obrigatório (no Modo `EXECUTAR`):** atualize `docs/contexto.md` se a correção alterar comportamento, contrato ou restrição conhecida.
- Informe claramente:
  - Causa raiz encontrada (arquivo + linha)
  - Correção aplicada (ou recomendada, em Modo `CONSULTORIA`)
  - Impacto em contratos/bancos/TVs verificado
  - Resultado exato dos checks e testes executados
  - Pendências ou passos manuais (se houver)
- Não altere arquivos fora do escopo do bug investigado.
