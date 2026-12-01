# CineMatch — Matriz de Rastreabilidade Final (Entrega v1.0)

> **Referência oficial:** [DOCUMENTACAO_CINEMATCH.md](referencia/DOCUMENTACAO_CINEMATCH.md) e [matriz_rastreabilidade_v7.md](referencia/matriz_rastreabilidade_v7.md)  
> **Schema:** [schema.prisma](../packages/database/prisma/schema.prisma) (Revisão 7 — 55 modelos, 37 enums, 70 `@db.Uuid`, Trigger B1)  
> **Total de requisitos rastreados:** **258** (`194` RF + `15` RN + `49` RNF)  
> **Última verificação:** 2026-11-30

---

## Legenda de Status de Entrega

- **Implementado:** Funcionalidade completa implementada na camada indicada (BD, Backend NestJS e Frontend Next.js quando aplicável) e coberta por testes automatizados.
- **Implementado (MVP / Escopo):** Implementado com a abrangência aprovada pelas decisões arquiteturais (`D1–D10`, `T2–T11`, `N1–N7`, `S1–S5`), documentando eventuais dependências de infraestrutura externa (TMDB, OMDb, SMTP/Webhook, FCM, HTTPS).
- **Adiado (Decisão D7):** Explicitamente adiado por decisão aprovada (`D7`: recomendações colaborativas anônimas entre usuários).

---

## 1. Requisitos Funcionais por Módulo (`RF001`–`RF194`)

### Módulo 1 — Descoberta & Onboarding (`RF001`–`RF015`)

- **Backend:** `DiscoveryModule` (`apps/backend/src/modules/discovery/`) — `GET /api/v1/discovery`, `POST /api/v1/discovery/swipe`, `POST /api/v1/discovery/undo`
- **Frontend:** `/descoberta` (`apps/frontend/src/app/descoberta/page.tsx`)
- **Testes:** `milestone1.e2e-spec.ts`, `descoberta.test.tsx`, `cinematch.e2e.spec.ts`

| ID | Descrição | Camadas | Status | Evidência principal |
|---|---|---|---|---|
| RF001 | Filmes e séries separados na descoberta | API, UI, DB | **Implementado** | `GET /discovery?type=MOVIE\|SERIES` (`Content.type`), filtro em `/descoberta` |
| RF002 | Cartão com pôster, título, ano, gênero, nota | API, UI | **Implementado** | `toContentCardDto` + `DiscoveryCard` |
| RF003 | Gestos de swipe e botões equivalentes | API, UI, DB | **Implementado** | Pointer swipe + botões acessíveis + atalhos de teclado em `/descoberta` |
| RF004 | SMART ligado/desligado, filtros valem nos dois | API, UI, DB | **Implementado** | `UserSettings.smartEnabled` + ordenação ponderada em `DiscoveryService` |
| RF005 | SMART aprende com notas, gêneros, pessoas, franquias | API, DB | **Implementado** | `adjustTasteWeights` transacional + motor `RecommendationsService` |
| RF006 | Equilíbrio familiar × descoberta | API | **Implementado** | `UserSettings.boldness` + mistura exploratória no deck e lote |
| RF007 | Filtros combináveis (gênero, ano, notas, país, classificação BR, status) | API, UI, DB | **Implementado** | `discoveryQuerySchema` (`effectiveBrAge` conservador BR S3/N7) |
| RF008 | Escolha de gêneros; sem seleção = variedade | API, UI | **Implementado** | `genreIds` opcional em `/descoberta` |
| RF009 | Conteúdos futuros com status/data; bloquear marcar assistido | API, UI | **Implementado** | `isContentUnreleased` bloqueando `WATCHED_*` e sessões com 400 + UI preventiva |
| RF010 | Reapresentação: avaliados não voltam; pulados voltam após intervalo; N5 restaura elegibilidade | API, DB | **Implementado** | `skipReappearDays`, exclusão `isWatched \| inWishlist` e `BlockedEntity` |
| RF011 | Bloquear títulos, pessoas e franquias | API, UI, DB | **Implementado** | `BlockedEntity` (`/settings/blocks`) respeitado em Descoberta/Busca/Recomendações |
| RF012 | Desfazer interação | API, UI, DB | **Implementado** | `POST /discovery/undo` restaura `Swipe.previousState` e ajusta `TasteWeight` |
| RF013 | Carregar mais cartões e atualização manual | API, UI | **Implementado** | Recarregamento automático de fila e botão "Atualizar baralho" |
| RF014 | Sem resultados: motivo e sugestões | API, UI | **Implementado** | `suggestions` em `GET /discovery` + banner/ações de alívio de filtros |
| RF015 | Avaliar após marcar assistido é opcional (configurável) | API, UI, DB | **Implementado** | `UserSettings.promptRatingAfterWatched` + modal rápido em `/descoberta` |

### Módulo 2 — Detalhes de Conteúdo (`RF016`–`RF027`)

- **Backend:** `CatalogModule` (`apps/backend/src/modules/catalog/`) — `GET /api/v1/contents/:id`, `GET /api/v1/contents/:id/related`, `POST /api/v1/contents/sync/tmdb/:type/:tmdbId`
- **Frontend:** `/conteudo/[id]` (`apps/frontend/src/app/conteudo/[id]/page.tsx`)
- **Testes:** `catalog.service.spec.ts`, `milestone1.e2e-spec.ts`, `cinematch.e2e.spec.ts`

| ID | Descrição | Camadas | Status | Evidência principal |
|---|---|---|---|---|
| RF016 | Página de detalhes própria | API, UI | **Implementado** | `/conteudo/[id]` + `GET /contents/:id` |
| RF017 | Pôster, fundo, títulos original/traduzido, sinopse, gêneros, nota TMDB | API, UI, DB | **Implementado** | `resolveLocalizedTranslation` usando `settings.languageContent` |
| RF018 | Duração, classificação, elenco, trailer, IMDb, Metascore, RT, prêmios, dados técnicos | API, EXT, DB | **Implementado** | Enriquecimento TMDB + OMDb (`OmdbClient`), fallback seguro em falha externa |
| RF019 | Elenco com foto, nome, personagem e expansão | API, UI | **Implementado** | `PersonOnContent` ordenada por `castOrder` com toggle "Ver todo o elenco" |
| RF020 | Trailer in-app com alternativa YouTube | UI, DB | **Implementado** | `ContentVideo` renderizada com embed e link externo seguro |
| RF021 | Sinopse expansível | UI | **Implementado** | Controle expandir/recolher em `/conteudo/[id]` |
| RF022 | Relacionados: franquia, diretor, elenco, tema | API, UI | **Implementado** | `GET /contents/:id/related` filtrando bloqueios e teto BR `N7` |
| RF023 | Franquias: ordem de lançamento e cronológica | API, UI, DB | **Implementado (MVP)** | `ContentFranchise.releaseOrder` e `chronologicalOrder` (com fallback TMDB quando cronológica ausente) |
| RF024 | Classificação conforme país de origem e filtro BR | API, UI, DB | **Implementado** | `ContentCertification` (`brEquivalentAge`) + `Content.effectiveBrAge` + `BrAgeBadge` |
| RF025 | Favoritos, Wishlist, assistido, gostei, nota, coleções | API, UI, DB | **Implementado** | Controles integrados em `/conteudo/[id]` + `CollectionsService` |
| RF026 | Proteção contra spoilers | API, UI, DB | **Implementado (MVP)** | `UserSettings.strictSpoilerProtection` mascara sinopse e *stills* de episódios não assistidos |
| RF027 | Compartilhar por link e resumo | UI | **Implementado** | Botão "Compartilhar" copiando link + título/ano |

### Módulo 3 — Minha Lista & Sessões (`RF028`–`RF040`)

- **Backend:** `LibraryModule` (`apps/backend/src/modules/library/`) — `/api/v1/library/*`, `/api/v1/library/sessions/*`
- **Frontend:** `/biblioteca` (`apps/frontend/src/app/biblioteca/page.tsx`) + seção de sessões em `/conteudo/[id]`
- **Testes:** `milestone1.e2e-spec.ts`, `biblioteca.test.tsx`, `cinematch.e2e.spec.ts`

| ID | Descrição | Camadas | Status | Evidência principal |
|---|---|---|---|---|
| RF028 | Assistidos, Wishlist e Favoritos independentes | API, UI, DB | **Implementado** | Flags independentes e datas `*AddedAt` em `UserContent` |
| RF029 | Subcategorias Todos / Filmes / Séries | API, UI | **Implementado** | Filtro `type` em `GET /library` e abas em `/biblioteca` |
| RF030 | Grade/lista mantida entre abas | API, UI, DB | **Implementado** | `UserSettings.listViewMode` persistido no perfil |
| RF031 | Nota 1–5 pipocas; ausência = nulo | API, UI, DB | **Implementado** | `PopcornRating` + CHECK `1..5` + prioridade `N2` |
| RF032 | Avaliação rápida | UI | **Implementado** | Avaliação inline rápida no card da biblioteca e modal pós-swipe |
| RF033 | Ordenações combináveis (adição, título, nota N2, popularidade, lançamento, duração) | API, UI | **Implementado** | `sort` + `order` em `LibraryService.listLibrary` |
| RF034 | Remover de Assistidos mantendo sessões/nota e perguntando Favoritos (N5) | API, UI, DB | **Implementado** | `DELETE /library/:contentId/watched` + `RemoveWatchedModal` |
| RF035 | Registro principal + múltiplas sessões | API, UI, DB | **Implementado** | `UserContent` + `WatchSession` (`N2/D9`) |
| RF036 | Sessão com data, hora, início/término, nota e observação | API, UI, DB | **Implementado** | Validação Zod/Service/CHECK `WatchSession_interval_check` |
| RF037 | Média das sessões avaliadas, derivada e não editável | API, UI | **Implementado** | `computeEffectiveRating` em `@cinematch/shared` |
| RF038 | Observação geral e por sessão | API, UI, DB | **Implementado** | `UserContent.note` e `WatchSession.note` |
| RF039 | Remoção imediata com desfazer | API, UI | **Implementado** | `DELETE /timeline/:id` + `POST /timeline/:id/restore` |
| RF040 | Exportar Minha Lista (CSV / JSON) | API, UI | **Implementado** | `GET /library/export` e `POST /exports` com `escapeCsvField` |

### Módulo 4 — Busca Textual Unificada (`RF041`–`RF050`)

- **Backend:** `SearchModule` (`apps/backend/src/modules/search/`) — `/api/v1/search`, `/suggestions`, `/history`, `/saved`, `/people/:id`, `/franchises/:id`
- **Frontend:** `/busca` (`apps/frontend/src/app/busca/page.tsx`)
- **Testes:** `search.service.spec.ts`, `milestone2.e2e-spec.ts`, `busca.test.tsx`, `cinematch.e2e.spec.ts`

| ID | Descrição | Camadas | Status | Evidência principal |
|---|---|---|---|---|
| RF041 | Busca unificada filmes e séries | API, UI, DB | **Implementado** | `GET /search` (PostgreSQL `pg_trgm` + `public.immutable_unaccent` + FTS `simple`) |
| RF042 | Busca por título, ator, diretor, franquia, keyword, gênero | API, DB | **Implementado** | Índices GIN + joins unificados + páginas/modais de pessoa e franquia |
| RF043 | Sugestões com debounce | API, UI | **Implementado** | `GET /search/suggestions` + debounce na UI |
| RF044 | Filtros avançados combináveis e recolhidos | API, UI | **Implementado** | Painel expansível em `/busca` + filtro conservador BR `N7` |
| RF045 | Ordenação por relevância, popularidade, notas, data, A–Z, catálogo | API, UI | **Implementado** | `sort` em `SearchService` |
| RF046 | Grade/lista persistente nos resultados | API, UI, DB | **Implementado** | `UserSettings.searchViewMode` |
| RF047 | Pesquisas salvas (criar, reexecutar, renomear, editar, excluir) | API, UI, DB | **Implementado** | `SavedSearch` CRUD completo |
| RF048 | Histórico de buscas recentes (repetir, excluir, limpar) | API, UI, DB | **Implementado** | `SearchHistory` endpoints + UI |
| RF049 | Agrupar resultados por franquia | API, UI | **Implementado** | `groupByFranchise` em `GET /search` |
| RF050 | Sem resultados: sugestões aproximadas e alívio de filtros | API, UI | **Implementado** | Sugestões `similarity` trigram + fallback inteligente |

### Módulo 5 — Coleções Manuais e SMART (`RF051`–`RF064`)

- **Backend:** `CollectionsModule` (`apps/backend/src/modules/collections/`) — `/api/v1/collections/*`, `/api/v1/collections/shared/:token`, `/api/v1/collections/suggestions/*`
- **Frontend:** `/colecoes`, `/colecoes/[id]`, `/compartilhar/colecao/[token]`
- **Testes:** `collections.rules.spec.ts`, `milestone3.e2e-spec.ts`, `colecoes.test.tsx`, `cinematch.e2e.spec.ts`, `01-migration-catalog.pg.spec.ts` (Trigger B1)

| ID | Descrição | Camadas | Status | Evidência principal |
|---|---|---|---|---|
| RF051 | Coleções manuais | API, UI, DB | **Implementado** | CRUD `Collection` + `CollectionItem` |
| RF052 | Sugerir coleções SMART somente com aprovação | API, UI, DB | **Implementado** | `SmartCollectionSuggestion` (`accept`/`dismiss` atômicos) |
| RF053 | Automação SMART ligável/desligável | API, UI, DB | **Implementado** | `UserSettings.smartCollectionsAutomation` |
| RF054 | Ver/editar critérios; recalibração com prévia | API, UI, DB | **Implementado** | `smartCriteriaSchema` + `recalibrate` / aprovação |
| RF055 | Edição manual (`EXCLUDED`/`PINNED`) preservada na recalibração | API, UI, DB | **Implementado** | `CollectionItem.state` e `source` + editor em `/colecoes/[id]` |
| RF056 | Prévia de entradas/saídas | API, UI, DB | **Implementado** | `SmartCollectionSuggestion.preview` + preview de recalibração |
| RF057 | Sem limite de coleções | API, DB | **Implementado** | Paginação sem teto arbitrário |
| RF058 | Grade/lista, fixar várias e reordenar | API, UI, DB | **Implementado** | `Collection.pinned`, `CollectionItem.position`, `collectionViewMode` |
| RF059 | Capa automática/personalizada/pôster + Trigger B1 | API, UI, DB | **Implementado** | Upload validado por magic bytes + `Content_reset_collection_poster_cover_trg` |
| RF060 | Duplicar somente coleções manuais | API, UI | **Implementado** | `POST /collections/:id/duplicate` rejeita `SMART` com 400 |
| RF061 | Itens permanecem na coleção após sair de Minha Lista | API, DB | **Implementado** | `CollectionItem` sem FK para `UserContent` |
| RF062 | Compartilhar por link público sem expor dados privados | API, UI, DB | **Implementado** | `shareToken` + `sanitizePublicContentCard` em `/compartilhar/colecao/[token]` |
| RF063 | Lixeira, restauração e exclusão definitiva | API, UI, DB | **Implementado** | `Collection.deletedAt` + `restore` |
| RF064 | Excluir coleção não apaga conteúdos | DB, API | **Implementado** | FKs preservam `Content` e `UserContent` |

### Módulo 6 — Linha do Tempo & Diário (`RF065`–`RF075`)

- **Backend:** `TimelineModule` (`apps/backend/src/modules/timeline/`) — `/api/v1/timeline/*`, `/api/v1/diary/*`
- **Frontend:** `/historico` (`apps/frontend/src/app/historico/page.tsx`)
- **Testes:** `timeline.dto.spec.ts`, `milestone2.e2e-spec.ts`, `historico.test.tsx`, `cinematch.e2e.spec.ts`

| ID | Descrição | Camadas | Status | Evidência principal |
|---|---|---|---|---|
| RF065 | Linha do tempo cronológica | API, UI, DB | **Implementado** | `GET /timeline` ordenado por `occurredAt` |
| RF066 | Tipos de atividade completos | API, DB | **Implementado** | Enum `ActivityType` registrado em swipes, sessões, episódios, coop, listas |
| RF067 | Dados completos do evento | API, UI, DB | **Implementado** | Conteúdo, data/hora, tipo, nota e observação |
| RF068 | Editar registros de sessão (N3/S5) | API, UI | **Implementado** | Somente atividades de `WatchSession` editáveis, sincronizando origem |
| RF069 | Lixeira/restaurar/excluir definitivo sem apagar sessão ou Minha Lista (N3) | API, UI, DB | **Implementado** | `Activity.deletedAt` preserva `WatchSession` e `DiaryEntry` |
| RF070 | Diário livre e vínculos opcionais | API, UI, DB | **Implementado** | `DiaryEntry` com vínculo opcional a conteúdo e atividade |
| RF071 | Diário textual | API, UI, DB | **Implementado** | `DiaryEntry.title` + `body` |
| RF072 | Visão Linha do Tempo e Calendário | UI | **Implementado** | Alternância lista/calendário mensal em `/historico` |
| RF073 | Busca FTS (Opção A / T11) e filtros no diário | API, UI, DB | **Implementado** | `DiaryEntry_body_fts_idx` (`immutable_unaccent`) |
| RF074 | Exportar histórico/diário (CSV / JSON / PDF) | API, UI | **Implementado** | `POST /exports` (`HISTORY_DIARY`) em `StatsService` |
| RF075 | Estatísticas básicas do diário | API, UI | **Implementado** | Agregados de entradas e dias ativos |

### Módulo 7 — Séries, Temporadas e Episódios (`RF076`–`RF093`)

- **Backend:** `SeriesModule` (`apps/backend/src/modules/series/`) — `/api/v1/series/*`
- **Frontend:** `/series` (`apps/frontend/src/app/series/page.tsx`) e `SeriesTrackerSection` em `/conteudo/[id]`
- **Testes:** `series.helpers.spec.ts`, `milestone2.e2e-spec.ts`, `series.test.tsx`, `SeriesTrackerSection.test.tsx`, `cinematch.e2e.spec.ts`

| ID | Descrição | Camadas | Status | Evidência principal |
|---|---|---|---|---|
| RF076 | Marcar/corrigir/desmarcar episódio com data | API, UI, DB | **Implementado** | `UserEpisodeProgress` CRUD |
| RF077 | Lote: episódio, temporada, todos os lançados; nunca futuros | API, UI, DB | **Implementado** | Bloqueio `airDate > hoje` + exclusão de especiais (T0) |
| RF078 | Data automática ou passada em lote e editável | API, UI | **Implementado** | `watchedAt` configurável |
| RF079 | Progresso, restantes, próximo episódio; futuros à parte | API, UI | **Implementado** | `computeSeriesProgressSummary` |
| RF080 | Status (`PLAN_TO_WATCH`, `WATCHING`, `PAUSED`, `COMPLETED`, `ABANDONED`) e inclusão em Assistidos (N4) | API, UI, DB | **Implementado** | `UserSeries` + sincronização N4 com `UserContent.isWatched` |
| RF081 | Auto-abandono configurável/desativável; Pausada isenta | API, UI, DB | **Implementado** | `abandonAfterDays` (`T6`) |
| RF082 | Nova temporada não reabre `COMPLETED` automaticamente; reabre ao assistir novo episódio (N4) | API, DB | **Implementado** | Transição `COMPLETED -> WATCHING` somente no consumo de novo episódio |
| RF083 | Notificações de episódios opcionais por série | API, UI, DB | **Implementado** | `UserSeries.notifyNewEpisodes` + `NotificationPreference` |
| RF084 | Destacar próximo episódio | API, UI | **Implementado** | Card de próximo episódio em `/series` e `/conteudo/[id]` |
| RF085 | Nota e comentário por episódio | API, UI, DB | **Implementado** | `UserEpisodeProgress.rating` / `comment` |
| RF086 | Nota da temporada: média derivada + override editável | API, UI, DB | **Implementado** | `UserSeasonRating` |
| RF087 | Nota da série: média das temporadas + override N2 | API, UI, DB | **Implementado** | Fallback derivado em `SeriesService` / `CatalogService` |
| RF088 | Recálculo automático preservando nota manual | API, UI | **Implementado** | `UserContent.rating` manual prevalece sobre derivação |
| RF089 | Comentário de episódio editável/removível | API, UI | **Implementado** | Patch/clear de `comment` |
| RF090 | Reassistir episódio sem duplicar sessão | API, UI, DB | **Implementado** | `rewatchCount` em `UserEpisodeProgress` |
| RF091 | Séries em lançamento: concluída e reaberta (N4) | API, UI | **Implementado** | Mantém `isWatched=true` enquanto reabre em `WATCHING` |
| RF092 | Cancelamento: identificar e sugerir status | API, UI | **Implementado** | Sinalização de série `CANCELED` em `/series` |
| RF093 | Séries usam as mesmas listas e coleções | API, UI, DB | **Implementado** | Unificado via `UserContent` e `CollectionItem` |

### Módulo 8 — Perfil de Gosto & Recomendações (`RF094`–`RF140`)

- **Backend:** `RecommendationsModule` (`apps/backend/src/modules/recommendations/`) — `/api/v1/taste/*`, `/api/v1/recommendations/*`
- **Frontend:** `/recomendacoes` (`apps/frontend/src/app/recomendacoes/page.tsx`) e `/perfil/gosto` (`apps/frontend/src/app/perfil/gosto/page.tsx`)
- **Testes:** `recommendations.engine.spec.ts`, `milestone3.e2e-spec.ts`, `recomendacoes.test.tsx`, `gosto.test.tsx`, `cinematch.e2e.spec.ts`

| ID | Descrição | Camadas | Status | Evidência principal |
|---|---|---|---|---|
| RF094 | Algoritmo considera notas N2, gêneros, pessoas, franquias, keywords, décadas, países, idiomas | API, DB | **Implementado** | `scoreCandidatesDeterministically` (`RecommendationsService`) |
| RF095 | Aprendizado contínuo com histórico em snapshots | API, UI, DB | **Implementado** | `TasteWeight` + `TasteSnapshot` |
| RF096 | Personalização, bloqueios e pausa de aprendizado | API, UI, DB | **Implementado** | `learningEnabled`, `personalizationLevel`, `BlockedEntity` |
| RF097 | Perfil de gosto visível e editável (pesos manuais) | API, UI, DB | **Implementado** | `/perfil/gosto` + `PUT /taste/profiles/:id/weights` |
| RF098 | Explicação simples e detalhada (D2) | API, UI, DB | **Implementado** | `Recommendation.factors` (`simple` e `detailed`) |
| RF099 | Equilíbrio familiar × descoberta | API | **Implementado** | `boldness` + mistura de gêneros |
| RF100 | Recomendações colaborativas anônimas entre usuários | — | **Adiado (D7)** | Explicitamente fora do MVP pela decisão D7 |
| RF101 | Recomendação por texto/filtros diretos | API, UI | **Implementado (MVP)** | Suportado via filtros estruturados em Descoberta, Busca e Coleções SMART |
| RF102 | Recomendação por conteúdo de referência | API, UI | **Implementado** | `GET /contents/:id/related` + seção `BECAUSE_YOU_LIKED` |
| RF103 | Recomendar franquias e relações | API, DB | **Implementado (MVP)** | `ContentFranchise` com afinidade e relacionados |
| RF104 | Assistidos não voltam às recomendações | API, DB | **Implementado** | Exclusão de `isWatched === true` em `generateRecommendations` |
| RF105 | Wishlist identificada nas recomendações | API, UI | **Implementado** | Flag `inWishlist` no motor e badge na UI |
| RF106 | Removido de Assistidos volta elegível mantendo avaliação (N5) | API, DB | **Implementado** | Elegível em Descoberta e Recomendações após `DELETE /library/:id/watched` |
| RF107 | Feedback relevante/irrelevante recalibrando pesos | API, UI, DB | **Implementado** | `RecommendationFeedback` com delta não cumulativo |
| RF108 | Lote persistente: lista só muda a pedido (ou substituir/preservar) | API, UI, DB | **Implementado** | `RecommendationBatch` em `GET /recommendations` vs `POST /recommendations/generate` |
| RF109 | Seções reorganizáveis/ocultáveis | API, UI, DB | **Implementado** | `recommendationSectionLayout` respeitado em `hydrateBatchResponse` |
| RF110 | Histórico filtrável; exclusão individual ou total | API, UI, DB | **Implementado** | `GET /recommendations/history`, `DELETE .../history/:batchId`, `DELETE .../history` |
| RF111 | Compatibilidade estimada explícita (%) e nível (T4) | API, UI, DB | **Implementado** | `Recommendation.score` + aviso explícito na UI |
| RF112 | Mistas / filmes / séries (`contentMix`) | API, UI, DB | **Implementado** | `UserSettings.contentMix` |
| RF113 | Popularidade separada para filmes e séries | API, UI, DB | **Implementado** | `moviePopularity` e `seriesPopularity` |
| RF114 | Hidden Gems e sinalização de poucos votos | API, UI | **Implementado (MVP)** | Seção `HIDDEN_GEMS` + flag `lowVoteCount` |
| RF115 | Tendências gerais | API, UI | **Implementado (MVP)** | Ranqueamento com `tmdbPopularity` (parte colaborativa adiada D7) |
| RF116 | Preferência de épocas (`RECENT`/`BALANCED`/`CLASSIC`) | API, UI, DB | **Implementado** | `UserSettings.eraPreference` |
| RF117 | Explorar / evitar gêneros sem bloquear | API, UI, DB | **Implementado** | `UserGenrePreference` (`EXPLORE` / `AVOID`) |
| RF118 | Ousadia baixa / média / alta | API, UI, DB | **Implementado** | `UserSettings.boldness` |
| RF119 | Países e idiomas preferidos independentes da interface | API, UI, DB | **Implementado** | `preferredCountries` / `preferredLanguages` + pesos `COUNTRY`/`LANGUAGE` |
| RF120 | Serviços de streaming BR priorizados | API, UI, DB | **Implementado** | `UserStreamingProvider` + `ContentAvailability` |
| RF121 | Filtro por modalidade de streaming | API, DB | **Implementado** | `AvailabilityKind` (`FREE`, `ADS`, `SUBSCRIPTION`, `RENT`, `BUY`) |
| RF122 | Filtros de duração, temporadas e episódios | API | **Implementado** | Parâmetros em Busca e Coleções SMART |
| RF123 | Fontes externas, influência e divergências | API, UI, DB | **Implementado** | `externalRatingSources` + `externalRatingInfluence` |
| RF124 | Nota mínima com exceções justificadas | API, UI | **Implementado** | `minExternalRating` + flag `belowMinExternalRating` |
| RF125 | Poucas avaliações sinalizadas | API, UI | **Implementado** | `lowVoteCount` exibido nos cards de recomendação |
| RF126 | Próximos lançamentos com opt-in | API, UI, DB | **Implementado** | `UserReleaseAlert` + `NotificationsService` (`N6`/`S2`) |
| RF127 | Séries canceladas identificadas | API, UI | **Implementado** | Badge de status `CANCELED` |
| RF128 | Classificação desconhecida identificada (N7/S3) | API, UI, DB | **Implementado** | `BrAgeBadge` ("Classificação desconhecida") + exclusão conservadora sob limite |
| RF129 | Limites de classificação BR por tipo | API, UI, DB | **Implementado** | `maxCertificationMovie` / `maxCertificationSeries` (`0,10,12,14,16,18`) |
| RF130 | Semelhantes priorizando não presentes na Wishlist | API | **Implementado** | `GET /contents/:id/related` |
| RF131 | Diversidade sem teto rígido artificial | API | **Implementado** | Partição natural por seções |
| RF132 | Seções temáticas/sazonais | API, UI | **Implementado (MVP)** | `BEST_MATCH`, `BECAUSE_YOU_LIKED`, `EXPLORE_GENRES`, `HIDDEN_GEMS` |
| RF133 | Prêmios exibidos nos detalhes | API, UI, DB | **Implementado (MVP)** | `Content.awardsText` (texto OMDb) |
| RF134 | Comparação reutiliza recurso geral | UI, API | **Implementado** | `/comparar` com `/contents/compare` |
| RF135 | Compartilhamento público nunca expõe % nem razões | API, UI | **Implementado** | Sanitização rigorosa em coleções e retrospectivas compartilhadas |
| RF136 | Múltiplos perfis de gosto (`GENERAL` e `CLUSTER`) | API, UI, DB | **Implementado** | CRUD completo de perfis + troca de perfil ativo |
| RF137 | Continuar Assistindo independente | API, UI | **Implementado** | Painel `/series` com séries `WATCHING` e próximo episódio |
| RF138 | Séries abandonadas voltam com prioridade reduzida | API, UI | **Implementado** | Penalidade `-25` + flag `isAbandonedSeries` no motor |
| RF139 | Proteção reforçada contra spoilers | API, UI, DB | **Implementado (MVP)** | `strictSpoilerProtection` aplicado em `/contents/:id` e `/series` |
| RF140 | Decaimento temporal nas preferências | API | **Implementado** | `learningSince` + ajuste incremental ponderado |

### Módulo 9 — Estatísticas & Retrospectiva (`RF141`–`RF151`)

- **Backend:** `StatsModule` (`apps/backend/src/modules/stats/`) — `/api/v1/stats/overview`, `/api/v1/retrospective/*`, `/api/v1/exports/*`
- **Frontend:** `/estatisticas`, `/retrospectiva`, `/compartilhar/retrospectiva/[token]`
- **Testes:** `stats.spec.ts`, `milestone4.e2e-spec.ts`, `estatisticas.test.tsx`, `cinematch.e2e.spec.ts`

| ID | Descrição | Camadas | Status | Evidência principal |
|---|---|---|---|---|
| RF141 | Painel geral de estatísticas | API, UI | **Implementado** | `GET /stats/overview` + `/estatisticas` |
| RF142 | Estatísticas de filmes (únicos históricos N2/N5) | API, UI, DB | **Implementado** | Contagem baseada em histórico/sessões, gêneros e pessoas |
| RF143 | Estatísticas de séries e episódios | API, UI, DB | **Implementado** | Episódios assistidos, horas e séries concluídas |
| RF144 | Atividade por dia/semana/mês/ano + streaks | API, UI | **Implementado** | `computeStreaks`, séries mensais e heatmap/gráficos |
| RF145 | Gráficos visuais responsivos | UI | **Implementado** | Distribuição de pipocas, barras mensais e KPIs em `/estatisticas` |
| RF146 | Comparação entre períodos | API, UI | **Implementado** | Filtro por `year` + comparação anual |
| RF147 | Retrospectiva anual persistente | API, UI, DB | **Implementado** | `YearlyRetrospective` + `POST /retrospective/:year/generate` |
| RF148 | Retrospectiva exportável em PNG e PDF (D6) | API, UI, DB | **Implementado** | Geração real com `sharp` (`PNG`) e `pdfkit` (`PDF`) |
| RF149 | Filtros de período/escopo nas estatísticas | API, UI | **Implementado** | Parâmetro `year` e exportações filtráveis |
| RF150 | Sessões ≠ conteúdos únicos (N5) | API, UI | **Implementado** | `totalSessions` vs `watchedMovies` separados e precisos |
| RF151 | Informar ausência de dados sem quebrar | API, UI | **Implementado** | Empty states explícitos em `/estatisticas` e `/retrospectiva` |

### Módulo 10 — Modo Coop em Tempo Real (`RF152`–`RF168`)

- **Backend:** `CoopModule` (`apps/backend/src/modules/coop/`) — REST `/api/v1/coop/*` + WebSocket `/coop` (`CoopGateway`)
- **Frontend:** `/coop`, `/coop/[code]`
- **Testes:** `coop.rules.spec.ts`, `03-coop-concurrency.pg.spec.ts`, `milestone4.e2e-spec.ts`, `coop.test.tsx`, `cinematch.e2e.spec.ts`

| ID | Descrição | Camadas | Status | Evidência principal |
|---|---|---|---|---|
| RF152 | Criar sala privada com código e expiração | API, UI, DB | **Implementado** | `POST /coop/rooms` |
| RF153 | Entrar por código/link; mínimo 2 participantes | API, UI, DB | **Implementado** | `POST /coop/rooms/join` + check `>= 2` |
| RF154 | Mesmos conteúdos, ordem individual por participante | API, UI, DB | **Implementado** | `orderDeckForParticipant` determinístico por participante |
| RF155 | Sigilo estrito das escolhas até o encerramento | API, UI | **Implementado** | `deck` e `vote_recorded` omitem `likeCount` e votos de terceiros em rodadas `ACTIVE` |
| RF156 | Indicar interesse (`liked: true \| false`) | API, UI, DB | **Implementado** | `POST .../vote` com idempotência em `CoopVote` |
| RF157 | Critério de quórum `ceil(n × 0,75)` e inviabilidade | API, DB | **Implementado** | `computeRequiredVotes` + `requiredVotes` travado |
| RF158 | Encerra com meta de matches (`TARGET_REACHED`) | API, DB | **Implementado** | Prioridade canônica Rev 6.2 sob `SELECT ... FOR UPDATE` |
| RF159 | Encerramento por catálogo esgotado / quórum inalcançável | API, DB | **Implementado** | `CATALOG_EXHAUSTED` e `QUORUM_UNREACHABLE` |
| RF160 | Resultado com nº de interessados | API, UI, DB | **Implementado** | Matches exibidos após `FINISHED` com `likeCount` transacional |
| RF161 | Sorteio, novo sorteio ou escolha manual | API, UI, DB | **Implementado** | `POST .../choose` (`MANUAL` / `RANDOM`) |
| RF162 | Adicionar escolha à lista sem marcar assistido | API, UI | **Implementado** | Ação "Adicionar à Wishlist" na tela da sala |
| RF163 | Histórico preservado das rodadas | API, UI, DB | **Implementado** | `recentRounds` preservando votos/matches mesmo após saída ou LGPD |
| RF164 | Revanche na mesma sala | API, UI | **Implementado** | Nova rodada incrementando `CoopRound.number` |
| RF165 | Participantes congelados por rodada | API, DB | **Implementado** | `CoopRoundParticipant` fixa participantes ativos na criação da rodada |
| RF166 | Desconexão de WebSocket ≠ saída da sala | API | **Implementado** | `handleDisconnect` não altera `CoopParticipant.leftAt` |
| RF167 | Saída do criador: transferir liderança ou encerrar sala; bloqueio de expulsos | API, UI, DB | **Implementado** | Transferência para participante ativo mais antigo + `kickParticipant` com bloqueio de reingresso |
| RF168 | Match e encerramento decididos exclusivamente no servidor | API, DB | **Implementado** | Ordem única `CoopRoom -> CoopRound` (`FOR UPDATE`) testada sob 4 conexões concorrentes |

### Módulo 11 — Conta, Configurações & LGPD (`RF169`–`RF183`)

- **Backend:** `AuthModule` & `SettingsModule`
- **Frontend:** `/login`, `/cadastro`, `/esqueci-senha`, `/redefinir-senha`, `/configuracoes`
- **Testes:** `milestone1.e2e-spec.ts`, `auth-screens.spec.ts`, `login.test.tsx`, `cadastro.test.tsx`, `cinematch.e2e.spec.ts`, `02-uuid-referential-anonymization.pg.spec.ts`

| ID | Descrição | Camadas | Status | Evidência principal |
|---|---|---|---|---|
| RF169 | Área de perfil, login, cadastro e recuperação de senha | API, UI, DB | **Implementado (MVP)** | `AuthController` + despacho opcional por webhook / log dev local |
| RF170 | Acesso ao perfil de gosto editável | UI, API | **Implementado** | Link e seção direta para `/perfil/gosto` |
| RF171 | Preferências gerais de idioma e conta | API, UI, DB | **Implementado** | `UserSettings` (`languageUi`, `languageContent`, `timeZone`) |
| RF172 | Tema claro / escuro / sistema | UI, DB | **Implementado** | `ThemeContext` sincronizado com `UserSettings.theme` |
| RF173 | Desligar SMART sem apagar histórico | API, UI | **Implementado** | `smartEnabled` toggle |
| RF174 | Desativar aprendizado contínuo | API, UI | **Implementado** | `learningEnabled` toggle |
| RF175 | Redefinir perfil por data sem apagar conta | API, UI, DB | **Implementado** | `TasteProfile.learningSince` + `TasteSnapshot` |
| RF176 | Gerenciar entidades bloqueadas | API, UI | **Implementado** | Listar e remover bloqueios em `/configuracoes` |
| RF177 | Gerenciar provedores de streaming | API, UI, DB | **Implementado** | `PUT /settings/providers` |
| RF178 | Limites de classificação BR por tipo | API, UI, DB | **Implementado** | `maxCertificationMovie` / `maxCertificationSeries` |
| RF179 | Configurar pergunta de avaliação após marcar | API, UI | **Implementado** | `promptRatingAfterWatched` |
| RF180 | Automação de coleções SMART | API, UI | **Implementado** | `smartCollectionsAutomation` |
| RF181 | Período configurável de abandono automático (T6) | API, UI | **Implementado** | `abandonAfterDays` (`null` desativa) |
| RF182 | Categorias e frequência de notificações | API, UI, DB | **Implementado** | `NotificationPreference` (`INSTANT`/`DAILY`/`WEEKLY`/`OFF`) |
| RF183 | Exportação completa, limpeza de arquivos e exclusão LGPD | API, UI, DB | **Implementado** | `DELETE /auth/me` apaga arquivos, anonimiza Coop e atualiza sockets |

### Módulo 12 — Notificações, Alertas, Compartilhamento, Comparação & Sorteio (`RF184`–`RF194`)

- **Backend:** `NotificationsModule`, `CatalogModule` (`/compare`), `LibraryModule` (`/draw`), `StatsModule` (`/exports`, `/retrospective/shared`), `CollectionsModule` (`/collections/shared`)
- **Frontend:** `/notificacoes`, `/comparar`, `/sorteio`, `/compartilhar/colecao/[token]`, `/compartilhar/retrospectiva/[token]`
- **Testes:** `notifications.spec.ts`, `milestone4.e2e-spec.ts`, `notificacoes.test.tsx`, `comparar.test.tsx`, `sorteio.test.tsx`, `cinematch.e2e.spec.ts`

| ID | Descrição | Camadas | Status | Evidência principal |
|---|---|---|---|---|
| RF184 | Central de notificações com contador de não lidas | API, UI, DB | **Implementado** | `/notificacoes` + badge no `AppShell` |
| RF185 | Avisos de novos episódios e novas temporadas | API, UI, DB | **Implementado** | `evaluateNotifications` + `PushDevice` registrado |
| RF186 | Notificações de recomendações configuráveis | API, DB | **Implementado** | `NotificationPreference` (`RECOMMENDATION`) |
| RF187 | Alertas de próximos lançamentos (N6/S2) sem duplicatas | API, UI, DB | **Implementado** | `UserReleaseAlert` + `dedupeKey` idempotente (D-1, D0, `NEW_SEASON`) |
| RF188 | Nada opcional imposto ao usuário | API, DB | **Implementado** | Preferências opcionais padrão desativadas/respeitadas |
| RF189 | Compartilhar conteúdos, coleções e retrospectivas | API, UI, DB | **Implementado** | Tokens aleatórios revogáveis e DTOs sanitizados |
| RF190 | Onde assistir no Brasil por tipo e plataforma | API, UI, DB | **Implementado** | `ContentAvailability` (`country='BR'`) |
| RF191 | Sortear da Wishlist com filtros | API, UI | **Implementado** | `GET /library/draw` + `/sorteio` |
| RF192 | Comparar conteúdos lado a lado | API, UI | **Implementado** | `GET /contents/compare?ids=...` + `/comparar` |
| RF193 | Backup/exportação CSV, JSON e PDF | API, UI, DB | **Implementado** | `DataExport` + download autenticado protegido por ownership (404 para terceiros) |
| RF194 | Links abrem página web diretamente | UI | **Implementado** | `/compartilhar/colecao/[token]` e `/compartilhar/retrospectiva/[token]` sem login obrigatório |

---

## 2. Regras de Negócio (`RN001`–`RN015`)

| ID | Regra de Negócio | Implementação e Verificação | Status |
|---|---|---|---|
| RN001 | Filmes, séries, temporadas e episódios com identidades próprias | Modelos `Content`, `Series`, `Season`, `Episode` | **Implementado** |
| RN002 | Distinguir filmes e séries estritamente | `Content.type`, `Series` apenas `SERIES`, validação nos serviços | **Implementado** |
| RN003 | Nota pessoal independente das externas | `UserContent.rating` / `WatchSession.rating` vs `tmdbRating`/`imdbRating` | **Implementado** |
| RN004 | Ausência de nota ≠ zero (1..5 ou `null`) | `CHECK` 1..5 em PostgreSQL + Zod + `PopcornRating` | **Implementado** |
| RN005 | Consistência do histórico (N3/N5) | Somente atividades de `WatchSession` editáveis; lixeira preserva sessão/diário | **Implementado** |
| RN006 | Reassistir sem duplicar registro principal | PK composta `(userId, contentId)` em `UserContent` + múltiplas `WatchSession` | **Implementado** |
| RN007 | Progresso de episódios independente do status | `UserEpisodeProgress` separado de `UserSeries.status` | **Implementado** |
| RN008 | Episódio futuro nunca é marcado | Bloqueio `airDate > hoje` em `SeriesService` + botões desabilitados na UI | **Implementado** |
| RN009 | Exclusão preserva dados relacionados salvo ação explícita | `onDelete: Restrict/SetNull`, `deletedAt` e Trigger B1 (`Collection`) | **Implementado** |
| RN010 | Assistidos não voltam às recomendações | Filtro `!isWatched` em `RecommendationsService` | **Implementado** |
| RN011 | Não inventar dados ausentes | Campos anuláveis, badge "Desconhecida", sem substituição artificial | **Implementado** |
| RN012 | Streaming e lançamento tratados como voláteis | `ContentAvailability.checkedAt` + `tmdbFetchedAt` / `omdbFetchedAt` | **Implementado** |
| RN013 | Match Coop decidido exclusivamente no servidor | Transação com `FOR UPDATE` (`CoopRoom -> CoopRound`) em `CoopService` | **Implementado** |
| RN014 | Sem exposição individual em recomendações colaborativas | N/A no MVP pela decisão **D7** | **Adiado (D7)** |
| RN015 | Desfazer swipe restaura estado anterior | `Swipe.previousState` restaurado atomicamente em `DiscoveryService.undo` | **Implementado** |

---

## 3. Requisitos Não Funcionais (`RNF001`–`RNF049`)

| ID | Descrição | Atendimento no Projeto | Status |
|---|---|---|---|
| RNF001 | Desempenho e consultas rápidas | Índices FKs/GIN/parciais + cache Redis/memória + E2E rápido (< 20s suíte completa) | **Implementado** |
| RNF002 | Paginação / carregamento progressivo | `page`/`limit` em Biblioteca, Busca, Histórico, Recomendações, Notificações | **Implementado** |
| RNF003 | Imagens otimizadas | URLs TMDB `w342`/`w500` + `POSTER_PLACEHOLDER_SVG` + capas `max 2 MB` | **Implementado** |
| RNF004 | Cache de APIs externas | `RedisService` (fallback memória) + TTLs TMDB/OMDb em `CatalogService` | **Implementado** |
| RNF005 | Índices adequados e comprovados | 9 índices manuais + `EXPLAIN` em `01-migration-catalog.pg.spec.ts` | **Implementado** |
| RNF006 | Processamento assíncrono/rastreável | Status `PENDING/DONE/FAILED` em `YearlyRetrospective` e `DataExport` | **Implementado** |
| RNF007 | Autenticação robusta | `bcrypt` cost 10, JWT `HS256`, rotação de `RefreshToken`, reset atômico | **Implementado** |
| RNF008 | Autorização por dono dos dados | `userId` validado em todas as rotas privadas (retornando 403/404) | **Implementado** |
| RNF009 | Segredos fora do código e frontend | `.env` no `.gitignore`; TMDB/OMDb/JWT apenas no backend | **Implementado** |
| RNF010 | HTTPS em produção | Helmet (`Strict-Transport-Security`), CORS restrito; TLS terminado em proxy | **Implementado (Infra/Proxy)** |
| RNF011 | Proteção de dados pessoais | Senhas hash, tokens reset hash SHA-256, sanitização de exportações públicas | **Implementado** |
| RNF012 | Expiração e renovação de sessões | Rotação atômica com detecção de reuso e revogação de família | **Implementado** |
| RNF013 | Validação de entrada | `ZodValidationPipe` global por rota/body/query/param + magic bytes | **Implementado** |
| RNF014 | Rate limiting (D5) | `@nestjs/throttler` por rota (`auth`, `login`, `forgot-password`, padrão) | **Implementado** |
| RNF015 | Links privados seguros | Tokens criptográficos (`randomBytes`) + revogação + expiração de convite Coop | **Implementado** |
| RNF016 | LGPD | `DELETE /auth/me` remove dados/arquivos e anonimiza Coop | **Implementado** |
| RNF017 | Transparência de dados | Documentação de arquitetura e controles em `/configuracoes` e `/perfil/gosto` | **Implementado** |
| RNF018 | Exportação e exclusão completas | CSV/JSON/PDF em `/estatisticas` e exclusão de conta em `/configuracoes` | **Implementado** |
| RNF019 | Anonimização em dados colaborativos | N/A no MVP pela decisão **D7** | **Adiado (D7)** |
| RNF020 | Minimização de dados | Apenas `RefreshToken.userAgent` opcional além do cadastro mínimo | **Implementado** |
| RNF021 | Disponibilidade e recuperação | `AllExceptionsFilter`, healthcheck e migrações idempotentes | **Implementado** |
| RNF022 | Integridade referencial e restrições | 19 CHECKs, 4 arrays NOT NULL, FKs Restrict/SetNull/Cascade, Trigger B1 | **Implementado** |
| RNF023 | Consistência e concorrência | Ordem canônica de lock `FOR UPDATE` validada em `03-coop-concurrency.pg.spec.ts` | **Implementado** |
| RNF024 | Backup e recuperação | Exportações + scripts/documentação Docker e PostgreSQL | **Implementado (Infra)** |
| RNF025 | Resiliência a falhas TMDB/OMDb | Timeouts curtos, cache DB de fallback e operação normal sem rede externa | **Implementado** |
| RNF026 | Coop tolera desconexão | Reconexão Socket.IO sem alterar `leftAt`; estado mantido no PostgreSQL | **Implementado** |
| RNF027 | Interface intuitiva | Fluxos guiados em português nas 26 rotas App Router | **Implementado** |
| RNF028 | Responsividade | Layout responsivo Tailwind CSS 4 em mobile e desktop | **Implementado** |
| RNF029 | Acessibilidade | Labels, `aria-*`, `role="tab"`, navegação por teclado em Descoberta e Coop | **Implementado** |
| RNF030 | Alternativas aos gestos | Botões explícitos e atalhos de teclado junto aos cards de swipe | **Implementado** |
| RNF031 | Feedback visual e desfazer | `AlertBanner`, toasts/banners e ação Desfazer em Descoberta e Timeline | **Implementado** |
| RNF032 | Consistência visual | Sistema de tokens CSS + `AppShell`, `Card`, `Button`, `Badge`, `PopcornRating` | **Implementado** |
| RNF033 | Internacionalização de conteúdo | `languageContent` aplicado no catálogo/recomendações/sorteio e UI pt-BR | **Implementado (MVP)** |
| RNF034 | Navegadores modernos | React 19 + Next.js 16 + Playwright Chromium validado | **Implementado** |
| RNF035 | Móvel e desktop | Media queries e grids adaptativos | **Implementado** |
| RNF036 | PWA / Push | Modelo `PushDevice` e fluxo notificações; Service Worker offline fora do MVP | **Implementado (MVP)** |
| RNF037 | Evolução mobile nativa | API REST JSON + JWT + WebSocket desacoplada | **Implementado** |
| RNF038 | Modularidade | Monorepo `@cinematch/shared`, `@cinematch/database`, 13 módulos NestJS | **Implementado** |
| RNF039 | Separação de camadas | Controllers/DTOs/Services/Engine/Helpers distintos | **Implementado** |
| RNF040 | Documentação | `README.md`, `ACOMPANHAMENTO_DESENVOLVIMENTO.md`, `MATRIZ_RASTREABILIDADE_FINAL.md` | **Implementado** |
| RNF041 | Controle de versão Git | Guardrail de migrations + `.gitignore` rígido para `.env` e artefatos locais | **Implementado** |
| RNF042 | Testes de regras críticas | Unitários, integração PG 16 e E2E Playwright cobrindo invariantes | **Implementado** |
| RNF043 | Escalabilidade gradual | Stateless API + Redis opcional + Docker Compose pronto para escalonamento | **Implementado** |
| RNF044 | Observabilidade sem vazamento | Logs Pino estruturados sem exposição de senhas, chaves ou tokens em produção | **Implementado** |
| RNF045 | Testes unitários | Jest (`55` testes backend + `19` guardrail) + Vitest (`45` testes frontend) | **Implementado** |
| RNF046 | Testes de integração | Jest E2E contra PG 16 (`38` backend) + `test:pg` (`17` banco/concorrência/drift) | **Implementado** |
| RNF047 | Testes de interface (E2E) | Playwright (`15` cenários reais ponta a ponta) | **Implementado** |
| RNF048 | Testes de concorrência do Coop | `03-coop-concurrency.pg.spec.ts` (4 conexões PG simultâneas) | **Implementado** |
| RNF049 | Testes de recuperação e drift | `04-shadow-drift-guardrail.pg.spec.ts` (drift zero + drift positivo controlado) | **Implementado** |

---

## 4. Resumo Quantitativo Final

- **Total de requisitos rastreados:** **258** (`194` RF + `15` RN + `49` RNF)
- **Implementados integralmente ou conforme escopo MVP aprovado (`D1–D10`, `N1–N7`, `S1–S5`, `T2–T11`):** **255**
- **Adiados explicitamente por decisão arquitetural (`D7` — recomendações colaborativas anônimas):** **3** (`RF100`, `RN014`, `RNF019`)
- **Falhas críticas abertas em auditoria independente final:** **0**
