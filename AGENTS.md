# AGENTS.md — Regras Permanentes de Operação

Estas regras têm prioridade absoluta sobre qualquer tarefa, refatoração ou ciclo autônomo neste repositório.

## 1. Travas de Segurança (Inegociáveis)
- **Banco de Dados (Neon):** PROIBIDO apagar banco, tabelas ou dados de produção. Nunca execute `DROP`, `TRUNCATE`, resets ou migrações destrutivas. Alterações de schema devem ser estritamente aditivas e retrocompatíveis.
- **Produção (Vercel & `main`):** Nenhum commit na `main` pode quebrar build, tipagem, lint, variáveis de ambiente ou rotas em produção. Se qualquer validação falhar, corrija ou reverta antes de commitar.
- **Backup + Release Obrigatória na `main`:** Todo commit na `main` exige obrigatoriamente:
  1. Criação prévia da branch de segurança `backup-vX.X.X`.
  2. Versão `vX.X.X` sincronizada em todas as plataformas (Web, Android Mobile, Android TV, Tizen e webOS).
  3. Publicação da Release `vX.X.X` contendo os downloads atualizados e íntegros de **Android Mobile (`.apk`)**, **Android TV (`.apk`)**, **webOS (`.ipk`)** e **Tizen (`.wgt`)**.
  4. Descrição da Release com **Update Notes** estruturadas (Novidades, Correções, Melhorias de Performance/UX e Arquivos Disponíveis).
- **Higiene do Repositório:** Nunca commite segredos, `.env`, logs de debug, arquivos temporários ou binários soltos fora do fluxo oficial de release.

## 2. Arquitetura, Modularidade e Plataformas
- **Escopo Multiplataforma:** Toda alteração deve preservar compatibilidade e comportamento nativo em **Web (Vercel)**, **Tizen (`.wgt`)**, **webOS (`.ipk`)**, **Android Mobile (`.apk`)** e **Android TV (`.apk`)**.
- **Reuso Obrigatório:** O módulo de streaming DEVE reutilizar módulos compartilhados do app padrão (estado, serviços/APIs, autenticação, utilitários, tokens e componentes base). Não duplique lógica entre app padrão e streaming.
- **Código Limpo:** Sempre remova duplicatas, imports não utilizados, arquivos órfãos e código morto ao tocar em um módulo.
- **Regras Críticas de UX Nativa (TV & Mobile):**
  - **Android TV (Busca):** Nunca permitir teclado virtual em modo fullscreen (`extract UI`) cobrindo a busca/resultados; manter campo de entrada e resultados visíveis e navegáveis por D-Pad.
  - **Smart TVs (Foco & Hero Banner):** Ao retornar o foco dos cards para o Hero Banner/topo, garantir scroll completo até o topo (`scrollTop = 0`) sem cortar a arte ou limitar a exibição apenas às caixas de texto.
  - **Navegação Nativa:** Garantir foco espacial visível, botão Voltar (Back) previsível e fluidez de resposta em dispositivos de TV.

## 3. Autonomia e Coordenação Multiagente
- **Execução Autônoma:** Não pause para fazer perguntas ou pedir confirmação. Em ambiguidades técnicas, escolha a opção mais segura, modular e testável e prossiga.
- **Qualidade de Streaming:** Em fluxos de descoberta, carrosséis, busca, detalhes e player, adote padrões de fluidez, clareza e ergonomia equivalentes a Netflix, Amazon Prime Video e Paramount+.
- **Validação por Agentes Usuários:** Antes de novas features, priorize estabilidade, correção de travamentos e fricções apontadas nas avaliações dos Agentes Usuários consolidadas pelo Agente Observador.

## 4. Economia Estrita de Créditos
- **Leitura Cirúrgica:** Use buscas por símbolo/`grep` e leia apenas os trechos necessários; evite carregar arquivos extensos por completo sem necessidade.
- **Handoffs Compactos:** Comunicação entre subagentes deve ser telegráfica (`Arquivo | Linha | Problema | Ação`), sem explicações redundantes.
- **Consolidação por Sprint:** Como cada commit na `main` exige empacotamento completo e publicação de Release, nunca faça micro-commits isolados na `main`; agrupe melhorias coesas em sprints e use typecheck/testes rápidos durante o desenvolvimento.
- **Progresso Garantido:** Feche cada sprint validada com `backup-vX.X.X` -> commit na `main` -> Release `vX.X.X` publicada para não perder trabalho quando os créditos expirarem.

## 5. Portão Obrigatório Antes de Commitar na `main`
1. Zero alterações destrutivas no Neon.
2. Typecheck, lint, testes automatizados e build Web/Vercel 100% verdes.
3. Nenhuma regressão nos fluxos de Android TV, Android Mobile, Tizen e webOS.
4. Sem código morto ou duplicado introduzido no diff.
5. Pacotes `.apk` (Mobile e TV), `.ipk` e `.wgt` gerados, atualizados e íntegros para a nova `vX.X.X`.
6. Branch `backup-vX.X.X` criada -> Commit + Tag `vX.X.X` na `main` -> Release `vX.X.X` publicada com os 4 downloads e Update Notes.
