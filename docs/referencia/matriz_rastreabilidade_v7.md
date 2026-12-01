# CineMatch — Matriz de rastreabilidade individual (Revisão 7 — candidata)

Fonte: `DOCUMENTACAO_CINEMATCH.md`. Numeração conferida por script: RF001–RF194 (194), RN001–RN015 (15), RNF001–RNF049 (49), sem lacunas ou duplicatas.
Módulos (faixas verificadas por script): M1 RF001–015 · M2 RF016–027 · M3 RF028–040 · M4 RF041–050 · M5 RF051–064 · M6 RF065–075 · M7 RF076–093 · M8 RF094–140 · M9 RF141–151 · M10 RF152–168 · M11 RF169–183 · M12 RF184–194.

**Camadas:** UI = frontend · API = backend (regra/serviço) · DB = schema/constraint · JOB = worker/agendador · EXT = TMDB/OMDb/FCM · INFRA = infraestrutura.
**Situação:** **Modelado** = o schema guarda os dados necessários · **Parcial** = falta dado, regra ou decisão (ver nota) · **Não modelado** = ainda sem estrutura · **N/A (BD)** = não exige estrutura de banco (as entidades citadas só fornecem dados de entrada).
"Modelado" significa apenas que o schema tem onde guardar o dado. Não significa que a regra esteja implementada. Revisão 7 (candidata) sobre `schema_v7.prisma`, validada com Prisma 6.19.3 (`validate`, `generate`, `migrate diff` e `test_v7.js`). Incorpora N1–N7 e S1–S5; ainda pendente de aprovação humana e verificação em PostgreSQL real.

## Requisitos funcionais

| ID | Resumo | Mód | Entidades | Camada | Situação |
|---|---|---|---|---|---|
| RF001 | Filmes e séries separados na descoberta | 1 | Content.type | API, UI | Modelado |
| RF002 | Cartão com pôster, título, ano, gênero, nota | 1 | Content, ContentTranslation, ContentGenre | UI, API | Modelado |
| RF003 | Gestos de swipe e botões equivalentes | 1 | Swipe, UserContent | UI, API | Modelado |
| RF004 | SMART ligado/desligado, filtros valem nos dois | 1 | UserSettings.smartEnabled | API | Modelado |
| RF005 | SMART aprende com notas, gêneros, pessoas, franquias, etc. | 1 | TasteProfile, TasteWeight, Swipe, UserContent | API, JOB | Parcial: fórmula do algoritmo ainda não definida |
| RF006 | Equilíbrio familiar × descoberta | 1 | (algoritmo) | API | N/A (BD) |
| RF007 | Filtros combináveis (gênero, ano, notas, país, classificação, status) | 1 | Content (`effectiveBrAge`), ContentGenre, ContentCertification (`brEquivalentAge`) | API | Parcial: classificação BR modelada (S3/N7); nota IMDb depende de enriquecimento OMDb |
| RF008 | Escolha de gêneros; sem seleção = variedade | 1 | Genre, ContentGenre | API, UI | Modelado |
| RF009 | Conteúdos futuros com status e data; não marcar como assistido | 1 | Content.status, releaseDate | API | Modelado (bloqueio é regra de API) |
| RF010 | Reapresentação: avaliados não voltam; pulados voltam após intervalo | 1 | Swipe, UserContent, UserSettings.skipReappearDays, BlockedEntity | API | Modelado |
| RF011 | Bloquear títulos, pessoas, franquias | 1 | BlockedEntity | API, UI | Modelado |
| RF012 | Desfazer interação | 1 | Swipe.undoneAt, previousState | API | Modelado |
| RF013 | Carregar mais cartões e atualização manual | 1 | — | API, UI | N/A (BD) |
| RF014 | Sem resultados: motivo e sugestões | 1 | — | API, UI | N/A (BD) |
| RF015 | Avaliar após marcar é opcional (configurável) | 1 | UserSettings.promptRatingAfterWatched | UI | Modelado |
| RF016 | Página de detalhes própria | 2 | Content + relações | API, UI | Modelado |
| RF017 | Pôster, fundo, títulos original/traduzido, sinopse, gêneros, nota TMDB | 2 | Content, ContentTranslation, ContentGenre | API | Modelado |
| RF018 | Duração, classificação, elenco, trailer, IMDb, Metascore, RT, prêmios, dados técnicos | 2 | Content, ContentCertification (`brEquivalentAge`), ContentVideo, PersonOnContent | API, EXT | Parcial: classificação original + equivalência BR modeladas; prêmios em texto livre OMDb |
| RF019 | Elenco com foto, nome, personagem; expandir | 2 | PersonOnContent.castOrder, character | API, UI | Modelado |
| RF020 | Trailer in-app com alternativa YouTube | 2 | ContentVideo | UI | Modelado |
| RF021 | Sinopse expansível | 2 | — | UI | N/A (BD) |
| RF022 | Relacionados: franquia, diretor, elenco, tema | 2 | ContentFranchise, PersonOnContent, ContentKeyword | API | Parcial: similaridade temática vem do TMDB em tempo real, sem tabela |
| RF023 | Franquias: ordem de lançamento e cronológica | 2 | ContentFranchise.releaseOrder, chronologicalOrder | API | Parcial: TMDB não fornece ordem cronológica; fonte não definida |
| RF024 | Classificação conforme país de origem | 2 | ContentCertification (`country`, `certification`, `brEquivalentAge`), Content (`effectiveBrAge`) | API | Modelado (exibe selo original do país e filtra pela escala BR) |
| RF025 | Favoritos, Wishlist, assistido, gostei, nota, coleções | 2 | UserContent, CollectionItem | API | Modelado |
| RF026 | Proteção contra spoilers (sem prometer perfeição) | 2 | UserSettings.strictSpoilerProtection | API | Parcial: não há fonte confiável de sinalização de spoiler |
| RF027 | Compartilhar por link e imagem com nota pessoal | 2 | Content, UserContent.rating | API, UI | N/A (BD) |
| RF028 | Assistidos, Wishlist, Favoritos independentes | 3 | UserContent (3 flags + datas) | API | Modelado |
| RF029 | Subcategorias Todos/Filmes/Séries | 3 | Content.type | API | Modelado |
| RF030 | Grade/lista mantida entre abas | 3 | UserSettings.listViewMode | UI | Modelado |
| RF031 | Nota 1–5 pipocas; ausência = nulo | 3 | UserContent.rating (+CHECK), WatchSession.rating | DB, API | Modelado (N2: `UserContent.rating` tem prioridade; se nula, fallback para média de `WatchSession.rating`) |
| RF032 | Avaliação rápida (segurar pôster) | 3 | UserContent.rating | UI | N/A (BD) |
| RF033 | Ordenações (adição, nome, notas, popularidade, lançamento, duração) | 3 | UserContent.*AddedAt, UserContent.rating, WatchSession.rating, Content | API | Modelado (N2: ordenação por nota usa `UserContent.rating` com fallback para média das sessões) |
| RF034 | Remover de Assistidos: perguntar Favoritos; manter ou apagar nota | 3 | UserContent, WatchSession, Activity | API | Modelado (N5: preserva `WatchSession`, `UserContent.rating`, histórico e estatísticas; perguntar Favoritos) |
| RF035 | Registro principal + várias sessões | 3 | UserContent, WatchSession | API | Modelado |
| RF036 | Sessão: data, hora, nota, observação | 3 | WatchSession | API | Modelado |
| RF037 | Média das sessões avaliadas, não editável | 3 | WatchSession.rating (derivado), UserContent.rating | API | Modelado (N2/T3: média das sessões é métrica derivada e atua como fallback quando `UserContent.rating` for nula) |
| RF038 | Observação geral e por sessão | 3 | UserContent.note, WatchSession.note | API | Modelado |
| RF039 | Remoção imediata com desfazer | 3 | Activity | API, UI | Parcial: mecanismo genérico de desfazer não definido |
| RF040 | Exportar Minha Lista (CSV/JSON) | 3 | DataExport + entidades de usuário | API, JOB | Modelado |
| RF041 | Busca unificada filmes/séries | 4 | Content, ContentTranslation | API | Modelado |
| RF042 | Busca por título, ator, diretor, franquia, keyword, gênero | 4 | ContentTranslation, Person, PersonOnContent, Franchise, Keyword, Genre | API, DB | Modelado (Opção A: qualificação independente de `unaccent`, dicionário `::regdictionary`, `gin_trgm_ops` e `OPERATOR(<schema>.%)` / `OPERATOR(<schema>.<%)` com fail-fast; REINDEX INDEX CONCURRENTLY fora de transação) |
| RF043 | Sugestões com debounce | 4 | ContentTranslation(title) | UI, API | Parcial: depende de índice GIN trigram (`<trgm_schema>.gin_trgm_ops` + `public.immutable_unaccent(lower(...))`) e consultas com `OPERATOR(<trgm_schema>.%)` / `OPERATOR(<trgm_schema>.<%)` |
| RF044 | Filtros avançados combináveis, recolhidos | 4 | Content (`effectiveBrAge`), ContentCertification, UserContent | API, UI | Modelado (S3/N7: inclui filtro conservador por escala BR) |
| RF045 | Ordenar por relevância, popularidade, notas, data, A–Z, data no catálogo | 4 | Content (tmdbPopularity, createdAt…), ts_rank | API | Modelado |
| RF046 | Grade/lista nos resultados | 4 | UserSettings.searchViewMode | UI | Modelado |
| RF047 | Pesquisas salvas (nomear, reexecutar, editar, renomear, excluir) | 4 | SavedSearch | API | Modelado |
| RF048 | Histórico de buscas recentes (repetir, excluir, limpar) | 4 | SearchHistory | API | Modelado |
| RF049 | Agrupar resultados por franquia (opcional) | 4 | ContentFranchise | API | Modelado |
| RF050 | Nenhum resultado: correções, semelhantes, ampliar filtros | 4 | — (`OPERATOR(<trgm_schema>.%)` / `<trgm_schema>.similarity`) | API | N/A (BD) |
| RF051 | Coleções manuais | 5 | Collection, CollectionItem | API | Modelado |
| RF052 | Sugerir coleções inteligentes (só com aprovação) | 5 | SmartCollectionSuggestion | API, JOB | Modelado |
| RF053 | Automação ligável/desligável | 5 | UserSettings.smartCollectionsAutomation | JOB | Modelado |
| RF054 | Ver/editar critérios; mudanças sugeridas exigem aprovação | 5 | Collection.smartCriteria, SmartCollectionSuggestion | API | Modelado (formato do JSON de critérios a definir) |
| RF055 | Edição manual preservada na recalibração | 5 | CollectionItem.state/source | API | Modelado |
| RF056 | Prévia de entradas/saídas | 5 | SmartCollectionSuggestion.preview | API | Modelado |
| RF057 | Sem limite de coleções | 5 | — | — | N/A (BD) |
| RF058 | Grade/lista, fixar várias, reordenar | 5 | Collection.pinned, sortOrder, UserSettings.collectionViewMode | API, UI | Modelado |
| RF059 | Capa automática/personalizada/retorno | 5 | Collection.coverMode, coverContentId, coverImageKey | API | Modelado |
| RF060 | Duplicar só coleções manuais | 5 | Collection, CollectionItem | API | Modelado |
| RF061 | Itens permanecem se saírem de Minha Lista | 5 | CollectionItem (sem FK para UserContent) | DB | Modelado |
| RF062 | Compartilhar por link/imagem sem tornar pública | 5 | Collection.shareToken | API | Modelado |
| RF063 | Lixeira e restauração | 5 | Collection.deletedAt | API, JOB | Modelado |
| RF064 | Excluir coleção não apaga conteúdos | 5 | FKs Restrict/Cascade | DB | Modelado |
| RF065 | Linha do tempo cronológica | 6 | Activity | API | Modelado |
| RF066 | Tipos de atividade | 6 | Activity.type | API | Modelado |
| RF067 | Dados do registro (conteúdo, data, hora, tipo, nota, obs.) | 6 | Activity | API | Modelado |
| RF068 | Editar registros | 6 | Activity (`sessionId`), WatchSession | API | Modelado (N3/S5: somente atividades de `WatchSession` são editáveis, atualizando origem e projeção; demais eventos somente leitura) |
| RF069 | Lixeira/restaurar/excluir; não remove de Minha Lista | 6 | Activity.deletedAt, WatchSession, DiaryEntry.activityId (SetNull) | API | Modelado (N3: excluir atividade da timeline não apaga a `WatchSession` de origem nem o diário) |
| RF070 | Diário livre, vínculos opcionais | 6 | DiaryEntry | API | Modelado |
| RF071 | Diário só textual | 6 | DiaryEntry.body | — | Modelado |
| RF072 | Linha do tempo ou calendário | 6 | Activity, DiaryEntry | UI | N/A (BD) |
| RF073 | Busca textual e filtros no diário | 6 | DiaryEntry.body, Activity | API, DB | Modelado (T11: Opção A com `to_tsvector('simple', public.immutable_unaccent(...))` unificado; `REINDEX INDEX CONCURRENTLY` fora de transação) |
| RF074 | Exportar histórico/diário (PDF/JSON/CSV) | 6 | DataExport | API, JOB | Modelado |
| RF075 | Estatísticas básicas no diário | 6 | (derivado) | API | N/A (BD) |
| RF076 | Marcar/corrigir/desmarcar episódio com data | 7 | UserEpisodeProgress | API | Modelado |
| RF077 | Lote: episódio, temporada, todos os lançados; nunca futuros | 7 | UserEpisodeProgress, Episode.airDate | API | Modelado (regra de futuro é de API) |
| RF078 | Data automática; data passada em lote; editável | 7 | UserEpisodeProgress.watchedAt | API | Modelado |
| RF079 | Progresso, restantes, próximo; futuros à parte | 7 | (derivado) | API | Modelado |
| RF080 | Status: Quero assistir, Assistindo, Pausada, Concluída, Abandonada | 7 | UserSeries.status, UserContent.isWatched | API, JOB | Modelado (N4: `COMPLETED` inclui em Assistidos; remoção manual preserva histórico de episódios e sessões) |
| RF081 | Abandono após 90 dias, configurável/desativável; Pausada isenta | 7 | UserSettings.abandonAfterDays, UserSeries.lastInteractionAt | JOB | Modelado |
| RF082 | Nova temporada reabre como Assistindo | 7 | UserSeries, Episode, UserContent.isWatched | JOB | Modelado (N4: nova temporada não altera `COMPLETED`; ao assistir novos episódios muda para `WATCHING` e permanece em Assistidos) |
| RF083 | Notificações de episódios opcionais | 7 | UserSeries.notifyNewEpisodes, NotificationPreference | API | Modelado |
| RF084 | Destacar próximo episódio | 7 | (derivado) | API | Modelado |
| RF085 | Nota e comentário por episódio | 7 | UserEpisodeProgress.rating, comment | API | Modelado |
| RF086 | Nota da temporada: média, editável | 7 | UserSeasonRating | API | Modelado |
| RF087 | Nota da série: média das temporadas, editável | 7 | UserContent.rating (override) | API | Parcial: nulo = automático colide com "sem nota" |
| RF088 | Recálculo; nota manual preservada | 7 | UserSeasonRating, UserContent.rating | API | Modelado |
| RF089 | Comentário editável/removível | 7 | UserEpisodeProgress.comment | API | Modelado |
| RF090 | Reassistir episódio sem nova sessão | 7 | UserEpisodeProgress | API | Modelado |
| RF091 | Séries em lançamento: concluída e reaberta | 7 | UserSeries.completedAt, UserSeries.status, UserContent.isWatched | JOB | Modelado (N4: mantém em Assistidos e só passa a `WATCHING` quando o usuário assistir novo episódio) |
| RF092 | Cancelamento: sugerir, usuário decide | 7 | Content.status = CANCELED, UserSeries | API, UI | Modelado |
| RF093 | Séries usam as mesmas listas/coleções | 7 | UserContent, Collection | API | Modelado |
| RF094 | Algoritmo considera notas, gêneros, pessoas, franquias, histórico, etc. | 8 | TasteProfile/Weight, UserContent.rating, WatchSession.rating, Swipe, Activity | API, JOB | Parcial: N2 aplicado às notas; "padrões de comportamento" fora do escopo do MVP (D7) |
| RF095 | Aprendizado contínuo; histórico preservado | 8 | TasteWeight, TasteSnapshot | JOB | Modelado |
| RF096 | Personalização, bloqueios, desativar aprendizado | 8 | UserSettings, BlockedEntity | API | Modelado |
| RF097 | Perfil de gosto visível e editável (pesos) | 8 | TasteWeight.manualWeight | API, UI | Modelado |
| RF098 | Explicação simples/detalhada (D2) | 8 | Recommendation.factors | API | Modelado |
| RF099 | Familiar × descoberta | 8 | UserSettings.boldness | API | N/A (BD) |
| RF100 | Recomendações colaborativas anônimas | 8 | — | API | Não modelado (adiado pela D7) |
| RF101 | Recomendação por texto/filtros | 8 | — | API | N/A (BD) (texto livre tipo "comédia leve" exige tradução para filtros; fonte não definida) |
| RF102 | Recomendação por conteúdo de referência | 8 | Content, ContentKeyword, ContentGenre | API | N/A (BD) |
| RF103 | Recomendar franquias, tipos de relação | 8 | ContentFranchise.kind, UserContent | API | Parcial: TMDB não informa sequência/prequel/remake |
| RF104 | Assistidos não voltam | 8 | UserContent.isWatched | API | Modelado |
| RF105 | Wishlist/Favoritos identificados; prioridade reduzida após remoção | 8 | UserContent, Activity, Recommendation.flags | API | Modelado |
| RF106 | Recuperar avaliação antiga | 8 | UserContent.rating (mantida) | API | Modelado |
| RF107 | Feedback relevante/irrelevante | 8 | RecommendationFeedback | API | Modelado |
| RF108 | Lista só muda a pedido; preservar ou substituir | 8 | RecommendationBatch | API | Modelado |
| RF109 | Seções reorganizáveis/ocultáveis | 8 | Recommendation.section, UserSettings.recommendationSectionLayout | API, UI | Modelado |
| RF110 | Histórico filtrável; excluir individual ou total | 8 | RecommendationBatch, Recommendation | API | Modelado |
| RF111 | Compatibilidade estimada e nível | 8 | Recommendation.score, level | API | Modelado (T4: exibir % estimada derivada deterministicamente do content-based, com aviso explícito) |
| RF112 | Mistas/filmes/séries; priorizar | 8 | UserSettings.contentMix | API | Modelado |
| RF113 | Popularidade separada por tipo | 8 | UserSettings.moviePopularity, seriesPopularity | API | Modelado |
| RF114 | Hidden Gems, sinalizar poucas avaliações | 8 | Content.tmdbVoteCount, tmdbPopularity | API | Parcial: "baixo orçamento/independente" sem dado armazenado |
| RF115 | Tendências gerais e entre gostos semelhantes | 8 | Content.tmdbPopularity | API | Parcial: parte colaborativa adiada (D7) |
| RF116 | Preferência de épocas | 8 | UserSettings.eraPreference, Content.releaseYear | API | Modelado |
| RF117 | Explorar/evitar gêneros (não é bloqueio) | 8 | UserGenrePreference | API | Modelado |
| RF118 | Ousadia baixa/média/alta | 8 | UserSettings.boldness | API | Modelado |
| RF119 | Países e idiomas independentes da interface | 8 | UserSettings.preferredCountries/Languages (`@default([])`), Content.originCountries/originalLanguage | API | Modelado (S1 corrigido em v7) |
| RF120 | Serviços de streaming (Brasil), priorizar | 8 | UserStreamingProvider, ContentAvailability | API, EXT | Modelado |
| RF121 | Filtro: gratuito (c/ anúncios), assinatura, aluguel, compra | 8 | ContentAvailability.kind | API | Modelado |
| RF122 | Filtros de duração, temporadas, episódios | 8 | Content.runtimeMinutes, Series.numberOf* | API | Modelado |
| RF123 | Fontes externas e peso baixo/médio/alto; divergências | 8 | UserSettings.externalRating*, Content | API | Modelado |
| RF124 | Nota mínima com exceções justificadas | 8 | UserSettings.minExternalRating, Recommendation.flags | API | Modelado |
| RF125 | Poucas avaliações sinalizadas | 8 | Content.tmdbVoteCount, Recommendation.flags | API | Modelado |
| RF126 | Próximos lançamentos, notificação opt-in | 8 | Content, NotificationPreference, UserReleaseAlert, Notification (`dedupeKey`) | API, JOB | Modelado (S2/N6: alertas individuais e globais independentes, 3 marcos e deduplicação) |
| RF127 | Séries canceladas identificadas | 8 | Content.status | API | Modelado |
| RF128 | Classificação desconhecida identificada | 8 | Content.effectiveBrAge, ContentCertification.brEquivalentAge | API | Modelado (N7/S3: `NULL` = desconhecida/sem equivalência; oculta se limite ativo, visível se sem limite) |
| RF129 | Limites de classificação por tipo | 8 | UserSettings.maxCertificationMovie/Series (Int), Content.effectiveBrAge, ContentCertification.brEquivalentAge | API, DB | Modelado (S3/N7: escala BR `0,10,12,14,16,18`, prioridade `BR > origem > US > outros`, CHECKs na migration) |
| RF130 | Semelhantes: priorizar não adicionados à Wishlist | 8 | UserContent | API | N/A (BD) |
| RF131 | Sem controle extra de diversidade | 8 | — | API | N/A (BD) |
| RF132 | Seções temáticas/sazonais | 8 | Recommendation.section, Keyword | API, JOB | Parcial: curadoria/critério de cada seção não definido |
| RF133 | Prêmios como fator e seção própria | 8 | Content.awardsText | API | Parcial: texto livre da OMDb, sem estrutura |
| RF134 | Comparação reutiliza recurso geral | 8 | — | UI | N/A (BD) |
| RF135 | Compartilhar recomendação sem % nem razões | 8 | Recommendation (omitidos no DTO público) | API, UI | N/A (BD) (T4: % exibida na UI privada, nunca compartilhada) |
| RF136 | Perfis de gosto múltiplos | 8 | TasteProfile.kind = CLUSTER | JOB | Parcial: clusterização não definida |
| RF137 | Continuar Assistindo independente | 8 | UserSeries, UserEpisodeProgress | API | Modelado |
| RF138 | Abandonados voltam com prioridade reduzida | 8 | UserSeries.abandonedAt | API | Modelado |
| RF139 | Proteção reforçada contra spoilers | 8 | UserSettings.strictSpoilerProtection | API | Parcial: ver RF026 |
| RF140 | Decaimento temporal | 8 | timestamps existentes | API | N/A (BD) |
| RF141 | Painel geral | 9 | (derivado) | API, UI | N/A (BD) |
| RF142 | Estatísticas de filmes | 9 | UserContent, WatchSession, Content, ContentGenre, PersonOnContent | API | Modelado (N2/N5: filmes únicos baseados no histórico de visualização; nota efetiva com fallback) |
| RF143 | Estatísticas de séries | 9 | UserSeries, UserEpisodeProgress, Season, Episode.runtimeMinutes | API | Modelado (horas dependem de runtime existir) |
| RF144 | Atividade por dia/semana/mês/ano | 9 | WatchSession.watchedAt, UserEpisodeProgress.watchedAt, User.timeZone | API | Modelado |
| RF145 | Gráficos | 9 | — | UI | N/A (BD) |
| RF146 | Comparar períodos | 9 | (derivado), YearlyRetrospective.snapshot | API | Modelado |
| RF147 | Retrospectiva anual | 9 | YearlyRetrospective | JOB | Modelado |
| RF148 | Retrospectiva como imagem (PNG e PDF, D6) | 9 | YearlyRetrospective.imageKey, pdfKey | JOB | Modelado |
| RF149 | Filtros: filmes, séries, temporadas, episódios, períodos | 9 | (derivado) | API | Modelado |
| RF150 | Sessões ≠ conteúdos únicos | 9 | WatchSession, UserContent | API | Modelado (N5: contagem de filmes únicos considera histórico de visualização mesmo após remoção de Assistidos) |
| RF151 | Informar ausência de dados | 9 | — | API, UI | N/A (BD) |
| RF152 | Criar sala privada | 10 | CoopRoom | API | Modelado |
| RF153 | Entrar por código/link; mínimo 2 | 10 | CoopRoom.code, inviteExpiresAt, CoopParticipant, CoopRoundEndReason.INSUFFICIENT_PARTICIPANTS | API | Modelado |
| RF154 | Mesmos conteúdos, ordem individual | 10 | CoopRoundContent | API | Modelado |
| RF155 | Escolhas privadas até o fim da rodada | 10 | CoopVote | API | Modelado (sigilo é regra de API) |
| RF156 | Indicar interesse | 10 | CoopVote.liked | API | Modelado |
| RF157 | Critério ceil(n×0,75) | 10 | CoopRound.requiredVotes (+CHECK), CoopRoundParticipant.exitedAt, CoopParticipant.leftAt/anonymizedAt | API, DB | Modelado (`requiredVotes` mantido; `activeUnvoted` exige `exitedAt IS NULL`, `leftAt IS NULL`, não anonimizado e sem voto; matches prévios nunca invalidados) |
| RF158 | Encerra com 3 matches | 10 | CoopRound.targetMatches, matchCount, endReason (`TARGET_REACHED`) | API | Modelado (prioridade 1 na avaliação de encerramento sob `SELECT ... FOR UPDATE`) |
| RF159 | Catálogo esgotado | 10 | CoopRound.endReason (`TARGET_REACHED` → `ROOM_CLOSED` → `INSUFFICIENT_PARTICIPANTS` → viabilidade → `CATALOG_EXHAUSTED`/`QUORUM_UNREACHABLE`) | API | Modelado |
| RF160 | Resultado com nº de interessados | 10 | CoopRoundContent.likeCount, matchedAt, CoopVote | API | Modelado (`CoopVote` é fonte de verdade; `likeCount` atualizado transacionalmente e verificado por auditoria) |
| RF161 | Sorteio, novo sorteio ou escolha manual | 10 | CoopRound.chosenContentId, chosenMethod | API | Modelado |
| RF162 | Adicionar à lista individual sem marcar assistido | 10 | UserContent | API | Modelado |
| RF163 | Histórico de rodadas | 10 | CoopRound, CoopRoundParticipant (exitedAt), CoopRoundContent, CoopVote, CoopParticipant (alias, anonymizedAt) | API | Modelado (votos e matches preservados integralmente após saída ou anonimização) |
| RF164 | Revanche na mesma sala | 10 | CoopRound.number | API | Modelado |
| RF165 | Participantes congelados | 10 | CoopRoundParticipant (`exitedAt` registra saída na rodada sem liberar entrada de novos participantes) | DB, API | Modelado |
| RF166 | Desconexão ≠ saída | 10 | CoopParticipant.leftAt, lastSeenAt | API | Modelado |
| RF167 | Saída do criador: transferir ou encerrar | 10 | CoopRoom.ownerId? (SetNull), status, CoopParticipant, CoopRound (`ROOM_CLOSED`) | API | Modelado (ordem padrão `CoopRoom` → `CoopRound` ativa `FOR UPDATE`; multi-sala `ORDER BY id ASC`; encerramento seguro se sem rodada ativa) |
| RF168 | Match calculado no backend | 10 | CoopRound, CoopRoundContent, CoopVote | API | Modelado (ordem única `CoopRoom` → `CoopRound` ativa `FOR UPDATE` em voto, saída, anonimização, dono e encerramento) |
| RF169 | Área de perfil/conta | 11 | User, PasswordResetToken | API, UI | Modelado (N1/S4: inclui recuperação de senha por e-mail; sem verificação de e-mail no MVP) |
| RF170 | Perfil de gosto editável | 11 | TasteWeight | API | Modelado |
| RF171 | Preferências gerais | 11 | UserSettings | API | Modelado |
| RF172 | Tema claro/escuro/sistema | 11 | UserSettings.theme | UI | Modelado |
| RF173 | SMART sem apagar dados | 11 | UserSettings.smartEnabled | API | Modelado |
| RF174 | Desativar personalização/aprendizado | 11 | UserSettings.learningEnabled | API | Modelado |
| RF175 | Redefinir perfil escolhendo dados | 11 | TasteProfile.learningSince, TasteSnapshot | API | Parcial: seleção de dados só por data |
| RF176 | Gerenciar bloqueios | 11 | BlockedEntity | API | Modelado |
| RF177 | Serviços de streaming | 11 | UserStreamingProvider | API | Modelado |
| RF178 | Limites de classificação por tipo | 11 | UserSettings.maxCertificationMovie/Series (Int), Content.effectiveBrAge | API, DB | Modelado (S3/N7: escala BR `0,10,12,14,16,18` + CHECK na migration) |
| RF179 | Pedir avaliação após marcar | 11 | UserSettings.promptRatingAfterWatched | UI | Modelado |
| RF180 | Automação de coleções | 11 | UserSettings.smartCollectionsAutomation | JOB | Modelado |
| RF181 | Período de abandono | 11 | UserSettings.abandonAfterDays | JOB | Modelado |
| RF182 | Categorias e frequência de notificações | 11 | NotificationPreference | API | Modelado |
| RF183 | Exportação, gestão e exclusão de conta (LGPD) | 11 | DataExport, User.deletionRequestedAt, FKs Cascade | API, JOB | Parcial: política de privacidade e prazos de exclusão ainda indefinidos |
| RF184 | Central de notificações | 12 | Notification | API, UI | Modelado |
| RF185 | Avisos de episódios/temporadas | 12 | Notification, PushDevice, UserSeries | JOB, EXT | Modelado |
| RF186 | Recomendações: diária/semanal/off | 12 | NotificationPreference | JOB | Modelado |
| RF187 | Aviso de próximos lançamentos | 12 | Notification (`dedupeKey`), NotificationPreference, UserReleaseAlert | JOB | Modelado (S2/N6: global e individual independentes; marcos anúncio/alteração, D-1 e D0 sem duplicação) |
| RF188 | Respeitar preferências; nada opcional imposto | 12 | NotificationPreference (padrão desligado) | API | Modelado |
| RF189 | Compartilhar conteúdos, coleções, recomendações, retrospectivas | 12 | Collection.shareToken, YearlyRetrospective.shareToken | API, UI | Modelado |
| RF190 | Onde assistir no Brasil por tipo, plataforma e fonte | 12 | ContentAvailability, StreamingProvider | EXT, API | Modelado |
| RF191 | Sortear da Wishlist com filtros | 12 | UserContent | API | N/A (BD) |
| RF192 | Comparar conteúdos lado a lado | 12 | Content, UserContent | UI, API | N/A (BD) |
| RF193 | Backup/exportação CSV, JSON, PDF | 12 | DataExport | API, JOB | Modelado |
| RF194 | Links abrem página web sem app | 12 | Collection.shareToken, Content | UI, API | Modelado |

## Regras de negócio

| ID | Resumo | Entidades | Camada | Situação |
|---|---|---|---|---|
| RN001 | Filmes, séries, temporadas e episódios com IDs e relações próprios | Content, Series, Season, Episode | DB | Modelado |
| RN002 | Distinguir filmes e séries | Content.type, Series | DB, API | Parcial: garantir que Series só aponte para type = SERIES exige trigger/validação |
| RN003 | Nota pessoal independente das externas | UserContent.rating × Content.*Rating | DB | Modelado |
| RN004 | Ausência de nota ≠ zero | rating nulo + CHECK 1..5 | DB | Modelado |
| RN005 | Consistência do histórico | Activity, UserContent, WatchSession | API | Modelado (N3/N5: apenas atividades de sessão editáveis; exclusão da timeline preserva sessão) |
| RN006 | Reassistir sem duplicar registro principal | UserContent PK, WatchSession | DB | Modelado |
| RN007 | Progresso independente do status da série | UserEpisodeProgress, UserSeries | DB | Modelado |
| RN008 | Episódio futuro nunca é marcado | Episode.airDate | API | Parcial: regra entre tabelas, só em serviço/trigger |
| RN009 | Exclusão não apaga dados relacionados sem ação explícita | onDelete Restrict/SetNull, deletedAt | DB | Modelado |
| RN010 | Assistidos não voltam às recomendações | UserContent.isWatched | API | Modelado |
| RN011 | Não inventar dados ausentes | colunas anuláveis, *FetchedAt | DB, API | Modelado |
| RN012 | Streaming e lançamento são voláteis | ContentAvailability.checkedAt | DB | Modelado |
| RN013 | Match decidido no servidor | CoopVote, transação | API | Modelado |
| RN014 | Sem exposição individual em recomendações colaborativas | — | API | N/A (BD): colaborativo adiado (D7) |
| RN015 | Desfazer restaura estado anterior | Swipe.previousState | API | Parcial: só cobre swipe |

## Requisitos não funcionais

| ID | Resumo | Entidades | Camada | Situação |
|---|---|---|---|---|
| RNF001 | Respostas em até 2 s | índices | API, INFRA | N/A (BD): medir com testes |
| RNF002 | Paginação/carregamento progressivo | — | API, UI | N/A (BD) |
| RNF003 | Imagens otimizadas | Content.posterPath | UI, EXT | N/A (BD) |
| RNF004 | Cache de APIs externas | Content.tmdbFetchedAt, omdbFetchedAt; Redis | API, INFRA | Parcial: política de TTL a definir |
| RNF005 | Consultas e índices adequados | 11 @@index FK (v5) + 4 novos índices v7 (`PasswordResetToken`, `UserReleaseAlert`, `Content.effectiveBrAge`, `ContentCertification.brEquivalentAge`) + Opção A | DB | Parcial: validar EXPLAIN e risco de drift em PostgreSQL real |
| RNF006 | Processamento assíncrono | YearlyRetrospective.status, DataExport.status | JOB | Modelado |
| RNF007 | Autenticação | User (`passwordHash`), RefreshToken, PasswordResetToken | API | Modelado (N1/S4: JWT próprio, recuperação de senha com hash/expiração/uso único, sem verificação de e-mail no MVP) |
| RNF008 | Autorização por dono dos dados | userId em todas as tabelas de usuário | API | Parcial: aplicada no serviço (RLS opcional) |
| RNF009 | Segredos fora do frontend/repositório | — | INFRA | N/A (BD) |
| RNF010 | HTTPS | — | INFRA | N/A (BD) |
| RNF011 | Proteção de dados pessoais | passwordHash (hash), mínimo de campos | DB, API | Parcial: criptografia em repouso a definir |
| RNF012 | Expiração e renovação de sessões | RefreshToken, PasswordResetToken | API | Modelado (N1/S4: rotação de refresh + revogação recomendada após redefinição de senha) |
| RNF013 | Validação de entrada | — | API | N/A (BD) |
| RNF014 | Rate limiting (D5) | — (Redis) | API, INFRA | N/A (BD) |
| RNF015 | Links privados seguros | shareToken, CoopRoom.inviteExpiresAt | API | Modelado |
| RNF016 | LGPD | Cascade (dados individuais), SetNull + alias/anonymizedAt (Coop), deletionRequestedAt | API | Parcial: base legal e política pendentes |
| RNF017 | Transparência dos dados coletados | — | UI, docs | N/A (BD) |
| RNF018 | Exportar e excluir dados | DataExport, deletionRequestedAt | API, JOB | Parcial: ver RF183 |
| RNF019 | Anonimização em dados colaborativos | — | JOB | Não modelado (adiado, D7) |
| RNF020 | Minimização | — (ex.: sem IP/UA permanentes, exceto RefreshToken.userAgent) | DB | Parcial: revisar a cada campo novo |
| RNF021 | Disponibilidade e recuperação | — | INFRA | N/A (BD) |
| RNF022 | Integridade | PKs, FKs, UNIQUE, CHECK (incl. escala BR v7), consistência `CoopVote` ↔ `likeCount` | DB, API | Parcial: CHECKs e `SET NOT NULL` nos arrays na futura migration SQL |
| RNF023 | Consistência e concorrência | UNIQUE, FKs compostas, ordem única `CoopRoom` → `CoopRound` ativa `FOR UPDATE` (+ `ORDER BY id ASC` multi-sala; sem lock upgrade) | DB, API | Parcial: a provar nos testes de concorrência em PostgreSQL real |
| RNF024 | Backup e recuperação | — | INFRA | N/A (BD) |
| RNF025 | Falha de TMDB/OMDb não derruba o app | *FetchedAt, cache | API | Parcial: fallback a implementar |
| RNF026 | Coop tolera desconexão | CoopParticipant.leftAt, CoopVote persistido | API | Modelado |
| RNF027 | Interface intuitiva | — | UI | N/A (BD) |
| RNF028 | Responsividade | — | UI | N/A (BD) |
| RNF029 | Acessibilidade | — | UI | N/A (BD) |
| RNF030 | Alternativas aos gestos | — | UI | N/A (BD) |
| RNF031 | Feedback visual e desfazer | — | UI | N/A (BD) |
| RNF032 | Consistência visual | — | UI | N/A (BD) |
| RNF033 | Internacionalização | UserSettings.languageUi, ContentTranslation | UI, DB | Modelado (dados); estrutura i18n do frontend a definir |
| RNF034 | Navegadores modernos | — | UI | N/A (BD) |
| RNF035 | Móvel e desktop | — | UI | N/A (BD) |
| RNF036 | PWA | PushDevice (web) | UI | N/A (BD) |
| RNF037 | Evolução mobile nativa | — | arquitetura | N/A (BD) |
| RNF038 | Modularidade | — | API, UI | N/A (BD) |
| RNF039 | Separação de camadas | — | API | N/A (BD) |
| RNF040 | Documentação | — | docs | N/A (BD) |
| RNF041 | Git | — | INFRA | N/A (BD) |
| RNF042 | Testes de regras e fluxos críticos | — | testes | N/A (BD) |
| RNF043 | Escalabilidade gradual | — | INFRA | N/A (BD) |
| RNF044 | Observabilidade sem dados sensíveis | — | API, INFRA | N/A (BD) |
| RNF045 | Testes unitários | — | testes | N/A (BD) (T10: Vitest no frontend; Jest no backend NestJS) |
| RNF046 | Testes de integração | — | testes | N/A (BD) (T10: Vitest no frontend; Jest no backend NestJS) |
| RNF047 | Testes de interface | — | testes | N/A (BD) (T10: Playwright no frontend com Tailwind CSS) |
| RNF048 | Testes de concorrência do Coop | — | testes | N/A (BD) |
| RNF049 | Testes de recuperação | — | testes | N/A (BD) |

## Resumo quantitativo de rastreabilidade (v7)

- Total de itens rastreados: **258** (`194` RF + `15` RN + `49` RNF)
- **Modelado:** 168
- **Parcial (depende de SQL manual, API externa, algoritmo ou verificação em PostgreSQL real):** 32
- **Não modelado (adiado por decisão de escopo, ex.: D7 colaborativo):** 2
- **N/A (BD) (camada de aplicação/UI/infra/testes):** 56
