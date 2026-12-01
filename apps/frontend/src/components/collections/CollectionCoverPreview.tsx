'use client';

import { useEffect, useState } from 'react';
import { FolderHeart } from 'lucide-react';
import { getTmdbPosterUrl, resolveCollectionCoverUrl } from '@/lib/api';

export interface CollectionCoverPreviewProps {
  name: string;
  coverUrl: string | null;
  previewPosters?: string[];
  className?: string;
}

export function CollectionCoverPreview({
  name,
  coverUrl,
  previewPosters = [],
  className = 'h-36 w-full',
}: CollectionCoverPreviewProps) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [coverUrl]);

  const resolvedCover = !imgError ? resolveCollectionCoverUrl(coverUrl) : null;

  if (resolvedCover) {
    return (
      <div className={`overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg-muted)] ${className}`}>
        <img
          src={resolvedCover}
          alt={`Capa da coleção ${name}`}
          onError={() => setImgError(true)}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  const posters = previewPosters.filter(Boolean).slice(0, 4);
  if (posters.length > 0) {
    return (
      <div
        className={`grid overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg-muted)] ${
          posters.length === 1 ? 'grid-cols-1' : posters.length === 2 ? 'grid-cols-2' : 'grid-cols-4'
        } gap-0.5 ${className}`}
      >
        {posters.map((poster, idx) => (
          <img
            key={`${poster}-${idx}`}
            src={getTmdbPosterUrl(poster, 'w342')}
            alt={`Pôster ${idx + 1} da coleção ${name}`}
            className="h-full w-full object-cover"
          />
        ))}
      </div>
    );
  }

  return (
    <div
      className={`flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)] ${className}`}
    >
      <FolderHeart className="h-7 w-7 text-[var(--primary)]/80" aria-hidden="true" />
      <span className="text-[11px] font-medium">Sem capa definida</span>
    </div>
  );
}
