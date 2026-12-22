---
name: feature-workflow
description: >-
  Workflow único para implementar novas funcionalidades ou evoluir módulos já
  existentes no Claquet e no Claquet TV+ (Modo EXECUTAR). Quando usar: ao criar
  ou alterar features em web/, backend/, packages/ ou tv/core/. Quando NÃO usar:
  para bugs isolados (use bug-investigation), auditorias somente leitura (use
  code-audit) ou ajustes puramente visuais (use ui-design-system).
---

# Workflow: Feature Development (Claquet & Claquet TV+)

## 1. Mapeamento Mínimo (Economia de Tokens)
1. **Passo 0 obrigatório:** leia `docs/contexto.md` e `.agents/skills/claquet-context/SKILL.md` antes de buscar arquivos; se delegar a subagentes, passe um briefing curto e filtrado no prompt de cada um.
2. Localize apenas os arquivos do fluxo alvo usando `Select-String` ou `rg`:
   - Contratos/DTOs compartilhados: `packages/shared/src/` ou `packages/tv-addon-*/src/`
   - Banco de dados: `packages/database/prisma/schema.prisma`
   - Backend: `backend/src/modules/<modulo>/` (`*.controller.ts`, `*.service.ts`, `*.dto.ts`)
   - Frontend / Claquet TV+: `web/src/lib/api.ts`, `web/src/lib/cinestream-api.ts`, `web/src/app/`, `web/src/components/`
   - Empacotamento TV: `tv/core/src/`, `tv/core/vite.config.ts`
3. Leia somente os trechos necessários (`StartLine`/`EndLine`), evitando ler arquivos extensos por completo.

## 2. Plano Curto e Regras de Preservação
Antes de editar, defina a solução mais simples compatível com Zod, Prisma, guards NestJS e tokens CSS existentes:
- **Dados e contratos:**
  - Preserve dados de usuários, histórico, watchlist e compatibilidade das rotas `/api/v1/*`.
  - Se alterar `packages/database/prisma/schema.prisma`, preserve nomes existentes no Neon (`@@map` / `@map`) e nunca execute reset de banco.
  - Endpoints privados devem usar `@UseGuards(JwtAuthGuard)` e filtrar sempre por `@CurrentUser().id`.
- **Regras de negócio obrigatórias:**
  - N5/RF034/RF106 (Descoberta)
  - N7/S3 (Classificação indicativa BR)
  - `EXCLUDED_REALITY_VARIETY_WHERE` (sem realities no catálogo)
  - Escala de 6 baldes de pipoca (`MAX_RATING_BUCKETS = 6`)
- **Claquet TV+ (`/tv`):**
  - Garanta funcionamento em origem empacotada (`file://`, `capacitor://`, `https://localhost`).
  - Mantenha zero redirecionamento remoto para `/tv` e navegação completa por D-Pad (`useTVGridNavigation.ts`).
  - Garanta compatibilidade Flexbox com Chromium legado (LG webOS) e zero `backdrop-filter`.
- **Dependências:** não adicione novas dependências npm sem necessidade real comprovada.

## 3. Implementação Cirúrgica
1. Implemente respeitando a ordem de dependências:
   - `packages/*` → `backend/` → `web/` → `tv/core/`.
2. Não reescreva módulos funcionais fora do escopo solicitado.
3. Mantenha todos os textos da UI, validações Zod e mensagens de erro em Português do Brasil (`pt-BR`).
4. Evite duplicar lógica entre Claquet Web (`/series`, `/watchlist`, `/stream`, `/perfil`) e Claquet TV+ (`/tv`):
   - Centralize helpers em `web/src/lib/` ou `packages/shared/`.
5. Se criar nova variável de ambiente, registre-a em `backend/src/config/env.schema.ts` com fallback seguro quando opcional.

## 4. Validação Direcionada
1. Se alterou `packages/*`, compile primeiro:
   - `npm run build:packages`
2. Rode typecheck apenas dos workspaces afetados:
   - Backend: `npx tsc --noEmit -p backend/tsconfig.build.json`
   - Frontend: `npx tsc --noEmit -p web/tsconfig.json`
3. Rode apenas os testes do módulo alterado:
   - Backend: `cd backend; npx jest <caminho-ou-padrao>`
   - Frontend: `cd web; npx vitest run <caminho> --maxWorkers=4 --testTimeout=15000`
4. Se alterou `/tv`, `web/src/components/tv/` ou `web/src/lib/api.ts`, rode:
   - `npm run build:tv` (atualiza `tv/tizen/`, `tv/webos/` e `mobile/android/app/src/tv/assets/public/`).
5. **Trava obrigatória:** nunca execute `git commit`, `git push`, `prisma migrate deploy` ou instalação em TV sem solicitação explícita.

## 5. Entrega e Passo Final
- **Passo Final obrigatório:** atualize `docs/contexto.md` com o novo estado (módulos alterados, regras ou restrições) mantendo o arquivo enxuto.
- Resuma de forma concisa:
  - Arquivos alterados (com caminhos reais)
  - Comportamento implementado
  - Resultado exato dos checks e testes executados
