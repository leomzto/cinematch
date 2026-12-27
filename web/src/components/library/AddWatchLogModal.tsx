'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Calendar, Clock, Film, Loader2, Search, Tv, X } from 'lucide-react';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { PopcornRating } from '@/components/ui/PopcornRating';
import { ApiError, createSession, getTmdbPosterUrl, searchCatalog, syncTmdbContent } from '@/lib/api';
import type { ContentCardDto } from '@/lib/types';

export interface AddWatchLogModalProps {
  open: boolean;
  onClose: () => void;
  onCreated?: () => void;
  initialContent?: ContentCardDto | null;
}

function getTodayDateString(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function AddWatchLogModal({
  open,
  onClose,
  onCreated,
  initialContent = null,
}: AddWatchLogModalProps) {
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<ContentCardDto[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedContent, setSelectedContent] = useState<ContentCardDto | null>(initialContent);

  const [watchedDate, setWatchedDate] = useState<string>(getTodayDateString);
  const [hasTime, setHasTime] = useState(false);
  const [watchedTime, setWatchedTime] = useState('20:00');
  const [rating, setRating] = useState<number | null>(null);
  const [note, setNote] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSelectedContent(initialContent ?? null);
    setQuery('');
    setSuggestions([]);
    setWatchedDate(getTodayDateString());
    setHasTime(false);
    setWatchedTime('20:00');
    setRating(null);
    setNote('');
    setError(null);
  }, [open, initialContent]);

  useEffect(() => {
    if (!open || selectedContent) return;
    const trimmed = query.trim();
    if (trimmed.length < 2 || typeof searchCatalog !== 'function') {
      setSuggestions([]);
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(() => {
      void searchCatalog({ q: trimmed, limit: 8, saveHistory: false })
        .then((res) => {
          if (!cancelled) {
            setSuggestions(res?.items ?? []);
          }
        })
        .catch(() => {
          if (!cancelled) setSuggestions([]);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query, selectedContent]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!selectedContent) {
      setError('Selecione um filme ou série para registrar a exibição.');
      return;
    }
    if (!watchedDate) {
      setError('Informe a data da exibição.');
      return;
    }

    let watchedAtPayload = watchedDate;
    if (hasTime && watchedTime) {
      const parsed = new Date(`${watchedDate}T${watchedTime}:00`);
      if (Number.isNaN(parsed.getTime())) {
        setError('Informe um horário válido.');
        return;
      }
      watchedAtPayload = parsed.toISOString();
    }

    setSubmitting(true);
    setError(null);
    try {
      let targetContentId = selectedContent.id;
      if (targetContentId <= 0 && selectedContent.tmdbId > 0) {
        const synced = await syncTmdbContent(selectedContent.type, selectedContent.tmdbId);
        targetContentId = synced.id;
      }
      await createSession(targetContentId, {
        status: 'FINISHED',
        watchedAt: watchedAtPayload,
        hasTime,
        rating,
        note: note.trim() || null,
      });
      onCreated?.();
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível registrar a exibição no histórico.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Adicionar histórico de exibição"
      description="Registre manualmente quando você assistiu a um filme ou série."
      variant="sheet"
      maxWidthClass="max-w-lg"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        {error ? <AlertBanner variant="error" message={error} /> : null}

        {/* Seleção de título */}
        <div className="space-y-2">
          <label
            htmlFor="watch-log-search"
            className="block text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]"
          >
            Título assistido
          </label>

          {selectedContent ? (
            <div className="flex items-center justify-between gap-3 rounded-[10px] border border-[var(--primary)]/40 bg-[var(--primary-tint)] p-2.5">
              <div className="flex min-w-0 items-center gap-3">
                <img
                  src={getTmdbPosterUrl(selectedContent.posterPath, 'w342')}
                  alt={`Pôster de ${selectedContent.title}`}
                  className="h-14 w-10 shrink-0 rounded-[5px] border border-[var(--border)] object-cover"
                />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[var(--text)]">
                    {selectedContent.title}
                  </p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                    <Badge variant="primary">
                      {selectedContent.type === 'SERIES' ? 'Série' : 'Filme'}
                    </Badge>
                    {selectedContent.releaseYear ? <span>{selectedContent.releaseYear}</span> : null}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedContent(null);
                  setQuery('');
                  setSuggestions([]);
                }}
                aria-label="Trocar título selecionado"
                className="inline-flex items-center gap-1 rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--text)] hover:border-[var(--primary)]/50"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                Trocar
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                  aria-hidden="true"
                />
                <input
                  id="watch-log-search"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Buscar filme ou série no catálogo..."
                  className="h-10 w-full rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)] pl-9 pr-9 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:outline-none"
                />
                {searching ? (
                  <Loader2
                    className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-[var(--primary)]"
                    aria-hidden="true"
                  />
                ) : null}
              </div>

              {suggestions.length > 0 ? (
                <ul
                  aria-label="Sugestões de títulos"
                  className="max-h-56 divide-y divide-[var(--border-subtle)] overflow-y-auto rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)]"
                >
                  {suggestions.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedContent(item);
                          setSuggestions([]);
                          setError(null);
                        }}
                        className="flex w-full items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-[var(--bg-hover)]"
                      >
                        <img
                          src={getTmdbPosterUrl(item.posterPath, 'w342')}
                          alt={`Pôster de ${item.title}`}
                          className="h-12 w-8 shrink-0 rounded-[4px] border border-[var(--border)] object-cover"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-[var(--text)]">
                            {item.title}
                          </p>
                          <p className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                            {item.type === 'SERIES' ? (
                              <Tv className="h-3 w-3 text-[var(--primary)]" aria-hidden="true" />
                            ) : (
                              <Film className="h-3 w-3 text-[var(--primary)]" aria-hidden="true" />
                            )}
                            <span>{item.type === 'SERIES' ? 'Série' : 'Filme'}</span>
                            {item.releaseYear ? <span>· {item.releaseYear}</span> : null}
                          </p>
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : query.trim().length >= 2 && !searching ? (
                <p className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-muted)]/60 px-3 py-2 text-xs text-[var(--text-muted)]">
                  Nenhum título encontrado para &ldquo;{query.trim()}&rdquo;.
                </p>
              ) : null}
            </div>
          )}
        </div>

        {/* Data e Hora opcional */}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label
              htmlFor="watch-log-date"
              className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]"
            >
              <Calendar className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
              Data da exibição
            </label>
            <input
              id="watch-log-date"
              type="date"
              required
              value={watchedDate}
              onChange={(e) => setWatchedDate(e.target.value)}
              className="h-10 w-full rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 text-sm text-[var(--text)] focus:border-[var(--primary)] focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="flex cursor-pointer items-center justify-between text-xs font-semibold text-[var(--text)]">
              <span className="flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
                Informar horário
              </span>
              <input
                type="checkbox"
                checked={hasTime}
                onChange={(e) => setHasTime(e.target.checked)}
                className="h-4 w-4 rounded border-[var(--border)] accent-[var(--primary)]"
              />
            </label>
            <input
              type="time"
              aria-label="Horário da exibição"
              disabled={!hasTime}
              value={watchedTime}
              onChange={(e) => setWatchedTime(e.target.value)}
              className="h-10 w-full rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 text-sm text-[var(--text)] focus:border-[var(--primary)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
            />
          </div>
        </div>

        {/* Avaliação rápida */}
        <div className="space-y-2 rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)]/60 p-3.5">
          <p className="text-xs font-semibold text-[var(--text)]">
            Avaliação rápida (opcional)
          </p>
          <PopcornRating
            variant="cards"
            value={rating}
            onChange={setRating}
            label="Avaliação da exibição em baldes"
          />
        </div>

        {/* Observação */}
        <div className="space-y-1.5">
          <label htmlFor="watch-log-note" className="block text-xs font-semibold text-[var(--text)]">
            Observação (opcional)
          </label>
          <textarea
            id="watch-log-note"
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Impressões, companhia, cinema ou momento da sessão..."
            className="w-full rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-2 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-subtle)] pt-3">
          <Button type="button" variant="ghost" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" variant="primary" disabled={submitting || !selectedContent}>
            {submitting ? 'Salvando...' : 'Registrar exibição'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
