'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Download, Loader2, X } from 'lucide-react';
import {
  getCinestreamTitleDetail,
  type CinestreamEpisodeInfo,
  type CinestreamSeasonInfo,
} from '@/lib/cinestream-api';
import { isOfflineDownloadSupported } from '@/lib/native-downloads';
import { startQuickSeriesDownload } from '@/lib/quick-download';
import type { TVCatalogRailItem } from './tv-types';

export interface TVSeriesDownloadModalProps {
  item: TVCatalogRailItem;
  seasons?: CinestreamSeasonInfo[];
  isLightTheme?: boolean;
  returnFocusEl?: HTMLElement | null;
  onClose: () => void;
  onDownloadStarted?: (message: string) => void;
}

export function TVSeriesDownloadModal({
  item,
  seasons: initialSeasons,
  isLightTheme = false,
  returnFocusEl,
  onClose,
  onDownloadStarted,
}: TVSeriesDownloadModalProps) {
  const [checkingSupport, setCheckingSupport] = useState(true);
  const [offlineSupported, setOfflineSupported] = useState(false);
  const [seasons, setSeasons] = useState<CinestreamSeasonInfo[]>(initialSeasons ?? []);
  const [loadingSeasons, setLoadingSeasons] = useState(!(initialSeasons && initialSeasons.length > 0));
  const [selectedSeason, setSelectedSeason] = useState<number>(
    initialSeasons?.[0]?.seasonNumber ?? item.seasonNumber ?? 1,
  );
  const [selectedEpisodes, setSelectedEpisodes] = useState<Set<number>>(new Set());
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  const restoreFocusAndClose = useCallback(() => {
    const ret = returnFocusEl;
    onClose();
    if (ret && typeof document !== 'undefined' && document.body.contains(ret)) {
      setTimeout(() => {
        if (document.body.contains(ret)) ret.focus({ preventScroll: true });
      }, 20);
    }
  }, [onClose, returnFocusEl]);

  useEffect(() => {
    let active = true;
    setCheckingSupport(true);
    void isOfflineDownloadSupported()
      .then((supported) => {
        if (active) setOfflineSupported(Boolean(supported));
      })
      .catch(() => {
        if (active) setOfflineSupported(false);
      })
      .finally(() => {
        if (active) setCheckingSupport(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (initialSeasons && initialSeasons.length > 0) {
      setSeasons(initialSeasons);
      setLoadingSeasons(false);
      return undefined;
    }
    let active = true;
    setLoadingSeasons(true);
    void getCinestreamTitleDetail(item.id)
      .then((res) => {
        if (!active) return;
        const loaded = res.seasons ?? [];
        setSeasons(loaded);
        if (loaded.length > 0) {
          const preferred =
            loaded.find((s) => s.seasonNumber === (item.seasonNumber ?? 1))?.seasonNumber ??
            loaded[0].seasonNumber;
          setSelectedSeason(preferred);
        }
      })
      .catch(() => {
        if (active) setErrorMsg('Não foi possível carregar as temporadas.');
      })
      .finally(() => {
        if (active) setLoadingSeasons(false);
      });
    return () => {
      active = false;
    };
  }, [item.id, item.seasonNumber, initialSeasons]);

  const activeSeasonObj = useMemo(
    () => seasons.find((s) => s.seasonNumber === selectedSeason) ?? seasons[0] ?? null,
    [seasons, selectedSeason],
  );

  const episodes: CinestreamEpisodeInfo[] = useMemo(
    () => activeSeasonObj?.episodes ?? [],
    [activeSeasonObj],
  );

  useEffect(() => {
    setSelectedEpisodes(new Set());
  }, [selectedSeason]);

  useEffect(() => {
    const t = setTimeout(() => {
      const firstFocusable = dialogRef.current?.querySelector<HTMLButtonElement>(
        'button:not([disabled])',
      );
      (firstFocusable ?? closeBtnRef.current)?.focus({ preventScroll: true });
    }, 30);
    return () => clearTimeout(t);
  }, [checkingSupport, offlineSupported, loadingSeasons]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const code = e.keyCode || e.which;
      if (
        e.key === 'Escape' ||
        e.key === 'Backspace' ||
        e.key === 'GoBack' ||
        code === 27 ||
        code === 4 ||
        code === 461 ||
        code === 10009
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
        e.stopPropagation();
        restoreFocusAndClose();
        return;
      }

      const btns = Array.from(
        dialogRef.current?.querySelectorAll<HTMLButtonElement>('button:not([disabled])') ?? [],
      );
      if (btns.length === 0) return;

      const currentIdx = btns.findIndex((b) => b === document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'Down' || code === 40 || e.key === 'ArrowRight' || e.key === 'Right' || code === 39) {
        e.preventDefault();
        e.stopImmediatePropagation();
        e.stopPropagation();
        const nextIdx = currentIdx < 0 ? 0 : (currentIdx + 1) % btns.length;
        btns[nextIdx]?.focus({ preventScroll: true });
        return;
      }
      if (e.key === 'ArrowUp' || e.key === 'Up' || code === 38 || e.key === 'ArrowLeft' || e.key === 'Left' || code === 37) {
        e.preventDefault();
        e.stopImmediatePropagation();
        e.stopPropagation();
        const prevIdx = currentIdx < 0 ? btns.length - 1 : (currentIdx - 1 + btns.length) % btns.length;
        btns[prevIdx]?.focus({ preventScroll: true });
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [restoreFocusAndClose]);

  const toggleEpisode = (episodeNumber: number) => {
    setSelectedEpisodes((prev) => {
      const next = new Set(prev);
      if (next.has(episodeNumber)) {
        next.delete(episodeNumber);
      } else {
        next.add(episodeNumber);
      }
      return next;
    });
  };

  const handleStartDownload = async (episodeNumbers: number[]) => {
    if (episodeNumbers.length === 0 || submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      await startQuickSeriesDownload({
        contentId: item.id,
        title: item.title,
        posterPath: item.posterPath ?? null,
        seasonNumber: selectedSeason,
        episodes: episodeNumbers.map((epNum) => {
          const found = episodes.find((e) => e.episodeNumber === epNum);
          return {
            episodeNumber: epNum,
            title: found?.name ?? undefined,
          };
        }),
      });
      const msg =
        episodeNumbers.length === episodes.length && episodes.length > 0
          ? `Download da Temporada ${selectedSeason} inteira iniciado.`
          : `Download de ${episodeNumbers.length} episódio(s) da T${selectedSeason} iniciado.`;
      setFeedback(msg);
      onDownloadStarted?.(msg);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao iniciar download da série.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Baixar episódios de ${item.title}`}
      data-tv-series-download-modal="true"
      onClick={restoreFocusAndClose}
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/85 p-4 sm:p-6"
    >
      <div
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-2xl border p-5 sm:p-6 shadow-2xl space-y-4 ${
          isLightTheme
            ? 'border-slate-300 bg-white text-slate-900'
            : 'border-white/15 bg-[#0d1424] text-white'
        }`}
      >
        <div className="flex items-start justify-between">
          <div className="mr-3 min-w-0 flex-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#3b82f6]">
              Download Offline · Série
            </p>
            <h2 className="truncate text-lg sm:text-xl font-black">{item.title}</h2>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            aria-label="Fechar download da série"
            onClick={restoreFocusAndClose}
            className={`shrink-0 rounded-xl border p-2 focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
              isLightTheme
                ? 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200'
                : 'border-white/25 bg-[#111827] text-white hover:bg-[#1e293b]'
            }`}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {checkingSupport ? (
          <div className="flex items-center py-6 text-sm opacity-80">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Verificando suporte a downloads offline...
          </div>
        ) : !offlineSupported ? (
          <div
            className={`rounded-xl border p-4 text-sm ${
              isLightTheme
                ? 'border-amber-400 bg-amber-50 text-amber-900'
                : 'border-amber-400/35 bg-amber-500/10 text-amber-200'
            }`}
          >
            <p className="font-bold">Downloads offline indisponíveis nesta plataforma.</p>
            <p className="mt-1 text-xs opacity-85">
              O download para assistir offline é suportado apenas em dispositivos Android/Mobile compatíveis.
            </p>
          </div>
        ) : loadingSeasons ? (
          <div className="flex items-center py-6 text-sm opacity-80">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Carregando temporadas e episódios...
          </div>
        ) : seasons.length === 0 ? (
          <p className="py-4 text-sm opacity-80">Nenhuma temporada disponível para download.</p>
        ) : (
          <div className="space-y-4">
            <div data-tv-nav-row="series-dl-seasons" data-tv-nav-wrap="true" className="flex flex-wrap">
              {seasons.map((s) => {
                const active = s.seasonNumber === selectedSeason;
                return (
                  <button
                    key={s.seasonNumber}
                    type="button"
                    onClick={() => setSelectedSeason(s.seasonNumber)}
                    className={`mr-2 mb-2 rounded-xl border px-3.5 py-2 text-xs sm:text-sm font-bold focus:outline-none focus:ring-2 focus:ring-white ${
                      active
                        ? 'border-white bg-[#0064FF] text-white'
                        : isLightTheme
                          ? 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200'
                          : 'border-white/25 bg-[#111827] text-white hover:bg-[#1e293b]'
                    }`}
                  >
                    Temporada {s.seasonNumber}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center">
              <button
                type="button"
                disabled={submitting || episodes.length === 0}
                onClick={() =>
                  void handleStartDownload(episodes.map((ep) => ep.episodeNumber))
                }
                className="mr-2.5 mb-2 inline-flex items-center rounded-xl bg-[#0064FF] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#1d75ff] focus:outline-none focus:ring-2 focus:ring-white disabled:opacity-50"
              >
                {submitting ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Download className="mr-2 h-4 w-4" />
                )}
                Baixar Temporada {selectedSeason} inteira
              </button>

              <button
                type="button"
                disabled={submitting || selectedEpisodes.size === 0}
                onClick={() =>
                  void handleStartDownload(
                    Array.from(selectedEpisodes).sort((a, b) => a - b),
                  )
                }
                className={`mb-2 inline-flex items-center rounded-xl border px-4 py-2.5 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] disabled:opacity-50 ${
                  isLightTheme
                    ? 'border-slate-300 bg-slate-100 text-slate-900 hover:bg-slate-200'
                    : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                }`}
              >
                Baixar Selecionados
                {selectedEpisodes.size > 0 ? ` (${selectedEpisodes.size})` : ''}
              </button>
            </div>

            <div className="max-h-64 overflow-y-auto space-y-2 pr-1">
              {episodes.map((ep) => {
                const checked = selectedEpisodes.has(ep.episodeNumber);
                return (
                  <button
                    key={ep.episodeNumber}
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    onClick={() => toggleEpisode(ep.episodeNumber)}
                    className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-xs sm:text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                      checked
                        ? isLightTheme
                          ? 'border-[#0064FF] bg-blue-50 text-slate-900'
                          : 'border-[#0064FF] bg-[#0064FF]/20 text-white'
                        : isLightTheme
                          ? 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100'
                          : 'border-white/15 bg-[#111827] text-white hover:bg-[#1e293b]'
                    }`}
                  >
                    <div className="mr-3 flex min-w-0 flex-1 items-center">
                      <span
                        aria-hidden="true"
                        className={`mr-3 flex h-5 w-5 shrink-0 items-center justify-center rounded border ${
                          checked
                            ? 'border-[#0064FF] bg-[#0064FF] text-white'
                            : isLightTheme
                              ? 'border-slate-400 bg-white'
                              : 'border-white/40 bg-transparent'
                        }`}
                      >
                        {checked && <Check className="h-3.5 w-3.5" />}
                      </span>
                      <span className="truncate font-semibold">
                        E{ep.episodeNumber} · {ep.name || `Episódio ${ep.episodeNumber}`}
                      </span>
                    </div>
                    {typeof ep.runtimeMinutes === 'number' && ep.runtimeMinutes > 0 && (
                      <span className="shrink-0 text-[11px] opacity-70">{ep.runtimeMinutes}m</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {feedback && (
          <p className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-300">
            {feedback}
          </p>
        )}
        {errorMsg && (
          <p className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 py-2 text-xs font-semibold text-rose-300">
            {errorMsg}
          </p>
        )}

        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={restoreFocusAndClose}
            className={`rounded-xl border px-4 py-2 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-white ${
              isLightTheme
                ? 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200'
                : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
            }`}
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
