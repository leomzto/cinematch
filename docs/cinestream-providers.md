# CineStream — Guia de Extensibilidade e Novos Adaptadores

O **CineStream** (`apps/backend/src/modules/cinestream/`) é um módulo independente do núcleo do CineMatch. Provedores externos são acoplados exclusivamente via o contrato `StreamingProvider` e gerenciados dinamicamente pelo `ProviderManagerService`, sem modificar o player, o catálogo, o frontend ou o schema Prisma.

---

## 1. Princípios Obrigatórios

1. **Separação estrita entre reprodução direta e links oficiais:**
   - `kind: 'DIRECT_PLAYBACK'` — fontes de mídia/embed efetivamente reproduzíveis (`HLS`, `DASH`, `MP4`, `IFRAME`).
   - `kind: 'OFFICIAL_LINK'` — disponibilidade em plataformas oficiais (Watchmode/TMDB). **Nunca** é promovida pelo `ProviderManagerService` para reprodução direta.
2. **Transparência de idiomas (`pt-BR`):**
   - Só marque `pt-BR` quando confirmado nos metadados/faixas reais do provedor (`isPtBrLanguage`).
   - Diferencie `audioTracks` (com `isDubbed`) de `subtitleTracks` (`format: 'vtt' | 'srt' | 'embedded'`).
3. **Isolamento de credenciais e falhas:**
   - Chaves de API ficam somente no backend (`process.env` / `ConfigService`).
   - Falhas individuais em um adaptador não derrubam os demais (`Promise.allSettled` + `providerErrors`).

---

## 2. Contrato `StreamingProvider`

Localização: [`apps/backend/src/modules/cinestream/contracts/streaming-provider.contract.ts`](../apps/backend/src/modules/cinestream/contracts/streaming-provider.contract.ts)

```ts
export interface StreamingProvider {
  readonly id: string;
  readonly name: string;
  readonly kind: 'DIRECT_PLAYBACK' | 'OFFICIAL_LINK';
  readonly priority: number;

  isConfigured(): boolean;
  getConfigStatus(): StreamingProviderHealth;

  searchCatalog(query: StreamingProviderSearchQuery): Promise<StreamingProviderSearchResult>;
  getPlaybackSources(query: StreamingMediaQuery): Promise<StreamingSource[]>;
  getSeasonsAndEpisodes(query: StreamingMediaQuery): Promise<StreamingSeasonInfo[]>;
}
```

---

## 3. Como Criar um Novo Adaptador Isolado

Crie um arquivo em `apps/backend/src/modules/cinestream/adapters/<meu-provedor>.adapter.ts`:

```ts
import { Injectable } from '@nestjs/common';
import type {
  StreamingMediaQuery,
  StreamingProvider,
  StreamingProviderHealth,
  StreamingProviderSearchQuery,
  StreamingProviderSearchResult,
  StreamingSeasonInfo,
  StreamingSource,
} from '../contracts/streaming-provider.contract';

@Injectable()
export class CustomPartnerAdapter implements StreamingProvider {
  readonly id = 'custom-partner';
  readonly name = 'Parceiro Licenciado';
  readonly kind = 'DIRECT_PLAYBACK' as const;
  readonly priority = 80;

  private get apiKey(): string | undefined {
    return process.env.CUSTOM_PARTNER_API_KEY?.trim();
  }

  isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  getConfigStatus(): StreamingProviderHealth {
    return {
      id: this.id,
      name: this.name,
      kind: this.kind,
      priority: this.priority,
      configured: this.isConfigured(),
      formats: ['HLS', 'MP4'],
      ...(this.isConfigured()
        ? {}
        : { reason: 'Defina CUSTOM_PARTNER_API_KEY no backend.' }),
    };
  }

  async searchCatalog(query: StreamingProviderSearchQuery): Promise<StreamingProviderSearchResult> {
    if (!this.isConfigured()) {
      return { providerId: this.id, items: [] };
    }
    // Consultar catálogo autorizado usando query.query / query.type
    return { providerId: this.id, items: [] };
  }

  async getPlaybackSources(query: StreamingMediaQuery): Promise<StreamingSource[]> {
    if (!this.isConfigured()) return [];
    // Retornar fontes reais com audioTracks e subtitleTracks explícitas
    return [
      {
        providerId: this.id,
        providerName: this.name,
        kind: 'DIRECT_PLAYBACK',
        format: 'HLS',
        url: `https://cdn.parceiro.exemplo/streams/${query.tmdbId}/master.m3u8`,
        quality: '1080p',
        audioTracks: [
          { code: 'en', label: 'Inglês (Original)', isDubbed: false, isDefault: true },
        ],
        subtitleTracks: [
          {
            code: 'pt-BR',
            label: 'Português (Brasil)',
            format: 'vtt',
            url: `https://cdn.parceiro.exemplo/subs/${query.tmdbId}/pt-br.vtt`,
            isDefault: true,
          },
        ],
      },
    ];
  }

  async getSeasonsAndEpisodes(query: StreamingMediaQuery): Promise<StreamingSeasonInfo[]> {
    if (query.type !== 'SERIES' || !this.isConfigured()) return [];
    return [];
  }
}
```

---

## 4. Como Registrar (Sem Alterar Núcleo nem Adaptadores Existentes)

### Opção A — Registro dinâmico em runtime (`ProviderManagerService.registerProvider`)
Qualquer módulo NestJS pode injetar `ProviderManagerService` (exportado pelo `CinestreamModule`) e registrar seu adaptador no `onModuleInit()`:

```ts
@Module({
  imports: [CinestreamModule],
  providers: [CustomPartnerAdapter],
})
export class CustomPartnerModule implements OnModuleInit {
  constructor(
    private readonly providerManager: ProviderManagerService,
    private readonly adapter: CustomPartnerAdapter,
  ) {}

  onModuleInit() {
    this.providerManager.registerProvider(this.adapter);
  }
}
```

### Opção B — Manifesto de mídia autorizada (`ConfiguredMediaAdapter`)
Para fontes diretas (HLS, DASH, MP4, IFRAME) sem código novo, configure `CINESTREAM_MEDIA_MANIFEST_JSON` ou `CINESTREAM_MEDIA_MANIFEST_PATH` apontando para um array JSON no formato:

```json
[
  {
    "tmdbId": 550,
    "type": "MOVIE",
    "title": "Filme Autorizado",
    "sources": [
      {
        "format": "MP4",
        "url": "https://cdn.exemplo.com/filme.mp4",
        "quality": "1080p",
        "audioTracks": [
          { "code": "pt-BR", "label": "Português (Brasil)", "isDubbed": true, "isDefault": true }
        ],
        "subtitleTracks": [
          { "code": "pt-BR", "label": "Português (Brasil)", "format": "vtt", "url": "https://cdn.exemplo.com/pt-br.vtt", "isDefault": true }
        ]
      }
    ]
  }
]
```

---

## 5. Como Testar um Novo Adaptador

1. Instancie `new ProviderManagerService([new OfficialAvailabilityAdapter(prisma)])` (ou vazio).
2. Chame `manager.registerProvider(new CustomPartnerAdapter())`.
3. Teste `getAggregatedSources({ tmdbId, type })` garantindo:
   - `directSources` traz as fontes esperadas;
   - `hasPtBrSubtitles` e `hasPtBrAudio` refletem exatamente as faixas retornadas;
   - erros lançados pelo adaptador aparecem em `providerErrors` sem quebrar outros provedores.
