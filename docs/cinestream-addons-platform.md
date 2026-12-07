# CineStream Add-on Platform — Arquitetura, Segurança, Protocolo Stremio e Homologação

Documento técnico oficial da plataforma extensível de add-ons do **CineStream** no monorepo **CineMatch**.

---

## 1. Modalidades do CineStream (`/stream`)

O módulo `/stream` e `/stream/[id]` opera exclusivamente com a plataforma de **Add-ons**:

1. **Add-ons (Modalidade Padrão)**
   - Compatível com o protocolo público de add-ons do Stremio (`STREMIO`) e preparada para extensões nativas futuras do CineStream (`CINESTREAM_NATIVE`).
   - Inclui sincronização automática dos dois add-ons padrão globais (**FenixFlix** e **BXStreams**), importação por URL de manifesto (`manifest.json`), catálogos agregados, fontes agrupadas com identificação do add-on de origem, formato real (`HLS`, `DASH`, `MP4`, `IFRAME`) e legendas (`WebVTT` e `SRT` via proxy seguro).
2. **Loja de Addons**
   - Integrada ao diretório público `stremio-addons.net/api/v0/*` (filtrada para `Movies`, `Subtitles` e `TV Shows` com fontes de stream/legendas), reutilizando o gerenciador Stremio existente.
   - Os antigos provedores externos nativos (`Vidora`, `StreamBetter`, `Pomfy`) foram removidos; links oficiais (`OfficialAvailabilityAdapter`) e `WatchSession`/histórico no CineMatch permanecem intactos.

---

## 2. Arquitetura Modular Backend

Localizada em `apps/backend/src/modules/cinestream/addons/`:

| Serviço | Responsabilidade |
| :--- | :--- |
| `AddonManagerService` | Registro, listagem para o usuário, importação por URL, remoção segura e gestão administrativa (`ADMIN`). |
| `AddonManifestService` | Download validado por schema Zod, normalização e cache de `manifest.json`. |
| `AddonCatalogService` | Consulta paralela de catálogos, busca com parâmetro `extra.search`, isolamento de erros, deduplicação e correspondência com `Content` do CineMatch (preservando metadados oficiais TMDB/CineMatch). |
| `AddonMetadataService` | Consulta de recurso `meta` do protocolo Stremio para resolução complementar sem sobrescrever dados confiáveis do CineMatch. |
| `AddonStreamService` | Consulta multi-add-on de streams por `imdbId`/`tmdbId` (`id:season:episode` para séries), classificação real de formatos e separação de links externos/paywall (`externalLinks`) sem reproduzir torrents. |
| `AddonSubtitleService` | Consulta do recurso `subtitles`, detecção de `.srt`/`.vtt` e classificação rigorosa de idiomas (`pt-BR` vs `pt`/`pt-PT`). |
| `AddonConfigurationService` | Persistência isolada por usuário (`UserCineStreamAddonPreference`) para ativar/desativar, prioridade e configuração específica cifrada. |
| `AddonSecurityService` | Bloqueio SSRF, anti-DNS-rebinding, validação manual de redirecionamentos, limites de payload/timeout, rate limiting, guarda administrativa e criptografia AES-256-GCM. |
| `AddonCacheService` | Cache em memória isolado por `addonId` e tipo de recurso com invalidação granular. |
| `DefaultAddonsService` | Sincronização idempotente no boot/sob demanda para os add-ons globais FenixFlix e BXStreams sem apagar preferências individuais. |
| `StremioCompatibilityService` | Implementação desacoplada do protocolo público Stremio (`manifest`, `catalog`, `meta`, `stream`, `subtitles`, `idPrefixes`, `extra`). |

### Persistência Não Destrutiva (Prisma / PostgreSQL Neon)
- Migration aditiva em `packages/database/prisma/migrations/20261207010000_cinestream_addons/migration.sql`.
- Modelos: `CineStreamAddon` e `UserCineStreamAddonPreference` (enums `CineStreamAddonProtocol`, `CineStreamAddonTrustLevel`, `CineStreamAddonStatus`).
- Nenhuma tabela existente foi removida ou truncada; `WatchSession` e histórico no núcleo CineMatch permanecem intactos.

---

## 3. Configuração (.env), Instalação e Administração

### Variáveis de Ambiente (`apps/backend/.env.example`)
- `CINESTREAM_FENIXFLIX_MANIFEST_URL`: Opcional para sobrescrever a URL padrão global do **FenixFlix**.
- `CINESTREAM_BXSTREAMS_MANIFEST_URL`: Opcional para sobrescrever a URL padrão global do **BXStreams**.
- `CINESTREAM_ADDON_ENCRYPTION_KEY`: Segredo de 32 bytes (64 hex chars ou passphrase longa) para cifragem AES-256-GCM de URLs/tokens de manifestos e configurações privadas no banco.
- `CINESTREAM_ADMIN_USER_IDS`: Lista separada por vírgula de UUIDs de usuário ou `clerkUserId` autorizados para endpoints administrativos.

### Endpoints de API
- **Usuário autenticado (Clerk JWT):**
  - `GET /cinestream/addons`: Lista add-ons disponíveis (incluindo padrão globais sincronizados) e status individual.
  - `POST /cinestream/addons/import`: Importa e valida novo manifesto Stremio por URL HTTPS.
  - `PATCH /cinestream/addons/:addonId/preference`: Ativa/desativa, ajusta prioridade ou configuração individual por usuário.
  - `DELETE /cinestream/addons/:addonId`: Remove add-on importado pelo próprio usuário (add-ons padrão globais não podem ser excluídos pelo usuário comum, apenas desativados).
  - `GET /cinestream/addons/catalog`: Agrega catálogos ativos (`type`, `q`, `addonId`) isolando falhas.
  - `GET /cinestream/addons/meta/:type/:externalId`: Consulta recurso `meta` sob demanda.
  - `GET /cinestream/addons/streams/:contentId`: Agrega streams reproduzíveis, links externos e legendas para filme ou episódio (`season`, `episode`).
- **Administrativos (`CINESTREAM_ADMIN_USER_IDS`):**
  - `POST /cinestream/addons/admin/sync-defaults`: Reexecuta sincronização idempotente dos add-ons globais.
  - `PATCH /cinestream/addons/admin/:addonId`: Atualiza URL de manifesto global, status de bloqueio (`isBlocked`) e motivo (`blockReason`).

---

## 4. Segurança e Limites Operacionais

- **Protocolo e SSRF:** Somente `https:`; credenciais em userinfo (`https://user:pass@...`) bloqueadas. Bloqueio explícito de `localhost`, `.localhost`, `.local`, `.internal`, `metadata.google.internal`, IPv4 privado/loopback/CGNAT/multicast/link-local (`169.254.169.254`) e IPv6 privado (`::1`, `fc00::/7`, `fe80::/10`).
- **Anti-DNS Rebinding e Redirects:** Resolução DNS via `dns.promises.lookup(..., { all: true, verbatim: true })` antes da requisição e validação manual de `redirect: 'manual'` (máximo de 3 redirecionamentos validando cada novo host/IP).
- **Limites e Resiliência:** Timeout de `8000 ms`, tamanho máximo de resposta JSON de `2 MB`, rate limiting por usuário (`30 operações / 60s`), validação de schema externo com Zod e nenhuma execução de JavaScript arbitrário de terceiros.
- **Sigilo de Credenciais:** URLs com tokens são cifradas com AES-256-GCM ao persistir e mascaradas em retornos públicos/UI (`maskSensitiveManifestUrl`). Nunca gravar tokens em logs, frontend ou Git.
- **Política de Conteúdo/Mídia:** Streams BitTorrent (`infoHash`, `magnet:`) são ignorados (`UNSUPPORTED`). Links externos ou paywalls (`externalUrl` sem `url` direta) são expostos separadamente sem tentar contornar DRM, paywalls ou bloqueios geográficos.

---

## 5. Compatibilidade com Protocolo Stremio e Idiomas

- Recursos suportados: `manifest`, `catalog` (com parâmetros `extra` como `search`), `meta`, `stream` e `subtitles`.
- Respeito estrito a `types` e `idPrefixes` declarados por recurso ou pelo manifesto raiz (`tt*`, `tmdb:*`), sem presumir suporte universal.
- Séries consultadas no formato padrão Stremio `externalId:season:episode`.
- **Classificação rigorosa de idiomas (`parseStrictAddonLanguage`):**
  - Somente marcadores explícitos (`🇧🇷`, `pt-BR`, `por-br`, `pob`, `Português (Brasil)`, `Dublado PT-BR`) confirmam `confirmedPtBr: true` e código `pt-BR`.
  - `🇵🇹` / `pt-PT` / `Português (Portugal)` são rotulados separadamente como `pt-PT` (`confirmedPtBr: false`).
  - `pt`, `por` ou `portuguese` genéricos são marcados como `pt` (`confirmedPtBr: false`), evitando falsos positivos de dublagem ou legenda brasileira.
- **Player:** Formatos reais suportados pelo `CineStreamPlayer` (`HLS`, `DASH`, `MP4`, `IFRAME`), com faixas WebVTT e suporte a conversão `.srt` -> WebVTT sem simular qualidade ou faixas inexistentes.

---

## 6. Futuro CineStream Addon SDK (`packages/cinestream-addon-*`)

A arquitetura futura de extensões nativas do CineMatch está estruturada em 4 pacotes independentes no monorepo:

- `packages/cinestream-addon-types`: Contratos TypeScript de manifesto Stremio/CineStream, contextos de catálogo/meta/stream/legenda, handlers (`CineStreamNativeAddonHandler`) e formatos normalizados.
- `packages/cinestream-addon-utils`: Funções puras de classificação de streams, parser estrito de idiomas (`parseStrictAddonLanguage`), extração de qualidade, construção de IDs externos e mascaramento de URLs sensíveis.
- `packages/cinestream-addon-sdk`: Classe/helper `defineCineStreamAddon(...)` e builder base para futuros desenvolvedores de add-ons nativos autorizados.
- `packages/cinestream-addon-testing`: Utilitários de validação de contratos (`validateAddonContract`, mocks de teste) para testar extensões nativas e compatibilidade Stremio sem forks do SDK oficial.

---

## 7. Relatório Real de Homologação (Add-ons Padrão Globais)

Testes reais executados contra os manifestos configurados como padrão globais:

1. **FenixFlix (`com.fenixflix`)**
   - Manifesto: `https://fenixflix.fenixhub.online/qualities=4k,1080p,720p,sd%7Caudio=dublado%7Ccatalogs=populares_movie,populares_series,recentes_movie,sazonal_movie,recentes_series,episodios_novos%7Cfallback=1/manifest.json`
   - Resposta ao vivo: HTTP `200`, `id: "com.fenixflix"`, `name: "FenixFlix"`, `version: "1.3.2"`.
   - Recursos declarados: `stream`, `catalog` (6 catálogos incluindo `populares_fenix`) e `meta`, `types: ["movie", "series", "anime"]`, `idPrefixes: ["tt", "tmdb", ...]`.
   - Consulta de catálogo (`catalog/movie/populares_fenix.json`): HTTP `200` com metadados populados em português.
   - Consulta de stream (`stream/movie/tt0137523.json`): HTTP `200` retornando fontes `1080p` com marcador `🇧🇷 Dublado` (`confirmedPtBr: true`) apontando para URLs HTTPS em `stream.fenixhub.online`.

2. **BXStreams (`com.bxstreams`)**
   - Manifesto: `https://bxteam.cloud/manifest.json`
   - Resposta ao vivo: HTTP `200`, `id: "com.bxstreams"`, `name: "BXStreams"`, `version: "1.0.3"`.
   - Recursos declarados: `stream` (`catalogsCount: 0`), `types: ["movie", "series"]`, `idPrefixes: ["tt", "tmdb:"]`.
   - Consulta de stream (`stream/movie/tt0137523.json`): HTTP `200` retornando fontes `1080p` com marcador `🇧🇷 Dublado` (`confirmedPtBr: true`) em `https://bxteam.cloud/play/...` e `behaviorHints: { notWebReady: true }` (classificado como `MP4` direto em `classifyStremioStream`).
