'use client';

import { useState } from 'react';
import {
  Captions,
  FastForward,
  Loader2,
  Pause,
  Play,
  Rewind,
  SkipForward,
  Tv,
} from 'lucide-react';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { apiRequest } from '@/lib/api';

export type TvRemoteAction =
  | 'PLAY_TITLE'
  | 'PLAY_PAUSE'
  | 'SEEK_DELTA'
  | 'TOGGLE_SUBTITLES'
  | 'NEXT_EPISODE';

export interface ClaquetRemoteModalProps {
  open: boolean;
  onClose: () => void;
  titleLabel?: string | null;
}

export function ClaquetRemoteModal({
  open,
  onClose,
  titleLabel,
}: ClaquetRemoteModalProps) {
  const [sendingAction, setSendingAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function sendCommand(
    action: TvRemoteAction,
    label: string,
    extra: Record<string, unknown> = {},
  ) {
    setSendingAction(label);
    setError(null);
    setFeedback(null);
    try {
      await apiRequest('/auth/tv-remote/command', {
        method: 'POST',
        body: { action, ...extra },
      });
      setFeedback(`Comando "${label}" enviado para sua Smart TV.`);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível enviar o comando para a Smart TV.',
      );
    } finally {
      setSendingAction(null);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Controle Remoto Claquet TV+"
      description={
        titleLabel
          ? `Controlando reprodução de "${titleLabel}" na sua Smart TV conectada.`
          : 'Envie comandos instantâneos para a Smart TV conectada na sua conta.'
      }
      maxWidthClass="max-w-md"
      variant="sheet"
    >
      <div className="space-y-4">
        <div className="flex items-center gap-2 rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)]/60 px-3 py-2 text-[12px] text-[var(--text-muted)]">
          <Tv className="h-4 w-4 shrink-0 text-[var(--primary)]" aria-hidden="true" />
          <span>
            Mantenha o app Claquet TV+ aberto na TV para receber os comandos em tempo real.
          </span>
        </div>

        {error ? <AlertBanner variant="error" message={error} /> : null}
        {feedback ? <AlertBanner variant="success" message={feedback} /> : null}

        <div className="grid grid-cols-3 gap-2.5">
          <Button
            type="button"
            variant="secondary"
            disabled={sendingAction !== null}
            onClick={() =>
              void sendCommand('SEEK_DELTA', 'Voltar 15s', { deltaSeconds: -15 })
            }
            className="flex flex-col items-center justify-center gap-1 py-3 text-[12px]"
          >
            {sendingAction === 'Voltar 15s' ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Rewind className="h-4 w-4" aria-hidden="true" />
            )}
            <span>-15s</span>
          </Button>

          <Button
            type="button"
            variant="primary"
            disabled={sendingAction !== null}
            onClick={() => void sendCommand('PLAY_PAUSE', 'Play / Pause')}
            className="flex flex-col items-center justify-center gap-1 py-3 text-[12px]"
          >
            {sendingAction === 'Play / Pause' ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <span className="flex items-center gap-1">
                <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                <Pause className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            )}
            <span>Play / Pause</span>
          </Button>

          <Button
            type="button"
            variant="secondary"
            disabled={sendingAction !== null}
            onClick={() =>
              void sendCommand('SEEK_DELTA', 'Avançar 15s', { deltaSeconds: 15 })
            }
            className="flex flex-col items-center justify-center gap-1 py-3 text-[12px]"
          >
            {sendingAction === 'Avançar 15s' ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <FastForward className="h-4 w-4" aria-hidden="true" />
            )}
            <span>+15s</span>
          </Button>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <Button
            type="button"
            variant="secondary"
            disabled={sendingAction !== null}
            onClick={() => void sendCommand('TOGGLE_SUBTITLES', 'Legendas')}
            className="flex items-center justify-center gap-2 py-2.5 text-[12px]"
          >
            {sendingAction === 'Legendas' ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Captions className="h-4 w-4" aria-hidden="true" />
            )}
            <span>Legendas</span>
          </Button>

          <Button
            type="button"
            variant="secondary"
            disabled={sendingAction !== null}
            onClick={() => void sendCommand('NEXT_EPISODE', 'Próximo Episódio')}
            className="flex items-center justify-center gap-2 py-2.5 text-[12px]"
          >
            {sendingAction === 'Próximo Episódio' ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <SkipForward className="h-4 w-4" aria-hidden="true" />
            )}
            <span>Próximo Episódio</span>
          </Button>
        </div>
      </div>
    </Modal>
  );
}
