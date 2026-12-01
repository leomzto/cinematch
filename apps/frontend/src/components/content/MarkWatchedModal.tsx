'use client';

import { ThumbsDown, ThumbsUp } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';

export interface MarkWatchedModalProps {
  open: boolean;
  title: string;
  isSubmitting?: boolean;
  onClose: () => void;
  onConfirm: (liked: boolean) => Promise<void> | void;
}

/**
 * Mandatory reaction modal when marking a title as Assistido:
 * prevents marking as watched without selecting "Gostei" or "Não gostei".
 */
export function MarkWatchedModal({
  open,
  title,
  isSubmitting = false,
  onClose,
  onConfirm,
}: MarkWatchedModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Você gostou deste título?"
      description={`Para marcar "${title}" como Assistido, informe se você gostou ou não gostou. A tag correspondente será salva na sua biblioteca.`}
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => void onConfirm(true)}
            className="flex items-center justify-center gap-2 rounded-xl border border-emerald-500/50 bg-emerald-500/15 px-4 py-3 text-sm font-semibold text-emerald-400 transition-colors hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ThumbsUp className="h-4 w-4" aria-hidden="true" />
            <span>Gostei</span>
          </button>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => void onConfirm(false)}
            className="flex items-center justify-center gap-2 rounded-xl border border-rose-500/50 bg-rose-500/15 px-4 py-3 text-sm font-semibold text-rose-400 transition-colors hover:bg-rose-500/25 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ThumbsDown className="h-4 w-4" aria-hidden="true" />
            <span>Não gostei</span>
          </button>
        </div>

        <div className="flex justify-end border-t border-[var(--border)] pt-3">
          <Button variant="secondary" onClick={onClose} disabled={isSubmitting}>
            Cancelar
          </Button>
        </div>
      </div>
    </Modal>
  );
}
