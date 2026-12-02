'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bell, BellOff, BellRing, Bookmark, Calendar, CheckCircle2, Dices, MoreHorizontal, Plus, Trash2 } from 'lucide-react';
import { MarkWatchedModal } from '@/components/content/MarkWatchedModal';
import { libraryItemToContentCard } from '@/components/content/PosterCard';
import { QuickActionsSheet } from '@/components/content/QuickActionsSheet';
import { StreamingFilterBar } from '@/components/content/StreamingFilterBar';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/PageHeader';
import { LIBRARY_UPDATED_EVENT } from '@/components/layout/AppShell';
import { useAuth } from '@/context/AuthContext';
import {
  ApiError,
  activateReleaseAlert,
  deactivateReleaseAlert,
  getLibrary,
  getProviders,
  getReleaseAlerts,
  getTmdbBackdropUrl,
  getTmdbPosterUrl,
  updateLibraryItem,
} from '@/lib/api';
import type {
  ContentCardDto,
  ContentType,
  LibraryItemDto,
  LibrarySortBy,
  ReleaseAlertItemDto,
  StreamingProviderDto,
} from '@/lib/types';

type WatchlistTypeTab = 'ALL' | ContentType | 'ALERTS';

export default function WatchlistPage() {
  const { isAuthenticated, isLoading: authLoading, settings } = useAuth();

  const [typeTab, setTypeTab] = useState<WatchlistTypeTab>('ALL');
  const [sortBy, setSortBy] = useState<LibrarySortBy>('addedAt');
  const [providers, setProviders] = useState<StreamingProviderDto[]>([]);
  const [selectedProviderIds, setSelectedProviderIds] = useState<number[]>([]);
  const [items, setItems] = useState<LibraryItemDto[]>([]);
  const [total, setTotal] = useState(0);
  const [releaseAlerts, setReleaseAlerts] = useState<ReleaseAlertItemDto[]>([]);
  const [activeAlertIds, setActiveAlertIds] = useState<Set<number>>(() => new Set());
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [busyAlertId, setBusyAlertId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [pendingMarkWatched, setPendingMarkWatched] = useState<LibraryItemDto | null>(null);
  const [quickActionItem, setQuickActionItem] = useState<ContentCardDto | null>(null);

  useEffect(() => {
    let active = true;
    if (typeof getProviders !== 'function') return () => { active = false; };
    void getProviders()
      .then((list) => {
        if (active) setProviders(list);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const savedStreamingIds = useMemo(
    () => (settings?.streamingProviders ?? []).map((sp) => sp.providerId),
    [settings],
  );

  const loadWatchlist = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    setError(null);
    try {
      const [res, alertsRes] = await Promise.all([
        getLibrary({
          tab: 'wishlist',
          type: typeTab === 'MOVIE' || typeTab === 'SERIES' ? typeTab : undefined,
          sortBy,
          order: sortBy === 'title' ? 'asc' : 'desc',
          page: 1,
          limit: 48,
          providerIds: selectedProviderIds.length > 0 ? selectedProviderIds : undefined,
        }),
        typeof getReleaseAlerts === 'function' ? getReleaseAlerts().catch(() => []) : Promise.resolve([]),
      ]);
      setItems(res.items ?? []);
      setTotal(res.total ?? res.items.length);
      const loadedAlerts = Array.isArray(alertsRes) ? alertsRes : [];
      setReleaseAlerts(loadedAlerts);
      setActiveAlertIds(new Set(loadedAlerts.map((entry) => entry.contentId)));
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível carregar sua Watchlist.',
      );
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, typeTab, sortBy, selectedProviderIds]);

  useEffect(() => {
    void loadWatchlist();
  }, [loadWatchlist]);

  const counts = useMemo(() => {
    const movies = items.filter((item) => item.content.type === 'MOVIE').length;
    const series = items.filter((item) => item.content.type === 'SERIES').length;
    return {
      all: typeTab === 'ALL' ? total : items.length,
      movies,
      series,
      alerts: activeAlertIds.size,
    };
  }, [items, total, typeTab, activeAlertIds]);

  const wishlistIdSet = useMemo(() => new Set(items.map((item) => item.content.id)), [items]);

  async function handleToggleAlert(contentId: number, title: string) {
    setBusyAlertId(contentId);
    setError(null);
    const currentlyActive = activeAlertIds.has(contentId);
    try {
      if (currentlyActive) {
        await deactivateReleaseAlert(contentId);
        setActiveAlertIds((prev) => {
          const next = new Set(prev);
          next.delete(contentId);
          return next;
        });
        setFeedback(`Alerta de lançamento desativado para "${title}".`);
      } else {
        await activateReleaseAlert(contentId);
        setActiveAlertIds((prev) => {
          const next = new Set(prev);
          next.add(contentId);
          return next;
        });
        setFeedback(`Alerta de lançamento ativado para "${title}".`);
      }
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível atualizar o alerta de lançamento.',
      );
    } finally {
      setBusyAlertId(null);
    }
  }

  const featuredCards = useMemo(() => items.slice(0, 3), [items]);
  const savedForLater = useMemo(() => items.slice(3), [items]);

  async function handleConfirmWatched(liked: boolean) {
    if (!pendingMarkWatched) return;
    const item = pendingMarkWatched;
    setBusyId(item.content.id);
    setError(null);
    try {
      await updateLibraryItem(item.content.id, {
        isWatched: true,
        liked,
        inWishlist: false,
      });
      setPendingMarkWatched(null);
      setFeedback(`"${item.content.title}" marcado como assistido (${liked ? 'Gostei' : 'Não gostei'}).`);
      window.dispatchEvent(new Event(LIBRARY_UPDATED_EVENT));
      await loadWatchlist();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível atualizar o título.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleRemoveFromWatchlist(item: LibraryItemDto) {
    setBusyId(item.content.id);
    setError(null);
    try {
      await updateLibraryItem(item.content.id, { inWishlist: false });
      setFeedback(`"${item.content.title}" removido da Watchlist.`);
      window.dispatchEvent(new Event(LIBRARY_UPDATED_EVENT));
      await loadWatchlist();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível remover da Watchlist.');
    } finally {
      setBusyId(null);
    }
  }

  if (authLoading) {
    return (
      <div className="space-y-6">
        <div className="h-24 animate-pulse rounded-[8px] bg-[var(--bg-elevated)]" />
        <div className="grid gap-6 md:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-96 animate-pulse rounded-[8px] bg-[var(--bg-elevated)]" />
          ))}
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="AINDA HÁ TANTO PARA VER"
          title="Watchlist"
          subtitle="Uma boa história guardada para o momento certo."
        />
        <div className="rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] p-6 space-y-4">
          <p className="text-[14px] text-[var(--text-muted)]">
            Entre na sua conta para organizar os filmes e séries que você quer assistir depois.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/login"
              className="rounded-[6px] bg-[var(--primary)] px-5 py-2.5 text-[13px] font-bold text-[var(--primary-foreground)] hover:bg-[var(--primary-hover)]"
            >
              Entrar
            </Link>
            <Link
              href="/cadastro"
              className="rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-5 py-2.5 text-[13px] font-semibold text-[var(--text)]"
            >
              Criar conta
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="AINDA HÁ TANTO PARA VER"
        title="Watchlist"
        subtitle="Uma boa história guardada para o momento certo."
        actions={
          <>
            <Link
              href="/sorteio"
              className="inline-flex h-[42px] items-center gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-4 text-[12px] font-bold text-[var(--text)] transition-colors hover:border-[var(--gold)]/45"
            >
              <Dices className="h-4 w-4 text-[var(--gold)]" aria-hidden="true" />
              <span>Sortear</span>
            </Link>
            <Link
              href="/busca"
              className="inline-flex h-[42px] items-center gap-2 rounded-[6px] bg-[var(--primary)] px-4 text-[12px] font-bold text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Adicionar título</span>
            </Link>
          </>
        }
      />

      {error ? <AlertBanner variant="error" message={error} /> : null}
      {feedback ? <AlertBanner variant="success" message={feedback} /> : null}

      {/* Abas underline estilo Figma 05 */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)]">
        <div className="flex flex-wrap items-center gap-6 sm:gap-8" role="tablist" aria-label="Filtrar Watchlist">
          {(
            [
              { id: 'ALL', label: `Todos · ${typeTab === 'ALL' ? total : counts.all}` },
              { id: 'MOVIE', label: `Filmes${typeTab === 'ALL' ? ` · ${counts.movies}` : ''}` },
              { id: 'SERIES', label: `Séries${typeTab === 'ALL' ? ` · ${counts.series}` : ''}` },
            ] as const
          ).map((tab) => {
            const active = typeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTypeTab(tab.id)}
                className={`relative pb-3.5 text-[12px] transition-colors ${
                  active
                    ? 'font-bold text-[var(--text)]'
                    : 'font-normal text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                {tab.label}
                {active ? (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[2px] bg-[var(--primary)]"
                  />
                ) : null}
              </button>
            );
          })}
          <button
            type="button"
            role="tab"
            aria-selected={typeTab === 'ALERTS'}
            onClick={() => setTypeTab('ALERTS')}
            className={`relative inline-flex items-center gap-1.5 pb-3.5 text-[12px] transition-colors ${
              typeTab === 'ALERTS'
                ? 'font-bold text-[var(--text)]'
                : 'font-normal text-[var(--text-muted)] hover:text-[var(--text)]'
            }`}
          >
            <Bell className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
            <span>Alertas de lançamento · {counts.alerts}</span>
            {typeTab === 'ALERTS' ? (
              <span
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-[2px] bg-[var(--primary)]"
              />
            ) : null}
          </button>
        </div>

        {typeTab !== 'ALERTS' ? (
          <label className="mb-2 flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
            <span>Ordenar:</span>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as LibrarySortBy)}
              className="rounded-[5px] border border-[var(--border)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] text-[var(--text)] focus:border-[var(--gold)] focus:outline-none"
            >
              <option value="addedAt">Adicionados recentemente</option>
              <option value="popularity">Mais populares</option>
              <option value="title">Ordem alfabética</option>
              <option value="releaseDate">Lançamento</option>
            </select>
          </label>
        ) : null}
      </div>

      {typeTab !== 'ALERTS' && providers.length > 0 ? (
        <div className="rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] p-4">
          <StreamingFilterBar
            providers={providers}
            selectedProviderIds={selectedProviderIds}
            myProviderIds={savedStreamingIds}
            onChange={setSelectedProviderIds}
            label="Filtrar Watchlist por streaming (BR)"
            compact
          />
        </div>
      ) : null}

      {typeTab === 'ALERTS' ? (
        loading && releaseAlerts.length === 0 ? (
          <div className="grid gap-4 md:grid-cols-2">
            {[1, 2, 3].map((idx) => (
              <div key={idx} className="h-36 animate-pulse rounded-[8px] bg-[var(--bg-elevated)]" />
            ))}
          </div>
        ) : releaseAlerts.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] px-6 py-14 text-center">
            <Bell className="h-8 w-8 text-[var(--gold)]" aria-hidden="true" />
            <h2 className="mt-3 font-display text-[28px] font-medium text-[var(--text)]">
              Nenhum alerta de lançamento ativo
            </h2>
            <p className="mt-1 max-w-md text-[13px] text-[var(--text-muted)]">
              Ative o sininho nos detalhes de filmes e séries futuros para acompanhar suas datas de estreia por aqui.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                href="/busca?sort=releaseDate"
                className="rounded-[6px] bg-[var(--primary)] px-5 py-2.5 text-[12px] font-bold text-[var(--primary-foreground)]"
              >
                Explorar próximos lançamentos
              </Link>
            </div>
          </div>
        ) : (
          <section className="space-y-5">
            <div className="flex flex-wrap items-baseline justify-between gap-4">
              <div>
                <h2 className="font-display text-[28px] font-medium leading-tight text-[var(--text)]">
                  Títulos com alerta de lançamento
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Acompanhe a data prevista e ative ou desative notificações de estreia diretamente no card.
                </p>
              </div>
              <Badge className="border-[var(--primary)]/40 text-[var(--gold)]">{counts.alerts} ativo(s)</Badge>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              {releaseAlerts.map((alert) => {
                const isActive = activeAlertIds.has(alert.contentId);
                const isBusy = busyAlertId === alert.contentId;
                const formattedRelease = alert.content.releaseDate
                  ? new Intl.DateTimeFormat('pt-BR', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                    }).format(new Date(`${alert.content.releaseDate.slice(0, 10)}T12:00:00Z`))
                  : 'Data a definir';
                return (
                  <article
                    key={alert.contentId}
                    className={`flex items-center justify-between gap-4 rounded-[8px] border p-4 transition-opacity ${
                      isActive
                        ? 'border-[var(--border)] bg-[var(--bg-elevated)]'
                        : 'border-dashed border-[var(--border)] bg-[var(--bg-elevated)]/60 opacity-80'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-4">
                      <Link href={`/conteudo/${alert.contentId}`} className="shrink-0">
                        <img
                          src={getTmdbPosterUrl(alert.content.posterPath, 'w342')}
                          alt={`Pôster de ${alert.content.title}`}
                          className="h-[94px] w-[64px] rounded-[4px] border border-[var(--border)] object-cover"
                        />
                      </Link>
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge>{alert.content.type === 'SERIES' ? 'Série' : 'Filme'}</Badge>
                          {wishlistIdSet.has(alert.contentId) ? (
                            <Badge className="border-[var(--primary)]/40 text-[var(--gold)]">Na Watchlist</Badge>
                          ) : null}
                        </div>
                        <Link
                          href={`/conteudo/${alert.contentId}`}
                          className="block truncate text-[16px] font-semibold text-[var(--text)] hover:text-[var(--gold)]"
                        >
                          {alert.content.title}
                        </Link>
                        <p className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                          <Calendar className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
                          <span>Estreia prevista: {formattedRelease}</span>
                        </p>
                      </div>
                    </div>

                    <Button
                      type="button"
                      variant={isActive ? 'secondary' : 'ghost'}
                      disabled={isBusy}
                      aria-pressed={isActive}
                      onClick={() => void handleToggleAlert(alert.contentId, alert.content.title)}
                      className="h-9 shrink-0 px-3 text-xs"
                    >
                      {isActive ? (
                        <>
                          <BellRing className="mr-1.5 h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
                          Alerta ativo
                        </>
                      ) : (
                        <>
                          <BellOff className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                          Reativar
                        </>
                      )}
                    </Button>
                  </article>
                );
              })}
            </div>
          </section>
        )
      ) : loading && items.length === 0 ? (
        <div className="grid gap-6 md:grid-cols-3">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div key={idx} className="h-[400px] animate-pulse rounded-[8px] bg-[var(--bg-elevated)]" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] px-6 py-14 text-center">
          <Bookmark className="h-8 w-8 text-[var(--gold)]" aria-hidden="true" />
          <h2 className="mt-3 font-display text-[28px] font-medium text-[var(--text)]">
            {selectedProviderIds.length > 0
              ? 'Nenhum título salvo neste streaming'
              : 'Sua Watchlist está livre'}
          </h2>
          <p className="mt-1 max-w-md text-[13px] text-[var(--text-muted)]">
            {selectedProviderIds.length > 0
              ? 'Nenhum título da sua Watchlist tem disponibilidade confirmada na Watchmode para os streamings selecionados.'
              : 'Guarde filmes e séries interessantes pela Descoberta ou pela Busca para encontrá-los rapidamente aqui.'}
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            {selectedProviderIds.length > 0 ? (
              <Button variant="secondary" onClick={() => setSelectedProviderIds([])}>
                Limpar filtro de streaming
              </Button>
            ) : null}
            <Link
              href="/descoberta"
              className="rounded-[6px] bg-[var(--primary)] px-5 py-2.5 text-[12px] font-bold text-[var(--primary-foreground)]"
            >
              Explorar Descoberta
            </Link>
            <Link
              href="/busca"
              className="rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-5 py-2.5 text-[12px] font-bold text-[var(--text)]"
            >
              Buscar no catálogo
            </Link>
          </div>
        </div>
      ) : (
        <>
          {/* Seção principal: Para a sua próxima sessão (cards com imagem wide + Já assisti / Remover) */}
          <section className="space-y-5">
            <div className="flex items-baseline justify-between gap-4">
              <h2 className="font-display text-[31px] font-medium leading-tight text-[var(--text)]">
                Para a sua próxima sessão
              </h2>
              <Badge>{total} na fila</Badge>
            </div>

            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {featuredCards.map((item) => {
                const isBusy = busyId === item.content.id;
                const heroImg =
                  getTmdbBackdropUrl(item.content.backdropPath, 'w780') ||
                  getTmdbPosterUrl(item.content.posterPath, 'w500');
                return (
                  <article
                    key={item.content.id}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setQuickActionItem(libraryItemToContentCard(item));
                    }}
                    className="relative flex flex-col overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--bg-elevated)]"
                  >
                    <div className="relative">
                      <Link href={`/conteudo/${item.content.id}`} className="block overflow-hidden">
                        <img
                          src={heroImg}
                          alt={`Imagem de ${item.content.title}`}
                          className="h-[225px] w-full object-cover transition-transform duration-300 hover:scale-[1.03]"
                        />
                      </Link>
                      <button
                        type="button"
                        aria-label={`Ações rápidas para ${item.content.title}`}
                        onClick={() => setQuickActionItem(libraryItemToContentCard(item))}
                        className="absolute left-2.5 top-2.5 inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#0b101b]/75 text-white backdrop-blur-sm hover:bg-[var(--primary)]"
                      >
                        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                    <div className="flex flex-1 flex-col justify-between space-y-4 p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <Link
                            href={`/conteudo/${item.content.id}`}
                            className="font-display line-clamp-1 text-[25px] font-medium leading-snug text-[var(--text)] hover:text-[var(--gold)]"
                          >
                            {item.content.title}
                          </Link>
                          <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                            {[
                              item.content.releaseYear ?? '—',
                              item.content.genres[0]?.name ||
                                (item.content.type === 'SERIES' ? 'Série' : 'Filme'),
                            ].join(' · ')}
                          </p>
                        </div>
                        {(activeAlertIds.has(item.content.id) ||
                          ['RUMORED', 'PLANNED', 'IN_PRODUCTION', 'POST_PRODUCTION'].includes(
                            item.content.status,
                          )) ? (
                          <button
                            type="button"
                            disabled={busyAlertId === item.content.id}
                            aria-label={
                              activeAlertIds.has(item.content.id)
                                ? `Desativar alerta de ${item.content.title}`
                                : `Ativar alerta de ${item.content.title}`
                            }
                            aria-pressed={activeAlertIds.has(item.content.id)}
                            onClick={() => void handleToggleAlert(item.content.id, item.content.title)}
                            className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-colors ${
                              activeAlertIds.has(item.content.id)
                                ? 'border-[var(--primary)] bg-[var(--primary)]/15 text-[var(--gold)]'
                                : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                            }`}
                          >
                            {activeAlertIds.has(item.content.id) ? (
                              <BellRing className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <Bell className="h-4 w-4" aria-hidden="true" />
                            )}
                          </button>
                        ) : null}
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <Button
                          variant="primary"
                          disabled={isBusy}
                          onClick={() => setPendingMarkWatched(item)}
                          className="h-[42px] text-[12px]"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Já assisti
                        </Button>
                        <Button
                          variant="secondary"
                          disabled={isBusy}
                          onClick={() => void handleRemoveFromWatchlist(item)}
                          className="h-[42px] text-[12px]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Remover
                        </Button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          {/* Seção secundária: Guardados para depois */}
          {savedForLater.length > 0 ? (
            <section className="space-y-5">
              <h2 className="font-display text-[28px] font-medium text-[var(--text)]">
                Guardados para depois
              </h2>

              <div className="grid gap-5 md:grid-cols-2">
                {savedForLater.map((item) => {
                  const isBusy = busyId === item.content.id;
                  return (
                    <article
                      key={item.content.id}
                      className="flex items-center justify-between gap-4 rounded-[7px] border border-[var(--border)]/70 bg-[var(--bg-elevated)] p-4"
                    >
                      <div className="flex min-w-0 items-center gap-4">
                        <Link href={`/conteudo/${item.content.id}`} className="shrink-0">
                          <img
                            src={getTmdbPosterUrl(item.content.posterPath, 'w342')}
                            alt={`Pôster de ${item.content.title}`}
                            className="h-[94px] w-[64px] rounded-[4px] border border-[var(--border)] object-cover"
                          />
                        </Link>
                        <div className="min-w-0 space-y-1">
                          <Link
                            href={`/conteudo/${item.content.id}`}
                            className="block truncate text-[16px] font-semibold text-[var(--text)] hover:text-[var(--gold)]"
                          >
                            {item.content.title}
                          </Link>
                          <p className="truncate text-[11px] text-[var(--text-muted)]">
                            {[
                              item.content.releaseYear ?? '—',
                              item.content.genres[0]?.name || 'Catálogo',
                            ].join(' · ')}
                          </p>
                          <p className="text-[10px] font-medium text-[var(--gold)]">
                            Assistir mais tarde
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-col items-end gap-2 sm:flex-row sm:items-center">
                        {(activeAlertIds.has(item.content.id) ||
                          ['RUMORED', 'PLANNED', 'IN_PRODUCTION', 'POST_PRODUCTION'].includes(
                            item.content.status,
                          )) ? (
                          <button
                            type="button"
                            disabled={busyAlertId === item.content.id}
                            aria-label={
                              activeAlertIds.has(item.content.id)
                                ? `Desativar alerta de ${item.content.title}`
                                : `Ativar alerta de ${item.content.title}`
                            }
                            aria-pressed={activeAlertIds.has(item.content.id)}
                            onClick={() => void handleToggleAlert(item.content.id, item.content.title)}
                            className={`inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${
                              activeAlertIds.has(item.content.id)
                                ? 'border-[var(--primary)] bg-[var(--primary)]/15 text-[var(--gold)]'
                                : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                            }`}
                          >
                            {activeAlertIds.has(item.content.id) ? (
                              <BellRing className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                          </button>
                        ) : null}
                        <Button
                          variant="primary"
                          disabled={isBusy}
                          onClick={() => setPendingMarkWatched(item)}
                          className="px-3 py-1.5 text-[11px]"
                        >
                          Já assisti
                        </Button>
                        <Button
                          variant="ghost"
                          disabled={isBusy}
                          onClick={() => void handleRemoveFromWatchlist(item)}
                          className="px-3 py-1.5 text-[11px]"
                        >
                          Remover
                        </Button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ) : null}
        </>
      )}

      <MarkWatchedModal
        open={Boolean(pendingMarkWatched)}
        title={pendingMarkWatched?.content.title ?? ''}
        isSubmitting={busyId !== null}
        onClose={() => setPendingMarkWatched(null)}
        onConfirm={(liked) => void handleConfirmWatched(liked)}
      />

      <QuickActionsSheet
        open={Boolean(quickActionItem)}
        onClose={() => setQuickActionItem(null)}
        item={quickActionItem}
        onItemUpdated={() => void loadWatchlist()}
        onHidden={() => void loadWatchlist()}
      />
    </div>
  );
}
