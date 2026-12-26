'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, BellOff, CalendarDays, Clock, Film, Info, MoreVertical, Settings, Sparkles, Tv } from 'lucide-react';
import { QuickActionsSheet } from '@/components/content/QuickActionsSheet';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { BrAgeBadge } from '@/components/ui/BrAgeBadge';
import { Card } from '@/components/ui/Card';
import { PageHeader } from '@/components/ui/PageHeader';
import { useAuth } from '@/context/AuthContext';
import {
  ApiError,
  activateReleaseAlert,
  deactivateReleaseAlert,
  getCalendar,
  getTmdbPosterUrl,
} from '@/lib/api';
import type {
  CalendarEntryDto,
  CalendarPeriod,
  CalendarResponseDto,
  ContentCardDto,
  ContentType,
} from '@/lib/types';

const PERIOD_OPTIONS: Array<{ value: CalendarPeriod; label: string }> = [
  { value: 'WEEK', label: 'Próximos 7 dias' },
  { value: 'MONTH', label: 'Este mês' },
  { value: 'QUARTER', label: 'Próximos 3 meses' },
  { value: 'RECENT', label: 'Recentes' },
  { value: 'ALL', label: 'Todo o radar' },
];

const ENTRY_KIND_LABEL: Record<CalendarEntryDto['entryKind'], string> = {
  MOVIE_RELEASE: 'Estreia de filme',
  SERIES_PREMIERE: 'Estreia de série',
  SEASON_RETURN: 'Retorno de temporada',
  EPISODE_AIR: 'Novo episódio',
};

function formatDatePt(dateStr: string | null): string {
  if (!dateStr) return 'Data a confirmar';
  const parsed = new Date(`${dateStr}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}

function formatDaysUntil(daysUntil: number | null): string | null {
  if (daysUntil === null) return null;
  if (daysUntil === 0) return 'Hoje';
  if (daysUntil === 1) return 'Amanhã';
  if (daysUntil > 1) return `Em ${daysUntil} dias`;
  return `Há ${Math.abs(daysUntil)} dias`;
}

function downloadCalendarIcs(entry: {
  contentId: number;
  title: string;
  releaseDate: string;
  episodeInfo?: string | null;
  streamingNote?: string | null;
}) {
  const compactDate = entry.releaseDate.slice(0, 10).replace(/-/g, '');
  if (!/^\d{8}$/.test(compactDate)) return;
  const summary = entry.episodeInfo ? `${entry.title} (${entry.episodeInfo})` : entry.title;
  const desc = entry.streamingNote ?? 'Lançamento acompanhado no Claquet';
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Claquet//Calendario//PT',
    'BEGIN:VEVENT',
    `UID:claquet-${entry.contentId}-${compactDate}@claquet.app`,
    `DTSTART;VALUE=DATE:${compactDate}`,
    `SUMMARY:${summary.replace(/[\r\n,;]/g, ' ')}`,
    `DESCRIPTION:${desc.replace(/[\r\n,;]/g, ' ')}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `claquet-${entry.contentId}-${compactDate}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export default function CalendarioPage() {
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const [typeFilter, setTypeFilter] = useState<'ALL' | ContentType>('ALL');
  const [period, setPeriod] = useState<CalendarPeriod>('MONTH');
  const [onlyTracked, setOnlyTracked] = useState(false);
  const [onlyCompatible, setOnlyCompatible] = useState(false);
  const [onlyImminent, setOnlyImminent] = useState(false);

  const [data, setData] = useState<CalendarResponseDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAlertId, setBusyAlertId] = useState<number | null>(null);
  const [quickActionItem, setQuickActionItem] = useState<ContentCardDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  const calendarSeqRef = useRef(0);

  const loadCalendar = useCallback(async () => {
    const seq = ++calendarSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await getCalendar({
        type: typeFilter,
        period,
        onlyTracked: isAuthenticated ? onlyTracked : false,
        onlyCompatible: isAuthenticated ? onlyCompatible : false,
        limit: 60,
      });
      if (seq !== calendarSeqRef.current) return;
      setData(res);
    } catch (err) {
      if (seq !== calendarSeqRef.current) return;
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível carregar os lançamentos.',
      );
    } finally {
      if (seq === calendarSeqRef.current) {
        setLoading(false);
      }
    }
  }, [typeFilter, period, onlyTracked, onlyCompatible, isAuthenticated]);

  useEffect(() => {
    if (authLoading) return;
    void loadCalendar();
  }, [authLoading, loadCalendar]);

  async function handleToggleAlert(entry: CalendarEntryDto) {
    if (!isAuthenticated || busyAlertId !== null) return;
    setBusyAlertId(entry.contentId);
    setError(null);
    try {
      if (entry.releaseAlertActive) {
        await deactivateReleaseAlert(entry.contentId);
      } else {
        await activateReleaseAlert(entry.contentId);
      }
      setData((prev) => {
        if (!prev) return prev;
        const toggleList = (list: CalendarEntryDto[]) =>
          list.map((it) =>
            it.contentId === entry.contentId
              ? {
                  ...it,
                  releaseAlertActive: !entry.releaseAlertActive,
                  isTracked: entry.releaseAlertActive ? it.isTracked : true,
                }
              : it,
          );
        return {
          ...prev,
          items: toggleList(prev.items),
          tbaItems: toggleList(prev.tbaItems),
        };
      });
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível atualizar o alerta.',
      );
    } finally {
      setBusyAlertId(null);
    }
  }

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="ESTREIAS E EPISÓDIOS"
        title="Lançamentos"
        subtitle="Acompanhe próximas estreias de filmes, retornos de temporadas e novos episódios em ordem cronológica."
        actions={
          <Link
            href="/configuracoes"
            className="inline-flex h-[40px] touch-manipulation items-center gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-4 text-xs font-semibold text-[var(--text)] hover:border-[var(--gold)]/55"
          >
            <Settings className="h-4 w-4 text-[var(--gold)]" aria-hidden="true" />
            <span>Notificações globais</span>
          </Link>
        }
      />

      {data ? (
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-3 text-xs text-[var(--text-muted)]">
          <p className="flex items-start gap-2">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gold)]" aria-hidden="true" />
            <span>{data.streamingDisclaimer}</span>
          </p>
          {isAuthenticated ? (
            <div className="flex flex-wrap gap-2">
              <Badge>
                Alerta global filmes:{' '}
                {data.trackingSummary.globalMovieReleasesEnabled ? 'Ativo' : 'Desligado'}
              </Badge>
              <Badge>
                Alerta global séries:{' '}
                {data.trackingSummary.globalSeriesReleasesEnabled ? 'Ativo' : 'Desligado'}
              </Badge>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-4">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { value: 'ALL', label: 'Todos' },
              { value: 'MOVIE', label: 'Filmes' },
              { value: 'SERIES', label: 'Séries' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.value}
              type="button"
              aria-pressed={typeFilter === opt.value}
              onClick={() => setTypeFilter(opt.value)}
              className={`touch-manipulation rounded-[6px] border px-3 py-1.5 text-xs font-semibold transition-colors ${
                typeFilter === opt.value
                  ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]'
                  : 'border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              {opt.label}
            </button>
          ))}

          {isAuthenticated ? (
            <>
              <button
                type="button"
                aria-pressed={onlyTracked}
                onClick={() => setOnlyTracked((prev) => !prev)}
                className={`ml-1 touch-manipulation rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  onlyTracked
                    ? 'border-[var(--gold)] bg-[var(--primary-tint)] text-[var(--gold)]'
                    : 'border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                Apenas acompanhados
              </button>
              <button
                type="button"
                aria-pressed={onlyCompatible}
                onClick={() => setOnlyCompatible((prev) => !prev)}
                className={`inline-flex touch-manipulation items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  onlyCompatible
                    ? 'border-[var(--gold)] bg-[var(--primary-tint)] text-[var(--gold)]'
                    : 'border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Compatíveis com meu perfil</span>
              </button>
            </>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Período">
          {PERIOD_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              aria-pressed={period === opt.value}
              onClick={() => setPeriod(opt.value)}
              className={`touch-manipulation rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                period === opt.value
                  ? 'bg-[var(--primary-tint)] font-semibold text-[var(--gold)]'
                  : 'text-[var(--text-muted)] hover:bg-[var(--bg-muted)] hover:text-[var(--text)]'
              }`}
            >
              {opt.label}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={onlyImminent}
            onClick={() => setOnlyImminent((prev) => !prev)}
            className={`touch-manipulation rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
              onlyImminent
                ? 'border-[var(--gold)] bg-[var(--primary-tint)] text-[var(--gold)]'
                : 'border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text)]'
            }`}
          >
            Só iminentes
          </button>
        </div>
      </div>

      {error ? (
        <div className="space-y-2">
          <AlertBanner variant="error" message={error} />
          <div>
            <button
              type="button"
              onClick={() => void loadCalendar()}
              className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3.5 text-xs font-semibold text-[var(--text)] hover:border-[var(--primary)]"
            >
              Tentar novamente
            </button>
          </div>
        </div>
      ) : null}

      {loading && !data ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="h-24 animate-pulse rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)]"
            />
          ))}
        </div>
      ) : null}

      {data ? (() => {
        const visibleItems = data.items.filter((entry) => !onlyImminent || entry.isImminent);
        return (
        <div className={`space-y-10 transition-opacity ${loading ? 'opacity-60' : ''}`}>
          <section className="space-y-3">
            <h2 className="flex items-center gap-2 font-display text-2xl font-medium text-[var(--text)]">
              <CalendarDays className="h-5 w-5 text-[var(--gold)]" aria-hidden="true" />
              <span>Cronograma ({visibleItems.length})</span>
            </h2>

            {visibleItems.length === 0 ? (
              <Card className="space-y-2 p-6 text-sm text-[var(--text-muted)]">
                <p>
                  {onlyImminent
                    ? 'Nenhum lançamento iminente encontrado para este período.'
                    : onlyCompatible
                      ? 'Nenhum lançamento compatível com o seu perfil e preferências foi encontrado neste período.'
                      : 'Nenhum lançamento encontrado para os filtros selecionados neste período.'}
                </p>
                {onlyCompatible ? (
                  <p className="text-xs">
                    Você pode ajustar gêneros e preferências em{' '}
                    <Link href="/perfil/gosto" className="font-semibold text-[var(--primary)] hover:underline">
                      Preferências de Gosto
                    </Link>{' '}
                    ou{' '}
                    <Link href="/configuracoes" className="font-semibold text-[var(--primary)] hover:underline">
                      Configurações
                    </Link>
                    .
                  </p>
                ) : null}
                {(typeFilter !== 'ALL' || period !== 'ALL' || onlyTracked || onlyCompatible || onlyImminent) ? (
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setTypeFilter('ALL');
                        setPeriod('ALL');
                        setOnlyTracked(false);
                        setOnlyCompatible(false);
                        setOnlyImminent(false);
                      }}
                      className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-3.5 text-xs font-semibold text-[var(--text)] hover:border-[var(--primary)]"
                    >
                      Limpar filtros
                    </button>
                  </div>
                ) : null}
              </Card>
            ) : (
              <div className="space-y-3">
                {visibleItems.map((entry) => {
                  const poster = getTmdbPosterUrl(entry.posterPath, 'w342');
                  const relLabel = formatDaysUntil(entry.daysUntil);
                  return (
                    <Card
                      key={entry.key}
                      className={`flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between ${
                        entry.isImminent ? 'border-[var(--gold)]/60' : ''
                      }`}
                    >
                      <div className="flex items-center gap-4">
                        <Link
                          href={`/conteudo/${entry.contentId}`}
                          className="h-20 w-14 shrink-0 overflow-hidden rounded-[5px] border border-[var(--border)] bg-[var(--bg-muted)]"
                        >
                          {poster ? (
                            <img
                              src={poster}
                              alt={entry.title}
                              loading="lazy"
                              decoding="async"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full items-center justify-center">
                              {entry.type === 'MOVIE' ? (
                                <Film className="h-5 w-5 text-[var(--text-muted)]" />
                              ) : (
                                <Tv className="h-5 w-5 text-[var(--text-muted)]" />
                              )}
                            </div>
                          )}
                        </Link>

                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              href={`/conteudo/${entry.contentId}`}
                              className="text-base font-semibold text-[var(--text)] hover:text-[var(--gold)]"
                            >
                              {entry.title}
                            </Link>
                            <BrAgeBadge age={entry.effectiveBrAge} />
                            {entry.isImminent ? (
                              <span className="rounded-full bg-[var(--primary)] px-2 py-0.5 text-[10px] font-bold text-[var(--primary-foreground)]">
                                Em breve
                              </span>
                            ) : null}
                            <div className="flex shrink-0 items-center gap-2">
                      {entry.isTracked ? <Badge>Acompanhado</Badge> : null}
                      {isAuthenticated ? (
                        <button
                          type="button"
                          disabled={busyAlertId === entry.contentId}
                          onClick={() => void handleToggleAlert(entry)}
                          title={entry.releaseAlertActive ? 'Desativar alerta de estreia' : 'Avisar na estreia'}
                          className={`inline-flex shrink-0 items-center gap-1 rounded-[6px] border px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                            entry.releaseAlertActive
                              ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--gold)]'
                              : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:border-[var(--gold)]/55 hover:text-[var(--text)]'
                          }`}
                        >
                          {entry.releaseAlertActive ? (
                            <>
                              <Bell className="h-3 w-3" aria-hidden="true" />
                              <span>Alerta</span>
                            </>
                          ) : (
                            <>
                              <BellOff className="h-3 w-3" aria-hidden="true" />
                              <span>Avisar</span>
                            </>
                          )}
                        </button>
                      ) : null}
                    </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                            <span className="inline-flex items-center gap-1 font-semibold text-[var(--gold)]">
                              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                              {formatDatePt(entry.releaseDate)}
                              {relLabel ? ` (${relLabel})` : ''}
                            </span>
                            <span>· {ENTRY_KIND_LABEL[entry.entryKind]}</span>
                            {entry.episodeInfo ? <span>· {entry.episodeInfo}</span> : null}
                          </div>

                          <p className="text-[11px] text-[var(--text-muted)]">
                            {entry.streamingNote}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        {isAuthenticated ? (
                          <button
                            type="button"
                            disabled={busyAlertId === entry.contentId}
                            onClick={() => void handleToggleAlert(entry)}
                            className={`inline-flex shrink-0 items-center gap-1.5 rounded-[6px] border px-3 py-2 text-xs font-semibold transition-colors ${
                              entry.releaseAlertActive
                                ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--gold)]'
                                : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:border-[var(--gold)]/55 hover:text-[var(--text)]'
                            }`}
                          >
                            {entry.releaseAlertActive ? (
                              <>
                                <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Alerta ativo</span>
                              </>
                            ) : (
                              <>
                                <BellOff className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Avisar na estreia</span>
                              </>
                            )}
                          </button>
                        ) : null}
                        {entry.releaseDate ? (
                          <button
                            type="button"
                            onClick={() =>
                              downloadCalendarIcs({
                                contentId: entry.contentId,
                                title: entry.title,
                                releaseDate: entry.releaseDate!,
                                episodeInfo: entry.episodeInfo,
                                streamingNote: entry.streamingNote,
                              })
                            }
                            title="Exportar para Google/Apple Calendar (.ics)"
                            className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs font-medium text-[var(--text-muted)] hover:border-[var(--primary)]/50 hover:text-[var(--text)]"
                          >
                            <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>.ics</span>
                          </button>
                        ) : null}
                        <button
                          type="button"
                          aria-label={`Ações rápidas para ${entry.title}`}
                          onClick={() =>
                            setQuickActionItem({
                              id: entry.contentId,
                              tmdbId: 0,
                              type: entry.type,
                              title: entry.title,
                              originalTitle: entry.title,
                              overview: entry.streamingNote ?? null,
                              posterPath: entry.posterPath,
                              backdropPath: null,
                              releaseDate: entry.releaseDate,
                              releaseYear: entry.releaseDate ? Number(entry.releaseDate.slice(0, 4)) || null : null,
                              runtimeMinutes: null,
                              status: 'UPCOMING',
                              tmdbRating: null,
                              tmdbVoteCount: null,
                              imdbRating: null,
                              effectiveBrAge: entry.effectiveBrAge,
                              genres: [],
                            })
                          }
                          className="inline-flex h-9 w-9 items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:border-[var(--primary)]/50 hover:text-[var(--text)]"
                        >
                          <MoreVertical className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}
          </section>

          {data.tbaItems.length > 0 ? (
            <section className="space-y-3">
              <h2 className="font-display text-xl font-medium text-[var(--text)]">
                Aguardados sem data confirmada ({data.tbaItems.length})
              </h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {data.tbaItems.map((entry) => (
                  <Card key={entry.key} className="flex items-center justify-between gap-3 p-3.5">
                    <div className="min-w-0">
                      <Link
                        href={`/conteudo/${entry.contentId}`}
                        className="truncate block text-sm font-semibold text-[var(--text)] hover:text-[var(--gold)]"
                      >
                        {entry.title}
                      </Link>
                      <p className="text-xs text-[var(--text-muted)]">
                        {entry.type === 'MOVIE' ? 'Filme' : 'Série'} · Data oficial a confirmar
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {entry.isTracked ? <Badge>Acompanhado</Badge> : null}
                      {isAuthenticated ? (
                        <button
                          type="button"
                          disabled={busyAlertId === entry.contentId}
                          onClick={() => void handleToggleAlert(entry)}
                          title={entry.releaseAlertActive ? 'Desativar alerta de estreia' : 'Avisar na estreia'}
                          className={`inline-flex shrink-0 items-center gap-1 rounded-[6px] border px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                            entry.releaseAlertActive
                              ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--gold)]'
                              : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:border-[var(--gold)]/55 hover:text-[var(--text)]'
                          }`}
                        >
                          {entry.releaseAlertActive ? (
                            <>
                              <Bell className="h-3 w-3" aria-hidden="true" />
                              <span>Alerta</span>
                            </>
                          ) : (
                            <>
                              <BellOff className="h-3 w-3" aria-hidden="true" />
                              <span>Avisar</span>
                            </>
                          )}
                        </button>
                      ) : null}
                    </div>
                  </Card>
                ))}
              </div>
            </section>
          ) : null}
        </div>
        );
      })() : null}

      <QuickActionsSheet
        open={Boolean(quickActionItem)}
        onClose={() => setQuickActionItem(null)}
        item={quickActionItem}
        isAuthenticated={isAuthenticated}
        onItemUpdated={() => void loadCalendar()}
        onHidden={() => void loadCalendar()}
      />
    </div>
  );
}
