---
name: prompt-generation
description: >-
  Workflow do Modo GERAR PROMPT para transformar uma ideia em prompt técnico
  pronto para outra IA executar no CineMatch, sem alterar código.
---

# Workflow: Prompt Generation

**Regra estrita:** NÃO modifique código neste workflow.

1. Consulte `cinematch-project-context` para alinhar nomes de pacotes, módulos, regras de negócio e padrões reais.
2. Se necessário, faça apenas 1 busca direcionada para confirmar caminhos exatos de arquivos.
3. Redija o prompt técnico contendo exclusivamente:
   - Objetivo claro e escopo fechado.
   - Arquivos e módulos envolvidos.
   - Passos objetivos de implementação (sem código especulativo).
   - Critérios de aceitação e regras de negócio a preservar.
   - Comandos de teste/validação específicos.
   - Diretriz de baixo consumo de tokens e proibição de alterações fora de escopo.
