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
    prefetchTimerRef.current = window.setTimeout(() => {
      prefetchMovieDetail(movie.slug);
    }, 220);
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
    <div className="relative w-full">
      {/* Use pure block div[role=button] (not <button> or flex-col) so 2:3 ratio and top alignment are 100% uniform on old Chromium WebViews */}
      <div
        role="button"
        tabIndex={0}
        data-tv-focus="true"
        data-movie-card="true"
        onClick={() => onSelect(movie.slug)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelect(movie.slug);
          }
        }}
        onFocus={schedulePrefetch}
        onBlur={cancelPrefetch}
        onMouseEnter={schedulePrefetch}
        onMouseLeave={cancelPrefetch}
        className="tv-card block w-full cursor-pointer overflow-hidden rounded-xl border border-[#232735] bg-[#12141B] text-left focus:outline-none"
      >
        <div className="relative block h-0 w-full overflow-hidden bg-[#0F1118] pb-[150%]">
          <PosterImage
            src={movie.poster_url || movie.thumb_url}
            cdn={cdn}
            alt={movie.name}
            webpOptimization={webpOptimization}
            priority={priority}
          />

          {/* Measured bottom contrast scrim */}
          <div className="pointer-events-none absolute bottom-0 left-0 right-0 h-20 bg-gradient-to-t from-black/90 via-black/45 to-transparent" />

          {(historyMeta?.epName || movie.episode_current || movie.quality) && (
            <div className="pointer-events-none absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between text-xs font-medium text-zinc-100">
              <span className="truncate pr-2">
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
            <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/20">
              <div className="h-full bg-[#E50914]" style={{ width: `${progressPct}%` }} />
            </div>
          )}
        </div>

        {/* Fixed height text block ensures every card in the row aligns pixel-straight */}
        <div className="block h-[72px] overflow-hidden px-3 py-2.5">
          <h3 className="line-clamp-2 font-[var(--font-display)] text-[14px] font-semibold leading-[1.3] text-[#F4F5F7]">
            {movie.name}
          </h3>
          <p className="mt-1 truncate text-xs text-zinc-400">
            {subMetaParts.length > 0
              ? subMetaParts.join(' · ')
              : movie.origin_name || 'Đang cập nhật'}
          </p>
        </div>
      </div>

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
