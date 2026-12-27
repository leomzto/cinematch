'use client';

import { useState } from 'react';
import { Check, Copy, Download, Film, Share2, Sparkles, User as UserIcon } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { getTmdbBackdropUrl, getTmdbPosterUrl } from '@/lib/api';
import { resolveAvatarUrl } from '@/lib/native-avatars';
import type { LibraryItemDto, UserProfileDto } from '@/lib/types';

export interface ShareProfileCardModalProps {
  open: boolean;
  onClose: () => void;
  user: UserProfileDto;
  watchTimeLabel: string;
  watchedCount: number;
  ratedCount: number;
  favorites: LibraryItemDto[];
}

function toCanvasSafeUrl(src: string): string {
  if (src.startsWith('data:') || src.startsWith('blob:') || src.startsWith('/')) {
    return src;
  }
  try {
    const parsed = new URL(src);
    if (parsed.protocol === 'https:' && parsed.hostname === 'image.tmdb.org') {
      return `/api/tmdb-image?url=${encodeURIComponent(src)}`;
    }
  } catch {
    // fallback to original src
  }
  return src;
}

function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function loadImageSafe(src: string | null | undefined): Promise<HTMLImageElement | null> {
  if (!src) return null;
  const safeSrc = toCanvasSafeUrl(src);
  const loaded = await loadImageElement(safeSrc);
  if (loaded) return loaded;
  if (safeSrc !== src) {
    return loadImageElement(src);
  }
  return null;
}

function drawImageCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  posXPercent = 50,
  posYPercent = 50,
) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) {
    ctx.drawImage(img, dx, dy, dw, dh);
    return;
  }
  const targetRatio = dw / dh;
  const imgRatio = iw / ih;
  let sw = iw;
  let sh = ih;
  let sx = 0;
  let sy = 0;

  if (imgRatio > targetRatio) {
    sw = ih * targetRatio;
    sx = (iw - sw) * (Math.max(0, Math.min(100, posXPercent)) / 100);
  } else {
    sh = iw / targetRatio;
    sy = (ih - sh) * (Math.max(0, Math.min(100, posYPercent)) / 100);
  }
  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function ShareProfileCardModal({
  open,
  onClose,
  user,
  watchTimeLabel,
  watchedCount,
  ratedCount,
  favorites,
}: ShareProfileCardModalProps) {
  const [exporting, setExporting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [shareNote, setShareNote] = useState<string | null>(null);

  const displayName = user.displayName?.trim() || user.username || 'Cinéfilo';
  const handle = `@${user.username}`;
  const activeAvatarUrl = resolveAvatarUrl(user.avatarUrl);
  const topFour = favorites.slice(0, 4);
  const coverBackdrop =
    user.coverUrl ||
    (topFour[0]?.content
      ? getTmdbBackdropUrl(topFour[0].content.backdropPath, 'w780') ||
        getTmdbPosterUrl(topFour[0].content.posterPath, 'w500')
      : null);

  async function renderCardBlob(): Promise<Blob | null> {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 960;
    canvas.height = 1140;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Background Midnight Indigo
    ctx.fillStyle = '#0B101B';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Cover section
    const coverImg = await loadImageSafe(coverBackdrop);
    if (coverImg) {
      ctx.save();
      drawImageCover(
        ctx,
        coverImg,
        0,
        0,
        canvas.width,
        320,
        user.coverPositionX ?? 50,
        user.coverPositionY ?? 50,
      );
      ctx.restore();
    } else {
      const grad = ctx.createLinearGradient(0, 0, canvas.width, 320);
      grad.addColorStop(0, '#1B2638');
      grad.addColorStop(1, '#313F7C');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, canvas.width, 320);
    }

    const overlay = ctx.createLinearGradient(0, 0, 0, 340);
    overlay.addColorStop(0, 'rgba(11,16,27,0.25)');
    overlay.addColorStop(1, '#0B101B');
    ctx.fillStyle = overlay;
    ctx.fillRect(0, 0, canvas.width, 340);

    // Brand badge
    ctx.fillStyle = '#687BFF';
    ctx.font = 'bold 22px system-ui, -apple-system, sans-serif';
    ctx.fillText('CLAQUET · CARTÃO DE PERFIL', 60, 64);

    // Avatar circle
    const avatarX = 128;
    const avatarY = 278;
    const avatarRadius = 68;
    ctx.save();
    ctx.beginPath();
    ctx.arc(avatarX, avatarY, avatarRadius + 5, 0, Math.PI * 2);
    ctx.fillStyle = '#0B101B';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(avatarX, avatarY, avatarRadius, 0, Math.PI * 2);
    ctx.fillStyle = '#1B2638';
    ctx.fill();
    ctx.clip();
    const avatarImg = await loadImageSafe(activeAvatarUrl);
    if (avatarImg) {
      ctx.drawImage(
        avatarImg,
        avatarX - avatarRadius,
        avatarY - avatarRadius,
        avatarRadius * 2,
        avatarRadius * 2,
      );
    } else {
      ctx.fillStyle = '#F4F6FC';
      ctx.font = 'bold 42px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(displayName.slice(0, 2).toUpperCase(), avatarX, avatarY);
    }
    ctx.restore();

    // Name & handle
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#F4F6FC';
    ctx.font = 'bold 42px Georgia, serif';
    ctx.fillText(displayName.slice(0, 28), 220, 286);

    ctx.fillStyle = '#8E97A8';
    ctx.font = '24px system-ui, sans-serif';
    ctx.fillText(handle, 220, 322);

    if (user.bio) {
      ctx.fillStyle = '#CBD5E1';
      ctx.font = '22px system-ui, sans-serif';
      ctx.fillText(user.bio.slice(0, 70), 60, 405);
    }

    // 3 Metric cards
    const metrics = [
      { label: 'TEMPO ASSISTIDO', value: watchTimeLabel },
      { label: 'ASSISTIDOS', value: String(watchedCount) },
      { label: 'AVALIAÇÕES', value: String(ratedCount) },
    ];
    const cardW = 264;
    const gap = 24;
    metrics.forEach((metric, index) => {
      const mx = 60 + index * (cardW + gap);
      const my = 448;
      ctx.fillStyle = '#121A28';
      roundRectPath(ctx, mx, my, cardW, 120, 16);
      ctx.fill();
      ctx.strokeStyle = '#252B37';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#8E97A8';
      ctx.font = 'bold 16px system-ui, sans-serif';
      ctx.fillText(metric.label, mx + 24, my + 42);

      ctx.fillStyle = '#F4F6FC';
      ctx.font = 'bold 34px system-ui, sans-serif';
      ctx.fillText(metric.value, mx + 24, my + 88);
    });

    // Top 4 Favorites
    ctx.fillStyle = '#F4F6FC';
    ctx.font = 'bold 28px Georgia, serif';
    ctx.fillText('Quatro títulos, muito sobre mim', 60, 640);

    const posterW = 192;
    const posterH = 288;
    const posterGap = 24;
    const posterImgs = await Promise.all(
      topFour.map((item) => loadImageSafe(getTmdbPosterUrl(item.content.posterPath, 'w342'))),
    );

    for (let i = 0; i < 4; i += 1) {
      const px = 60 + i * (posterW + posterGap);
      const py = 674;
      ctx.save();
      roundRectPath(ctx, px, py, posterW, posterH, 14);
      ctx.fillStyle = '#1B2638';
      ctx.fill();
      ctx.strokeStyle = '#252B37';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.clip();

      const img = posterImgs[i];
      if (img) {
        drawImageCover(ctx, img, px, py, posterW, posterH, 50, 50);
      } else if (topFour[i]?.content?.title) {
        ctx.fillStyle = '#8E97A8';
        ctx.font = 'bold 18px system-ui, sans-serif';
        ctx.fillText(topFour[i].content.title.slice(0, 18), px + 16, py + 150);
      }
      ctx.restore();

      if (topFour[i]?.content?.title) {
        ctx.fillStyle = '#E2E8F0';
        ctx.font = 'bold 17px system-ui, sans-serif';
        ctx.fillText(topFour[i].content.title.slice(0, 20), px, py + posterH + 28);
      }
    }

    // Footer
    ctx.fillStyle = '#687BFF';
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.fillText('claquet · Boas histórias merecem ficar com você', 60, 1086);

    return new Promise((resolve) => {
      canvas.toBlob((blob) => resolve(blob), 'image/png');
    });
  }

  async function handleDownloadPng() {
    setExporting(true);
    setShareNote(null);
    try {
      const blob = await renderCardBlob();
      if (!blob) {
        setShareNote('Não foi possível gerar a imagem neste navegador.');
        return;
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `claquet-${user.username || 'perfil'}-card.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setShareNote('Cartão PNG salvo no seu dispositivo.');
    } finally {
      setExporting(false);
    }
  }

  async function handleShareCard() {
    setShareNote(null);
    const summaryText = `${displayName} (${handle}) no Claquet · ${watchedCount} assistidos · ${watchTimeLabel}`;
    try {
      const blob = await renderCardBlob();
      const file =
        blob && typeof File !== 'undefined'
          ? new File([blob], `claquet-${user.username || 'perfil'}.png`, { type: 'image/png' })
          : null;
      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        file &&
        navigator.canShare?.({ files: [file] })
      ) {
        await navigator.share({
          title: `Claquet · ${displayName}`,
          text: summaryText,
          files: [file],
        });
        setShareNote('Cartão compartilhado!');
        return;
      }
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: `Claquet · ${displayName}`,
          text: summaryText,
          url: window.location.href,
        });
        setShareNote('Resumo do perfil compartilhado!');
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(`${summaryText}\n${window.location.href}`);
        setCopied(true);
        setShareNote('Resumo e link copiados para a área de transferência.');
        window.setTimeout(() => setCopied(false), 2500);
      }
    } catch {
      // Cancelado pelo usuário
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Seu cartão para compartilhar"
      description="Baixe em PNG ou envie seu repertório cinematográfico para amigos."
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-4">
        {/* Prévia visual do cartão (Moviebase 5/6 + Figma Dark) */}
        <div className="overflow-hidden rounded-[16px] border border-[var(--border)] bg-[#0b101b] text-[#f4f6fc] shadow-xl">
          <div className="relative h-32 w-full overflow-hidden bg-[#1b2638]">
            {coverBackdrop ? (
              <img
                src={coverBackdrop}
                alt="Capa do cartão"
                style={{
                  objectPosition: `${user.coverPositionX ?? 50}% ${user.coverPositionY ?? 50}%`,
                }}
                className="h-full w-full object-cover opacity-80"
              />
            ) : null}
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0b101b] via-[#0b101b]/55 to-transparent" />
            <span className="absolute left-4 top-3 inline-flex items-center gap-1.5 rounded-full bg-[#687bff]/20 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-[#9ba8ff] backdrop-blur-sm">
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              CLAQUET
            </span>
          </div>

          <div className="relative z-10 space-y-4 px-5 pb-5">
            <div className="-mt-8 flex items-start gap-3.5">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border-[3px] border-[#0b101b] bg-[#1b2638] shadow-lg">
                {activeAvatarUrl ? (
                  <img
                    src={activeAvatarUrl}
                    alt={displayName}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <UserIcon className="h-7 w-7 text-[#9ba8ff]" aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0 pt-9">
                <p className="truncate font-display text-xl font-semibold text-white">
                  {displayName}
                </p>
                <p className="truncate text-xs text-[#8e97a8]">{handle}</p>
              </div>
            </div>

            {user.bio ? (
              <p className="line-clamp-2 text-xs leading-relaxed text-[#cbd5e1]">{user.bio}</p>
            ) : null}

            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-[10px] border border-[#252b37] bg-[#121a28] p-2.5">
                <p className="text-[9px] font-bold uppercase tracking-wider text-[#8e97a8]">
                  Tempo assistido
                </p>
                <p className="mt-1 text-sm font-bold text-white">{watchTimeLabel}</p>
              </div>
              <div className="rounded-[10px] border border-[#252b37] bg-[#121a28] p-2.5">
                <p className="text-[9px] font-bold uppercase tracking-wider text-[#8e97a8]">
                  Assistidos
                </p>
                <p className="mt-1 text-sm font-bold text-white">{watchedCount}</p>
              </div>
              <div className="rounded-[10px] border border-[#252b37] bg-[#121a28] p-2.5">
                <p className="text-[9px] font-bold uppercase tracking-wider text-[#8e97a8]">
                  Avaliações
                </p>
                <p className="mt-1 text-sm font-bold text-white">{ratedCount}</p>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#e2e8f0]">
                Quatro títulos, muito sobre mim
              </p>
              <div className="grid grid-cols-4 gap-2">
                {Array.from({ length: 4 }).map((_, idx) => {
                  const fav = topFour[idx];
                  return (
                    <div
                      key={fav?.content.id ?? idx}
                      className="aspect-[2/3] overflow-hidden rounded-[8px] border border-[#252b37] bg-[#1b2638]"
                    >
                      {fav ? (
                        <img
                          src={getTmdbPosterUrl(fav.content.posterPath, 'w342')}
                          alt={fav.content.title}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center text-[#647084]">
                          <Film className="h-4 w-4" aria-hidden="true" />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {shareNote ? (
          <p className="text-center text-xs font-medium text-[var(--primary)]">{shareNote}</p>
        ) : null}

        <div className="flex flex-wrap justify-end gap-2.5">
          <Button
            variant="secondary"
            disabled={exporting}
            onClick={() => void handleDownloadPng()}
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>{exporting ? 'Gerando PNG...' : 'Baixar imagem PNG'}</span>
          </Button>
          <Button variant="primary" onClick={() => void handleShareCard()}>
            {copied ? (
              <Check className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Share2 className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{copied ? 'Copiado!' : 'Compartilhar cartão'}</span>
          </Button>
        </div>
      </div>
    </Modal>
  );
}
