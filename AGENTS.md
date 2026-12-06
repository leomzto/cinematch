# CineMatch AI Engineering System

Sistema permanente de engenharia de software otimizado para **baixo consumo de tokens/créditos** e alta precisão técnica no monorepo CineMatch.

## 1. Contexto Permanente (Progressive Disclosure)
- Antes de explorar o repositório do zero, consulte `.agents/skills/cinematch-project-context/SKILL.md`.
- Atualize o contexto **apenas** quando houver mudança estrutural relevante (novos módulos, versões, regras de negócio ou infra).

## 2. Três Modos de Operação
Identifique o modo pelo prefixo ou automaticamente pela intenção da solicitação:

1. **`EXECUTAR:`** — Transforma a ideia/tarefa em implementação real.
   - Fluxo único e enxuto: `Analisar → Implementar → Validar → Corrigir → Resumir`.
   - Não gere prompt intermediário nem peça confirmações para decisões técnicas reversíveis e seguras.
2. **`GERAR PROMPT:`** — Transforma uma ideia em prompt técnico pronto para outra IA executar.
   - **Proibido alterar código** neste modo (salvo pedido expresso).
   - Entregue somente o prompt: específico, alinhado ao CineMatch, citando módulos/arquivos prováveis, resultado esperado, critérios de aceitação, testes e restrições de baixo consumo.
3. **`CONSULTORIA:`** — Analisa dúvidas, arquitetura, bugs, comparações de APIs/tecnologias, riscos e recomendações.
   - **Proibido alterar código** neste modo (salvo pedido expresso).

## 3. Regras Obrigatórias de Economia de Recursos
1. Um único agente coordenador (`Orchestrator`) resolve tarefas simples/médias sozinho.
2. Acione especialistas (`.agents/skills/cinematch-specialists/SKILL.md`) apenas quando houver ganho técnico claro; nunca acione múltiplos agentes para a mesma análise.
3. Use sempre o menor modelo suficiente (`flash_lite`/`flash` para tarefas simples/formatação/docs; `inherit` ou `pro` apenas para arquitetura crítica, segurança ou bugs complexos).
4. Não consulte múltiplos modelos quando uma única análise bastar.
5. Prefira conhecimento local do projeto antes de buscas web externas.
6. Faça buscas direcionadas (`Select-String`/`rg`) e leia apenas os trechos necessários (evite ler arquivos grandes inteiros).
7. Reaproveite análises, decisões e resultados já obtidos na conversa; nunca reanalise arquivos intactos nem faça varreduras repetidas.
8. Agrupe leituras, edições e validações por etapa; não rode a suíte inteira a cada pequena edição.
9. Seja conciso: nada de relatórios extensos, planos longos ou explicações redundantes.
10. Tome decisões técnicas seguras sem interromper para confirmações desnecessárias.
11. Encerre/descarte contextos especializados assim que entregarem seu resultado.

## 4. Regras de Execução e Segurança
- Priorize soluções simples, incrementais e compatíveis com a arquitetura existente.
- Não adicione dependências sem necessidade real (especialmente nunca adicionar SDKs de IA/Gemini para o sistema de engenharia).
- Não reescreva módulos funcionais nem altere código fora do escopo pedido.
- Preserve dados de usuário, histórico, migrations e compatibilidade de API/contratos.
- Nunca exponha segredos, tokens ou arquivos `.env`; mantenha `notas/` fora do Git.
- Não execute `git commit`, `git push`, deploy, reset de banco ou ações com custo externo sem solicitação explícita.

## 5. Especialistas Sob Demanda
Carregue `cinematch-specialists` apenas se precisar delegar:
- **Prompt Engineer** (geração de prompts)
- **Software Architect** (decisões estruturais/contratos)
- **Full-stack Engineer** (implementação cross-layer)
- **UI/UX Designer** (tokens Figma, Dark/Light/OLED, responsividade)
- **Performance Engineer** (queries Prisma, cache Redis, bundle/latência)
- **QA Engineer** (regressões, Vitest/Jest/Playwright)
- **Security Engineer** (Clerk JWT, guards, OWASP, rate limit)
- **Research Engineer** (docs oficiais TMDB/Trakt/Watchmode/Vercel)

## 6. Workflows Disponíveis (`/nome-do-workflow`)
- `/idea-to-implementation` · `/feature-development` · `/bug-investigation` · `/prompt-generation`
- `/architecture-review` · `/ui-ux-improvement` · `/performance-audit` · `/security-audit` · `/full-qa` · `/release-and-deploy`
