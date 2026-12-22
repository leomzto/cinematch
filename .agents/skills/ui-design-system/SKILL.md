---
name: ui-design-system
description: >-
  Padrões de UI, tokens visuais Dark/Light/OLED, responsividade Mobile/PC e
  regras 10-foot UI de Smart TV no Claquet e Claquet TV+. Quando usar: para
  ajustes visuais, acessibilidade, CSS, layout de telas ou componentes em web/ e
  tv/core/. Quando NÃO usar: para regras de negócio/backend (use feature-workflow)
  ou auditoria global (use code-audit).
---

# UI & Design System — Claquet / Claquet TV+

## 1. Tokens Visuais Obrigatórios (Figma)
Use exclusivamente os tokens CSS definidos em `web/src/app/globals.css` (evite cores fixas que quebrem alternância de tema):
- **Superfícies e bordas:** `--bg`, `--bg-elevated`, `--bg-muted`, `--border`.
- **Texto e destaques:** `--text`, `--text-muted`, `--primary`, `--gold`, `--star`, `--danger-text`.
- **Temas suportados:**
  - Claquet Web/Mobile: **Dark**, **Light** e **OLED**.
  - Claquet TV+ (`/tv`): **Dark** e **Light**.
- **Idioma:** todos os textos, rótulos, estados vazios, mensagens de erro e `aria-label` devem estar em Português do Brasil (`pt-BR`).

## 2. Padrões Web & Mobile (`web/src/components/`)
- Reutilize componentes base de `web/src/components/ui/` (`Card`, botões, inputs, modais) antes de criar novos primitivos.
- Implemente sempre os 4 estados de interface:
  - **Carregando** (skeleton/spinner discreto)
  - **Vazio** (mensagem orientativa)
  - **Erro acionável** (com retry quando aplicável)
  - **Conteúdo populado**
- **Responsividade Mobile & Capacitor (`mobile/`):**
  - Respeite `safe-area` (`env(safe-area-inset-*)`) e área de câmera/notch em modo paisagem no player (`MainActivity.java` cutout `SHORT_EDGES`).
  - Garanta área de toque confortável sem sobreposição de barras fixas (`MobileBottomNav`, controles do player, legendas).
- **Acessibilidade:**
  - Contraste adequado em Dark/Light/OLED.
  - Tags semânticas (`<button>`, `<a>`), `aria-label` em botões de ícone e suporte a navegação por teclado (`Tab`, `Enter`, `Escape`).

## 3. Regras 10-Foot UI — Claquet TV+ (`web/src/components/tv/` e `tv/core/src/tv.css`)
- **Compatibilidade webOS (Chromium legado) e Tizen:**
  - Use **Flexbox** (`flex flex-wrap` com margens explícitas) em grades de catálogo, busca, teclado virtual 6×6, episódios e perfil.
  - Evite depender de CSS Grid moderno ou `flex gap` para elementos críticos nas TVs.
  - Em `tv/core/src/tv.css`, mantenha `backdrop-filter: none !important` e transições desabilitadas (`0ms`) fora de `.claquet-intro-*` para evitar travamentos de GPU na TV.
  - Mantenha escala virtual de TV alinhada a `1280x720` (`tv/webos/appinfo.json` e `setInitialScale` no flavor `tv` em `MainActivity.java`).
- **Navegação D-Pad (`useTVGridNavigation.ts`):**
  - Todo grupo navegável deve usar `data-tv-nav-row="<nome>"` (com `data-tv-nav-wrap="true"` em grades com quebra de linha); scroll isolado usa `data-tv-scroll-container="true"`.
  - Modais/overlays devem prender o foco e tratar `BACK` (`Escape`, `Backspace`, `461` LG webOS, `10009` Samsung Tizen).
  - Use **apenas ícones vetoriais SVG (`lucide-react`)** — proibido usar emojis nativos de SO em menus, busca ou badges (`MediaCard`).
  - O anel de foco (`focus:ring-2`) deve acompanhar o `border-radius` do componente sem causar layout shift/reflow.

## 4. Validação Visual e Técnica
1. Confira visualmente os modos Dark, Light e OLED.
2. Confira os viewports principais:
   - Mobile (`390px`)
   - Desktop (`1280px+`)
   - TV (`1280x720`)
3. Execute `npx tsc --noEmit -p web/tsconfig.json`.
4. Se alterou componentes de `web/src/components/tv/`, `web/src/app/tv/` ou `tv/core/`, execute:
   - `npm run build:tv`
5. Preserve compatibilidade com D-Pad e leitor de tela (`aria-*`).
6. Evite duplicar estilos ou componentes fora de `web/src/components/ui/` e `web/src/components/tv/`.
7. Garanta que `npm run build` passe sem erros de CSS/Tailwind quando adicionar novos tokens ou classes.
8. Nunca execute `git commit`, `git push` ou instalação em TV sem autorização explícita.
