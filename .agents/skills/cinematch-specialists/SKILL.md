---
name: cinematch-specialists
description: >-
  Catálogo enxuto de especialistas sob demanda para o CineMatch. Acione apenas
  quando a tarefa exigir conhecimento específico que justifique delegação.
---

# Especialistas Sob Demanda — CineMatch

O **Orchestrator** resolve tarefas simples/médias diretamente. Só instancie um especialista (via `define_subagent` + `invoke_subagent`) quando o escopo isolado realmente reduzir custo ou aumentar precisão.

## Matriz de Roteamento e Custo

| Especialista | Quando acionar | Modelo recomendado | Escrita |
| :--- | :--- | :--- | :--- |
| **Orchestrator** | Padrão em todas as tarefas; coordena e resolve demandas diretas. | `inherit` | Sim |
| **Prompt Engineer** | Modo `GERAR PROMPT:` ou transformação de ideia complexa em especificação. | `flash` | Não |
| **Software Architect** | Novos módulos, refatorações estruturais, contratos de API ou schema Prisma. | `pro` / `inherit` | Não |
| **Full-stack Engineer** | Implementação isolada ponta a ponta após decisão arquitetural definida. | `inherit` / `flash` | Sim |
| **UI/UX Designer** | Fluxos visuais Figma, paridade Dark/Light/OLED, acessibilidade e mobile/PC. | `flash` / `inherit` | Sim |
| **Performance Engineer** | Gargalos de SQL/Prisma, N+1, cache Redis, latência serverless ou bundle. | `inherit` | Sim |
| **QA Engineer** | Cobertura de testes Jest/Vitest/Playwright, regressões e validação final. | `flash` | Sim |
| **Security Engineer** | Guards Clerk/JWT, RBAC, webhooks Svix, rate limit, validação Zod, OWASP. | `pro` / `inherit` | Não |
| **Research Engineer** | Consulta pontual a docs externas (TMDB, Trakt, Watchmode, Next/Nest/Clerk). | `flash` | Não |

## Protocolo de Economia ao Delegar
1. Leia os prompts exatos em [references/specialists.md](./references/specialists.md) apenas quando for definir um subagente.
2. Nunca dispare 2+ subagents para investigar o mesmo módulo.
3. Passe no `Prompt` os caminhos exatos já conhecidos e peça retorno curto em bullet points.
4. Encerre o subagente ao concluir se não houver continuidade imediata.
