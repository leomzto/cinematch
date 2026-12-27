'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BellRing, Calendar, ChevronLeft, ChevronRight, Film, Tv } from 'lucide-react';
import { getTmdbBackdropUrl, getTmdbPosterUrl } from '@/lib/api';
import type { ReleaseAlertItemDto } from '@/lib/types';

export interface RadarCarouselProps {
  alerts: ReleaseAlertItemDto[];
  autoPlayMs?: number;
}

function isFutureOrUnreleased(alert: ReleaseAlertItemDto): boolean {
  const status = String(alert.content.status || '').toUpperCase();
  if (status === 'RUMORED' || status === 'PLANNED' || status === 'IN_PRODUCTION' || status === 'POST_PRODUCTION') {
    return true;
  }
  if (!alert.content.releaseDate) return status !== 'RELEASED' && status !== 'ENDED';
  const todayIso = new Date().toISOString().slice(0, 10);
  return alert.content.releaseDate.slice(0, 10) >= todayIso;
}

function formatReleaseDateBr(dateStr: string | null | undefined): string {
  if (!dateStr) return 'Data a definir';
  const parsed = new Date(`${dateStr.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return 'Em breve';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}

export function RadarCarousel({ alerts, autoPlayMs = 4500 }: RadarCarouselProps) {
  const slides = useMemo(() => {
    const upcoming = alerts.filter(isFutureOrUnreleased);
    const source = upcoming.length > 0 ? upcoming : alerts;
    return [...source].sort((a, b) => {
      const dateA = a.content.releaseDate ?? '9999-12-31';
      const dateB = b.content.releaseDate ?? '9999-12-31';
      return dateA.localeCompare(dateB);
    });
  }, [alerts]);

  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const dragStartXRef = useRef<number | null>(null);
  const draggedRef = useRef(false);

  useEffect(() => {
    if (activeIndex >= slides.length) {
      setActiveIndex(0);
    }
  }, [activeIndex, slides.length]);

  useEffect(() => {
    if (slides.length <= 1 || paused) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % slides.length);
    }, autoPlayMs);
    return () => window.clearInterval(timer);
  }, [slides.length, paused, autoPlayMs]);

  function handlePrev() {
    if (slides.length <= 1) return;
    setActiveIndex((prev) => (prev - 1 + slides.length) % slides.length);
  }

  function handleNext() {
    if (slides.length <= 1) return;
    setActiveIndex((prev) => (prev + 1) % slides.length);
  }

  if (slides.length === 0) {
    return (
      <div className="flex flex-col justify-between rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] p-5">
        <div className="space-y-1.5">
          <p className="eyebrow">EM BREVE · NO SEU RADAR</p>
          <p className="font-display text-[22px] font-medium text-[var(--text)]">
            Ative alertas para próximas estreias
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            Marque o sininho em filmes e séries futuros para acompanhar contagens regressivas aqui.
          </p>
        </div>
        <div className="mt-4 flex flex-wrap gap-3 text-[11px]">
          <Link href="/busca?sort=releaseDate" className="font-semibold text-[var(--gold)] hover:underline">
            Explorar lançamentos →
          </Link>
          <Link href="/watchlist" className="text-[var(--text-muted)] hover:text-[var(--text)]">
            Ver Watchlist
          </Link>
        </div>
      </div>
    );
  }

  const currentSlide = slides[activeIndex] ?? slides[0];
  const imageUrl =
    getTmdbBackdropUrl(currentSlide.content.backdropPath, 'w780') ||
    getTmdbPosterUrl(currentSlide.content.posterPath, 'w500');

  return (
    <div
      className="relative flex flex-col justify-between overflow-hidden rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] p-5 select-none touch-pan-y"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => {
        setPaused(false);
        dragStartXRef.current = null;
      }}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
      onPointerDown={(event) => {
        dragStartXRef.current = event.clientX;
        draggedRef.current = false;
      }}
      onPointerMove={(event) => {
        if (dragStartXRef.current === null) return;
        if (Math.abs(event.clientX - dragStartXRef.current) > 12) {
          draggedRef.current = true;
        }
      }}
      onPointerUp={(event) => {
        if (dragStartXRef.current === null) return;
        const deltaX = event.clientX - dragStartXRef.current;
        dragStartXRef.current = null;
        if (deltaX <= -40) {
          handleNext();
        } else if (deltaX >= 40) {
          handlePrev();
        }
      }}
      data-testid="radar-carousel"
    >
      {imageUrl ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-20 transition-all duration-500"
          style={{ backgroundImage: `url(${imageUrl})` }}
        />
      ) : null}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[var(--bg-elevated)] via-[var(--bg-elevated)]/85 to-[var(--bg-elevated)]/65"
      />

      <div className="relative z-10 flex items-center justify-between gap-2">
        <p className="eyebrow inline-flex items-center gap-1.5">
          <BellRing className="h-3 w-3 text-[var(--gold)]" aria-hidden="true" />
          EM BREVE · NO SEU RADAR
        </p>
        {slides.length > 1 ? (
          <div className="flex items-center gap-1">
            <span className="mr-1 text-[11px] font-medium text-[var(--text-muted)]">
              {activeIndex + 1}/{slides.length}
            </span>
            <button
              type="button"
              onClick={handlePrev}
              aria-label="Alerta anterior"
              className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg)]/80 text-[var(--text)] transition-colors hover:border-[var(--primary)]"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleNext}
              aria-label="Próximo alerta"
              className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg)]/80 text-[var(--text)] transition-colors hover:border-[var(--primary)]"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>

      <Link
        href={`/conteudo/${currentSlide.contentId}`}
        onClick={(event) => {
          if (draggedRef.current) {
            event.preventDefault();
            draggedRef.current = false;
          }
        }}
        className="relative z-10 mt-3 block space-y-1.5"
      >
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
          <span className="inline-flex items-center gap-1 rounded bg-[var(--bg-muted)] px-2 py-0.5 font-medium text-[var(--text)]">
            {currentSlide.content.type === 'SERIES' ? (
              <Tv className="h-3 w-3" aria-hidden="true" />
            ) : (
              <Film className="h-3 w-3" aria-hidden="true" />
            )}
            {currentSlide.content.type === 'SERIES' ? 'Série' : 'Filme'}
          </span>
          <span className="inline-flex items-center gap-1">
            <Calendar className="h-3 w-3 text-[var(--gold)]" aria-hidden="true" />
            {formatReleaseDateBr(currentSlide.content.releaseDate)}
          </span>
        </div>
        <p className="line-clamp-1 font-display text-[22px] font-medium text-[var(--text)] transition-colors hover:text-[var(--gold)]">
          {currentSlide.content.title}
        </p>
        <p className="text-[11px] font-medium text-[var(--gold)]">
          Ver detalhes do alerta →
        </p>
      </Link>

      {slides.length > 1 ? (
        <div className="relative z-10 mt-3 flex items-center gap-1.5">
          {slides.map((slide, idx) => (
            <button
              key={slide.contentId}
              type="button"
              aria-label={`Ir para alerta ${idx + 1}: ${slide.content.title}`}
              aria-current={idx === activeIndex ? 'true' : undefined}
              onClick={() => setActiveIndex(idx)}
              className={`h-1.5 rounded-full transition-all ${
                idx === activeIndex
                  ? 'w-5 bg-[var(--primary)]'
                  : 'w-1.5 bg-[var(--border)] hover:bg-[var(--text-muted)]'
              }`}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
