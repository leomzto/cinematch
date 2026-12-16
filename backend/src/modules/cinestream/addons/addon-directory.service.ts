import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { AddonCacheService } from './addon-cache.service';
import type { DirectoryAddonsQueryDto, DirectoryInstallDto } from './addon-directory.dto';
import { AddonManagerService, type CineStreamAddonViewDto } from './addon-manager.service';
import { AddonSecurityService } from './addon-security.service';

const DIRECTORY_API_BASE = 'https://stremio-addons.net/api/v0';
const DIRECTORY_ATTRIBUTION_URL = 'https://stremio-addons.net';
const CACHE_NAMESPACE_CATEGORIES = 'dir-categories';
const CACHE_NAMESPACE_RISING = 'dir-rising';
const CACHE_NAMESPACE_LIST = 'dir-list';
const CACHE_NAMESPACE_DETAIL = 'dir-detail';

const CATEGORIES_TTL_MS = 30 * 60_000;
const RISING_TTL_MS = 10 * 60_000;
const LIST_TTL_MS = 5 * 60_000;
const DETAIL_TTL_MS = 10 * 60_000;

const ALLOWED_STORE_CATEGORY_SLUGS = new Set(['movies', 'subtitles', 'tv+shows']);
const ALLOWED_STORE_CATEGORY_LIST = ['movies', 'subtitles', 'tv+shows'];
const CATALOG_STORE_CATEGORY_SLUGS = new Set([
  'movies',
  'subtitles',
  'tv+shows',
  'metadata',
  'anime',
  'asian+drama',
  'bollywood',
  'misc',
]);
const CATALOG_STORE_CATEGORY_LIST = ['movies', 'subtitles', 'tv+shows', 'metadata', 'anime'];

export interface DirectoryCategoryDto {
  name: string;
  slug: string;
}

export interface DirectoryAddonSummaryDto {
  uuid: string;
  slug: string;
  manifestId: string;
  name: string;
  version: string;
  description: string | null;
  logoUrl: string | null;
  directoryUrl: string | null;
  manifestUrl: string | null;
  configureUrl: string | null;
  stars: number;
  recentStars?: number;
  nsfw: boolean;
  categories: DirectoryCategoryDto[];
  types: string[];
  resources: string[];
  hasCatalogs: boolean;
  requiresConfiguration: boolean;
  isP2pOnly: boolean;
  compatible: boolean;
  compatibilityNote: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface DirectoryAddonDetailDto extends DirectoryAddonSummaryDto {
  documentation: string | null;
  idPrefixes: string[];
  catalogsCount: number;
}

export interface DirectoryPaginationDto {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
  nextCursor: string | null;
}

interface RawDirectoryAddon {
  uuid?: unknown;
  slug?: unknown;
  url?: unknown;
  manifestUrl?: unknown;
  configureUrl?: unknown;
  stars?: unknown;
  recentStars?: unknown;
  nsfw?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
  documentation?: unknown;
  categories?: unknown;
  manifest?: {
    id?: unknown;
    name?: unknown;
    version?: unknown;
    description?: unknown;
    logo?: unknown;
    types?: unknown;
    resources?: unknown;
    catalogs?: unknown;
    idPrefixes?: unknown;
    behaviorHints?: {
      p2p?: unknown;
      adult?: unknown;
      configurable?: unknown;
      configurationRequired?: unknown;
    };
  };
}

function sanitizeText(raw: unknown, maxLength = 8000): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!cleaned) return null;
  return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength - 3)}...` : cleaned;
}

function sanitizeHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

@Injectable()
export class AddonDirectoryService {
  private readonly logger = new Logger(AddonDirectoryService.name);

  constructor(
    private readonly security: AddonSecurityService,
    private readonly cache: AddonCacheService,
    private readonly addonManager: AddonManagerService,
  ) {}

  private async fetchDirectoryJson<T>(url: string): Promise<T> {
    try {
      return await this.security.fetchJsonSafely<T>(url);
    } catch (err) {
      if (err instanceof BadRequestException) {
        if (/HTTP 404\b/.test(err.message)) {
          throw new NotFoundException('Add-on não encontrado no diretório externo.');
        }
        if (/HTTP 429\b/.test(err.message)) {
          throw new HttpException(
            'O diretório externo limitou temporariamente as consultas. Tente novamente em instantes.',
            HttpStatus.TOO_MANY_REQUESTS,
          );
        }
      }
      const reason = err instanceof Error ? err.message : 'erro desconhecido';
      this.logger.warn(`Falha ao consultar diretório stremio-addons.net: ${reason}`);
      throw new ServiceUnavailableException(
        'O diretório externo de add-ons está temporariamente indisponível. Você ainda pode adicionar add-ons por URL.',
      );
    }
  }

  private normalizeCategories(raw: unknown): DirectoryCategoryDto[] {
    if (!Array.isArray(raw)) return [];
    const results: DirectoryCategoryDto[] = [];
    for (const entry of raw) {
      if (!entry || typeof entry !== 'object') continue;
      const obj = entry as { name?: unknown; slug?: unknown };
      const name = sanitizeText(obj.name, 60);
      const slug = typeof obj.slug === 'string' ? obj.slug.trim() : '';
      if (name && slug) {
        results.push({ name, slug });
      }
    }
    return results;
  }

  private normalizeAddon(raw: RawDirectoryAddon): DirectoryAddonDetailDto | null {
    if (!raw || typeof raw !== 'object') return null;
    const uuid = typeof raw.uuid === 'string' ? raw.uuid.trim() : '';
    const slug = typeof raw.slug === 'string' ? raw.slug.trim() : uuid;
    if (!uuid || !slug) return null;

    const manifest = raw.manifest && typeof raw.manifest === 'object' ? raw.manifest : {};
    const manifestId =
      typeof manifest.id === 'string' && manifest.id.trim() ? manifest.id.trim() : slug;
    const name = sanitizeText(manifest.name, 120) ?? slug;
    const version =
      typeof manifest.version === 'string' && manifest.version.trim()
        ? manifest.version.trim()
        : '0.0.0';
    const description = sanitizeText(manifest.description, 600);
    const documentation = sanitizeText(raw.documentation, 6000);
    const logoUrl = sanitizeHttpsUrl(manifest.logo);
    const directoryUrl = sanitizeHttpsUrl(raw.url);
    const manifestUrl = sanitizeHttpsUrl(raw.manifestUrl);
    const configureUrl = sanitizeHttpsUrl(raw.configureUrl);
    const categories = this.normalizeCategories(raw.categories);

    const types = Array.isArray(manifest.types)
      ? manifest.types.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
      : [];
    const resources = Array.isArray(manifest.resources)
      ? manifest.resources
          .map((r) =>
            typeof r === 'string'
              ? r.trim()
              : r && typeof r === 'object' && typeof (r as { name?: unknown }).name === 'string'
                ? ((r as { name: string }).name ?? '').trim()
                : '',
          )
          .filter(Boolean)
      : [];
    const idPrefixes = Array.isArray(manifest.idPrefixes)
      ? manifest.idPrefixes.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
      : [];
    const catalogsCount = Array.isArray(manifest.catalogs) ? manifest.catalogs.length : 0;

    const requiresConfiguration = Boolean(manifest.behaviorHints?.configurationRequired);
    const hasHttpOrDebrid = categories.some(
      (c) => c.slug === 'http+streams' || c.slug === 'debrid+support',
    );
    const isP2pOnly = Boolean(manifest.behaviorHints?.p2p === true && !hasHttpOrDebrid);

    let compatibilityNote: string | null = null;
    if (!manifestUrl) {
      compatibilityNote = 'O diretório não forneceu uma URL HTTPS de manifesto válida.';
    } else if (isP2pOnly) {
      compatibilityNote =
        'Add-on exclusivamente P2P/BitTorrent, não reproduzível diretamente no player web/app do Claquet TV+.';
    } else if (requiresConfiguration) {
      compatibilityNote =
        'Requer configuração prévia antes da instalação. Configure primeiro e cole a URL gerada.';
    }

    const stars = typeof raw.stars === 'number' && Number.isFinite(raw.stars) ? raw.stars : 0;
    const recentStars =
      typeof raw.recentStars === 'number' && Number.isFinite(raw.recentStars)
        ? raw.recentStars
        : undefined;

    return {
      uuid,
      slug,
      manifestId,
      name,
      version,
      description,
      logoUrl,
      directoryUrl,
      manifestUrl,
      configureUrl,
      stars,
      ...(recentStars !== undefined ? { recentStars } : {}),
      nsfw: Boolean(raw.nsfw),
      categories,
      types,
      resources,
      hasCatalogs: catalogsCount > 0,
      requiresConfiguration,
      isP2pOnly,
      compatible: Boolean(manifestUrl) && !isP2pOnly,
      compatibilityNote,
      createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : null,
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
      documentation,
      idPrefixes,
      catalogsCount,
    };
  }

  private toSummary(detail: DirectoryAddonDetailDto): DirectoryAddonSummaryDto {
    const { documentation: _doc, idPrefixes: _prefixes, catalogsCount: _count, ...summary } = detail;
    return summary;
  }

  private isStreamOrSubtitleStoreAddon(
    item: DirectoryAddonDetailDto,
    includeCatalogs = false,
  ): boolean {
    const hasRelevantResource = item.resources.some(
      (r) => r === 'stream' || r === 'subtitles' || (includeCatalogs && r === 'catalog'),
    );
    if (!hasRelevantResource) return false;
    const allowedCats = includeCatalogs ? CATALOG_STORE_CATEGORY_SLUGS : ALLOWED_STORE_CATEGORY_SLUGS;
    if (item.categories.length === 0) {
      return item.types.some((t) => t === 'movie' || t === 'series');
    }
    return item.categories.some((c) => allowedCats.has(c.slug));
  }

  async getCategories(includeCatalogs = false): Promise<{
    categories: DirectoryCategoryDto[];
    attributionUrl: string;
  }> {
    const cacheKey = includeCatalogs ? 'with-catalogs' : 'allowed';
    const cached = this.cache.get<DirectoryCategoryDto[]>(
      'directory',
      CACHE_NAMESPACE_CATEGORIES,
      cacheKey,
    );
    if (cached) {
      return { categories: cached, attributionUrl: DIRECTORY_ATTRIBUTION_URL };
    }

    const allowedSet = includeCatalogs ? CATALOG_STORE_CATEGORY_SLUGS : ALLOWED_STORE_CATEGORY_SLUGS;
    const data = await this.fetchDirectoryJson<{ categories?: unknown }>(
      `${DIRECTORY_API_BASE}/categories`,
    );
    const categories = this.normalizeCategories(data?.categories).filter((c) =>
      allowedSet.has(c.slug),
    );
    this.cache.set('directory', CACHE_NAMESPACE_CATEGORIES, cacheKey, categories, CATEGORIES_TTL_MS);

    return { categories, attributionUrl: DIRECTORY_ATTRIBUTION_URL };
  }

  async getRising(includeCatalogs = false): Promise<{
    addons: DirectoryAddonSummaryDto[];
    attributionUrl: string;
  }> {
    const cacheKey = includeCatalogs ? 'with-catalogs' : 'allowed';
    const cached = this.cache.get<DirectoryAddonSummaryDto[]>(
      'directory',
      CACHE_NAMESPACE_RISING,
      cacheKey,
    );
    if (cached) {
      return { addons: cached, attributionUrl: DIRECTORY_ATTRIBUTION_URL };
    }

    const data = await this.fetchDirectoryJson<{ addons?: RawDirectoryAddon[] }>(
      `${DIRECTORY_API_BASE}/rising`,
    );
    const rawList = Array.isArray(data?.addons) ? data.addons : [];
    const addons = rawList
      .map((item) => this.normalizeAddon(item))
      .filter(
        (item): item is DirectoryAddonDetailDto =>
          Boolean(item && !item.nsfw && this.isStreamOrSubtitleStoreAddon(item, includeCatalogs)),
      )
      .map((detail) => this.toSummary(detail));

    this.cache.set('directory', CACHE_NAMESPACE_RISING, cacheKey, addons, RISING_TTL_MS);
    return { addons, attributionUrl: DIRECTORY_ATTRIBUTION_URL };
  }

  async listAddons(
    query: Omit<DirectoryAddonsQueryDto, 'includeCatalogs'> & { includeCatalogs?: boolean },
  ): Promise<{
    addons: DirectoryAddonSummaryDto[];
    pagination: DirectoryPaginationDto;
    attributionUrl: string;
  }> {
    const cacheKey = JSON.stringify(query);
    const cached = this.cache.get<{
      addons: DirectoryAddonSummaryDto[];
      pagination: DirectoryPaginationDto;
    }>('directory', CACHE_NAMESPACE_LIST, cacheKey);
    if (cached) {
      return { ...cached, attributionUrl: DIRECTORY_ATTRIBUTION_URL };
    }

    const parts: string[] = [
      `page=${encodeURIComponent(String(query.page))}`,
      `limit=${encodeURIComponent(String(query.limit))}`,
      `sort_by=${encodeURIComponent(query.sortBy)}`,
      `order=${encodeURIComponent(query.order)}`,
      `nsfw=${encodeURIComponent(query.nsfw)}`,
    ];

    if (query.search) {
      parts.push(`search=${encodeURIComponent(query.search)}`);
    }
    if (query.cursor) {
      parts.push(`cursor=${encodeURIComponent(query.cursor)}`);
    }

    const includeCatalogs = Boolean(query.includeCatalogs);
    const allowedSet = includeCatalogs ? CATALOG_STORE_CATEGORY_SLUGS : ALLOWED_STORE_CATEGORY_SLUGS;
    const defaultCategoryList = includeCatalogs
      ? CATALOG_STORE_CATEGORY_LIST
      : ALLOWED_STORE_CATEGORY_LIST;

    const requestedSlugs = query.category
      ? query.category
          .split(',')
          .map((s) => s.trim())
          .filter((slug) => allowedSet.has(slug))
      : [];
    const effectiveCategorySlugs =
      requestedSlugs.length > 0 ? requestedSlugs : defaultCategoryList;

    for (const slug of effectiveCategorySlugs) {
      const encodedSlug = slug
        .split('+')
        .map((seg) => encodeURIComponent(seg))
        .join('+');
      parts.push(`category=${encodedSlug}`);
    }

    const url = `${DIRECTORY_API_BASE}/addons?${parts.join('&')}`;
    const data = await this.fetchDirectoryJson<{
      addons?: RawDirectoryAddon[];
      pagination?: Partial<DirectoryPaginationDto>;
    }>(url);

    const rawList = Array.isArray(data?.addons) ? data.addons : [];
    const addons = rawList
      .map((item) => this.normalizeAddon(item))
      .filter(
        (item): item is DirectoryAddonDetailDto =>
          Boolean(item && this.isStreamOrSubtitleStoreAddon(item, includeCatalogs)),
      )
      .map((detail) => this.toSummary(detail));

    const pagination: DirectoryPaginationDto = {
      page: Number(data?.pagination?.page ?? query.page),
      limit: Number(data?.pagination?.limit ?? query.limit),
      total: Number(data?.pagination?.total ?? addons.length),
      totalPages: Number(data?.pagination?.totalPages ?? 1),
      hasNextPage: Boolean(data?.pagination?.hasNextPage),
      hasPreviousPage: Boolean(data?.pagination?.hasPreviousPage),
      nextCursor: typeof data?.pagination?.nextCursor === 'string' ? data.pagination.nextCursor : null,
    };

    const payload = { addons, pagination };
    this.cache.set('directory', CACHE_NAMESPACE_LIST, cacheKey, payload, LIST_TTL_MS);

    return { ...payload, attributionUrl: DIRECTORY_ATTRIBUTION_URL };
  }

  async getAddonDetail(uuidOrSlug: string): Promise<{
    addon: DirectoryAddonDetailDto;
    attributionUrl: string;
  }> {
    const cleanKey = uuidOrSlug.trim();
    const cached = this.cache.get<DirectoryAddonDetailDto>(
      'directory',
      CACHE_NAMESPACE_DETAIL,
      cleanKey,
    );
    if (cached) {
      return { addon: cached, attributionUrl: DIRECTORY_ATTRIBUTION_URL };
    }

    const raw = await this.fetchDirectoryJson<RawDirectoryAddon>(
      `${DIRECTORY_API_BASE}/addons/${encodeURIComponent(cleanKey)}`,
    );
    const normalized = this.normalizeAddon(raw);
    if (!normalized) {
      throw new NotFoundException('Detalhes do add-on inválidos ou não encontrados.');
    }

    this.cache.set('directory', CACHE_NAMESPACE_DETAIL, cleanKey, normalized, DETAIL_TTL_MS);
    return { addon: normalized, attributionUrl: DIRECTORY_ATTRIBUTION_URL };
  }

  async installFromDirectory(
    userId: string,
    dto: DirectoryInstallDto,
  ): Promise<{ addon: CineStreamAddonViewDto }> {
    const { addon: detail } = await this.getAddonDetail(dto.uuidOrSlug);
    const customUrl = dto.manifestUrl?.trim();

    if (detail.isP2pOnly) {
      throw new BadRequestException(
        detail.compatibilityNote ??
          'Add-ons exclusivamente P2P/BitTorrent não são suportados no Claquet TV+.',
      );
    }

    if (detail.requiresConfiguration && !customUrl) {
      throw new BadRequestException(
        detail.configureUrl
          ? 'Este add-on exige configuração prévia. Abra a página de configuração, copie a URL do manifesto gerado e informe no campo correspondente.'
          : 'Este add-on exige configuração prévia e não possui manifesto pronto para instalação direta.',
      );
    }

    const targetUrl = customUrl || detail.manifestUrl;
    if (!targetUrl) {
      throw new BadRequestException(
        'Não há uma URL HTTPS válida de manifesto disponível para este add-on.',
      );
    }

    if (!customUrl) {
      const existing = await this.addonManager.listUserAddons(userId);
      if (existing.some((item) => item.manifestId === detail.manifestId)) {
        throw new ConflictException('Este add-on já está instalado no seu Claquet TV+.');
      }
    }

    const installed = await this.addonManager.importStremioAddon(userId, targetUrl);
    return { addon: installed };
  }
}
