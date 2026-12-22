'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';

export interface RemoveWatchedModalProps {
  open: boolean;
  title: string;
  isFavorite: boolean;
  isSubmitting?: boolean;
  onClose: () => void;
  onConfirm: (removeFromFavorites: boolean) => Promise<void> | void;
}

/**
 * Modal de confirmação da regra N5:
 * Remover um filme de Assistidos preserva WatchSession, avaliações das sessões,
 * nota principal (UserContent.rating) e histórico/estatísticas, perguntando
 * explicitamente sobre Favoritos quando aplicável.
 */
export function RemoveWatchedModal({
  open,
  title,
  isFavorite,
  isSubmitting = false,
  onClose,
  onConfirm,
}: RemoveWatchedModalProps) {
  const [removeFromFavorites, setRemoveFromFavorites] = useState(false);

  useEffect(() => {
    if (open) {
      setRemoveFromFavorites(false);
    }
  }, [open]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Remover de Assistidos?"
      description={title}
    >
      <div className="space-y-4">
        <p className="rounded-lg border border-[var(--border)] bg-[var(--bg-muted)] p-3.5 text-sm leading-relaxed text-[var(--text-muted)]">
          Ao remover este filme da lista <strong className="text-[var(--text)]">Assistidos</strong>, suas{' '}
          <strong className="text-[var(--text)]">sessões de visualização</strong>, notas das sessões,{' '}
          <strong className="text-[var(--text)]">nota principal</strong> e estatísticas históricas serão{' '}
          <strong className="text-[var(--text)]">preservadas</strong>.
        </p>

        {isFavorite ? (
          <label className="flex cursor-pointer touch-manipulation items-start gap-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3 text-sm text-[var(--text)]">
            <input
              type="checkbox"
              checked={removeFromFavorites}
              onChange={(event) => setRemoveFromFavorites(event.target.checked)}
              className="mt-0.5 h-4 w-4 touch-manipulation accent-[var(--primary)]"
            />
            <span>
              Este título também está em <strong>Favoritos</strong>. Remover também dos Favoritos?
            </span>
          </label>
        ) : null}

        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose} disabled={isSubmitting}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            disabled={isSubmitting}
            onClick={() => void onConfirm(removeFromFavorites)}
          >
            {isSubmitting ? 'Removendo...' : 'Confirmar remoção'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
