# CineStream — Guia Completo para Adicionar e Configurar Novos Provedores

Este guia explica, passo a passo e sem exigir conhecimento profundo da arquitetura interna, como adicionar novas fontes de streaming ao módulo **CineStream** — tanto **sem escrever código** (via manifesto JSON) quanto **criando um adaptador próprio** em TypeScript integrado ao contrato `StreamingProvider`.

> **Escopo e conformidade:** este guia foi validado diretamente contra o código atual do repositório. Nenhuma funcionalidade existente foi alterada. Integrações externas devem utilizar apenas mídia própria, licenciada ou APIs autorizadas.

---

## 1. Visão Geral da Arquitetura

O **CineStream** é um módulo desacoplado do núcleo do CineMatch: ele reaproveita apenas identidade/autenticação do usuário e dados de catálogo (`Content`, `Season`, `Episode`), sem criar dependência inversa (se o CineStream ficar indisponível, o restante do CineMatch continua operando normalmente).

### Fluxo de Ponta a Ponta

```text
Frontend (/stream, /stream/[id], /conteudo/[id])
   │  └─ CineStreamPlayer.tsx (HTML5 <video> para MP4/HLS/DASH + <iframe> para IFRAME)
   ▼
apps/frontend/src/lib/cinestream-api.ts
   │  GET /api/v1/cinestream/providers
   │  GET /api/v1/cinestream/catalog
   │  GET /api/v1/cinestream/titles/:contentId?season=&episode=&providerId=&requirePtBrSubtitles=
   ▼
CinestreamController  ──►  CinestreamService
                                │
                                ▼
                     ProviderManagerService
                       ├─ Registry dinâmico (Map<id, StreamingProvider>)
                       ├─ Ordenação por prioridade, PT-BR e player nativo
                       ├─ Execução isolada (Promise.allSettled por provedor)
                       └─ Separação estrita: directSources[] vs officialLinks[]
                                │
          ┌─────────────────────┼─────────────────────┐
          ▼                     ▼                     ▼
ConfiguredMediaAdapter   OfficialAvailability   [SeuNovoAdapter]
 (DIRECT_PLAYBACK)        Adapter (OFFICIAL_LINK)  (DIRECT_PLAYBACK)
```

### Arquivos do Módulo CineStream

| Camada | Caminho exato | Papel |
| :--- | :--- | :--- |
| Contrato | `apps/backend/src/modules/cinestream/contracts/streaming-provider.contract.ts` | Interface `StreamingProvider`, tipos e helpers `isPtBrLanguage`, `sourceHasPtBrAudio`, `sourceHasPtBrSubtitles`. |
| Orquestrador | `apps/backend/src/modules/cinestream/provider-manager.service.ts` | Registro dinâmico (`registerProvider`), consulta paralela isolada (`Promise.allSettled`), validação de URL (`isSafeMediaUrl`), priorização e fallback. |
| Adaptador Manifesto | `apps/backend/src/modules/cinestream/adapters/configured-media.adapter.ts` | Lê `CINESTREAM_MEDIA_MANIFEST_JSON` ou `CINESTREAM_MEDIA_MANIFEST_PATH` com validação Zod (`manifestSchema`). |
| Adaptador Oficial | `apps/backend/src/modules/cinestream/adapters/official-availability.adapter.ts` | Retorna disponibilidade Watchmode/TMDB do banco como `OFFICIAL_LINK` (nunca `DIRECT_PLAYBACK`). |
| Serviço | `apps/backend/src/modules/cinestream/cinestream.service.ts` | Monta prateleiras de `/stream`, prioriza títulos com reprodução direta + legenda PT-BR e agrega detalhes em `/stream/[id]`. |
| DTO / Validação | `apps/backend/src/modules/cinestream/cinestream.dto.ts` | Schemas Zod para `catalog` e `titles/:contentId`. |
| Controller | `apps/backend/src/modules/cinestream/cinestream.controller.ts` | Rotas HTTP `/api/v1/cinestream/*` com `OptionalJwtAuthGuard` e `Cache-Control`. |
| Módulo NestJS | `apps/backend/src/modules/cinestream/cinestream.module.ts` | Declara adaptadores e injeta o array `CINESTREAM_PROVIDERS` no `ProviderManagerService`. |
| Testes Backend | `apps/backend/src/modules/cinestream/cinestream.spec.ts` | Testes unitários de extensibilidade dinâmica e separação `directSources` vs `officialLinks`. |
| Cliente Frontend | `apps/frontend/src/lib/cinestream-api.ts` | Chamadas tipadas para os endpoints `/cinestream/*`. |
| Player | `apps/frontend/src/components/cinestream/CineStreamPlayer.tsx` | Reprodutor `<video>` + `<iframe>`, seleção de fonte, áudio, legenda `<track>` e fallback automático. |
| Páginas Frontend | `apps/frontend/src/app/stream/page.tsx` e `apps/frontend/src/app/stream/[id]/page.tsx` | Catálogo estilo streaming (`/stream`) e página de reprodução (`/stream/[id]`). |
| Testes Frontend | `apps/frontend/src/app/stream/__tests__/stream.test.tsx` | Testes do catálogo e filtros `/stream`. |

### Como Funciona o `StreamingProvider`

Definido em `apps/backend/src/modules/cinestream/contracts/streaming-provider.contract.ts`, todo adaptador precisa implementar:

- **`readonly id: string`** — identificador único em minúsculas (ex.: `'meu-provedor'`).
- **`readonly name: string`** — nome amigável exibido no seletor do player e no status de provedores.
- **`readonly kind: 'DIRECT_PLAYBACK' | 'OFFICIAL_LINK'`** — define se o provedor entrega mídia reproduzível diretamente no CineStream (`DIRECT_PLAYBACK`) ou apenas links externos de plataformas licenciadas (`OFFICIAL_LINK`).
- **`readonly priority: number`** — peso de ordenação (maior número = maior prioridade inicial no manager).
- **`isConfigured(): boolean`** — informa se o provedor tem credenciais/configuração válidas para entrar nas consultas ativas.
- **`getConfigStatus(): StreamingProviderHealth`** — retorna estado de saúde (`configured`, `formats`, `reason`) exposto em `GET /api/v1/cinestream/providers`.
- **`searchCatalog(query)`** — retorna os títulos disponíveis no provedor com flags `hasDirectPlayback`, `hasPtBrAudio`, `hasPtBrSubtitles` e `formats`.
- **`getPlaybackSources(query)`** — retorna `StreamingSource[]` para um `tmdbId`, `type` (`'MOVIE' | 'SERIES'`) e, em séries, `seasonNumber` e `episodeNumber`.
- **`getSeasonsAndEpisodes(query)`** — retorna `StreamingSeasonInfo[]` quando o provedor fornece metadados próprios de temporadas/episódios (pode retornar `[]` se o banco do CineMatch já suprir).

### Como Funciona o `ProviderManagerService`

1. Recebe os adaptadores iniciais via token `CINESTREAM_PROVIDERS` e aceita novos em tempo de execução via `registerProvider(provider)` (e remoção via `unregisterProvider(providerId)`).
2. Filtra apenas provedores em que `isConfigured()` retorna `true`.
3. Executa chamadas com `Promise.allSettled(...)`: se um provedor lançar exceção ou estiver fora do ar, o erro vai para `providerErrors[]` e os demais provedores continuam funcionando normalmente.
4. Valida todas as URLs com `isSafeMediaUrl` (aceita apenas `https://`, `http://` ou caminho relativo começando com `/`).
5. Separa estritamente os resultados:
   - Fontes de `provider.kind === 'OFFICIAL_LINK'` ou `source.kind === 'OFFICIAL_LINK'` sempre vão para `officialLinks[]`.
   - Fontes `DIRECT_PLAYBACK` com formato válido (`HLS`, `DASH`, `MP4`, `IFRAME`) vão para `directSources[]`.
6. Ordena `directSources[]` nesta ordem exata de desempate:
   1. `preferredProviderId` (quando informado na query `?providerId=...`).
   2. Fonte com áudio `pt-BR` confirmado (`sourceHasPtBrAudio`).
   3. Fonte com legenda `pt-BR` confirmada (`sourceHasPtBrSubtitles`).
   4. Player nativo (`MP4`, `HLS`, `DASH`) antes de `IFRAME`.
   5. Maior `provider.priority`.

---

## 2. Tutorial para Iniciantes — Criando um Novo Adaptador

Use um adaptador próprio quando precisar consultar uma API externa em tempo real, autenticar com chaves ou mapear episódios dinamicamente.

### Passo 1: Criar o arquivo do adaptador

Crie `apps/backend/src/modules/cinestream/adapters/<seu-provedor>.adapter.ts` usando `@Injectable()` e `implements StreamingProvider`.

### Passo 2: Implementar propriedades e verificação de ambiente (`isConfigured` / `getConfigStatus`)

- Leia `process.env.CINESTREAM_<PROVEDOR>_...` somente no backend.
- Se a chave/URL estiver ausente, faça `isConfigured()` retornar `false` e explique o motivo em `getConfigStatus().reason`. Isso evita falhas em cascata quando o ambiente não estiver configurado.

### Passo 3: Implementar `searchCatalog`, `getPlaybackSources` e `getSeasonsAndEpisodes`

- Em `searchCatalog`, devolva `items` com `tmdbId` e `type` corretos para que o `CinestreamService` consiga destacar selos de áudio/legenda PT-BR no catálogo `/stream`.
- Em `getPlaybackSources`, consulte sua API usando `query.tmdbId`, `query.type`, `query.seasonNumber` e `query.episodeNumber` com **timeout explícito** (ex.: `AbortSignal.timeout(8000)`).
- Em `getSeasonsAndEpisodes`, se `query.type !== 'SERIES'` retorne `[]`; para séries, devolva temporadas e episódios ordenados ou `[]` caso confie nos dados já sincronizados do TMDB no banco.

### Passo 4: Registrar e ativar no `CinestreamModule`

Em `apps/backend/src/modules/cinestream/cinestream.module.ts`, adicione a nova classe em `providers` e no `inject` + `useFactory` de `CINESTREAM_PROVIDERS`.

> Também é possível registrar dinamicamente em testes ou inicializações programáticas chamando `providerManager.registerProvider(new SeuAdapter())`.

### Passo 5: Configurar variáveis de ambiente

Adicione as variáveis no `.env` (local) e no painel da Vercel (produção). **Nunca** use prefixo `NEXT_PUBLIC_` para chaves de API ou URLs privadas.

### Passo 6: Declarar formatos (`HLS`, `DASH`, `MP4`, `IFRAME`)

Retorne cada opção como um objeto `StreamingSource` dentro do array de `getPlaybackSources`:

- `format: 'MP4'` — URL direta `.mp4` (máxima compatibilidade nos navegadores).
- `format: 'HLS'` — URL de manifesto `.m3u8`.
- `format: 'DASH'` — URL de manifesto `.mpd`.
- `format: 'IFRAME'` — URL de player embutível (`embed`); o `CineStreamPlayer` renderiza `<iframe>` quando `activeSource.format === 'IFRAME'`.

### Passo 7: Identificar áudio dublado e legendas em Português Brasileiro (`pt-BR`)

O contrato `isPtBrLanguage(code, label)` valida **estritamente** português brasileiro:
- Aceita código `pt-BR`, `pt_BR`, `por-BR`, `por_BR` (ou rótulo contendo `"Português (Brasil)"`, `"pt-br"`, `"dublado br"`, `"brasileir"`).
- **Não** aceita código genérico `pt` ou `pt-PT` como `pt-BR`.

Sempre normalize suas faixas assim:

```ts
audioTracks: [
  { code: 'pt-BR', label: 'Português (Brasil) · Dublado', isDubbed: true, isDefault: true },
  { code: 'en', label: 'Inglês (Original)', isDubbed: false, isDefault: false },
],
subtitleTracks: [
  {
    code: 'pt-BR',
    label: 'Português (Brasil)',
    format: 'vtt',
    url: 'https://cdn.sua-api.example/legendas/550-pt-br.vtt',
    isDefault: true,
  },
]
```

> **Importante:** no frontend, `CineStreamPlayer.tsx` reconhece `pt-br` / `pt_br` / `"brasil"` e só monta `<track>` HTML5 para legendas que possuam `url` (idealmente formato WebVTT `.vtt` com CORS habilitado).

### Passo 8: Como o Fallback Entre Fontes Funciona

1. **Fallback automático entre provedores:** se um adaptador der timeout ou HTTP 500, o `ProviderManagerService` captura o erro via `Promise.allSettled`, registra em `providerErrors` e entrega as fontes dos outros provedores normalmente.
2. **Fallback no player entre múltiplas fontes:** o adaptador pode retornar várias `StreamingSource` (ex.: `MP4` como primária e `IFRAME` ou outro servidor como reserva). Quando o evento `onError` dispara no `<video>` ou `<iframe>`, `CineStreamPlayer` chama `tryFallbackSource(...)` e avança automaticamente para `sources[activeSourceIndex + 1]`.

---

## 3. Exemplo Prático Completo (Adaptador Fictício de Testes)

Abaixo está um exemplo completo de adaptador fictício (`SandboxTestAdapter`), sem conteúdo protegido, implementando o contrato real do projeto.

### 3.1. Arquivo do adaptador

Caminho: `apps/backend/src/modules/cinestream/adapters/sandbox-test.adapter.ts`

```ts
import { Injectable, Logger } from '@nestjs/common';
import {
  sourceHasPtBrAudio,
  sourceHasPtBrSubtitles,
  type StreamingFormat,
  type StreamingMediaQuery,
  type StreamingProvider,
  type StreamingProviderHealth,
  type StreamingProviderSearchQuery,
  type StreamingProviderSearchResult,
  type StreamingSeasonInfo,
  type StreamingSource,
} from '../contracts/streaming-provider.contract';

interface SandboxEntry {
  tmdbId: number;
  type: 'MOVIE' | 'SERIES';
  title: string;
  year: number;
  seasonNumber?: number;
  episodeNumber?: number;
  episodeName?: string;
  sources: Array<{
    format: StreamingFormat;
    url: string;
    quality: string;
    label: string;
    audioTracks: StreamingSource['audioTracks'];
    subtitleTracks: StreamingSource['subtitleTracks'];
  }>;
}

const SANDBOX_CATALOG: SandboxEntry[] = [
  {
    tmdbId: 550,
    type: 'MOVIE',
    title: 'Clube da Luta (Teste Sandbox)',
    year: 1999,
    sources: [
      {
        format: 'MP4',
        url: 'https://media.sandbox.example/movies/550/video-1080p.mp4',
        quality: '1080p',
        label: 'Sandbox MP4 Dublado',
        audioTracks: [
          { code: 'pt-BR', label: 'Português (Brasil) · Dublado', isDubbed: true, isDefault: true },
          { code: 'en', label: 'Inglês (Original)', isDubbed: false },
        ],
        subtitleTracks: [
          {
            code: 'pt-BR',
            label: 'Português (Brasil)',
            format: 'vtt',
            url: 'https://media.sandbox.example/movies/550/subtitles-pt-br.vtt',
            isDefault: true,
          },
        ],
      },
      {
        format: 'HLS',
        url: 'https://media.sandbox.example/movies/550/master.m3u8',
        quality: '1080p',
        label: 'Sandbox HLS Fallback',
        audioTracks: [{ code: 'en', label: 'Inglês (Original)', isDubbed: false, isDefault: true }],
        subtitleTracks: [
          {
            code: 'pt-BR',
            label: 'Português (Brasil)',
            format: 'vtt',
            url: 'https://media.sandbox.example/movies/550/subtitles-pt-br.vtt',
            isDefault: true,
          },
        ],
      },
      {
        format: 'IFRAME',
        url: 'https://embed.sandbox.example/player/movie/550',
        quality: 'HD',
        label: 'Sandbox Embed Reserva',
        audioTracks: [{ code: 'en', label: 'Inglês (Original)', isDubbed: false, isDefault: true }],
        subtitleTracks: [
          {
            code: 'pt-BR',
            label: 'Português (Brasil)',
            format: 'embedded',
            isDefault: true,
          },
        ],
      },
    ],
  },
  {
    tmdbId: 1396,
    type: 'SERIES',
    title: 'Breaking Bad (Teste Sandbox)',
    year: 2008,
    seasonNumber: 1,
    episodeNumber: 1,
    episodeName: 'Piloto',
    sources: [
      {
        format: 'MP4',
        url: 'https://media.sandbox.example/series/1396/s01e01.mp4',
        quality: '1080p',
        label: 'Sandbox Episódio S01E01',
        audioTracks: [
          { code: 'pt-BR', label: 'Português (Brasil) · Dublado', isDubbed: true, isDefault: true },
        ],
        subtitleTracks: [
          {
            code: 'pt-BR',
            label: 'Português (Brasil)',
            format: 'vtt',
            url: 'https://media.sandbox.example/series/1396/s01e01-pt-br.vtt',
            isDefault: true,
          },
        ],
      },
    ],
  },
];

@Injectable()
export class SandboxTestAdapter implements StreamingProvider {
  readonly id = 'sandbox-test';
  readonly name = 'Provedor Sandbox (Testes)';
  readonly kind = 'DIRECT_PLAYBACK' as const;
  readonly priority = 80;

  private readonly logger = new Logger(SandboxTestAdapter.name);

  private isEnabled(): boolean {
    return process.env.CINESTREAM_SANDBOX_ENABLED === 'true';
  }

  isConfigured(): boolean {
    return this.isEnabled();
  }

  getConfigStatus(): StreamingProviderHealth {
    const enabled = this.isEnabled();
    return {
      id: this.id,
      name: this.name,
      kind: this.kind,
      priority: this.priority,
      configured: enabled,
      formats: ['MP4', 'HLS', 'IFRAME'],
      ...(enabled ? {} : { reason: 'Defina CINESTREAM_SANDBOX_ENABLED=true para ativar nos testes.' }),
    };
  }

  async searchCatalog(query: StreamingProviderSearchQuery): Promise<StreamingProviderSearchResult> {
    if (!this.isConfigured()) {
      return { providerId: this.id, items: [] };
    }

    const q = query.query?.trim().toLowerCase() ?? '';
    const filtered = SANDBOX_CATALOG.filter((item) => {
      if (query.type && item.type !== query.type) return false;
      if (q && !item.title.toLowerCase().includes(q)) return false;
      return true;
    }).slice(0, query.limit ?? 20);

    return {
      providerId: this.id,
      items: filtered.map((item) => {
        const sources = this.mapSources(item);
        return {
          tmdbId: item.tmdbId,
          type: item.type,
          title: item.title,
          year: item.year,
          providerId: this.id,
          providerName: this.name,
          hasDirectPlayback: true,
          hasPtBrAudio: sources.some((s) => sourceHasPtBrAudio(s)),
          hasPtBrSubtitles: sources.some((s) => sourceHasPtBrSubtitles(s)),
          formats: [...new Set(sources.map((s) => s.format))],
        };
      }),
    };
  }

  async getPlaybackSources(query: StreamingMediaQuery): Promise<StreamingSource[]> {
    if (!this.isConfigured()) return [];

    // Exemplo para APIs HTTP reais:
    // const res = await fetch(`${process.env.CINESTREAM_SANDBOX_API_URL}/sources?tmdb=${query.tmdbId}`, {
    //   headers: { Authorization: `Bearer ${process.env.CINESTREAM_SANDBOX_API_KEY}` },
    //   signal: AbortSignal.timeout(8000),
    // });
    this.logger.debug(`Consultando fontes sandbox para TMDB=${query.tmdbId} (${query.type})`);

    const matches = SANDBOX_CATALOG.filter((item) => {
      if (item.tmdbId !== query.tmdbId || item.type !== query.type) return false;
      if (query.type === 'SERIES') {
        if (typeof query.seasonNumber === 'number' && item.seasonNumber !== query.seasonNumber) {
          return false;
        }
        if (typeof query.episodeNumber === 'number' && item.episodeNumber !== query.episodeNumber) {
          return false;
        }
      }
      return true;
    });

    return matches.flatMap((entry) => this.mapSources(entry));
  }

  async getSeasonsAndEpisodes(query: StreamingMediaQuery): Promise<StreamingSeasonInfo[]> {
    if (!this.isConfigured() || query.type !== 'SERIES') return [];

    const episodes = SANDBOX_CATALOG.filter(
      (item) =>
        item.tmdbId === query.tmdbId &&
        item.type === 'SERIES' &&
        typeof item.seasonNumber === 'number' &&
        typeof item.episodeNumber === 'number',
    );

    const seasonsMap = new Map<number, StreamingSeasonInfo>();
    for (const ep of episodes) {
      const sNum = ep.seasonNumber!;
      const season = seasonsMap.get(sNum) ?? {
        seasonNumber: sNum,
        name: `Temporada ${sNum}`,
        airDate: null,
        episodeCount: 0,
        posterPath: null,
        episodes: [],
      };
      season.episodes.push({
        episodeNumber: ep.episodeNumber!,
        name: ep.episodeName ?? `Episódio ${ep.episodeNumber}`,
        overview: null,
        airDate: null,
        runtimeMinutes: null,
        stillPath: null,
        tmdbRating: null,
      });
      season.episodeCount = season.episodes.length;
      seasonsMap.set(sNum, season);
    }

    return [...seasonsMap.values()];
  }

  private mapSources(entry: SandboxEntry): StreamingSource[] {
    return entry.sources.map((src) => ({
      providerId: this.id,
      providerName: this.name,
      kind: 'DIRECT_PLAYBACK',
      format: src.format,
      url: src.url,
      quality: src.quality,
      label: src.label,
      audioTracks: src.audioTracks,
      subtitleTracks: src.subtitleTracks,
    }));
  }
}
```

### 3.2. Registro no `CinestreamModule`

Em `apps/backend/src/modules/cinestream/cinestream.module.ts`:

```ts
import { SandboxTestAdapter } from './adapters/sandbox-test.adapter';
// ...
@Module({
  imports: [CatalogModule],
  controllers: [CinestreamController],
  providers: [
    ConfiguredMediaAdapter,
    OfficialAvailabilityAdapter,
    SandboxTestAdapter, // <-- adicione aqui
    {
      provide: CINESTREAM_PROVIDERS,
      inject: [ConfiguredMediaAdapter, OfficialAvailabilityAdapter, SandboxTestAdapter],
      useFactory: (
        configuredMedia: ConfiguredMediaAdapter,
        officialAvailability: OfficialAvailabilityAdapter,
        sandboxTest: SandboxTestAdapter,
      ) => [configuredMedia, officialAvailability, sandboxTest],
    },
    ProviderManagerService,
    CinestreamService,
  ],
  exports: [ProviderManagerService, CinestreamService],
})
export class CinestreamModule {}
```

### 3.3. Teste unitário Jest de validação

Exemplo para testar esse adaptador isoladamente com o `ProviderManagerService`:

```ts
import { ProviderManagerService } from './provider-manager.service';
import { SandboxTestAdapter } from './adapters/sandbox-test.adapter';

describe('SandboxTestAdapter', () => {
  const prev = process.env.CINESTREAM_SANDBOX_ENABLED;

  afterEach(() => {
    if (prev === undefined) delete process.env.CINESTREAM_SANDBOX_ENABLED;
    else process.env.CINESTREAM_SANDBOX_ENABLED = prev;
  });

  it('retorna fontes ordenadas com áudio/legenda PT-BR e fallback quando habilitado', async () => {
    process.env.CINESTREAM_SANDBOX_ENABLED = 'true';
    const manager = new ProviderManagerService([new SandboxTestAdapter()]);

    const result = await manager.getAggregatedSources({
      tmdbId: 550,
      type: 'MOVIE',
      country: 'BR',
    });

    expect(result.hasDirectPlayback).toBe(true);
    expect(result.hasPtBrAudio).toBe(true);
    expect(result.hasPtBrSubtitles).toBe(true);
    expect(result.directSources.map((s) => s.format)).toEqual(['MP4', 'HLS', 'IFRAME']);
  });
});
```

---

## 4. Configuração Sem Precisar Criar Adaptadores (Manifesto JSON)

**Sim — já está pronto para uso.** O `ConfiguredMediaAdapter` (`apps/backend/src/modules/cinestream/adapters/configured-media.adapter.ts`) lê automaticamente as variáveis:
- `CINESTREAM_MEDIA_MANIFEST_JSON` (JSON inline; prioridade maior se ambas estiverem preenchidas)
- `CINESTREAM_MEDIA_MANIFEST_PATH` (caminho absoluto ou relativo à raiz do workspace/processo para um arquivo `.json`)

> **Atenção ao catálogo:** para o título aparecer em `/stream` e responder em `/stream/[id]`, o `tmdbId` + `type` informado no manifesto precisa existir na tabela `Content` do banco de dados do CineMatch (o que acontece automaticamente para qualquer título popular/tendência ou já aberto na busca/detalhes do app).

### Estrutura Completa das Propriedades (Validada pelo Schema Zod)

Cada item do array JSON raiz (`manifestSchema`) aceita:

| Propriedade | Tipo / Obrigatório | Descrição |
| :--- | :--- | :--- |
| `tmdbId` | `number` (obrig.) | ID inteiro positivo do título no TMDB. |
| `type` | `'MOVIE' \| 'SERIES'` (obrig.) | Tipo de conteúdo (`MOVIE` ou `SERIES`). |
| `title` | `string` (obrig.) | Título de exibição usado na busca interna do adaptador. |
| `year` | `number` (opcional) | Ano de lançamento. |
| `seasonNumber` | `number >= 0` (opcional) | Obrigatório para episódios de séries (`SERIES`). |
| `episodeNumber` | `number >= 1` (opcional) | Obrigatório para episódios de séries (`SERIES`). |
| `episodeName` | `string` (opcional) | Nome do episódio exibido na lista de temporadas. |
| `sources` | `array` (obrig., mín. 1) | Lista de fontes de reprodução para este filme ou episódio. |

Cada objeto dentro de `sources[]` aceita:

| Propriedade | Tipo / Obrigatório | Descrição |
| :--- | :--- | :--- |
| `format` | `'HLS' \| 'DASH' \| 'MP4' \| 'IFRAME'` (obrig.) | Formato da fonte. |
| `url` | `string` (obrig.) | URL `https://`, `http://` ou relativa (`/...`). |
| `quality` | `string` (opcional) | Ex.: `'1080p'`, `'4K'`, `'720p'`. |
| `label` | `string` (opcional) | Rótulo auxiliar da fonte. |
| `audioTracks` | `array` (padrão `[]`) | `{ code, label, isDubbed, isDefault? }`. |
| `subtitleTracks` | `array` (padrão `[]`) | `{ code, label, format: 'vtt' \| 'srt' \| 'embedded', url?, isDefault? }`. |

### Exemplo JSON Completo (Filme + Série + Múltiplas Fontes / Fallback)

```json
[
  {
    "tmdbId": 550,
    "type": "MOVIE",
    "title": "Clube da Luta",
    "year": 1999,
    "sources": [
      {
        "format": "MP4",
        "url": "https://cdn.exemplo.com/filmes/550/principal-1080p.mp4",
        "quality": "1080p",
        "label": "Servidor Principal (Dublado)",
        "audioTracks": [
          { "code": "pt-BR", "label": "Português (Brasil) · Dublado", "isDubbed": true, "isDefault": true },
          { "code": "en", "label": "Inglês (Original)", "isDubbed": false }
        ],
        "subtitleTracks": [
          {
            "code": "pt-BR",
            "label": "Português (Brasil)",
            "format": "vtt",
            "url": "https://cdn.exemplo.com/legendas/550-pt-br.vtt",
            "isDefault": true
          }
        ]
      },
      {
        "format": "IFRAME",
        "url": "https://embed.exemplo.com/movie/550",
        "quality": "720p",
        "label": "Player Alternativo (Fallback)",
        "audioTracks": [
          { "code": "en", "label": "Inglês (Original)", "isDubbed": false, "isDefault": true }
        ],
        "subtitleTracks": [
          { "code": "pt-BR", "label": "Português (Brasil)", "format": "embedded", "isDefault": true }
        ]
      }
    ]
  },
  {
    "tmdbId": 1396,
    "type": "SERIES",
    "title": "Breaking Bad",
    "year": 2008,
    "seasonNumber": 1,
    "episodeNumber": 1,
    "episodeName": "Piloto",
    "sources": [
      {
        "format": "MP4",
        "url": "https://cdn.exemplo.com/series/1396/t01e01.mp4",
        "quality": "1080p",
        "audioTracks": [
          { "code": "pt-BR", "label": "Português (Brasil) · Dublado", "isDubbed": true, "isDefault": true }
        ],
        "subtitleTracks": [
          {
            "code": "pt-BR",
            "label": "Português (Brasil)",
            "format": "vtt",
            "url": "https://cdn.exemplo.com/legendas/1396-t01e01-pt-br.vtt",
            "isDefault": true
          }
        ]
      }
    ]
  }
]
```

### Exemplos Compatíveis com Windows PowerShell (5.1 e 7+)

#### Opção A: Via arquivo local (`CINESTREAM_MEDIA_MANIFEST_PATH`) — recomendada em dev local

```powershell
# 1. Criar a pasta e salvar o manifesto em UTF-8 na raiz do monorepo
New-Item -ItemType Directory -Force -Path .local | Out-Null

@'
[
  {
    "tmdbId": 550,
    "type": "MOVIE",
    "title": "Clube da Luta",
    "year": 1999,
    "sources": [
      {
        "format": "MP4",
        "url": "https://cdn.exemplo.com/filmes/550/1080p.mp4",
        "quality": "1080p",
        "audioTracks": [
          { "code": "pt-BR", "label": "Português (Brasil) · Dublado", "isDubbed": true, "isDefault": true }
        ],
        "subtitleTracks": [
          { "code": "pt-BR", "label": "Português (Brasil)", "format": "vtt", "url": "https://cdn.exemplo.com/legendas/550-pt-br.vtt", "isDefault": true }
        ]
      }
    ]
  }
]
'@ | Set-Content -LiteralPath .local/cinestream-manifest.json -Encoding UTF8

# 2. Definir na sessão atual do PowerShell e rodar o backend
$env:CINESTREAM_MEDIA_MANIFEST_PATH = '.local/cinestream-manifest.json'
npm run dev:backend
```

No arquivo `.env` da raiz:

```env
CINESTREAM_MEDIA_MANIFEST_PATH=.local/cinestream-manifest.json
```

#### Opção B: Via JSON inline (`CINESTREAM_MEDIA_MANIFEST_JSON`) — recomendada na Vercel / serverless

```powershell
# Gerar a string JSON em uma única linha sem quebrar aspas no PowerShell
$manifestObj = @(
  @{
    tmdbId = 550
    type = 'MOVIE'
    title = 'Clube da Luta'
    year = 1999
    sources = @(
      @{
        format = 'MP4'
        url = 'https://cdn.exemplo.com/filmes/550/1080p.mp4'
        quality = '1080p'
        audioTracks = @(
          @{ code = 'pt-BR'; label = 'Português (Brasil) · Dublado'; isDubbed = $true; isDefault = $true }
        )
        subtitleTracks = @(
          @{ code = 'pt-BR'; label = 'Português (Brasil)'; format = 'vtt'; url = 'https://cdn.exemplo.com/legendas/550-pt-br.vtt'; isDefault = $true }
        )
      }
    )
  }
)

$env:CINESTREAM_MEDIA_MANIFEST_JSON = ($manifestObj | ConvertTo-Json -Depth 10 -Compress)
npm run dev:backend
```

> **Dica para `.env` na Vercel:** cole diretamente o JSON minificado em uma linha dentro da variável `CINESTREAM_MEDIA_MANIFEST_JSON` nas configurações do projeto (Environment Variables), evitando depender de arquivos locais no build serverless.

---

## 5. Variáveis de Ambiente

| Variável | Uso | Onde configurar |
| :--- | :--- | :--- |
| `CINESTREAM_MEDIA_MANIFEST_JSON` | Array JSON inline com fontes diretas para o `ConfiguredMediaAdapter`. | Backend `.env` / Vercel |
| `CINESTREAM_MEDIA_MANIFEST_PATH` | Caminho para arquivo `.json` do manifesto (usado apenas se `CINESTREAM_MEDIA_MANIFEST_JSON` estiver vazio). | Backend `.env` local |
| `WATCHMODE_API_KEY` | Alimenta disponibilidade oficial no banco usada pelo `OfficialAvailabilityAdapter`. | Backend `.env` / Vercel |
| `TMDB_API_KEY` | Sincronização de títulos, temporadas e episódios exibidos no CineStream. | Backend `.env` / Vercel |
| `CINESTREAM_<PROVEDOR>_*` | Padrão recomendado para novos adaptadores (ex.: `CINESTREAM_PARCEIRO_API_URL`, `CINESTREAM_PARCEIRO_API_KEY`). | Backend `.env` / Vercel |

**Regra de segurança:** variáveis de APIs externas e manifestos privados **nunca** devem começar com `NEXT_PUBLIC_`. Apenas o backend consome provedores e entrega as URLs finais autorizadas ao frontend.

---

## 6. Comandos para Executar e Testar (Windows PowerShell)

```powershell
# 1. Subir apenas o backend e testar endpoints ao vivo
npm run dev:backend

# Em outro terminal PowerShell: listar provedores ativos e status de configuração
Invoke-RestMethod http://localhost:3001/api/v1/cinestream/providers | ConvertTo-Json -Depth 5

# Consultar catálogo do CineStream filtrado por legendas PT-BR
Invoke-RestMethod "http://localhost:3001/api/v1/cinestream/catalog?onlyPtBrSubtitles=true&limit=10" | ConvertTo-Json -Depth 5

# Consultar fontes de um título específico (ex.: contentId=1)
Invoke-RestMethod "http://localhost:3001/api/v1/cinestream/titles/1?requirePtBrSubtitles=true" | ConvertTo-Json -Depth 6

# 2. Rodar testes unitários do módulo CineStream no backend (Jest)
cd apps/backend; npx jest src/modules/cinestream/cinestream.spec.ts

# 3. Rodar testes do catálogo CineStream no frontend (Vitest)
cd apps/frontend; npx vitest run src/app/stream/__tests__/stream.test.tsx --maxWorkers=4 --testTimeout=15000

# 4. Validar compilação completa de produção do monorepo
npm run build
```

---

## 7. Limitações Atuais Verificadas no Código e Solução de Problemas

Esta seção lista com transparência as limitações encontradas diretamente no código atual do CineStream:

### Limitações Técnicas Conhecidas

1. **Registro manual no módulo NestJS:** `CinestreamModule` não faz varredura automática de pastas. Todo novo adaptador criado em `adapters/` precisa ser adicionado manualmente aos `providers` e à factory `CINESTREAM_PROVIDERS` em `cinestream.module.ts`.
2. **Credenciais, OAuth e rate limit por conta própria:** não há cofre/gerenciador central para tokens OAuth, renovação automática ou *rate limiter* específico para provedores de streaming. Cada adaptador novo deve gerenciar seus próprios `headers`, renovação de token, `AbortSignal.timeout` e cache em memória/Redis.
3. **Normalização compartilhada de idioma (`@cinematch/shared`):** tanto o backend quanto o `CineStreamPlayer` usam `normalizeStreamingLanguageCode` e `isPtBrLanguage` (`pt-br`, `pt_br`, `por-BR`, `por_br` -> `pt-BR`). Ainda assim, códigos genéricos `pt` ou `pt-PT` sem indicação de Brasil não são promovidos a `pt-BR`. **Boa prática:** sempre retorne `code: "pt-BR"` e `label: "Português (Brasil)"`.
4. **Requisitos de navegador e CORS para HLS (`hls.js`) e DASH (`dashjs`):**
   - `HLS`: utiliza `hls.js` em navegadores com MSE e faz fallback automático para HLS nativo (`canPlayType('application/vnd.apple.mpegurl')`) quando suportado (ex.: Safari/iOS). Os segmentos/manifesto `.m3u8` precisam liberar cabeçalhos CORS para `hls.js` funcionar.
   - `DASH`: utiliza `dashjs` e depende de **Media Source Extensions (MSE)** no navegador + cabeçalhos CORS no servidor do `.mpd`/segmentos. Navegadores/ambientes sem MSE acionam o fallback automático para a próxima fonte.
   - Conteúdo protegido por **DRM (Widevine/FairPlay/PlayReady)** não é configurado automaticamente pelo player atual.
5. **Limitações de `IFRAME`:** quando `format === 'IFRAME'`, áudio, legendas e bloqueios por `X-Frame-Options`/`CSP frame-ancestors` dependem exclusivamente do player externo incorporado. O CineStream **não** registra progresso nem conclusão automaticamente em embeds — o usuário precisa clicar manualmente em **"Marcar como concluído"**.
6. **Legendas externas WebVTT (`.vtt`) e conversão SRT (`.srt`) dependem de CORS:** o `<video>` usa `crossOrigin="anonymous"`. Legendas `.vtt` são carregadas direto em `<track>`; legendas `.srt` com `url` são baixadas via `fetch` no navegador e convertidas para WebVTT em memória (`Blob`). Caso o servidor externo bloqueie CORS, o vídeo continua rodando e um aviso não-fatal é exibido. Legendas `'embedded'` sem `url` permanecem apenas indicativas.
7. **Seletor de áudio:** para `HLS` (`hls.js`), `DASH` (`dashjs`) e `<video>.audioTracks` nativo (quando exposto pelo navegador), o seletor alterna as **faixas internas** do próprio stream. Em arquivos `MP4` de faixa única, o seletor exibe a faixa fixa declarada e permite alternar diretamente para outras **fontes alternativas** cadastradas em `sources[]` com áudio distinto (ex.: fonte Dublado vs fonte Original).
8. **Séries e mesclagem de temporadas:** em `ConfiguredMediaAdapter`, entradas `SERIES` sem `seasonNumber` e `episodeNumber` não aparecem em `getSeasonsAndEpisodes`. Além disso, `ProviderManagerService.getSeasonsAndEpisodes` só substitui uma temporada entre provedores se a anterior tiver `episodes.length === 0` (não faz fusão parcial episódio a episódio entre dois provedores diferentes).
9. **Cache estático do manifesto em arquivo e deploy Vercel:** `ConfiguredMediaAdapter` armazena o JSON em memória usando `cacheKey = "${inlineJson}::${filePath}"`. Se você editar o arquivo apontado por `CINESTREAM_MEDIA_MANIFEST_PATH` sem reiniciar o processo Node, as mudanças não serão recarregadas. Na Vercel/serverless, arquivos locais fora de `includeFiles` não existem em runtime — use `CINESTREAM_MEDIA_MANIFEST_JSON`.
10. **Cache HTTP e URLs assinadas de curta duração:** `CinestreamController` envia `Cache-Control: public, s-maxage=120, stale-while-revalidate=300` para visitantes não autenticados. Evite retornar URLs com expiração menor que 5 minutos sem tratar sessão/autenticação. Já `isSafeMediaUrl` aceita `http://`, `https://` e `/...`, mas em produção HTTPS os navegadores bloqueiam *mixed content* se a mídia usar `http://`.

### Solução de Problemas Comuns

| Sintoma | Causa provável | Como resolver |
| :--- | :--- | :--- |
| Provedor não aparece ativo em `/cinestream/providers` | `isConfigured()` retornou `false` ou JSON inválido no Zod | Verifique os logs `[ConfiguredMediaAdapter] Manifesto CineStream inválido...` e valide o JSON e tipos (`tmdbId` numérico, `sources` com mínimo 1 item). |
| Título está no manifesto, mas não aparece em `/stream` | `tmdbId` + `type` ainda não foi sincronizado na tabela `Content` do Postgres | Abra/busque o título no CineMatch para sincronizá-lo do TMDB antes de listá-lo no `/stream`. |
| Vídeo `.m3u8` / `.mpd` falha e cai no fallback | Servidor da mídia sem CORS, manifesto inválido ou navegador sem MSE (para DASH) | Habilite `Access-Control-Allow-Origin` no servidor da mídia e mantenha uma fonte `MP4` ou `IFRAME` de fallback em `sources[]`. |
| Legenda `.vtt` ou `.srt` não aparece ou exibe aviso | Falta de CORS no CDN da legenda ou erro HTTP ao baixar `.srt` | Garanta `Access-Control-Allow-Origin` no servidor das legendas e informe a `url` completa em `subtitleTracks`. |
| Alterações no arquivo `.json` não aparecem | `ConfiguredMediaAdapter` mantém o último conteúdo lido em `cachedItems` | Reinicie `npm run dev:backend` após editar o arquivo `.json`. |
| Fonte não recebe selo PT-BR | Uso de `code: "pt"` ou `"pt-PT"` sem menção a Brasil | Altere para `code: "pt-BR"` e `label: "Português (Brasil)"`. |

---

## 8. Checklist para Validar um Novo Provedor

- [ ] **Contrato completo:** implementa `id`, `name`, `kind`, `priority`, `isConfigured`, `getConfigStatus`, `searchCatalog`, `getPlaybackSources`, `getSeasonsAndEpisodes`.
- [ ] **Separação de tipo:** usa `DIRECT_PLAYBACK` apenas para streams/embeds diretos e `OFFICIAL_LINK` para links oficiais externos.
- [ ] **Idioma PT-BR exato:** usa `code: "pt-BR"` e `isDubbed` correto em áudio e legenda (nunca marca `pt`/`pt-PT` ou áudio original como dublado).
- [ ] **Legendas WebVTT:** informa `format: "vtt"` + `url` HTTPS com CORS válido para fontes `MP4`/`HLS`/`DASH`.
- [ ] **Fallback configurado:** fornece fonte reserva (ex.: `MP4` / `IFRAME`) quando a fonte primária puder falhar em certos navegadores.
- [ ] **Resiliência de rede:** chamadas HTTP externas usam timeout (`AbortSignal.timeout`) e nunca derrubam o `ProviderManagerService`.
- [ ] **Segurança de segredos:** chaves e URLs privadas ficam apenas em variáveis de ambiente do backend (sem `NEXT_PUBLIC_`).
- [ ] **Registro no módulo:** registrado no `CinestreamModule` (ou `registerProvider` em testes) e visível em `GET /api/v1/cinestream/providers`.
- [ ] **Testes passando:** `npx jest src/modules/cinestream/cinestream.spec.ts` e `npm run build` executam com código de saída `0`.
