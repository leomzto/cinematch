# Análises e Correções Futuras — Claquet & Claquet TV+ (`v1.10.28`)

Relatório técnico completo gerado por **10 subagentes auditores independentes** (somente leitura, sem alteração de código) simulando uso real e inspecionando todas as camadas do projeto na versão **`v1.10.28` (`versionCode 169`)** para orientar os próximos ciclos de correção e otimização.

---

## Resumo Executivo & Placar Geral

| # | Bloco Auditado | Média (0–10) | Críticos | Altos | Médios | Baixos |
| :---: | :--- | :---: | :---: | :---: | :---: | :---: |
| 1 | Descoberta, Busca, Tendências & Calendário | **7.8 / 10** | 0 | 4 | 9 | 6 |
| 2 | Recomendações, Sorteio, Séries & Conteúdo | **7.7 / 10** | 0 | 7 | 17 | 7 |
| 3 | Coop, Coleções & Compartilhamento | **7.65 / 10** | 0 | 4 | 10 | 7 |
| 4 | Histórico, Estatísticas, Watchlist & Biblioteca | **7.1 / 10** | 0 | 9 | 12 | 5 |
| 5 | Perfil, Configurações, Notificações & Auth/API | **7.9 / 10** | 0 | 1 | 14 | 8 |
| 6 | Streaming Mobile (`/stream`, `CineStreamPlayer`, Cast) | **7.3 / 10** | 2 | 7 | 7 | 4 |
| 7 | Web `/tv`, Home, Busca & Navegação D-Pad | **7.8 / 10** | 1 | 4 | 11 | 2 |
| 8 | `TVPlayerOverlay`, Modais TV, Settings, Profile & Update | **8.0 / 10** | 1 | 4 | 11 | 4 |
| 9 | Camadas Nativas (Android Mobile/TV, Tizen, webOS) | **8.1 / 10** | 1 | 1 | 5 | 6 |
| 10 | Backend NestJS, Banco Neon/Prisma & Segurança | **7.6 / 10** | 1 | 6 | 2 | 2 |
| **—** | **Média Global do Ecossistema (`v1.10.28`)** | **7.7 / 10** | **6** | **47** | **88** | **51** |

---

## Top Prioridades (P0 Críticos & P1 Altos de Maior Impacto)

### P0 — Críticos (Corrigir Primeiro)
1. **`MainActivity.java` (`L130-134`) — `"unhandled".contains("handled") == true`:** O callback de botão Back no Android verifica `result.contains("handled")`, o que dá `true` mesmo quando o JS retorna `"unhandled"`, bloqueando `webView.goBack()` e o double-back para sair.
2. **`backend/src/modules/auth/tv-pairing.controller.ts` (`L104-135`) — Enumeração de pareamento QR/PIN:** `GET /auth/tv-pair/status?code=...` não exige `deviceSecret`, permitindo enumeração de códigos de 6 dígitos para capturar `signInToken`/`tvSessionToken`.
3. **`web/src/components/cinestream/CineStreamPlayer.tsx` (`L1384-1415`) — Double-tap touch piscando controles:** `onTouchEnd` executa seek `±10s`, mas o `click` sintético subsequente dispara `toggleControlsVisibility()`.
4. **`web/src/components/cinestream/CineStreamPlayer.tsx` (`L1338-1341`) — `touchAction: 'pan-x'` bloqueia scroll vertical:** Fora do fullscreen, deslizar o dedo sobre o player impede o usuário de rolar a página até os episódios.
5. **`web/src/components/tv/TVPlayerOverlay.tsx` (`L1940-1976`) — Modo Noturno silencia streams sem CORS:** `createMediaElementSource(v)` em vídeo cross-origin sem `Access-Control-Allow-Origin` zera a saída de áudio permanentemente.
6. **`web/src/app/tv/page.tsx` (`L1014-1016`) — Back em `heroTrailer` não restaura foco:** `handleBackAction` chama `setHeroTrailer(null)` sem devolver foco a `heroTrailer.returnFocusEl`.

### P1 — Altos de Maior Impacto (Performance, UX & Segurança)
- **Serverless Vercel (`stats.service.ts:182`, `collections.service.ts:933`):** Escrita/leitura de exportações e capas em `process.cwd()/uploads` falha em produção serverless (read-only); migrar para Object Storage ou `/tmp` com streaming.
- **Neon / Prisma (`catalog.service.ts`, `stats.service.ts`):** `syncFromTmdb` faz dezenas/centenas de `upsert` sequenciais e `loadUserStatsData` carrega tabelas inteiras sem agregação SQL.
- **Segurança Backend (`tv-token.util.ts`, `addon-security.service.ts`):** Token de TV de 30 dias sem `jti`/revogação nem escopo restrito; risco de DNS Rebinding (TOCTOU) e bufferização sem limite no `fetchTextSafely` chunked.
- **Android Updater (`ClaquetUpdaterPlugin.java`):** Bloco duplicado de `canRequestPackageInstalls()` antes do download impede emissão de `permission_required_tv`.
- **Smart TVs (`TVPlayerOverlay` Pular Abertura & Next Episode, `TVTitleDetailModal` toggle PT-BR, `tv/page.tsx` `onFocusCard`):** Botão *Pular Abertura* não re-renderiza no `timeupdate`; countdown do próximo episódio reabre após cancelar; toggle `autoSelectPtBr` não afeta `orderSourcesByPreferences`.
- **App Padrão (`/biblioteca`, `/watchlist`, `/historico`, `/descoberta`, `/busca`, `/perfil`):** Busca client-side limitada a 48–200 itens e filtros `likedFilter`/`highRatedOnly` fora do backend; `CoverPickerModal` via Editar Perfil dessincroniza `editCoverPosX/Y`.

---

## Agente 1 — Descoberta, Busca, Tendências & Calendário

- **Notas:** `/descoberta` **7.5/10** | `/busca` **7.8/10** | `/tendencias` **7.6/10** | `/calendario` **8.3/10** | **Média: 7.8/10**
- **Pontos fortes:** UI otimista com rollback em `/descoberta`; `interactedIdsRef`/`deckIdsRef` sem duplicatas; popovers fora de `overflow-x-auto` e atalho `/` + combobox ARIA em `/busca`; `trendsSeqRef` e sincronização via `QuickActionsSheet` em `/tendencias`; exportação `.ics` e espera de `authLoading` em `/calendario`.

| Arquivo | Linha | Sev. | Problema | Ação sugerida |
| :--- | :--- | :--- | :--- | :--- |
| `web/src/app/descoberta/page.tsx` | 435-466, 878-898 | Alto | `shortSessionOnly` é só client-side (gera até 2 retries extras se lote vier >100m) e falta em `activeFilterCount`/`clearAllFilters` | Enviar `maxRuntime: 100` na API e incluir `shortSessionOnly` em `activeFilterCount` e `clearAllFilters` |
| `web/src/app/descoberta/page.tsx` | 411-413 | Médio | `prefetchMoreDeck` só zera `hasMore` se `res.items.length === 0 && deckIdsRef.current.size === 0` | Zerar `hasMore` quando `res.items.length === 0` ou `fresh.length === 0` após esgotar páginas |
| `web/src/app/descoberta/page.tsx` | 559, 1370 | Médio | `applyCardTransform` de saída é sobrescrito no mesmo tick por `resetDragState(false)` em `handleSwipe` | Animar saída antes de trocar `topCard` ou remover chamada redundante |
| `web/src/app/descoberta/page.tsx` | 768-800 | Médio | Setas `ArrowUp`/`ArrowDown` executam `WISHLIST`/`SKIP` mesmo com `filtersOpen` aberto ou foco em botões | Ignorar setas com `filtersOpen` aberto ou foco em controles interativos |
| `web/src/app/descoberta/page.tsx` | 619-632 | Médio | Falha de swipe anterior chama `hideUndoToast()` incondicionalmente e apaga toast de swipe mais recente | Rastrear ID/sequência do swipe antes de chamar `hideUndoToast()` |
| `web/src/app/descoberta/page.tsx` | 1238-1288 | Médio | Erro de rede exibe card de "Fim da fila / Nenhum título" abaixo do `AlertBanner` | Renderizar estado específico de erro com botão "Tentar novamente" |
| `web/src/app/descoberta/page.tsx` | 1462-1470 | Baixo | Botão "Bloquear" tem área tátil pequena (`text-[11px]`) | Aumentar para `min-h-[36px] px-2 touch-manipulation` |
| `web/src/app/descoberta/page.tsx` | 1411-1417 | Baixo | `<img>` do pôster sem fallback visual para `posterPath` nulo/quebrado | Adicionar placeholder `Film`/`Tv` no nulo e `onError` |
| `web/src/app/busca/page.tsx` | 1551-1567, 735 | Alto | Preset "Não assistidos" aparece para visitantes, mas `executeSearch` ignora `watchedState` sem login | Ocultar preset para `!isAuthenticated` ou abrir prompt de login |
| `web/src/app/busca/page.tsx` | 2239-2528 | Alto | Inputs dos popovers (Avaliação, Data, Duração) alteram `filters` antes de clicar em "Aplicar", gerando chips falsos | Usar estado de draft local no popover e só aplicar em `filters` ao clicar "Aplicar" |
| `web/src/app/busca/page.tsx` | 476-497, 775 | Médio | Leitura de `window.location.search` no render (risco de hydration mismatch) e ref morta `lastExecutedUrlQueryRef` | Ler apenas de `useSearchParams()` e remover `lastExecutedUrlQueryRef` |
| `web/src/app/busca/page.tsx` | 2906-2919 | Médio | Erro de rede exibe card de "Nenhum título encontrado" sem botão de retry | Separar estado de erro com botão "Tentar novamente" |
| `web/src/app/busca/page.tsx` | 1500-1515 | Baixo | Preset "Sessão rápida" reseta `type` para `'ALL'` ao desmarcar, perdendo filtro prévio de `MOVIE` | Restaurar `type` anterior ao desativar o preset |
| `web/src/app/busca/page.tsx` | 2943-2947 | Baixo | `BrAgeBadge` em `top-10 right-2` fica apertado em mobile `< 360px` | Mover para rodapé de metadados em telas estreitas |
| `web/src/app/tendencias/page.tsx` | 91-92, 139-141 | Alto | `loadTrends()` dispara sem aguardar `!auth?.isLoading` e fallback assume `isAuthenticated = true` | Aguardar `!auth?.isLoading` e usar `Boolean(auth?.isAuthenticated)` (ajustando teste) |
| `web/src/app/tendencias/page.tsx` | 196-207 | Médio | Botão ativo "Nota ≥ 7.0" usa `text-amber-300` hardcoded (baixo contraste no Light) | Usar tokens semânticos (`var(--gold)`, `var(--primary-tint)`) |
| `web/src/app/tendencias/page.tsx` | 233-244, 322-337 | Médio | Sem botão "Tentar novamente" em `!data`; "Ver mais títulos" verifica todas as 4 seções mesmo com aba filtrada | Adicionar botão retry e checar `items.length >= limit` só na aba visível |
| `web/src/app/tendencias/page.tsx` | 308 | Baixo | Cabeçalho de `NOW_PLAYING` não tem ícone à esquerda | Adicionar ícone consistente (`Film` / `Clapperboard`) |
| `web/src/app/calendario/page.tsx` | 304-315 | Médio | Erro de rede (`!data`) sem botão "Tentar novamente" | Adicionar botão chamando `loadCalendar()` |
| `web/src/app/calendario/page.tsx` | 117-123 | Médio | `limit: 60` fixo sem botão para ampliar em períodos `QUARTER`/`ALL` | Permitir ampliar limite quando `items.length === 60` |
| `web/src/app/calendario/page.tsx` | 421-490 | Médio | Botões de ação do card abaixo de 40–44px e sem `touch-manipulation` | Padronizar `min-h-[40px]` e `touch-manipulation` |
| `web/src/app/calendario/page.tsx` | 467-485 | Baixo | `QuickActionsSheet` recebe `tmdbId: 0` e `genres: []` | Garantir tratamento seguro ou enriquecer DTO do calendário |
| `web/src/app/calendario/page.tsx` | 505-520 | Baixo | Cards da seção `tbaItems` sem botão de alerta de estreia | Adicionar botão `Avisar na estreia` também em `tbaItems` |

---

## Agente 2 — Recomendações, Sorteio, Séries & Conteúdo

- **Notas:** `/recomendacoes` **7.5/10** | `/sorteio` **7.5/10** | `/series` **7.8/10** | `/conteudo/[id]` **8.0/10** | **Média: 7.7/10**
- **Pontos fortes:** Uso consistente de `seqRef` (`recsSeqRef`, `seriesSeqRef`, `upcomingSeqRef`, `contentSeqRef`); acessibilidade ARIA; `/conteudo/[id]` rico com Watchmode BR, trailers `youtube-nocookie`, sessões e tracker de episódios.

| Arquivo | Linha | Sev. | Problema | Ação sugerida |
| :--- | :--- | :--- | :--- | :--- |
| `web/src/app/recomendacoes/page.tsx` | 415-417, 802-804 | Alto | `shortOnly` aceita séries (~45m/ep) e itens com `runtimeMinutes === null` | Restringir a `type === 'MOVIE' && runtimeMinutes !== null && runtimeMinutes <= 100` |
| `web/src/app/recomendacoes/page.tsx` | 362-365, 1056-1062 | Alto | Erro em `handleConfirmWatched` mantém `MarkWatchedModal` aberto com `AlertBanner` oculto atrás | Fechar modal no erro ou exibir erro dentro do `MarkWatchedModal` |
| `web/src/app/recomendacoes/page.tsx` | 1068 | Alto | `QuickActionsSheet` chama `loadAll()` com `setLoading(true)`, desmontando a lista e perdendo scroll | Criar `loadAll(silent = false)` |
| `web/src/app/recomendacoes/page.tsx` | 293-361 | Médio | Timers `setTimeout(..., 220)` não são cancelados no unmount ou em `handleGenerate` | Guardar timers em ref e cancelar no unmount/`handleGenerate` |
| `web/src/app/recomendacoes/page.tsx` | 325-331, 963-969 | Médio | Avaliação rápida remove o card em 220ms sem "Desfazer" | Oferecer botão "Desfazer" no banner ou manter card com badge |
| `web/src/app/recomendacoes/page.tsx` | 516-534 | Médio | Troca de perfil/formato não indica que exige clicar "Gerar novas recomendações"; `<select>` pode ficar vazio | Exibir texto auxiliar e fallback no `<select>` |
| `web/src/app/recomendacoes/page.tsx` | 611-655 | Médio | "Limpar histórico" e remoção de lote sem loading próprio nem confirmação | Adicionar confirmação e `clearingHistory`/`deletingBatchId` |
| `web/src/app/recomendacoes/page.tsx` | 834-857 | Médio | Pôster `w-[124px]` + título `text-[26px]` comprime texto no mobile `< 360px` | Usar `w-[96px] sm:w-[124px]` e `text-[20px] sm:text-[26px]` |
| `web/src/app/recomendacoes/page.tsx` | 136, 139, 202 | Baixo | `ratedMap` e `expandedWhyIds` não resetam ao gerar novo lote | Limpar ambos em `handleGenerate()` |
| `web/src/app/sorteio/page.tsx` | 143-146, 510-516 | Alto | Erro em `handleConfirmMarkWatched` mantém `MarkWatchedModal` aberto com erro atrás | Fechar modal no `catch` ou exibir erro inline no modal |
| `web/src/app/sorteio/page.tsx` | 84-86, 426 | Alto | "Sortear outro" não inclui `drawnItem.id` em `extraExcludeIds` | Passar `[drawnItem.id]` em `handleDraw` ao clicar "Sortear outro" |
| `web/src/app/sorteio/page.tsx` | 32, 217-271 | Médio | `rejectedIds` e `drawnItem` permanecem ao trocar `sourceMode` ou limpar filtros | Limpar `rejectedIds`, `drawnItem` e `hasDrawn` ao trocar modo |
| `web/src/app/sorteio/page.tsx` | 487-494 | Médio | Botão "Marcar como assistido" não reflete `drawnItem.userState?.isWatched === true` | Exibir estado "Assistido ✓" desabilitado após marcar |
| `web/src/app/sorteio/page.tsx` | 64-73 | Médio | `maxRuntimeMinutes` inválido (`<= 0` ou decimal) é ignorado silenciosamente | Validar e exibir mensagem clara |
| `web/src/app/sorteio/page.tsx` | 103-115 | Médio | `handleNotInMood` não ativa `setDrawing(true)` antes de `sendRecommendationFeedback` | Ativar `setDrawing(true)` no início para bloquear duplo clique |
| `web/src/app/sorteio/page.tsx` | 47-51 | Baixo | `getGenres()` silencia erro e esconde chips sem aviso | Exibir fallback/retry discreto |
| `web/src/app/sorteio/page.tsx` | 122 | Baixo | `handleConfirmMarkWatched` não dispara `LIBRARY_UPDATED_EVENT` | Emitir `window.dispatchEvent(new Event(LIBRARY_UPDATED_EVENT))` |
| `web/src/app/series/page.tsx` | 101-104 | Alto | `viewMode` lê `localStorage` no `useState` (Hydration Mismatch no SSR) | Inicializar `'GRID'` e sincronizar via `useEffect` |
| `web/src/app/series/page.tsx` | 150-173, 674-682 | Médio | `longPressTimerRef` sem cleanup no unmount e `onPointerDown` dispara ao segurar botões/links internos | Limpar timer no unmount e ignorar `e.target.closest('button, a, select, input')` |
| `web/src/app/series/page.tsx` | 190-196, 340, 359 | Médio | `loadSeries(true)` silencia erros pós-mutação | Exibir erro discreto se reload silencioso falhar |
| `web/src/app/series/page.tsx` | 963-964 | Médio | `QuickActionsSheet` chama `loadSeries()` não silencioso (flash de loading e perda de scroll) | Passar `loadSeries(true)` |
| `web/src/app/series/page.tsx` | 410-418 | Médio | `"X eps pendentes"` soma apenas os itens da aba atual | Calcular só em `ALL` ou ajustar rótulo |
| `web/src/app/series/page.tsx` | 741-748 | Médio | Botão `MoreVertical` tem `h-7 w-7` (28px, pequeno no mobile) | Aumentar para `h-9 w-9` |
| `web/src/app/series/page.tsx` | 797-806 | Baixo | "Marcar próximo episódio" sem texto/spinner durante `isBusy` | Mostrar `"Marcando..."` quando `isBusy` |
| `web/src/app/series/page.tsx` | 929-932 | Baixo | Aba `Em breve` repete a data em cada card abaixo do cabeçalho de data | Mostrar horário/dia da semana ou status |
| `web/src/app/conteudo/[id]/page.tsx` | 1193-1194 | Alto | `AlertBanner` fica ~600px abaixo do topo no mobile | Usar toast fixo ou posicionar próximo ao header sticky |
| `web/src/app/conteudo/[id]/page.tsx` | 1617-1625 | Alto | `Excluir sessão` apaga imediatamente em 1 clique sem confirmação | Adicionar confirmação inline ou modal |
| `web/src/app/conteudo/[id]/page.tsx` | 228-231, 1598 | Médio | `toLocaleDateString('pt-BR')` sem `timeZone: 'UTC'` diverge de `combineDateAndTime` UTC | Padronizar `timeZone: 'UTC'` ou fuso local consistente |
| `web/src/app/conteudo/[id]/page.tsx` | 1082-1188 | Médio | Grid mobile `grid-cols-3` de 5 botões deixa buraco; falta `touch-manipulation`; `/6` hardcoded | Usar `MAX_RATING_BUCKETS`, `touch-manipulation` e grid balanceado |
| `web/src/app/conteudo/[id]/page.tsx` | 1779-1797 | Médio | Botões "Abrir em {provider}" usam `<button onClick={window.open}>` duplicando os cards | Converter para `<a>` ou remover duplicata |
| `web/src/app/conteudo/[id]/page.tsx` | 2498-2534 | Médio | Galeria mostra contagem total mas exibe só `samplePosters`/`sampleBackdrops` e usa `!` em `getTmdbBackdropUrl` | Avisar que é prévia e tratar retorno nulo |
| `web/src/app/conteudo/[id]/page.tsx` | 2577-2597 | Médio | Modal de coleções não indica em quais o título já está | Sinalizar badge "Já adicionada" |
| `web/src/app/conteudo/[id]/page.tsx` | 658-668 | Baixo | `handleToggleWatched` (séries) não chama `setError(null)` | Limpar erro antes da requisição |
| `web/src/app/conteudo/[id]/page.tsx` | 1-2635 | Baixo | Arquivo monolítico de 2.635 linhas | Extrair subcomponentes (`ContentHero`, `SessionsPanel`, modais) |

---

## Agente 3 — Coop, Coleções & Compartilhamento

- **Notas:** `/coop` **8.0/10** | `/coop/[code]` **7.5/10** | `/colecoes` **8.2/10** | `/colecoes/[id]` **7.2/10** | `/compartilhar/colecao/[token]` **7.4/10** | `SmartCriteriaFields.tsx` **7.6/10** | **Média: 7.65/10**
- **Pontos fortes:** Socket.IO autenticado via callback `auth`, debounce de 200ms e `serverClockOffsetMs` no countdown; `collectionsSeqRef` contra race conditions; tratamento explícito de `EXCLUDED` em coleções SMART e modo somente leitura em links públicos.

| Arquivo | Linha | Sev. | Problema | Ação sugerida |
| :--- | :--- | :--- | :--- | :--- |
| `web/src/app/colecoes/[id]/page.tsx` | 204-373 | Alto | Edições/pin/reordenação/capa em coleção SMART atualizam estado sem `{ includeExcluded: true }`, sumindo a lista `EXCLUDED` | Re-hidratar com `getCollectionDetail(updated.id, { includeExcluded: true })` |
| `web/src/app/colecoes/[id]/page.tsx` | 349-355 | Médio | Clicar "Pôster de item" em coleção vazia envia `coverContentId: null` | Bloquear envio quando `includedItems.length === 0` |
| `web/src/app/colecoes/[id]/page.tsx` | 860-894 | Médio | Busca de adição em coleção SMART não sinaliza itens já em `EXCLUDED` | Exibir badge `Excluído` e ação "Re-incluir" |
| `web/src/app/colecoes/[id]/page.tsx` | 1027-1029 | Baixo | Itens `EXCLUDED` não têm link para `/conteudo/[id]` | Envolver título em `<Link>` |
| `web/src/app/colecoes/[id]/page.tsx` | 423-432 | Baixo | `navigator.clipboard.writeText` sem checagem prévia de suporte | Checar `navigator.clipboard?.writeText` com mensagem de fallback |
| `web/src/app/compartilhar/colecao/[token]/page.tsx` | 172-177 | Alto | Clonagem concatena `(Cópia)` sem truncar em 120 chars e envia >200 IDs de uma vez (HTTP 400) | Truncar nome base para `<= 112` chars e fatiar `initialContentIds` em 200 |
| `web/src/app/compartilhar/colecao/[token]/page.tsx` | 146-158 | Médio | "Copiar link" falha silenciosamente sem `navigator.clipboard?.writeText` | Exibir feedback de erro/fallback |
| `web/src/app/compartilhar/colecao/[token]/page.tsx` | 221-242 | Baixo | Pôster do card compartilhado não é clicável para `/conteudo/[id]` | Tornar pôster clicável via `<Link>` |
| `web/src/components/collections/SmartCriteriaFields.tsx` | 106-119, 328-341 | Alto | Permite `inList = 'WATCHED'` + `excludeWatched = true` juntos (rejeitado com HTTP 400) | Desmarcar e desabilitar `excludeWatched` quando `inList === 'WATCHED'` |
| `web/src/components/collections/SmartCriteriaFields.tsx` | 189-250 | Médio | `min={1900}` diverge do backend (`min(1870)`) e Enter antes do `onBlur` permite `yearFrom > yearTo` | Alinhar `min={1870}` e validar intervalo antes do submit |
| `web/src/components/collections/SmartCriteriaFields.tsx` | 294, 305 | Baixo | `min={20}` no HTML vs `Math.max(1, ...)` no JS | Alinhar mínimo entre HTML e JS |
| `web/src/components/collections/SmartCriteriaFields.tsx` | 13-53 | Baixo | `formatSmartCriteriaSummary` omite `personId` e `franchiseId` | Adicionar resumo para pessoa/franquia |
| `web/src/app/colecoes/page.tsx` | 181-189 | Médio | `handleToggleViewMode` não reverte `viewMode` em erro da API | Guardar `prevMode` e restaurar no `catch` |
| `web/src/app/colecoes/page.tsx` | 786-789, 879 | Médio | Fechar modal de criação mantém rascunho anterior preenchido | Resetar formulário ao fechar/abrir modal |
| `web/src/app/colecoes/page.tsx` | 140-145 | Baixo | `loadSuggestionsAndGenres` silencia erro, ocultando gêneros no modal SMART | Recarregar ao abrir modal se `genres.length === 0` |
| `web/src/app/coop/[code]/page.tsx` | 393-412 | Alto | Setas de voto/pulo ficam ativas atrás de `confirmModal` e `ArrowDown` bloqueia scroll da página | Ignorar atalhos com `confirmModal !== null` e revisar captura de `ArrowDown` |
| `web/src/app/coop/[code]/page.tsx` | 1245 | Médio | Título volta para "Configurar primeira rodada" a partir da 2ª rodada quando `activeRound` encerra | Checar `displayRound || room.recentRounds.length > 0` |
| `web/src/app/coop/[code]/page.tsx` | 235-242 | Médio | Não trata `auth_error` do `CoopGateway` nem `reconnect_attempt` | Adicionar listeners de `auth_error` e `reconnect_attempt` |
| `web/src/app/coop/[code]/page.tsx` | 440-476 | Médio | `handleStartRound` ignora silenciosamente `yearFrom`/`yearTo` inválidos | Validar faixa e mostrar erro claro |
| `web/src/app/coop/[code]/page.tsx` | 193, 424 | Baixo | `socket.emit('join_room')` não lê ack `{ ok, error }` | Tratar callback de ack |
| `web/src/app/coop/page.tsx` | 325-334 | Médio | Timer de "Copiado!" sem ref/cleanup e sem fallback para clipboard indisponível | Armazenar timer em ref com cleanup e feedback de fallback |
| `web/src/app/coop/page.tsx` | 275-307 | Baixo | Countdown no lobby ao zerar (`00:00`) não recarrega `loadRooms()` | Recarregar lista com guarda anti-loop |
| `web/src/app/coop/page.tsx` | 228-235 | Baixo | Colar URL `/coop/CINE42` no campo de código não extrai `CINE42` | Extrair código final ao detectar `/coop/` |

---

## Agente 4 — Histórico, Estatísticas, Watchlist & Biblioteca

- **Notas:** `/historico` **7.2/10** | `/estatisticas` **7.5/10** | `/watchlist` **7.0/10** | `/biblioteca` **6.8/10** | **Média: 7.1/10**
- **Pontos fortes:** Proteção de sessão e estados vazios; `timelineSeqRef` + `AbortController`, `diarySeqRef`, `statsSeqRef`, `watchlistSeqRef`; 3 visualizações em `/historico` com soft-delete e autocomplete no diário; Claquet Wrapped em `/estatisticas`; busca híbrida em `/watchlist`; separação N2/T3 em `/biblioteca`.

| Arquivo | Linha | Sev. | Problema | Ação sugerida |
| :--- | :--- | :--- | :--- | :--- |
| `web/src/app/historico/page.tsx` | 775-782, 237-282 | Alto | `timelineSearch` dispara `getTimeline` a cada tecla sem debounce e sem resetar `timelinePage` para 1 | Adicionar debounce (~300ms) e `setTimelinePage(1)` |
| `web/src/app/historico/page.tsx` | 571-600 | Alto | Heatmap usa só os 20 itens da página atual e `toISOString().slice(0,10)` (UTC diverge à noite no BR) | Buscar resumo dedicado dos últimos 30 dias e usar data local |
| `web/src/app/historico/page.tsx` | 198-225, 1378-1535 | Alto | `diaryTitleQuery` e `diaryTitleSuggestions` colidem se Criação e Edição de diário estiverem abertos | Isolar estado entre criação e edição |
| `web/src/app/historico/page.tsx` | 329-346, 1258-1280 | Médio | `displayedTimelineItems` refiltra/reordena no client itens já paginados pelo backend | Delegar filtro/ordenação ao backend |
| `web/src/app/historico/page.tsx` | 532-535, 711-739 | Médio | `monthStoriesCount` cai para `timelineTotal` (que inclui remoções) | Usar métricas consistentes de `statsOverview` e atualizar `loadStats()` ao excluir/restaurar |
| `web/src/app/historico/page.tsx` | 366-375 | Médio | `openDiaryFromActivity` não limpa `newContentId`/`newContentTitle` quando `item.content === null` | Limpar no `else` e rolar até o formulário |
| `web/src/app/historico/page.tsx` | 931-1130 | Médio | Modos `compact` e `grid` não têm botão rápido `Diário` | Adicionar ação de diário nos modos `compact` e `grid` |
| `web/src/app/historico/page.tsx` | 1300-1311 | Baixo | Busca do diário roda só no `submit`, sem botão `X` e com "(em português)" no placeholder | Padronizar debounce/botão limpar |
| `web/src/app/estatisticas/page.tsx` | 234-264, 345-622 | Alto | Ao trocar `selectedYear`, Wrapped e cards misturam totais do ano com totais globais sem rótulo | Rotular claramente escopo ("Histórico total" vs "Em \<ano>") ou filtrar no backend |
| `web/src/app/estatisticas/page.tsx` | 231-624 | Médio | Usuário novo vê tudo zerado e 5 textos vazios sem CTA | Adicionar card de boas-vindas com links para `/descoberta` e `/historico` |
| `web/src/app/estatisticas/page.tsx` | 472-509 | Médio | Gráfico mensal quebra em 2 linhas no mobile e mostra `"0"` ruidoso acima de barras vazias | Ocultar `"0"` e melhorar `aria-label` |
| `web/src/app/estatisticas/page.tsx` | 304-314 | Baixo | Barra de Meta Anual sem `role="progressbar"` e `aria-value*` | Adicionar atributos ARIA de progressbar |
| `web/src/app/estatisticas/page.tsx` | 249-260 | Baixo | "Copiar Resumo Wrapped" silencia ausência de `navigator.clipboard` | Exibir fallback de erro |
| `web/src/app/watchlist/page.tsx` | 210, 307-315, 1573 | Alto | Busca local e `wishlistIdSet` cobrem só 48 itens; itens >48 aparecem como "Adicionar" na busca de catálogo | Enviar `q` server-side para `getLibrary` |
| `web/src/app/watchlist/page.tsx` | 263-272, 916-918 | Alto | Contadores `Filmes · X` e `Séries · Y` contam só 48 itens; `counts.all` cai ao trocar aba | Retornar totais por tipo da API e preservar `totalAll` |
| `web/src/app/watchlist/page.tsx` | 402-434 | Médio | Inserção otimista ignora `typeTab`/`sortBy` ativos | Filtrar inserção ou recarregar em background |
| `web/src/app/watchlist/page.tsx` | 350-400 | Médio | Sorteio local cobre máx 48 itens e aprova `effectiveBrAge === null` / `runtimeMinutes === null` | Usar endpoint `/library/draw` ou tratar `null` |
| `web/src/app/watchlist/page.tsx` | 182-196, 227, 1048 | Médio | Aba `ALERTS` dispara `loadWatchlist()` sem necessidade | Pular `loadWatchlist()` quando `typeTab === 'ALERTS'` e criar `loadingAlerts` |
| `web/src/app/watchlist/page.tsx` | 439-466, 1587-1658 | Médio | "Já assisti" usa modal de baldes (1–6), divergindo de `MarkWatchedModal` da Biblioteca | Padronizar fluxo |
| `web/src/app/watchlist/page.tsx` | 1339 | Baixo | Badge `{total} na fila` não reflete `displayedCount` na busca | Usar `displayedCount` durante busca |
| `web/src/app/biblioteca/page.tsx` | 364-439, 643-650 | Alto | Busca dispara até 8 requests paralelos e mescla todas as abas ignorando a aba ativa + mantém paginação | Buscar server-side via `q` respeitando `tab` |
| `web/src/app/biblioteca/page.tsx` | 337, 652-660, 1103 | Alto | `likedFilter` e `highRatedOnly` filtram só os 24 itens da página atual no client | Mover `liked` e `minRating` para query da API `getLibrary` |
| `web/src/app/biblioteca/page.tsx` | 351-356, 656 | Médio | `highRatedOnly` não reseta ao trocar de aba e ignora `effectiveRating` | Resetar ao sair de `watched` e usar `item.rating ?? item.effectiveRating` |
| `web/src/app/biblioteca/page.tsx` | 326-349 | Médio | `loadItems` sem `seqRef` nem `AbortController` | Adicionar `seqRef` + `AbortController` |
| `web/src/app/biblioteca/page.tsx` | 1211-1262 | Baixo | Botão `MoreVertical` duplicado no modo `GRID` | Manter apenas um gatilho |
| `web/src/app/biblioteca/page.tsx` | 540-571 | Baixo | Favoritar/desfavoritar não limpa `feedback` nem confirma ação | Exibir feedback consistente |

---

## Agente 5 — Perfil, Configurações, Notificações & Auth/API

- **Notas:** Auth/API **8.2/10** | Perfil & Gosto **7.6/10** | Configurações & LGPD **8.0/10** | Notificações **7.8/10** | **Média: 7.9/10**
- **Pontos fortes:** Deduplicação `GET`, cache 15s, refresh em `401` e `X-Claquet-Tv-Token` em `lib/api.ts`; proteção open-redirect, MFA e verificação em `login`/`cadastro`/`onboarding`; auto-save `aria-live` e confirmação digitada LGPD em `/configuracoes`; `inboxSeqRef` em `/notificacoes`.

| Arquivo | Linha | Sev. | Problema | Ação sugerida |
| :--- | :--- | :--- | :--- | :--- |
| `web/src/app/perfil/page.tsx` | 180-202, 607-612, 1145 | Alto | Ao abrir `CoverPickerModal` via Editar Perfil, salvar nova capa/posição e voltar, `editCoverPosX`/`editCoverPosY` ficam com valores antigos e sobrescrevem o ajuste ao salvar o perfil | Sincronizar `editCoverPosX`/`editCoverPosY` após `CoverPickerModal` salvar |
| `web/src/lib/api.ts` | 112-161 | Médio | `getApiOrigin()` não trata `file://`, `capacitor://` ou `NEXT_PUBLIC_TV_PACKAGED === '1'` como `getApiBaseUrl()`, quebrando `getApiAssetUrl` em apps empacotados | Derivar `getApiOrigin()` da URL efetiva de `getApiBaseUrl()` |
| `web/src/context/AuthContext.tsx` | 201-238 | Médio | `refreshMe` sem `requestSeqRef`: `logout()` durante fetch pendente pode deixar resposta tardia sobrescrever `user` | Adicionar `requestSeqRef` incrementado em `logout` |
| `web/src/app/cadastro/page.tsx` | 217-221 | Médio | `handleCompleteOAuthUsername` não verifica `{ error }` de `sendEmailCode()` | Validar `{ error }` antes de ir para `verify_email` |
| `web/src/app/login/page.tsx` & `cadastro` | 222-231, 392-395 | Médio | `hookErrorText` de `useSignIn()`/`useSignUp()` persiste ao trocar de aba ou voltar do MFA | Suprimir erro antigo ao trocar modo/editar formulário |
| `web/src/app/onboarding/page.tsx` | 304-315 | Médio | `handleStep2Continue` dispara `Promise.all` sem limite para todos os títulos selecionados | Processar em lotes de 3–4 ou `Promise.allSettled` |
| `web/src/app/perfil/page.tsx` | 332-346 | Médio | `persistFavoritesOrder` não atualiza `setSettingsState` no `AuthContext` e silencia erro | Atualizar `setSettingsState` e notificar erro |
| `web/src/app/perfil/page.tsx` | 354-359 | Médio | `openFavPicker` busca só `tab: 'watched', limit: 100` (exclui favoritos não marcados como assistidos ou >100) | Incluir `tab: 'favorites'` ou busca server-side |
| `web/src/app/perfil/gosto/page.tsx` | 572-582 | Médio | Excluir cluster (`Trash2`) executa imediatamente sem confirmação | Adicionar modal de confirmação |
| `web/src/app/configuracoes/page.tsx` | 292-316 | Médio | Flush no unmount pode chamar `setState` após o componente desmontar | Proteger `setState` com `isMountedRef` |
| `web/src/app/configuracoes/page.tsx` | 1134-1148 | Médio | Edição de `@username` sem `checkUsernameAvailability` inline | Replicar validação debounced inline |
| `web/src/app/configuracoes/page.tsx` | 3017-3024 | Médio | `ImportHistoryModal.onImported` não chama `clearApiResponseCache()` nem `claquet:library-updated` | Limpar cache e disparar evento de atualização |
| `web/src/app/configuracoes/page.tsx` | 791-818 | Médio | `handleExportData` baixa imediatamente sem verificar `created.status` | Checar `created.status` / fazer polling curto |
| `web/src/app/notificacoes/page.tsx` | 140-149 | Médio | Trocar `unreadOnly`/`category` em `page > 1` dispara `loadInbox` duas vezes | Resetar `page` direto nos handlers de clique/select |
| `web/src/app/notificacoes/page.tsx` | 171-207 | Médio | Com `unreadOnly === true`, itens marcados como lidos continuam na lista até reload | Remover da lista local ou recarregar `loadInbox()` |
| `web/src/lib/api.ts` | 352-357, 562-583 | Baixo | `clearAccessTokenCache()` não limpa `inFlightGetRequests` | Limpar `inFlightGetRequests.clear()` |
| `web/src/context/AuthContext.tsx` | 286-289 | Baixo | `deleteAccount()` não limpa chaves locais (`top4`, `tvToken`) | Limpar dados locais da conta |
| `web/src/app/onboarding/page.tsx` | 114, 245-247 | Baixo | `dedupeItems` e `itemSelectionKey` usam ordem diferente de `tmdbId` vs `id` | Padronizar `${item.type}:${item.tmdbId || item.id}` |
| `web/src/app/onboarding/page.tsx` | 346, 363 | Baixo | `savingStep` não reseta caso `router.push` atrase/falhe | Garantir reset seguro |
| `web/src/app/perfil/page.tsx` | 593-596 | Baixo | `editWebsite` aceita strings inválidas sem checar `new URL(...)` | Validar URL antes de salvar |
| `web/src/app/perfil/gosto/page.tsx` | 305-377, 615-633 | Baixo | "Recalcular"/"Ativar" descarta `dirtyCount > 0` sem aviso | Confirmar antes de descartar alterações |
| `web/src/app/configuracoes/page.tsx` | 957-963, 1023 | Baixo | `activeCategory` não acompanha scroll manual | Sincronizar via `IntersectionObserver` |
| `web/src/app/notificacoes/page.tsx` | 209-228 | Baixo | Excluir último item em `page > 1` deixa página vazia | Voltar para `page - 1` |

---

## Agente 6 — Streaming Mobile & Cast (`CineStreamPlayer`, `/stream`, Cast)

- **Notas:** `/stream` **7.5/10** | `/stream/[id]` **7.0/10** | `CineStreamPlayer.tsx` **6.8/10** | `ClaquetCastMiniController.tsx` **7.5/10** | `cinestream-api.ts` **7.8/10** | **Média: 7.3/10**
- **Pontos fortes:** Fallback automático + probe limitado (`CONCURRENCY = 3`); SRT/VTT -> Blob URL com revogação; validação estrita de `postMessage` em IFRAME; merge offline-first de progresso; Cast MiniController com safe-area e seletor de episódios.

| Arquivo | Linha | Sev. | Problema | Ação sugerida |
| :--- | :--- | :--- | :--- | :--- |
| `web/src/components/cinestream/CineStreamPlayer.tsx` | 1384-1415 | Crítico | Double-tap touch faz seek `±10s`, mas o `click` sintético seguinte chama `toggleControlsVisibility()` e pisca os controles | Prevenir click sintético após double-tap ou unificar via timer 250ms |
| `web/src/components/cinestream/CineStreamPlayer.tsx` | 1338-1341 | Crítico | `touchAction: 'pan-x'` fora do fullscreen bloqueia o scroll vertical da página sobre o player | Usar `touchAction: isFullscreen ? 'none' : 'pan-y'` fora do fullscreen |
| `web/src/components/cinestream/CineStreamPlayer.tsx` | 1598-1614 | Alto | Botão central Play/Pause permanece clicável com `screenLocked === true` e `!playing` | Bloquear clique/renderização quando `screenLocked` for `true` |
| `web/src/components/cinestream/CineStreamPlayer.tsx` | 1617-1624 | Alto | `SubtitleSettingsPanel` dentro de `overflow-hidden` é cortado em telas mobile fora do fullscreen | Renderizar fora do container `overflow-hidden` ou como modal sheet |
| `web/src/components/cinestream/CineStreamPlayer.tsx` | 606-620 | Alto | Fullscreen nativo do iOS (`webkitEnterFullscreen`) oculta overlay HTML e `<track>` fica `'hidden'`, sumindo legendas | Alternar `track.mode = 'showing'` em `webkitbeginfullscreen` |
| `web/src/components/cinestream/CineStreamPlayer.tsx` | 419-424, 1470 | Alto | Trocar de fonte reinicia vídeo do `0:00` pois `resumedOnceRef` bloqueia restauração | Guardar `currentTime` em ref antes de trocar fonte e restaurar em `onLoadedMetadata` |
| `web/src/components/cinestream/CineStreamPlayer.tsx` | 390-417, 1508 | Alto | `<video onError>` e `hls.js`/`dash.js` `onFatalError` podem acionar `tryFallbackSource` duas vezes, pulando fonte válida | Registrar fontes falhas em `failedSourcesRef` com early-return |
| `web/src/app/stream/page.tsx` | 416-421 | Alto | `useState` lê `localStorage` no init (Hydration Mismatch SSR) | Iniciar `'tmdb'` e sincronizar no `useEffect` |
| `web/src/app/stream/[id]/page.tsx` | 115-157 | Alto | `loadDetail` depende de `initialSeasonParam`/`initialEpisodeParam`, refazendo fetch do título a cada troca de episódio | Ler apenas no mount ou separar sync de query params |
| `web/src/app/stream/[id]/page.tsx` | 172-201 | Alto | Ao trocar de episódio, `addonStreams` não é limpo antes do novo fetch (player toca episódio anterior até resposta chegar) | Chamar `setAddonStreams(null)` antes do fetch |
| `web/src/components/cinestream/ClaquetCastMiniController.tsx` | 83-99, 413-424 | Alto | `onTouchEnd` zera `scrubValue(null)` antes da confirmação do DLNA, fazendo o slider pular para trás por ~1s | Manter `scrubValue` até `session.positionSeconds` atualizar |
| `web/src/app/stream/page.tsx` | 226-253 | Médio | Long-press + `onContextMenu` disparam `onOpenActions` duas vezes no mobile; falta `-webkit-touch-callout: none` | Adicionar `[-webkit-touch-callout:none]` e deduplicar `onContextMenu` |
| `web/src/app/stream/[id]/page.tsx` | 299-328 | Médio | Progresso salvo só a cada 3–4s sem flush em `visibilitychange`/`pagehide` | Adicionar listener de `visibilitychange`/`pagehide` |
| `web/src/app/stream/[id]/page.tsx` | 516-522 | Médio | No mobile, pôster `h-60 w-40` + hero empurram o player muito para baixo | Compactar/ocultar pôster lateral no mobile quando `showPlayer` ativo |
| `web/src/components/cinestream/CineStreamPlayer.tsx` | 1366-1387 | Médio | Brilho inicia em `1.0` com CSS `filter: brightness()` (subir dedo na esquerda não altera visual) e timer sem cleanup | Usar overlay/feedback claro e limpar timer do `gestureHud` |
| `web/src/components/cinestream/CineStreamPlayer.tsx` | 1811-1843 | Médio | PiP sem fallback `webkitSetPresentationMode` para Safari iOS e sem listeners `enter/leavepictureinpicture` | Adicionar fallback Safari iOS |
| `web/src/lib/cinestream-api.ts` | 369-389, 471 | Médio | Cada episódio ocupa 1 dos 50 slots de progresso local; comparação de datas usa `localeCompare` | Agrupar último episódio por `contentId` e comparar via `Date.parse` |
| `web/src/app/stream/page.tsx` | 1547-1555 | Baixo | Input URL do manifesto sem `inputMode="url"`, `autoCapitalize="none"`, `autoCorrect="off"` | Adicionar atributos de teclado mobile |
| `web/src/components/cinestream/ClaquetCastMiniController.tsx` | 204-212, 165 | Baixo | `+30s` não limita a `durationSeconds`; botões `h-8/h-9` quebram em 2 linhas no mobile | Aplicar clamp e reorganizar alvos táteis |
| `web/src/lib/cinestream-api.ts` | 454-465 | Baixo | `mergeRemotePlaybackProgress` dispara `deleteRemotePlaybackProgress` sem lock | Extrair `flushPendingDeletes()` deduplicado |

---

## Agente 7 — Streaming Web `/tv` & Navegação 10-Foot UI

- **Notas:** `useTVGridNavigation.ts` **8.0** | `TVNavigationSidebar.tsx` **7.5** | `TVHeroBanner.tsx` **8.0** | `MediaRail.tsx` **8.0** | `TVSearchView.tsx` **7.5** | `tv/page.tsx` **7.5** | `tv/pair/page.tsx` **8.5** | `tv/trailer/route.ts` **7.5** | **Média: 7.8/10**
- **Pontos fortes:** Busca 6×6 sem IME fullscreen; Hero `scrollTop = 0`; navegação matricial 2D por `[data-tv-nav-row]` e Split-Screen; pilha unificada de Back; `tv/trailer/route.ts` em ES5 puro para TVs antigas.

| Arquivo | Linha | Sev. | Problema | Ação sugerida |
| :--- | :--- | :--- | :--- | :--- |
| `web/src/app/tv/page.tsx` | 1014-1016 | Crítico | Fechar `heroTrailer` via `handleBackAction()` (botão Back físico) não restaura foco em `heroTrailer.returnFocusEl` | Restaurar foco em `heroTrailer.returnFocusEl` ao fechar |
| `web/src/app/tv/page.tsx` | 2248-2329 | Alto | `MediaCard` em `explore-grid` e `watchlist-grid` não passa `onFocusCard={handleFocusCard}` | Passar `onFocusCard={handleFocusCard}` nas duas grades |
| `web/src/app/tv/page.tsx` | 2416 | Alto | Fechar `TVTitleDetailModal` / `TVPlayerOverlay` não restaura foco em `lastFocusedCardRef.current`, jogando usuário para o topo | Restaurar `lastFocusedCardRef.current` no `onClose` se conectado |
| `web/src/components/tv/TVNavigationSidebar.tsx` | 125-178 | Alto | `ArrowRight` em capture-phase disputa com `useTVGridNavigation` e `selectAndReturnFocus` dispara retorno em 60ms após troca de seção | Unificar restauração de foco e não disparar retorno após troca de seção |
| `web/src/components/tv/TVSearchView.tsx` | 214-221 | Alto | `Backspace` é consumido sempre que `queryRef.current.length > 0`, impedindo sair da Busca pelo Backspace quando o foco está nos resultados | Só consumir Backspace para apagar texto com foco no painel do teclado |
| `web/src/components/tv/useTVGridNavigation.ts` | 406-410 | Médio | `DPadCenter`/`23` chama `active.click()` sem checar `e.repeat` (long-press dispara múltiplos cliques) | Ignorar `e.repeat` |
| `web/src/components/tv/useTVGridNavigation.ts` | 573, 587 | Médio | `tryHorizontalCachedMove` mantém `lastCoordRef.current.row` antigo após foco via mouse/Magic Remote | Sincronizar `row` via `findInMatrix` |
| `web/src/components/tv/useTVGridNavigation.ts` | 413-435, 634 | Médio | Em Split-Screen, `PageUp`/`PageDown` mistura os dois painéis e troca de painel usa `rowIdx` em vez de posição Y | Isolar painel ativo no `PageUp`/`PageDown` e alinhar por `getBoundingClientRect().top` |
| `web/src/components/tv/TVNavigationSidebar.tsx` | 195-196 | Médio | `onMouseEnter` rouba foco e `onMouseLeave` recolhe com `tabIndex=-1` sem devolver foco ao card (Magic Remote LG) | Não roubar foco no hover ou devolver via `onReturnFocus` ao sair |
| `web/src/components/tv/TVHeroBanner.tsx` | 59-62 | Médio | `onBlur` retoma rotação automática de 10s mesmo com modal aberto sobre o Hero | Pausar enquanto houver modal aberto / `!contains(relatedTarget)` |
| `web/src/components/tv/TVSearchView.tsx` | 695-702 | Médio | "Voltar ao teclado" foca `#tv-search-clear-btn` ("Limpar"), arriscando apagar a busca em clique duplo | Focar primeira tecla do teclado 6×6 (`[data-tv-nav-row="search-kbd-grid"] button`) |
| `web/src/components/tv/TVSearchView.tsx` | 483, 740-878 | Médio | `search-actions` sem `data-tv-nav-wrap="true"`; `genrePickerOpen` não intercepta Back; `search-grid` sem `onFocusCard` | Corrigir os 3 pontos |
| `web/src/app/tv/page.tsx` | 861-911, 3067 | Médio | `exitModalOpen` escuta só no `div` (trava D-Pad se foco escapar); `pairModalOpen` foca o `X` em vez da ação principal | Mover listener para `window` (capture) e focar ação principal |
| `web/src/app/tv/page.tsx` | 1945-2171 | Médio | `home-genre-chips` sem `data-tv-nav-wrap="true"`; `streaming-bar` troca catálogo no `onFocus` em 280ms | Adicionar `data-tv-nav-wrap="true"` e aumentar debounce ou exigir OK |
| `web/src/components/tv/MediaRail.tsx` | 41, 100-110 | Médio | `focusedPreview` não limpa no `onBlur` (títulos fantasmas em múltiplos trilhos) e `text-sky-300` fraco no Light | Limpar `focusedPreview` no `onBlur` e ajustar contraste Light |
| `web/src/app/tv/trailer/route.ts` | 34-89 | Médio | Documento do iframe YouTube não repassa tecla Back (`461`/`10009`/`Escape`) ao parent via `postMessage` | Adicionar listener ES5 `keydown` enviando `postMessage` ao parent |
| `web/src/app/tv/pair/page.tsx` | 93-121 | Baixo | Sem `autoFocus` no input e sem link de retorno para `/tv` | Adicionar `autoFocus` e link para `/tv` |
| `web/src/components/tv/TVSearchView.tsx` | 39, 306 | Baixo | Prop `onMoveLeftToSidebar` não usada e `initialSuggestions` desnecessário em deps | Limpar código morto |

---

## Agente 8 — `TVPlayerOverlay`, Modais TV, Settings, Profile & Update

- **Notas:** `TVPlayerOverlay` **7.5/10** | `TVTitleDetailModal` **7.5/10** | `TVTrailerModal` **8.5/10** | `TVSettingsView` **7.5/10** | `TVProfileView` **8.0/10** | `TVUpdateModal` **8.5/10** | `tv-types.ts` **8.5/10** | **Média: 8.0/10**
- **Pontos fortes:** Seekbar isolada via `React.memo` com coalescência e hold progressivo; anti-duplicação de legendas + legenda dupla; screensaver OLED; `TVUpdateModal` com 3 fontes de manifesto e SHA-256; trava `readOnly={!imeUnlocked}` em Settings e Profile.

| Arquivo | Linha | Sev. | Problema | Ação sugerida |
| :--- | :--- | :--- | :--- | :--- |
| `web/src/components/tv/TVPlayerOverlay.tsx` | 1940-1976 | Crítico | `createMediaElementSource(v)` no Modo Noturno silencia permanentemente streams cross-origin sem header CORS | Conectar `DynamicsCompressorNode` apenas se CORS válido ou validar áudio sem sequestrar saída |
| `web/src/components/tv/TVPlayerOverlay.tsx` | 1886-1905 | Alto | Botão "Pular Abertura (+85s)" lê `currentTime` sem re-render no `timeupdate`, usa `85` fixo e fica fora de `buttonRefs` | Controlar visibilidade por estado no `onTimeUpdate`, usar `preferences.skipIntroSeconds` e registrar índice |
| `web/src/components/tv/TVPlayerOverlay.tsx` | 1546-1553, 1719 | Alto | Next Episode dispara 40s antes do fim e ao clicar "Cancelar" reabre imediatamente no próximo `timeupdate` | Ajustar gatilho para 15–20s finais e guardar `dismissedEpisodeKeyRef` por episódio |
| `web/src/components/tv/TVPlayerOverlay.tsx` | 1009-1014 | Alto | Ao zerar countdown, `onSelectEpisode` pode disparar duas vezes antes de `nextEpisode` atualizar | Chamar `setNextEpCountdown(null)` antes de `onSelectEpisode` |
| `web/src/components/tv/TVPlayerOverlay.tsx` | 626-665 | Médio | `return` antecipado impede 2ª legenda se a primária tiver 0 cues; `!subtitlesEnabled` não limpa `activeSecondarySubtitleLines` | Separar atualização da 2ª legenda e resetar `secondarySubtitleIndex` ao trocar fonte |
| `web/src/components/tv/TVPlayerOverlay.tsx` | 83-85, 1168, 2222 | Médio | Drawer limita delay a `[-2s, +2s]` enquanto `[` e `]` permitem `[-10s, +10s]` | Unificar constantes `SUBTITLE_DELAY_MIN`/`MAX` |
| `web/src/components/tv/TVPlayerOverlay.tsx` | 1562-1569 | Médio | `video.onError` não pula fontes marcadas como `'unavailable'` em `sourceAvailabilityRef` | Reutilizar lógica de `handleSourceFailure` |
| `web/src/components/tv/TVPlayerOverlay.tsx` | 1354-1377 | Médio | `showHudTemporarily()` muda `hudVisible` antes de `!hudVisible`, bloqueando navegação no card Next Episode | Tratar `nextEpCountdownRef` antes de `showHudTemporarily()` |
| `web/src/components/tv/TVTitleDetailModal.tsx` | 161-171, 364, 672 | Alto | Botão "Áudio: PT-BR / Dublado" grava `autoSelectPtBr`, mas `handlePlayAttempt`/`orderSourcesByPreferences` leem `preferredAudioMode` (toggle inócuo) | Unificar preferência entre `autoSelectPtBr` e `preferredAudioMode` |
| `web/src/components/tv/TVTitleDetailModal.tsx` | 833-850 | Médio | "Buscar em inglês" passa `nonPtBrSources` sem `orderSourcesByPreferences` e sem `resumeSeconds` | Ordenar fontes e passar `initialPositionSeconds: resumeSeconds` |
| `web/src/components/tv/TVTitleDetailModal.tsx` | 763, 827, 980 | Baixo | Subpainéis e modal inglês usam cores dark fixas no tema claro | Aplicar `isLightTheme` |
| `web/src/components/tv/TVSettingsView.tsx` | 287-291, 437-453 | Médio | `storeSearch` dispara `loadStore` a cada tecla sem debounce | Adicionar debounce de 300ms |
| `web/src/components/tv/TVSettingsView.tsx` | 385-829 | Médio | Vários botões/painéis usam `bg-white/10 border-white/15` fixo no tema claro | Usar helper de tema condicional `isLight` |
| `web/src/components/tv/TVSettingsView.tsx` | 37-43, 232-241 | Médio | "Verificar Atualizações" compara `CLAQUET_APP_VERSION` estática em vez de `ClaquetUpdater.getAppInfo()` e omite `sha256` | Reutilizar `checkAndroidAppUpdate('tv', true)` |
| `web/src/components/tv/TVProfileView.tsx` | 369-381 | Médio | Back em `confirmLogout` não trata `keyCode === 4` (Android TV) nem `27` | Incluir `code === 4 \|\| code === 27` |
| `web/src/components/tv/TVProfileView.tsx` | 204-237 | Médio | `libraryFetchedRef.current = true` marcado antes da rede; falha total impede retry | Marcar apenas se `anySucceeded === true` |
| `web/src/components/tv/TVProfileView.tsx` | 733-748 | Baixo | `coopCodeInput` com cores dark fixas e sem fechar IME ao pressionar Back | Suportar `isLightTheme` e `blur()` no Back |
| `web/src/components/tv/TVUpdateModal.tsx` | 232, 304, 439, 509 | Médio | `isBusy` não inclui `status === 'installing'` e stall timer monitora apenas `progress === 0` | Incluir `'installing'` em `isBusy` e resetar timer a cada avanço de `progress` |
| `web/src/components/tv/TVTrailerModal.tsx` | 200 | Baixo | Checa `!videoKey` em vez de `!activeKey` e usa URL fixa antes de `NEXT_PUBLIC_APP_URL` | Verificar `!activeKey` e priorizar env var |
| `web/src/components/tv/tv-types.ts` | 4 | Baixo | `CLAQUET_APP_VERSION` estática exige sync manual | Priorizar versão nativa via bridge quando disponível |

---

## Agente 9 — Camadas Nativas (Android Mobile/TV, Samsung Tizen, LG webOS)

- **Notas:** Android Mobile **7.5/10** | Android TV **7.5/10** | Tizen **8.8/10** | webOS **8.7/10** | **Média: 8.1/10**
- **Pontos fortes:** Manifestos sincronizados (`1.10.28` / `169`); `ClaquetWebView` com `IME_FLAG_NO_EXTRACT_UI | IME_FLAG_NO_FULLSCREEN` e `softInputSuppressed`; `ClaquetUpdaterPlugin` com HTTPS estrito + SHA-256 + `FileProvider`; DLNA com `MulticastLock` em `finally` e fallback DIDL-Lite; `vite.config.ts` transpilando CSS moderno para Chrome 61.

| Arquivo | Linha | Sev. | Problema | Ação sugerida |
| :--- | :--- | :--- | :--- | :--- |
| `MainActivity.java` | 130-134 | Crítico | `result.contains("handled")` retorna `true` para `"unhandled"`, travando `webView.goBack()` e double-back exit | Usar `"\"handled\"".equals(result)` |
| `ClaquetUpdaterPlugin.java` | 114-134, 234-262 | Alto | Checagem duplicada de `canRequestPackageInstalls()` antes do download não emite `permission_required_tv` | Unificar checagem com suporte a `permission_required_tv` já antes do download |
| `MainActivity.java` | 305-337 | Médio | No flavor `tv`, `onStop()` não pausa o WebView nem dispara `claquet:tv-pause-if-playing` quando `!isFinishing()` | Pausar mídia/WebView em `onStop()` no flavor `tv` |
| `MainActivity.java` | 410-424 | Médio | Remapeamento de `DPAD_CENTER`/`BUTTON_A` para `KEYCODE_ENTER` roda também no flavor `mobile` | Restringir ao flavor `tv` |
| `ClaquetDlnaPlugin.java` | 635-639, 696-713 | Médio | Proxy `/proxy?u=` na LAN aceita qualquer URL sem token de sessão e lê `.m3u8` sem teto de bytes | Exigir token por sessão, bloquear loopback/link-local e limitar leitura a 2 MB |
| `native-tv-adapters.ts` | 161-172, 306-433 | Médio | Dois listeners `keydown` separados e falta fallback explícito para Tizen `10009` se React não consumir | Consolidar em um listener `keydown` |
| `ClaquetUpdaterPlugin.java` | 279 | Médio | `appContext.startActivity(installIntent)` usa ApplicationContext em vez da Activity ativa | Usar `Activity` ativa com fallback para `appContext` |
| `MainActivity.java` | 92-97 | Baixo | `setInitialScale(tvScale)` + `setUseWideViewPort(true)` pode gerar escalas diferentes em TVs 4K vs 1080p | Alinhar escala inicial com viewport CSS de `tv.css` |
| `AndroidManifest.xml` | 10, 26 | Baixo | `LEANBACK_LAUNCHER` no manifest principal expõe APK Mobile em launchers Android TV; `usesCleartextTraffic` global | Mover `LEANBACK_LAUNCHER` para `src/tv/AndroidManifest.xml` |
| `tv/webos/appinfo.json` | 12 | Baixo | `resolution: "1280x720"` faz TVs LG FHD/4K escalarem de 720p | Avaliar migrar para `"1920x1080"` |
| `ClaquetDlnaPlugin.java` | 57, 543-547 | Baixo | `Executors.newCachedThreadPool()` sem teto de threads | Usar `ThreadPoolExecutor` limitado |
| `tv/core/src/main.tsx` | 22-24 | Baixo | `TVErrorBoundary` não chama `hideSplash()` ao capturar erro fatal | Chamar `ClaquetNativeApp?.hideSplash?.()` no `componentDidCatch` |
| `native-tv-adapters.ts` | 436-441 | Baixo | `clearPausedVideoBuffers()` limpa `src` de `<video>` pausado sem notificar o React | Sincronizar estado do player ao restaurar |

---

## Agente 10 — Backend NestJS, Banco Neon/Prisma & Segurança

- **Notas:** Backend **8.0/10** | Segurança **7.0/10** | Performance **7.0/10** | Banco Neon/Prisma **8.5/10** | **Média: 7.6/10**
- **Pontos fortes:** Schema Prisma sólido (`uuid(7)`, `onDelete: Cascade` LGPD, índices compostos, `directUrl` separado no Neon); SQL parametrizado via `Prisma.sql` (zero `$queryRawUnsafe`); `ZodValidationPipe` + `AllExceptionsFilter`; Webhook Clerk com Svix e idempotência; anti-SSRF base em `addon-security.service.ts`; `content-card-loader.ts` em batch.

| Arquivo | Linha | Sev. | Problema | Ação sugerida |
| :--- | :--- | :--- | :--- | :--- |
| `backend/src/modules/auth/tv-pairing.controller.ts` | 104-135 | Crítico | `GET /auth/tv-pair/status?code=...` não exige `deviceSecret`, permitindo enumeração de códigos de 6 dígitos | Gerar `deviceSecret` aleatório em `POST /start` (RFC 8628) e exigir no `GET /status` |
| `backend/src/common/tv-token.util.ts` & `jwt-auth.guard.ts` | 3-19 / 38-54 | Alto | Token de TV de 30 dias usa `CLERK_SECRET_KEY` direto, sem `jti`/revogação e aceito em rotas destrutivas (`DELETE /auth/me`) | Usar `TV_SESSION_SECRET`, adicionar `jti` revogável e restringir rotas sensíveis |
| `backend/src/modules/cinestream/addons/addon-security.service.ts` | 155-220 | Alto | Risco de DNS Rebinding (TOCTOU) entre `dns.promises.lookup` e `fetch()` independente | Fixar IP validado via `undici` custom `lookup` / `Agent` |
| `backend/src/modules/cinestream/addons/addon-security.service.ts` | 236-244 | Alto | Respostas chunked sem `Content-Length` usam `response.arrayBuffer()` antes de checar `2 MB` (risco de OOM) | Ler via `response.body.getReader()` acumulando `totalBytes` e abortar ao passar de `2 MB` |
| `backend/src/modules/cinestream/addons/addon-security.service.ts` | 58-75, 98-111 | Alto | `getEncryptionKey()` cai em fallback para outras secrets em produção; `decryptSecret` não trata formato/tag inválida | Exigir `CINESTREAM_ADDON_ENCRYPTION_KEY` no boot e tratar erros em `decryptSecret` |
| `backend/src/modules/catalog/catalog.service.ts` | 447-524, 569-830 | Alto | `syncFromTmdb` faz dezenas/centenas de `upsert` sequenciais em transação e `person.findUniqueOrThrow` redundante | Usar `createMany({ skipDuplicates: true })`, usar retorno do `upsert` e lotes controlados |
| `backend/src/modules/stats/stats.service.ts` | 190-245 | Alto | `loadUserStatsData` carrega todas as tabelas do usuário sem limite repetindo `contentIncludeForStats` 5 vezes | Agregar com `groupBy`/`$queryRaw` no Postgres e buscar metadados únicos 1 vez |
| `backend/src/modules/stats/stats.service.ts` & `collections.service.ts` | `stats:182`, `cols:933` | Alto | Armazenamento em disco local (`process.cwd()/uploads`) incompatível com Vercel Serverless (read-only) | Migrar para Object Storage ou `/tmp` com streaming direto |
| `backend/src/modules/cinestream/addons/cinestream-addons.controller.ts` | 108-122 | Médio | `GET /subtitles/proxy` usa `OptionalJwtAuthGuard` sem `@Throttle` | Exigir `JwtAuthGuard` ou `@Throttle` estrito + validar content-type de legenda |
| `backend/src/modules/notifications/notifications.service.ts` | 273-295 | Médio | `evaluateNotifications` carrega todas as temporadas/episódios/progresso de todas as séries seguidas | Filtrar `airDate` no SQL e buscar progresso só dos IDs filtrados |
| `backend/src/modules/cinestream/addons/addon-security.service.ts` | 56, 119-134 | Baixo | `rateBuckets` em `Map` local sem limpeza nem compartilhamento entre instâncias Vercel | Migrar para `RedisService` com TTL |
| `backend/src/common/cors.util.ts` | 72-80 | Baixo | `origin === 'null'` e `localhost` aceitos em produção com `credentials: true` (necessário para WebViews) | Garantir que mutações dependam sempre de `Authorization` / `x-claquet-tv-token` e nunca só de cookies |

---

## Roadmap de Execução Sugerido (Para Alcançar 10/10)

Todas as sprints abaixo respeitam a regra dos **3 Pilares (`AGENTS.md`)**: Pilar A (App Padrão & Mobile), Pilar B (Web `/tv` & Módulos Compartilhados) e Pilar C (Smart TVs Nativas: Tizen, webOS, Android TV + Backend).

### Sprint 1 — Bloqueadores Críticos (P0) & Segurança Imediata
- **Pilar A:** `CineStreamPlayer.tsx` (`touchAction: pan-y` fora do fullscreen, prevenir click sintético pós double-tap, bloquear Play central com `screenLocked`, mover `SubtitleSettingsPanel` para fora de `overflow-hidden`, iOS `webkitbeginfullscreen` `<track>`, preservar `currentTime` na troca de fonte, `failedSourcesRef`).
- **Pilar B:** `tv/page.tsx` (restaurar foco em `heroTrailer.returnFocusEl` e `lastFocusedCardRef.current`, passar `onFocusCard` em `explore-grid`/`watchlist-grid`); `TVPlayerOverlay.tsx` (proteger `createMediaElementSource` contra streams sem CORS, corrigir botão *Pular Abertura*, corrigir countdown *Next Episode* + `dismissedEpisodeKeyRef`).
- **Pilar C:** `MainActivity.java` (corrigir `"\"handled\"".equals(result)` no `OnBackPressedCallback`, pausar WebView em `onStop()` do flavor `tv`, restringir remap de `DPAD_CENTER` ao flavor `tv`); `ClaquetUpdaterPlugin.java` (unificar `canRequestPackageInstalls` emitindo `permission_required_tv` antes do download); `tv-pairing.controller.ts` (`deviceSecret` RFC 8628 no `POST /start` e `GET /status`).

### Sprint 2 — Performance Neon, Serverless Vercel & Segurança Avançada (P1)
- **Pilar A:** `/biblioteca` e `/watchlist` (busca e filtros `likedFilter`/`highRatedOnly`/`q` movidos para o backend em `getLibrary`, contagens totais por tipo, `seqRef` + `AbortController` em `loadItems`); `/descoberta` (`maxRuntime: 100` na API); `/busca` (draft nos popovers + ocultar "Não assistidos" para visitante); `/perfil` (sincronizar `editCoverPosX/Y` após `CoverPickerModal`).
- **Pilar B:** `TVTitleDetailModal.tsx` (unificar `autoSelectPtBr` e `preferredAudioMode`); `TVNavigationSidebar.tsx` (eliminar disputa com `useTVGridNavigation` em `ArrowRight`/Split-Screen); `TVSearchView.tsx` (não consumir `Backspace` quando foco estiver nos resultados).
- **Pilar C:** `catalog.service.ts` (`createMany({ skipDuplicates: true })` e remoção de `findUniqueOrThrow` em `syncFromTmdb`); `stats.service.ts` (`groupBy`/`$queryRaw` no Postgres e migrar `uploads/exports` + capas customizadas de `collections.service.ts` para Object Storage / `/tmp`); `addon-security.service.ts` (anti-DNS-Rebinding, streaming reader 2 MB sem OOM e `getEncryptionKey` estrito); `tv-token.util.ts` (`TV_SESSION_SECRET` + `jti`).

### Sprint 3 — Consistência UX, Acessibilidade & Polimento Médio/Baixo (P2/P3)
- **Pilar A:** `/historico` (debounce em `timelineSearch`, isolar `diaryTitleQuery` entre criar/editar, heatmap com data local e resumo dedicado); `/estatisticas` (distinção clara de escopo ano vs histórico total + onboarding); `/recomendacoes` e `/sorteio` (`shortOnly` só filmes, `loadAll(silent)`, fechar/inline erro em `MarkWatchedModal`, excluir `drawnItem.id` no "Sortear outro"); `/colecoes/[id]`, `/compartilhar`, `/coop/[code]`, `/configuracoes`, `/notificacoes` e `/stream`.
- **Pilar B:** `TVPlayerOverlay.tsx` (unificar delay `[-10s, +10s]`, limpar `activeSecondarySubtitleLines`, usar `handleSourceFailure` no `video.onError`); `TVSettingsView.tsx` (debounce 300ms em `storeSearch`, Light Mode e checagem de update via bridge); `TVUpdateModal.tsx` (`isBusy` com `'installing'`); `useTVGridNavigation.ts`, `TVHeroBanner.tsx`, `MediaRail.tsx` e `tv/trailer/route.ts`.
- **Pilar C:** `ClaquetDlnaPlugin.java` (token no proxy `/proxy?u=`, limite 2 MB em `.m3u8` e `ThreadPoolExecutor` limitado); `AndroidManifest.xml` (mover `LEANBACK_LAUNCHER` para `src/tv`); `native-tv-adapters.ts` (unificar listener `keydown` e fallback Tizen `10009`); `notifications.service.ts` (filtrar `airDate` no SQL).

---

## Checklist Obrigatório ao Retomar (QA Gate & Release)

```powershell
# 1. Validação completa do monorepo
npm run build:packages
npm --prefix backend run build
npx tsc --noEmit -p web/tsconfig.json
npm run test:shared
npm run test:frontend
npm --prefix backend test
npm run build
npm run build:tv

# 2. Empacotamento em releases/vX.X.X/
# - Android Mobile & Android TV (.apk assinados com apksigner + atualizar SHA-256 em web/public/tv/version.json)
# - LG webOS (.ipk via ares-package)
# - Samsung Tizen (.wgt via tizen package)

# 3. Publicação obrigatória
# backup-vX.X.X -> main + tag vX.X.X -> gh release create vX.X.X -> gh release view vX.X.X
```

