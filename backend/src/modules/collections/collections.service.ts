import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type CollectionKind } from '@claquet/database';
import { classifyRatingBucket } from '@claquet/shared';
import { randomBytes, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { loadContentCardMap } from '../../common/content-card-loader';
import { EXCLUDED_REALITY_VARIETY_WHERE } from '../../common/content-helpers';
import { PrismaService } from '../../prisma/prisma.service';
import type {
  AddCollectionItemDto,
  CollectionDetailQueryDto,
  CreateCollectionDto,
  ListCollectionsQueryDto,
  ReorderCollectionItemsDto,
  SmartCriteriaDto,
  UpdateCollectionDto,
} from './collections.dto';
import { smartCriteriaSchema } from './collections.dto';
import {
  detectImageMagicBytes,
  isSafeCoverKey,
  mimeTypeForCoverKey,
  normalizeSmartCriteriaKey,
  planSmartCollectionRecalculation,
  resolveCollectionCoverUrl,
  resolveEffectiveAgeCaps,
  sanitizePublicContentCard,
  type PublicContentCardDto,
} from './collections.rules';

export interface UploadedCoverFile {
  buffer: Buffer;
  mimetype: string;
  originalname: string;
  size: number;
}

@Injectable()
export class CollectionsService {
  constructor(private readonly prisma: PrismaService) {}

  private getCoversDir(): string {
    return path.join(os.tmpdir(), 'claquet-uploads', 'covers');
  }

  private resolveSafeCoverPath(baseDir: string, key: string): string {
    const safeName = path.basename(key);
    const targetPath = path.resolve(baseDir, safeName);
    if (safeName !== key || !targetPath.startsWith(baseDir + path.sep)) {
      throw new BadRequestException('Chave de capa inválida.');
    }
    return targetPath;
  }

  private async getUserLanguage(userId: string): Promise<string> {
    const settings = await this.prisma.userSettings.findUnique({
      where: { userId },
      select: { languageContent: true },
    });
    return settings?.languageContent ?? 'pt-BR';
  }

  private async getOwnedCollectionOrThrow(userId: string, collectionId: string) {
    const collection = await this.prisma.collection.findFirst({
      where: { id: collectionId, userId },
      include: {
        coverContent: { select: { posterPath: true } },
      },
    });
    if (!collection) {
      throw new NotFoundException('Coleção não encontrada.');
    }
    return collection;
  }

  private assertNotDeleted(collection: { deletedAt: Date | null }): void {
    if (collection.deletedAt !== null) {
      throw new BadRequestException(
        'Coleção está na lixeira. Restaure-a antes de realizar alterações.',
      );
    }
  }

  private parseStoredSmartCriteria(raw: Prisma.JsonValue | null): SmartCriteriaDto {
    const parsed = smartCriteriaSchema.safeParse(raw ?? {});
    return parsed.success ? parsed.data : {};
  }

  private async evaluateSmartCriteriaContentIds(
    db: Prisma.TransactionClient | PrismaService,
    userId: string,
    criteria: SmartCriteriaDto,
    limit = 100,
  ): Promise<number[]> {
    const [settings, blocks] = await Promise.all([
      db.userSettings.upsert({
        where: { userId },
        update: {},
        create: { userId },
      }),
      db.blockedEntity.findMany({ where: { userId } }),
    ]);

    const { movieCap, seriesCap } = resolveEffectiveAgeCaps({
      criteriaMaxBrAge: criteria.maxBrAge,
      settingsMaxMovie: settings.maxCertificationMovie,
      settingsMaxSeries: settings.maxCertificationSeries,
    });

    const blockedContentIds = blocks
      .map((b) => b.contentId)
      .filter((v): v is number => v !== null);
    const blockedPersonIds = blocks
      .map((b) => b.personId)
      .filter((v): v is number => v !== null);
    const blockedFranchiseIds = blocks
      .map((b) => b.franchiseId)
      .filter((v): v is number => v !== null);

    const and: Prisma.ContentWhereInput[] = [EXCLUDED_REALITY_VARIETY_WHERE];

    const movieBranch: Prisma.ContentWhereInput = {
      type: 'MOVIE',
      ...(movieCap !== null ? { effectiveBrAge: { not: null, lte: movieCap } } : {}),
    };
    const seriesBranch: Prisma.ContentWhereInput = {
      type: 'SERIES',
      ...(seriesCap !== null ? { effectiveBrAge: { not: null, lte: seriesCap } } : {}),
    };

    if (criteria.type === 'MOVIE') {
      and.push(movieBranch);
    } else if (criteria.type === 'SERIES') {
      and.push(seriesBranch);
    } else {
      and.push({ OR: [movieBranch, seriesBranch] });
    }

    if (blockedContentIds.length > 0) {
      and.push({ id: { notIn: blockedContentIds } });
    }
    if (blockedPersonIds.length > 0) {
      and.push({ credits: { none: { personId: { in: blockedPersonIds } } } });
    }
    if (blockedFranchiseIds.length > 0) {
      and.push({ franchises: { none: { franchiseId: { in: blockedFranchiseIds } } } });
    }

    if (criteria.genreIds && criteria.genreIds.length > 0) {
      and.push({ genres: { some: { genreId: { in: criteria.genreIds } } } });
    }
    if (criteria.yearFrom !== undefined || criteria.yearTo !== undefined) {
      and.push({
        releaseYear: {
          ...(criteria.yearFrom !== undefined ? { gte: criteria.yearFrom } : {}),
          ...(criteria.yearTo !== undefined ? { lte: criteria.yearTo } : {}),
        },
      });
    }
    if (criteria.minTmdbRating !== undefined) {
      and.push({ tmdbRating: { gte: criteria.minTmdbRating } });
    }
    if (criteria.personId !== undefined) {
      and.push({ credits: { some: { personId: criteria.personId } } });
    }
    if (criteria.franchiseId !== undefined) {
      and.push({ franchises: { some: { franchiseId: criteria.franchiseId } } });
    }
    if (criteria.maxRuntimeMinutes !== undefined) {
      and.push({
        runtimeMinutes: { not: null, lte: criteria.maxRuntimeMinutes },
      });
    }
    if (criteria.onlyMyProviders) {
      const myProviders = await db.userStreamingProvider.findMany({
        where: { userId },
        select: { providerId: true },
      });
      const providerIds = myProviders.map((p) => p.providerId);
      if (providerIds.length === 0) {
        return [];
      }
      and.push({ availability: { some: { providerId: { in: providerIds } } } });
    }
    if (criteria.excludeWatched) {
      and.push({ userContents: { none: { userId, isWatched: true } } });
    }

    const userContentFilter: Prisma.UserContentWhereInput = { userId };
    let needsUserContentFilter = false;
    if (criteria.inList === 'WATCHED') {
      userContentFilter.isWatched = true;
      needsUserContentFilter = true;
    } else if (criteria.inList === 'WISHLIST') {
      userContentFilter.inWishlist = true;
      needsUserContentFilter = true;
    } else if (criteria.inList === 'FAVORITES') {
      userContentFilter.isFavorite = true;
      needsUserContentFilter = true;
    }
    if (criteria.minUserRating !== undefined) {
      userContentFilter.rating = { gte: criteria.minUserRating };
      needsUserContentFilter = true;
    }
    if (needsUserContentFilter) {
      and.push({ userContents: { some: userContentFilter } });
    }

    const matches = await db.content.findMany({
      where: { AND: and },
      select: { id: true },
      orderBy: [{ tmdbPopularity: 'desc' }, { tmdbRating: 'desc' }, { id: 'asc' }],
      take: limit,
    });

    return matches.map((m) => m.id);
  }

  private async recalculateSmartItemsInTx(
    tx: Prisma.TransactionClient,
    userId: string,
    collectionId: string,
    criteria: SmartCriteriaDto,
  ): Promise<void> {
    const [existingItems, matchedIds] = await Promise.all([
      tx.collectionItem.findMany({
        where: { collectionId },
        orderBy: [{ position: 'asc' }, { addedAt: 'asc' }],
      }),
      this.evaluateSmartCriteriaContentIds(tx, userId, criteria),
    ]);

    const plan = planSmartCollectionRecalculation(existingItems, matchedIds);

    if (plan.toRemove.length > 0) {
      await tx.collectionItem.deleteMany({
        where: {
          collectionId,
          contentId: { in: plan.toRemove },
          state: 'INCLUDED',
          source: 'SYSTEM',
        },
      });
    }

    if (plan.toAdd.length > 0) {
      const maxPos = existingItems.reduce(
        (max, item) =>
          item.state === 'INCLUDED' && typeof item.position === 'number'
            ? Math.max(max, item.position)
            : max,
        -1,
      );
      let nextPosition = maxPos + 1;

      await tx.collectionItem.createMany({
        data: plan.toAdd.map((contentId) => ({
          collectionId,
          contentId,
          state: 'INCLUDED',
          source: 'SYSTEM',
          position: nextPosition++,
        })),
        skipDuplicates: true,
      });
    }
  }

  private async buildCollectionDetail(
    userId: string,
    collectionId: string,
    includeExcluded = false,
  ) {
    const [collection, languageContent] = await Promise.all([
      this.prisma.collection.findFirst({
        where: { id: collectionId, userId },
        include: {
          coverContent: { select: { posterPath: true } },
          items: {
            orderBy: [{ position: 'asc' }, { addedAt: 'asc' }],
            include: {
              content: { select: { posterPath: true } },
            },
          },
        },
      }),
      this.getUserLanguage(userId),
    ]);

    if (!collection) {
      throw new NotFoundException('Coleção não encontrada.');
    }

    const includedItems = collection.items.filter((i) => i.state === 'INCLUDED');
    const previewPosters = includedItems
      .slice(0, 4)
      .map((i) => i.content.posterPath ?? null);

    const visibleItems = includeExcluded ? collection.items : includedItems;
    const contentIds = visibleItems.map((i) => i.contentId);
    const cardMap = await loadContentCardMap(
      this.prisma,
      contentIds,
      userId,
      languageContent,
    );

    const hydratedItems = visibleItems
      .map((item) => {
        const card = cardMap.get(item.contentId);
        if (!card) return null;
        return {
          contentId: item.contentId,
          state: item.state,
          source: item.source,
          position: item.position,
          addedAt: item.addedAt.toISOString(),
          content: card,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    return {
      id: collection.id,
      name: collection.name,
      description: collection.description,
      kind: collection.kind,
      smartCriteria: collection.smartCriteria,
      coverMode: collection.coverMode,
      coverContentId: collection.coverContentId,
      coverUrl: resolveCollectionCoverUrl({
        coverMode: collection.coverMode,
        coverImageKey: collection.coverImageKey,
        coverContentPosterPath: collection.coverContent?.posterPath ?? null,
        previewPosters,
      }),
      pinned: collection.pinned,
      sortOrder: collection.sortOrder,
      shareToken: collection.shareToken,
      itemCount: includedItems.length,
      previewPosters,
      deletedAt: collection.deletedAt ? collection.deletedAt.toISOString() : null,
      createdAt: collection.createdAt.toISOString(),
      updatedAt: collection.updatedAt.toISOString(),
      items: hydratedItems,
    };
  }

  async listCollections(userId: string, query: ListCollectionsQueryDto) {
    const collections = await this.prisma.collection.findMany({
      where: {
        userId,
        ...(query.includeDeleted ? {} : { deletedAt: null }),
        ...(query.kind ? { kind: query.kind } : {}),
      },
      include: {
        coverContent: { select: { posterPath: true } },
        items: {
          where: { state: 'INCLUDED' },
          orderBy: [{ position: 'asc' }, { addedAt: 'asc' }],
          select: {
            contentId: true,
            content: { select: { posterPath: true } },
          },
        },
      },
      orderBy: [{ pinned: 'desc' }, { sortOrder: 'asc' }, { updatedAt: 'desc' }],
    });

    return {
      items: collections.map((c) => {
        const previewPosters = c.items
          .slice(0, 4)
          .map((i) => i.content.posterPath ?? null);
        return {
          id: c.id,
          name: c.name,
          description: c.description,
          kind: c.kind,
          smartCriteria: c.smartCriteria,
          coverMode: c.coverMode,
          coverContentId: c.coverContentId,
          coverUrl: resolveCollectionCoverUrl({
            coverMode: c.coverMode,
            coverImageKey: c.coverImageKey,
            coverContentPosterPath: c.coverContent?.posterPath ?? null,
            previewPosters,
          }),
          pinned: c.pinned,
          sortOrder: c.sortOrder,
          shareToken: c.shareToken,
          itemCount: c.items.length,
          itemContentIds: c.items.map((i) => i.contentId),
          previewPosters,
          deletedAt: c.deletedAt ? c.deletedAt.toISOString() : null,
          createdAt: c.createdAt.toISOString(),
          updatedAt: c.updatedAt.toISOString(),
        };
      }),
    };
  }

  async createCollection(userId: string, dto: CreateCollectionDto) {
    const initialIds = [...new Set(dto.initialContentIds ?? [])];
    if (initialIds.length > 0) {
      const existingContents = await this.prisma.content.findMany({
        where: { id: { in: initialIds } },
        select: { id: true },
      });
      if (existingContents.length !== initialIds.length) {
        throw new NotFoundException('Um ou mais conteúdos iniciais não foram encontrados.');
      }
    }

    const createdId = await this.prisma.$transaction(async (tx) => {
      const collection = await tx.collection.create({
        data: {
          userId,
          name: dto.name,
          description: dto.description ?? null,
          kind: dto.kind,
          smartCriteria:
            dto.kind === 'SMART'
              ? (dto.smartCriteria as Prisma.InputJsonValue)
              : Prisma.DbNull,
          coverMode: 'AUTO',
          coverContentId: null,
          coverImageKey: null,
          pinned: dto.pinned ?? false,
          sortOrder: dto.sortOrder ?? 0,
        },
        select: { id: true },
      });

      if (initialIds.length > 0) {
        await tx.collectionItem.createMany({
          data: initialIds.map((contentId, idx) => ({
            collectionId: collection.id,
            contentId,
            state: 'INCLUDED',
            source: 'USER',
            position: idx,
          })),
          skipDuplicates: true,
        });
      }

      if (dto.kind === 'SMART' && dto.smartCriteria) {
        await this.recalculateSmartItemsInTx(
          tx,
          userId,
          collection.id,
          dto.smartCriteria,
        );
      }

      await tx.activity.create({
        data: {
          userId,
          type: 'COLLECTION_CHANGED',
          metadata: {
            action: 'CREATED',
            collectionId: collection.id,
            name: dto.name,
            kind: dto.kind,
          },
        },
      });

      return collection.id;
    });

    return this.buildCollectionDetail(userId, createdId);
  }

  async getCollectionDetail(
    userId: string,
    collectionId: string,
    query?: CollectionDetailQueryDto,
  ) {
    return this.buildCollectionDetail(userId, collectionId, query?.includeExcluded ?? false);
  }

  async updateCollection(userId: string, collectionId: string, dto: UpdateCollectionDto) {
    const existing = await this.getOwnedCollectionOrThrow(userId, collectionId);
    this.assertNotDeleted(existing);

    if (existing.kind === 'MANUAL' && dto.smartCriteria !== undefined && dto.smartCriteria !== null) {
      throw new BadRequestException('Coleção manual não aceita critérios inteligentes.');
    }
    if (existing.kind === 'SMART' && dto.smartCriteria === null) {
      throw new BadRequestException('Coleção inteligente não pode remover smartCriteria.');
    }

    const updateData: Prisma.CollectionUpdateInput = {
      ...(dto.name !== undefined ? { name: dto.name } : {}),
      ...(dto.description !== undefined ? { description: dto.description } : {}),
      ...(dto.pinned !== undefined ? { pinned: dto.pinned } : {}),
      ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
    };

    if (existing.kind === 'SMART' && dto.smartCriteria !== undefined && dto.smartCriteria !== null) {
      updateData.smartCriteria = dto.smartCriteria as Prisma.InputJsonValue;
    }

    let oldCoverKeyToUnlink: string | null = null;
    if (dto.coverMode !== undefined) {
      if (dto.coverMode === 'AUTO') {
        updateData.coverMode = 'AUTO';
        updateData.coverContent = { disconnect: true };
        updateData.coverImageKey = null;
        if (existing.coverImageKey) oldCoverKeyToUnlink = existing.coverImageKey;
      } else if (dto.coverMode === 'POSTER') {
        const targetCoverContentId = dto.coverContentId ?? existing.coverContentId;
        if (!targetCoverContentId) {
          throw new BadRequestException('coverContentId é obrigatório quando coverMode = POSTER.');
        }
        const coverExists = await this.prisma.content.findUnique({
          where: { id: targetCoverContentId },
          select: { id: true },
        });
        if (!coverExists) {
          throw new NotFoundException('Conteúdo de capa não encontrado.');
        }
        updateData.coverMode = 'POSTER';
        updateData.coverContent = { connect: { id: targetCoverContentId } };
        updateData.coverImageKey = null;
        if (existing.coverImageKey) oldCoverKeyToUnlink = existing.coverImageKey;
      } else if (dto.coverMode === 'CUSTOM') {
        if (!existing.coverImageKey) {
          throw new BadRequestException(
            'Envie uma imagem via POST /collections/:id/cover antes de usar coverMode = CUSTOM.',
          );
        }
        updateData.coverMode = 'CUSTOM';
        updateData.coverContent = { disconnect: true };
      }
    } else if (dto.coverContentId !== undefined) {
      if (dto.coverContentId === null) {
        updateData.coverMode = 'AUTO';
        updateData.coverContent = { disconnect: true };
        updateData.coverImageKey = null;
        if (existing.coverImageKey) oldCoverKeyToUnlink = existing.coverImageKey;
      } else {
        const coverExists = await this.prisma.content.findUnique({
          where: { id: dto.coverContentId },
          select: { id: true },
        });
        if (!coverExists) {
          throw new NotFoundException('Conteúdo de capa não encontrado.');
        }
        updateData.coverMode = 'POSTER';
        updateData.coverContent = { connect: { id: dto.coverContentId } };
        updateData.coverImageKey = null;
        if (existing.coverImageKey) oldCoverKeyToUnlink = existing.coverImageKey;
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.collection.update({
        where: { id: collectionId },
        data: updateData,
      });

      if (existing.kind === 'SMART' && dto.smartCriteria) {
        await this.recalculateSmartItemsInTx(tx, userId, collectionId, dto.smartCriteria);
      }
    });

    if (oldCoverKeyToUnlink) {
      await this.safeUnlinkCover(oldCoverKeyToUnlink);
    }

    return this.buildCollectionDetail(userId, collectionId);
  }

  async deleteCollection(userId: string, collectionId: string, permanent: boolean) {
    const existing = await this.getOwnedCollectionOrThrow(userId, collectionId);

    if (permanent) {
      await this.prisma.$transaction(async (tx) => {
        await tx.collection.delete({ where: { id: collectionId } });
        await tx.activity.create({
          data: {
            userId,
            type: 'COLLECTION_CHANGED',
            metadata: {
              action: 'PERMANENT_DELETED',
              collectionId,
              name: existing.name,
            },
          },
        });
      });

      if (existing.coverImageKey) {
        await this.safeUnlinkCover(existing.coverImageKey);
      }

      return { ok: true, id: collectionId };
    }

    if (existing.deletedAt === null) {
      await this.prisma.$transaction(async (tx) => {
        await tx.collection.update({
          where: { id: collectionId },
          data: { deletedAt: new Date() },
        });
        await tx.activity.create({
          data: {
            userId,
            type: 'COLLECTION_CHANGED',
            metadata: {
              action: 'SOFT_DELETED',
              collectionId,
              name: existing.name,
            },
          },
        });
      });
    }

    return { ok: true, id: collectionId };
  }

  async restoreCollection(userId: string, collectionId: string) {
    const existing = await this.getOwnedCollectionOrThrow(userId, collectionId);

    if (existing.deletedAt !== null) {
      await this.prisma.$transaction(async (tx) => {
        await tx.collection.update({
          where: { id: collectionId },
          data: { deletedAt: null },
        });
        await tx.activity.create({
          data: {
            userId,
            type: 'COLLECTION_CHANGED',
            metadata: {
              action: 'RESTORED',
              collectionId,
              name: existing.name,
            },
          },
        });
      });
    }

    return this.buildCollectionDetail(userId, collectionId);
  }

  async duplicateCollection(userId: string, collectionId: string, customName?: string) {
    const existing = await this.prisma.collection.findFirst({
      where: { id: collectionId, userId },
      include: {
        items: {
          where: { state: 'INCLUDED' },
          orderBy: [{ position: 'asc' }, { addedAt: 'asc' }],
        },
      },
    });
    if (!existing || existing.deletedAt !== null) {
      throw new NotFoundException('Coleção não encontrada.');
    }
    if (existing.kind !== 'MANUAL') {
      throw new BadRequestException('Apenas coleções manuais podem ser duplicadas.');
    }

    const baseName = customName || `${existing.name} (cópia)`;
    const createdId = await this.prisma.$transaction(async (tx) => {
      const created = await tx.collection.create({
        data: {
          userId,
          name: baseName.slice(0, 120),
          description: existing.description,
          kind: 'MANUAL',
          smartCriteria: Prisma.JsonNull,
          coverMode: 'AUTO',
          pinned: false,
          sortOrder: existing.sortOrder + 1,
        },
        select: { id: true },
      });

      if (existing.items.length > 0) {
        await tx.collectionItem.createMany({
          data: existing.items.map((item, idx) => ({
            collectionId: created.id,
            contentId: item.contentId,
            state: 'INCLUDED',
            source: 'USER',
            position: item.position ?? idx,
          })),
        });
      }

      await tx.activity.create({
        data: {
          userId,
          type: 'COLLECTION_CHANGED',
          metadata: {
            action: 'DUPLICATED',
            sourceCollectionId: collectionId,
            collectionId: created.id,
            name: baseName.slice(0, 120),
          },
        },
      });

      return created.id;
    });

    return this.buildCollectionDetail(userId, createdId);
  }

  async addItem(userId: string, collectionId: string, dto: AddCollectionItemDto) {
    const existing = await this.getOwnedCollectionOrThrow(userId, collectionId);
    this.assertNotDeleted(existing);

    const content = await this.prisma.content.findUnique({
      where: { id: dto.contentId },
      select: { id: true },
    });
    if (!content) {
      throw new NotFoundException('Conteúdo não encontrado.');
    }

    await this.prisma.$transaction(async (tx) => {
      const currentItems = await tx.collectionItem.findMany({
        where: { collectionId, state: 'INCLUDED' },
        select: { contentId: true, position: true },
      });
      const existingIncluded = currentItems.find((i) => i.contentId === dto.contentId);
      const maxPos = currentItems.reduce(
        (max, i) => (typeof i.position === 'number' ? Math.max(max, i.position) : max),
        -1,
      );

      await tx.collectionItem.upsert({
        where: {
          collectionId_contentId: { collectionId, contentId: dto.contentId },
        },
        update: {
          state: 'INCLUDED',
          source: 'USER',
          ...(existingIncluded ? {} : { position: maxPos + 1 }),
        },
        create: {
          collectionId,
          contentId: dto.contentId,
          state: 'INCLUDED',
          source: 'USER',
          position: maxPos + 1,
        },
      });

      await tx.activity.create({
        data: {
          userId,
          type: 'COLLECTION_CHANGED',
          contentId: dto.contentId,
          metadata: {
            action: 'ITEM_ADDED',
            collectionId,
            name: existing.name,
          },
        },
      });
    });

    return this.buildCollectionDetail(userId, collectionId);
  }

  async removeItem(userId: string, collectionId: string, contentId: number) {
    const existing = await this.getOwnedCollectionOrThrow(userId, collectionId);
    this.assertNotDeleted(existing);

    const [contentExists, item] = await Promise.all([
      this.prisma.content.findUnique({ where: { id: contentId }, select: { id: true } }),
      this.prisma.collectionItem.findUnique({
        where: { collectionId_contentId: { collectionId, contentId } },
      }),
    ]);
    if (!contentExists) {
      throw new NotFoundException('Conteúdo não encontrado.');
    }
    if (!item && existing.kind === 'MANUAL') {
      throw new NotFoundException('Item não encontrado na coleção.');
    }

    await this.prisma.$transaction(async (tx) => {
      if (existing.kind === 'SMART') {
        await tx.collectionItem.upsert({
          where: { collectionId_contentId: { collectionId, contentId } },
          update: {
            state: 'EXCLUDED',
            source: 'USER',
            position: null,
          },
          create: {
            collectionId,
            contentId,
            state: 'EXCLUDED',
            source: 'USER',
            position: null,
          },
        });
      } else {
        await tx.collectionItem.delete({
          where: { collectionId_contentId: { collectionId, contentId } },
        });
      }

      await tx.activity.create({
        data: {
          userId,
          type: 'COLLECTION_CHANGED',
          contentId,
          metadata: {
            action: 'ITEM_REMOVED',
            collectionId,
            name: existing.name,
          },
        },
      });
    });

    return this.buildCollectionDetail(userId, collectionId);
  }

  async reorderItems(userId: string, collectionId: string, dto: ReorderCollectionItemsDto) {
    const existing = await this.getOwnedCollectionOrThrow(userId, collectionId);
    this.assertNotDeleted(existing);

    const uniqueOrdered = new Set(dto.orderedContentIds);
    if (uniqueOrdered.size !== dto.orderedContentIds.length) {
      throw new BadRequestException('orderedContentIds não pode conter IDs duplicados.');
    }

    const includedItems = await this.prisma.collectionItem.findMany({
      where: { collectionId, state: 'INCLUDED' },
      orderBy: [{ position: 'asc' }, { addedAt: 'asc' }],
      select: { contentId: true },
    });
    const includedSet = new Set(includedItems.map((i) => i.contentId));

    for (const id of dto.orderedContentIds) {
      if (!includedSet.has(id)) {
        throw new BadRequestException(`Conteúdo ${id} não pertence aos itens ativos da coleção.`);
      }
    }

    const remainingIds = includedItems
      .map((i) => i.contentId)
      .filter((id) => !uniqueOrdered.has(id));
    const finalOrder = [...dto.orderedContentIds, ...remainingIds];

    await this.prisma.$transaction(async (tx) => {
      for (let i = 0; i < finalOrder.length; i += 50) {
        const chunk = finalOrder.slice(i, i + 50);
        await Promise.all(
          chunk.map((cid, idx) =>
            tx.collectionItem.update({
              where: { collectionId_contentId: { collectionId, contentId: cid } },
              data: { position: i + idx },
            }),
          ),
        );
      }
    });

    return this.buildCollectionDetail(userId, collectionId);
  }

  async recalculateSmartCollection(userId: string, collectionId: string) {
    const existing = await this.getOwnedCollectionOrThrow(userId, collectionId);
    this.assertNotDeleted(existing);

    if (existing.kind !== 'SMART') {
      throw new BadRequestException('Apenas coleções inteligentes podem ser recalculadas.');
    }

    const criteria = this.parseStoredSmartCriteria(existing.smartCriteria);

    await this.prisma.$transaction(async (tx) => {
      await this.recalculateSmartItemsInTx(tx, userId, collectionId, criteria);
    });

    return this.buildCollectionDetail(userId, collectionId);
  }

  async uploadCover(userId: string, collectionId: string, file?: UploadedCoverFile) {
    const existing = await this.getOwnedCollectionOrThrow(userId, collectionId);
    this.assertNotDeleted(existing);

    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new BadRequestException('Arquivo de imagem obrigatório.');
    }

    const detected = detectImageMagicBytes(file.buffer);
    if (!detected) {
      throw new BadRequestException(
        'Arquivo inválido. Envie uma imagem PNG, JPEG ou WEBP de até 2 MB.',
      );
    }

    const coversDir = this.getCoversDir();
    await fs.mkdir(coversDir, { recursive: true });

    const safeKey = `${randomUUID()}.${detected.ext}`;
    const destPath = this.resolveSafeCoverPath(coversDir, safeKey);

    await fs.writeFile(destPath, file.buffer).catch(() => undefined);

    let blobPersisted = false;
    if (typeof this.prisma.collectionCoverBlob?.upsert === 'function') {
      await this.prisma.collectionCoverBlob.upsert({
        where: { key: safeKey },
        create: {
          key: safeKey,
          mimeType: detected.mimeType,
          data: new Uint8Array(file.buffer),
        },
        update: {
          mimeType: detected.mimeType,
          data: new Uint8Array(file.buffer),
        },
      });
      blobPersisted = true;
    }

    try {
      await this.prisma.collection.update({
        where: { id: collectionId },
        data: {
          coverMode: 'CUSTOM',
          coverContentId: null,
          coverImageKey: safeKey,
        },
      });
    } catch (err) {
      await fs.unlink(destPath).catch(() => undefined);
      if (blobPersisted && typeof this.prisma.collectionCoverBlob?.deleteMany === 'function') {
        await this.prisma.collectionCoverBlob.deleteMany({ where: { key: safeKey } }).catch(() => undefined);
      }
      throw err;
    }

    if (existing.coverImageKey && existing.coverImageKey !== safeKey) {
      await this.safeUnlinkCover(existing.coverImageKey);
    }

    return this.buildCollectionDetail(userId, collectionId);
  }

  async readCoverFile(key: string): Promise<{ buffer: Buffer; mimeType: string }> {
    const mimeType = mimeTypeForCoverKey(key);
    if (!mimeType || !isSafeCoverKey(key) || path.basename(key) !== key) {
      throw new BadRequestException('Chave de capa inválida.');
    }

    const targetPath = this.resolveSafeCoverPath(this.getCoversDir(), key);

    try {
      const buffer = await fs.readFile(targetPath);
      return { buffer, mimeType };
    } catch {
      if (typeof this.prisma.collectionCoverBlob?.findUnique === 'function') {
        const blob = await this.prisma.collectionCoverBlob.findUnique({
          where: { key },
          select: { data: true, mimeType: true },
        });
        if (blob?.data) {
          const buffer = Buffer.from(blob.data);
          // Repopulate ephemeral /tmp L1 cache best-effort
          await fs.mkdir(this.getCoversDir(), { recursive: true }).catch(() => undefined);
          await fs.writeFile(targetPath, buffer).catch(() => undefined);
          return { buffer, mimeType: blob.mimeType || mimeType };
        }
      }
      throw new NotFoundException('Imagem de capa não encontrada.');
    }
  }

  private async safeUnlinkCover(key: string): Promise<void> {
    if (!isSafeCoverKey(key) || path.basename(key) !== key) return;
    if (typeof this.prisma.collectionCoverBlob?.deleteMany === 'function') {
      await this.prisma.collectionCoverBlob.deleteMany({ where: { key } }).catch(() => undefined);
    }
    let targetPath: string;
    try {
      targetPath = this.resolveSafeCoverPath(this.getCoversDir(), key);
    } catch {
      return;
    }
    await fs.unlink(targetPath).catch(() => undefined);
  }

  async shareCollection(userId: string, collectionId: string) {
    const existing = await this.getOwnedCollectionOrThrow(userId, collectionId);
    this.assertNotDeleted(existing);

    const shareToken = randomBytes(24).toString('base64url');
    await this.prisma.collection.update({
      where: { id: collectionId },
      data: { shareToken },
    });

    return {
      shareToken,
      sharePath: `/compartilhar/colecao/${shareToken}`,
    };
  }

  async revokeShare(userId: string, collectionId: string) {
    await this.getOwnedCollectionOrThrow(userId, collectionId);

    await this.prisma.collection.update({
      where: { id: collectionId },
      data: { shareToken: null },
    });

    return { ok: true };
  }

  async getSharedCollection(token: string) {
    if (!token || !token.trim()) {
      throw new NotFoundException('Coleção compartilhada não encontrada.');
    }

    const collection = await this.prisma.collection.findUnique({
      where: { shareToken: token },
      include: {
        coverContent: { select: { posterPath: true } },
        items: {
          where: { state: 'INCLUDED' },
          orderBy: [{ position: 'asc' }, { addedAt: 'asc' }],
          include: {
            content: { select: { posterPath: true } },
          },
        },
      },
    });

    if (!collection || collection.deletedAt !== null || !collection.shareToken) {
      throw new NotFoundException('Coleção compartilhada não encontrada.');
    }

    const previewPosters = collection.items
      .slice(0, 4)
      .map((i) => i.content.posterPath ?? null);

    // RF135: Load catalog cards WITHOUT userId and sanitize any personal fields
    const cardMap = await loadContentCardMap(
      this.prisma,
      collection.items.map((i) => i.contentId),
      undefined,
      'pt-BR',
    );

    const items: Array<{ position: number | null; addedAt: string; content: PublicContentCardDto }> = [];
    for (const item of collection.items) {
      const card = cardMap.get(item.contentId);
      if (!card) continue;
      items.push({
        position: item.position,
        addedAt: item.addedAt.toISOString(),
        content: sanitizePublicContentCard(card),
      });
    }

    return {
      id: collection.id,
      name: collection.name,
      description: collection.description,
      kind: collection.kind,
      coverMode: collection.coverMode,
      coverUrl: resolveCollectionCoverUrl({
        coverMode: collection.coverMode,
        coverImageKey: collection.coverImageKey,
        coverContentPosterPath: collection.coverContent?.posterPath ?? null,
        previewPosters,
      }),
      itemCount: items.length,
      items,
    };
  }

  async listSmartSuggestions(userId: string) {
    const suggestions = await this.prisma.smartCollectionSuggestion.findMany({
      where: { userId, status: 'PENDING' },
      orderBy: { createdAt: 'desc' },
    });

    return {
      items: suggestions.map((s) => ({
        id: s.id,
        collectionId: s.collectionId,
        name: s.name,
        criteria: s.criteria,
        preview: s.preview,
        status: s.status,
        createdAt: s.createdAt.toISOString(),
        resolvedAt: s.resolvedAt ? s.resolvedAt.toISOString() : null,
      })),
    };
  }

  async generateSmartSuggestions(userId: string) {
    const settings = await this.prisma.userSettings.upsert({
      where: { userId },
      update: {},
      create: { userId },
    });

    if (!settings.smartCollectionsAutomation) {
      return this.listSmartSuggestions(userId);
    }

    const [userContents, existingCollections, existingPending] = await Promise.all([
      this.prisma.userContent.findMany({
        where: {
          userId,
          OR: [
            { isWatched: true },
            { inWishlist: true },
            { isFavorite: true },
            { rating: { not: null } },
          ],
        },
        include: {
          content: {
            include: {
              genres: { include: { genre: true } },
              credits: {
                where: { role: { in: ['DIRECTOR', 'CREATOR'] } },
                include: { person: true },
              },
              franchises: { include: { franchise: true } },
            },
          },
        },
      }),
      this.prisma.collection.findMany({
        where: { userId, deletedAt: null },
        select: { name: true, smartCriteria: true },
      }),
      this.prisma.smartCollectionSuggestion.findMany({
        where: { userId, status: 'PENDING' },
        select: { name: true, criteria: true },
      }),
    ]);

    const existingNames = new Set(
      [...existingCollections, ...existingPending]
        .map((c) => c.name?.toLowerCase())
        .filter((n): n is string => Boolean(n)),
    );
    const existingCriteriaKeys = new Set(
      [
        ...existingCollections
          .map((c) => c.smartCriteria)
          .filter((c): c is Prisma.JsonValue => c !== null),
        ...existingPending.map((p) => p.criteria),
      ].map((raw) => normalizeSmartCriteriaKey(this.parseStoredSmartCriteria(raw))),
    );

    const candidates: Array<{ name: string; criteria: SmartCriteriaDto }> = [];

    // 1. Top Genre in user's library (weighted by ratings/likes)
    const genreCounts = new Map<number, { name: string; count: number; score: number }>();
    const personCounts = new Map<number, { name: string; count: number }>();
    const franchiseCounts = new Map<number, { name: string; count: number }>();
    let wishlistCount = 0;
    let highRatedCount = 0;

    for (const uc of userContents) {
      if (uc.inWishlist && !uc.isWatched) wishlistCount += 1;
      if ((uc.rating ?? 0) >= 5 || uc.isFavorite) highRatedCount += 1;

      const weight =
        typeof uc.rating === 'number'
          ? uc.rating >= 5
            ? 2
            : classifyRatingBucket(uc.rating)
              ? 1
              : -1
          : uc.liked === false
            ? -1
            : 1;

      for (const g of uc.content.genres) {
        const entry = genreCounts.get(g.genreId) ?? {
          name: g.genre.name,
          count: 0,
          score: 0,
        };
        entry.count += 1;
        entry.score += weight;
        genreCounts.set(g.genreId, entry);
      }

      for (const c of uc.content.credits) {
        const entry = personCounts.get(c.personId) ?? {
          name: c.person.name,
          count: 0,
        };
        entry.count += 1;
        personCounts.set(c.personId, entry);
      }

      for (const f of uc.content.franchises) {
        const entry = franchiseCounts.get(f.franchiseId) ?? {
          name: f.franchise.name,
          count: 0,
        };
        entry.count += 1;
        franchiseCounts.set(f.franchiseId, entry);
      }
    }

    const topGenre = [...genreCounts.entries()]
      .filter(([, v]) => v.count >= 1 && v.score > 0)
      .sort((a, b) => b[1].score - a[1].score)[0];
    if (topGenre) {
      candidates.push({
        name: `Destaques de ${topGenre[1].name}`,
        criteria: { genreIds: [topGenre[0]], minTmdbRating: 6.5 },
      });
    }

    const topFranchise = [...franchiseCounts.entries()]
      .filter(([, v]) => v.count >= 2)
      .sort((a, b) => b[1].count - a[1].count)[0];
    if (topFranchise) {
      candidates.push({
        name: `Maratona ${topFranchise[1].name}`,
        criteria: { franchiseId: topFranchise[0] },
      });
    } else {
      const topPerson = [...personCounts.entries()]
        .filter(([, v]) => v.count >= 2)
        .sort((a, b) => b[1].count - a[1].count)[0];
      if (topPerson) {
        candidates.push({
          name: `Especial ${topPerson[1].name}`,
          criteria: { personId: topPerson[0] },
        });
      }
    }

    if (wishlistCount >= 2) {
      candidates.push({
        name: 'Joias na sua Wishlist',
        criteria: { inList: 'WISHLIST', minTmdbRating: 6.5 },
      });
    }

    if (highRatedCount >= 2) {
      candidates.push({
        name: 'Seus Clássicos Nota Alta',
        criteria: { inList: 'WATCHED', minUserRating: 5 },
      });
    }

    for (const candidate of candidates) {
      const key = normalizeSmartCriteriaKey(candidate.criteria);
      if (
        existingNames.has(candidate.name.toLowerCase()) ||
        existingCriteriaKeys.has(key)
      ) {
        continue;
      }

      const matchedIds = await this.evaluateSmartCriteriaContentIds(
        this.prisma,
        userId,
        candidate.criteria,
        50,
      );
      if (matchedIds.length === 0) continue;

      const cardMap = await loadContentCardMap(
        this.prisma,
        matchedIds.slice(0, 5),
        userId,
        settings.languageContent,
      );
      const previewItems = matchedIds
        .slice(0, 5)
        .map((id) => cardMap.get(id))
        .filter((c): c is NonNullable<typeof c> => Boolean(c))
        .map((c) => ({ contentId: c.id, id: c.id, title: c.title, posterPath: c.posterPath }));

      await this.prisma.smartCollectionSuggestion.create({
        data: {
          userId,
          name: candidate.name,
          criteria: candidate.criteria as Prisma.InputJsonValue,
          preview: {
            matchedCount: matchedIds.length,
            added: previewItems,
            removed: [],
          },
          status: 'PENDING',
        },
      });

      existingNames.add(candidate.name.toLowerCase());
      existingCriteriaKeys.add(key);
    }

    return this.listSmartSuggestions(userId);
  }

  async acceptSmartSuggestion(userId: string, suggestionId: string) {
    const suggestion = await this.prisma.smartCollectionSuggestion.findFirst({
      where: { id: suggestionId, userId },
    });
    if (!suggestion) {
      throw new NotFoundException('Sugestão de coleção não encontrada.');
    }
    if (suggestion.status !== 'PENDING') {
      throw new BadRequestException('Esta sugestão já foi resolvida.');
    }

    const criteria = this.parseStoredSmartCriteria(suggestion.criteria);
    const now = new Date();

    const { resolvedSuggestion, targetCollectionId } = await this.prisma.$transaction(
      async (tx) => {
        const claimed = await tx.smartCollectionSuggestion.updateMany({
          where: { id: suggestionId, userId, status: 'PENDING' },
          data: { status: 'ACCEPTED', resolvedAt: now },
        });
        if (claimed.count === 0) {
          throw new BadRequestException('Esta sugestão já foi resolvida.');
        }

        let collectionId = suggestion.collectionId;
        const collectionName = suggestion.name ?? 'Coleção Inteligente';

        if (!collectionId) {
          const created = await tx.collection.create({
            data: {
              userId,
              name: collectionName,
              kind: 'SMART',
              smartCriteria: criteria as Prisma.InputJsonValue,
              coverMode: 'AUTO',
            },
            select: { id: true },
          });
          collectionId = created.id;
        } else {
          const target = await tx.collection.findFirst({
            where: { id: collectionId, userId },
            select: { id: true, deletedAt: true },
          });
          if (!target || target.deletedAt !== null) {
            throw new NotFoundException('Coleção alvo da sugestão não encontrada.');
          }
          await tx.collection.update({
            where: { id: collectionId },
            data: {
              kind: 'SMART',
              smartCriteria: criteria as Prisma.InputJsonValue,
            },
          });
        }

        await this.recalculateSmartItemsInTx(tx, userId, collectionId, criteria);

        const updatedSuggestion = await tx.smartCollectionSuggestion.update({
          where: { id: suggestionId },
          data: {
            collectionId,
          },
        });

        await tx.activity.create({
          data: {
            userId,
            type: 'COLLECTION_CHANGED',
            metadata: {
              action: 'SUGGESTION_ACCEPTED',
              collectionId,
              suggestionId,
              name: collectionName,
            },
          },
        });

        return {
          resolvedSuggestion: updatedSuggestion,
          targetCollectionId: collectionId,
        };
      },
    );

    const collection = await this.buildCollectionDetail(userId, targetCollectionId);
    return {
      suggestion: {
        id: resolvedSuggestion.id,
        collectionId: resolvedSuggestion.collectionId,
        name: resolvedSuggestion.name,
        criteria: resolvedSuggestion.criteria,
        preview: resolvedSuggestion.preview,
        status: resolvedSuggestion.status,
        createdAt: resolvedSuggestion.createdAt.toISOString(),
        resolvedAt: resolvedSuggestion.resolvedAt
          ? resolvedSuggestion.resolvedAt.toISOString()
          : null,
      },
      collection,
    };
  }

  async dismissSmartSuggestion(userId: string, suggestionId: string) {
    const existing = await this.prisma.smartCollectionSuggestion.findFirst({
      where: { id: suggestionId, userId },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException('Sugestão de coleção não encontrada.');
    }

    const updated = await this.prisma.smartCollectionSuggestion.updateMany({
      where: { id: suggestionId, userId, status: 'PENDING' },
      data: {
        status: 'DISMISSED',
        resolvedAt: new Date(),
      },
    });
    if (updated.count === 0) {
      throw new BadRequestException('Esta sugestão já foi resolvida.');
    }

    return { ok: true };
  }
}
