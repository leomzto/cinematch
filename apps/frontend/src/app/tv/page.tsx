'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useClerk } from '@clerk/nextjs';
import {
  Bookmark,
  BookmarkCheck,
  Check,
  Film,
  Loader2,
  LogIn,
  Play,
  Popcorn,
  QrCode,
  RefreshCw,
  Search,
  ThumbsDown,
  ThumbsUp,
  Tv,
  User,
  X,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import {
  getCinestreamCatalog,
  type CinestreamCatalogItem,
  type CinestreamCatalogShelf,
} from '@/lib/cinestream-api';
import { apiRequest } from '@/lib/api';

const TV_STREAMING_SERVICES = [
  {
    catalogId: 'streaming.nfx',
    name: 'Netflix',
    logoUrl: 'https://image.tmdb.org/t/p/w92/pbpMk2JmcoNnQwx5JGpXngfoWtp.jpg',
  },
  {
    catalogId: 'streaming.amp',
    name: 'Prime Video',
    logoUrl: 'https://image.tmdb.org/t/p/w92/pvske1MyAoymrs5bguRfVqYiM9a.jpg',
  },
  {
    catalogId: 'streaming.dnp',
    name: 'Disney+',
    logoUrl: 'https://image.tmdb.org/t/p/w92/97yvRBw1GzX7fXprcF80er19ot.jpg',
  },
  {
    catalogId: 'streaming.hbm',
    name: 'HBO Max',
    logoUrl: 'https://image.tmdb.org/t/p/w92/jbe4gVSfRlbPTdESXhEKpornsfu.jpg',
  },
  {
    catalogId: 'streaming.atp',
    name: 'Apple TV+',
    logoUrl: 'https://image.tmdb.org/t/p/w92/2E03IAZsX4ZaUqM7tXlctEPMGWS.jpg',
  },
  {
    catalogId: 'streaming.pmp',
    name: 'Paramount+',
    logoUrl: 'https://image.tmdb.org/t/p/w92/h5DcR0J2EESLitnhR8xLG1QymTE.jpg',
  },
  {
    catalogId: 'streaming.gop',
    name: 'Globoplay',
    logoUrl: 'https://image.tmdb.org/t/p/w92/7rwgEs15tFwyR9NPQ5vpzxTj19Q.jpg',
  },
  {
    catalogId: 'streaming.cru',
    name: 'Crunchyroll',
    logoUrl: 'https://image.tmdb.org/t/p/w92/fzN5Jok5Ig1eJ7gyNGoMhnLSCfh.jpg',
  },
];

function getPosterUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  if (/^https?:\/\//i.test(path)) return path;
  return `https://image.tmdb.org/t/p/w342${path.startsWith('/') ? path : `/${path}`}`;
}

export default function ClaquetTvPage() {
  const router = useRouter();
  const clerk = useClerk();
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();

  const [activeTab, setActiveTab] = useState<'stream' | 'profile'>('stream');
  const [mediaType, setMediaType] = useState<'ALL' | 'MOVIE' | 'SERIES'>('ALL');
  const [selectedStreamingId, setSelectedStreamingId] = useState<string | undefined>(undefined);
  const [searchInput, setSearchInput] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [shelves, setShelves] = useState<CinestreamCatalogShelf[]>([]);
  const [loading, setLoading] = useState(true);

  // Login simplificado na TV (QR Code + código de 6 dígitos)
  const [pairModalOpen, setPairModalOpen] = useState(false);
  const [pairCode, setPairCode] = useState<string | null>(null);
  const [pairUrl, setPairUrl] = useState<string | null>(null);
  const [pairStatus, setPairStatus] = useState<'idle' | 'loading' | 'waiting' | 'signing_in' | 'error'>('idle');
  const [pairError, setPairError] = useState<string | null>(null);

  const startTvPairing = useCallback(async () => {
    setPairStatus('loading');
    setPairError(null);
    try {
      const res = await apiRequest<{ code: string; pairUrl: string; expiresInSeconds: number }>(
        '/auth/tv-pair/start',
        { method: 'POST' },
      );
      setPairCode(res.code);
      setPairUrl(res.pairUrl);
      setPairStatus('waiting');
    } catch {
      setPairStatus('error');
      setPairError('Não foi possível gerar o código agora. Tente novamente.');
    }
  }, []);

  useEffect(() => {
    if (!pairModalOpen || pairStatus !== 'waiting' || !pairCode) return undefined;
    let cancelled = false;
    const interval = setInterval(async () => {
      try {
        const res = await apiRequest<{ status: 'pending' | 'approved' | 'expired'; signInToken?: string }>(
          `/auth/tv-pair/status?code=${encodeURIComponent(pairCode)}`,
        );
        if (cancelled) return;
        if (res.status === 'expired') {
          setPairStatus('error');
          setPairError('Código expirado. Gere um novo código.');
          return;
        }
        if (res.status === 'approved' && res.signInToken) {
          setPairStatus('signing_in');
          clearInterval(interval);
          try {
            const signInAttempt = await clerk.client?.signIn.create({
              strategy: 'ticket',
              ticket: res.signInToken,
            });
            if (signInAttempt?.createdSessionId) {
              await clerk.setActive({ session: signInAttempt.createdSessionId });
              setPairModalOpen(false);
              window.location.reload();
            } else {
              setPairStatus('error');
              setPairError('Sessão não pôde ser ativada. Tente novamente.');
            }
          } catch {
            setPairStatus('error');
            setPairError('Erro ao concluir login na TV. Tente novamente.');
          }
        }
      } catch {
        // Ignore transient poll errors
      }
    }, 2500);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [pairModalOpen, pairStatus, pairCode, clerk]);

  // Modal de ações rápidas do título selecionado (Assistir, Watchlist, Gostei/Não gostei, Baldes de pipoca)
  const [selectedItem, setSelectedItem] = useState<CinestreamCatalogItem | null>(null);
  const [ratingBuckets, setRatingBuckets] = useState<number>(4);
  const [likedState, setLikedState] = useState<boolean | null>(null);
  const [inWatchlist, setInWatchlist] = useState(false);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [savingAction, setSavingAction] = useState(false);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getCinestreamCatalog({
        type: mediaType,
        q: appliedQuery || undefined,
        streamingCatalogId: selectedStreamingId,
        source: 'tmdb',
      });
      if (appliedQuery && res.searchResults?.length) {
        setShelves([
          {
            id: 'tv-search-results',
            title: `Resultados para "${appliedQuery}"`,
            items: res.searchResults,
          },
        ]);
      } else {
        setShelves(res.shelves ?? []);
      }
    } catch {
      setShelves([]);
    } finally {
      setLoading(false);
    }
  }, [mediaType, appliedQuery, selectedStreamingId]);

  useEffect(() => {
    if (activeTab === 'stream') {
      void loadCatalog();
    }
  }, [activeTab, loadCatalog]);

  // Suporte à tecla Escape / Backspace do controle remoto para fechar modal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.key === 'Escape' || e.key === 'Backspace') && selectedItem) {
        if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
        e.preventDefault();
        setSelectedItem(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedItem]);

  const handleOpenItem = (item: CinestreamCatalogItem) => {
    setSelectedItem(item);
    setActionMessage(null);
    setLikedState(null);
    setRatingBuckets(4);
    setInWatchlist(false);
  };

  const handleToggleWatchlist = async () => {
    if (!selectedItem || !isAuthenticated) return;
    setSavingAction(true);
    setActionMessage(null);
    try {
      if (!inWatchlist) {
        await apiRequest(`/watchlist/${selectedItem.id}`, { method: 'POST' });
        setInWatchlist(true);
        setActionMessage('Adicionado à sua Watchlist!');
      } else {
        await apiRequest(`/watchlist/${selectedItem.id}`, { method: 'DELETE' });
        setInWatchlist(false);
        setActionMessage('Removido da sua Watchlist.');
      }
    } catch {
      setActionMessage('Não foi possível atualizar a Watchlist.');
    } finally {
      setSavingAction(false);
    }
  };

  const handleSaveWatchedRating = async (liked: boolean) => {
    if (!selectedItem || !isAuthenticated) return;
    setSavingAction(true);
    setActionMessage(null);
    setLikedState(liked);
    try {
      await apiRequest('/interactions', {
        method: 'POST',
        body: {
          contentId: selectedItem.id,
          status: 'WATCHED',
          liked,
          rating: ratingBuckets,
        },
      });
      setActionMessage(
        `Salvo como visto (${liked ? 'Gostei' : 'Não gostei'} · ${ratingBuckets} 🍿)!`,
      );
    } catch {
      setActionMessage('Não foi possível salvar sua avaliação.');
    } finally {
      setSavingAction(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#050811] text-white selection:bg-[#0064FF] selection:text-white">
      {/* Top TV Navigation Bar (10-foot UI, D-Pad focus rings) */}
      <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-4 border-b border-white/10 bg-[#070c1a]/95 px-6 py-4 backdrop-blur-md lg:px-12">
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#0064FF] text-white shadow-[0_0_24px_rgba(0,100,255,0.6)]">
              <Tv className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <p className="text-lg font-extrabold tracking-tight text-white">Claquet TV+</p>
              <p className="text-[11px] font-medium uppercase tracking-widest text-slate-400">
                Smart TV Edition
              </p>
            </div>
          </div>

          <nav aria-label="Menu Smart TV" className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('stream')}
              className={`rounded-xl px-4 py-2.5 text-sm font-bold transition-all focus:outline-none focus:ring-4 focus:ring-[#0064FF] ${
                activeTab === 'stream'
                  ? 'bg-[#0064FF] text-white shadow-lg'
                  : 'bg-white/5 text-slate-300 hover:bg-white/15'
              }`}
            >
              Catálogo
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('profile')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition-all focus:outline-none focus:ring-4 focus:ring-[#0064FF] ${
                activeTab === 'profile'
                  ? 'bg-[#0064FF] text-white shadow-lg'
                  : 'bg-white/5 text-slate-300 hover:bg-white/15'
              }`}
            >
              <User className="h-4 w-4" aria-hidden="true" />
              Perfil
            </button>
          </nav>
        </div>

        <div className="flex items-center gap-3">
          {activeTab === 'stream' ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setAppliedQuery(searchInput.trim());
              }}
              className="flex items-center gap-2"
            >
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Buscar filme ou série..."
                className="w-48 rounded-xl border border-white/15 bg-white/10 px-3.5 py-2 text-sm text-white placeholder:text-slate-400 focus:border-[#0064FF] focus:outline-none focus:ring-4 focus:ring-[#0064FF]/50 sm:w-64"
              />
              <button
                type="submit"
                aria-label="Buscar"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-[#0064FF] focus:outline-none focus:ring-4 focus:ring-[#0064FF]"
              >
                <Search className="h-4 w-4" aria-hidden="true" />
              </button>
            </form>
          ) : null}

          {!authLoading && !isAuthenticated ? (
            <button
              type="button"
              onClick={() => {
                setPairModalOpen(true);
                void startTvPairing();
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400 focus:outline-none focus:ring-4 focus:ring-emerald-300"
            >
              <QrCode className="h-4 w-4" aria-hidden="true" />
              Entrar com QR Code
            </button>
          ) : user ? (
            <span className="hidden rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-semibold text-slate-200 md:inline-block">
              {user.displayName || user.email}
            </span>
          ) : null}
        </div>
      </header>

      <main className="mx-auto max-w-[1600px] space-y-8 px-6 py-6 lg:px-12">
        {activeTab === 'profile' ? (
          <section className="mx-auto max-w-3xl space-y-6 rounded-2xl border border-white/10 bg-[#0b1224] p-8">
            <h1 className="text-2xl font-bold text-white">Sua Conta no Claquet TV+</h1>
            {isAuthenticated && user ? (
              <div className="space-y-5">
                <p className="text-sm text-slate-300">
                  Conectado como <strong className="text-white">{user.displayName || user.email}</strong>.
                  Suas avaliações em baldes de pipoca, Gostei/Não gostei e Watchlist ficam
                  sincronizados automaticamente entre a TV, o celular e o PC.
                </p>
                <div className="flex flex-wrap gap-3">
                  <Link
                    href="/watchlist"
                    className="inline-flex items-center gap-2 rounded-xl bg-[#0064FF] px-5 py-3 text-sm font-bold text-white focus:outline-none focus:ring-4 focus:ring-white"
                  >
                    <BookmarkCheck className="h-4 w-4" aria-hidden="true" />
                    Abrir Watchlist
                  </Link>
                  <Link
                    href="/historico"
                    className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-5 py-3 text-sm font-bold text-white focus:outline-none focus:ring-4 focus:ring-[#0064FF]"
                  >
                    <Film className="h-4 w-4" aria-hidden="true" />
                    Ver Histórico & Avaliações
                  </Link>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <p className="text-sm text-slate-300">
                  Faça login para sincronizar seu Continuar Assistindo, Watchlist e avaliações em
                  baldes de pipoca.
                </p>
                <Link
                  href="/login?redirect_url=/tv"
                  className="inline-flex items-center gap-2 rounded-xl bg-[#0064FF] px-6 py-3.5 text-base font-bold text-white focus:outline-none focus:ring-4 focus:ring-white"
                >
                  <LogIn className="h-5 w-5" aria-hidden="true" />
                  Entrar na minha conta Claquet
                </Link>
              </div>
            )}
          </section>
        ) : (
          <>
            {/* Filtros Tudo / Filmes / Séries + Serviços de Streaming */}
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2.5">
                {(
                  [
                    { id: 'ALL', label: 'Tudo' },
                    { id: 'MOVIE', label: 'Filmes' },
                    { id: 'SERIES', label: 'Séries' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setMediaType(opt.id)}
                    className={`rounded-xl px-5 py-2.5 text-sm font-bold transition-all focus:outline-none focus:ring-4 focus:ring-white ${
                      mediaType === opt.id
                        ? 'bg-white text-slate-950'
                        : 'bg-white/10 text-slate-200 hover:bg-white/20'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
                {appliedQuery ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchInput('');
                      setAppliedQuery('');
                    }}
                    className="rounded-xl border border-white/20 bg-white/5 px-4 py-2.5 text-xs font-semibold text-slate-200 focus:outline-none focus:ring-4 focus:ring-[#0064FF]"
                  >
                    Limpar busca: &ldquo;{appliedQuery}&rdquo;
                  </button>
                ) : null}
              </div>

              <div className="flex items-center gap-2.5 overflow-x-auto pb-2">
                <button
                  type="button"
                  onClick={() => setSelectedStreamingId(undefined)}
                  className={`shrink-0 rounded-xl border px-4 py-2.5 text-sm font-bold transition-all focus:outline-none focus:ring-4 focus:ring-white ${
                    !selectedStreamingId
                      ? 'border-[#0064FF] bg-[#0064FF] text-white'
                      : 'border-white/15 bg-white/5 text-slate-300 hover:bg-white/15'
                  }`}
                >
                  Todos os serviços
                </button>
                {TV_STREAMING_SERVICES.map((svc) => {
                  const active = selectedStreamingId === svc.catalogId;
                  return (
                    <button
                      key={svc.catalogId}
                      type="button"
                      onClick={() =>
                        setSelectedStreamingId((prev) =>
                          prev === svc.catalogId ? undefined : svc.catalogId,
                        )
                      }
                      className={`inline-flex shrink-0 items-center gap-2.5 rounded-xl border px-3.5 py-2 text-sm font-semibold transition-all focus:outline-none focus:ring-4 focus:ring-white ${
                        active
                          ? 'border-[#0064FF] bg-[#0064FF]/25 text-white'
                          : 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/15'
                      }`}
                    >
                      <img
                        src={svc.logoUrl}
                        alt={svc.name}
                        className="h-7 w-7 rounded-md object-cover"
                      />
                      <span>{svc.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Prateleiras de catálogo */}
            {loading ? (
              <div className="grid grid-cols-2 gap-5 sm:grid-cols-4 lg:grid-cols-6">
                {Array.from({ length: 12 }).map((_, i) => (
                  <div
                    key={i}
                    className="aspect-[2/3] animate-pulse rounded-2xl bg-white/10"
                  />
                ))}
              </div>
            ) : shelves.length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-white/5 p-10 text-center text-slate-300">
                Nenhum filme ou série encontrado para este filtro.
              </div>
            ) : (
              <div className="space-y-10">
                {shelves.map((shelf) => (
                  <section key={shelf.id} className="space-y-4">
                    <h2 className="text-xl font-bold tracking-tight text-white">
                      {shelf.title}
                    </h2>
                    <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-7">
                      {shelf.items.map((item) => {
                        const poster = getPosterUrl(item.posterPath);
                        return (
                          <button
                            key={`${shelf.id}-${item.id}`}
                            type="button"
                            onClick={() => handleOpenItem(item)}
                            className="group relative flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0d152a] text-left transition-transform duration-150 hover:scale-105 focus:z-10 focus:scale-105 focus:border-white focus:outline-none focus:ring-4 focus:ring-[#0064FF]"
                          >
                            <div className="aspect-[2/3] w-full bg-slate-900">
                              {poster ? (
                                <img
                                  src={poster}
                                  alt={item.title}
                                  className="h-full w-full object-cover"
                                  loading="lazy"
                                />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center text-xs text-slate-500">
                                  Sem capa
                                </div>
                              )}
                            </div>
                            <div className="p-2.5">
                              <p className="line-clamp-1 text-sm font-bold text-white">
                                {item.title}
                              </p>
                              <p className="text-xs text-slate-400">
                                {item.type === 'SERIES' ? 'Série' : 'Filme'}
                                {item.releaseYear ? ` · ${item.releaseYear}` : ''}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </>
        )}
      </main>

      {/* Modal de Login por QR Code / Código de 6 dígitos */}
      {pairModalOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Entrar na TV com QR Code"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-6 backdrop-blur-md"
          onClick={() => setPairModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg space-y-6 rounded-3xl border border-white/15 bg-[#0b1326] p-7 text-center shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-extrabold text-white">Entrar na Smart TV</h2>
              <button
                type="button"
                onClick={() => setPairModalOpen(false)}
                aria-label="Fechar"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20 focus:outline-none focus:ring-4 focus:ring-white"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {pairStatus === 'loading' || pairStatus === 'signing_in' ? (
              <div className="flex flex-col items-center gap-3 py-8">
                <Loader2 className="h-8 w-8 animate-spin text-[#0064FF]" aria-hidden="true" />
                <p className="text-sm text-slate-300">
                  {pairStatus === 'signing_in'
                    ? 'Conectando sua conta na TV...'
                    : 'Gerando código de pareamento...'}
                </p>
              </div>
            ) : pairStatus === 'error' ? (
              <div className="space-y-4 py-4">
                <p className="text-sm text-red-300">{pairError}</p>
                <button
                  type="button"
                  onClick={() => void startTvPairing()}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#0064FF] px-5 py-3 text-sm font-bold text-white focus:outline-none focus:ring-4 focus:ring-white"
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  Gerar novo código
                </button>
              </div>
            ) : pairCode && pairUrl ? (
              <div className="space-y-5">
                <p className="text-sm text-slate-300">
                  Escaneie o QR Code com seu celular ou acesse{' '}
                  <strong className="text-white">cinematch-azure.vercel.app/tv/pair</strong> e digite
                  o código abaixo:
                </p>
                <div className="mx-auto inline-block rounded-2xl bg-white p-3 shadow-lg">
                  <img
                    src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(pairUrl)}`}
                    alt="QR Code para login na Smart TV"
                    className="h-44 w-44"
                  />
                </div>
                <div className="rounded-2xl border border-[#0064FF]/40 bg-[#0064FF]/15 py-3">
                  <p className="font-mono text-4xl font-extrabold tracking-[0.25em] text-white">
                    {pairCode.slice(0, 3)} {pairCode.slice(3)}
                  </p>
                </div>
                <div className="flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => void startTvPairing()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-white/15 focus:outline-none focus:ring-4 focus:ring-white"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    Novo código
                  </button>
                  <Link
                    href="/login?redirect_url=/tv"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-white/15 focus:outline-none focus:ring-4 focus:ring-white"
                  >
                    <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                    Entrar com senha
                  </Link>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Modal de Ações Rápidas para Controle Remoto */}
      {selectedItem ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={selectedItem.title}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-6 backdrop-blur-md"
          onClick={() => setSelectedItem(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl space-y-6 rounded-3xl border border-white/15 bg-[#0b1326] p-7 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-widest text-[#60a5fa]">
                  {selectedItem.type === 'SERIES' ? 'Série' : 'Filme'}
                  {selectedItem.releaseYear ? ` · ${selectedItem.releaseYear}` : ''}
                </p>
                <h2 className="mt-1 text-2xl font-extrabold text-white">
                  {selectedItem.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedItem(null)}
                aria-label="Fechar"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20 focus:outline-none focus:ring-4 focus:ring-white"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {selectedItem.overview ? (
              <p className="line-clamp-3 text-sm leading-relaxed text-slate-300">
                {selectedItem.overview}
              </p>
            ) : null}

            {/* Botões principais: Assistir & Watchlist */}
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                autoFocus
                onClick={() => router.push(`/stream/${selectedItem.id}`)}
                className="inline-flex items-center gap-2.5 rounded-xl bg-[#0064FF] px-6 py-3.5 text-base font-bold text-white shadow-lg hover:bg-[#1a75ff] focus:outline-none focus:ring-4 focus:ring-white"
              >
                <Play className="h-5 w-5 fill-current" aria-hidden="true" />
                Assistir agora
              </button>

              {isAuthenticated ? (
                <button
                  type="button"
                  disabled={savingAction}
                  onClick={() => void handleToggleWatchlist()}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-5 py-3.5 text-sm font-bold text-white hover:bg-white/20 focus:outline-none focus:ring-4 focus:ring-[#0064FF]"
                >
                  {inWatchlist ? (
                    <BookmarkCheck className="h-5 w-5 text-emerald-400" aria-hidden="true" />
                  ) : (
                    <Bookmark className="h-5 w-5" aria-hidden="true" />
                  )}
                  {inWatchlist ? 'Na Watchlist' : 'Adicionar à Watchlist'}
                </button>
              ) : null}
            </div>

            {/* Avaliação: Baldes de Pipoca + Gostei / Não gostei */}
            {isAuthenticated ? (
              <div className="space-y-3 rounded-2xl border border-white/10 bg-white/5 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
                    Avaliar em Baldes de Pipoca
                  </span>
                  <div className="flex items-center gap-1.5">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setRatingBuckets(n)}
                        aria-label={`${n} baldes de pipoca`}
                        className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border transition-all focus:outline-none focus:ring-4 focus:ring-white ${
                          n <= ratingBuckets
                            ? 'border-amber-400 bg-amber-400/20 text-amber-300'
                            : 'border-white/15 bg-white/5 text-slate-400'
                        }`}
                      >
                        <Popcorn className="h-5 w-5" aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={savingAction}
                    onClick={() => void handleSaveWatchedRating(true)}
                    className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-bold focus:outline-none focus:ring-4 focus:ring-white ${
                      likedState === true
                        ? 'border-emerald-400 bg-emerald-500/25 text-emerald-200'
                        : 'border-white/15 bg-white/10 text-white hover:bg-white/20'
                    }`}
                  >
                    <ThumbsUp className="h-4 w-4" aria-hidden="true" />
                    Visto · Gostei
                  </button>
                  <button
                    type="button"
                    disabled={savingAction}
                    onClick={() => void handleSaveWatchedRating(false)}
                    className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-bold focus:outline-none focus:ring-4 focus:ring-white ${
                      likedState === false
                        ? 'border-red-400 bg-red-500/25 text-red-200'
                        : 'border-white/15 bg-white/10 text-white hover:bg-white/20'
                    }`}
                  >
                    <ThumbsDown className="h-4 w-4" aria-hidden="true" />
                    Visto · Não gostei
                  </button>
                </div>

                {actionMessage ? (
                  <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                    <Check className="h-4 w-4" aria-hidden="true" />
                    {actionMessage}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
