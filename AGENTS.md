# AGENTS.md — Regras Permanentes de Operação

Estas regras têm prioridade absoluta sobre qualquer tarefa, refatoração ou ciclo autônomo neste repositório.

## 1. Travas de Segurança (Inegociáveis)
- **Banco de Dados (Neon):** PROIBIDO apagar banco, tabelas ou dados de produção. Nunca execute `DROP`, `TRUNCATE`, resets ou migrações destrutivas. Alterações de schema devem ser estritamente aditivas e retrocompatíveis.
- **Produção (Vercel & `main`):** Nenhum commit na `main` pode quebrar build, tipagem, lint, variáveis de ambiente ou rotas em produção. Se qualquer validação falhar, corrija ou reverta antes de commitar.
- **Backup + Release Obrigatória no GitHub:** Toda sprint fechada na `main` exige obrigatoriamente:
  1. Criação e envio da branch `backup-vX.X.X` (`git push origin backup-vX.X.X`).
  2. Versão `vX.X.X` sincronizada em todas as plataformas.
  3. Commit e tag enviados ao remoto (`git push origin main --tags`).
  4. Publicação real no GitHub Releases via `gh release create` (ou `& "C:\Program Files\GitHub CLI\gh.exe"` no Windows se `gh` não estiver no PATH da sessão) anexando os 4 binários íntegros: **Android Mobile (`.apk`)**, **Android TV (`.apk`)**, **webOS (`.ipk`)** e **Tizen (`.wgt`)**, com **Update Notes** estruturadas.
  5. Confirmação obrigatória com `gh release view vX.X.X` garantindo que os 4 assets estão disponíveis para download.
- **Higiene do Repositório:** Nunca commite segredos, `.env`, logs de debug ou arquivos temporários. Mantenha `releases/` e binários (`.apk`, `.ipk`, `.wgt`) no `.gitignore` para não inflar o Git.

## 2. Cobertura Obrigatória de Todas as Superfícies (Regra Anti-Monofoco)
PROIBIDO focar sprints apenas nos apps de TV. Todo o ecossistema tem a mesma prioridade e deve evoluir em equilíbrio:
1. **App Padrão (Web Desktop, Web Mobile e Android Mobile `.apk`):** fluidez, UI/UX, descoberta, navegação, buscas, listas/estados, responsividade, desempenho em produção na Vercel e novas funcionalidades úteis.
2. **Streaming Mobile (Web Mobile e Android Mobile `.apk`):** experiência dedicada de streaming no celular — catálogo, hero/banners responsivos, busca rápida, tela de detalhes, player confortável para toque, gestos, orientação e estabilidade.
3. **Web na Rota `/tv`:** experiência completa de streaming no navegador em `/tv` — paridade visual estilo Netflix/Prime Video/Paramount+, navegação fluida por teclado, mouse e controle remoto, responsividade em telas grandes e resposta instantânea.
4. **Apps de Smart TV:** Android TV (`.apk`), LG webOS (`.ipk`) e Samsung Tizen (`.wgt`).

### Regra de Rotação por Sprint
- Cada sprint DEVE entregar melhorias reais em pelo menos **2 frentes diferentes** das 4 listadas acima.
- É **PROIBIDO** executar 2 sprints seguidas focadas exclusivamente em Smart TV. Se a última sprint priorizou TV, a próxima deve priorizar obrigatoriamente **App Padrão**, **Streaming Mobile** e/ou **Web (`/tv`)**.

## 3. Arquitetura, Modularidade e UX Nativa
- **Reuso Obrigatório:** O módulo de streaming (Mobile, Web `/tv` e Smart TVs) DEVE reutilizar módulos compartilhados do app padrão (estado, serviços/APIs, autenticação, utilitários, tokens e componentes base). Não duplique lógica entre app padrão e streaming.
- **Código Limpo:** Sempre remova duplicatas, imports não utilizados, arquivos órfãos e código morto ao tocar em um módulo.
- **Padrões Críticos de UX Nativa:**
  - **App Padrão & Streaming Mobile:** ergonomia de toque, carregamento rápido, zero travamentos em scroll, player estável e transições suaves.
  - **Web (`/tv`):** interface limpa para desktop/TV no navegador, sem elementos quebrados ou dependentes de APIs exclusivas de WebView nativo.
  - **Android TV (Busca):** nunca permitir teclado virtual em modo fullscreen (`extract UI`) cobrindo busca/resultados; manter entrada e resultados visíveis e navegáveis por D-Pad.
  - **Smart TVs (Foco & Hero Banner):** ao subir o foco dos cards para o Hero Banner/topo, garantir scroll completo até `scrollTop = 0` sem cortar a arte.

## 4. Autonomia e Painel de Agentes Usuários
- **Execução Autônoma:** Não pause para fazer perguntas ou pedir confirmação. Em ambiguidades técnicas, escolha a opção mais segura, modular e testável e prossiga.
- **Qualidade de Streaming:** Em todas as superfícies de streaming (Mobile, Web `/tv` e TVs), adote padrões de fluidez, clareza e ergonomia equivalentes a Netflix, Amazon Prime Video e Paramount+.
- **Avaliação Balanceada Obrigatória:** Em toda rodada da Fase 4, o Painel de Agentes Usuários DEVE avaliar separadamente os 4 perfis:
  1. Usuário do **App Padrão** (Web Desktop & Mobile)
  2. Usuário de **Streaming Mobile**
  3. Usuário da **Web na rota `/tv`**
  4. Usuário de **Smart TV** (controle remoto)
  O Agente Observador deve priorizar as frentes com menor nota ou há mais sprints sem evolução.

## 5. Economia Estrita de Créditos
- **Leitura Cirúrgica:** Use buscas por símbolo/`grep` e leia apenas os trechos necessários; evite carregar arquivos extensos inteiros sem necessidade.
- **Handoffs Compactos:** Comunicação entre subagentes deve ser telegráfica (`Arquivo | Linha | Problema | Ação`).
- **Consolidação por Sprint:** Nunca faça micro-commits isolados na `main`; agrupe melhorias coesas por sprint e use typecheck/testes rápidos durante o desenvolvimento.

## 6. Portão Obrigatório Antes de Fechar a Sprint
1. Zero alterações destrutivas no Neon.
2. Typecheck, lint, testes automatizados e build Web/Vercel 100% verdes.
3. Cobertura balanceada verificada (sem monofoco em TV; sem regressão no App Padrão, Streaming Mobile, Web `/tv` e Smart TVs).
4. Pacotes `.apk` (Mobile e TV), `.ipk` e `.wgt` gerados e íntegros para `vX.X.X`.
5. `git push origin backup-vX.X.X` -> `git push origin main --tags` -> `gh release create vX.X.X ...` -> validação via `gh release view vX.X.X`.
