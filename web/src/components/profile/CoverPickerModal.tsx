'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Check, Film, Heart, Move, RotateCcw, Trash2 } from 'lucide-react';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { ApiError, getFavoriteCovers } from '@/lib/api';
import type { FavoriteCoverOptionDto } from '@/lib/types';

export interface CoverPickerSavePayload {
  coverUrl: string | null;
  coverPositionX: number;
  coverPositionY: number;
}

export interface CoverPickerModalProps {
  open: boolean;
  currentCoverUrl: string | null;
  currentPositionX?: number;
  currentPositionY?: number;
  saving?: boolean;
  onSaveCover: (payload: CoverPickerSavePayload) => Promise<void>;
  onClose: () => void;
}

function clampPct(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function CoverPickerModal({
  open,
  currentCoverUrl,
  currentPositionX = 50,
  currentPositionY = 50,
  saving = false,
  onSaveCover,
  onClose,
}: CoverPickerModalProps) {
  const [items, setItems] = useState<FavoriteCoverOptionDto[]>([]);
  const [selectedCoverUrl, setSelectedCoverUrl] = useState<string | null>(currentCoverUrl);
  const [posX, setPosX] = useState<number>(clampPct(currentPositionX));
  const [posY, setPosY] = useState<number>(clampPct(currentPositionY));
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const draggingRef = useRef<{
    startX: number;
    startY: number;
    originPosX: number;
    originPosY: number;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setSelectedCoverUrl(currentCoverUrl);
    setPosX(clampPct(currentPositionX));
    setPosY(clampPct(currentPositionY));

    let cancelled = false;
    setLoading(true);
    setError(null);
    getFavoriteCovers()
      .then((res) => {
        if (cancelled) return;
        setItems(res);
        setSelectedCoverUrl((prev) => prev ?? res[0]?.imageUrl ?? null);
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
  }, [open, currentCoverUrl, currentPositionX, currentPositionY]);

  const busy = saving || submitting;

  async function handlePersist(payload: CoverPickerSavePayload) {
    setError(null);
    setSubmitting(true);
    try {
      await onSaveCover(payload);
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
      title="Capa e enquadramento do perfil"
      description="Escolha uma capa dos seus favoritos e arraste o preview ou ajuste os sliders para definir o enquadramento."
      maxWidthClass="max-w-3xl"
    >
      <div className="space-y-5">
        {currentCoverUrl ? (
          <div className="flex justify-end">
            <Button
              type="button"
              variant="ghost"
              className="h-8 px-3 text-xs"
              onClick={() =>
                void handlePersist({
                  coverUrl: null,
                  coverPositionX: 50,
                  coverPositionY: 50,
                })
              }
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
          <>
            {/* Preview interativo na proporção exata do banner de Perfil */}
            {selectedCoverUrl ? (
              <div className="space-y-3 rounded-[10px] border border-[var(--border)] bg-[var(--bg)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                    <Move className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
                    Preview do banner (arraste para reposicionar)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setPosX(50);
                      setPosY(50);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--gold)] hover:underline"
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    Centralizar (50% / 50%)
                  </button>
                </div>

                <div
                  data-testid="cover-position-preview"
                  onPointerDown={(event) => {
                    event.currentTarget.setPointerCapture?.(event.pointerId);
                    draggingRef.current = {
                      startX: event.clientX,
                      startY: event.clientY,
                      originPosX: posX,
                      originPosY: posY,
                    };
                  }}
                  onPointerMove={(event) => {
                    const drag = draggingRef.current;
                    if (!drag) return;
                    const rect = event.currentTarget.getBoundingClientRect();
                    const dxPct = ((event.clientX - drag.startX) / Math.max(120, rect.width)) * 100;
                    const dyPct = ((event.clientY - drag.startY) / Math.max(80, rect.height)) * 100;
                    setPosX(clampPct(drag.originPosX - dxPct));
                    setPosY(clampPct(drag.originPosY - dyPct));
                  }}
                  onPointerUp={() => {
                    draggingRef.current = null;
                  }}
                  onPointerCancel={() => {
                    draggingRef.current = null;
                  }}
                  className="relative h-[180px] w-full cursor-grab select-none touch-none overflow-hidden rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] active:cursor-grabbing sm:h-[210px]"
                >
                  <img
                    src={selectedCoverUrl}
                    alt="Pré-visualização do enquadramento da capa"
                    draggable={false}
                    style={{ objectPosition: `${posX}% ${posY}%` }}
                    className="h-full w-full object-cover opacity-80"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-[#0b101b]/25"
                  />
                  <span className="pointer-events-none absolute bottom-2.5 left-3 rounded bg-black/65 px-2 py-0.5 text-[10px] font-medium text-white backdrop-blur">
                    Posição: {posX}% × {posY}%
                  </span>
                </div>

                <div className="grid gap-3 pt-1 sm:grid-cols-2">
                  <label className="space-y-1 text-xs">
                    <div className="flex items-center justify-between text-[var(--text-muted)]">
                      <span>Posição horizontal (X)</span>
                      <span className="font-semibold text-[var(--text)]">{posX}%</span>
                    </div>
                    <input
                      type="range"
                      aria-label="Posição horizontal da capa"
                      min={0}
                      max={100}
                      value={posX}
                      onChange={(event) => setPosX(clampPct(Number(event.target.value)))}
                      className="w-full accent-[var(--primary)]"
                    />
                  </label>
                  <label className="space-y-1 text-xs">
                    <div className="flex items-center justify-between text-[var(--text-muted)]">
                      <span>Posição vertical (Y)</span>
                      <span className="font-semibold text-[var(--text)]">{posY}%</span>
                    </div>
                    <input
                      type="range"
                      aria-label="Posição vertical da capa"
                      min={0}
                      max={100}
                      value={posY}
                      onChange={(event) => setPosY(clampPct(Number(event.target.value)))}
                      className="w-full accent-[var(--primary)]"
                    />
                  </label>
                </div>
              </div>
            ) : null}

            {/* Lista de favoritos disponíveis */}
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Seus favoritos disponíveis
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {items.map((fav) => {
                  const selected = selectedCoverUrl === fav.imageUrl;
                  return (
                    <button
                      key={fav.contentId}
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        if (selectedCoverUrl !== fav.imageUrl) {
                          setSelectedCoverUrl(fav.imageUrl);
                          setPosX(50);
                          setPosY(50);
                        }
                      }}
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
                            Selecionada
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
            </div>

            <div className="flex justify-end gap-2 border-t border-[var(--border)] pt-3">
              <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
                Cancelar
              </Button>
              <Button
                type="button"
                disabled={busy || !selectedCoverUrl}
                onClick={() =>
                  void handlePersist({
                    coverUrl: selectedCoverUrl,
                    coverPositionX: posX,
                    coverPositionY: posY,
                  })
                }
              >
                {busy ? 'Salvando...' : 'Salvar capa e enquadramento'}
              </Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
