---
name: full-qa
description: >-
  Workflow para validação completa de regressões (Jest backend, Vitest frontend
  e build do monorepo) antes de entregas importantes no CineMatch.
---

# Workflow: Full QA

1. Evite rodar antes de concluir todas as edições planejadas.
2. Execute em paralelo ou sequência agrupada:
   - Backend: `cd apps/backend; npx jest`
   - Frontend: `cd apps/frontend; npx vitest run --maxWorkers=4 --testTimeout=15000`
3. Se todas as suítes passarem, rode `npm run build` na raiz (e `npx tsc -p tsconfig.json` se `api/index.ts` ou configs raiz foram tocados).
4. Se houver falhas, corrija pontualmente e re-execute primeiro o teste que falhou antes da checagem final.
5. Relate somente contagens exatas observadas e erros encontrados.
