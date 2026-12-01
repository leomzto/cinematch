'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Check, Film, Heart, Trash2 } from 'lucide-react';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { ApiError, getFavoriteCovers } from '@/lib/api';
import type { FavoriteCoverOptionDto } from '@/lib/types';

export interface CoverPickerModalProps {
  open: boolean;
  currentCoverUrl: string | null;
  saving?: boolean;
  onSelectCover: (coverUrl: string | null) => Promise<void>;
  onClose: () => void;
}

export function CoverPickerModal({
  open,
  currentCoverUrl,
  saving = false,
  onSelectCover,
  onClose,
}: CoverPickerModalProps) {
  const [items, setItems] = useState<FavoriteCoverOptionDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    getFavoriteCovers()
      .then((res) => {
        if (!cancelled) setItems(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError
              ? err.message
              : 'Não foi possível carregar as capas dos seus favoritos.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const busy = saving || submitting;

  async function handleSelect(imageUrl: string | null) {
    setError(null);
    setSubmitting(true);
    try {
      await onSelectCover(imageUrl);
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível atualizar a capa do perfil.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Escolher capa dos favoritos"
      description="O banner do seu perfil exibe backdrops de filmes e séries marcados nos seus Favoritos."
      maxWidthClass="max-w-3xl"
    >
      <div className="space-y-4">
        {currentCoverUrl ? (
          <div className="flex justify-end">
            <Button
              type="button"
              variant="ghost"
              className="h-8 px-3 text-xs"
              onClick={() => void handleSelect(null)}
              disabled={busy}
            >
              <Trash2 className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              Remover capa personalizada
            </Button>
          </div>
        ) : null}

        {error ? <AlertBanner variant="error" message={error} /> : null}

        {loading ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {[1, 2, 3, 4].map((slot) => (
              <div
                key={slot}
                className="aspect-video animate-pulse rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)]"
              />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-[10px] border border-dashed border-[var(--border)] bg-[var(--bg)] p-6 text-center">
            <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-[var(--primary)]/15 text-[var(--primary)]">
              <Heart className="h-5 w-5" aria-hidden="true" />
            </div>
            <p className="text-sm font-semibold text-[var(--text)]">
              Você ainda não tem favoritos com imagem de capa
            </p>
            <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-[var(--text-muted)]">
              Favorite filmes ou séries na Descoberta, Busca ou detalhes do título para desbloquear suas imagens como capa do perfil.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Link href="/descoberta" onClick={onClose}>
                <Button className="h-9 px-3.5 text-xs">Explorar na Descoberta</Button>
              </Link>
              <Link href="/busca" onClick={onClose}>
                <Button className="h-9 px-3.5 text-xs" variant="secondary">Buscar títulos</Button>
              </Link>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {items.map((fav) => {
              const selected = currentCoverUrl === fav.imageUrl;
              return (
                <button
                  key={fav.contentId}
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSelect(fav.imageUrl)}
                  aria-pressed={selected}
                  className={`group relative overflow-hidden rounded-[10px] border text-left transition-all hover:border-[var(--primary)] ${
                    selected
                      ? 'border-[var(--primary)] ring-2 ring-[var(--primary)]/40'
                      : 'border-[var(--border)] bg-[var(--bg)]'
                  }`}
                >
                  <div className="relative aspect-video w-full bg-[var(--bg-muted)]">
                    <img
                      src={fav.imageUrl}
                      alt={fav.title}
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent" />
                    {selected ? (
                      <span className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded-full bg-[var(--primary)] px-2.5 py-0.5 text-[10px] font-semibold text-[var(--primary-foreground)]">
                        <Check className="h-3 w-3" aria-hidden="true" />
                        Capa atual
                      </span>
                    ) : null}
                    <div className="absolute inset-x-3 bottom-2.5 flex items-end justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-white">{fav.title}</p>
                        <p className="flex items-center gap-1 text-[11px] text-white/75">
                          <Film className="h-3 w-3" aria-hidden="true" />
                          {fav.type === 'SERIES' ? 'Série' : 'Filme'}
                          {fav.releaseYear ? ` · ${fav.releaseYear}` : ''}
                        </p>
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}
