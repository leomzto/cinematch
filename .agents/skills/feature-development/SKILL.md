---
name: feature-development
description: >-
  Workflow para implementar ou evoluir funcionalidades específicas em módulos
  já existentes do CineMatch (Modo EXECUTAR).
---

# Workflow: Feature Development

1. Leia `cinematch-project-context` e localize apenas controller/service/DTO (backend) e página/componente/`lib/api.ts` (frontend) da feature.
2. Verifique impacto em regras de negócio existentes (ex.: N5/RF034, N7/S3, filtro de realities).
3. Implemente alterações cirúrgicas preservando compatibilidade e dados existentes.
4. Adicione ou atualize testes unitários nos specs do próprio módulo/rota.
5. Rode apenas as suítes afetadas (agrupadas em uma etapa) + `typecheck` ou `npm run build`.
6. Resuma o que mudou e o resultado exato dos testes.
