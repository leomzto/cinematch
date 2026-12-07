# CineStream — Homologação Experimental (StreamBetter, Pomfy e Vidora)

Data da homologação: **06/12/2026**

## Resumo das Evidências Reais

| Provedor | Resultado Técnico | Motivo / Evidência | Status de Ativação Padrão |
|---|---|---|---|
| **Vidora** (`https://vidora.ac`) | **PARCIAL (IFRAME funciona com limitações)** | Embeds `200 OK` (`/movie/550`, `/tv/1396/2/5`) sem `X-Frame-Options`/`CSP`. Em série, iniciou reprodução automática e emitiu `23` eventos `postMessage` (`PLAYER_EVENT` e `MEDIA_DATA`) com origem `https://vidora.ac`. Controles internos cross-origin não puderam ser auditados para `pt-BR`; API pública de catálogo/temporadas inexistente; sem licença/termos de distribuição. | Desabilitado por padrão (`CINESTREAM_VIDORA_ENABLED=false`) |
| **Pomfy** (`https://api.pomfy.stream`) | **NÃO FUNCIONA** | `/lista?tipo=filmes` e `/lista?tipo=series` retornaram HTTP `500` (`Supabase error: 522`) após ~19,5s; acesso direto retornou HTTP `403`; dentro de `<iframe>` no domínio local (`localhost:4177`), não inicializou player nem emitiu `postMessage`. | Desabilitado após reprovação |
| **StreamBetter** (`https://streambetter.me`) | **BLOQUEADO / PARCIAL** | Feeds JSON `/api/titles` (`type=movie` e `type=tv`, `tmdb_id=...`) e `/api/recents` responderam `200 OK`, mas `?q=`/`?search=` foram ignorados e `/api/season-episodes` retornou `episodes: []` para as séries testadas. Embed `/filme/550` exibiu desafio **Cloudflare Turnstile** (`Verificando...`). `/api/v1/stream` retornou `401` exigindo `Bearer sb_sk_...`. | Desabilitado por padrão (`CINESTREAM_STREAMBETTER_ENABLED=false`) |

## Variáveis de Ambiente (Backend Apenas)

Nunca expor credenciais em `NEXT_PUBLIC_*`, nem registrar chaves/tokens em código ou logs.

| Variável | Padrão | Finalidade |
|---|---|---|
| `CINESTREAM_VIDORA_ENABLED` | `false` | Ativa o adaptador experimental `VidoraAdapter` (`IFRAME`). Use somente após validação jurídica/contratual. |
| `CINESTREAM_POMFY_ENABLED` | `false` | Requer também `CINESTREAM_POMFY_ALLOW_UNVERIFIED=true` para forçar reteste manual (desativado por falha técnica na homologação). |
| `CINESTREAM_POMFY_ALLOW_UNVERIFIED` | `false` | Bloqueio adicional de segurança enquanto Pomfy permanecer fora de operação. |
| `CINESTREAM_STREAMBETTER_ENABLED` | `false` | Ativa `StreamBetterAdapter` usando apenas URLs canônicas (sem contornos de HTTP 451 ou Turnstile). |
| `CINESTREAM_STREAMBETTER_API_KEY` | vazio | Chave secreta (`sb_sk_...`) enviada apenas no backend em `Authorization: Bearer ...` para `/api/v1/stream`. |
| `CINESTREAM_STREAMBETTER_EMBED_KEY` | vazio | Chave pública de embed (`sb_pk_...`) anexada em `?key=` caso configurada. |

## Garantias de Segurança Implementadas

- **Sem contornos:** nenhum adaptador implementa bypass de HTTP 451, espelhos de domínio, barras extras ou resolução automática de Cloudflare Turnstile.
- **Sem idiomas inventados:** embeds retornam `audioTracks: []` e `subtitleTracks: []`, nunca assumindo `pt-BR` para `pt`/`pt-PT` ou áudio dublado não confirmado.
- **`postMessage` restrito por origem:** `CineStreamPlayer` valida estritamente `event.origin === new URL(activeSource.url).origin` e só conclui reprodução por `PLAYER_EVENT` (`ended` ou progresso validado `>= 90%`), nunca na abertura do player.


---

## Etapa 2 — Validação Real do Vidora no CineMatch

Data: **06/12/2026**

### 1. Testes Executados Dentro do CineMatch

- **Backend NestJS + PostgreSQL local (`CINESTREAM_VIDORA_ENABLED=true` apenas no processo, sem alterar `.env`):**
  - `GET /api/v1/cinestream/providers` (`200 OK`): confirmou `vidora` com `configured: true`, `priority: 50`, `formats: ["IFRAME"]`, enquanto `pomfy`, `streambetter` e `configured-media` permaneceram `configured: false`.
  - `GET /api/v1/cinestream/catalog` (`200 OK`): retornou hero (`New Girl`, `id: 669`, `type: SERIES`) e prateleiras (`trending`, `popular-movies`, `popular-series`, `recent` com `14` itens cada).
  - `GET /api/v1/cinestream/titles/604` (`200 OK`, filme `Jogos Vorazes: Amanhecer na Colheita`, TMDB `1300968`): retornou fonte direta `IFRAME` `https://vidora.ac/movie/1300968?autoplay=false&title=true&poster=true`, com `audioTracks: []` e `subtitleTracks: []`.
  - `GET /api/v1/cinestream/titles/669?season=1&episode=1` (`200 OK`, série `New Girl`, TMDB `1420`, `7` temporadas): retornou fonte direta `IFRAME` `https://vidora.ac/tv/1420/1/1?autoplay=false&title=true&poster=true`.
- **Frontend Next.js (`http://localhost:3000/stream` com sessão Clerk):**
  - Ao abrir `http://localhost:3000/stream`, o `clerkMiddleware` (`apps/frontend/src/proxy.ts`) iniciou o handshake de desenvolvimento do Clerk (`__clerk_hs_reason=dev-browser-missing`) redirecionando para `https://cute-firefly-6254.clerk.accounts.dev/v1/client/handshake?redirect_url=http%3A%2F%2Flocalhost%3A3000%2Fstream...`.
  - O navegador do ambiente sandbox bloqueou o redirecionamento de origem externa de volta para loopback (`NAVIGATION_BLOCKED: Redirect from non-local origin "https://cute-firefly-6254.clerk.accounts.dev" to private/loopback host "localhost"`). Por política de segurança (sem contornos de autenticação), o fluxo em navegador autenticado dentro do app foi interrompido nesse ponto.

### 2. Segurança de `postMessage`, Progresso e Histórico Aplicados

- `CineStreamPlayer.tsx` agora exige para mensagens `IFRAME`:
  1. `event.origin === expectedOrigin` (derivado da URL do iframe, protocolo `http:`/`https:`, nunca `'null'`);
  2. `event.source === iframeRef.current?.contentWindow` (rejeita mensagens de outros iframes/janelas mesmo na mesma origem);
  3. Estrutura estrita: objeto não-array com `type === 'PLAYER_EVENT'` e `data.event` restrito a `'play' | 'pause' | 'seeked' | 'timeupdate' | 'ended'` (`MEDIA_DATA` ignorado);
  4. Limites finitos plausíveis: `1 <= duration <= 86400` e `0 <= currentTime <= duration + 5`;
  5. Conferência opcional de `expectedMedia` (`tmdbId`, `seasonNumber`, `episodeNumber`);
  6. Limpeza automática do listener ao trocar de fonte ou desmontar;
  7. **Conclusão automática (`allowIframeAutoComplete`) desabilitada por padrão (`false`)**: nunca conclui por abertura do iframe, autoplay, `MEDIA_DATA`, progresso `>= 90%` nem por `ended` até comprovação em reprodução real.
- `cinestream-api.ts` e páginas `/stream` e `/stream/[id]` associam o progresso em `localStorage` a `(userId, contentId, seasonNumber, episodeNumber)`, mantendo `completed: false` durante `onProgress` e passando `startAt=` na URL do iframe Vidora quando há posição salva `>= 5s`.
- O registro de `WatchSession` (`FINISHED`) e a atualização de episódio continuam protegidos contra duplicação via `sessionRecordedKeysRef` e modal de avaliação sem nota automática.

### 3. Matriz Atualizada do Vidora (Comprovado vs. Desconhecido)

- **Comprovados:** geração de fontes `IFRAME` por TMDB ID para filmes e episódios no backend NestJS com catálogo real; carregamento visual de filme e reprodução em série com emissão real de `PLAYER_EVENT` (`timeupdate`) e `MEDIA_DATA` no harness isolado; validação de `origin`, `contentWindow`, schema e limites no `CineStreamPlayer`.
- **Ainda desconhecidos (não comprovados em reprodução real dentro do CineMatch):**
  - Disparo real do evento final `ended` (portanto conclusão automática permanece **desabilitada**).
  - Funcionamento ao vivo de `pause`, retomada via `startAt=`, persistência de `Continuar assistindo` e sincronização de `WatchSession` no fluxo completo `/stream -> /stream/[id] -> histórico` sob sessão Clerk ativa.
  - Disponibilidade real de áudio dublado `pt-BR`, legendas `pt-BR` (sem confundir com `pt` ou `pt-PT`), troca de faixas no player incorporado e renderização efetiva de `sub_file` VTT externo no player do Vidora.
- **Limitações:** sem endpoint de catálogo ou temporadas/episódios; erros de CORS em CDNs de terceiros observados no player; sem termos de licença comercial (permanece desabilitado por padrão com `CINESTREAM_VIDORA_ENABLED=false`).
