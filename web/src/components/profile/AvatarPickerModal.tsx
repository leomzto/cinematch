'use client';

import { useRef, useState, type ChangeEvent } from 'react';
import { Check, Sparkles, Trash2, Upload } from 'lucide-react';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { compressImageFile } from '@/lib/image-upload';
import { NATIVE_AVATARS, resolveAvatarUrl, type NativeAvatarStyle } from '@/lib/native-avatars';

export interface AvatarPickerModalProps {
  open: boolean;
  currentAvatarUrl: string | null;
  saving?: boolean;
  onSelectAvatar: (avatarUrl: string | null) => Promise<void>;
  onClose: () => void;
}

const STYLE_FILTERS: ReadonlyArray<{ id: 'ALL' | NativeAvatarStyle; label: string }> = [
  { id: 'ALL', label: `Todos (${NATIVE_AVATARS.length})` },
  { id: 'croodles-neutral', label: 'Croodles' },
  { id: 'notionists-neutral', label: 'Notionists' },
  { id: 'lorelei-neutral', label: 'Lorelei' },
];

export function AvatarPickerModal({
  open,
  currentAvatarUrl,
  saving = false,
  onSelectAvatar,
  onClose,
}: AvatarPickerModalProps) {
  const [tab, setTab] = useState<'native' | 'upload'>('native');
  const [styleFilter, setStyleFilter] = useState<'ALL' | NativeAvatarStyle>('ALL');
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const resolvedCurrent = resolveAvatarUrl(currentAvatarUrl);
  const busy = saving || submitting;
  const visibleAvatars =
    styleFilter === 'ALL'
      ? NATIVE_AVATARS
      : NATIVE_AVATARS.filter((item) => item.style === styleFilter);

  async function handleChooseNative(url: string) {
    setError(null);
    setSubmitting(true);
    try {
      await onSelectAvatar(url);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar o avatar selecionado.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError(null);
    try {
      const compressed = await compressImageFile(file, {
        maxWidth: 512,
        maxHeight: 512,
        quality: 0.85,
      });
      setPreviewDataUrl(compressed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível processar a imagem enviada.');
    }
  }

  async function handleConfirmUpload() {
    if (!previewDataUrl) return;
    setError(null);
    setSubmitting(true);
    try {
      await onSelectAvatar(previewDataUrl);
      setPreviewDataUrl(null);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar a foto de perfil.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRemove() {
    setError(null);
    setSubmitting(true);
    try {
      await onSelectAvatar(null);
      setPreviewDataUrl(null);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível remover a foto de perfil.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Escolher foto de perfil"
      description="Selecione um avatar ilustrado (DiceBear) ou envie uma foto personalizada do seu dispositivo."
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setTab('native');
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-[7px] px-3.5 py-2 text-xs font-semibold transition-colors ${
                tab === 'native'
                  ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                  : 'border border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Avatares Nativos ({NATIVE_AVATARS.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('upload');
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-[7px] px-3.5 py-2 text-xs font-semibold transition-colors ${
                tab === 'upload'
                  ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                  : 'border border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              Upload Personalizado
            </button>
          </div>

          {resolvedCurrent ? (
            <Button
              type="button"
              variant="ghost"
              className="h-8 px-3 text-xs"
              onClick={() => void handleRemove()}
              disabled={busy}
            >
              <Trash2 className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              Remover foto
            </Button>
          ) : null}
        </div>

        {error ? <AlertBanner variant="error" message={error} /> : null}

        {tab === 'native' ? (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar estilo de avatar">
              {STYLE_FILTERS.map((filter) => {
                const active = styleFilter === filter.id;
                return (
                  <button
                    key={filter.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setStyleFilter(filter.id)}
                    className={`rounded-full border px-3 py-1 text-[11px] font-medium transition-colors ${
                      active
                        ? 'border-[var(--primary)] bg-[var(--primary)]/15 text-[var(--text)]'
                        : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {filter.label}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
              {visibleAvatars.map((avatar) => {
                const selected = resolvedCurrent === avatar.url;
                return (
                  <button
                    key={avatar.id}
                    type="button"
                    disabled={busy}
                    onClick={() => void handleChooseNative(avatar.url)}
                    aria-label={`Selecionar avatar ${avatar.label}`}
                    aria-pressed={selected}
                    className={`group relative flex flex-col items-center gap-2 rounded-[10px] border p-3 text-center transition-all hover:border-[var(--primary)] ${
                      selected
                        ? 'border-[var(--primary)] bg-[var(--primary)]/10 ring-1 ring-[var(--primary)]/40'
                        : 'border-[var(--border)] bg-[var(--bg)]'
                    }`}
                  >
                    <div className="relative h-16 w-16 overflow-hidden rounded-full border border-[var(--border)] bg-white shadow-sm">
                      <img src={avatar.url} alt={avatar.label} className="h-full w-full object-cover" />
                      {selected ? (
                        <span className="absolute right-0.5 bottom-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--primary)] text-[var(--primary-foreground)]">
                          <Check className="h-3 w-3" aria-hidden="true" />
                        </span>
                      ) : null}
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-[var(--text)]">{avatar.label}</p>
                      <p className="text-[10px] text-[var(--text-muted)]">{avatar.category}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="space-y-4 rounded-[10px] border border-[var(--border)] bg-[var(--bg)] p-5">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(event) => void handleFileChange(event)}
              data-testid="avatar-custom-upload-input"
            />
            <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:text-left">
              <div className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--border)] bg-[var(--bg-muted)]">
                {previewDataUrl || resolvedCurrent ? (
                  <img
                    src={previewDataUrl || resolvedCurrent || ''}
                    alt="Pré-visualização do avatar"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <Upload className="h-7 w-7 text-[var(--text-muted)]" aria-hidden="true" />
                )}
              </div>
              <div className="flex-1 space-y-2">
                <p className="text-sm font-medium text-[var(--text)]">
                  Envie uma imagem PNG, JPG ou WebP
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  A imagem é otimizada automaticamente no navegador antes de ser salva.
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    type="button"
                    variant="secondary"
                    className="h-9 px-3.5 text-xs"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={busy}
                  >
                    <Upload className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    Escolher arquivo
                  </Button>
                  {previewDataUrl ? (
                    <Button
                      type="button"
                      className="h-9 px-3.5 text-xs"
                      onClick={() => void handleConfirmUpload()}
                      disabled={busy}
                    >
                      {busy ? 'Salvando...' : 'Salvar foto enviada'}
                    </Button>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
