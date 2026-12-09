import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { DEFAULT_IMG_CDN, formatTime, prefetchMovieDetail } from '../services/api';
import { HistoryItem, MovieSummary } from '../types/movie';
import { PosterImage } from './PosterImage';

interface MovieCardProps {
  movie: MovieSummary;
  cdn?: string;
  historyMeta?: HistoryItem;
  webpOptimization: boolean;
  prefetchEnabled: boolean;
  removable?: boolean;
  onRemove?: (slug: string) => void;
  onSelect: (slug: string) => void;
  priority?: boolean;
}

export function MovieCard({
  movie,
  cdn = DEFAULT_IMG_CDN,
  historyMeta,
  webpOptimization,
  prefetchEnabled,
  removable = false,
  onRemove,
  onSelect,
  priority = false,
}: MovieCardProps) {
  const prefetchTimerRef = useRef<number | null>(null);

  const schedulePrefetch = () => {
    if (!prefetchEnabled) return;
    if (prefetchTimerRef.current) window.clearTimeout(prefetchTimerRef.current);
    // Warm up movie detail JSON when user dwells on a card with TV remote or mouse
    prefetchTimerRef.current = window.setTimeout(() => {
      prefetchMovieDetail(movie.slug);
    }, 280);
  };

  const cancelPrefetch = () => {
    if (prefetchTimerRef.current) {
      window.clearTimeout(prefetchTimerRef.current);
      prefetchTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => cancelPrefetch();
  }, []);

  const progressPct =
    historyMeta && historyMeta.duration > 0
      ? Math.min(100, Math.round((historyMeta.currentTime / historyMeta.duration) * 100))
      : 0;

  const subMetaParts: string[] = [];
  if (movie.year) subMetaParts.push(String(movie.year));
  if (historyMeta?.epName) {
    subMetaParts.push(historyMeta.epName);
  } else if (movie.episode_current) {
    subMetaParts.push(movie.episode_current);
  } else if (movie.quality) {
    subMetaParts.push(movie.quality);
  }

  return (
    <div className="group relative">
      <button
        type="button"
        data-tv-focus="true"
        data-movie-card="true"
        onClick={() => onSelect(movie.slug)}
        onFocus={schedulePrefetch}
        onBlur={cancelPrefetch}
        onMouseEnter={schedulePrefetch}
        onMouseLeave={cancelPrefetch}
        className="tv-card flex w-full flex-col overflow-hidden rounded-xl border border-[#232735] bg-[#12141B] text-left focus:outline-none"
      >
        <div className="relative w-full overflow-hidden bg-[#0F1118] pb-[150%]">
          <div className="absolute inset-0">
            <PosterImage
              src={movie.poster_url || movie.thumb_url}
              cdn={cdn}
              alt={movie.name}
              webpOptimization={webpOptimization}
              priority={priority}
            />
          </div>

          {/* Measured bottom contrast scrim for playback progress or episode label */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/90 via-black/45 to-transparent" />

          {(historyMeta?.epName || movie.episode_current || movie.quality) && (
            <div className="pointer-events-none absolute inset-x-2.5 bottom-2.5 flex items-center justify-between gap-2 text-xs font-medium text-zinc-100">
              <span className="truncate">
                {historyMeta?.epName
                  ? `Đang xem · ${historyMeta.epName}`
                  : movie.episode_current || movie.quality}
              </span>
              {historyMeta && historyMeta.duration > 0 && (
                <span className="shrink-0 font-mono text-[11px] tabular-nums text-[#FACC15]">
                  {formatTime(historyMeta.currentTime)}
                </span>
              )}
            </div>
          )}

          {progressPct > 0 && (
            <div className="absolute inset-x-0 bottom-0 h-1 bg-white/20">
              <div
                className="h-full bg-[#E50914]"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          )}
        </div>

        <div className="flex flex-1 flex-col justify-between gap-1 px-3 py-2.5">
          <h3 className="line-clamp-2 font-[var(--font-display)] text-[15px] font-semibold leading-snug text-[#F4F5F7]">
            {movie.name}
          </h3>
          <p className="truncate text-xs text-zinc-400">
            {subMetaParts.length > 0
              ? subMetaParts.join(' · ')
              : movie.origin_name || 'Đang cập nhật'}
          </p>
        </div>
      </button>

      {removable && onRemove && (
        <button
          type="button"
          data-tv-focus="true"
          aria-label={`Xóa ${movie.name}`}
          title="Xóa khỏi danh sách"
          onClick={(e) => {
            e.stopPropagation();
            onRemove(movie.slug);
          }}
          className="absolute right-2 top-2 z-10 flex h-8 w-8 items-center justify-center rounded-lg bg-black/80 text-zinc-200 transition-colors hover:bg-[#E50914] hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
