# Claquet TV+ — Plataforma de Add-ons e Streams

O **Claquet TV+** utiliza manifestos compatíveis com o padrão **Stremio** (`manifest.json`), orquestrados pelo backend (`backend/src/modules/cinestream/addons/`) e tipados pelos pacotes `@claquet/tv-addon-*` em `packages/`.

## Add-ons Padrão Globais (`default-addons.service.ts`)
Sincronizados automaticamente no banco (`CineStreamAddon`) de forma idempotente:
1. **FenixFlix** (`global:com.fenixflix`) — Streams de filmes e séries (4K/1080p/720p/SD, dublado e legendado).
2. **King Cine** (`global:com.kingcine`) — Streams de filmes e séries (`https://king-cine.onrender.com/manifest.json`).
3. **SubDL** (`global:subdl.ptbr`) — Legendas em Português (PT-BR).
4. **Streailer** (`global:streailer.ptbr`) — Trailers e recaps em Português (PT-BR).

## Pacotes de Suporte
- `packages/tv-addon-types` (`@claquet/tv-addon-types`)
- `packages/tv-addon-utils` (`@claquet/tv-addon-utils`)
- `packages/tv-addon-sdk` (`@claquet/tv-addon-sdk`)
- `packages/tv-addon-testing` (`@claquet/tv-addon-testing`)

## Regras de Reprodução
- Priorização de áudio e legenda em **PT-BR**; fallback para áudio original mediante confirmação do usuário.
- Sincronização bidirecional de progresso (`>= 90%` / `ended`) entre **Minhas Séries (`/series`)**, **Claquet Web** e **Claquet TV+** (Web, Android TV, Tizen e webOS).
