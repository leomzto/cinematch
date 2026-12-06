---
name: release-and-deploy
description: >-
  Checklist enxuto de preparação para release, migrations Neon/Prisma e build
  compatível com Vercel. Nunca executa commit, push ou deploy sem autorização.
---

# Workflow: Release and Deploy

**Trava de segurança:** nunca faça `git commit`, `git push`, `neon deploy` ou alterações destrutivas de banco sem solicitação explícita do usuário.

1. Verifique `git status -s` garantindo que `.env`, `.env.local` e `notas/` estejam fora do staging.
2. Valide schema/migrations (`npm run db:validate`) e rode `npm run build` + `npx tsc -p tsconfig.json`.
3. Confirme que `vercel.json` (`buildCommand`, `includeFiles`, `regions`) e `api/index.js` permanecem íntegros.
4. Apresente resumo curto pronto para aprovação de commit/push ou execute commit/push somente se autorizado pelo usuário.
