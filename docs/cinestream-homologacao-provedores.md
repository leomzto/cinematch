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
