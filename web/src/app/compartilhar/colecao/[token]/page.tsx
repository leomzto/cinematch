'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { Calendar, Check, Copy, ExternalLink, FolderPlus, Lock, Star } from 'lucide-react';
import { CollectionCoverPreview } from '@/components/collections/CollectionCoverPreview';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { BrAgeBadge } from '@/components/ui/BrAgeBadge';
import { Card } from '@/components/ui/Card';
import { useAuth } from '@/context/AuthContext';
import {
  ApiError,
  addCollectionItem,
  createCollection,
  getSharedCollection,
  getTmdbPosterUrl,
} from '@/lib/api';
import type { SharedCollectionDto } from '@/lib/types';

export default function SharedCollectionPage() {
  const params = useParams<{ token: string }>();
  const router = useRouter();
  const token = params?.token ?? '';
  const { isAuthenticated } = useAuth();

  const [collection, setCollection] = useState<SharedCollectionDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [cloning, setCloning] = useState(false);
  const [cloneError, setCloneError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setError('Link de compartilhamento inválido.');
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    getSharedCollection(token)
      .then((res) => {
        if (!cancelled) {
          setCollection(res);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError
              ? err.message
              : 'Esta coleção compartilhada não foi encontrada ou o link foi revogado.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  const sortedItems = useMemo(() => {
    const list = collection?.items ?? [];
    return [...list].sort((a, b) => {
      if (a.position !== null && b.position !== null) return a.position - b.position;
      if (a.position !== null) return -1;
      if (b.position !== null) return 1;
      return a.addedAt.localeCompare(b.addedAt);
    });
  }, [collection]);

  const previewPosters = useMemo(
    () =>
      sortedItems
        .map((i) => i.content.posterPath)
        .filter((p): p is string => Boolean(p))
        .slice(0, 4),
    [sortedItems],
  );

  if (loading) {
    return (
      <Card className="py-12 text-center text-sm text-[var(--text-muted)]">
        Carregando coleção compartilhada...
      </Card>
    );
  }

  if (error || !collection) {
    return (
      <div className="mx-auto max-w-xl space-y-4">
        <AlertBanner
          variant="error"
          message={error ?? 'Coleção compartilhada indisponível.'}
        />
        <Link
          href="/"
          className="inline-flex rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-2 text-sm font-medium text-[var(--text)] hover:border-[var(--primary)]/60"
        >
          Ir para o início do Claquet
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <Card className="space-y-4">
        <div className="flex flex-col gap-6 md:flex-row">
          <CollectionCoverPreview
            name={collection.name}
            coverUrl={collection.coverUrl}
            previewPosters={previewPosters}
            className="h-48 w-full shrink-0 md:w-72"
          />

          <div className="min-w-0 flex-1 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge className="border-[var(--primary)]/40 text-[var(--primary)]">
                <Lock className="mr-1 h-3 w-3" aria-hidden="true" />
                Coleção compartilhada (somente leitura)
              </Badge>
              <Badge>{collection.kind === 'SMART' ? 'SMART' : 'Manual'}</Badge>
              <Badge>
                {collection.itemCount} {collection.itemCount === 1 ? 'título' : 'títulos'}
              </Badge>
            </div>

            <h1 className="font-display text-3xl font-semibold tracking-[-0.015em] text-[var(--text)] sm:text-4xl">
              {collection.name}
            </h1>

            {collection.description ? (
              <p className="text-sm leading-relaxed text-[var(--text-muted)]">
                {collection.description}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  if (typeof window !== 'undefined' && navigator.clipboard?.writeText) {
                    void navigator.clipboard
                      .writeText(window.location.href)
                      .then(() => {
                        setCopiedLink(true);
                        window.setTimeout(() => setCopiedLink(false), 2000);
                      })
                      .catch(() => {
                        setCloneError('Não foi possível copiar o link.');
                      });
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-1.5 text-xs font-semibold text-[var(--text)] hover:border-[var(--primary)]/60"
              >
                {copiedLink ? <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                {copiedLink ? 'Link copiado' : 'Copiar link'}
              </button>
              {isAuthenticated ? (
                <button
                  type="button"
                  disabled={cloning}
                  onClick={() => {
                    if (!collection || cloning) return;
                    setCloning(true);
                    setCloneError(null);
                    const allIds = sortedItems.map((it) => it.content.id);
                    const baseName = collection.name.trim().slice(0, 112);
                    void createCollection({
                      name: `${baseName} (Cópia)`,
                      description: collection.description ?? undefined,
                      kind: 'MANUAL',
                      initialContentIds: allIds.slice(0, 200),
                    })
                      .then(async (created) => {
                        for (let i = 200; i < allIds.length; i += 200) {
                          const chunk = allIds.slice(i, i + 200);
                          await Promise.all(chunk.map((cid) => addCollectionItem(created.id, cid)));
                        }
                        router.push(`/colecoes/${created.id}`);
                      })
                      .catch((err) => {
                        setCloneError(
                          err instanceof ApiError
                            ? err.message
                            : 'Não foi possível clonar esta coleção agora.',
                        );
                      })
                      .finally(() => setCloning(false));
                  }}
                  className="inline-flex items-center gap-1.5 rounded-[8px] border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-60"
                >
                  <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  {cloning ? 'Clonando...' : 'Clonar coleção'}
                </button>
              ) : null}
              <Link
                href="/colecoes"
                className="inline-flex items-center gap-1.5 rounded-[8px] bg-[var(--primary)] px-3 py-1.5 text-xs font-semibold text-[var(--primary-foreground)] hover:bg-[var(--primary-hover)]"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                Abrir no Claquet
              </Link>
            </div>
            {cloneError ? <AlertBanner variant="error" message={cloneError} /> : null}
          </div>
        </div>
      </Card>

      {sortedItems.length === 0 ? (
        <Card className="py-12 text-center text-sm text-[var(--text-muted)]">
          Esta coleção ainda não possui títulos listados.
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {sortedItems.map((entry, idx) => {
            const c = entry.content;
            const displayPosition = entry.position !== null ? entry.position + 1 : idx + 1;
            return (
              <Card key={`${c.id}-${idx}`} className="flex flex-col gap-3 p-4">
                <div className="flex gap-3">
                  <img
                    src={getTmdbPosterUrl(c.posterPath, 'w342')}
                    alt={`Pôster de ${c.title}`}
                    loading="lazy"
                    decoding="async"
                    className="h-32 w-22 shrink-0 rounded-[6px] border border-[var(--border)] object-cover"
                  />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-md bg-[var(--primary)]/15 px-1.5 py-0.5 text-[11px] font-bold text-[var(--primary)]">
                        #{displayPosition}
                      </span>
                      <Badge>{c.type === 'MOVIE' ? 'Filme' : 'Série'}</Badge>
                      <BrAgeBadge age={c.effectiveBrAge} />
                    </div>

                    <Link
                      href={`/conteudo/${c.id}`}
                      className="block line-clamp-2 text-sm font-bold text-[var(--text)] hover:text-[var(--primary)]"
                    >
                      {c.title}
                    </Link>

                    <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                      {c.releaseYear ? (
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                          {c.releaseYear}
                        </span>
                      ) : null}
                      {c.tmdbRating !== null && c.tmdbRating !== undefined ? (
                        <span className="inline-flex items-center gap-1 font-medium text-[var(--text)]">
                          <Star
                            className="h-3.5 w-3.5 fill-amber-400 text-amber-400"
                            aria-hidden="true"
                          />
                          {c.tmdbRating.toFixed(1)}
                        </span>
                      ) : null}
                    </div>

                    {c.genres?.length > 0 ? (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {c.genres.slice(0, 3).map((g) => (
                          <span
                            key={g.id}
                            className="rounded-md bg-[var(--bg-muted)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]"
                          >
                            {g.name}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>

                {c.overview ? (
                  <p className="line-clamp-3 text-xs leading-relaxed text-[var(--text-muted)]">
                    {c.overview}
                  </p>
                ) : null}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
