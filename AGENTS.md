# AGENTS.md — Regras Permanentes de Operação

Estas regras têm prioridade absoluta sobre qualquer tarefa, refatoração ou ciclo autônomo neste repositório.

## 1. Travas de Segurança (Inegociáveis)
- **Banco de Dados (Neon):** PROIBIDO apagar banco, tabelas ou dados de produção. Nunca execute `DROP`, `TRUNCATE`, resets ou migrações destrutivas. Alterações de schema devem ser estritamente aditivas e retrocompatíveis.
- **Produção (Vercel & `main`):** Nenhum commit na `main` pode quebrar build, tipagem, lint, variáveis de ambiente ou rotas em produção. Se qualquer validação falhar, corrija ou reverta antes de commitar.
- **Backup + Release Obrigatória no GitHub:** Toda sprint fechada na `main` exige obrigatoriamente:
  1. `git push origin backup-vX.X.X`
  2. Versão `vX.X.X` sincronizada em todas as plataformas.
  3. `git push origin main --tags`
  4. Publicação via `gh release create` (ou `& "C:\Program Files\GitHub CLI\gh.exe"` no Windows se `gh` não estiver no PATH da sessão) anexando os 4 binários íntegros: **Android Mobile (`.apk`)**, **Android TV (`.apk`)**, **webOS (`.ipk`)** e **Tizen (`.wgt`)**, com **Update Notes** separadas por plataforma.
  5. Validação obrigatória com `gh release view vX.X.X` confirmando os 4 assets no GitHub.
- **Higiene do Repositório:** Nunca commite segredos, `.env`, logs ou arquivos temporários. Mantenha `releases/` e binários (`.apk`, `.ipk`, `.wgt`) no `.gitignore`.

## 2. Regra de Cobertura Total por Sprint (Proibido Deixar Plataformas Para Trás)
É **PROIBIDO** concentrar uma sprint apenas em Web/App Padrão ou apenas em TVs. Toda sprint DEVE entregar melhorias reais, visíveis e testáveis nos **3 pilares obrigatórios**:

1. **Pilar A — App Padrão & Streaming Mobile (Web Desktop, Web Mobile e Android Mobile `.apk`):**
   - Fluidez, UI/UX, responsividade, descoberta, busca, listas, player mobile, gestos/toque, estabilidade na Vercel e ajustes nativos do `.apk` Mobile.
2. **Pilar B — Streaming Web (`/tv`) & Módulos Compartilhados:**
   - Evolução da rota `/tv` no navegador (mouse, teclado e controle, padrão Netflix/Prime Video/Paramount+) e refatoração modular para que o streaming reutilize código do app padrão sem duplicação.
3. **Pilar C — Apps Nativos de Smart TV (Samsung Tizen `.wgt`, LG webOS `.ipk` e Android TV `.apk`):**
   - Evolução real na camada específica de cada TV: navegação D-Pad/foco espacial, teclas nativas do controle Samsung (Tizen), Magic Remote e botão Back (webOS), teclado/IME, DPI, performance e player nativo (Android TV).
   - **Regra Anti-Maquiagem:** Apenas mudar o número da versão e reempacotar `.wgt`, `.ipk` e `.apk` NÃO conta como atualização de TV. Toda sprint deve trazer melhoria concreta, correção ou paridade real no código das TVs.

### Trava de Verificação de Diff (Antes do Commit)
Antes de gerar builds, rode `git diff --stat` e valide:
- Houve melhoria real no **Pilar A**?
- Houve melhoria real no **Pilar B**?
- Houve melhoria real no **Pilar C** (cobrindo Android TV, Tizen e webOS)?
Se algum pilar estiver zerado, complete-o antes de fechar a sprint.

## 3. Arquitetura, Modularidade e Padrões Nativos
- **Reuso Obrigatório:** O módulo de streaming (Mobile, Web `/tv` e Smart TVs) DEVE consumir módulos compartilhados do app padrão (estado, APIs, autenticação, tokens, utilitários e componentes base). Remova sempre código morto e duplicatas ao tocar em um arquivo.
- **Regras Críticas de UX Nativa:**
  - **Android TV (Busca):** Nunca permitir teclado virtual em fullscreen (`extract UI`) cobrindo busca/resultados; manter entrada e resultados visíveis e navegáveis por D-Pad.
  - **Smart TVs (Hero Banner):** Ao subir o foco dos cards para o Hero Banner/topo, garantir scroll completo até `scrollTop = 0` sem cortar a arte.
  - **Paridade Tizen / webOS / Android TV:** Garantir que correções de foco, botão Back, modais, player e performance sejam aplicadas de forma consistente nas 3 plataformas de TV.

## 4. Autonomia e Painel de Agentes Usuários (Equilíbrio Total)
- **Execução Autônoma:** Não pause para perguntas ou confirmações. Escolha a solução mais segura, modular e testável e prossiga.
- **Avaliação Obrigatória das 6 Superfícies:** Em toda sprint, o Painel de Agentes Usuários avalia (notas 0–10) separadamente:
  1. App Padrão (Web Desktop/Mobile)
  2. Android Mobile (`.apk`)
  3. Web `/tv`
  4. Android TV (`.apk`)
  5. LG webOS (`.ipk`)
  6. Samsung Tizen (`.wgt`)
  O Agente Observador DEVE selecionar pelo menos **1 melhoria de alto impacto por pilar (A, B e C)** para que o ecossistema inteiro evolua junto.

## 5. Economia Estrita de Créditos
- **Leitura Cirúrgica:** Use `grep`/busca por símbolo e leia apenas os trechos necessários.
- **Handoffs Compactos:** Comunicação interna telegráfica (`Arquivo | Linha | Problema | Ação`).
- **Consolidação por Sprint:** Nunca faça micro-commits na `main`; agrupe as entregas dos 3 pilares em uma única sprint validada.

## 6. Portão Obrigatório Antes de Fechar a Sprint
1. Zero alterações destrutivas no Neon.
2. `git diff --stat` confirmando entregas reais nos **Pilares A, B e C** (incluindo código real de Tizen, webOS e Android TV).
3. Typecheck, lint, testes automatizados e build Web/Vercel 100% verdes.
4. Pacotes `.apk` (Mobile e TV), `.ipk` e `.wgt` gerados e íntegros para `vX.X.X`.
5. `git push origin backup-vX.X.X` -> `git push origin main --tags` -> `gh release create vX.X.X` -> confirmação via `gh release view vX.X.X`.
