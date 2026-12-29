'use client';

import { Popcorn, ThumbsDown, ThumbsUp } from 'lucide-react';

interface RatingPopcornSelectorProps {
  rating: number | null;
  liked: boolean | null;
  saving?: boolean;
  onRate: (nextRating: number) => void;
  onToggleLike: (liked: boolean) => void;
  isLightTheme?: boolean;
}

export function RatingPopcornSelector({
  rating,
  liked,
  saving = false,
  onRate,
  onToggleLike,
  isLightTheme = false,
}: RatingPopcornSelectorProps) {
  return (
    <div
      data-tv-nav-row="detail-rating"
      data-tv-nav-wrap="true"
      className={`flex flex-wrap items-center rounded-2xl border p-3.5 ${
        isLightTheme
          ? 'border-slate-200 bg-slate-50 text-slate-900'
          : 'border-white/10 bg-white/5 text-white'
      }`}
    >
      <div className="mr-4 mb-2 flex flex-col">
        <span className="mb-1.5 text-[11px] font-bold uppercase tracking-wider opacity-70">
          Baldes de Pipoca ({rating ? `${rating}/6` : 'Sem nota'})
        </span>
        <div className="flex items-center">
          {[1, 2, 3, 4, 5, 6].map((value) => {
            const active = (rating ?? 0) >= value;
            return (
              <button
                key={value}
                type="button"
                disabled={saving}
                aria-pressed={active}
                aria-label={`Avaliar com ${value} baldes de pipoca`}
                onClick={() => onRate(value)}
                className={`mr-1.5 last:mr-0 flex h-9 w-9 touch-manipulation items-center justify-center rounded-xl border transition focus:outline-none focus:ring-2 ${
                  isLightTheme ? 'focus:ring-slate-900' : 'focus:ring-white'
                } ${
                  active
                    ? isLightTheme
                      ? 'border-amber-500 bg-amber-500/15 text-amber-700'
                      : 'border-amber-400 bg-amber-500/20 text-amber-400'
                    : isLightTheme
                      ? 'border-slate-300 bg-white text-slate-600 hover:text-amber-700'
                      : 'border-white/15 bg-white/5 text-slate-400 hover:text-amber-300'
                }`}
              >
                <Popcorn className="h-4 w-4" />
              </button>
            );
          })}
        </div>
      </div>

      <div className="mb-2 flex flex-col">
        <span className="mb-1.5 text-[11px] font-bold uppercase tracking-wider opacity-70">Reação</span>
        <div className="flex items-center">
          <button
            type="button"
            disabled={saving}
            aria-pressed={liked === true}
            onClick={() => onToggleLike(true)}
            className={`mr-2 inline-flex touch-manipulation items-center rounded-xl border px-3 py-2 text-xs font-bold transition focus:outline-none focus:ring-2 ${
              isLightTheme ? 'focus:ring-slate-900' : 'focus:ring-white'
            } ${
              liked === true
                ? isLightTheme
                  ? 'border-emerald-600 bg-emerald-500/15 text-emerald-800'
                  : 'border-emerald-400 bg-emerald-500/20 text-emerald-400'
                : isLightTheme
                  ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                  : 'border-white/15 bg-white/5 text-slate-300 hover:bg-white/15'
            }`}
          >
            <ThumbsUp className="mr-1.5 h-4 w-4" />
            Gostei
          </button>

          <button
            type="button"
            disabled={saving}
            aria-pressed={liked === false}
            onClick={() => onToggleLike(false)}
            className={`inline-flex touch-manipulation items-center rounded-xl border px-3 py-2 text-xs font-bold transition focus:outline-none focus:ring-2 ${
              isLightTheme ? 'focus:ring-slate-900' : 'focus:ring-white'
            } ${
              liked === false
                ? isLightTheme
                  ? 'border-rose-600 bg-rose-500/15 text-rose-800'
                  : 'border-rose-400 bg-rose-500/20 text-rose-400'
                : isLightTheme
                  ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                  : 'border-white/15 bg-white/5 text-slate-300 hover:bg-white/15'
            }`}
          >
            <ThumbsDown className="mr-1.5 h-4 w-4" />
            Não gostei
          </button>
        </div>
      </div>
    </div>
  );
}
